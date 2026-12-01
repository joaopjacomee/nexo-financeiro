import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import {
  getAccountBalances, getCardMetrics, getCategorySpend, getDebtorMetrics, getInstallmentsForMonth,
  getMonthSummary, getPatrimony, getReserveBalances,
} from '../lib/finance';
import type { CommonProps } from "../app/types";
import { MonthSelector, PageHeading, Panel, PanelHeader } from "../components/ui";
import { addMonths } from "../lib/month";

export function ForecastPage({ data, month, setMonth, showValues, revision }: CommonProps) {
  const [rows, setRows] = useState<Array<{ month: string; income: number; expense: number; installments: number; reserves: number; monthlyFree: number; balance: number }>>([]);
  useEffect(() => {
    let active = true;
    (async () => {
      const records: Array<{ month: string; income: number; expense: number; installments: number; reserves: number; monthlyFree: number; balance: number }> = [];
      let balance = 0;
      for (let offset = 0; offset < 6; offset += 1) {
        const m = addMonths(month, offset);
        const summary = await getMonthSummary(m);
        const row = { month: m, income: summary.incomeCents, expense: summary.cashExpensesCents, installments: summary.installmentsCents, reserves: summary.reserveDepositsCents, balance: summary.freeCents };
        balance += row.balance; records.push({ ...row, monthlyFree: row.balance, balance });
      }
      if (active) setRows(records);
    })();
    return () => { active = false; };
  }, [month, revision]);
  return <><PageHeading eyebrow="PLANEJAMENTO" title="Previsão dos próximos meses" description="Projeção baseada nos registros e parcelas já cadastrados. Valores futuros dependem da qualidade das informações lançadas." action={<MonthSelector month={month} setMonth={setMonth}/>}/><Panel><PanelHeader title="Projeção de seis meses" subtitle="Saldo acumulado estimado, sem incluir receitas e despesas ainda não cadastradas."/><div className="table-scroll"><table><thead><tr><th>MÊS</th><th>RECEITAS</th><th>DESPESAS À VISTA</th><th>PARCELAS</th><th>RESERVAS</th><th>SALDO DO MÊS</th><th>ACUMULADO</th></tr></thead><tbody>{rows.map((row) => <tr key={row.month}><td><strong>{monthBR(row.month)}</strong></td><td className="positive">{showValues ? money(row.income) : '••••'}</td><td className="negative">{showValues ? money(row.expense) : '••••'}</td><td>{showValues ? money(row.installments) : '••••'}</td><td>{showValues ? money(row.reserves) : '••••'}</td><td className={row.balance >= 0 ? 'positive' : 'negative'}>{showValues ? money(row.monthlyFree) : '••••'}</td><td><strong>{showValues ? money(row.balance) : '••••'}</strong></td></tr>)}</tbody></table></div></Panel><div className="info-note"><Activity size={17}/><span>Esta projeção é uma soma de compromissos conhecidos por mês; não é uma previsão bancária nem considera automaticamente recorrências ou rendimento CDI futuro. Registros pendentes são incluídos no planejamento mensal.</span></div></>;
}
