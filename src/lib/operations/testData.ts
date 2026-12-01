import { db, initializeDatabase } from '../db';

export async function clearTestData() {
  const tables = [
    'categories', 'accounts', 'cards', 'transactions', 'purchases', 'installments', 'invoicePayments', 'transfers',
    'debtors', 'debtorPayments', 'reserves', 'reserveMovements', 'reserveClosings', 'monthlyBudgets', 'months', 'investments',
    'investmentMovements', 'cdiRates', 'cdiAccruals', 'settings', 'wishlistPurchases', 'recurringTransactions', 'transactionTemplates', 'auditLogs',
  ] as const;
  await db.transaction('rw', tables.map((name) => db.table(name)), async () => {
    for (const name of tables) await db.table(name).clear();
  });
  await initializeDatabase();
}
