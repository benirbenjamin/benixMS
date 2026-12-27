/**
 * Offline sync protocol shared by Windows (Tauri), Android (Expo) and the web app.
 * Each device keeps its own SQLite database and exchanges operations with the
 * central backend. Nothing is ever pushed to another device directly.
 */

export type SyncEntity =
  | 'product'
  | 'customer'
  | 'supplier'
  | 'sale'
  | 'purchase'
  | 'payment'
  | 'expense'
  | 'stock_adjustment'
  | 'stock_transfer';

export type SyncOpType = 'create' | 'update' | 'delete';

export interface SyncOperation<T = Record<string, unknown>> {
  /** Idempotency key generated on the device. */
  clientId: string;
  entity: SyncEntity;
  op: SyncOpType;
  /** Entity id (UUID) generated on the device so offline creates need no server round-trip. */
  entityId: string;
  payload: T;
  /** Device timestamp (ISO). Used for ordering, not for trust. */
  createdAt: string;
  deviceId: string;
}

export interface SyncPushRequest {
  businessId: string;
  deviceId: string;
  operations: SyncOperation[];
}

export type SyncResultStatus = 'applied' | 'duplicate' | 'conflict' | 'failed';

export interface SyncPushResult {
  clientId: string;
  entityId: string;
  status: SyncResultStatus;
  reason?: string;
  /** Server-canonical entity snapshot when applied/duplicate. */
  entity?: Record<string, unknown>;
}

export interface SyncPushResponse {
  serverTime: string;
  results: SyncPushResult[];
}

export interface SyncPullChanges {
  products: Record<string, unknown>[];
  customers: Record<string, unknown>[];
  suppliers: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  purchases: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  expenses: Record<string, unknown>[];
  stockMovements: Record<string, unknown>[];
}

export interface SyncPullResponse {
  serverTime: string;
  /** Opaque cursor (ISO server timestamp) to pass as `since` next time. */
  cursor: string;
  changes: SyncPullChanges;
}

export interface SyncAdapter {
  listPendingOperations(): Promise<SyncOperation[]>;
  markSynced(clientIds: string[]): Promise<void>;
  markFailed(clientId: string, reason: string): Promise<void>;
  /** Called on conflict so the device can adopt the server's canonical state. */
  applyConflict(entityId: string, serverEntity: Record<string, unknown> | undefined, reason: string): Promise<void>;
  getLastSyncedAt(): Promise<string | null>;
  setLastSyncedAt(cursor: string): Promise<void>;
  /** Apply the full pull response (the adapter writes `response.changes` locally). */
  applyPull(response: SyncPullResponse): Promise<void>;
  getDeviceId(): Promise<string>;
  getBusinessId(): Promise<string>;
}

export interface SyncTransport {
  push(req: SyncPushRequest): Promise<SyncPushResponse>;
  pull(businessId: string, deviceId: string, since: string | null): Promise<SyncPullResponse>;
}

export interface SyncSummary {
  pushed: number;
  applied: number;
  duplicates: number;
  conflicts: number;
  failed: number;
  pulled: boolean;
  serverTime: string | null;
  error?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SyncEngineOptions {
  maxRetries?: number;
  retryBaseMs?: number;
  batchSize?: number;
}

/**
 * Drives one sync cycle: push pending local operations (idempotent, batch by batch),
 * then pull remote changes since the last cursor.
 *
 * Safety guarantees:
 * - Pending operations are only cleared after the backend acknowledges them as
 *   `applied` or `duplicate` (never on network failure), so local transactions
 *   are never lost when the connection drops.
 * - Idempotency is enforced by `clientId` + entity id on the server.
 */
export class SyncEngine {
  private readonly maxRetries: number;
  private readonly retryBaseMs: number;
  private readonly batchSize: number;

  constructor(
    private readonly adapter: SyncAdapter,
    private readonly transport: SyncTransport,
    opts: SyncEngineOptions = {},
  ) {
    this.maxRetries = opts.maxRetries ?? 3;
    this.retryBaseMs = opts.retryBaseMs ?? 500;
    this.batchSize = opts.batchSize ?? 100;
  }

  async sync(): Promise<SyncSummary> {
    const summary: SyncSummary = {
      pushed: 0,
      applied: 0,
      duplicates: 0,
      conflicts: 0,
      failed: 0,
      pulled: false,
      serverTime: null,
    };

    let deviceId = '';
    let businessId = '';
    try {
      deviceId = await this.adapter.getDeviceId();
      businessId = await this.adapter.getBusinessId();
    } catch (e) {
      summary.error = `cannot read device context: ${(e as Error).message}`;
      return summary;
    }

    // 1. Push pending operations in chronological order.
    let pending: SyncOperation[] = [];
    try {
      pending = (await this.adapter.listPendingOperations()).sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );
    } catch (e) {
      summary.error = `cannot read pending operations: ${(e as Error).message}`;
      return summary;
    }

    for (let i = 0; i < pending.length; i += this.batchSize) {
      const batch = pending.slice(i, i + this.batchSize);
      summary.pushed += batch.length;
      const response = await this.pushWithRetry(businessId, deviceId, batch);
      if (!response) {
        summary.failed += batch.length;
        summary.error = 'push failed after retries; pending operations preserved';
        // Do NOT clear pending — the next sync will retry them.
        return summary;
      }
      summary.serverTime = response.serverTime;

      const synced: string[] = [];
      for (const r of response.results) {
        if (r.status === 'applied') {
          summary.applied++;
          synced.push(r.clientId);
        } else if (r.status === 'duplicate') {
          summary.duplicates++;
          synced.push(r.clientId);
        } else if (r.status === 'conflict') {
          summary.conflicts++;
          await this.adapter.applyConflict(r.entityId, r.entity, r.reason ?? 'conflict');
          // Conflict ops are resolved locally (server state adopted) and cleared.
          synced.push(r.clientId);
        } else {
          summary.failed++;
          await this.adapter.markFailed(r.clientId, r.reason ?? 'failed');
        }
      }
      if (synced.length > 0) await this.adapter.markSynced(synced);
    }

    // 2. Pull remote changes since last successful sync.
    try {
      const since = await this.adapter.getLastSyncedAt();
      const pull = await this.transport.pull(businessId, deviceId, since);
      await this.adapter.applyPull(pull);
      await this.adapter.setLastSyncedAt(pull.cursor);
      summary.pulled = true;
      summary.serverTime = pull.serverTime;
    } catch (e) {
      summary.error = `pull failed: ${(e as Error).message}`;
    }

    return summary;
  }

  private async pushWithRetry(
    businessId: string,
    deviceId: string,
    batch: SyncOperation[],
  ): Promise<SyncPushResponse | null> {
    let attempt = 0;
    while (attempt <= this.maxRetries) {
      try {
        return await this.transport.push({ businessId, deviceId, operations: batch });
      } catch {
        attempt++;
        if (attempt > this.maxRetries) return null;
        await sleep(this.retryBaseMs * 2 ** (attempt - 1));
      }
    }
    return null;
  }
}
