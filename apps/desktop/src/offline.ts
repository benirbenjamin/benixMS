import { Database } from '@tauri-apps/plugin-sql';
import {
  SyncEngine,
  type SyncAdapter,
  type SyncOperation,
  type SyncPullResponse,
  type SyncTransport,
} from '@benixms/shared';
import { BenixClient } from '@benixms/api-client';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS local_entities (
  entity_type TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, id)
);
CREATE TABLE IF NOT EXISTS pending_ops (
  client_id TEXT PRIMARY KEY, entity TEXT NOT NULL, op TEXT NOT NULL, entity_id TEXT NOT NULL,
  payload TEXT NOT NULL, created_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

let dbPromise: Promise<Database> | null = null;

export function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await Database.load('sqlite:benixms.db');
      for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) {
        await db.execute(stmt);
      }
      return db;
    })();
  }
  return dbPromise;
}

/** Queue a local operation (e.g. a sale recorded while offline). */
export async function enqueueOperation(op: Omit<SyncOperation, 'deviceId'>): Promise<void> {
  const db = await getDb();
  await db.execute(
    'INSERT OR REPLACE INTO pending_ops (client_id, entity, op, entity_id, payload, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [op.clientId, op.entity, op.op, op.entityId, JSON.stringify(op.payload), op.createdAt],
  );
}

/** Save the latest canonical entity returned by the server. */
export async function upsertLocalEntity(entityType: string, id: string, data: unknown, updatedAt: string) {
  const db = await getDb();
  await db.execute(
    'INSERT OR REPLACE INTO local_entities (entity_type, id, data, updated_at) VALUES ($1,$2,$3,$4)',
    [entityType, id, JSON.stringify(data), updatedAt],
  );
}

export async function getLocalEntities(entityType: string): Promise<unknown[]> {
  const db = await getDb();
  const rows = await db.select<{ data: string }[]>(
    'SELECT data FROM local_entities WHERE entity_type = $1 ORDER BY updated_at DESC',
    [entityType],
  );
  return rows.map((r) => JSON.parse(r.data));
}

export function createTauriSyncAdapter(businessId: string, deviceId: string): SyncAdapter {
  return {
    async listPendingOperations() {
      const db = await getDb();
      const rows = await db.select<
        { client_id: string; entity: string; op: string; entity_id: string; payload: string; created_at: string }[]
      >('SELECT * FROM pending_ops ORDER BY created_at ASC');
      return rows.map(
        (r): SyncOperation => ({
          clientId: r.client_id,
          entity: r.entity as SyncOperation['entity'],
          op: r.op as SyncOperation['op'],
          entityId: r.entity_id,
          payload: JSON.parse(r.payload),
          createdAt: r.created_at,
          deviceId,
        }),
      );
    },
    async markSynced(clientIds) {
      const db = await getDb();
      for (const id of clientIds) {
        await db.execute('DELETE FROM pending_ops WHERE client_id = $1', [id]);
      }
    },
    async markFailed(clientId, reason) {
      const db = await getDb();
      await db.execute(
        'UPDATE pending_ops SET attempts = attempts + 1, last_error = $1 WHERE client_id = $2',
        [reason, clientId],
      );
    },
    async applyConflict(entityId, serverEntity) {
      if (serverEntity) {
        await upsertLocalEntity('product', entityId, serverEntity, new Date().toISOString());
      }
    },
    async getLastSyncedAt() {
      const db = await getDb();
      const rows = await db.select<{ value: string }[]>("SELECT value FROM meta WHERE key = 'lastSyncedAt'");
      return rows[0]?.value ?? null;
    },
    async setLastSyncedAt(cursor) {
      const db = await getDb();
      await db.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('lastSyncedAt', $1)", [cursor]);
    },
    async applyPull(pull: SyncPullResponse) {
      const now = new Date().toISOString();
      for (const p of pull.changes.products) await upsertLocalEntity('product', String(p.id), p, now);
      for (const c of pull.changes.customers) await upsertLocalEntity('customer', String(c.id), c, now);
      for (const s of pull.changes.suppliers) await upsertLocalEntity('supplier', String(s.id), s, now);
      for (const s of pull.changes.sales) await upsertLocalEntity('sale', String(s.id), s, now);
      for (const p of pull.changes.purchases) await upsertLocalEntity('purchase', String(p.id), p, now);
      for (const p of pull.changes.payments) await upsertLocalEntity('payment', String(p.id), p, now);
      for (const e of pull.changes.expenses) await upsertLocalEntity('expense', String(e.id), e, now);
    },
    async getDeviceId() {
      const db = await getDb();
      const rows = await db.select<{ value: string }[]>("SELECT value FROM meta WHERE key = 'deviceId'");
      if (rows[0]?.value) return rows[0].value;
      const id = `desktop-${crypto.randomUUID()}`;
      await db.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('deviceId', $1)", [id]);
      return id;
    },
    async getBusinessId() {
      return businessId;
    },
  };
}

/** Create a sync engine wired to the shared backend sync endpoints. */
export function createTauriSyncEngine(api: BenixClient, businessId: string, deviceId: string): SyncEngine {
  const adapter = createTauriSyncAdapter(businessId, deviceId);
  const transport: SyncTransport = {
    push: (req) => api.syncPush(businessId, req),
    pull: (biz, dev, since) => api.syncPull(biz, dev, since),
  };
  return new SyncEngine(adapter, transport);
}
