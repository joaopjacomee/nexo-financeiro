import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';

export async function saveAccount(input: Omit<Account, 'id' | 'createdAt'> & { id?: string }) {
  if (!input.name.trim()) throw new Error('Informe o nome da conta.');
  if (!Number.isSafeInteger(input.initialBalanceCents)) throw new Error('Saldo inicial inválido.');
  const value: Account = { ...input, id: input.id ?? makeId(), createdAt: new Date().toISOString() };
  await db.accounts.put(value);
  return value;
}

export async function deleteAccount(accountId: string) {
  // Delete all account-linked records in one Dexie transaction. Calling the
  // individual delete helpers here opened nested transactions and could leave
  // the account undeleted when a related record was present.
  await db.transaction(
    'rw',
    [db.accounts, db.transactions, db.transfers, db.invoicePayments, db.installments,
      db.debtors, db.debtorPayments, db.investmentMovements, db.investments],
    async () => {
      const account = await db.accounts.get(accountId);
      if (!account) return;

      const [accountTransactions, transfers, invoicePayments, debtors, investmentMovements] = await Promise.all([
        db.transactions.where('accountId').equals(accountId).toArray(),
        db.transfers.toArray().then((items) => items.filter((item) => item.fromAccountId === accountId || item.toAccountId === accountId)),
        db.invoicePayments.where('accountId').equals(accountId).toArray(),
        db.debtors.where('originAccountId').equals(accountId).toArray(),
        db.investmentMovements.where('accountId').equals(accountId).toArray(),
      ]);

      const debtorIds = new Set(debtors.map((item) => item.id));
      const relatedDebtorPayments = await db.debtorPayments.toArray().then((items) =>
        items.filter((item) => debtorIds.has(item.debtorId) || item.accountId === accountId)
      );
      const linkedTransactionIds = [
        ...debtors.map((item) => item.linkedTransactionId),
        ...relatedDebtorPayments.map((item) => item.linkedTransactionId),
      ].filter((id): id is string => Boolean(id));
      const transactionIds = new Set([...accountTransactions.map((item) => item.id), ...linkedTransactionIds]);

      for (const payment of invoicePayments) {
        for (const allocation of payment.allocations ?? []) {
          const installment = await db.installments.get(allocation.installmentId);
          if (installment) {
            await db.installments.update(installment.id, {
              paidCents: Math.max(0, installment.paidCents - allocation.amountCents),
            });
          }
        }
      }

      await db.transactions.bulkDelete([...transactionIds]);
      await db.transfers.bulkDelete(transfers.map((item) => item.id));
      await db.invoicePayments.bulkDelete(invoicePayments.map((item) => item.id));
      await db.debtorPayments.bulkDelete(relatedDebtorPayments.map((item) => item.id));
      await db.debtors.bulkDelete([...debtorIds]);
      await db.investmentMovements.bulkDelete(investmentMovements.map((item) => item.id));

      const affectedInvestmentIds = new Set(investmentMovements.map((item) => item.investmentId));
      for (const investmentId of affectedInvestmentIds) {
        const investment = await db.investments.get(investmentId);
        if (!investment) continue;
        const remaining = await db.investmentMovements.where('investmentId').equals(investmentId).toArray();
        const balanceCents = remaining.reduce(
          (sum, move) => sum + (move.type === 'contribution' ? move.amountCents : -move.amountCents),
          investment.initialCents,
        );
        await db.investments.update(investmentId, { balanceCents: Math.max(0, balanceCents) });
      }

      await db.accounts.delete(accountId);
    },
  );
}

export async function createTransfer(input: { fromAccountId: string; toAccountId: string; amountCents: number; date: string; description?: string }) {
  if (input.fromAccountId === input.toAccountId) throw new Error('Escolha contas diferentes.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Valor de transferência inválido.');
  const [from, to] = await Promise.all([db.accounts.get(input.fromAccountId), db.accounts.get(input.toAccountId)]);
  if (!from || !to) throw new Error('Conta de origem ou destino inválida.');
  await db.transfers.add({ id: makeId(), ...input });
}

export async function deleteTransfer(transferId: string) {
  await db.transfers.delete(transferId);
}

