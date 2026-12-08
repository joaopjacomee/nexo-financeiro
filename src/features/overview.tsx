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
  getAccountBalances, getCardMetrics, getCategorySpend, getDebtorMetrics, getInstallmentsForMonth, getTotalAccountBalanceCents,
  getMonthSummary, getPatrimony, getReserveBalances,
} from '../lib/finance';
import type {
  Account,
  Card,
  Category,
  Debtor,
  DebtorPayment,
  Installment,
  InvoicePayment,
  PageKey,
  Purchase,
  Reserve,
  ReserveClosing,
  ReserveMovement,
  Transaction,
  Transfer,
  WishlistPurchase,
} from '../types';
import type { CommonProps } from "../app/types";
import { COLORS } from "../components/charts/palette";
import { FinancialAlerts } from "../components/FinancialAlerts";
import { Button, EmptyState, MoneyInput, MonthSelector, PageHeading, Panel, PanelHeader, StatCard } from "../components/ui";

export function Dashboard({ data, month, setMonth, showValues, revision, navigate, onNewTransaction, privateSectionsUnlocked = false }: CommonProps & { navigate: (key: PageKey) => void; onNewTransaction: () => void }) {
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getMonthSummary>> | null>(null);
  const [categorySpend, setCategorySpend] = useState<Awaited<ReturnType<typeof getCategorySpend>>>([]);
  const [accountBalanceCents, setAccountBalanceCents] = useState(0);
  const [recent, setRecent] = useState<Transaction[]>([]);
  useEffect(() => {
    let active = true;
    Promise.all([getMonthSummary(month), getCategorySpend(month), db.transactions.orderBy('date').reverse().toArray(), db.debtorPayments.toArray(), getTotalAccountBalanceCents()])
      .then(([monthSummary, categoryRows, transactions, debtorPayments, totalAccountBalanceCents]) => {
        if (!active) return;
        setSummary(monthSummary);
        setCategorySpend(categoryRows);
        setAccountBalanceCents(totalAccountBalanceCents);
        const restrictedTransactionIds = new Set([
          ...data.debtors.map((debtor) => debtor.linkedTransactionId).filter((id): id is string => Boolean(id)),
          ...debtorPayments.map((payment) => payment.linkedTransactionId).filter((id): id is string => Boolean(id)),
        ]);
        setRecent(transactions.filter((item) =>
          isTransactionVisibleByDate(item.date, today())
          && (item.type !== 'expense' || isExpenseInAccountingPeriod(item.date))
          && (privateSectionsUnlocked || !restrictedTransactionIds.has(item.id))
        ).slice(0, 6));
      });
    return () => { active = false; };
  }, [month, revision, privateSectionsUnlocked, data.debtors]);
  const accountName = (id?: string) => data.accounts.find((account) => account.id === id)?.name ?? '—';
  const expenses = (summary?.cashExpensesCents ?? 0) + (summary?.installmentsCents ?? 0);
  return <>
    <div className="welcome-row"><div><div className="eyebrow">{monthBR(month).toUpperCase()}</div><h2>Seu dinheiro, <span>em ordem.</span></h2><p>Um resumo simples das suas movimentações.</p></div>
      <div className="welcome-actions"><MonthSelector month={month} setMonth={setMonth}/><Button onClick={onNewTransaction}><Plus size={16}/> Nova movimentação</Button></div>
    </div>
    <div className="stat-grid stat-grid-three">
      <StatCard label="Receitas" value={money(summary?.incomeCents ?? 0)} icon={ArrowDownLeft} tone="green" hidden={!showValues}/>
      <StatCard label="Despesas e parcelas" value={money(expenses)} icon={ArrowUpRight} tone="pink" hidden={!showValues}/>
      <StatCard label="Saldo do mês" value={money(accountBalanceCents)} icon={Wallet} tone="lavender" hidden={!showValues}/>
    </div>
    <FinancialAlerts data={data} month={month} revision={revision} showValues={showValues}/>
    {!isMonthInAccountingPeriod(month) && <div className="info-note"><CircleHelp size={17}/><span>O acompanhamento de caixa e faturas começa em dezembro de 2026. No gráfico de categorias, porém, a primeira parcela de uma compra no crédito aparece no mês da compra e as seguintes nos meses subsequentes, mesmo que a primeira fatura vença depois.</span></div>}
    <div className="dashboard-grid dashboard-chart-grid"><Panel className="dashboard-comparison-chart"><PanelHeader title="Receitas x saídas" subtitle={monthBR(month)}/><ResponsiveContainer width="100%" height={260}><BarChart data={[{ name: monthBR(month), receita: (summary?.incomeCents ?? 0) / 100, saida: expenses / 100 }]} margin={{ top: 12, right: 18, bottom: 4, left: 8 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#26364a"/><XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false}/><YAxis tickFormatter={(value) => money(Number(value) * 100)} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false}/><Tooltip formatter={(value) => money(Number(value) * 100)}/><Bar dataKey="receita" name="Receita" fill="#61C3AE" radius={[6, 6, 0, 0]}/><Bar dataKey="saida" name="Saída" fill="#F07E81" radius={[6, 6, 0, 0]}/></BarChart></ResponsiveContainer></Panel><Panel className="dashboard-pie-panel"><PanelHeader title="Gastos por categoria" subtitle={monthBR(month)}/>{categorySpend.length ? <div className="dashboard-pie-content"><div className="dashboard-pie-chart"><ResponsiveContainer width="100%" height={250}><PieChart><Pie data={categorySpend.map((item) => ({ name: item.category.name, value: item.spentCents }))} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={88} paddingAngle={2}>{categorySpend.map((item, index) => <Cell key={item.category.id} fill={item.category.color || COLORS[index % COLORS.length]}/>)}</Pie><Tooltip formatter={(value) => money(Number(value))}/></PieChart></ResponsiveContainer></div><div className="dashboard-pie-legend">{categorySpend.map((item) => <div className="dashboard-pie-legend-row" key={item.category.id}><i style={{ background: item.category.color || COLORS[0] }}/><span>{item.category.name}</span><strong>{showValues ? money(item.spentCents) : '••••'}</strong></div>)}</div></div> : <EmptyState title="Sem despesas por categoria" text="As categorias aparecerão aqui quando houver gastos no mês selecionado."/>}</Panel></div>
    <div className="dashboard-grid">
      <Panel><PanelHeader title="Acesso rápido" subtitle="Abra a área que deseja organizar."/>
        <div className="quick-links">
          <Button variant="secondary" onClick={() => navigate('accounts')}><Landmark size={15}/> Contas bancárias</Button>
          <Button variant="secondary" onClick={() => navigate('cards')}><CreditCard size={15}/> Cartões</Button>
          <Button variant="secondary" onClick={() => navigate('reserves')}><PiggyBank size={15}/> Caixinhas</Button>
          {privateSectionsUnlocked && <Button variant="secondary" onClick={() => navigate('debtors')}><HandCoins size={15}/> Devedores</Button>}
        </div>
      </Panel>
      <Panel><PanelHeader title="Movimentações recentes" subtitle="Últimos seis registros" action={<button className="link-button" onClick={() => navigate('transactions')}>Ver todas <ArrowRight size={13}/></button>}/>
        {recent.length ? <div className="event-list">{recent.map((item) => <div className="event-row" key={item.id}>
          <div className="event-marker"/>
          <div className="event-main"><strong>{item.type === 'income' ? 'Receita' : item.description}</strong><span>{item.type === 'income' ? item.description : accountName(item.accountId)} · {dateBR(item.date)}</span></div>
          <strong className={item.type === 'income' ? 'positive' : 'negative'}>{showValues ? `${item.type === 'income' ? '+' : '−'}${money(item.amountCents)}` : '••••'}</strong>
        </div>)}</div> : <EmptyState title="Ainda não há movimentações" text="Quando você registrar uma receita ou despesa, ela aparecerá aqui." action={<Button onClick={() => navigate('transactions')}><Plus size={16}/> Registrar agora</Button>}/>}
      </Panel>
    </div>
  </>;
}

export function MonthsPage({ data, month, setMonth, showValues, revision, refresh, act }: CommonProps) {
  const [budgetRows, setBudgetRows] = useState<Array<{ category: Category; budgetCents: number; spentCents: number }>>([]);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getMonthSummary>> | null>(null);
  const [newMonth, setNewMonth] = useState(month);
  useEffect(() => {
    let active = true;
    Promise.all([getMonthSummary(month), getCategorySpend(month), db.monthlyBudgets.where('month').equals(month).toArray()]).then(([s, spend, budgets]) => {
      if (!active) return;
      setSummary(s);
      setBudgetRows(data.categories.map((category) => ({ category, spentCents: spend.find((item) => item.category.id === category.id)?.spentCents ?? 0, budgetCents: budgets.find((item) => item.categoryId === category.id)?.budgetCents ?? 0 })));
    });
    return () => { active = false; };
  }, [month, revision, data.categories]);
  const saveBudget = (categoryId: string, raw: string) => act(async () => {
    const budgetCents = toCents(raw || '0');
    if (!Number.isSafeInteger(budgetCents) || budgetCents < 0) throw new Error('Orçamento inválido.');
    const id = `${month}:${categoryId}`;
    await db.monthlyBudgets.put({ id, month, categoryId, budgetCents });
  });
  return <>
    <PageHeading eyebrow="MESES" title="Seu dinheiro, organizado por período" description="Cada mês tem seus próprios registros e orçamentos. Os dados anteriores são preservados." action={<div className="inline-actions"><MonthSelector month={month} setMonth={setMonth}/><Button onClick={() => act(async () => { const value = { id: newMonth, month: newMonth, createdAt: new Date().toISOString() }; await db.months.put(value); setMonth(newMonth); }, 'Mês criado com sucesso.')}><Plus size={16}/> Criar novo mês</Button></div>}/>
    <Panel className="month-create-panel"><div className="month-create-info"><div className="month-feature-icon"><CalendarRange size={22}/></div><div><strong>Criar ou acessar um mês</strong><span>Escolha qualquer mês, inclusive períodos futuros.</span></div></div><div className="month-create-controls"><input type="month" value={newMonth} onChange={(e) => setNewMonth(e.target.value)}/><Button variant="secondary" onClick={() => act(async () => { await db.months.put({ id: newMonth, month: newMonth, createdAt: new Date().toISOString() }); setMonth(newMonth); }, 'Mês disponível para consulta.')}>Abrir mês</Button></div></Panel>
    <div className="month-history-chips">{data.months.slice(0, 8).map((item) => <button className={item.month === month ? 'active' : ''} key={item.id} onClick={() => setMonth(item.month)}>{monthBR(item.month)}</button>)}</div>
    <div className="month-summary-head"><div><div className="eyebrow">PERÍODO SELECIONADO</div><h2>{monthBR(month)}</h2></div><MonthSelector month={month} setMonth={setMonth}/></div>
    <div className="stat-grid stat-grid-four"><StatCard label="Receitas previstas" value={money(summary?.incomeCents ?? 0)} icon={ArrowDownLeft} tone="green" hidden={!showValues}/><StatCard label="Despesas à vista" value={money(summary?.cashExpensesCents ?? 0)} icon={ArrowUpRight} tone="pink" hidden={!showValues}/><StatCard label="Parcelas do cartão" value={money(summary?.installmentsCents ?? 0)} icon={CreditCard} tone="lavender" hidden={!showValues}/><StatCard label="Saldo livre planejado" value={money(summary?.freeCents ?? 0)} icon={Wallet} hidden={!showValues}/></div>
    <Panel><PanelHeader title="Orçamento por categoria" subtitle="Defina um limite de gastos diferente para cada categoria neste mês." action={<span className="subtle-tag">19 CATEGORIAS PADRÃO</span>}/><div className="table-scroll"><table><thead><tr><th>CATEGORIA</th><th>ORÇAMENTO (R$)</th><th>GASTO (R$)</th><th>RESTANTE</th><th>UTILIZAÇÃO</th><th></th></tr></thead><tbody>{budgetRows.map((item) => <tr key={item.category.id}><td><span className="category-cell"><i style={{ background: item.category.color }}/>{item.category.name}</span></td><td><MoneyInput className="table-input" defaultValue={fromCents(item.budgetCents)} key={`${month}-${item.category.id}-${item.budgetCents}`} onBlur={(value) => saveBudget(item.category.id, value)}/></td><td>{showValues ? money(item.spentCents) : '••••'}</td><td className={item.budgetCents - item.spentCents < 0 ? 'negative' : 'positive'}>{showValues ? money(item.budgetCents - item.spentCents) : '••••'}</td><td><div className="budget-progress"><div className="progress-track"><i style={{ width: `${item.budgetCents ? Math.min(100, item.spentCents / item.budgetCents * 100) : 0}%`, background: item.category.color }}/></div><small>{item.budgetCents ? `${Math.round(item.spentCents / item.budgetCents * 100)}%` : '—'}</small></div></td><td><button className="icon-button mini" onClick={() => saveBudget(item.category.id, String(item.budgetCents / 100))} title="Salvar orçamento"><Check size={15}/></button></td></tr>)}</tbody></table></div></Panel>
    <div className="info-note"><CircleHelp size={17}/><span>O saldo livre planejado considera receitas e despesas registradas, parcelas com vencimento neste mês e aportes líquidos às caixinhas. Pagamentos de fatura afetam a conta bancária real, mas não criam uma nova despesa.</span></div>
  </>;
}
