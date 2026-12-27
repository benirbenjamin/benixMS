import { describe, it, expect } from 'vitest';
import {
  SyncEngine,
  type SyncAdapter,
  type SyncOperation,
  type SyncPullChanges,
  type SyncPullResponse,
  type SyncPushRequest,
  type SyncPushResponse,
  type SyncPushResult,
  type SyncTransport,
} from './sync.js';

/**
 * A minimal in-memory server implementing the same push/pull contract as the
 * backend sync service: idempotent by clientId, stock validation for sales,
 * cursor-based pull. Used to prove cross-device synchronization without a DB.
 */
class FakeServer {
  private companies = new Map<
    string,
    { records: Map<string, Record<string, any>>; seen: Set<string> }
  >();
  private clock = Date.parse('2026-01-01T00:00:00Z');

  private tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  private state(businessId: string) {
    let s = this.companies.get(businessId);
    if (!s) {
      s = { records: new Map(), seen: new Set() };
      this.companies.set(businessId, s);
    }
    return s;
  }

  push(req: SyncPushRequest): SyncPushResponse {
    const s = this.state(req.businessId);
    const results: SyncPushResult[] = req.operations.map((op) => this.apply(s, op));
    return { serverTime: new Date(this.clock).toISOString(), results };
  }

  private apply(
    s: { records: Map<string, Record<string, any>>; seen: Set<string> },
    op: SyncOperation,
  ): SyncPushResult {
    if (s.seen.has(op.clientId)) {
      return {
        clientId: op.clientId,
        entityId: op.entityId,
        status: 'duplicate',
        entity: s.records.get(op.entityId),
      };
    }
    if (op.entity === 'sale') {
      const lines = (op.payload.lines as { productId: string; quantity: number }[]) ?? [];
      for (const line of lines) {
        const product = s.records.get(line.productId);
        if (!product) {
          return { clientId: op.clientId, entityId: op.entityId, status: 'conflict', reason: 'unknown product' };
        }
        if ((product.stock as number) < line.quantity) {
          return {
            clientId: op.clientId,
            entityId: op.entityId,
            status: 'conflict',
            reason: 'insufficient stock',
            entity: product,
          };
        }
      }
      const at = this.tick();
      for (const line of lines) {
        const product = s.records.get(line.productId)!;
        product.stock = (product.stock as number) - line.quantity;
        product.updatedAt = at;
      }
      s.seen.add(op.clientId);
      const record = { id: op.entityId, entity: 'sale', ...op.payload, updatedAt: at };
      s.records.set(op.entityId, record);
      return { clientId: op.clientId, entityId: op.entityId, status: 'applied', entity: record };
    }
    if (op.entity === 'purchase') {
      const at = this.tick();
      const items = (op.payload.items as { productId: string; quantity: number }[]) ?? [];
      for (const item of items) {
        const product = s.records.get(item.productId);
        if (product) {
          product.stock = (product.stock as number) + item.quantity;
          product.updatedAt = at;
        }
      }
      s.seen.add(op.clientId);
      const record = { id: op.entityId, entity: 'purchase', ...op.payload, updatedAt: at };
      s.records.set(op.entityId, record);
      return { clientId: op.clientId, entityId: op.entityId, status: 'applied', entity: record };
    }
    const at = this.tick();
    s.seen.add(op.clientId);
    const record = { id: op.entityId, entity: op.entity, ...op.payload, updatedAt: at };
    s.records.set(op.entityId, record);
    return { clientId: op.clientId, entityId: op.entityId, status: 'applied', entity: record };
  }

  pull(businessId: string, _deviceId: string, since: string | null): SyncPullResponse {
    const s = this.state(businessId);
    const cursor = this.tick();
    const changes: SyncPullChanges = {
      products: [],
      customers: [],
      suppliers: [],
      sales: [],
      purchases: [],
      payments: [],
      expenses: [],
      stockMovements: [],
    };
    const bucket: Record<string, keyof SyncPullChanges> = {
      product: 'products',
      customer: 'customers',
      supplier: 'suppliers',
      sale: 'sales',
      purchase: 'purchases',
      payment: 'payments',
      expense: 'expenses',
    };
    for (const rec of s.records.values()) {
      if (since && String(rec.updatedAt) <= since) continue;
      const key = bucket[rec.entity as string];
      if (key) changes[key].push({ ...rec });
    }
    return { serverTime: cursor, cursor, changes };
  }
}

class InMemoryDevice implements SyncAdapter {
  pending: SyncOperation[] = [];
  local: Record<string, Record<string, any>> = {};
  conflicts: string[] = [];
  failed = new Map<string, string>();
  lastSyncedAt: string | null = null;

  constructor(
    public deviceId: string,
    public businessId: string,
  ) {}

  enqueue(op: Omit<SyncOperation, 'deviceId'>) {
    this.pending.push({ ...op, deviceId: this.deviceId });
  }

  async listPendingOperations() {
    return [...this.pending];
  }
  async markSynced(clientIds: string[]) {
    const set = new Set(clientIds);
    this.pending = this.pending.filter((o) => !set.has(o.clientId));
  }
  async markFailed(clientId: string, reason: string) {
    this.failed.set(clientId, reason);
  }
  async applyConflict(entityId: string, serverEntity: Record<string, unknown> | undefined, reason: string) {
    this.conflicts.push(reason);
    if (serverEntity) this.local[entityId] = serverEntity;
  }
  async getLastSyncedAt() {
    return this.lastSyncedAt;
  }
  async setLastSyncedAt(cursor: string) {
    this.lastSyncedAt = cursor;
  }
  async applyPull(pull: SyncPullResponse) {
    for (const list of Object.values(pull.changes)) {
      for (const rec of list) this.local[String(rec.id)] = rec;
    }
  }
  async getDeviceId() {
    return this.deviceId;
  }
  async getBusinessId() {
    return this.businessId;
  }
}

function transportFor(server: FakeServer): SyncTransport {
  return {
    push: async (req) => server.push(req),
    pull: async (biz, dev, since) => server.pull(biz, dev, since),
  };
}

describe('offline sync across Windows and Android', () => {
  it('propagates a purchase made on Windows to Android and a sale made on Android to Windows', async () => {
    const server = new FakeServer();
    const transport = transportFor(server);
    const windows = new InMemoryDevice('win-device', 'biz_1');
    const android = new InMemoryDevice('android-device', 'biz_1');
    const winEngine = new SyncEngine(windows, transport, { retryBaseMs: 1 });
    const droidEngine = new SyncEngine(android, transport, { retryBaseMs: 1 });

    // Windows adds a product (starting stock 0) and records a purchase of 50 bags of rice.
    windows.enqueue({
      clientId: 'win-prod-1',
      entity: 'product',
      op: 'create',
      entityId: 'prod-rice',
      payload: { name: 'Rice ABC', stock: 0 },
      createdAt: '2026-01-01T00:00:00Z',
    });
    windows.enqueue({
      clientId: 'win-purchase-1',
      entity: 'purchase',
      op: 'create',
      entityId: 'purchase-1',
      payload: { reference: 'SUP-1', items: [{ productId: 'prod-rice', quantity: 50 }] },
      createdAt: '2026-01-01T00:01:00Z',
    });
    const winSync = await winEngine.sync();
    expect(winSync.applied).toBe(2);
    expect(windows.pending.length).toBe(0);

    // Android syncs and receives the product with stock 50 and the purchase.
    await droidEngine.sync();
    expect(android.local['prod-rice']?.stock).toBe(50);
    expect(android.local['purchase-1']).toBeTruthy();

    // Android sells 5 bags offline, then syncs.
    android.enqueue({
      clientId: 'droid-sale-1',
      entity: 'sale',
      op: 'create',
      entityId: 'sale-1',
      payload: { lines: [{ productId: 'prod-rice', quantity: 5 }], total: 12500 },
      createdAt: '2026-01-01T00:05:00Z',
    });
    const droidSync = await droidEngine.sync();
    expect(droidSync.applied).toBe(1);

    // Windows syncs again and sees the sale and the updated stock.
    await winEngine.sync();
    expect(windows.local['prod-rice']?.stock).toBe(45);
    expect(windows.local['sale-1']).toBeTruthy();
  });

  it('does not apply the same operation twice (idempotency)', async () => {
    const server = new FakeServer();
    const windows = new InMemoryDevice('win', 'biz_1');
    const transport = transportFor(server);
    const engine = new SyncEngine(windows, transport, { retryBaseMs: 1 });

    windows.enqueue({
      clientId: 'win-prod-1',
      entity: 'product',
      op: 'create',
      entityId: 'prod-1',
      payload: { name: 'Sugar', stock: 0 },
      createdAt: '2026-01-01T00:00:00Z',
    });
    await engine.sync();

    const purchaseOp: SyncOperation = {
      clientId: 'win-purchase-1',
      entity: 'purchase',
      op: 'create',
      entityId: 'purchase-1',
      payload: { items: [{ productId: 'prod-1', quantity: 10 }] },
      createdAt: '2026-01-01T00:01:00Z',
      deviceId: 'win',
    };
    // First push applied.
    const first = server.push({ businessId: 'biz_1', deviceId: 'win', operations: [purchaseOp] });
    expect(first.results[0]!.status).toBe('applied');
    // Re-push the same operation (simulating a retry after an interrupted sync).
    const second = server.push({ businessId: 'biz_1', deviceId: 'win', operations: [purchaseOp] });
    expect(second.results[0]!.status).toBe('duplicate');

    // Stock must only have been added once.
    const pull = server.pull('biz_1', 'win', null);
    const product = pull.changes.products.find((p) => p.id === 'prod-1');
    expect(product?.stock).toBe(10);
  });

  it('keeps pending operations when the network is down', async () => {
    const failing: SyncTransport = {
      push: async () => {
        throw new Error('network down');
      },
      pull: async () => {
        throw new Error('network down');
      },
    };
    const device = new InMemoryDevice('win', 'biz_1');
    const engine = new SyncEngine(device, failing, { maxRetries: 2, retryBaseMs: 1 });
    device.enqueue({
      clientId: 'op-1',
      entity: 'sale',
      op: 'create',
      entityId: 'sale-1',
      payload: { lines: [] },
      createdAt: '2026-01-01T00:00:00Z',
    });

    const summary = await engine.sync();
    expect(summary.failed).toBe(1);
    expect(summary.error).toBeTruthy();
    // The locally saved sale must not be lost.
    expect(device.pending.length).toBe(1);
  });

  it('resolves stock conflicts using the server canonical state', async () => {
    const server = new FakeServer();
    const transport = transportFor(server);
    const android = new InMemoryDevice('android', 'biz_1');
    const engine = new SyncEngine(android, transport, { retryBaseMs: 1 });

    android.enqueue({
      clientId: 'p-1',
      entity: 'product',
      op: 'create',
      entityId: 'prod-1',
      payload: { name: 'Oil', stock: 5 },
      createdAt: '2026-01-01T00:00:00Z',
    });
    await engine.sync();

    android.enqueue({
      clientId: 's-1',
      entity: 'sale',
      op: 'create',
      entityId: 'sale-1',
      payload: { lines: [{ productId: 'prod-1', quantity: 9 }] },
      createdAt: '2026-01-01T00:02:00Z',
    });
    const summary = await engine.sync();
    expect(summary.conflicts).toBe(1);
    expect(android.conflicts[0]).toBe('insufficient stock');
    // Server stock is untouched and the device adopted the canonical product.
    expect(android.local['prod-1']?.stock).toBe(5);
    expect(android.pending.length).toBe(0);
  });
});
