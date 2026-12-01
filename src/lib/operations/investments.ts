import { db, initializeDatabase } from '../db';
import { daysInMonth, makeId, monthOffset, today } from '../format';
import { allocateInvoicePayment, calculateDailyCdiRate, calculateDailyReserveRate, calculateReserveWithdrawalImpactCents, calculateUnpaidCardCommitmentCents, isBrazilBankBusinessDay, isMonthInAccountingPeriod, mergeBackupRecords, splitInstallmentCents, FINANCIAL_START_MONTH, isTransactionVisibleByDate } from '../calculations';
import type { Account, Card, CdiRate, Debtor, Investment, Reserve, ReserveClosing, Transaction, RecurringTransaction, RecurringFrequency, TransactionTemplate } from '../../types';

export async function createInvestment(input: Omit<Investment, 'id' | 'balanceCents' | 'createdAt'>) {
  if (!input.name.trim() || input.initialCents < 0 || input.cdiPercent <= 0) throw new Error('Confira nome, valor inicial e percentual do CDI.');
  await db.investments.add({ ...input, id: makeId(), balanceCents: input.initialCents, createdAt: new Date().toISOString() });
  await processCdiAccruals();
}

export async function moveInvestment(input: { investmentId: string; accountId: string; type: 'contribution' | 'withdrawal'; amountCents: number; date: string; notes?: string }) {
  const [investment, account] = await Promise.all([db.investments.get(input.investmentId), db.accounts.get(input.accountId)]);
  if (!investment || !account || !Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Investimento, conta ou valor inválido.');
  if (input.date < investment.initialDate) throw new Error('A movimentação não pode ser anterior à data inicial da aplicação.');
  if (input.type === 'withdrawal' && input.amountCents > investment.balanceCents) throw new Error('A retirada supera o saldo da aplicação.');
  await db.transaction('rw', db.investments, db.investmentMovements, async () => {
    await db.investmentMovements.add({ id: makeId(), ...input });
    await db.investments.update(investment.id, { balanceCents: investment.balanceCents + (input.type === 'contribution' ? input.amountCents : -input.amountCents) });
  });
  await processCdiAccruals();
}

export async function importCdiRates(records: Array<{ date: string; annualRate: number }>, source = 'Importação manual') {
  const valid = records.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.annualRate) && row.annualRate >= 0 && row.annualRate <= 100);
  if (!valid.length) throw new Error('Nenhuma taxa válida encontrada. Use data no formato AAAA-MM-DD e CDI anual em percentual.');
  await db.cdiRates.bulkPut(valid.map((row): CdiRate => ({ id: row.date, date: row.date, annualRate: row.annualRate, source })));
  return valid.length;
}

export async function processCdiAccruals() {
  const [investments, rates, movements] = await Promise.all([
    db.investments.toArray(), db.cdiRates.orderBy('date').toArray(), db.investmentMovements.toArray(),
  ]);
  if (!rates.length || !investments.length) return 0;
  let processedCount = 0;
  await db.transaction('rw', db.investments, db.cdiAccruals, db.investmentMovements, async () => {
    for (const investment of investments) {
      let balance = investment.initialCents;
      let movementIndex = 0;
      const investmentMoves = movements.filter((move) => move.investmentId === investment.id).sort((a, b) => a.date.localeCompare(b.date));
      await db.cdiAccruals.where('investmentId').equals(investment.id).delete();
      for (const rate of rates) {
        if (rate.date < investment.initialDate) continue;
        while (movementIndex < investmentMoves.length && investmentMoves[movementIndex].date <= rate.date) {
          const move = investmentMoves[movementIndex];
          balance += move.type === 'contribution' ? move.amountCents : -move.amountCents;
          movementIndex += 1;
        }
        const dailyYield = calculateDailyCdiRate(rate.annualRate, investment.cdiPercent);
        const amountCents = Math.round(Math.max(0, balance) * dailyYield);
        balance += amountCents;
        await db.cdiAccruals.add({ id: makeId(), investmentId: investment.id, date: rate.date, rateDaily: dailyYield, amountCents, balanceAfterCents: balance });
        processedCount += 1;
      }
      while (movementIndex < investmentMoves.length) {
        const move = investmentMoves[movementIndex];
        balance += move.type === 'contribution' ? move.amountCents : -move.amountCents;
        movementIndex += 1;
      }
      await db.investments.update(investment.id, { balanceCents: Math.max(0, balance), lastAccrualDate: rates[rates.length - 1].date });
    }
  });
  return processedCount;
}
