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
import { PageHeading, Panel, PanelHeader, StatCard } from "../components/ui";

export function PatrimonyPage({ showValues, revision, privateSectionsUnlocked = false }: CommonProps) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getPatrimony>> | null>(null);
  useEffect(() => { getPatrimony().then(setData); }, [revision]);
  return <><PageHeading eyebrow="VISÃO CONSOLIDADA" title="Patrimônio financeiro" description={privateSectionsUnlocked ? "Considera os saldos das suas contas e apenas a sua parte dos compromissos de cartão. Valores de devedores ficam fora do patrimônio." : "Considera os saldos das suas contas e os compromissos de cartão que compõem seu patrimônio."}/><div className="patrimony-hero"><span>Patrimônio líquido estimado</span><strong>{showValues ? money(data?.netWorth ?? 0) : '••••••'}</strong><small>Saldos das suas contas (incluindo caixinhas) − sua parte dos compromissos de cartão.</small></div><div className="stat-grid stat-grid-three"><StatCard label="Saldos bancários" value={money(data?.cash ?? 0)} icon={Landmark} hidden={!showValues}/><StatCard label="Caixinhas" value={money(data?.reserved ?? 0)} icon={PiggyBank} tone="green" hidden={!showValues}/><StatCard label="Compromissos de cartão" value={money(data?.cardCommitments ?? 0)} icon={CreditCard} tone="pink" hidden={!showValues}/><StatCard label="Dinheiro livre em contas" value={money(data?.freeCash ?? 0)} icon={Wallet} hidden={!showValues}/></div><Panel><PanelHeader title="Composição do patrimônio" subtitle="As caixinhas fazem parte dos saldos em contas e aparecem aqui como detalhamento, sem duplicar o total."/><div className="composition-list">{[{ label: 'Saldos em contas', amount: data?.cash ?? 0, color: '#7c3aed' }, { label: 'Caixinhas (parte dos saldos em contas)', amount: data?.reserved ?? 0, color: '#a78bfa' }, { label: 'Compromissos de cartão', amount: -(data?.cardCommitments ?? 0), color: '#ec4899' }].map((item) => <div className="composition-row" key={item.label}><span><i style={{ background: item.color }}/>{item.label}</span><strong className={item.amount < 0 ? 'negative' : ''}>{showValues ? money(item.amount) : '••••'}</strong></div>)}</div></Panel></>;
}
