import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import { allocateInvoicePayment, calculateDailyCdiRate, calculateDailyReserveRate, calculateReserveWithdrawalImpactCents, calculateUnpaidCardCommitmentCents, isBrazilBankBusinessDay, isMonthInAccountingPeriod, mergeBackupRecords, splitInstallmentCents, FINANCIAL_START_MONTH, isTransactionVisibleByDate } from '../calculations';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';

export async function saveReserve(input: Omit<Reserve, 'id' | 'createdAt'> & { id?: string }) {
  if (!input.name.trim() || !Number.isSafeInteger(input.targetCents) || input.targetCents < 0) throw new Error('Informe nome e uma meta válida.');
  const annualYieldPercent = input.annualYieldPercent ?? 14.33;
  if (!Number.isFinite(annualYieldPercent) || annualYieldPercent < 0 || annualYieldPercent > 100) throw new Error('Informe um rendimento anual entre 0% e 100%.');
  if (input.id) await processReserveYields();
  const existing = input.id ? await db.reserves.get(input.id) : undefined;
  if (input.id && !existing) throw new Error('Caixinha não encontrada.');
  const value: Reserve = {
    ...existing,
    ...input,
    id: input.id ?? makeId(),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    annualYieldPercent,
    lastYieldDate: today(),
  };
  await db.reserves.put(value);
}

export function reserveMovementDelta(type: 'deposit' | 'withdrawal' | 'yield' | 'adjustment', amountCents: number) {
  return type === 'withdrawal' ? -amountCents : amountCents;
}

export async function processReserveYields(referenceDate = today()) {
  const reserves = await db.reserves.toArray();
  let processed = 0;
  await db.transaction('rw', db.reserves, db.reserveMovements, async () => {
    for (const reserve of reserves) {
      const lastDate = reserve.lastYieldDate ?? reserve.createdAt.slice(0, 10);
      if (lastDate >= referenceDate) continue;
      const moves = await db.reserveMovements.where('reserveId').equals(reserve.id).toArray();
      let balance = moves
        .filter((move) => move.date <= lastDate)
        .reduce((sum, move) => sum + reserveMovementDelta(move.type, move.amountCents), 0);
      const annualRate = reserve.annualYieldPercent ?? 14.33;
      const dailyRate = annualRate > 0 ? calculateDailyReserveRate(annualRate) : 0;
      let remainderCents = reserve.yieldRemainderCents ?? 0;
      const cursor = new Date(`${lastDate}T00:00:00.000Z`);
      while (true) {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        const date = cursor.toISOString().slice(0, 10);
        if (date > referenceDate) break;
        for (const move of moves) {
          if (move.date === date) balance += reserveMovementDelta(move.type, move.amountCents);
        }
        if (isBrazilBankBusinessDay(date) && dailyRate > 0 && balance > 0) {
          const exactYieldCents = (balance + remainderCents) * dailyRate;
          const amountCents = Math.floor(exactYieldCents);
          remainderCents = exactYieldCents - amountCents;
          if (amountCents > 0) {
            await db.reserveMovements.add({
              id: makeId(),
              reserveId: reserve.id,
              type: 'yield',
              amountCents,
              date,
              notes: 'Rendimento diário automático',
            });
            balance += amountCents;
            processed += 1;
          }
        }
      }
      await db.reserves.update(reserve.id, { lastYieldDate: referenceDate, yieldRemainderCents: remainderCents });
    }
  });
  return processed;
}

export async function saveReserveClosing(input: { reserveId: string; month: string; actualBalanceCents: number }): Promise<ReserveClosing> {
  if (!/^\d{4}-\d{2}$/.test(input.month)) throw new Error('Selecione um mês válido.');
  if (!Number.isSafeInteger(input.actualBalanceCents) || input.actualBalanceCents < 0) throw new Error('Informe um saldo real válido.');
  if (input.month >= today().slice(0, 7)) throw new Error('O fechamento só pode ser feito depois que o mês terminar.');

  await processReserveYields(today());
  const reserve = await db.reserves.get(input.reserveId);
  if (!reserve) throw new Error('Caixinha não encontrada.');

  const closingDate = `${input.month}-${String(daysInMonth(input.month)).padStart(2, '0')}`;
  const reserveClosings = await db.reserveClosings.where('reserveId').equals(input.reserveId).toArray();
  const latestClosing = reserveClosings.sort((a, b) => b.month.localeCompare(a.month))[0];
  if (latestClosing && input.month < latestClosing.month) {
    throw new Error('Feche os meses em ordem. Para corrigir, ajuste primeiro o fechamento mais recente.');
  }

  const existing = reserveClosings.find((item) => item.month === input.month);
  const movements = await db.reserveMovements.where('reserveId').equals(input.reserveId).toArray();
  const estimatedBalanceCents = existing?.estimatedBalanceCents ?? movements
    .filter((move) => move.date <= closingDate)
    .reduce((sum, move) => sum + reserveMovementDelta(move.type, move.amountCents), 0);
  const differenceCents = input.actualBalanceCents - estimatedBalanceCents;
  const closingId = existing?.id ?? makeId();
  const closing: ReserveClosing = {
    id: closingId,
    reserveId: input.reserveId,
    month: input.month,
    estimatedBalanceCents,
    actualBalanceCents: input.actualBalanceCents,
    differenceCents,
    closedAt: new Date().toISOString(),
  };

  await db.transaction('rw', db.reserves, db.reserveMovements, db.reserveClosings, async () => {
    if (existing) {
      await db.reserveMovements.filter((move) => move.linkedClosingId === existing.id).delete();
    }
    // Future auto-yield entries were calculated from the old estimate. Rebuild them
    // from the actual closing value, while preserving user deposits and withdrawals.
    await db.reserveMovements.where('reserveId').equals(input.reserveId)
      .filter((move) => move.type === 'yield' && move.date > closingDate)
      .delete();
    if (differenceCents !== 0) {
      await db.reserveMovements.add({
        id: makeId(),
        reserveId: input.reserveId,
        type: 'adjustment',
        amountCents: differenceCents,
        date: closingDate,
        notes: `Ajuste do fechamento de ${input.month}`,
        linkedClosingId: closingId,
      });
    }
    await db.reserveClosings.put(closing);
    await db.reserves.update(input.reserveId, { lastYieldDate: closingDate, yieldRemainderCents: 0 });
  });

  // Recalculate all days after the closing using the real balance as the base.
  await processReserveYields(today());
  return closing;
}

export async function moveReserve(input: { reserveId: string; type: 'deposit' | 'withdrawal'; amountCents: number; date: string; notes?: string; sourceAccountId?: string; destinationAccountId?: string }) {
  const reserve = await db.reserves.get(input.reserveId);
  if (!reserve) throw new Error('Caixinha não encontrada.');
  const moves = await db.reserveMovements.where('reserveId').equals(input.reserveId).toArray();
  const balance = moves.reduce((sum, item) => sum + reserveMovementDelta(item.type, item.amountCents), 0);
  const countedBalance = moves.reduce((sum, item) => sum + (item.availableBalanceImpactCents ?? 0), 0);
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor válido.');
  if (input.type === 'withdrawal' && input.amountCents > balance) throw new Error('A retirada não pode superar o valor reservado.');

  let sourceAccount: Account | undefined;
  let destinationAccount: Account | undefined;
  if (input.type === 'deposit') {
    if (!input.sourceAccountId) throw new Error('Selecione a conta de origem do valor reservado.');
    sourceAccount = await db.accounts.get(input.sourceAccountId);
    if (!sourceAccount) throw new Error('A conta de origem selecionada não foi encontrada.');
  } else {
    if (!input.destinationAccountId) throw new Error('Selecione a conta que receberá o valor retirado.');
    destinationAccount = await db.accounts.get(input.destinationAccountId);
    if (!destinationAccount) throw new Error('A conta de destino selecionada não foi encontrada.');
  }

  const availableBalanceImpactCents = input.type === 'deposit'
    ? input.amountCents
    : calculateReserveWithdrawalImpactCents(input.amountCents, countedBalance);
  const sourceName = sourceAccount
    ? [sourceAccount.institution.trim(), sourceAccount.name.trim() !== sourceAccount.institution.trim() ? sourceAccount.name.trim() : ''].filter(Boolean).join(' · ') || sourceAccount.name
    : undefined;
  const destinationName = destinationAccount
    ? [destinationAccount.institution.trim(), destinationAccount.name.trim() !== destinationAccount.institution.trim() ? destinationAccount.name.trim() : ''].filter(Boolean).join(' · ') || destinationAccount.name
    : undefined;
  await db.reserveMovements.add({
    id: makeId(),
    reserveId: input.reserveId,
    type: input.type,
    amountCents: input.amountCents,
    date: input.date,
    notes: input.notes,
    ...(sourceAccount ? { sourceAccountId: sourceAccount.id, sourceName } : {}),
    ...(destinationAccount ? { destinationAccountId: destinationAccount.id, destinationName } : {}),
    availableBalanceImpactCents,
  });
}

function previousIsoDay(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

/** Rebuild automatic yields after editing an older manual reserve movement. */
async function rebuildReserveYieldsFromDate(reserveId: string, startDate: string) {
  const referenceDate = today();
  if (startDate > referenceDate) return;

  await db.reserves.update(reserveId, { lastYieldDate: previousIsoDay(startDate), yieldRemainderCents: 0 });
  await db.reserveMovements.where('reserveId').equals(reserveId)
    .filter((move) => move.type === 'yield' && move.date >= startDate)
    .delete();

  const closings = (await db.reserveClosings.where('reserveId').equals(reserveId).toArray())
    .filter((closing) => `${closing.month}-${String(daysInMonth(closing.month)).padStart(2, '0')}` >= startDate)
    .sort((a, b) => a.month.localeCompare(b.month));

  for (const closing of closings) {
    const closingDate = `${closing.month}-${String(daysInMonth(closing.month)).padStart(2, '0')}`;
    await db.reserveMovements.filter((move) => move.linkedClosingId === closing.id).delete();
    await processReserveYields(closingDate);

    const movements = await db.reserveMovements.where('reserveId').equals(reserveId).toArray();
    const estimatedBalanceCents = movements
      .filter((move) => move.date <= closingDate)
      .reduce((sum, move) => sum + reserveMovementDelta(move.type, move.amountCents), 0);
    const differenceCents = closing.actualBalanceCents - estimatedBalanceCents;
    await db.reserveClosings.update(closing.id, { estimatedBalanceCents, differenceCents });
    if (differenceCents !== 0) {
      await db.reserveMovements.add({
        id: makeId(),
        reserveId,
        type: 'adjustment',
        amountCents: differenceCents,
        date: closingDate,
        notes: `Ajuste do fechamento de ${closing.month}`,
        linkedClosingId: closing.id,
      });
    }
    await db.reserves.update(reserveId, { lastYieldDate: closingDate, yieldRemainderCents: 0 });
  }

  await processReserveYields(referenceDate);
}

export async function editReserveMovement(input: {
  movementId: string;
  amountCents: number;
  date: string;
  notes?: string;
  sourceAccountId?: string;
  destinationAccountId?: string;
}) {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor válido maior que zero.');
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(input.date)) throw new Error('Informe uma data válida.');

  let reserveId = '';
  let recalculateFrom: string | undefined;
  await db.transaction('rw', [db.accounts, db.reserves, db.reserveMovements], async () => {
    const existing = await db.reserveMovements.get(input.movementId);
    if (!existing) throw new Error('Movimentação da caixinha não encontrada.');
    if (existing.type !== 'deposit' && existing.type !== 'withdrawal') {
      throw new Error('Somente aportes e retiradas manuais podem ser editados aqui.');
    }
    if (existing.linkedTransactionId) {
      throw new Error('Essa retirada está vinculada a uma despesa. Edite a despesa na aba Movimentações.');
    }
    if (!(await db.reserves.get(existing.reserveId))) throw new Error('Caixinha não encontrada.');

    const movements = await db.reserveMovements.where('reserveId').equals(existing.reserveId).toArray();
    const otherMovements = movements.filter((move) => move.id !== existing.id);
    const balanceWithoutMovement = otherMovements
      .reduce((sum, move) => sum + reserveMovementDelta(move.type, move.amountCents), 0);
    if (existing.type === 'withdrawal' && input.amountCents > balanceWithoutMovement) {
      throw new Error('A retirada não pode superar o saldo disponível na caixinha.');
    }

    let account: Account | undefined;
    if (existing.type === 'deposit') {
      if (!input.sourceAccountId) throw new Error('Selecione a conta de origem do aporte.');
      account = await db.accounts.get(input.sourceAccountId);
      if (!account) throw new Error('A conta de origem selecionada não foi encontrada.');
    } else {
      if (!input.destinationAccountId) throw new Error('Selecione a conta que recebeu a retirada.');
      account = await db.accounts.get(input.destinationAccountId);
      if (!account) throw new Error('A conta de destino selecionada não foi encontrada.');
    }

    const countedBalanceWithoutMovement = otherMovements
      .reduce((sum, move) => sum + (move.availableBalanceImpactCents ?? 0), 0);
    const availableBalanceImpactCents = existing.type === 'deposit'
      ? input.amountCents
      : calculateReserveWithdrawalImpactCents(input.amountCents, countedBalanceWithoutMovement);
    const accountName = [account.institution.trim(), account.name.trim() !== account.institution.trim() ? account.name.trim() : '']
      .filter(Boolean).join(' · ') || account.name;

    await db.reserveMovements.update(existing.id, {
      amountCents: input.amountCents,
      date: input.date,
      notes: input.notes?.trim() || undefined,
      sourceAccountId: existing.type === 'deposit' ? account.id : undefined,
      sourceName: existing.type === 'deposit' ? accountName : undefined,
      destinationAccountId: existing.type === 'withdrawal' ? account.id : undefined,
      destinationName: existing.type === 'withdrawal' ? accountName : undefined,
      availableBalanceImpactCents,
    });
    reserveId = existing.reserveId;
    if (existing.amountCents !== input.amountCents || existing.date !== input.date) {
      recalculateFrom = existing.date < input.date ? existing.date : input.date;
    }
  });

  if (recalculateFrom) await rebuildReserveYieldsFromDate(reserveId, recalculateFrom);
}

export async function deleteReserve(reserveId: string) {
  await db.transaction('rw', db.reserves, db.reserveMovements, db.reserveClosings, async () => {
    await db.reserveMovements.where('reserveId').equals(reserveId).delete();
    await db.reserveClosings.where('reserveId').equals(reserveId).delete();
    await db.reserves.delete(reserveId);
  });
}

export async function deleteReserveMovement(movementId: string) {
  const movement = await db.reserveMovements.get(movementId);
  if (movement?.type === 'adjustment') {
    throw new Error('Esse ajuste está vinculado ao fechamento mensal. Corrija o valor pelo fechamento da caixinha.');
  }
  await db.reserveMovements.delete(movementId);
}
