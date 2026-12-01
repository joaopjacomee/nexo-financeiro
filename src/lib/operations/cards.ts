import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import { allocateInvoicePayment, calculateDailyCdiRate, calculateDailyReserveRate, calculateReserveWithdrawalImpactCents, calculateUnpaidCardCommitmentCents, isBrazilBankBusinessDay, isMonthInAccountingPeriod, mergeBackupRecords, splitInstallmentCents, FINANCIAL_START_MONTH, isTransactionVisibleByDate } from '../calculations';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';
import { deletePurchase } from "./linkedDeletes";
import { normalizeSharedDebtInputs, validateSharedDebtInputs } from "./transactions";
import type { SharedDebtInput } from "./transactions";

export async function saveCard(input: Omit<Card, 'id' | 'createdAt'> & { id?: string }) {
  if (!input.name.trim()) throw new Error('Informe o nome do cartão.');
  if (input.limitCents < 0 || input.closingDay < 1 || input.closingDay > 31 || input.dueDay < 1 || input.dueDay > 31) throw new Error('Confira limite e dias de fechamento/vencimento.');
  const value: Card = { ...input, kind: input.kind ?? 'credit', id: input.id ?? makeId(), createdAt: new Date().toISOString() };
  await db.cards.put(value);
  return value;
}

export async function createCardPurchase(input: {
  description: string; totalCents: number; cardId: string; categoryId?: string; expenseClass?: Transaction['expenseClass']; purchaseDate: string; firstDueMonth: string; installmentsCount: number; notes?: string;
  sharedWith?: SharedDebtInput | SharedDebtInput[];
  tags?: string[];
}) {
  if (!input.description.trim()) throw new Error('Informe a descrição da compra.');
  if (!Number.isSafeInteger(input.totalCents) || input.totalCents <= 0) throw new Error('Valor da compra inválido.');
  if (!Number.isInteger(input.installmentsCount) || input.installmentsCount < 1 || input.installmentsCount > 240) throw new Error('Quantidade de parcelas inválida (1 a 240).');
  const sharedLinks = normalizeSharedDebtInputs(input.sharedWith);
  validateSharedDebtInputs(sharedLinks, input.totalCents);
  const card = await db.cards.get(input.cardId);
  if (!card) throw new Error('Cartão não encontrado.');
  const committed = await db.installments.where('cardId').equals(card.id).toArray();
  const currentCommitment = calculateUnpaidCardCommitmentCents(committed);
  if (card.limitCents > 0 && input.totalCents + currentCommitment > card.limitCents) {
    throw new Error('A compra excede o limite cadastrado do cartão. Limite livre estimado: R$ ' + ((card.limitCents - currentCommitment) / 100).toFixed(2) + '.');
  }

  const purchaseId = makeId();
  const createdAt = new Date().toISOString();
  const purchase = {
    id: purchaseId, description: input.description.trim(), totalCents: input.totalCents, cardId: input.cardId,
    categoryId: input.categoryId, expenseClass: input.expenseClass, purchaseDate: input.purchaseDate, firstDueMonth: input.firstDueMonth,
    installmentsCount: input.installmentsCount, createdAt, notes: input.notes,
    tags: Array.from(new Set((input.tags ?? []).map((tag) => String(tag).trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))).slice(0, 12),
  };
  const installmentAmounts = splitInstallmentCents(input.totalCents, input.installmentsCount);
  const installments = Array.from({ length: input.installmentsCount }, (_, index) => {
    const dueMonth = monthOffset(input.firstDueMonth, index);
    const day = Math.min(card.dueDay, daysInMonth(dueMonth));
    return {
      id: makeId(), purchaseId, cardId: input.cardId, number: index + 1, count: input.installmentsCount,
      amountCents: installmentAmounts[index], paidCents: 0, dueMonth,
      dueDate: dueMonth + '-' + String(day).padStart(2, '0'),
    };
  });
  const debtors: Debtor[] = sharedLinks.map((link) => ({
    id: makeId(),
    person: link.person,
    description: 'Divisão da conta: ' + purchase.description,
    originalCents: link.amountCents,
    originDate: input.purchaseDate,
    categoryId: input.categoryId,
    originalPayment: 'Cartão de crédito',
    notes: input.notes,
    sharedPurchaseId: purchaseId,
    createdAt,
  }));
  await db.transaction('rw', db.purchases, db.installments, db.months, db.debtors, async () => {
    await db.purchases.add(purchase);
    await db.installments.bulkAdd(installments);
    await db.months.bulkPut([...new Set(installments.map((item) => item.dueMonth))].map((month) => ({ id: month, month, createdAt })));
    if (debtors.length) await db.debtors.bulkAdd(debtors);
  });
  return purchase;
}

export async function updateCardPurchase(input: {
  id: string; description: string; totalCents: number; cardId: string;
  categoryId?: string; expenseClass?: Transaction['expenseClass'];
  purchaseDate: string; firstDueMonth: string; installmentsCount: number;
  notes?: string; sharedWith?: SharedDebtInput | SharedDebtInput[]; tags?: string[];
}) {
  const purchase = await db.purchases.get(input.id);
  if (!purchase) throw new Error('Compra parcelada não encontrada.');
  if (!input.description.trim()) throw new Error('Informe a descrição da compra.');
  if (!Number.isSafeInteger(input.totalCents) || input.totalCents <= 0) throw new Error('Valor da compra inválido.');
  if (!Number.isInteger(input.installmentsCount) || input.installmentsCount < 1 || input.installmentsCount > 240) {
    throw new Error('Quantidade de parcelas inválida (1 a 240).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.purchaseDate) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.firstDueMonth)) {
    throw new Error('Confira a data da compra e o mês da primeira fatura.');
  }
  const card = await db.cards.get(input.cardId);
  if (!card) throw new Error('Cartão não encontrado.');
  if (input.categoryId && !(await db.categories.get(input.categoryId))) throw new Error('Categoria não encontrada.');
  if (input.expenseClass && !['Investimento', 'Essencial', 'Supérfluo'].includes(input.expenseClass)) {
    throw new Error('Classificação da despesa inválida.');
  }
  const sharedLinks = normalizeSharedDebtInputs(input.sharedWith);
  validateSharedDebtInputs(sharedLinks, input.totalCents);

  const currentInstallments = (await db.installments.where('purchaseId').equals(purchase.id).toArray())
    .sort((a, b) => a.number - b.number);
  if (!currentInstallments.length) throw new Error('As parcelas desta compra não foram encontradas.');
  const hasPayments = currentInstallments.some((item) => item.paidCents > 0);
  const scheduleChanged = input.cardId !== purchase.cardId
    || input.installmentsCount !== currentInstallments.length
    || input.firstDueMonth !== purchase.firstDueMonth;
  if (hasPayments && scheduleChanged) {
    throw new Error('Esta compra já tem parcelas pagas. Para preservar os pagamentos, não altere o cartão, a quantidade de parcelas ou o mês da primeira fatura.');
  }

  const existingDebtors = await db.debtors.where('sharedPurchaseId').equals(purchase.id).toArray();
  const allDebtorPayments = existingDebtors.length ? await db.debtorPayments.toArray() : [];
  const normalizePerson = (name: string) => name.trim().toLocaleLowerCase('pt-BR');
  const retainedDebtorIds = new Set<string>();
  const debtorRows: Debtor[] = [];

  for (const link of sharedLinks) {
    const existingById = link.id ? existingDebtors.find((item) => item.id === link.id) : undefined;
    if (link.id && !existingById) throw new Error('Uma das dívidas vinculadas não pertence a esta compra.');
    const existing = existingById ?? existingDebtors.find((item) =>
      !retainedDebtorIds.has(item.id) && normalizePerson(item.person) === normalizePerson(link.person)
    );
    const receivedCents = existing
      ? allDebtorPayments.filter((payment) => payment.debtorId === existing.id).reduce((sum, payment) => sum + payment.amountCents, 0)
      : 0;
    if (existing && receivedCents > link.amountCents) {
      throw new Error('O valor devido a ' + existing.person + ' não pode ser menor que o que já foi recebido.');
    }
    if (existing && receivedCents > 0 && normalizePerson(existing.person) !== normalizePerson(link.person)) {
      throw new Error('Esta pessoa já recebeu parte da dívida. Não é possível trocar seu nome neste vínculo.');
    }
    const id = existing?.id ?? makeId();
    retainedDebtorIds.add(id);
    debtorRows.push({
      id,
      person: link.person,
      description: 'Divisão da conta: ' + input.description.trim(),
      originalCents: link.amountCents,
      originDate: input.purchaseDate,
      categoryId: input.categoryId,
      originalPayment: 'Cartão de crédito',
      notes: input.notes,
      sharedPurchaseId: purchase.id,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
  }

  for (const existing of existingDebtors) {
    if (retainedDebtorIds.has(existing.id)) continue;
    const receivedCents = allDebtorPayments.filter((payment) => payment.debtorId === existing.id).reduce((sum, payment) => sum + payment.amountCents, 0);
    if (receivedCents > 0) {
      throw new Error('A dívida de ' + existing.person + ' já recebeu pagamentos. Não é possível removê-la desta compra.');
    }
  }

  const paidByNumber = currentInstallments.map((item) => item.paidCents);
  const totalPaidCents = paidByNumber.reduce((sum, value) => sum + value, 0);
  if (input.totalCents < totalPaidCents) {
    throw new Error('O novo valor da compra não pode ser menor que o total já pago nas faturas.');
  }
  const amounts = splitInstallmentCents(input.totalCents, input.installmentsCount);
  if (hasPayments) {
    for (let index = 0; index < amounts.length; index += 1) {
      amounts[index] = Math.max(amounts[index], paidByNumber[index] ?? 0);
    }
    let excess = amounts.reduce((sum, value) => sum + value, 0) - input.totalCents;
    for (let index = amounts.length - 1; index >= 0 && excess > 0; index -= 1) {
      const available = amounts[index] - (paidByNumber[index] ?? 0);
      const reduction = Math.min(available, excess);
      amounts[index] -= reduction;
      excess -= reduction;
    }
    if (excess > 0) throw new Error('O novo valor não cobre os pagamentos já feitos em cada parcela.');
  }

  const newPurchase = {
    ...purchase,
    description: input.description.trim(),
    totalCents: input.totalCents,
    cardId: card.id,
    categoryId: input.categoryId,
    expenseClass: input.expenseClass,
    purchaseDate: input.purchaseDate,
    firstDueMonth: input.firstDueMonth,
    installmentsCount: input.installmentsCount,
    notes: input.notes?.trim() || undefined,
    tags: Array.from(new Set((input.tags ?? []).map((tag) => String(tag).trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))).slice(0, 12),
    isFamilyDebt: purchase.isDebtorCredit
      ? sharedLinks.some((link) => normalizePerson(link.person).normalize('NFD').replace(/[\u0300-\u036f]/g, '') === 'familia')
      : purchase.isFamilyDebt,
  };
  const installmentRows = amounts.map((amountCents, index) => {
    const previous = currentInstallments[index];
    const dueMonth = monthOffset(input.firstDueMonth, index);
    const day = Math.min(card.dueDay, daysInMonth(dueMonth));
    return {
      id: previous?.id ?? makeId(),
      purchaseId: purchase.id,
      cardId: card.id,
      number: index + 1,
      count: input.installmentsCount,
      amountCents,
      paidCents: previous?.paidCents ?? 0,
      dueMonth,
      dueDate: dueMonth + '-' + String(day).padStart(2, '0'),
    };
  });
  const oldIds = new Set(currentInstallments.map((item) => item.id));
  const newIds = new Set(installmentRows.map((item) => item.id));
  const removedIds = [...oldIds].filter((id) => !newIds.has(id));

  const targetCardInstallments = await db.installments.where('cardId').equals(card.id).toArray();
  const otherCommitments = calculateUnpaidCardCommitmentCents(
    targetCardInstallments.filter((item) => item.purchaseId !== purchase.id),
  );
  const newCommitment = calculateUnpaidCardCommitmentCents(installmentRows);
  if (card.limitCents > 0 && otherCommitments + newCommitment > card.limitCents) {
    throw new Error('A alteração excede o limite cadastrado do cartão. Limite livre estimado: R$ ' + ((card.limitCents - otherCommitments) / 100).toFixed(2) + '.');
  }

  const now = new Date().toISOString();
  await db.transaction('rw', db.purchases, db.installments, db.months, db.debtors, db.debtorPayments, async () => {
    await db.purchases.put(newPurchase);
    if (removedIds.length) await db.installments.bulkDelete(removedIds);
    await db.installments.bulkPut(installmentRows);
    const months = [...new Set(installmentRows.map((item) => item.dueMonth))]
      .map((month) => ({ id: month, month, createdAt: now }));
    await db.months.bulkPut(months);
    if (debtorRows.length) await db.debtors.bulkPut(debtorRows);
    const removedDebtorIds = existingDebtors.filter((item) => !retainedDebtorIds.has(item.id)).map((item) => item.id);
    if (removedDebtorIds.length) {
      await db.debtors.bulkDelete(removedDebtorIds);
      await db.debtorPayments.where('debtorId').anyOf(removedDebtorIds).delete();
    }
  });

  return newPurchase;
}

export async function payInvoice(input: { cardId: string; accountId: string; month: string; amountCents: number; date: string }) {
  if (input.month < FINANCIAL_START_MONTH || input.date < `${FINANCIAL_START_MONTH}-01`) throw new Error('O controle de faturas começa em dezembro de 2026.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor de pagamento válido.');
  const card = await db.cards.get(input.cardId);
  const account = await db.accounts.get(input.accountId);
  if (!card || !account) throw new Error('Selecione um cartão e uma conta válidos.');
  const pending = (await db.installments.where('cardId').equals(input.cardId).toArray())
    .filter((item) => item.dueMonth >= FINANCIAL_START_MONTH && item.dueMonth <= input.month && item.paidCents < item.amountCents)
    .sort((a, b) => a.dueMonth.localeCompare(b.dueMonth) || a.number - b.number);
  const { allocations, remainingCents } = allocateInvoicePayment(pending, input.amountCents);
  if (remainingCents > 0) throw new Error('O pagamento é maior que as parcelas em aberto até o mês selecionado. Confira o valor e as faturas anteriores.');
  await db.transaction('rw', db.installments, db.invoicePayments, async () => {
    for (const allocation of allocations) {
      const installment = await db.installments.get(allocation.installmentId);
      if (installment) await db.installments.update(installment.id, { paidCents: installment.paidCents + allocation.amountCents });
    }
    await db.invoicePayments.add({ id: makeId(), ...input, allocations });
  });
}

export async function deleteCard(cardId: string) {
  const purchases = await db.purchases.where('cardId').equals(cardId).toArray();
  for (const purchase of purchases) await deletePurchase(purchase.id);
  await db.transaction('rw', db.cards, db.invoicePayments, async () => {
    await db.invoicePayments.where('cardId').equals(cardId).delete();
    await db.cards.delete(cardId);
  });
}

export async function deleteInvoicePayment(paymentId: string) {
  const payment = await db.invoicePayments.get(paymentId);
  if (!payment) return;
  await db.transaction('rw', db.invoicePayments, db.installments, async () => {
    for (const allocation of payment.allocations) {
      const installment = await db.installments.get(allocation.installmentId);
      if (installment) await db.installments.update(installment.id, { paidCents: Math.max(0, installment.paidCents - allocation.amountCents) });
    }
    await db.invoicePayments.delete(paymentId);
  });
}
