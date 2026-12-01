import { db, initializeDatabase } from '../lib/db';

export const HISTORY_TABLES = [
  'categories', 'accounts', 'cards', 'transactions', 'purchases', 'installments', 'invoicePayments', 'transfers',
  'debtors', 'debtorPayments', 'reserves', 'reserveMovements', 'reserveClosings', 'monthlyBudgets', 'months', 'investments',
  'investmentMovements', 'cdiRates', 'cdiAccruals', 'settings', 'wishlistPurchases', 'recurringTransactions', 'transactionTemplates',
] as const;

export type HistoryTableName = typeof HISTORY_TABLES[number];

export type HistorySnapshot = Record<HistoryTableName, unknown[]>;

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
