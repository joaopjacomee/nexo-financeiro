import {
  Activity, ArrowLeftRight, CalendarDays, CalendarRange, CreditCard, FileBarChart, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Settings, Wallet, Receipt, ShoppingBag, GitCompareArrows, Sparkles,
} from 'lucide-react';
import type { PageKey } from '../types';

export const navGroups: { title: string; items: { key: PageKey; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { title: 'Visão geral', items: [{ key: 'dashboard', label: 'Início', icon: LayoutDashboard }, { key: 'months', label: 'Meses', icon: CalendarRange }, { key: 'calendar', label: 'Calendário financeiro', icon: CalendarDays }] },
  { title: 'Movimentações', items: [{ key: 'transactions', label: 'Movimentações', icon: ArrowLeftRight }, { key: 'categories', label: 'Categorias', icon: Layers3 }] },
  { title: 'Contas e cartões', items: [{ key: 'accounts', label: 'Contas bancárias', icon: Landmark }, { key: 'cards', label: 'Cartões', icon: CreditCard }, { key: 'invoices', label: 'Faturas', icon: Receipt }, { key: 'installments', label: 'Parcelamentos', icon: CalendarDays }] },
  { title: 'Organização', items: [{ key: 'debtors', label: 'Devedores', icon: HandCoins }, { key: 'reserves', label: 'Caixinhas', icon: Goal }, { key: 'wishlist', label: 'Lista de desejos', icon: ShoppingBag }] },
  { title: 'Análises', items: [{ key: 'reports', label: 'Relatórios', icon: FileBarChart }, { key: 'insights', label: 'Inteligência financeira', icon: Sparkles }, { key: 'comparison', label: 'Comparativo mensal', icon: GitCompareArrows }, { key: 'forecast', label: 'Previsões', icon: Activity }, { key: 'patrimony', label: 'Patrimônio', icon: Wallet }] },
  { title: 'Sistema', items: [{ key: 'settings', label: 'Configurações', icon: Settings }] },
];

export const pageTitles: Record<PageKey, string> = {
  dashboard: 'Visão geral', months: 'Organização mensal', calendar: 'Calendário financeiro', transactions: 'Movimentações', comparison: 'Comparativo entre meses', categories: 'Categorias',
  accounts: 'Contas bancárias', cards: 'Cartões', invoices: 'Faturas', installments: 'Parcelamentos', debtors: 'Devedores',
  reserves: 'Minhas caixinhas', reports: 'Relatórios',
  forecast: 'Previsão financeira', insights: 'Inteligência financeira', patrimony: 'Patrimônio', settings: 'Configurações', wishlist: 'Lista de desejos',
};
