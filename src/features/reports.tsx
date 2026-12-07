import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db, initializeDatabase } from '../lib/db';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import { isExpenseInAccountingPeriod, isMonthInAccountingPeriod, isTransactionVisibleByDate, shouldHideDebtorInstallmentFromExpenses, shouldHideDebtorPurchaseFromMovements } from '../lib/calculations';
import {
  getAccountBalances, getCardMetrics, getCategorySpend, getDebtorMetrics, getInstallmentsForMonth,
  getMonthSummary, getPatrimony, getReserveBalances,
} from '../lib/finance';
import type { CommonProps } from "../app/types";
import { Button, EmptyState, MonthSelector, PageHeading, Panel, PanelHeader, StatCard } from "../components/ui";
import { downloadFile } from "../lib/download";

export function ReportsPage({ data, month, setMonth, showValues, revision }: CommonProps) {
  const [spend, setSpend] = useState<Awaited<ReturnType<typeof getCategorySpend>>>([]);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getMonthSummary>> | null>(null);
  const [classificationTotals, setClassificationTotals] = useState({ Investimento: 0, Essencial: 0, 'Supérfluo': 0 });
  useEffect(() => {
    let active = true;
    Promise.all([
      getCategorySpend(month),
      getMonthSummary(month),
      db.transactions.where('month').equals(month).toArray(),
      db.installments.where('dueMonth').equals(month).toArray(),
      db.purchases.toArray(),
      db.debtors.toArray(),
    ]).then(([categorySpend, monthSummary, transactions, installments, purchases, debtors]) => {
      if (!active) return;
      setSpend(categorySpend);
      setSummary(monthSummary);

      const totals = { Investimento: 0, Essencial: 0, 'Supérfluo': 0 };
      for (const transaction of transactions) {
        if (transaction.type !== 'expense' || transaction.status === 'cancelled' || !isTransactionVisibleByDate(transaction.date, today()) || !isExpenseInAccountingPeriod(transaction.date)) continue;
        const classification = transaction.expenseClass ?? 'Essencial';
        totals[classification] += transaction.amountCents;
      }
      if (isMonthInAccountingPeriod(month)) {
        const purchaseById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
        const debtorAmountsByPurchaseId = new Map<string, number[]>();
        for (const debtor of debtors) {
          if (!debtor.sharedPurchaseId) continue;
          const amounts = debtorAmountsByPurchaseId.get(debtor.sharedPurchaseId) ?? [];
          amounts.push(debtor.originalCents);
          debtorAmountsByPurchaseId.set(debtor.sharedPurchaseId, amounts);
        }
        for (const installment of installments) {
          const purchase = purchaseById.get(installment.purchaseId);
          if (purchase?.isFamilyDebt) continue;
          const debtorAmounts = debtorAmountsByPurchaseId.get(installment.purchaseId) ?? [];
          if (purchase && shouldHideDebtorInstallmentFromExpenses(installment.amountCents, purchase.totalCents, debtorAmounts)) continue;
          const classification = purchase?.expenseClass ?? 'Essencial';
          totals[classification] += installment.amountCents;
        }
      }
      setClassificationTotals(totals);
    }).catch((error) => console.error('Não foi possível carregar o resumo por classificação.', error));
    return () => { active = false; };
  }, [month, revision]);
  const chartData = spend.map((item) => ({ id: item.category.id, name: item.category.name, gasto: item.spentCents / 100, color: item.category.color }));
  const categoryTotalCents = spend.reduce((sum, item) => sum + item.spentCents, 0);
  const classRows = [
    { name: 'Investimento', amountCents: classificationTotals.Investimento, color: '#61C3AE' },
    { name: 'Essencial', amountCents: classificationTotals.Essencial, color: '#4CC38A' },
    { name: 'Supérfluo', amountCents: classificationTotals['Supérfluo'], color: '#F07E81' },
  ];
  const classificationTotalCents = classRows.reduce((sum, item) => sum + item.amountCents, 0);
  return <>
    <PageHeading eyebrow="INTELIGÊNCIA FINANCEIRA" title="Relatórios e análises" description="Entenda seus gastos, compare o planejado e identifique tendências." action={<div className="inline-actions"><MonthSelector month={month} setMonth={setMonth}/><Button size="small" variant="secondary" onClick={() => downloadReportCsv(month, spend)}><Download size={14}/> CSV</Button><Button size="small" variant="secondary" onClick={() => downloadReportExcel(month, spend)}><FileText size={14}/> Excel</Button><Button size="small" variant="secondary" onClick={() => window.print()}>PDF / Imprimir</Button></div>}/>
    <div className="stat-grid stat-grid-three"><StatCard label="Receitas" value={money(summary?.incomeCents ?? 0)} icon={TrendingUp} tone="green" hidden={!showValues}/><StatCard label="Despesas e parcelas" value={money((summary?.cashExpensesCents ?? 0) + (summary?.installmentsCents ?? 0))} icon={TrendingDown} tone="pink" hidden={!showValues}/><StatCard label="Saldo projetado" value={money(summary?.freeCents ?? 0)} icon={Wallet} hidden={!showValues}/></div>
    <Panel className="classification-report-panel">
      <PanelHeader title="Despesas por classificação" subtitle={monthBR(month) + ' · valores à vista e parcelas de crédito'}/>
      <div className="classification-report-list">
        {classRows.map((item) => {
          const percentage = classificationTotalCents ? Math.round(item.amountCents / classificationTotalCents * 100) : 0;
          return <div className="classification-report-row" key={item.name}>
            <div className="classification-report-heading">
              <span><i style={{ background: item.color }}/><strong>{item.name}</strong></span>
              <strong>{showValues ? money(item.amountCents) : '••••'}</strong>
            </div>
            <div className="classification-report-track"><i style={{ width: showValues ? percentage + '%' : '0%', background: item.color }}/></div>
            <small>{showValues ? percentage + '% do total de despesas' : 'Percentual oculto'}</small>
          </div>;
        })}
      </div>
      <div className="classification-report-total"><span>Total classificado</span><strong>{showValues ? money(classificationTotalCents) : '••••'}</strong></div>
    </Panel>
    <div className="dashboard-grid"><Panel><PanelHeader title="Despesas por categoria" subtitle={monthBR(month)}/>{chartData.length ? <ResponsiveContainer width="100%" height={320}><BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 22, bottom: 4, left: 24 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#26364a"/><XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false}/><YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false}/><Tooltip formatter={(v) => money(Number(v) * 100)}/><Bar dataKey="gasto" radius={[0, 6, 6, 0]}>{chartData.map((item) => <Cell key={item.id} fill={item.color}/>)}</Bar></BarChart></ResponsiveContainer> : <EmptyState title="Sem dados suficientes" text="Registre despesas para preencher este relatório."/>}</Panel><Panel><PanelHeader title="Resumo por categoria" subtitle="Valores contabilizados no mês"/><div className="category-report-list">{spend.map((item, index) => <div className="category-report-row" key={item.category.id}><span className="category-dot" style={{ background: item.category.color }}/><span>{item.category.name}</span><strong>{showValues ? money(item.spentCents) : '••••'}</strong><small>{categoryTotalCents ? Math.round(item.spentCents / categoryTotalCents * 100) + '%' : '—'}</small></div>)}</div></Panel></div>
    <div className="info-note"><FileText size={17}/><span>A classificação considera despesas não canceladas e parcelas do cartão no mês da fatura. O gasto por categoria considera somente a sua parte nas despesas divididas, descontando proporcionalmente os valores atribuídos a outras pessoas; compras registradas integralmente em nome de outra pessoa ficam fora desse total. Cada parcela do crédito é contabilizada por competência: a primeira fica no mês da compra e as seguintes nos meses subsequentes, mesmo quando a primeira fatura vence ou é paga depois. O pagamento da fatura não transfere o gasto da categoria; despesas à vista continuam no mês do lançamento. Por isso, o total por categoria pode diferir do fluxo de caixa. Exporte o resumo por categoria em CSV ou Excel, ou use a impressão do navegador para salvar em PDF.</span></div>
  </>;
}

export function downloadReportCsv(month: string, spend: Awaited<ReturnType<typeof getCategorySpend>>) {
  const rows = [['Mês', 'Categoria', 'Gasto (centavos)'], ...spend.map((item) => [month, item.category.name, String(item.spentCents)])];
  const csv = '\uFEFF' + rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  downloadFile(csv, `nexo-relatorio-${month}.csv`, 'text/csv;charset=utf-8');
}

export function downloadReportExcel(month: string, spend: Awaited<ReturnType<typeof getCategorySpend>>) {
  const tableRows = spend.map((item) => `<tr><td>${escapeHtml(month)}</td><td>${escapeHtml(item.category.name)}</td><td>${(item.spentCents / 100).toFixed(2).replace('.', ',')}</td></tr>`).join('');
  const html = `<html><head><meta charset="utf-8"></head><body><table><thead><tr><th>Mês</th><th>Categoria</th><th>Gasto (R$)</th></tr></thead><tbody>${tableRows}</tbody></table></body></html>`;
  downloadFile(html, `nexo-relatorio-${month}.xls`, 'application/vnd.ms-excel;charset=utf-8');
}

export function escapeHtml(value: string) {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, (char) => map[char] ?? char);
}
