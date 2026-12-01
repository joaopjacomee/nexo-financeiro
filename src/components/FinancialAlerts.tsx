import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, CalendarClock, CheckCircle2, Wallet } from 'lucide-react';
import { db } from '../lib/db';
import { getCategorySpend, getPatrimony, getReserveBalances } from '../lib/finance';
import { money, today } from '../lib/format';
import type { Snapshot } from '../app/types';

type AlertItem = { id: string; tone: 'warning' | 'danger' | 'success'; title: string; detail: string };

function dateAfter(days: number) {
  const date = new Date(`${today()}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function FinancialAlerts({ data, month, revision, showValues }: {
  data: Snapshot; month: string; revision: number; showValues: boolean;
}) {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  useEffect(() => {
    let active = true;
    (async () => {
      const [budgets, categorySpend, installments, patrimony, reserves, thresholdSetting] = await Promise.all([
        db.monthlyBudgets.where('month').equals(month).toArray(),
        getCategorySpend(month),
        db.installments.toArray(),
        getPatrimony(),
        getReserveBalances(),
        db.settings.get('lowBalanceAlertCents'),
      ]);
      const found: AlertItem[] = [];
      for (const budget of budgets) {
        if (budget.budgetCents <= 0) continue;
        const category = data.categories.find((item) => item.id === budget.categoryId);
        const spent = categorySpend.find((item) => item.category.id === budget.categoryId)?.spentCents ?? 0;
        const ratio = spent / budget.budgetCents;
        if (ratio > 1) {
          found.push({ id: `budget-${budget.id}`, tone: 'danger', title: `Orçamento ultrapassado: ${category?.name ?? 'Categoria'}`, detail: `Gasto: ${money(spent)} de ${money(budget.budgetCents)}.` });
        } else if (ratio >= 1) {
          found.push({ id: `budget-${budget.id}`, tone: 'warning', title: `Limite do orçamento alcançado: ${category?.name ?? 'Categoria'}`, detail: `100% utilizado · ${money(budget.budgetCents)} gastos.` });
        } else if (ratio >= .8) {
          found.push({ id: `budget-${budget.id}`, tone: 'warning', title: `Atenção ao orçamento: ${category?.name ?? 'Categoria'}`, detail: `${Math.round(ratio * 100)}% utilizado · ${money(budget.budgetCents - spent)} restantes.` });
        }
      }

      const dueLimit = dateAfter(7);
      const dueByCard = new Map<string, number>();
      for (const item of installments) {
        if (item.dueDate < today() || item.dueDate > dueLimit || item.amountCents <= item.paidCents) continue;
        dueByCard.set(item.cardId, (dueByCard.get(item.cardId) ?? 0) + item.amountCents - item.paidCents);
      }
      for (const [cardId, amount] of dueByCard) {
        const card = data.cards.find((item) => item.id === cardId);
        found.push({ id: `card-${cardId}`, tone: 'warning', title: `Fatura próxima do vencimento: ${card?.name ?? 'Cartão'}`, detail: `Vence nos próximos 7 dias · Em aberto: ${money(amount)}.` });
      }

      const threshold = Number(thresholdSetting?.value ?? 0);
      if (Number.isFinite(threshold) && threshold > 0 && patrimony.freeCash < threshold) {
        found.push({ id: 'low-balance', tone: 'danger', title: 'Saldo disponível abaixo do limite', detail: `Disponível: ${money(patrimony.freeCash)} · Limite configurado: ${money(threshold)}.` });
      }

      for (const item of reserves) {
        if (!item.reserve.closed && item.reserve.targetCents > 0 && item.balanceCents >= item.reserve.targetCents) {
          found.push({ id: `reserve-${item.reserve.id}`, tone: 'success', title: `Meta atingida: ${item.reserve.name}`, detail: `Objetivo de ${money(item.reserve.targetCents)} alcançado.` });
        }
      }
      if (active) setAlerts(found.slice(0, 8));
    })().catch((error) => console.error('Falha ao calcular alertas financeiros.', error));
    return () => { active = false; };
  }, [data.categories, data.cards, month, revision]);

  if (!alerts.length) return null;
  return <section className="financial-alerts-panel panel">
    <div className="financial-alerts-heading"><div><Bell size={17}/><strong>Alertas financeiros</strong></div><span>{alerts.length} {alerts.length === 1 ? 'aviso' : 'avisos'}</span></div>
    <div className="financial-alerts-list">{alerts.map((item) => {
      const Icon = item.id.startsWith('budget') || item.id === 'low-balance' ? AlertTriangle
        : item.id.startsWith('card') ? CalendarClock
        : item.id.startsWith('reserve') ? CheckCircle2 : Wallet;
      return <div className={`financial-alert-item ${item.tone}`} key={item.id}>
        <Icon size={17}/>
        <div><strong>{item.title}</strong><small>{showValues ? item.detail : item.detail.replace(/R\$\s?[\d.,]+/g, '••••')}</small></div>
      </div>;
    })}</div>
  </section>;
}
