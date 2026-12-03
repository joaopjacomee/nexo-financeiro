import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import { allocateInvoicePayment, calculateDailyCdiRate, calculateDailyReserveRate, calculateReserveWithdrawalImpactCents, calculateUnpaidCardCommitmentCents, isBrazilBankBusinessDay, isMonthInAccountingPeriod, mergeBackupRecords, splitInstallmentCents, FINANCIAL_START_MONTH, isTransactionVisibleByDate } from '../calculations';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';

export async function createDebtor(input: Omit<Debtor, 'id' | 'createdAt' | 'linkedTransactionId' | 'sharedPurchaseId'> & {
  paymentMode: Transaction['paymentMode'];
  cardId?: string;
  installmentsCount?: number;
  firstDueMonth?: string;
  reserveId?: string;
}) {
  const person = input.person.trim();
  const description = input.description.trim();
  if (!person || !description) throw new Error('Informe pessoa e descrição.');
  if (!Number.isSafeInteger(input.originalCents) || input.originalCents <= 0) throw new Error('Valor da dívida inválido.');

  const paymentMode = input.paymentMode;
  const paymentLabels: Record<Transaction['paymentMode'], string> = {
    pix: 'Pix', cash: 'Dinheiro', 'card-debit': 'Cartão de débito',
    'card-credit': 'Cartão de crédito', other: 'Outro', 'reserve-plans': 'Reserva de planos',
  };
  const usesAccount = ['pix', 'cash', 'card-debit'].includes(paymentMode);
  if (usesAccount && (!input.originAccountId || !(await db.accounts.get(input.originAccountId)))) {
    throw new Error('Selecione a conta utilizada.');
  }
  if (paymentMode === 'reserve-plans' && input.reserveId && !(await db.reserves.get(input.reserveId))) {
    throw new Error('Caixinha não encontrada.');
  }

  const isCredit = paymentMode === 'card-credit';
  const isFamily = person.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') === 'familia';
  const id = makeId();
  const createdAt = new Date().toISOString();
  let linkedTransactionId: string | undefined;
  let sharedPurchaseId: string | undefined;
  let purchaseValue: import('../../types').Purchase | undefined;
  let installmentRows: Array<{
    id: string; purchaseId: string; cardId: string; number: number; count: number; amountCents: number; paidCents: number; dueMonth: string; dueDate: string;
  }> = [];
  let plansReserve: Reserve | undefined;

  if (isCredit) {
    const card = input.cardId ? await db.cards.get(input.cardId) : undefined;
    if (!card) throw new Error('Selecione um cartão de crédito válido.');
    const count = input.installmentsCount ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 240) throw new Error('Quantidade de parcelas inválida (1 a 240).');
    const firstDueMonth = input.firstDueMonth ?? monthOffset(input.originDate.slice(0, 7), 1);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(firstDueMonth)) throw new Error('Informe o mês da primeira fatura.');
    const currentInstallments = await db.installments.where('cardId').equals(card.id).toArray();
    const currentCommitment = calculateUnpaidCardCommitmentCents(currentInstallments);
    if (card.limitCents > 0 && input.originalCents + currentCommitment > card.limitCents) {
      throw new Error('A compra excede o limite cadastrado do cartão. Limite livre estimado: R$ ' + ((card.limitCents - currentCommitment) / 100).toFixed(2) + '.');
    }
    sharedPurchaseId = makeId();
    purchaseValue = {
      id: sharedPurchaseId, description, totalCents: input.originalCents, cardId: card.id,
      categoryId: input.categoryId, purchaseDate: input.originDate, firstDueMonth, installmentsCount: count,
      createdAt, notes: input.notes, isDebtorCredit: true, isFamilyDebt: isFamily,
    };
    const amounts = splitInstallmentCents(input.originalCents, count);
    installmentRows = amounts.map((amountCents, index) => {
      const dueMonth = monthOffset(firstDueMonth, index);
      const day = Math.min(card.dueDay, daysInMonth(dueMonth));
      return {
        id: makeId(), purchaseId: sharedPurchaseId!, cardId: card.id, number: index + 1, count,
        amountCents, paidCents: 0, dueMonth, dueDate: dueMonth + '-' + String(day).padStart(2, '0'),
      };
    });
  } else {
    if (paymentMode === 'reserve-plans') {
      plansReserve = input.reserveId
        ? await db.reserves.get(input.reserveId)
        : await db.reserves.filter((item) => item.name.trim().toLocaleLowerCase('pt-BR') === 'planos' && !item.closed).first();
      if (!plansReserve || plansReserve.closed) throw new Error('Crie ou reabra a caixinha Planos antes de usar esta forma de pagamento.');
      const movements = await db.reserveMovements.where('reserveId').equals(plansReserve.id).toArray();
      const balance = movements.reduce((sum, item) => sum + (item.type === 'withdrawal' ? -item.amountCents : item.amountCents), 0);
      if (input.originalCents > balance) throw new Error('O saldo da caixinha Planos é insuficiente.');
    }
    linkedTransactionId = makeId();
  }

  const debtor: Debtor = {
    person, description, originalCents: input.originalCents, originDate: input.originDate, dueDate: input.dueDate,
    categoryId: input.categoryId, originalPayment: paymentLabels[paymentMode],
    originAccountId: usesAccount ? input.originAccountId : undefined,
    notes: input.notes, linkedTransactionId, sharedPurchaseId, id, createdAt,
  };
  const loanExpense: Transaction | undefined = linkedTransactionId ? {
    id: linkedTransactionId, type: 'expense',
    description: `Empréstimo para ${person}: ${description}`,
    amountCents: input.originalCents, date: input.originDate, month: input.originDate.slice(0, 7),
    categoryId: input.categoryId, expenseClass: 'Essencial', status: 'paid', paymentMode,
    accountId: usesAccount ? input.originAccountId : undefined, reserveId: plansReserve?.id,
    notes: input.notes, createdAt,
  } : undefined;

  await db.transaction(
    'rw',
    [db.debtors, db.transactions, db.months, db.purchases, db.installments, db.reserveMovements],
    async () => {
      await db.debtors.add(debtor);
      if (purchaseValue) {
        await db.purchases.add(purchaseValue);
        await db.installments.bulkAdd(installmentRows);
        await db.months.bulkPut([...new Set(installmentRows.map((item) => item.dueMonth))].map((month) => ({ id: month, month, createdAt })));
      }
      if (loanExpense) {
        await db.transactions.add(loanExpense);
        await db.months.put({ id: loanExpense.month, month: loanExpense.month, createdAt });
        if (plansReserve) await db.reserveMovements.add({
          id: makeId(), reserveId: plansReserve.id, type: 'withdrawal', amountCents: input.originalCents,
          date: input.originDate, notes: 'Empréstimo para ' + person + ': ' + description,
          linkedTransactionId: loanExpense.id, availableBalanceImpactCents: -input.originalCents,
        });
      }
    },
  );
}

export async function updateDebtor(input: {
  id: string; person: string; description: string; originalCents: number; originDate: string;
  dueDate?: string; categoryId?: string; notes?: string; originAccountId?: string;
}) {
  const debtor = await db.debtors.get(input.id);
  if (!debtor) throw new Error('Lançamento de dívida não encontrado.');
  const person = input.person.trim();
  const description = input.description.trim();
  if (!person || !description) throw new Error('Informe a pessoa e a descrição.');
  if (!Number.isSafeInteger(input.originalCents) || input.originalCents <= 0) throw new Error('Informe um valor válido.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.originDate)) throw new Error('Informe uma data válida.');
  if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw new Error('Informe uma previsão de pagamento válida.');
  if (input.categoryId && !(await db.categories.get(input.categoryId))) throw new Error('Categoria não encontrada.');
  const payments = await db.debtorPayments.where('debtorId').equals(debtor.id).toArray();
  const receivedCents = payments.reduce((sum, payment) => sum + payment.amountCents, 0);
  if (input.originalCents < receivedCents) throw new Error('O valor original não pode ser menor que o que já foi recebido.');
  const purchase = debtor.sharedPurchaseId ? await db.purchases.get(debtor.sharedPurchaseId) : undefined;
  const isFamily = person.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') === 'familia';
  const updatedAt = new Date().toISOString();

  if (purchase?.isDebtorCredit) {
    const [card, currentInstallments] = await Promise.all([
      db.cards.get(purchase.cardId),
      db.installments.where('purchaseId').equals(purchase.id).toArray(),
    ]);
    if (!card || !currentInstallments.length) throw new Error('Não foi possível localizar o cartão ou as parcelas desta dívida.');
    const sorted = currentInstallments.sort((a, b) => a.number - b.number);
    const otherCommitment = calculateUnpaidCardCommitmentCents(
      (await db.installments.where('cardId').equals(card.id).toArray())
        .filter((item) => item.purchaseId !== purchase.id),
    );
    const amounts = splitInstallmentCents(input.originalCents, sorted.length);
    for (let index = 0; index < amounts.length; index += 1) amounts[index] = Math.max(amounts[index], sorted[index].paidCents);
    let excess = amounts.reduce((sum, amount) => sum + amount, 0) - input.originalCents;
    for (let index = amounts.length - 1; index >= 0 && excess > 0; index -= 1) {
      const available = amounts[index] - sorted[index].paidCents;
      const reduction = Math.min(available, excess);
      amounts[index] -= reduction;
      excess -= reduction;
    }
    if (excess > 0) throw new Error('O novo valor não cobre as parcelas que já foram pagas.');
    const updatedCommitment = calculateUnpaidCardCommitmentCents(
      sorted.map((item, index) => ({ ...item, amountCents: amounts[index] })),
    );
    if (card.limitCents > 0 && updatedCommitment + otherCommitment > card.limitCents) {
      throw new Error('O novo valor excede o limite disponível do cartão.');
    }
    await db.transaction('rw', db.debtors, db.purchases, db.installments, db.months, async () => {
      await db.debtors.update(debtor.id, {
        person, description, originalCents: input.originalCents, originDate: input.originDate,
        dueDate: input.dueDate || undefined, categoryId: input.categoryId, notes: input.notes?.trim() || undefined,
      });
      await db.purchases.update(purchase.id, {
        description, totalCents: input.originalCents, purchaseDate: input.originDate,
        categoryId: input.categoryId, notes: input.notes?.trim() || undefined, isFamilyDebt: isFamily,
      });
      await db.installments.bulkPut(sorted.map((item, index) => ({ ...item, amountCents: amounts[index] })));
      await db.months.put({ id: input.originDate.slice(0, 7), month: input.originDate.slice(0, 7), createdAt: updatedAt });
    });
    return;
  }

  const transaction = debtor.linkedTransactionId ? await db.transactions.get(debtor.linkedTransactionId) : undefined;
  if (debtor.linkedTransactionId && !transaction) throw new Error('A movimentação financeira vinculada não foi encontrada.');
  if (transaction && ['pix', 'cash', 'card-debit'].includes(transaction.paymentMode)) {
    const accountId = input.originAccountId || debtor.originAccountId;
    if (!accountId || !(await db.accounts.get(accountId))) throw new Error('Selecione uma conta válida.');
  }
  const accountId = input.originAccountId || debtor.originAccountId;
  await db.transaction('rw', db.debtors, db.transactions, db.months, db.reserveMovements, async () => {
    await db.debtors.update(debtor.id, {
      person, description, originalCents: input.originalCents, originDate: input.originDate,
      dueDate: input.dueDate || undefined, categoryId: input.categoryId,
      originAccountId: accountId, notes: input.notes?.trim() || undefined,
    });
    if (transaction) {
      const nextTransaction = {
        ...transaction,
        description: `Empréstimo para ${person}: ${description}`,
        amountCents: input.originalCents,
        date: input.originDate,
        month: input.originDate.slice(0, 7),
        categoryId: input.categoryId,
        accountId: ['pix', 'cash', 'card-debit'].includes(transaction.paymentMode) ? accountId : transaction.accountId,
        notes: input.notes?.trim() || undefined,
      };
      await db.transactions.put(nextTransaction);
      await db.months.put({ id: nextTransaction.month, month: nextTransaction.month, createdAt: updatedAt });
      const linkedReserveMovement = await db.reserveMovements.filter((item) => item.linkedTransactionId === transaction.id).first();
      if (linkedReserveMovement) await db.reserveMovements.update(linkedReserveMovement.id, {
        amountCents: input.originalCents, date: input.originDate,
        notes: `Empréstimo para ${person}: ${description}`,
        availableBalanceImpactCents: -input.originalCents,
      });
    }
  });
}

export async function receiveDebtorPayment(input: { debtorId: string; accountId: string; amountCents: number; date: string; notes?: string }) {
  const debtor = await db.debtors.get(input.debtorId);
  const [payments, account] = await Promise.all([db.debtorPayments.where('debtorId').equals(input.debtorId).toArray(), db.accounts.get(input.accountId)]);
  if (!debtor || !account) throw new Error('Selecione uma dívida e uma conta válidas.');
  const received = payments.reduce((sum, item) => sum + item.amountCents, 0);
  const remaining = debtor.originalCents - received;
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > remaining) throw new Error('O recebimento deve ser maior que zero e não pode superar o saldo devido.');
  const isFamily = debtor.person.trim().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLocaleLowerCase('pt-BR') === 'familia';
  const linkedTransactionId = isFamily ? undefined : makeId();
  const paymentTransaction: Transaction | undefined = linkedTransactionId ? {
    id: linkedTransactionId,
    type: 'income',
    description: `Pagamento - ${debtor.person}`,
    amountCents: input.amountCents,
    date: input.date,
    month: input.date.slice(0, 7),
    categoryId: debtor.categoryId,
    status: 'received',
    paymentMode: 'pix',
    accountId: input.accountId,
    notes: input.notes,
    createdAt: new Date().toISOString(),
  } : undefined;
  await db.transaction('rw', db.debtorPayments, db.transactions, db.months, async () => {
    await db.debtorPayments.add({ id: makeId(), ...input, linkedTransactionId });
    if (paymentTransaction) {
      await db.transactions.add(paymentTransaction);
      await db.months.put({ id: paymentTransaction.month, month: paymentTransaction.month, createdAt: new Date().toISOString() });
    }
  });
}

export async function deleteDebtorPayment(paymentId: string) {
  const payment = await db.debtorPayments.get(paymentId);
  if (!payment) return;
  await db.transaction('rw', db.debtorPayments, db.transactions, async () => {
    await db.debtorPayments.delete(paymentId);
    if (payment.linkedTransactionId) await db.transactions.delete(payment.linkedTransactionId);
  });
}
