import { db } from '../lib/db';
import { makeId } from '../lib/format';
import type { AuditChange, AuditLog } from '../types';

export const HISTORY_TABLES = [
  'categories', 'accounts', 'cards', 'transactions', 'purchases', 'installments', 'invoicePayments', 'transfers',
  'debtors', 'debtorPayments', 'reserves', 'reserveMovements', 'reserveClosings', 'monthlyBudgets', 'months', 'investments',
  'investmentMovements', 'cdiRates', 'cdiAccruals', 'settings', 'wishlistPurchases', 'recurringTransactions', 'transactionTemplates',
] as const;

export type HistoryTableName = typeof HISTORY_TABLES[number];
export type HistorySnapshot = Record<HistoryTableName, unknown[]>;

const AUDITED_TABLES = [
  'transactions', 'purchases', 'installments', 'debtors', 'debtorPayments', 'invoicePayments', 'reserveMovements',
] as const;

export async function captureHistorySnapshot(): Promise<HistorySnapshot> {
  const entries = await Promise.all(HISTORY_TABLES.map(async (name) => [name, await db.table(name).toArray()] as const));
  return Object.fromEntries(entries) as HistorySnapshot;
}

export async function restoreHistorySnapshot(snapshot: HistorySnapshot) {
  const tables = HISTORY_TABLES.map((name) => db.table(name));
  await db.transaction('rw', tables, async () => {
    for (const name of HISTORY_TABLES) {
      const table = db.table(name);
      await table.clear();
      const records = snapshot[name] as any[];
      if (records.length) await table.bulkPut(records);
    }
  });
}

function recordName(value: unknown) {
  if (!value || typeof value !== 'object') return 'registro';
  const item = value as Record<string, unknown>;
  return String(item.description || item.person || item.name || 'registro');
}

function summarize(changes: AuditChange[]) {
  const main = changes.find((change) => change.table === 'transactions' || change.table === 'purchases' || change.table === 'debtors');
  if (!main) return 'Alteração em dados financeiros';
  const kind = main.table === 'transactions' ? 'Movimentação' : main.table === 'purchases' ? 'Compra no crédito' : 'Dívida';
  const verb = main.before === undefined ? 'criada' : main.after === undefined ? 'excluída' : 'alterada';
  return `${kind} ${verb}: ${recordName(main.after ?? main.before)}`;
}

export async function addPersistentHistory(before: HistorySnapshot, after: HistorySnapshot) {
  const changes: AuditChange[] = [];
  for (const tableName of AUDITED_TABLES) {
    const oldRows = (before[tableName] ?? []) as Array<Record<string, unknown>>;
    const newRows = (after[tableName] ?? []) as Array<Record<string, unknown>>;
    const oldMap = new Map(oldRows.map((row) => [String(row.id), row]));
    const newMap = new Map(newRows.map((row) => [String(row.id), row]));
    const ids = new Set([...oldMap.keys(), ...newMap.keys()]);
    for (const entityId of ids) {
      const oldValue = oldMap.get(entityId);
      const newValue = newMap.get(entityId);
      if (JSON.stringify(oldValue) === JSON.stringify(newValue)) continue;
      changes.push({
        table: tableName,
        entityId,
        ...(oldValue === undefined ? {} : { before: oldValue }),
        ...(newValue === undefined ? {} : { after: newValue }),
      });
    }
  }
  if (!changes.length) return;
  const entry: AuditLog = {
    id: makeId(),
    createdAt: new Date().toISOString(),
    summary: summarize(changes),
    changes,
  };
  await db.auditLogs.add(entry);
  const all = await db.auditLogs.orderBy('createdAt').toArray();
  if (all.length > 250) await db.auditLogs.bulkDelete(all.slice(0, all.length - 250).map((item) => item.id));
}

export async function restoreAuditLog(id: string) {
  const entry = await db.auditLogs.get(id);
  if (!entry) throw new Error('Registro do histórico não encontrado.');
  const allowed = new Set<string>(AUDITED_TABLES);
  if (entry.changes.some((change) => !allowed.has(change.table))) throw new Error('Este registro contém dados que não podem ser restaurados por aqui.');
  const tables = [...new Set(entry.changes.map((change) => db.table(change.table)))];
  await db.transaction('rw', tables, async () => {
    for (const change of entry.changes) {
      const table = db.table(change.table);
      if (change.before === undefined) await table.delete(change.entityId);
      else await table.put(change.before as Record<string, unknown>);
    }
  });
}
