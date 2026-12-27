import * as SQLite from 'expo-sqlite';
import {
  SyncEngine,
  type SyncAdapter,
  type SyncOperation,
  type SyncPullResponse,
  type SyncTransport,
} from '@benixms/shared/sync';
import { api } from './api';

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

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('benixms.db');
      await db.execAsync(SCHEMA);
      return db;
    })();
  }
  return dbPromise;
}

export async function getDeviceId(): Promise<string> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = 'deviceId'");
  if (row?.value) return row.value;
  const id = `android-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('deviceId', ?)", id);
  return id;
}

/** Queue a locally saved operation so it survives offline periods. */
export async function enqueueOperation(op: Omit<SyncOperation, 'deviceId'>): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO pending_ops (client_id, entity, op, entity_id, payload, created_at) VALUES (?,?,?,?,?,?)',
    op.clientId,
    op.entity,
    op.op,
    op.entityId,
    JSON.stringify(op.payload),
    op.createdAt,
  );
}

export async function pendingCount(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM pending_ops');
  return row?.c ?? 0;
}

export async function getLocalEntities(entityType: string): Promise<unknown[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ data: string }>(
    'SELECT data FROM local_entities WHERE entity_type = ? ORDER BY updated_at DESC',
    entityType,
  );
  return rows.map((r) => JSON.parse(r.data));
}

async function upsertLocal(entityType: string, id: string, data: unknown, updatedAt: string) {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO local_entities (entity_type, id, data, updated_at) VALUES (?,?,?,?)',
    entityType,
    id,
    JSON.stringify(data),
    updatedAt,
  );
}

export function createMobileSyncEngine(businessId: string): SyncEngine {
  const adapter: SyncAdapter = {
    async listPendingOperations() {
      const db = await getDb();
      const rows = await db.getAllAsync<{
        client_id: string;
        entity: string;
        op: string;
        entity_id: string;
        payload: string;
        created_at: string;
      }>('SELECT * FROM pending_ops ORDER BY created_at ASC');
      const deviceId = await getDeviceId();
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
      for (const id of clientIds) await db.runAsync('DELETE FROM pending_ops WHERE client_id = ?', id);
    },
    async markFailed(clientId, reason) {
      const db = await getDb();
      await db.runAsync('UPDATE pending_ops SET attempts = attempts + 1, last_error = ? WHERE client_id = ?', reason, clientId);
    },
    async applyConflict(entityId, serverEntity) {
      if (serverEntity) await upsertLocal('product', entityId, serverEntity, new Date().toISOString());
    },
    async getLastSyncedAt() {
      const db = await getDb();
      const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = 'lastSyncedAt'");
      return row?.value ?? null;
    },
    async setLastSyncedAt(cursor) {
      const db = await getDb();
      await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('lastSyncedAt', ?)", cursor);
    },
    async applyPull(pull: SyncPullResponse) {
      const now = new Date().toISOString();
      for (const p of pull.changes.products) await upsertLocal('product', String(p.id), p, now);
      for (const c of pull.changes.customers) await upsertLocal('customer', String(c.id), c, now);
      for (const s of pull.changes.suppliers) await upsertLocal('supplier', String(s.id), s, now);
      for (const s of pull.changes.sales) await upsertLocal('sale', String(s.id), s, now);
      for (const p of pull.changes.purchases) await upsertLocal('purchase', String(p.id), p, now);
      for (const p of pull.changes.payments) await upsertLocal('payment', String(p.id), p, now);
      for (const e of pull.changes.expenses) await upsertLocal('expense', String(e.id), e, now);
    },
    async getDeviceId() {
      return getDeviceId();
    },
    async getBusinessId() {
      return businessId;
    },
  };
  const transport: SyncTransport = {
    push: (req) => api.syncPush(businessId, req),
    pull: (biz, dev, since) => api.syncPull(biz, dev, since),
  };
  return new SyncEngine(adapter, transport);
}
