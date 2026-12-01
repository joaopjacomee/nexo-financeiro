import { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, CalendarDays, ChartColumnIncreasing, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { db } from '../lib/db';
import { getCategorySpend, getMonthSummary } from '../lib/finance';
import type { MonthSummary } from '../lib/finance';
import { addMonths } from '../lib/month';
import { daysInMonth, monthBR, money, today } from '../lib/format';
import { FINANCIAL_START_MONTH, isExpenseInAccountingPeriod, isTransactionVisibleByDate, shouldHideDebtorPurchaseFromMovements } from '../lib/calculations';
import type { Category, Debtor } from '../types';
import type { CommonProps } from '../app/types';
import { MonthSelector, PageHeading, Panel, PanelHeader, StatCard } from '../components/ui';

type InsightState = {
  topCategory: { category: Category; spentCents: number } | null;
  currentExpenseCents: number;
  previousExpenseCents: number | null;
  averageExpenseCents: number;
  averageMonths: number;
  weekdays: Array<{ name: string; spentCents: number }>;
  projectedFreeCents: number | null;
  monthSummary: MonthSummary;
};

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function personalAmount(total: number, debtors: Debtor[]) {
  return Math.max(0, total - debtors.reduce((sum, item) => sum + item.originalCents, 0));
}

export function InsightsPage({ month, setMonth, showValues, revision }: CommonProps) {
  const [insights, setInsights] = useState<InsightState | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      const [categoryRows, summary, transactions, allPurchases, allDebtors] = await Promise.all([
        getCategorySpend(month),
        getMonthSummary(month),
        db.transactions.where('month').equals(month).toArray(),
        db.purchases.toArray(),
        db.debtors.toArray(),
      ]);
      const currentExpenses = summary.cashExpensesCents + summary.installmentsCents;
      const previousMonth = addMonths(month, -1);
      const previousSummary = previousMonth >= FINANCIAL_START_MONTH ? await getMonthSummary(previousMonth) : null;
      const comparisonMonths = [0, 1, 2].map((offset) => addMonths(month, -offset)).filter((value) => value >= FINANCIAL_START_MONTH);
      const historicalSummaries = await Promise.all(comparisonMonths.map((value) => getMonthSummary(value)));
      const historicalExpenses = historicalSummaries.map((item) => item.cashExpensesCents + item.installmentsCents);
      const average = historicalExpenses.length
        ? Math.round(historicalExpenses.reduce((sum, value) => sum + value, 0) / historicalExpenses.length)
        : 0;

      const weekdayTotals = Array.from({ length: 7 }, (_, index) => ({ name: WEEKDAYS[index], spentCents: 0 }));
      const transactionDebtors = new Map<string, Debtor[]>();
      for (const debtor of allDebtors) {
        if (!debtor.sharedExpenseId) continue;
        const rows = transactionDebtors.get(debtor.sharedExpenseId) ?? [];
        rows.push(debtor);
        transactionDebtors.set(debtor.sharedExpenseId, rows);
      }
      for (const tx of transactions) {
        if (tx.type !== 'expense' || tx.status === 'cancelled' || !isTransactionVisibleByDate(tx.date, today()) || !isExpenseInAccountingPeriod(tx.date)) continue;
        const linked = transactionDebtors.get(tx.id) ?? [];
        if (shouldHideDebtorPurchaseFromMovements(tx.amountCents, linked.length > 0)) continue;
        const amount = personalAmount(tx.amountCents, linked);
        if (amount <= 0) continue;
        const day = new Date(`${tx.date}T12:00:00`).getDay();
        weekdayTotals[day].spentCents += amount;
      }
      const purchaseDebtors = new Map<string, Debtor[]>();
      for (const debtor of allDebtors) {
        if (!debtor.sharedPurchaseId) continue;
        const rows = purchaseDebtors.get(debtor.sharedPurchaseId) ?? [];
        rows.push(debtor);
        purchaseDebtors.set(debtor.sharedPurchaseId, rows);
      }
      for (const purchase of allPurchases) {
        if (purchase.purchaseDate.slice(0, 7) !== month || purchase.isFamilyDebt || purchase.purchaseDate > today()) continue;
        const linked = purchaseDebtors.get(purchase.id) ?? [];
        if (shouldHideDebtorPurchaseFromMovements(purchase.totalCents, linked.length > 0)) continue;
        const amount = personalAmount(purchase.totalCents, linked);
        if (amount <= 0) continue;
        const day = new Date(`${purchase.purchaseDate}T12:00:00`).getDay();
        weekdayTotals[day].spentCents += amount;
      }

      let projectedFreeCents: number | null = null;
      if (month === today().slice(0, 7)) {
        const elapsedDays = Math.max(1, Number(today().slice(8, 10)));
        const remainingDays = Math.max(0, daysInMonth(month) - elapsedDays);
        const pastCashExpenses = transactions
          .filter((tx) => tx.type === 'expense' && tx.status !== 'cancelled' && tx.date <= today() && isExpenseInAccountingPeriod(tx.date))
          .reduce((sum, tx) => sum + tx.amountCents, 0);
        const dailyAverage = pastCashExpenses / elapsedDays;
        projectedFreeCents = Math.round(summary.freeCents - dailyAverage * remainingDays);
      }
      const top = categoryRows.filter((item) => item.spentCents > 0).sort((a, b) => b.spentCents - a.spentCents)[0];
      if (active) setInsights({
        topCategory: top ? { category: top.category, spentCents: top.spentCents } : null,
        currentExpenseCents: currentExpenses,
        previousExpenseCents: previousSummary ? previousSummary.cashExpensesCents + previousSummary.installmentsCents : null,
        averageExpenseCents: average,
        averageMonths: historicalExpenses.length,
        weekdays: weekdayTotals.sort((a, b) => b.spentCents - a.spentCents),
        projectedFreeCents,
        monthSummary: summary,
      });
    })().catch((error) => console.error('Falha ao calcular inteligência financeira.', error));
    return () => { active = false; };
  }, [month, revision]);

  const delta = insights?.previousExpenseCents === null || insights?.previousExpenseCents === undefined
    ? null : insights.currentExpenseCents - insights.previousExpenseCents;
  const changePercent = delta !== null && insights?.previousExpenseCents
    ? Math.round(delta / insights.previousExpenseCents * 100) : null;
  const maxWeekday = Math.max(1, ...(insights?.weekdays.map((item) => item.spentCents) ?? [1]));
  return <>
    <PageHeading eyebrow="ANÁLISES" title="Inteligência financeira" description="Leituras calculadas a partir das suas próprias movimentações." action={<MonthSelector month={month} setMonth={setMonth}/>}/>
    {!insights ? <Panel><div className="info-note"><Activity size={17}/> Calculando seus indicadores...</div></Panel> : <>
      <div className="stat-grid stat-grid-three">
        <StatCard label="Gastos no período" value={money(insights.currentExpenseCents)} icon={ArrowUpRight} tone="pink" hidden={!showValues}/>
        <StatCard label={`Média de ${insights.averageMonths} ${insights.averageMonths === 1 ? 'mês' : 'meses'}`} value={money(insights.averageExpenseCents)} icon={ChartColumnIncreasing} tone="lavender" hidden={!showValues}/>
        <StatCard label="Saldo previsto do mês" value={money(insights.monthSummary.freeCents)} icon={Wallet} tone="green" hidden={!showValues}/>
      </div>
      <div className="insights-grid">
        <Panel>
          <PanelHeader title="Categoria com maior gasto" subtitle={monthBR(month)}/>
          {insights.topCategory ? <div className="insight-highlight"><span className="insight-category-dot" style={{ background: insights.topCategory.category.color }}/><div><strong>{insights.topCategory.category.name}</strong><small>{showValues ? money(insights.topCategory.spentCents) : '••••'}</small></div></div> : <p className="panel-subtitle">Ainda não há despesas por categoria neste mês.</p>}
        </Panel>
        <Panel>
          <PanelHeader title="Comparação com o mês anterior" subtitle={insights.previousExpenseCents === null ? 'Sem período anterior dentro do controle financeiro' : monthBR(addMonths(month, -1))}/>
          {delta === null ? <p className="panel-subtitle">Ainda não há um mês anterior válido para comparar.</p> : <div className={`insight-comparison ${delta > 0 ? 'negative' : 'positive'}`}>
            {delta > 0 ? <TrendingUp size={22}/> : delta < 0 ? <TrendingDown size={22}/> : <Activity size={22}/>}
            <div><strong>{delta === 0 ? 'Gastos iguais' : `${delta > 0 ? 'Aumento de ' : 'Redução de '}${showValues ? money(Math.abs(delta)) : '••••'}`}</strong><small>{changePercent === null ? 'Variação percentual indisponível' : `${Math.abs(changePercent)}% em relação ao mês anterior`}</small></div>
          </div>}
        </Panel>
        <Panel className="insight-weekdays-panel">
          <PanelHeader title="Dias em que você mais gasta" subtitle="Pela data da compra ou do lançamento"/>
          <div className="weekday-bars">{insights.weekdays.map((item) => <div className="weekday-row" key={item.name}>
            <span>{item.name}</span><div className="progress-track"><i style={{ width: `${item.spentCents / maxWeekday * 100}%` }}/></div><strong>{showValues ? money(item.spentCents) : '••••'}</strong>
          </div>)}</div>
          <div className="form-footnote"><CalendarDays size={14}/> Compras no crédito são atribuídas ao dia da compra e consideradas uma única vez nesta análise, não por parcela.</div>
        </Panel>
        <Panel>
          <PanelHeader title="Projeção de saldo ao fim do mês" subtitle={month === today().slice(0, 7) ? 'Estimativa baseada no ritmo de despesas à vista até hoje' : 'Disponível somente para o mês atual'}/>
          {insights.projectedFreeCents === null ? <p className="panel-subtitle">Selecione o mês atual para visualizar a projeção.</p> : <div className="insight-projection"><strong className={insights.projectedFreeCents >= 0 ? 'positive' : 'negative'}>{showValues ? money(insights.projectedFreeCents) : '••••'}</strong><small>Estimativa indicativa; não considera compras futuras que ainda não foram registradas.</small></div>}
        </Panel>
      </div>
      <Panel><PanelHeader title="Como interpretar" subtitle="Transparência dos cálculos"/><div className="insight-method"><p>O gasto por categoria usa os critérios de classificação e participação pessoal do NEXO.</p><p>A comparação e a média utilizam despesas à vista e parcelas contabilizadas em cada mês. A média considera até os três meses disponíveis desde dezembro de 2026.</p><p>Os dias da semana usam a data do lançamento e a data original das compras no crédito. A projeção extrapola o ritmo médio das despesas à vista já lançadas; é uma estimativa, não uma garantia do saldo bancário.</p></div></Panel>
    </>}
  </>;
}
