import HeaderClock from './HeaderClock';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, GitCompareArrows, Copy,
} from 'lucide-react';
import { db, initializeDatabase } from '../lib/db';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import {
  clearTestData, createCardPurchase, createDebtor, createTransfer, createWishlistPurchase, decryptBackup,
  deleteAccount, deleteCard, deleteCategory, deleteDebtor, deleteDebtorPayment, deleteInvoicePayment,
  deletePurchase, deleteReserve, deleteReserveMovement, deleteTransaction, deleteTransfer, deleteWishlistPurchase, encryptBackup, exportBackup, moveReserve, saveReserveClosing,
  payInvoice, processMercadoPagoYields, processReserveYields, receiveDebtorPayment, restoreBackup, saveAccount, saveCard, saveReserve, saveTransaction, saveWishlistInitialBalance, importPurchasesFromJson, updateCardPurchase, updateDebtor, syncRecurringTransactions,
} from '../lib/operations';
import { FinancialCalendarPage, MonthComparisonPage } from '../features/extras';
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
import { addPersistentHistory, captureHistorySnapshot, restoreHistorySnapshot } from "./history";
import type { HistorySnapshot } from "./history";
import { navGroups, pageTitles } from "./navigation";
import { PRIVATE_SECTIONS_SESSION_KEY } from "./privateSections";
import type { Snapshot } from "./types";
import { AccountsPage } from "../features/accounts";
import { CardsPage, InstallmentsPage, InvoicesPage } from "../features/cards";
import { CategoriesPage } from "../features/categories";
import { DebtorsPage } from "../features/debtors";
import { ForecastPage } from "../features/forecast";
import { Dashboard, MonthsPage } from "../features/overview";
import { PatrimonyPage } from "../features/patrimony";
import { ReportsPage } from "../features/reports";
import { InsightsPage } from "../features/insights";
import { ReservesPage } from "../features/reserves";
import { SettingsPage } from "../features/settings";
import { TransactionsPage } from "../features/transactions";
import { WishlistPage } from "../features/wishlist";

export const emptySnapshot: Snapshot = { categories: [], accounts: [], cards: [], transactions: [], purchases: [], debtors: [], reserves: [], months: [] };

export default function App() {
  const [page, setPage] = useState<PageKey>('dashboard');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [openNewTransaction, setOpenNewTransaction] = useState(false);
  const [month, setMonth] = useState(firstUsageMonth());
  const [showValues, setShowValues] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [ready, setReady] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState(false);
  const [privateSectionsUnlocked, setPrivateSectionsUnlocked] = useState(() => {
    try {
      if (window.localStorage.getItem(PRIVATE_SECTIONS_SESSION_KEY) === 'true') return true;
      // Migrate an unlock from the previous tab-only storage to persistent browser storage.
      if (window.sessionStorage.getItem(PRIVATE_SECTIONS_SESSION_KEY) === 'true') {
        window.localStorage.setItem(PRIVATE_SECTIONS_SESSION_KEY, 'true');
        window.sessionStorage.removeItem(PRIVATE_SECTIONS_SESSION_KEY);
        return true;
      }
      return false;
    } catch { return false; }
  });
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [query, setQuery] = useState('');
  const historyRef = useRef<{ before: HistorySnapshot; after: HistorySnapshot } | null>(null);
  const historyPosition = useRef<'before' | 'after'>('after');
  const historyBusy = useRef(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initializeDatabase();
        await processReserveYields();
        await processMercadoPagoYields();
        await syncRecurringTransactions();
        const [categories, accounts, cards, transactions, purchases, debtors, reserves, months, setting] = await Promise.all([
          db.categories.orderBy('sortOrder').toArray(), db.accounts.toArray(), db.cards.toArray(), db.transactions.toArray(),
          db.purchases.toArray(), db.debtors.toArray(), db.reserves.toArray(), db.months.orderBy('month').reverse().toArray(),
          db.settings.get('privacyNoticeDismissed'),
        ]);
        if (active) {
          setSnapshot({ categories, accounts, cards, transactions, purchases, debtors, reserves, months });
          setPrivacyNotice(!setting?.value);
          setReady(true);
        }
      } catch (error) {
        console.error(error);
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void processMercadoPagoYields()
        .then((credited) => { if (credited > 0) refresh(); })
        .catch((error) => console.error('Não foi possível atualizar o rendimento do MercadoPago.', error));
    }, 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(null), 3200); return () => window.clearTimeout(timer); }, [toast]);
  const act = async (action: () => Promise<unknown>, successMessage = 'Alterações salvas.'): Promise<boolean> => {
    if (historyBusy.current) return false;
    let before: HistorySnapshot | null = null;
    try {
      before = await captureHistorySnapshot();
      await action();
      const after = await captureHistorySnapshot();
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await addPersistentHistory(before, after).catch((error) => console.error('Não foi possível salvar o histórico persistente.', error));
        historyRef.current = { before, after };
        historyPosition.current = 'after';
        setCanUndo(true);
        setCanRedo(false);
      }
      refresh();
      setToast({ message: successMessage, kind: 'success' });
      return true;
    } catch (error) {
      // Some multi-step removals span more than one IndexedDB transaction. Capture
      // partial changes too, so a failed removal can still be undone safely.
      if (before) {
        try {
          const after = await captureHistorySnapshot();
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            historyRef.current = { before, after };
            historyPosition.current = 'after';
            setCanUndo(true);
            setCanRedo(false);
            refresh();
          }
        } catch { /* Keep the original operation error visible. */ }
      }
      setToast({ message: error instanceof Error ? error.message : 'Não foi possível concluir a operação.', kind: 'error' });
      return false;
    }
  };
  const undoLastAction = async () => {
    const history = historyRef.current;
    if (!history || historyPosition.current !== 'after' || historyBusy.current) return;
    historyBusy.current = true;
    try {
      await restoreHistorySnapshot(history.before);
      historyPosition.current = 'before';
      setCanUndo(false);
      setCanRedo(true);
      refresh();
      setToast({ message: 'Última ação desfeita.', kind: 'success' });
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Não foi possível desfazer a ação.', kind: 'error' });
    } finally { historyBusy.current = false; }
  };
  const redoLastAction = async () => {
    const history = historyRef.current;
    if (!history || historyPosition.current !== 'before' || historyBusy.current) return;
    historyBusy.current = true;
    try {
      await restoreHistorySnapshot(history.after);
      historyPosition.current = 'after';
      setCanUndo(true);
      setCanRedo(false);
      refresh();
      setToast({ message: 'Última ação refeita.', kind: 'success' });
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Não foi possível refazer a ação.', kind: 'error' });
    } finally { historyBusy.current = false; }
  };
  const navigate = (key: PageKey) => {
    if (!privateSectionsUnlocked && (key === 'debtors' || key === 'wishlist')) {
      setPage('settings');
      setMobileNav(false);
      setToast({ message: 'Ative as áreas privadas nas Configurações para acessá-las.', kind: 'error' });
      return;
    }
    if (key === 'invoices') setSelectedCardId(null);
    setPage(key);
    setMobileNav(false);
  };
  const updatePrivateSectionsAccess = (enabled: boolean) => {
    try {
      if (enabled) window.localStorage.setItem(PRIVATE_SECTIONS_SESSION_KEY, 'true');
      else window.localStorage.removeItem(PRIVATE_SECTIONS_SESSION_KEY);
      window.sessionStorage.removeItem(PRIVATE_SECTIONS_SESSION_KEY);
    } catch { /* The in-memory access state still works for this open page. */ }
    setPrivateSectionsUnlocked(enabled);
    if (!enabled && (page === 'debtors' || page === 'wishlist')) setPage('dashboard');
  };
  const common = { data: snapshot, month, setMonth, showValues, revision, refresh, act, query, privateSectionsUnlocked };
  const openTransactionForm = () => { setPage('transactions'); setOpenNewTransaction(true); setMobileNav(false); };

  if (!ready) return <div className="loading-screen"><div className="brand-mark">N</div><strong>Preparando seu espaço financeiro</strong><span>Inicializando o armazenamento local…</span></div>;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><div className="brand-mark">N</div><div><strong>nexo</strong><span>Finanças pessoais</span></div><button className="icon-button sidebar-close" onClick={() => setMobileNav(false)} aria-label="Fechar menu"><X size={18}/></button></div>
        <div className="profile-card"><div className="profile-avatar">NP</div><div><strong>Meu espaço</strong><span>Dados neste dispositivo</span></div><ShieldCheck size={16} className="profile-shield"/></div>
        <nav className="side-nav">
          {navGroups.map((group) => <section key={group.title} className="nav-group"><div className="nav-group-title">{group.title}</div>{group.items.filter((item) => privateSectionsUnlocked || (item.key !== 'debtors' && item.key !== 'wishlist')).map((item) => {
            const Icon = item.icon;
            return <button key={item.key} className={`nav-item ${page === item.key ? 'active' : ''}`} onClick={() => navigate(item.key)}><Icon size={17}/><span>{item.label}</span>{item.key === 'dashboard' && <i className="nav-dot"/>}</button>;
          })}</section>)}
        </nav>
        <div className="sidebar-footer"><div className="offline-pill"><span/> Armazenamento local ativo</div><div className="version-label">Nexo · versão 1.0.0</div></div>
      </aside>
      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Fechar navegação"/>}
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Abrir menu"><Menu size={20}/></button><div><div className="breadcrumb">Espaço financeiro <ChevronRight size={12}/> <span>{pageTitles[page]}</span></div><h1>{pageTitles[page]}</h1></div><HeaderClock /></div>
          <div className="topbar-actions"><div className="privacy-status"><span className="privacy-dot"/> Somente neste dispositivo</div><button className="icon-button history-action" onClick={() => void undoLastAction()} disabled={!canUndo} title="Desfazer última ação" aria-label="Desfazer última ação"><Undo2 size={18}/></button><button className="icon-button history-action" onClick={() => void redoLastAction()} disabled={!canRedo} title="Refazer última ação" aria-label="Refazer última ação"><Redo2 size={18}/></button><button className="icon-button" onClick={() => setShowValues((value) => !value)} title={showValues ? 'Ocultar valores' : 'Mostrar valores'}>{showValues ? <Eye size={18}/> : <EyeOff size={18}/>}</button><button className="icon-button" onClick={() => navigate('settings')} title="Configurações"><Settings size={18}/></button><div className="top-avatar">NP</div></div>
        </header>
        <div className="page-content">
          {page === 'dashboard' && <Dashboard {...common} navigate={navigate} onNewTransaction={openTransactionForm}/>}
          {page === 'months' && <MonthsPage {...common}/>}
          {page === 'calendar' && <FinancialCalendarPage {...common}/>}
          {page === 'transactions' && <TransactionsPage {...common} privateSectionsUnlocked={privateSectionsUnlocked} openNewRequested={openNewTransaction} onNewRequestHandled={() => setOpenNewTransaction(false)}/>}
          {page === 'comparison' && <MonthComparisonPage {...common}/>}
          
          {page === 'categories' && <CategoriesPage {...common}/>}
          {page === 'accounts' && <AccountsPage {...common}/>}
          {page === 'cards' && <CardsPage {...common} onOpenCardPurchases={(cardId) => { setSelectedCardId(cardId); setPage('invoices'); setMobileNav(false); }}/>}
          {page === 'invoices' && <InvoicesPage {...common} selectedCardId={selectedCardId} onSelectCard={setSelectedCardId}/>}
          {page === 'installments' && <InstallmentsPage {...common}/>}
          {page === 'debtors' && privateSectionsUnlocked && <DebtorsPage {...common}/>}
          {page === 'reserves' && <ReservesPage {...common}/>}
          {page === 'wishlist' && privateSectionsUnlocked && <WishlistPage {...common}/>}
          {page === 'reports' && <ReportsPage {...common}/>}
          {page === 'insights' && <InsightsPage {...common}/>} 
          {page === 'forecast' && <ForecastPage {...common}/>}
          {page === 'patrimony' && <PatrimonyPage {...common}/>}
          {page === 'settings' && <SettingsPage {...common} privateSectionsUnlocked={privateSectionsUnlocked} onUnlockPrivateSections={updatePrivateSectionsAccess}/>}
        </div>
        <footer className="app-footer"><span>© {new Date().getFullYear()} Nexo</span><span><ShieldCheck size={13}/> Seus dados financeiros não saem do navegador.</span></footer>
      </main>
      {toast && <div className={`action-toast ${toast.kind}`} role="status">{toast.kind === "success" ? <Check size={16}/> : <CircleHelp size={16}/>}<span>{toast.message}</span></div>}
      {privacyNotice && <div className="notice-banner"><div className="notice-icon"><ShieldCheck size={19}/></div><div><strong>Seus dados ficam no seu dispositivo</strong><p>O Nexo usa o armazenamento do navegador. Limpar os dados do site pode apagar suas informações. Faça backups periódicos em Configurações.</p></div><button className="btn btn-secondary btn-small" onClick={() => { void act(() => db.settings.put({ key: 'privacyNoticeDismissed', value: true }), 'Aviso dispensado.'); setPrivacyNotice(false); }}>Entendi</button></div>}
    </div>
  );
}
