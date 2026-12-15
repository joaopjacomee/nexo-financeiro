import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import { calculateDailyReserveRate, calculateReserveAccountImpactCents, FINANCIAL_START_MONTH, isBrazilBankBusinessDay, isExpenseInAccountingPeriod } from '../calculations';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';

const MERCADO_PAGO_ANNUAL_RATE = 14.33;
const MERCADO_PAGO_YIELD_NOTES = 'Rendimento automático do MercadoPago · 14,33% ao ano em 252 dias úteis.';

function normalizeInstitutionName(value: string): string {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]/g, '');
}

function isMercadoPagoAccount(account: Account): boolean {
  return [account.institution, account.name].some((value) => normalizeInstitutionName(value).includes('mercadopago'));
}

function previousIsoDate(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function nextIsoDate(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

/**
 * Credits MercadoPago's daily earnings as normal income transactions.
 * A date-keyed ID and the saved cursor make this safe to run on every app
 * startup and after every local data refresh without duplicating interest.
 */
export async function processMercadoPagoYields(referenceDate = today()): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) return 0;
  let creditedCount = 0;

  await db.transaction(
    'rw',
    [
      db.accounts,
      db.transactions,
      db.transfers,
      db.debtorPayments,
      db.invoicePayments,
      db.investmentMovements,
      db.reserveMovements,
      db.settings,
    ],
    async () => {
      const [
        accounts,
        transactions,
        transfers,
        debtorPayments,
        invoicePayments,
        investmentMovements,
        reserveMovements,
      ] = await Promise.all([
        db.accounts.toArray(),
        db.transactions.toArray(),
        db.transfers.toArray(),
        db.debtorPayments.toArray(),
        db.invoicePayments.toArray(),
        db.investmentMovements.toArray(),
        db.reserveMovements.toArray(),
      ]);

      const dailyRate = calculateDailyReserveRate(MERCADO_PAGO_ANNUAL_RATE);
      const accountsToProcess = accounts.filter(isMercadoPagoAccount);

      const balanceAt = (account: Account, date: string): number => {
        let balance = account.initialBalanceCents;

        for (const item of transactions) {
          if (item.accountId !== account.id || item.date > date || item.status === 'cancelled') continue;
          if (item.type === 'expense' && !isExpenseInAccountingPeriod(item.date)) continue;
          const isActual = item.type === 'income'
            ? item.status === 'received' || item.status === 'paid'
            : item.status === 'paid';
          if (isActual) balance += item.type === 'income' ? item.amountCents : -item.amountCents;
        }

        for (const transfer of transfers) {
          if (transfer.date > date) continue;
          if (transfer.fromAccountId === account.id) balance -= transfer.amountCents;
          if (transfer.toAccountId === account.id) balance += transfer.amountCents;
        }

        for (const payment of debtorPayments) {
          if (payment.accountId === account.id && !payment.linkedTransactionId && payment.date <= date) {
            balance += payment.amountCents;
          }
        }

        for (const payment of invoicePayments) {
          if (payment.accountId === account.id && payment.date <= date && payment.date >= `${FINANCIAL_START_MONTH}-01`) {
            balance -= payment.amountCents;
          }
        }

        for (const movement of investmentMovements) {
          if (movement.accountId !== account.id || movement.date > date) continue;
          balance += movement.type === 'withdrawal' ? movement.amountCents : -movement.amountCents;
        }

        balance += calculateReserveAccountImpactCents(reserveMovements, account.id, date);
        return balance;
      };

      for (const account of accountsToProcess) {
        const settingKey = `mercadoPagoYield:${account.id}`;
        const setting = await db.settings.get(settingKey);
        const storedState = setting?.value && typeof setting.value === 'object'
          ? setting.value as { lastYieldDate?: unknown; remainderCents?: unknown }
          : undefined;
        const storedDate = typeof storedState?.lastYieldDate === 'string'
          && /^\d{4}-\d{2}-\d{2}$/.test(storedState.lastYieldDate)
          ? storedState.lastYieldDate
          : undefined;
        const yesterday = previousIsoDate(referenceDate);
        // On first activation, start with today's accrual only; never backfill months
        // of interest before this feature was enabled.
        const createdDate = account.createdAt.slice(0, 10);
        let lastYieldDate = storedDate ?? (createdDate > yesterday ? createdDate : yesterday);
        let remainderCents = typeof storedState?.remainderCents === 'number'
          && Number.isFinite(storedState.remainderCents)
          && storedState.remainderCents >= 0
          && storedState.remainderCents < 1
          ? storedState.remainderCents
          : 0;

        if (lastYieldDate < referenceDate) {
          let date = nextIsoDate(lastYieldDate);
          while (date <= referenceDate) {
            if (isBrazilBankBusinessDay(date)) {
              // Interest for a business day is based on the balance held through
              // the end of the previous calendar day. Weekend/holiday movements
              // are therefore reflected in the next business day's starting balance.
              const previousDate = previousIsoDate(date);
              const balanceCents = balanceAt(account, previousDate);
              if (balanceCents > 0) {
                const exactYieldCents = balanceCents * dailyRate + remainderCents;
                const amountCents = Math.floor(exactYieldCents);
                remainderCents = exactYieldCents - amountCents;

                if (amountCents > 0) {
                  const id = `mercadopago-yield:${account.id}:${date}`;
                  if (!transactions.some((item) => item.id === id)) {
                    const yieldTransaction: Transaction = {
                      id,
                      type: 'income',
                      description: 'Rendimento MercadoPago',
                      amountCents,
                      date,
                      month: date.slice(0, 7),
                      status: 'received',
                      paymentMode: 'other',
                      accountId: account.id,
                      notes: MERCADO_PAGO_YIELD_NOTES,
                      createdAt: new Date().toISOString(),
                    };
                    await db.transactions.add(yieldTransaction);
                    transactions.push(yieldTransaction);
                    creditedCount += 1;
                  }
                }
              }
            }
            date = nextIsoDate(date);
          }
        }

        await db.settings.put({
          key: settingKey,
          value: { lastYieldDate: referenceDate, remainderCents, annualRatePercent: MERCADO_PAGO_ANNUAL_RATE },
        });
      }
    },
  );

  return creditedCount;
}


export async function saveAccount(input: Omit<Account, 'id' | 'createdAt'> & { id?: string }) {
  if (!input.name.trim()) throw new Error('Informe o nome da conta.');
  if (!Number.isSafeInteger(input.initialBalanceCents)) throw new Error('Saldo inicial inválido.');
  const value: Account = { ...input, id: input.id ?? makeId(), createdAt: new Date().toISOString() };
  await db.accounts.put(value);
  return value;
}

export async function deleteAccount(accountId: string) {
  const account = await db.accounts.get(accountId);
  if (!account) return;

  // Read dependencies before the write transaction. This avoids keeping an
  // IndexedDB transaction open while several related stores are queried.
  const [
    accountTransactions,
    allTransfers,
    invoicePayments,
    allDebtors,
    allDebtorPayments,
    allInvestmentMovements,
    allInvestments,
    allReserveMovements,
    recurringTransactions,
    transactionTemplates,
  ] = await Promise.all([
    db.transactions.where('accountId').equals(accountId).toArray(),
    db.transfers.toArray(),
    db.invoicePayments.where('accountId').equals(accountId).toArray(),
    db.debtors.toArray(),
    db.debtorPayments.toArray(),
    db.investmentMovements.toArray(),
    db.investments.toArray(),
    db.reserveMovements.toArray(),
    db.recurringTransactions.where('accountId').equals(accountId).toArray(),
    db.transactionTemplates.where('accountId').equals(accountId).toArray(),
  ]);

  const accountTransactionIds = new Set(accountTransactions.map((item) => item.id));
  const debtorsToRemove = allDebtors.filter((item) =>
    item.originAccountId === accountId
    || Boolean(item.linkedTransactionId && accountTransactionIds.has(item.linkedTransactionId))
  );
  const debtorIds = new Set(debtorsToRemove.map((item) => item.id));
  const debtorPaymentsToRemove = allDebtorPayments.filter((item) =>
    item.accountId === accountId || debtorIds.has(item.debtorId)
  );

  // Removing an account also removes transactions created by loans/payments
  // tied to it. A repayment is therefore returned to the debtor's open balance.
  const transactionIds = new Set<string>(accountTransactionIds);
  for (const debtor of debtorsToRemove) {
    if (debtor.linkedTransactionId) transactionIds.add(debtor.linkedTransactionId);
  }
  for (const payment of debtorPaymentsToRemove) {
    if (payment.linkedTransactionId) transactionIds.add(payment.linkedTransactionId);
  }

  const transfersToRemove = allTransfers.filter((item) =>
    item.fromAccountId === accountId || item.toAccountId === accountId
  );
  const investmentMovementsToRemove = allInvestmentMovements.filter((item) => item.accountId === accountId);
  const investmentMovementIds = new Set(investmentMovementsToRemove.map((item) => item.id));
  const affectedInvestmentIds = new Set(investmentMovementsToRemove.map((item) => item.investmentId));
  const reserveMovementsToRemove = allReserveMovements.filter((item) =>
    Boolean(item.linkedTransactionId && transactionIds.has(item.linkedTransactionId))
  );
  const recurringIds = new Set(recurringTransactions.map((item) => item.id));
  const templateIds = new Set(transactionTemplates.map((item) => item.id));

  await db.transaction(
    'rw',
    [
      db.accounts, db.transactions, db.transfers, db.invoicePayments, db.installments,
      db.debtors, db.debtorPayments, db.investmentMovements, db.investments,
      db.reserveMovements, db.recurringTransactions, db.transactionTemplates,
    ],
    async () => {
      // Guard against the account being removed by another action meanwhile.
      if (!(await db.accounts.get(accountId))) return;

      // Undo invoice allocations so installment balances do not stay marked as paid
      // after their payment account has been removed.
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

      if (transactionIds.size) await db.transactions.bulkDelete([...transactionIds]);
      if (transfersToRemove.length) await db.transfers.bulkDelete(transfersToRemove.map((item) => item.id));
      if (invoicePayments.length) await db.invoicePayments.bulkDelete(invoicePayments.map((item) => item.id));
      if (debtorPaymentsToRemove.length) await db.debtorPayments.bulkDelete(debtorPaymentsToRemove.map((item) => item.id));
      if (debtorIds.size) await db.debtors.bulkDelete([...debtorIds]);
      if (investmentMovementIds.size) await db.investmentMovements.bulkDelete([...investmentMovementIds]);
      if (reserveMovementsToRemove.length) {
        await db.reserveMovements.bulkDelete(reserveMovementsToRemove.map((item) => item.id));
      }

      // Keep investment records, recalculating their balances without movements
      // that came from the deleted bank account.
      for (const investmentId of affectedInvestmentIds) {
        const investment = allInvestments.find((item) => item.id === investmentId);
        if (!investment) continue;
        const remaining = allInvestmentMovements.filter((item) =>
          item.investmentId === investmentId && !investmentMovementIds.has(item.id)
        );
        const balanceCents = remaining.reduce(
          (sum, move) => sum + (move.type === 'contribution' ? move.amountCents : -move.amountCents),
          investment.initialCents,
        );
        await db.investments.update(investmentId, { balanceCents: Math.max(0, balanceCents) });
      }

      // Avoid dangling bank references in saved templates. Recurrences linked to
      // the removed account are paused so they cannot create movements without it.
      for (const id of recurringIds) {
        await db.recurringTransactions.update(id, { accountId: undefined, active: false });
      }
      for (const id of templateIds) {
        await db.transactionTemplates.update(id, { accountId: undefined });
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

