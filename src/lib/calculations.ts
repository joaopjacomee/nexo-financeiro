/** Split a total number of cents into installments without losing cents. */
export function splitInstallmentCents(totalCents: number, count: number): number[] {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) throw new Error('Valor total inválido.');
  if (!Number.isInteger(count) || count < 1) throw new Error('Quantidade de parcelas inválida.');
  const base = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

export function calculateMonthlyFreeCents(input: {
  incomeCents: number;
  cashExpensesCents: number;
  installmentsCents: number;
  reserveDepositsCents: number;
  reserveWithdrawalsCents: number;
}): number {
  return input.incomeCents - input.cashExpensesCents - input.installmentsCents - input.reserveDepositsCents + input.reserveWithdrawalsCents;
}

export function calculateAvailableCardLimit(limitCents: number, unpaidInstallmentsCents: number): number {
  return Math.max(0, limitCents - unpaidInstallmentsCents);
}

/** Returns only the owner's part of an expense after subtracting all linked debtor shares. */
export function calculatePersonalExpenseShareCents(totalCents: number, debtorAmountsCents: readonly number[]): number {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) return 0;
  const allocatedCents = debtorAmountsCents.reduce((sum, amountCents) => {
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || sum >= totalCents) return sum;
    return sum + Math.min(amountCents, totalCents - sum);
  }, 0);
  return totalCents - allocatedCents;
}

/**
 * Distributes only the owner's share of a credit purchase across its installments.
 * Largest-remainder allocation keeps the total personal amount exact to the cent.
 */
export function calculatePersonalInstallmentSharesCents(
  installmentAmountsCents: readonly number[],
  purchaseTotalCents: number,
  debtorAmountsCents: readonly number[],
): number[] {
  const zeroes = installmentAmountsCents.map(() => 0);
  if (!Number.isSafeInteger(purchaseTotalCents) || purchaseTotalCents <= 0) return zeroes;

  const personalPurchaseCents = calculatePersonalExpenseShareCents(purchaseTotalCents, debtorAmountsCents);
  const validAmounts = installmentAmountsCents.map((amount) =>
    Number.isSafeInteger(amount) && amount > 0 ? amount : 0
  );
  const installmentsTotalCents = validAmounts.reduce((sum, amount) => sum + amount, 0);
  if (!Number.isSafeInteger(installmentsTotalCents) || installmentsTotalCents <= 0) return zeroes;

  const targetPersonalCents = Math.min(
    installmentsTotalCents,
    Math.max(0, Math.round(installmentsTotalCents * personalPurchaseCents / purchaseTotalCents)),
  );
  const allocations = validAmounts.map((amountCents, index) => {
    const exactShare = amountCents * personalPurchaseCents / purchaseTotalCents;
    const allocatedCents = Math.min(amountCents, Math.floor(exactShare));
    return { index, amountCents, allocatedCents, remainder: exactShare - allocatedCents };
  });

  let remainingCents = targetPersonalCents - allocations.reduce((sum, item) => sum + item.allocatedCents, 0);
  const byRemainder = [...allocations]
    .filter((item) => item.allocatedCents < item.amountCents)
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const item of byRemainder) {
    if (remainingCents <= 0) break;
    item.allocatedCents += 1;
    remainingCents -= 1;
  }

  return allocations.sort((a, b) => a.index - b.index).map((item) => item.allocatedCents);
}

/**
 * Category month for a credit installment is anchored to the purchase month,
 * not to the invoice due month. This keeps the first installment with the
 * month in which the expense was made, even when the first invoice is paid later.
 */
export function getCreditInstallmentCategoryMonth(purchaseDate: string, installmentNumber: number): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || !Number.isInteger(installmentNumber) || installmentNumber < 1) {
    return undefined;
  }
  const [year, month, day] = purchaseDate.split('-').map(Number);
  const purchaseDay = new Date(Date.UTC(year, month - 1, day));
  if (purchaseDay.getUTCFullYear() !== year || purchaseDay.getUTCMonth() !== month - 1 || purchaseDay.getUTCDate() !== day) {
    return undefined;
  }
  const categoryMonth = new Date(Date.UTC(year, month - 1 + installmentNumber - 1, 1));
  return categoryMonth.toISOString().slice(0, 7);
}

/**
 * Total of current bank/cash account balances for the monthly balance card.
 * The OUTROS account/category is intentionally kept outside this total.
 */
export function calculateAccountBalanceTotalCents(
  balances: readonly {
    account: { name: string; institution: string; type: string };
    balanceCents: number;
  }[],
): number {
  const normalize = (value: string) => value.trim()
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
  return balances.reduce((total, item) => {
    const isOutros = item.account.type === 'other'
      || normalize(item.account.name) === 'outros'
      || normalize(item.account.institution) === 'outros';
    if (isOutros || !Number.isSafeInteger(item.balanceCents)) return total;
    return total + item.balanceCents;
  }, 0);
}

/** Hide high-value purchases linked to debtors from the general movements list. */
export function shouldHideDebtorPurchaseFromMovements(totalCents: number, hasDebtorLink: boolean): boolean {
  return hasDebtorLink && totalCents > 100_000;
}

/** Exclude a whole installment when any debtor's proportional share exceeds R$ 100. */
export function shouldHideDebtorInstallmentFromExpenses(
  installmentAmountCents: number,
  purchaseTotalCents: number,
  debtorAmountsCents: number[],
): boolean {
  if (!Number.isSafeInteger(installmentAmountCents) || installmentAmountCents <= 0) return false;
  if (!Number.isSafeInteger(purchaseTotalCents) || purchaseTotalCents <= 0) return false;
  return debtorAmountsCents.some((amountCents) =>
    Number.isSafeInteger(amountCents)
    && amountCents > 0
    && (amountCents / purchaseTotalCents) * installmentAmountCents > 10_000
  );
}

export function calculateReserveRemaining(targetCents: number, reservedCents: number): number {
  return Math.max(targetCents - reservedCents, 0);
}

/** Annual effective rate converted to one Brazilian bank-business-day rate. */
export function calculateDailyReserveRate(annualRatePercent: number): number {
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0 || annualRatePercent > 100) {
    throw new Error('Taxa anual da caixinha inválida.');
  }
  return Math.pow(1 + annualRatePercent / 100, 1 / 252) - 1;
}

function shiftIsoDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Gregorian Easter Sunday, used to derive the movable Brazilian bank holidays. */
function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Nationwide Brazilian bank-calendar holidays; local/state holidays are not included. */
export function getBrazilBankHolidays(year: number): Set<string> {
  const easter = easterSunday(year);
  return new Set([
    `${year}-01-01`,
    shiftIsoDate(easter, -48), // Carnival Monday
    shiftIsoDate(easter, -47), // Carnival Tuesday
    shiftIsoDate(easter, -2),  // Good Friday
    `${year}-04-21`,
    `${year}-05-01`,
    shiftIsoDate(easter, 60),  // Corpus Christi
    `${year}-09-07`,
    `${year}-10-12`,
    `${year}-11-02`,
    `${year}-11-15`,
    `${year}-11-20`,
    `${year}-12-25`,
    `${year}-12-31`, // banks do not serve the public on the last day of the year
  ]);
}

/** Returns true only on nationwide Brazilian bank-business days. */
export function isBrazilBankBusinessDay(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return false;
  const weekday = parsed.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !getBrazilBankHolidays(year).has(date);
}

/** Annual effective rate converted to a daily rate on 252 business days. */
export function calculateDailyCdiRate(annualRatePercent: number, cdiPercent: number): number {
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0 || annualRatePercent > 100) throw new Error('Taxa CDI anual inválida.');
  if (!Number.isFinite(cdiPercent) || cdiPercent < 0) throw new Error('Percentual do CDI inválido.');
  return (Math.pow(1 + annualRatePercent / 100, 1 / 252) - 1) * (cdiPercent / 100);
}

export function allocateInvoicePayment<T extends { id: string; amountCents: number; paidCents: number }>(
  installments: T[], paymentCents: number,
): { allocations: Array<{ installmentId: string; amountCents: number }>; remainingCents: number } {
  if (!Number.isSafeInteger(paymentCents) || paymentCents < 0) throw new Error('Pagamento inválido.');
  let remainingCents = paymentCents;
  const allocations: Array<{ installmentId: string; amountCents: number }> = [];
  for (const item of installments) {
    if (remainingCents <= 0) break;
    const open = Math.max(0, item.amountCents - item.paidCents);
    const allocated = Math.min(open, remainingCents);
    if (allocated > 0) allocations.push({ installmentId: item.id, amountCents: allocated });
    remainingCents -= allocated;
  }
  return { allocations, remainingCents };
}

/** Bank cash excludes only reserve contributions made after reserve tracking was introduced. */
export function calculateFreeCashCents(
  cashCents: number,
  impacts: Array<{ reserveId: string; impactCents: number }>,
): number {
  const byReserve = new Map<string, number>();
  for (const movement of impacts) {
    byReserve.set(movement.reserveId, (byReserve.get(movement.reserveId) ?? 0) + movement.impactCents);
  }
  const countedReservedCents = [...byReserve.values()].reduce((sum, balance) => sum + Math.max(0, balance), 0);
  return cashCents - countedReservedCents;
}

/** A withdrawal releases only the part of the reserve that was funded by new deposits. */
export function calculateReserveWithdrawalImpactCents(withdrawalCents: number, countedReserveCents: number): number {
  if (!Number.isSafeInteger(withdrawalCents) || withdrawalCents < 0) throw new Error('Valor de retirada inválido.');
  const releasedCents = Math.min(withdrawalCents, Math.max(0, countedReserveCents));
  return releasedCents === 0 ? 0 : -releasedCents;
}

/** Account balance impact of reserve transfers that have an explicit bank account. */
export function calculateReserveAccountImpactCents(
  movements: Array<{
    type: 'deposit' | 'withdrawal' | 'yield' | 'adjustment';
    amountCents: number;
    date: string;
    sourceAccountId?: string;
    destinationAccountId?: string;
    linkedTransactionId?: string;
  }>,
  accountId: string,
  referenceDate: string,
): number {
  return movements.reduce((impact, movement) => {
    if (!isExpenseInAccountingPeriod(movement.date) || movement.date > referenceDate) return impact;
    if (movement.type === 'deposit' && movement.sourceAccountId === accountId) {
      return impact - movement.amountCents;
    }
    // A linked withdrawal paid directly from a reserve is an expense, not a bank deposit.
    if (movement.type === 'withdrawal' && !movement.linkedTransactionId && movement.destinationAccountId === accountId) {
      return impact + movement.amountCents;
    }
    return impact;
  }, 0);
}

/** Wishlist spending is independent from cash, investments, and patrimony. */
export function calculateWishlistRemainingCents(initialCents: number, purchasesCents: number[]): number {
  return initialCents - purchasesCents.reduce((sum, amount) => sum + amount, 0);
}


/** Finance starts in December 2026. Earlier expense entries are setup records. */
export const FINANCIAL_START_MONTH = '2026-12';

export function isMonthInAccountingPeriod(month: string): boolean {
  return /^\d{4}-\d{2}$/.test(month) && month >= FINANCIAL_START_MONTH;
}

/** Sum unpaid card installments using the exact accounting-period rule used by card metrics. */
export function calculateUnpaidCardCommitmentCents(
  installments: Array<{ dueMonth: string; amountCents: number; paidCents: number }>,
): number {
  return installments
    .filter((item) => isMonthInAccountingPeriod(item.dueMonth))
    .reduce((sum, item) => sum + Math.max(0, item.amountCents - item.paidCents), 0);
}

/**
 * Calculate the card commitment that belongs to the account owner.
 * Debtor shares are excluded from patrimony, while card-limit metrics keep
 * using the full installment amount because the card limit is still occupied.
 */
export function calculatePersonalCardCommitmentCents(
  installments: Array<{ purchaseId: string; dueMonth: string; amountCents: number; paidCents: number }>,
  purchases: Array<{ id: string; totalCents: number; isFamilyDebt?: boolean }>,
  debtorAmountsByPurchaseId: ReadonlyMap<string, number>,
): number {
  const purchaseById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
  const outstandingByPurchaseId = new Map<string, number>();

  for (const installment of installments) {
    if (!isMonthInAccountingPeriod(installment.dueMonth)) continue;
    const outstanding = Math.max(0, installment.amountCents - installment.paidCents);
    if (outstanding === 0) continue;
    outstandingByPurchaseId.set(
      installment.purchaseId,
      (outstandingByPurchaseId.get(installment.purchaseId) ?? 0) + outstanding,
    );
  }

  let personalCommitmentCents = 0;
  for (const [purchaseId, outstandingCents] of outstandingByPurchaseId) {
    const purchase = purchaseById.get(purchaseId);
    if (!purchase) {
      personalCommitmentCents += outstandingCents;
      continue;
    }
    if (purchase.isFamilyDebt || purchase.totalCents <= 0) continue;

    const debtorCents = Math.min(
      purchase.totalCents,
      Math.max(0, debtorAmountsByPurchaseId.get(purchaseId) ?? 0),
    );
    const personalShareCents = purchase.totalCents - debtorCents;
    personalCommitmentCents += Math.round(outstandingCents * personalShareCents / purchase.totalCents);
  }

  return personalCommitmentCents;
}

export function isExpenseInAccountingPeriod(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date.slice(0, 7) >= FINANCIAL_START_MONTH;
}


/** A future movement becomes visible exactly one calendar month before its date. */
export function isTransactionVisibleByDate(date: string, referenceDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) return false;
  if (date <= referenceDate) return true;
  const [year, month, day] = date.split('-').map(Number);
  const previousMonth = new Date(Date.UTC(year, month - 2, 1));
  const lastDay = new Date(Date.UTC(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth() + 1, 0)).getUTCDate();
  const visibleFrom = [String(previousMonth.getUTCFullYear()).padStart(4, '0'), String(previousMonth.getUTCMonth() + 1).padStart(2, '0'), String(Math.min(day, lastDay)).padStart(2, '0')].join('-');
  return referenceDate >= visibleFrom;
}


/** Merge backup records by primary key, preferring imported values for matching IDs. */
export function mergeBackupRecords<T extends Record<string, unknown>>(
  existing: T[],
  incoming: T[],
  primaryKey: string,
): T[] {
  const merged = new Map<unknown, T>();
  for (const record of existing) merged.set(record[primaryKey], record);
  for (const record of incoming) merged.set(record[primaryKey], record);
  return [...merged.values()];
}
