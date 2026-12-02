import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import { allocateInvoicePayment, calculateDailyCdiRate, calculateDailyReserveRate, calculateReserveWithdrawalImpactCents, calculateUnpaidCardCommitmentCents, isBrazilBankBusinessDay, isMonthInAccountingPeriod, mergeBackupRecords, splitInstallmentCents, FINANCIAL_START_MONTH, isTransactionVisibleByDate } from '../calculations';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';
import { deleteDebtorPayment } from "./debtors";
import { deleteDebtor } from "./linkedDeletes";

export type SharedDebtInput = { id?: string; person: string; amountCents: number };

export function normalizeSharedDebtInputs(value?: SharedDebtInput | SharedDebtInput[]): SharedDebtInput[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map((item) => ({
    id: item.id,
    person: typeof item.person === 'string' ? item.person.trim() : '',
    amountCents: Number(item.amountCents),
  }));
}

export function validateSharedDebtInputs(links: SharedDebtInput[], totalCents: number) {
  const people = new Set<string>();
  let allocatedCents = 0;
  for (const link of links) {
    const key = link.person.trim().toLocaleLowerCase('pt-BR');
    if (!key) throw new Error('Informe o nome de cada pessoa vinculada.');
    if (people.has(key)) throw new Error('Cada pessoa só pode aparecer uma vez nesta divisão.');
    people.add(key);
    if (!Number.isSafeInteger(link.amountCents) || link.amountCents <= 0) {
      throw new Error('Informe um valor válido para cada pessoa vinculada.');
    }
    allocatedCents += link.amountCents;
    if (!Number.isSafeInteger(allocatedCents) || allocatedCents > totalCents) {
      throw new Error('A soma dos valores vinculados não pode superar o total da compra ou despesa.');
    }
  }
}

export async function saveTransaction(input: Omit<Transaction, 'id' | 'createdAt' | 'month'> & {
  id?: string;
  sharedWith?: SharedDebtInput | SharedDebtInput[];
}) {
  const { sharedWith, ...transactionInput } = input;
  const sharedLinks = normalizeSharedDebtInputs(sharedWith);
  if (!transactionInput.description.trim()) throw new Error('Informe uma descrição.');
  if (!Number.isSafeInteger(transactionInput.amountCents) || transactionInput.amountCents <= 0) throw new Error('Informe um valor válido maior que zero.');
  if (transactionInput.status !== 'cancelled' && !['other', 'reserve-plans'].includes(transactionInput.paymentMode) && !transactionInput.accountId) throw new Error('Selecione a conta utilizada.');
  if (transactionInput.paymentMode === 'reserve-plans' && transactionInput.type !== 'expense') throw new Error('Reserva de planos só pode ser usada em despesas.');
  if (sharedLinks.length && transactionInput.type !== 'expense') throw new Error('Somente despesas podem ter valores vinculados a receber.');
  if (sharedLinks.length && transactionInput.paymentMode === 'card-credit') throw new Error('Registre compras no crédito pela opção de parcelamento.');
  validateSharedDebtInputs(sharedLinks, transactionInput.amountCents);

  const tags = Array.from(new Set((transactionInput.tags ?? [])
    .map((tag) => String(tag).trim().replace(/\s+/g, ' ').slice(0, 30))
    .filter(Boolean))).slice(0, 12);
  const value: Transaction = {
    ...transactionInput,
    categoryId: transactionInput.type === 'income' ? undefined : transactionInput.categoryId,
    tags,
    id: transactionInput.id ?? makeId(),
    month: transactionInput.date.slice(0, 7),
    createdAt: new Date().toISOString(),
  };
  const existingShared = transactionInput.id
    ? await db.debtors.where('sharedExpenseId').equals(transactionInput.id).toArray()
    : [];
  const allDebtorPayments = existingShared.length ? await db.debtorPayments.toArray() : [];
  const normalizePerson = (name: string) => name.trim().toLocaleLowerCase('pt-BR');
  const retainedDebtorIds = new Set<string>();
  const sharedDebtorRows: Debtor[] = [];

  for (const link of sharedLinks) {
    const existingById = link.id ? existingShared.find((item) => item.id === link.id) : undefined;
    if (link.id && !existingById) throw new Error('Uma das dívidas vinculadas não pertence a esta despesa.');
    const existing = existingById ?? existingShared.find((item) =>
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
    sharedDebtorRows.push({
      id,
      person: link.person,
      description: 'Divisão da conta: ' + value.description.trim(),
      originalCents: link.amountCents,
      originDate: value.date,
      categoryId: value.categoryId,
      originalPayment: 'Conta dividida',
      originAccountId: value.accountId,
      notes: value.notes,
      sharedExpenseId: value.id,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
  }

  for (const existing of existingShared) {
    if (retainedDebtorIds.has(existing.id)) continue;
    const receivedCents = allDebtorPayments.filter((payment) => payment.debtorId === existing.id).reduce((sum, payment) => sum + payment.amountCents, 0);
    if (receivedCents > 0) {
      throw new Error('A dívida de ' + existing.person + ' já recebeu pagamentos. Não é possível removê-la desta despesa.');
    }
  }

  const existingReserveMovement = transactionInput.id
    ? await db.reserveMovements.filter((item) => item.linkedTransactionId === transactionInput.id).first()
    : undefined;
  const selectedReserve = transactionInput.paymentMode === 'reserve-plans'
    ? await db.reserves.get(transactionInput.reserveId ?? '')
    : undefined;
  let reserveWithdrawalImpactCents = 0;
  if (transactionInput.paymentMode === 'reserve-plans') {
    if (!selectedReserve) throw new Error('Selecione uma reserva válida para a retirada.');
    if (selectedReserve.closed) throw new Error('A reserva selecionada está concluída. Reabra-a antes de realizar uma retirada.');
    const reserveMoves = await db.reserveMovements.where('reserveId').equals(selectedReserve.id).toArray();
    const balance = reserveMoves.reduce((sum, item) => sum + (item.type === 'withdrawal' ? -item.amountCents : item.amountCents), 0);
    const restored = existingReserveMovement?.reserveId === selectedReserve.id && existingReserveMovement.type === 'withdrawal'
      ? existingReserveMovement.amountCents
      : 0;
    if (transactionInput.amountCents > balance + restored) throw new Error('O saldo da reserva selecionada é insuficiente.');
    const countedBalance = reserveMoves
      .filter((item) => item.id !== existingReserveMovement?.id)
      .reduce((sum, item) => sum + (item.availableBalanceImpactCents ?? 0), 0);
    reserveWithdrawalImpactCents = -calculateReserveWithdrawalImpactCents(transactionInput.amountCents, countedBalance);
    reserveWithdrawalImpactCents *= -1;
  }

  await db.transaction('rw', [db.transactions, db.months, db.debtors, db.debtorPayments, db.reserves, db.reserveMovements], async () => {
    if (existingReserveMovement) await db.reserveMovements.delete(existingReserveMovement.id);
    const transactionValue: Transaction = {
      ...value,
      accountId: transactionInput.paymentMode === 'reserve-plans' ? undefined : value.accountId,
      reserveId: selectedReserve?.id,
    };
    await db.transactions.put(transactionValue);
    if (selectedReserve) await db.reserveMovements.add({
      id: makeId(), reserveId: selectedReserve.id, type: 'withdrawal', amountCents: transactionInput.amountCents,
      date: transactionInput.date, notes: 'Despesa: ' + transactionInput.description.trim(), linkedTransactionId: transactionValue.id,
      availableBalanceImpactCents: reserveWithdrawalImpactCents,
    });
    await db.months.put({ id: value.month, month: value.month, createdAt: new Date().toISOString() });
    if (sharedDebtorRows.length) await db.debtors.bulkPut(sharedDebtorRows);
    const removedIds = existingShared.filter((item) => !retainedDebtorIds.has(item.id)).map((item) => item.id);
    if (removedIds.length) {
      await db.debtors.bulkDelete(removedIds);
      await db.debtorPayments.where('debtorId').anyOf(removedIds).delete();
    }
  });

  return value;
}

export function recurringDateAtIndex(startDate: string, frequency: RecurringFrequency, index: number): string {
  const [year, month, day] = startDate.split('-').map(Number);
  if (frequency === 'daily' || frequency === 'weekly' || frequency === 'biweekly') {
    const step = frequency === 'daily' ? 1 : frequency === 'weekly' ? 7 : 14;
    return new Date(Date.UTC(year, month - 1, day + index * step)).toISOString().slice(0, 10);
  }
  if (frequency === 'monthly') {
    const target = new Date(Date.UTC(year, month - 1 + index, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDay))).toISOString().slice(0, 10);
  }
  const targetYear = year + index;
  const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function firstRecurringIndex(startDate: string, minDate: string, frequency: RecurringFrequency): number {
  if (minDate <= startDate) return 0;
  const [sy, sm] = startDate.split('-').map(Number);
  const [my, mm] = minDate.split('-').map(Number);
  const monthGap = (my - sy) * 12 + mm - sm;
  const dayGap = Math.floor((Date.parse(minDate + 'T00:00:00Z') - Date.parse(startDate + 'T00:00:00Z')) / 86400000);
  if (frequency === 'daily') return Math.max(0, dayGap);
  if (frequency === 'weekly') return Math.max(0, Math.ceil(dayGap / 7));
  if (frequency === 'biweekly') return Math.max(0, Math.ceil(dayGap / 14));
  if (frequency === 'monthly') return Math.max(0, monthGap);
  return Math.max(0, my - sy);
}

export async function saveRecurringTransaction(input: Omit<RecurringTransaction, 'id' | 'createdAt' | 'active' | 'excludedDates'> & { id?: string }) {
  if (!input.description.trim()) throw new Error('Informe a descrição da movimentação recorrente.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor recorrente válido.');
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(input.startDate)) throw new Error('Informe uma data inicial válida.');
  if (input.endDate && (!/^\\d{4}-\\d{2}-\\d{2}$/.test(input.endDate) || input.endDate < input.startDate)) throw new Error('A data final deve ser igual ou posterior à data inicial.');
  if (!['daily', 'weekly', 'biweekly', 'monthly', 'yearly'].includes(input.frequency)) throw new Error('Selecione uma frequência.');
  if (!['pix', 'cash', 'card-debit', 'other'].includes(input.paymentMode)) throw new Error('Forma de pagamento não compatível com recorrência.');
  if (input.paymentMode !== 'other' && (!input.accountId || !(await db.accounts.get(input.accountId)))) throw new Error('Selecione uma conta válida para a recorrência.');
  const existing = input.id ? await db.recurringTransactions.get(input.id) : undefined;
  if (input.id && !existing) throw new Error('Movimentação recorrente não encontrada.');
  const value: RecurringTransaction = { ...input, id: input.id ?? makeId(), active: true, excludedDates: existing?.excludedDates ?? [], createdAt: existing?.createdAt ?? new Date().toISOString() };
  await db.recurringTransactions.put(value);
  await syncRecurringTransactions();
  return value;
}

export async function syncRecurringTransactions(referenceDate = today()): Promise<number> {
  const rules = await db.recurringTransactions.filter((item) => item.active).toArray();
  let createdCount = 0;
  const financialStart = FINANCIAL_START_MONTH + '-01';
  for (const rule of rules) {
    const effectiveStart = rule.startDate < financialStart ? financialStart : rule.startDate;
    let index = firstRecurringIndex(rule.startDate, effectiveStart, rule.frequency);
    for (let generated = 0; generated < 5000; generated += 1, index += 1) {
      const date = recurringDateAtIndex(rule.startDate, rule.frequency, index);
      if (date < effectiveStart) continue;
      if (rule.endDate && date > rule.endDate) break;
      if (!isTransactionVisibleByDate(date, referenceDate)) break;
      if (rule.excludedDates?.includes(date)) continue;
      const existing = await db.transactions.where('[recurringId+recurringDate]').equals([rule.id, date]).first();
      if (existing) {
        if (date <= referenceDate && (existing.status === 'pending' || existing.status === 'receivable')) {
          await db.transactions.update(existing.id, { status: existing.type === 'income' ? 'received' : 'paid' });
        }
        continue;
      }
      try {
        await saveTransaction({
          type: rule.type, description: rule.description, amountCents: rule.amountCents, date,
          categoryId: rule.categoryId, expenseClass: rule.type === 'expense' ? rule.expenseClass : undefined,
          status: date > referenceDate ? (rule.type === 'income' ? 'receivable' : 'pending') : (rule.type === 'income' ? 'received' : 'paid'),
          paymentMode: rule.paymentMode, accountId: rule.accountId, notes: rule.notes,
          recurringId: rule.id, recurringDate: date,
        });
        createdCount += 1;
      } catch (error) {
        console.warn('Não foi possível gerar a recorrência ' + rule.description + ' em ' + date + '.', error);
      }
    }
  }
  return createdCount;
}

export async function deleteRecurringTransaction(id: string) {
  const rule = await db.recurringTransactions.get(id);
  if (!rule) return;
  const generated = await db.transactions.where('recurringId').equals(id).toArray();
  const futureIds = generated.filter((item) => item.date > today()).map((item) => item.id);
  await db.transaction('rw', db.transactions, db.recurringTransactions, async () => {
    if (futureIds.length) await db.transactions.bulkDelete(futureIds);
    await db.recurringTransactions.delete(id);
  });
}

export async function saveTransactionTemplate(input: Omit<TransactionTemplate, 'id' | 'createdAt'> & { id?: string }) {
  if (!input.name.trim() || !input.description.trim()) throw new Error('Informe o nome do modelo e a descrição.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor válido para o modelo.');
  if (!['pix', 'cash', 'card-debit', 'other'].includes(input.paymentMode)) throw new Error('Forma de pagamento inválida para o modelo.');
  if (input.paymentMode !== 'other' && (!input.accountId || !(await db.accounts.get(input.accountId)))) throw new Error('Selecione uma conta válida.');
  const existing = input.id ? await db.transactionTemplates.get(input.id) : undefined;
  const value: TransactionTemplate = { ...input, id: input.id ?? makeId(), createdAt: existing?.createdAt ?? new Date().toISOString() };
  await db.transactionTemplates.put(value);
  return value;
}

export async function deleteTransactionTemplate(id: string) { await db.transactionTemplates.delete(id); }

export async function deleteTransaction(id: string) {
  const recurringTransaction = await db.transactions.get(id);
  if (recurringTransaction?.recurringId && recurringTransaction.recurringDate) {
    const rule = await db.recurringTransactions.get(recurringTransaction.recurringId);
    if (rule) await db.recurringTransactions.update(rule.id, { excludedDates: [...new Set([...(rule.excludedDates ?? []), recurringTransaction.recurringDate])] });
  }
  const sharedDebtors = await db.debtors.where('sharedExpenseId').equals(id).toArray();
  if (sharedDebtors.length) {
    for (const debtor of sharedDebtors) await deleteDebtor(debtor.id);
    await db.reserveMovements.filter((item) => item.linkedTransactionId === id).delete();
    await db.transactions.delete(id);
    return;
  }
  const debtor = await db.debtors.filter((item) => item.linkedTransactionId === id).first();
  if (debtor) {
    await deleteDebtor(debtor.id);
    await db.reserveMovements.filter((item) => item.linkedTransactionId === id).delete();
    return;
  }
  const payment = await db.debtorPayments.filter((item) => item.linkedTransactionId === id).first();
  if (payment) return deleteDebtorPayment(payment.id);
  await db.reserveMovements.filter((item) => item.linkedTransactionId === id).delete();
  await db.transactions.delete(id);
}
