import { db, initializeDatabase } from '../db';
import { allocateInvoicePayment, calculateDailyCdiRate, calculateDailyReserveRate, calculateReserveWithdrawalImpactCents, calculateUnpaidCardCommitmentCents, isBrazilBankBusinessDay, isMonthInAccountingPeriod, mergeBackupRecords, splitInstallmentCents, FINANCIAL_START_MONTH, isTransactionVisibleByDate } from '../calculations';

export async function exportBackup() {
  const tables = [
    'categories', 'accounts', 'cards', 'transactions', 'purchases', 'installments', 'invoicePayments', 'transfers',
    'debtors', 'debtorPayments', 'reserves', 'reserveMovements', 'reserveClosings', 'monthlyBudgets', 'months', 'investments',
    'investmentMovements', 'cdiRates', 'cdiAccruals', 'settings', 'wishlistPurchases', 'recurringTransactions', 'transactionTemplates', 'auditLogs',
  ] as const;
  const payload: Record<string, unknown> = { app: 'Nexo', schemaVersion: 5, exportedAt: new Date().toISOString() };
  for (const table of tables) payload[table] = await db.table(table).toArray();
  return payload;
}

export async function restoreBackup(payload: unknown, replace = false) {
  if (!payload || typeof payload !== 'object' || (payload as { app?: string }).app !== 'Nexo') {
    throw new Error('Arquivo de backup inválido ou versão não suportada.');
  }
  const schemaVersion = (payload as { schemaVersion?: number }).schemaVersion;
  if (schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3 && schemaVersion !== 4 && schemaVersion !== 5) throw new Error('Arquivo de backup inválido ou versão não suportada.');
  const tables = [
    'categories', 'accounts', 'cards', 'transactions', 'purchases', 'installments', 'invoicePayments', 'transfers',
    'debtors', 'debtorPayments', 'reserves', 'reserveMovements', 'reserveClosings', 'monthlyBudgets', 'months', 'investments',
    'investmentMovements', 'cdiRates', 'cdiAccruals', 'settings', 'wishlistPurchases', 'recurringTransactions', 'transactionTemplates', 'auditLogs',
  ] as const;
  const data = payload as Record<string, unknown>;
  for (const table of tables) {
    if (table === 'wishlistPurchases' && data[table] === undefined && schemaVersion === 1) data[table] = [];
    if (table === 'reserveClosings' && data[table] === undefined && schemaVersion < 3) data[table] = [];
    if ((table === 'recurringTransactions' || table === 'transactionTemplates') && data[table] === undefined && schemaVersion < 4) data[table] = [];
    if (table === 'auditLogs' && data[table] === undefined && schemaVersion < 5) data[table] = [];
    if (!Array.isArray(data[table])) throw new Error(`Backup sem a coleção ${table}.`);
  }
  await db.transaction('rw', tables.map((table) => db.table(table)), async () => {
    if (replace) for (const table of tables) await db.table(table).clear();
    for (const table of tables) {
      const rows = data[table] as Record<string, unknown>[];
      if (replace) await db.table(table).bulkPut(rows);
      else {
        const key = db.table(table).schema.primKey.keyPath as string;
        const existing = await db.table(table).toArray() as Record<string, unknown>[];
        const merged = mergeBackupRecords(existing, rows, key);
        if (merged.length) await db.table(table).bulkPut(merged);
      }
    }
  });
}

export async function encryptBackup(payload: unknown, password: string) {
  if (password.length < 8) throw new Error('Use uma senha com pelo menos 8 caracteres.');
  const encoder = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(payload)));
  return { format: 'NEXO-AES-GCM-1', salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(ciphertext)) };
}

export async function decryptBackup(envelope: { format?: string; salt: string; iv: string; data: string }, password: string) {
  if (envelope.format !== 'NEXO-AES-GCM-1') throw new Error('Formato criptografado não reconhecido.');
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: fromBase64(envelope.salt), iterations: 250000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, key, fromBase64(envelope.data));
  return JSON.parse(new TextDecoder().decode(plain)) as unknown;
}

export function toBase64(data: Uint8Array) { return btoa(String.fromCharCode(...data)); }

export function fromBase64(data: string) { return Uint8Array.from(atob(data), (char) => char.charCodeAt(0)); }
