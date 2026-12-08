import type { Account, Card, Debtor, Installment, Reserve, ReserveMovement, Transaction } from '../types';
import { db } from './db';
import { calculateAccountBalanceTotalCents, calculateAvailableCardLimit, calculateFreeCashCents, calculateMonthlyFreeCents, calculatePersonalCardCommitmentCents, calculatePersonalExpenseShareCents, calculatePersonalInstallmentSharesCents, calculateReserveAccountImpactCents, getCreditInstallmentCategoryMonth, calculateUnpaidCardCommitmentCents, FINANCIAL_START_MONTH, isExpenseInAccountingPeriod, isMonthInAccountingPeriod, isTransactionVisibleByDate, shouldHideDebtorInstallmentFromExpenses } from './calculations';
import { thisMonth, today } from './format';

export interface AccountBalance { account: Account; balanceCents: number; }
export interface CardMetrics { card: Card; usedCents: number; availableCents: number; nextInvoiceCents: number; }
export interface MonthSummary {
  incomeCents: number; pendingIncomeCents: number; cashExpensesCents: number; pendingExpensesCents: number;
  installmentsCents: number; reserveDepositsCents: number; freeCents: number; actualNetCents: number;
  receivedCents: number; paidCashExpensesCents: number;
}

export async function getAccountBalances(options: { includeReserveTransfers?: boolean } = {}): Promise<AccountBalance[]> {
  const [accounts, transactions, transfers, debtorPayments, invoicePayments, investmentMovements, reserveMovements] = await Promise.all([
    db.accounts.toArray(), db.transactions.toArray(), db.transfers.toArray(), db.debtorPayments.toArray(), db.invoicePayments.toArray(), db.investmentMovements.toArray(),
    options.includeReserveTransfers ? db.reserveMovements.toArray() : Promise.resolve([] as ReserveMovement[]),
  ]);
  return accounts.map((account) => {
    let balance = account.initialBalanceCents;
    for (const tx of transactions) {
      if (tx.accountId !== account.id || tx.date > today() || tx.status === 'cancelled' || (tx.type === 'expense' && !isExpenseInAccountingPeriod(tx.date))) continue;
      const isActual = tx.type === 'income' ? tx.status === 'received' || tx.status === 'paid' : tx.status === 'paid';
      if (!isActual) continue;
      balance += tx.type === 'income' ? tx.amountCents : -tx.amountCents;
    }
    for (const transfer of transfers) {
      if (transfer.fromAccountId === account.id) balance -= transfer.amountCents;
      if (transfer.toAccountId === account.id) balance += transfer.amountCents;
    }
    for (const payment of debtorPayments) if (payment.accountId === account.id && !payment.linkedTransactionId) balance += payment.amountCents;
    for (const payment of invoicePayments) if (payment.accountId === account.id && payment.date >= `${FINANCIAL_START_MONTH}-01`) balance -= payment.amountCents;
    for (const movement of investmentMovements) {
      if (movement.accountId !== account.id) continue;
      balance += movement.type === 'withdrawal' ? movement.amountCents : -movement.amountCents;
    }
    if (options.includeReserveTransfers) {
      balance += calculateReserveAccountImpactCents(reserveMovements, account.id, today());
    }
    return { account, balanceCents: balance };
  });
}

/** Sum of the current balances displayed in Accounts, excluding OUTROS. */
export async function getTotalAccountBalanceCents(): Promise<number> {
  const balances = await getAccountBalances({ includeReserveTransfers: true });
  return calculateAccountBalanceTotalCents(balances);
}

export async function getCardMetrics(): Promise<CardMetrics[]> {
  const [cards, installments] = await Promise.all([db.cards.toArray(), db.installments.toArray()]);
  const currentMonth = thisMonth();
  return cards.map((card) => {
    const related = installments.filter((item) => item.cardId === card.id && isMonthInAccountingPeriod(item.dueMonth));
    const usedCents = calculateUnpaidCardCommitmentCents(related);
    const nextInvoiceCents = related.filter((item) => item.dueMonth === currentMonth).reduce((sum, item) => sum + Math.max(0, item.amountCents - item.paidCents), 0);
    return { card, usedCents, availableCents: calculateAvailableCardLimit(card.limitCents, usedCents), nextInvoiceCents };
  });
}

export async function getMonthSummary(month: string): Promise<MonthSummary> {
  const [transactions, installments, reserveMovements, purchases, debtors] = await Promise.all([
    db.transactions.where('month').equals(month).toArray(),
    db.installments.where('dueMonth').equals(month).toArray(),
    db.reserveMovements.where('date').between(`${month}-01`, `${month}-31`, true, true).toArray(),
    db.purchases.toArray(),
    db.debtors.toArray(),
  ]);
  const purchaseById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
  const debtorAmountsByPurchaseId = new Map<string, number[]>();
  for (const debtor of debtors) {
    if (!debtor.sharedPurchaseId) continue;
    const amounts = debtorAmountsByPurchaseId.get(debtor.sharedPurchaseId) ?? [];
    amounts.push(debtor.originalCents);
    debtorAmountsByPurchaseId.set(debtor.sharedPurchaseId, amounts);
  }
  const familyPurchaseIds = new Set(purchases.filter((purchase) => purchase.isFamilyDebt).map((purchase) => purchase.id));
  const valid = transactions.filter((tx) => tx.status !== 'cancelled' && isTransactionVisibleByDate(tx.date, today()));
  const incomes = valid.filter((tx) => tx.type === 'income');
  const expenses = valid.filter((tx) => tx.type === 'expense' && isExpenseInAccountingPeriod(tx.date));
  const receivedCents = incomes.filter((tx) => tx.status === 'received' || tx.status === 'paid').reduce((sum, tx) => sum + tx.amountCents, 0);
  const pendingIncomeCents = incomes.filter((tx) => tx.status === 'pending' || tx.status === 'receivable').reduce((sum, tx) => sum + tx.amountCents, 0);
  const paidCashExpensesCents = expenses.filter((tx) => tx.status === 'paid').reduce((sum, tx) => sum + tx.amountCents, 0);
  const pendingExpensesCents = expenses.filter((tx) => tx.status === 'pending' || tx.status === 'receivable').reduce((sum, tx) => sum + tx.amountCents, 0);
  const installmentTotal = isMonthInAccountingPeriod(month)
    ? installments.filter((item) => {
      if (familyPurchaseIds.has(item.purchaseId)) return false;
      const purchase = purchaseById.get(item.purchaseId);
      const debtorAmounts = debtorAmountsByPurchaseId.get(item.purchaseId) ?? [];
      return !purchase || !shouldHideDebtorInstallmentFromExpenses(item.amountCents, purchase.totalCents, debtorAmounts);
    }).reduce((sum, item) => sum + item.amountCents, 0)
    : 0;
  const countedReserveMovements = isMonthInAccountingPeriod(month) ? reserveMovements : [];
  const reserveDepositsCents = countedReserveMovements.reduce((sum, item) => sum + Math.max(0, item.availableBalanceImpactCents ?? 0), 0);
  const reserveWithdrawalsCents = countedReserveMovements.reduce((sum, item) => sum + Math.max(0, -(item.availableBalanceImpactCents ?? 0)), 0);
  const allCashExpenses = expenses.reduce((sum, tx) => sum + tx.amountCents, 0);
  const allIncome = incomes.reduce((sum, tx) => sum + tx.amountCents, 0);
  const freeCents = calculateMonthlyFreeCents({ incomeCents: allIncome, cashExpensesCents: allCashExpenses, installmentsCents: installmentTotal, reserveDepositsCents, reserveWithdrawalsCents });
  return {
    incomeCents: allIncome, pendingIncomeCents, cashExpensesCents: allCashExpenses, pendingExpensesCents,
    installmentsCents: installmentTotal, reserveDepositsCents: Math.max(0, reserveDepositsCents - reserveWithdrawalsCents),
    freeCents, actualNetCents: receivedCents - paidCashExpensesCents, receivedCents, paidCashExpensesCents,
  };
}

export async function getReserveBalances(): Promise<Array<{ reserve: Reserve; balanceCents: number }>> {
  const [reserves, movements] = await Promise.all([db.reserves.toArray(), db.reserveMovements.toArray()]);
  return reserves.map((reserve) => ({
    reserve,
    balanceCents: movements.filter((move) => move.reserveId === reserve.id).reduce((sum, move) => sum + (move.type === 'withdrawal' ? -move.amountCents : move.amountCents), 0),
  }));
}

export async function getDebtorMetrics() {
  const [debtors, payments] = await Promise.all([db.debtors.toArray(), db.debtorPayments.toArray()]);
  return debtors.map((debtor: Debtor) => {
    const received = payments.filter((payment) => payment.debtorId === debtor.id).reduce((sum, payment) => sum + payment.amountCents, 0);
    const remaining = Math.max(0, debtor.originalCents - received);
    return { debtor, receivedCents: received, remainingCents: remaining, status: remaining === 0 ? 'Quitado' : debtor.dueDate && debtor.dueDate < new Date().toISOString().slice(0, 10) ? 'Atrasado' : received > 0 ? 'Parcialmente pago' : 'Em aberto' };
  });
}

export async function getPatrimony() {
  const [balances, reserves, reserveMovements, transactions, purchases, installments, debtors] = await Promise.all([
    getAccountBalances(), getReserveBalances(), db.reserveMovements.toArray(), db.transactions.toArray(),
    db.purchases.toArray(), db.installments.toArray(), db.debtors.toArray(),
  ]);
  const reservePlanExpenses = transactions.filter((tx) => tx.paymentMode === 'reserve-plans' && tx.type === 'expense' && tx.status === 'paid' && isExpenseInAccountingPeriod(tx.date)).reduce((sum, tx) => sum + tx.amountCents, 0);
  const cash = balances.reduce((sum, item) => sum + item.balanceCents, 0) - reservePlanExpenses;
  const debtorAmountsByPurchaseId = new Map<string, number>();
  for (const debtor of debtors) {
    if (!debtor.sharedPurchaseId) continue;
    debtorAmountsByPurchaseId.set(
      debtor.sharedPurchaseId,
      (debtorAmountsByPurchaseId.get(debtor.sharedPurchaseId) ?? 0) + debtor.originalCents,
    );
  }
  // Patrimony counts only the owner's share; debtor shares still occupy the card limit.
  const cardCommitments = calculatePersonalCardCommitmentCents(installments, purchases, debtorAmountsByPurchaseId);
  const reserved = reserves.reduce((sum, item) => sum + item.balanceCents, 0);
  // Initial caixinha amounts (before Dec/2026) are part of the opening balance,
  // not new deposits that should reduce free cash again.
  const freeCash = calculateFreeCashCents(cash, reserveMovements.map((item) => ({
    reserveId: item.reserveId,
    impactCents: item.date >= `${FINANCIAL_START_MONTH}-01` ? item.availableBalanceImpactCents ?? 0 : 0,
  })));
  // Caixinhas são uma parte do dinheiro já existente nas contas; entram no patrimônio uma única vez.
  return { cash, cardCommitments, reserved, netWorth: cash - cardCommitments, freeCash };
}

export async function getCategorySpend(month: string) {
  const [categories, transactions, purchases, debtors, installments] = await Promise.all([
    db.categories.toArray(), db.transactions.where('month').equals(month).toArray(),
    db.purchases.toArray(), db.debtors.toArray(), db.installments.toArray(),
  ]);
  const sharedExpenseAmountsById = new Map<string, number[]>();
  const sharedPurchaseAmountsById = new Map<string, number[]>();
  const debtorLoanTransactionIds = new Set<string>();
  for (const debtor of debtors) {
    if (debtor.sharedExpenseId) {
      const amounts = sharedExpenseAmountsById.get(debtor.sharedExpenseId) ?? [];
      amounts.push(debtor.originalCents);
      sharedExpenseAmountsById.set(debtor.sharedExpenseId, amounts);
    }
    if (debtor.sharedPurchaseId) {
      const amounts = sharedPurchaseAmountsById.get(debtor.sharedPurchaseId) ?? [];
      amounts.push(debtor.originalCents);
      sharedPurchaseAmountsById.set(debtor.sharedPurchaseId, amounts);
    }
    if (debtor.linkedTransactionId) debtorLoanTransactionIds.add(debtor.linkedTransactionId);
  }

  const purchaseById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
  const installmentsByPurchaseId = new Map<string, Installment[]>();
  for (const installment of installments) {
    const rows = installmentsByPurchaseId.get(installment.purchaseId) ?? [];
    rows.push(installment);
    installmentsByPurchaseId.set(installment.purchaseId, rows);
  }

  // Precompute personal shares for the complete schedule so installment cents
  // are distributed consistently across all months.
  const personalInstallmentShares = new Map<string, number>();
  for (const [purchaseId, purchaseInstallments] of installmentsByPurchaseId) {
    const purchase = purchaseById.get(purchaseId);
    if (!purchase || purchase.isFamilyDebt || purchase.isDebtorCredit) continue;
    const shares = calculatePersonalInstallmentSharesCents(
      purchaseInstallments.map((item) => item.amountCents),
      purchase.totalCents,
      sharedPurchaseAmountsById.get(purchaseId) ?? [],
    );
    purchaseInstallments.forEach((item, index) => personalInstallmentShares.set(item.id, shares[index] ?? 0));
  }

  const creditByCategory = new Map<string, number>();
  for (const installment of installments) {
    const purchase = purchaseById.get(installment.purchaseId);
    if (!purchase?.categoryId || purchase.isFamilyDebt || purchase.isDebtorCredit) continue;
    if (getCreditInstallmentCategoryMonth(purchase.purchaseDate, installment.number) !== month) continue;
    // Categories count only the owner's share; the debtor's part is not removed
    // wholesale even when it crosses the separate R$ 100 expense-list threshold.
    const personalAmount = personalInstallmentShares.get(installment.id) ?? 0;
    if (personalAmount <= 0) continue;
    creditByCategory.set(purchase.categoryId, (creditByCategory.get(purchase.categoryId) ?? 0) + personalAmount);
  }

  return categories.map((category) => {
    const direct = transactions
      .filter((tx) => tx.type === 'expense'
        && tx.status !== 'cancelled'
        && isTransactionVisibleByDate(tx.date, today())
        && isExpenseInAccountingPeriod(tx.date)
        && tx.categoryId === category.id
        && !debtorLoanTransactionIds.has(tx.id))
      .reduce((sum, tx) => sum + calculatePersonalExpenseShareCents(
        tx.amountCents,
        sharedExpenseAmountsById.get(tx.id) ?? [],
      ), 0);

    const credit = creditByCategory.get(category.id) ?? 0;
    return { category, spentCents: direct + credit };
  }).filter((item) => item.spentCents > 0);
}

export async function getTransactionsForMonth(month: string): Promise<Transaction[]> {
  const rows = (await db.transactions.where('month').equals(month).sortBy('date')).filter((item) => isTransactionVisibleByDate(item.date, today()));
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function getInstallmentsForMonth(month: string): Promise<Installment[]> {
  if (!isMonthInAccountingPeriod(month)) return [];
  return db.installments.where('dueMonth').equals(month).toArray();
}
