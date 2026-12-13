import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil, Users, History, Tag,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { db, initializeDatabase } from '../lib/db';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import { calculatePersonalExpenseShareCents, getCreditInstallmentCategoryMonth, isExpenseInAccountingPeriod, isMonthInAccountingPeriod, isTransactionVisibleByDate, shouldHideDebtorInstallmentFromExpenses, shouldHideDebtorPurchaseFromMovements } from '../lib/calculations';
import {
  getAccountBalances, getCardMetrics, getCategorySpend, getDebtorMetrics, getInstallmentsForMonth,
  getMonthSummary, getPatrimony, getReserveBalances,
} from '../lib/finance';
import {
  clearTestData, createCardPurchase, createDebtor, createTransfer, createWishlistPurchase, decryptBackup,
  deleteAccount, deleteCard, deleteCategory, deleteDebtor, deleteDebtorPayment, deleteInvoicePayment,
  deletePurchase, deleteReserve, deleteReserveMovement, deleteTransaction, deleteTransfer, deleteWishlistPurchase, encryptBackup, exportBackup, moveReserve, saveReserveClosing,
  payInvoice, processReserveYields, receiveDebtorPayment, restoreBackup, saveAccount, saveCard, saveReserve, saveTransaction, saveWishlistInitialBalance, importPurchasesFromJson, updateCardPurchase, updateDebtor, syncRecurringTransactions,
} from '../lib/operations';
import type {
  Account,
  AuditLog,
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
import type { CommonProps, Snapshot } from "../app/types";
import { DebtLinksEditor } from "../components/forms/DebtLinksEditor";
import type { DebtLinkDraft } from "../components/forms/DebtLinksEditor";
import { Button, Field, Modal, MoneyInput, MonthSelector, MultiSelectFilter, PageHeading, Panel, TableEmpty, evaluateMoneyExpression } from "../components/ui";
import { PurchaseEditModal, PurchaseModal } from "./cards";
import { addMonths } from "../lib/month";
import { restoreAuditLog } from "../app/history";

function auditRecordSummary(record: unknown) {
  if (!record || typeof record !== 'object') return 'Registro inexistente';
  const item = record as Record<string, unknown>;
  const name = String(item.description ?? item.person ?? item.name ?? 'Registro');
  const amount = typeof item.amountCents === 'number' ? money(item.amountCents)
    : typeof item.totalCents === 'number' ? money(item.totalCents) : '';
  const date = typeof item.date === 'string' ? dateBR(item.date)
    : typeof item.purchaseDate === 'string' ? dateBR(item.purchaseDate)
    : typeof item.originDate === 'string' ? dateBR(item.originDate) : '';
  return [name, amount, date].filter(Boolean).join(' · ');
}

export function TransactionsPage({ data, month, setMonth, showValues, revision, refresh, act, query, privateSectionsUnlocked, openNewRequested, onNewRequestHandled }: CommonProps & { privateSectionsUnlocked: boolean; openNewRequested: boolean; onNewRequestHandled: () => void }) {
  const [items, setItems] = useState<Transaction[]>([]);
  const [monthInstallments, setMonthInstallments] = useState<Installment[]>([]);
  const [modal, setModal] = useState(false);
  const [movementTab, setMovementTab] = useState<'expense' | 'income'>('expense');
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [paymentFilters, setPaymentFilters] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minimumAmount, setMinimumAmount] = useState('');
  const [maximumAmount, setMaximumAmount] = useState('');
  const [personFilter, setPersonFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [historyRows, setHistoryRows] = useState<AuditLog[]>([]);
  const [debtorPaymentTransactionIds, setDebtorPaymentTransactionIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [copying, setCopying] = useState<Transaction | null>(null);
  const [copyingPurchase, setCopyingPurchase] = useState<Purchase | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [showTeteGroup, setShowTeteGroup] = useState(false);
  const [showTeteUngrouped, setShowTeteUngrouped] = useState(false);
  const [allInstallments, setAllInstallments] = useState<Installment[]>([]);
  const [loadingTeteGroup, setLoadingTeteGroup] = useState(false);
  useEffect(() => {
    if (!openNewRequested) return;
    setEditing(null);
    setCopying(null);
    setCopyingPurchase(null);
    setModal(true);
    onNewRequestHandled();
  }, [openNewRequested, onNewRequestHandled]);
  useEffect(() => {
    const searchAcrossMonths = Boolean(startDate || endDate);
    Promise.all([
      searchAcrossMonths ? db.transactions.toArray() : db.transactions.where('month').equals(month).toArray(),
      searchAcrossMonths ? db.installments.toArray() : getInstallmentsForMonth(month),
    ]).then(([rows, installments]) => {
      setItems(rows.filter((item) => isTransactionVisibleByDate(item.date, today())).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)));
      setMonthInstallments(installments);
    });
  }, [month, revision, startDate, endDate]);
  useEffect(() => {
    if (!showHistory) return;
    let active = true;
    db.auditLogs.orderBy('createdAt').reverse().limit(80).toArray()
      .then((rows) => { if (active) setHistoryRows(rows); });
    return () => { active = false; };
  }, [showHistory, revision]);
  useEffect(() => {
    let active = true;
    db.debtorPayments.toArray().then((payments) => {
      if (active) setDebtorPaymentTransactionIds(payments.map((payment) => payment.linkedTransactionId).filter((id): id is string => Boolean(id)));
    });
    return () => { active = false; };
  }, [revision]);
  useEffect(() => {
    if (!showTeteGroup) return;
    let active = true;
    setLoadingTeteGroup(true);
    db.installments.toArray()
      .then((rows) => { if (active) setAllInstallments(rows); })
      .catch((error) => console.error('Não foi possível carregar o agrupamento da Teté.', error))
      .finally(() => { if (active) setLoadingTeteGroup(false); });
    return () => { active = false; };
  }, [showTeteGroup, revision]);
  const debtorRelatedTransactionIds = new Set([
    ...data.debtors.map((debtor) => debtor.linkedTransactionId).filter((id): id is string => Boolean(id)),
    ...debtorPaymentTransactionIds,
  ]);
  const minimumCents = minimumAmount.trim() ? Math.round(Number(minimumAmount.replace(',', '.')) * 100) : undefined;
  const maximumCents = maximumAmount.trim() ? Math.round(Number(maximumAmount.replace(',', '.')) * 100) : undefined;
  const queryText = (search || query).toLowerCase();
  const normalizeTeteDescription = (description: string) => description.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
  const teteDescriptionNames = [
    { key: 'tete - merenda', label: 'Teté - merenda' },
    { key: 'tete - cafe da manha', label: 'Teté - café da manhã' },
  ];
  const teteDescriptionKeys = new Set(teteDescriptionNames.map((item) => item.key));
  const isTeteDescription = (description: string) => teteDescriptionKeys.has(normalizeTeteDescription(description));
  const transactionMatchesAdvanced = (item: Transaction) => {
    const linkedPeople = privateSectionsUnlocked ? data.debtors.filter((debtor) => debtor.sharedExpenseId === item.id || debtor.linkedTransactionId === item.id) : [];
    const dateMatch = (!startDate || item.date >= startDate) && (!endDate || item.date <= endDate);
    const amountMatch = (minimumCents === undefined || item.amountCents >= minimumCents) && (maximumCents === undefined || item.amountCents <= maximumCents);
    const personMatch = !privateSectionsUnlocked || !personFilter || linkedPeople.some((debtor) => debtor.person === personFilter);
    const accountMatch = !accountFilter || (accountFilter.startsWith('account:') && item.accountId === accountFilter.slice(8));
    const tagMatch = !tagFilter || (item.tags ?? []).includes(tagFilter);
    const searchMatch = `${item.description} ${item.notes ?? ''} ${(item.tags ?? []).join(' ')} ${linkedPeople.map((person) => person.person).join(' ')}`.toLowerCase().includes(queryText);
    return dateMatch && amountMatch && personMatch && accountMatch && tagMatch && searchMatch;
  };
  const filtered = items.filter((item) => {
    const hasDebtorLink = privateSectionsUnlocked && item.type === 'expense' && data.debtors.some((debtor) => debtor.sharedExpenseId === item.id);
    const hiddenFromMovements = privateSectionsUnlocked && item.type === 'expense'
      && shouldHideDebtorPurchaseFromMovements(item.amountCents, hasDebtorLink);
    const hiddenDebtorTransaction = !privateSectionsUnlocked && debtorRelatedTransactionIds.has(item.id);
    return !hiddenDebtorTransaction && !hiddenFromMovements &&
      (!categoryFilters.length || categoryFilters.includes(item.categoryId ?? 'uncategorized')) &&
      (!statusFilters.length || item.type === 'income' || statusFilters.includes(item.expenseClass ?? 'Essencial')) &&
      (!paymentFilters.length || paymentFilters.includes(item.paymentMode)) &&
      transactionMatchesAdvanced(item);
  }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const filteredInstallments = monthInstallments.filter((item) => {
    const purchase = data.purchases.find((entry) => entry.id === item.purchaseId);
    const allLinkedDebtors = purchase ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === purchase.id) : [];
    const linkedPeople = privateSectionsUnlocked ? allLinkedDebtors : [];
    const text = `${purchase?.description ?? ''} ${purchase?.notes ?? ''} ${(purchase?.tags ?? []).join(' ')} ${linkedPeople.map((person) => person.person).join(' ')}`.toLowerCase();
    const hasDebtorLink = Boolean(purchase?.isDebtorCredit || allLinkedDebtors.length);
    const debtorAmountsCents = allLinkedDebtors.map((debtor) => debtor.originalCents);
    const personalShareCents = purchase
      ? calculatePersonalExpenseShareCents(purchase.totalCents, debtorAmountsCents)
      : item.amountCents;
    const hiddenFromMovements = purchase
      ? privateSectionsUnlocked
        ? shouldHideDebtorPurchaseFromMovements(purchase.totalCents, hasDebtorLink)
          || shouldHideDebtorInstallmentFromExpenses(item.amountCents, purchase.totalCents, debtorAmountsCents)
        : Boolean(purchase.isDebtorCredit || purchase.isFamilyDebt || personalShareCents <= 0)
      : false;
    const date = purchase?.purchaseDate ?? item.dueDate;
    const dateMatch = (!startDate || date >= startDate) && (!endDate || date <= endDate);
    const amountMatch = (minimumCents === undefined || item.amountCents >= minimumCents) && (maximumCents === undefined || item.amountCents <= maximumCents);
    const personMatch = !privateSectionsUnlocked || !personFilter || linkedPeople.some((debtor) => debtor.person === personFilter);
    const accountMatch = !accountFilter || (accountFilter.startsWith('card:') && item.cardId === accountFilter.slice(5));
    const tagMatch = !tagFilter || (purchase?.tags ?? []).includes(tagFilter);
    return (privateSectionsUnlocked || (!purchase?.isDebtorCredit && !purchase?.isFamilyDebt && personalShareCents > 0)) && (!privateSectionsUnlocked || !purchase?.isFamilyDebt) && !hiddenFromMovements &&
      (!categoryFilters.length || categoryFilters.includes(purchase?.categoryId ?? 'uncategorized')) &&
      (!statusFilters.length || statusFilters.includes(purchase?.expenseClass ?? 'Essencial')) &&
      (!paymentFilters.length || paymentFilters.includes('card-credit')) &&
      dateMatch && amountMatch && personMatch && accountMatch && tagMatch && text.includes(queryText);
  });
  const movementRows = [
    ...filtered.map((item) => ({ kind: 'transaction' as const, item, date: item.date, createdAt: item.createdAt })),
    ...filteredInstallments.map((item) => {
      const purchase = data.purchases.find((entry) => entry.id === item.purchaseId);
      return { kind: 'installment' as const, item, date: purchase?.purchaseDate ?? item.dueDate, createdAt: purchase?.createdAt ?? '' };
    }),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const expenseRows = movementRows.filter((row) => row.kind === 'installment' || row.item.type === 'expense');
  const incomeRows = movementRows.filter((row) => row.kind === 'transaction' && row.item.type === 'income');
  const visibleMovementRows = movementTab === 'income' ? incomeRows : expenseRows;
  const isTeteMovementRow = (row: (typeof movementRows)[number]) => {
    if (row.kind === 'transaction') return isTeteDescription(row.item.description);
    const purchase = data.purchases.find((entry) => entry.id === row.item.purchaseId);
    return Boolean(purchase && isTeteDescription(purchase.description));
  };
  const teteRowsInCurrentView = movementTab === 'expense' ? visibleMovementRows.filter(isTeteMovementRow) : [];
  const movementRowsForDisplay = [
    ...visibleMovementRows.filter((row) => !teteRowsInCurrentView.includes(row)),
    ...(teteRowsInCurrentView.length ? [{
      kind: 'tete-group' as const,
      id: 'tete-group',
      date: teteRowsInCurrentView[0].date,
      createdAt: '',
      count: teteRowsInCurrentView.length,
      amountCents: teteRowsInCurrentView.reduce((total, row) => total + row.item.amountCents, 0),
    }] : []),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const movementTotals = movementRows.reduce((totals, row) => {
    if (row.kind === 'installment') {
      totals.expensesCents += row.item.amountCents;
    } else if (row.item.type === 'expense') {
      totals.expensesCents += row.item.amountCents;
    } else {
      totals.incomeCents += row.item.amountCents;
    }
    return totals;
  }, { expensesCents: 0, incomeCents: 0 });
  const submit = async (payload: FormData) => {
    const raw = evaluateMoneyExpression(String(payload.get('amount') ?? ''));
    const type = String(payload.get('type')) as 'income' | 'expense';
    const paymentMode = String(payload.get('paymentMode')) as Transaction['paymentMode'];
    if (paymentMode === 'reserve-plans' && !privateSectionsUnlocked) {
      await act(async () => { throw new Error('A forma Reserva exige o código XOTA.'); });
      return;
    }
    const categoryId = type === 'expense' ? String(payload.get('categoryId') || '') || undefined : undefined;
    const notes = String(payload.get('notes') || '');
    const expenseClass = String(payload.get('expenseClass') || 'Essencial') as Transaction['expenseClass'];
    const tags = Array.from(new Set(String(payload.get('tags') ?? '').split(',').map((tag) => tag.trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))).slice(0, 12);
    const sharedWith = JSON.parse(String(payload.get('sharedWith') || '[]')) as Array<{ id?: string; person: string; amountCents: number }>;
    if (editing?.paymentMode === 'card-credit') { await act(async () => { throw new Error('Para alterar uma compra parcelada, exclua o parcelamento atual e registre a compra novamente.'); }); return; }
    const ok = await act(() => paymentMode === 'card-credit'
      ? createCardPurchase({ description: String(payload.get('description') ?? ''), totalCents: toCents(raw), cardId: String(payload.get('cardId') || ''), installmentsCount: Number(payload.get('installmentsCount') || 1), purchaseDate: String(payload.get('date')), firstDueMonth: String(payload.get('firstDueMonth') || addMonths(String(payload.get('date')).slice(0, 7), 1)), categoryId, expenseClass, notes, sharedWith, tags })
      : saveTransaction({ id: editing?.id, type, description: String(payload.get('description') ?? ''), amountCents: toCents(raw), date: String(payload.get('date')), categoryId, expenseClass: type === 'expense' ? expenseClass : undefined, status: type === 'income' ? 'received' : 'paid', paymentMode, accountId: String(payload.get('accountId') || '') || undefined, reserveId: paymentMode === 'reserve-plans' ? String(payload.get('reserveId') || '') || undefined : undefined, notes, recurringId: editing?.recurringId, recurringDate: editing?.recurringDate, sharedWith, tags }),
      editing ? 'Movimentação atualizada.' : sharedWith.length ? 'Despesa registrada e ' + sharedWith.length + ' dívida(s) vinculada(s).' : paymentMode === 'card-credit' ? 'Compra e parcelas registradas.' : 'Movimentação registrada.');
    if (ok) { const savedMonth = String(payload.get('date') ?? '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(savedMonth)) setMonth(savedMonth); setModal(false); setEditing(null); setCopying(null); }
  };
  const accountName = (id?: string) => data.accounts.find((acc) => acc.id === id)?.name ?? '—';
  const teteTransactions = data.transactions.filter((item) => {
    if (!isTeteDescription(item.description)) return false;
    const hasDebtorLink = privateSectionsUnlocked && item.type === 'expense' && data.debtors.some((debtor) => debtor.sharedExpenseId === item.id);
    const hiddenFromMovements = privateSectionsUnlocked && item.type === 'expense'
      && shouldHideDebtorPurchaseFromMovements(item.amountCents, hasDebtorLink);
    const hiddenDebtorTransaction = !privateSectionsUnlocked && debtorRelatedTransactionIds.has(item.id);
    return !hiddenDebtorTransaction && !hiddenFromMovements;
  });
  const tetePurchases = data.purchases.filter((purchase) => {
    if (!isTeteDescription(purchase.description)) return false;
    const linkedDebtors = privateSectionsUnlocked ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === purchase.id) : [];
    const personalShareCents = calculatePersonalExpenseShareCents(purchase.totalCents, linkedDebtors.map((debtor) => debtor.originalCents));
    const hasDebtorLink = Boolean(purchase.isDebtorCredit || linkedDebtors.length);
    return privateSectionsUnlocked
      ? !purchase.isFamilyDebt && !shouldHideDebtorPurchaseFromMovements(purchase.totalCents, hasDebtorLink)
      : !purchase.isDebtorCredit && !purchase.isFamilyDebt && personalShareCents > 0;
  });
  const tetePurchaseIds = new Set(tetePurchases.map((purchase) => purchase.id));
  const teteInstallments = allInstallments.filter((installment) => {
    if (!tetePurchaseIds.has(installment.purchaseId)) return false;
    const purchase = tetePurchases.find((entry) => entry.id === installment.purchaseId);
    if (!purchase) return false;
    const linkedDebtors = privateSectionsUnlocked ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === purchase.id) : [];
    const personalShareCents = calculatePersonalExpenseShareCents(purchase.totalCents, linkedDebtors.map((debtor) => debtor.originalCents));
    return privateSectionsUnlocked
      ? !shouldHideDebtorInstallmentFromExpenses(installment.amountCents, purchase.totalCents, linkedDebtors.map((debtor) => debtor.originalCents))
      : !purchase.isDebtorCredit && !purchase.isFamilyDebt && personalShareCents > 0;
  });
  const teteRows = [
    ...teteTransactions.filter((item) => item.type === 'expense' && item.status !== 'cancelled').map((item) => ({ kind: 'transaction' as const, id: item.id, item, description: item.description, amountCents: item.amountCents, date: item.date, monthKey: item.date.slice(0, 7), createdAt: item.createdAt })),
    ...teteInstallments.map((item) => {
      const purchase = tetePurchases.find((entry) => entry.id === item.purchaseId)!;
      // Follow the NEXO accounting month for credit installments, not the card invoice due month.
      // The displayed date remains the actual purchase date, not the repeated card due date.
      const monthKey = getCreditInstallmentCategoryMonth(purchase.purchaseDate, item.number) ?? purchase.purchaseDate.slice(0, 7);
      return { kind: 'installment' as const, id: item.id, item, purchase, description: purchase.description, amountCents: item.amountCents, date: purchase.purchaseDate, monthKey, createdAt: purchase.createdAt };
    }),
  ].sort((a, b) => b.monthKey.localeCompare(a.monthKey) || b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const teteTotals = teteDescriptionNames.map((group) => ({
    ...group,
    count: teteRows.filter((row) => normalizeTeteDescription(row.description) === group.key).length,
    amountCents: teteRows.filter((row) => normalizeTeteDescription(row.description) === group.key).reduce((sum, row) => sum + row.amountCents, 0),
  }));
  const teteGrandTotalCents = teteRows.reduce((sum, row) => sum + row.amountCents, 0);
  const teteMonthlyGroups = Array.from(new Set(teteRows.map((row) => row.monthKey))).sort((a, b) => b.localeCompare(a)).map((monthKey) => {
    const rows = teteRows.filter((row) => row.monthKey === monthKey);
    const totals = teteDescriptionNames.map((group) => ({
      ...group,
      count: rows.filter((row) => normalizeTeteDescription(row.description) === group.key).length,
      amountCents: rows.filter((row) => normalizeTeteDescription(row.description) === group.key).reduce((sum, row) => sum + row.amountCents, 0),
    }));
    return { monthKey, rows, totals, count: rows.length, amountCents: rows.reduce((sum, row) => sum + row.amountCents, 0) };
  });
  const formatTeteMonth = (monthKey: string) => new Date(`${monthKey}-02T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  if (showTeteGroup && privateSectionsUnlocked) return <>
    <PageHeading eyebrow="AGRUPAMENTO DE MOVIMENTAÇÕES" title="Gastos da Teté" description="Todos os lançamentos de Teté - merenda e Teté - café da manhã, independentemente do mês selecionado." action={<Button variant="secondary" onClick={() => setShowTeteGroup(false)}><ChevronLeft size={16}/> Voltar às movimentações</Button>}/>
    <div className="movement-totals">
      <div className="movement-total expense"><span>Total de todos os meses · {teteRows.length} lançamentos</span><strong>{showValues ? money(teteGrandTotalCents) : '••••'}</strong></div>
    </div>
    <div className="stack-list">
      {teteMonthlyGroups.map((group) => <Panel key={group.monthKey}>
        <div className="panel-header"><div><h3>{formatTeteMonth(group.monthKey)}</h3><p>{group.count} lançamentos no mês</p></div><strong className="negative">{showValues ? money(group.amountCents) : '••••'}</strong></div>
        <div className="movement-totals">
          {group.totals.map((total) => <div className="movement-total expense" key={total.key}><span>{total.label} · {total.count} lançamentos</span><strong>{showValues ? money(total.amountCents) : '••••'}</strong></div>)}
        </div>
      </Panel>)}
      {!teteMonthlyGroups.length && <TableEmpty text="Nenhum lançamento encontrado com esses dois nomes."/>}
    </div>
    <Panel>
      <div className="panel-header"><div><h3>Detalhamento do agrupamento</h3><p>Os lançamentos e os totais são separados por mês. Você pode abrir cada registro individualmente.</p></div><Button variant="secondary" size="small" onClick={() => setShowTeteUngrouped((value) => !value)}>{showTeteUngrouped ? 'Agrupar novamente' : 'Desagrupar lançamentos'}</Button></div>
      {loadingTeteGroup ? <TableEmpty text="Carregando todos os lançamentos..."/> : showTeteUngrouped ? <div className="table-scroll"><table><thead><tr><th>MÊS</th><th>DESCRIÇÃO</th><th>CATEGORIA</th><th>CONTA / MEIO</th><th>DATA</th><th>VALOR</th><th>AÇÕES</th></tr></thead><tbody>
        {teteRows.map((row) => {
          const purchase = row.kind === 'installment' ? row.purchase : undefined;
          const transaction = row.kind === 'transaction' ? row.item : undefined;
          const card = purchase ? data.cards.find((entry) => entry.id === purchase.cardId) : undefined;
          const categoryId = transaction?.categoryId ?? purchase?.categoryId;
          const paymentLabel = transaction?.paymentMode === 'reserve-plans' ? 'Reserva'
            : transaction?.paymentMode === 'pix' ? 'Pix'
            : transaction?.paymentMode === 'cash' ? 'Dinheiro'
            : transaction?.paymentMode === 'card-debit' ? 'Cartão débito'
            : transaction?.paymentMode === 'card-credit' ? 'Cartão de crédito'
            : transaction?.paymentMode === 'other' ? 'Outro' : '';
          return <tr key={`${row.kind}-${row.id}`}>
            <td>{formatTeteMonth(row.monthKey)}</td>
            <td><div className="table-title"><span className="tx-type-icon expense">{purchase ? <CreditCard size={14}/> : <ArrowUpRight size={14}/>}</span><div><strong>{row.description}</strong>{row.kind === 'installment' ? <small className="subline">Parcela {row.item.number}/{row.item.count}</small> : transaction?.notes && <small>{transaction.notes}</small>}</div></div></td>
            <td>{data.categories.find((category) => category.id === categoryId)?.name ?? '—'}</td>
            <td>{purchase ? card?.name ?? 'Cartão' : transaction?.paymentMode === 'reserve-plans' ? (data.reserves.find((reserve) => reserve.id === transaction.reserveId)?.name ?? 'Reserva') : accountName(transaction?.accountId)}<small className="subline">{purchase ? 'Cartão de crédito' : paymentLabel}</small></td>
            <td>{dateBR(row.date)}</td>
            <td className={transaction?.type === 'income' ? 'positive' : 'negative'}>{showValues ? money(row.amountCents) : '••••'}</td>
            <td><div className="row-actions">{transaction ? <>
              <button className="icon-button mini" title="Editar movimentação" aria-label="Editar movimentação" onClick={() => { setEditing(transaction); setCopying(null); setModal(true); }}><Pencil size={14}/></button>
              <button className="icon-button mini" title="Copiar movimentação" aria-label="Copiar movimentação" onClick={() => { setEditing(null); setCopying(transaction); setCopyingPurchase(null); setModal(true); }}><Copy size={14}/></button>
              <button className="icon-button mini danger-icon" title="Excluir" aria-label="Excluir movimentação" onClick={() => { void act(() => deleteTransaction(transaction.id)); }}><Trash2 size={14}/></button>
            </> : purchase ? <>
              <button className="icon-button mini" title="Editar parcelamento completo" aria-label="Editar parcelamento completo" onClick={() => setEditingPurchase(purchase)}><Pencil size={14}/></button>
              <button className="icon-button mini" title="Copiar compra" aria-label="Copiar compra" onClick={() => { setCopyingPurchase(purchase); setCopying(null); setModal(false); }}><Copy size={14}/></button>
              <button className="icon-button mini danger-icon" title="Excluir compra e todas as parcelas" aria-label="Excluir compra e todas as parcelas" onClick={() => { void act(() => deletePurchase(purchase.id), 'Compra e todas as parcelas excluídas.'); }}><Trash2 size={14}/></button>
            </> : null}</div></td>
          </tr>;
        })}
      </tbody></table>{!teteRows.length && <TableEmpty text="Nenhum lançamento encontrado com esses dois nomes."/ >}</div> : <div className="stack-list">{teteMonthlyGroups.map((group) => <div className="category-manage-row" key={group.monthKey}><div><strong>{formatTeteMonth(group.monthKey)}</strong><small>{group.totals.map((total) => `${total.label}: ${showValues ? money(total.amountCents) : '••••'}`).join(' · ')}</small></div><span>{showValues ? money(group.amountCents) : '••••'}</span></div>)}{!teteMonthlyGroups.length && <TableEmpty text="Nenhum lançamento encontrado com esses dois nomes."/>}</div>}
    </Panel>
    {modal && <TransactionModal data={data} month={month} editing={editing} copyFrom={copying} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => { setModal(false); setEditing(null); setCopying(null); }} onSubmit={submit}/>}
    {copyingPurchase && <PurchaseModal data={data} initialPurchase={copyingPurchase} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => setCopyingPurchase(null)} act={act}/>}
    {editingPurchase && <PurchaseEditModal purchase={editingPurchase} data={data} act={act} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => setEditingPurchase(null)}/>}
  </>;
  return <>
    <PageHeading eyebrow="LANÇAMENTOS" title="Entradas e saídas separadas" description="Alterne entre as saídas e as entradas, mantendo seus filtros e controles." action={<div className="inline-actions"><MonthSelector month={month} setMonth={setMonth}/><Button variant="secondary" onClick={() => setShowHistory(true)}><History size={16}/> Histórico</Button><Button onClick={() => { setEditing(null); setCopying(null); setCopyingPurchase(null); setModal(true); }}><Plus size={16}/> Nova movimentação</Button></div>}/>
    {!isMonthInAccountingPeriod(month) && <div className="info-note"><CircleHelp size={17}/><span>Despesas anteriores a dezembro de 2026 são mantidas neste histórico para consulta, mas não entram nos saldos, relatórios ou previsões. O controle financeiro começa em dezembro de 2026; parcelas com vencimento a partir desse mês continuam valendo.</span></div>}
    <Panel><div className="filter-toolbar"><div className="search-box"><Search size={16}/><input placeholder="Buscar descrição..." value={search} onChange={(e) => setSearch(e.target.value)}/></div><div className="filter-selects">
      <MultiSelectFilter label="Categoria" allLabel="Todas as categorias" options={[{ value: 'uncategorized', label: 'Sem categoria' }, ...data.categories.map((category) => ({ value: category.id, label: category.name }))]} selected={categoryFilters} onChange={setCategoryFilters}/>
      <MultiSelectFilter label="Pagamento" allLabel="Todos os pagamentos" options={[{ value: 'pix', label: 'Pix' }, { value: 'cash', label: 'Dinheiro' }, { value: 'card-debit', label: 'Cartão de débito' }, { value: 'card-credit', label: 'Cartão de crédito' }, ...(privateSectionsUnlocked ? [{ value: 'reserve-plans', label: 'Reserva' }] : []), { value: 'other', label: 'Outro' }]} selected={paymentFilters} onChange={setPaymentFilters}/>
      <MultiSelectFilter label="Classificação" allLabel="Todas as classificações" options={[{ value: 'Investimento', label: 'Investimento' }, { value: 'Essencial', label: 'Essencial' }, { value: 'Supérfluo', label: 'Supérfluo' }]} selected={statusFilters} onChange={setStatusFilters}/>
    </div><details className="advanced-filters"><summary>Busca avançada</summary><div className="advanced-filter-grid">
      <label>Data inicial<input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}/></label>
      <label>Data final<input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)}/></label>
      <label>Valor mínimo (R$)<input type="number" min="0" step="0.01" value={minimumAmount} onChange={(e) => setMinimumAmount(e.target.value)} placeholder="0,00"/></label>
      <label>Valor máximo (R$)<input type="number" min="0" step="0.01" value={maximumAmount} onChange={(e) => setMaximumAmount(e.target.value)} placeholder="0,00"/></label>
      {privateSectionsUnlocked && <label>Pessoa<select value={personFilter} onChange={(e) => setPersonFilter(e.target.value)}><option value="">Todas as pessoas</option>{Array.from(new Set(data.debtors.map((debtor) => debtor.person.trim()).filter(Boolean))).sort((a,b) => a.localeCompare(b, 'pt-BR')).map((person) => <option key={person} value={person}>{person}</option>)}</select></label>}
      <label>Conta ou cartão<select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}><option value="">Todas as contas e cartões</option><optgroup label="Contas">{data.accounts.map((account) => <option key={account.id} value={`account:${account.id}`}>{account.name}</option>)}</optgroup><optgroup label="Cartões">{data.cards.map((card) => <option key={card.id} value={`card:${card.id}`}>{card.name}</option>)}</optgroup></select></label>
      <label>Etiqueta<select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}><option value="">Todas as etiquetas</option>{Array.from(new Set([...data.transactions.flatMap((item) => item.tags ?? []), ...data.purchases.flatMap((item) => item.tags ?? [])])).sort((a,b) => a.localeCompare(b, 'pt-BR')).map((tag) => <option key={tag} value={tag}>{tag}</option>)}</select></label>
      <button type="button" className="link-button" onClick={() => { setStartDate(''); setEndDate(''); setMinimumAmount(''); setMaximumAmount(''); setPersonFilter(''); setAccountFilter(''); setTagFilter(''); }}>Limpar filtros avançados</button>
    </div></details></div><div className="movement-type-tabs" aria-label="Separar movimentações por tipo">
        <button type="button" className={`movement-type-tab expense ${movementTab === 'expense' ? 'active' : ''}`} aria-pressed={movementTab === 'expense'} onClick={() => setMovementTab('expense')}>
          <span className="movement-tab-icon"><ArrowUpRight size={16}/></span><span className="movement-tab-copy"><strong>Saídas</strong><small>{expenseRows.length} movimentações</small></span>
        </button>
        <button type="button" className={`movement-type-tab income ${movementTab === 'income' ? 'active' : ''}`} aria-pressed={movementTab === 'income'} onClick={() => setMovementTab('income')}>
          <span className="movement-tab-icon"><ArrowDownLeft size={16}/></span><span className="movement-tab-copy"><strong>Entradas</strong><small>{incomeRows.length} movimentações</small></span>
        </button>
      </div><div className="table-scroll"><table><thead><tr><th>DESCRIÇÃO</th><th>CATEGORIA</th><th>CONTA / MEIO</th><th>DATA</th><th>CLASSIFICAÇÃO</th><th>VALOR</th><th>AÇÕES</th></tr></thead><tbody>{movementRowsForDisplay.map((row) => row.kind === 'tete-group' ? (() => <tr key="tete-group"><td><div className="table-title"><span className="tx-type-icon expense"><Users size={14}/></span><div><strong>Gastos da Teté</strong><small>{row.count} lançamentos de merenda e café da manhã agrupados</small></div></div></td><td>—</td><td>Várias contas</td><td>{dateBR(row.date)}</td><td><span className="status-pill">Agrupado</span></td><td className="negative">{showValues ? money(row.amountCents) : '••••'}</td><td>{privateSectionsUnlocked && <div className="row-actions"><button className="icon-button mini" title="Ver detalhes do agrupamento" aria-label="Ver detalhes do agrupamento" onClick={() => { setShowTeteUngrouped(false); setLoadingTeteGroup(true); setShowTeteGroup(true); }}><Eye size={14}/></button></div>}</td></tr>)() : row.kind === 'transaction' ? (() => { const item = row.item; const sharedDebtors = privateSectionsUnlocked ? data.debtors.filter((debtor) => debtor.sharedExpenseId === item.id) : []; return <tr key={item.id}><td><div className="table-title"><span className={`tx-type-icon ${item.type}`}>{item.type === 'income' ? <ArrowDownLeft size={14}/> : <ArrowUpRight size={14}/>}</span><div><strong>{item.description}</strong>{item.notes && <small>{item.notes}</small>}{sharedDebtors.length > 0 && <div className="movement-split-info"><span className="split-badge"><Users size={12}/> Conta dividida</span><small>Com {sharedDebtors.map((debtor) => debtor.person).join(', ')}</small></div>}{(item.tags ?? []).length > 0 && <div className="movement-tags">{item.tags!.map((tag) => <span className="tag-chip" key={tag}><Tag size={10}/>{tag}</span>)}</div>}</div></div></td><td>{item.type === 'income' ? '—' : data.categories.find((cat) => cat.id === item.categoryId)?.name ?? '—'}</td><td>{item.paymentMode === 'reserve-plans' ? 'Reserva' : accountName(item.accountId)} <small className="subline">{item.paymentMode === 'reserve-plans' ? (data.reserves.find((reserve) => reserve.id === item.reserveId)?.name ?? 'Reserva selecionada') : item.paymentMode === 'pix' ? 'Pix' : item.paymentMode === 'cash' ? 'Dinheiro' : item.paymentMode === 'card-debit' ? 'Cartão débito' : item.paymentMode === 'card-credit' ? 'Cartão de crédito' : 'Outro'}</small></td><td>{dateBR(item.date)}</td><td>{item.type === 'income' ? <span className="status-pill status-received">Receita</span> : <span className="status-pill">{item.expenseClass ?? 'Essencial'}</span>}</td><td className={item.type === 'income' ? 'positive' : 'negative'}>{showValues ? money(item.amountCents) : '••••'}</td><td><div className="row-actions"><button className="icon-button mini" title={item.type === 'expense' ? 'Editar despesa' : 'Editar receita'} aria-label={item.type === 'expense' ? 'Editar despesa' : 'Editar receita'} onClick={() => { setEditing(item); setCopying(null); setModal(true); }}><Pencil size={14}/></button><button className="icon-button mini" title="Copiar movimentação" aria-label="Copiar movimentação" onClick={() => { setEditing(null); setCopying(item); setCopyingPurchase(null); setModal(true); }}><Copy size={14}/></button><button className="icon-button mini danger-icon" title="Excluir" onClick={() => { void act(() => deleteTransaction(item.id)); }}><Trash2 size={14}/></button></div></td></tr>; })() : (() => { const installment = row.item; const purchase = data.purchases.find((entry) => entry.id === installment.purchaseId); const card = data.cards.find((entry) => entry.id === installment.cardId); const sharedDebtors = privateSectionsUnlocked && purchase ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === purchase.id) : []; return <tr key={`installment-${installment.id}`}><td><div className="table-title"><span className="tx-type-icon expense"><CreditCard size={14}/></span><div><strong>{purchase?.description ?? 'Compra parcelada'}</strong><small className="subline">Parcela {installment.number}/{installment.count}</small>{sharedDebtors.length > 0 && <div className="movement-split-info"><span className="split-badge"><Users size={12}/> Conta dividida</span><small>Com {sharedDebtors.map((debtor) => debtor.person).join(', ')}</small></div>}{(purchase?.tags ?? []).length > 0 && <div className="movement-tags">{purchase!.tags!.map((tag) => <span className="tag-chip" key={tag}><Tag size={10}/>{tag}</span>)}</div>}</div></div></td><td>{data.categories.find((cat) => cat.id === purchase?.categoryId)?.name ?? '—'}</td><td>{card?.name ?? 'Cartão'}<small className="subline">Cartão de crédito</small></td><td>{dateBR(purchase?.purchaseDate ?? installment.dueDate)}</td><td><span className="status-pill">{purchase?.expenseClass ?? 'Essencial'}</span></td><td className="negative">{showValues ? money(installment.amountCents) : '••••'}</td><td><div className="row-actions">{purchase && <><button className="icon-button mini" title="Editar parcelamento completo" aria-label="Editar parcelamento completo" onClick={() => setEditingPurchase(purchase)}><Pencil size={14}/></button><button className="icon-button mini" title="Copiar compra" aria-label="Copiar compra" onClick={() => { setCopyingPurchase(purchase); setCopying(null); setModal(false); }}><Copy size={14}/></button><button className="icon-button mini danger-icon" title="Excluir compra e todas as parcelas" aria-label="Excluir compra e todas as parcelas" onClick={() => { void act(() => deletePurchase(purchase.id), 'Compra e todas as parcelas excluídas.'); }}><Trash2 size={14}/></button></>}</div></td></tr>; })())}</tbody></table>{!visibleMovementRows.length && <TableEmpty text="Nenhuma movimentação encontrada para os filtros selecionados."/>}</div><div className="movement-totals" aria-live="polite"><div className="movement-total expense"><span>Total gasto</span><strong>{showValues ? money(movementTotals.expensesCents) : '••••'}</strong></div><div className="movement-total income"><span>Total que entrou</span><strong>{showValues ? money(movementTotals.incomeCents) : '••••'}</strong></div></div></Panel>
    {modal && <TransactionModal data={data} month={month} editing={editing} copyFrom={copying} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => { setModal(false); setEditing(null); setCopying(null); }} onSubmit={submit}/> }
    {copyingPurchase && <PurchaseModal data={data} initialPurchase={copyingPurchase} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => setCopyingPurchase(null)} act={act}/ >}
    {editingPurchase && <PurchaseEditModal purchase={editingPurchase} data={data} act={act} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => setEditingPurchase(null)}/> }
    {showHistory && <Modal title="Histórico de alterações" onClose={() => setShowHistory(false)}>
      <div className="audit-history-list">{historyRows.length ? historyRows.map((entry) => <div className="audit-history-item" key={entry.id}>
        <div><strong>{entry.summary}</strong><small>{new Date(entry.createdAt).toLocaleString('pt-BR')} · Usuário local</small>
          <details className="audit-history-details"><summary>Ver alterações</summary>{entry.changes.map((change, index) => <small key={`${change.table}-${change.entityId}-${index}`}>{change.table}: {auditRecordSummary(change.before)} → {auditRecordSummary(change.after)}</small>)}</details>
        </div>
        {entry.changes.some((change) => change.before !== undefined) && <Button variant="secondary" size="small" onClick={() => {
          if (window.confirm('Restaurar a versão anterior deste registro? As alterações atuais relacionadas serão substituídas.')) {
            void act(() => restoreAuditLog(entry.id), 'Versão anterior restaurada.').then((ok) => { if (ok) setShowHistory(false); });
          }
        }}>Restaurar versão</Button>}
      </div>) : <TableEmpty text="Ainda não há alterações financeiras registradas."/>}</div>
      <div className="form-footnote"><History size={15}/> O histórico é salvo neste navegador. Como o NEXO não possui contas individuais, o autor aparece como usuário local.</div>
    </Modal>}
  </>;
}

export function TransactionModal({ data, month, editing, copyFrom, privateSectionsUnlocked, onClose, onSubmit }: { data: Snapshot; month: string; editing: Transaction | null; copyFrom: Transaction | null; privateSectionsUnlocked: boolean; onClose: () => void; onSubmit: (form: FormData) => Promise<void> }) {
  const currentDate = today();
  const source = editing ?? copyFrom;
  const initialDate = editing?.date ?? (copyFrom ? currentDate : currentDate.slice(0, 7) === month ? currentDate : `${month}-01`);
  const [type, setType] = useState<'income' | 'expense'>(source?.type ?? 'expense');
  const initialPaymentMode = source?.paymentMode === 'reserve-plans' && !privateSectionsUnlocked ? 'pix' : source?.paymentMode ?? 'pix';
  const [mode, setMode] = useState<Transaction['paymentMode']>(initialPaymentMode);
  const [selectedReserveId, setSelectedReserveId] = useState(source?.reserveId ?? '');
  const availableReserves = data.reserves.filter((reserve) => !reserve.closed);
  const paymentModeOptions: Array<{ value: Transaction['paymentMode']; label: string }> = [
    { value: 'pix', label: 'Pix' },
    { value: 'cash', label: 'Dinheiro' },
    { value: 'card-debit', label: 'Cartão de débito' },
    ...(type === 'expense' ? [{ value: 'card-credit' as const, label: 'Cartão de crédito' }] : []),
    ...(type === 'expense' && privateSectionsUnlocked ? [{ value: 'reserve-plans' as const, label: 'Reserva' }] : []),
    { value: 'other', label: 'Outro' },
  ];
  const existingSplits = editing
    ? data.debtors.filter((item) => item.sharedExpenseId === editing.id)
    : copyFrom ? data.debtors.filter((item) => item.sharedExpenseId === copyFrom.id) : [];
  const knownPeople = Array.from(new Set(data.debtors.map((item) => item.person.trim()).filter(Boolean)));
  const [linkedDebts, setLinkedDebts] = useState<DebtLinkDraft[]>(existingSplits.map((item) => ({
    id: editing ? item.id : undefined, person: item.person, amount: fromCents(item.originalCents),
  })));
  const [expenseClass, setExpenseClass] = useState<NonNullable<Transaction['expenseClass']>>(source?.expenseClass ?? 'Essencial');
  const [amount, setAmount] = useState(source ? fromCents(source.amountCents) : '');
  const [tags, setTags] = useState(source?.tags?.join(', ') ?? '');
  const [purchaseDate, setPurchaseDate] = useState(initialDate);
  const [firstDueMonth, setFirstDueMonth] = useState(addMonths(initialDate.slice(0, 7), 1));
  const [saving, setSaving] = useState(false);
  const onFormSubmit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setSaving(true); try { await onSubmit(new FormData(e.currentTarget)); } finally { setSaving(false); } };
  return <Modal title={editing ? 'Editar movimentação' : copyFrom ? 'Copiar movimentação' : 'Nova movimentação'} onClose={onClose}><form className="form-grid" onSubmit={onFormSubmit}>
    <Field label="Tipo"><select name="type" value={type} onChange={(e) => { const next = e.target.value as 'income' | 'expense'; setType(next); if (next === 'income' && (mode === 'card-credit' || mode === 'reserve-plans')) setMode('pix'); }}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field>
    <Field label="Descrição" wide><input name="description" required defaultValue={source?.description}/></Field>
    <Field label="Valor total da conta (R$)"><MoneyInput name="amount" required value={amount} onChange={setAmount}/><small className="subline">Use fórmulas como =35,90/5 ou 40*3. Aceita +, −, ×, ÷ e parênteses; o resultado é calculado ao sair do campo.</small></Field>
    <Field label={mode === 'card-credit' ? 'Data da compra' : 'Data'}><input name="date" type="date" required value={purchaseDate} onChange={(e) => { setPurchaseDate(e.target.value); setFirstDueMonth(addMonths(e.target.value.slice(0, 7), 1)); }}/></Field>
    {type === 'expense' && <Field label="Categoria"><select name="categoryId" defaultValue={source?.categoryId ?? ''}><option value="">Sem categoria</option>{data.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>}
    <Field label="Etiquetas (separe por vírgula)" wide><input name="tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Ex.: viagem, faculdade, lazer"/></Field>
    {type === 'expense' && <Field label="Classificação da despesa"><select name="expenseClass" value={expenseClass} onChange={(e) => setExpenseClass(e.target.value as NonNullable<Transaction['expenseClass']>)}><option value="Investimento">Investimento</option><option value="Essencial">Essencial</option><option value="Supérfluo">Supérfluo</option></select></Field>}
    <Field label="Forma de pagamento"><select name="paymentMode" value={mode} onChange={(e) => setMode(e.target.value as Transaction['paymentMode'])}>{paymentModeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
    <input type="hidden" name="sharedWith" value={type === 'expense' ? JSON.stringify(linkedDebts.filter((item) => item.person.trim() || item.amount.trim()).map((item) => ({ id: item.id, person: item.person, amountCents: toCents(item.amount) }))) : '[]'}/>
    {type === 'expense' && <DebtLinksEditor items={linkedDebts} onChange={setLinkedDebts} knownPeople={knownPeople} listId="nexo-transaction-debt-people"/>}
    {mode === 'card-credit' && type === 'expense' && <>
      <Field label="Cartão de crédito"><select name="cardId" required defaultValue={data.cards[0]?.id ?? ''}><option value="">Selecione o cartão</option>{data.cards.map((card) => <option key={card.id} value={card.id}>{card.name} · {card.institution}</option>)}</select></Field>
      <Field label="Quantidade de parcelas"><input name="installmentsCount" type="number" min="1" max="240" defaultValue="1" required/></Field>
      <Field label="Mês da primeira fatura"><input name="firstDueMonth" type="month" value={firstDueMonth} onChange={(e) => setFirstDueMonth(e.target.value)} required/></Field>
      <div className="form-footnote"><CreditCard size={15}/> A compra fica registrada na data informada. A primeira fatura começa automaticamente no mês seguinte; ajuste-a caso o cartão ainda feche no mês da compra. As parcelas vencem no dia de vencimento cadastrado do cartão.</div>
    </>}
    {mode !== 'other' && mode !== 'card-credit' && mode !== 'reserve-plans' && <Field label={mode === 'cash' ? 'Carteira de dinheiro' : 'Conta utilizada'}><select name="accountId" required defaultValue={source?.accountId ?? (mode === 'cash' ? data.accounts.find((a) => a.type === 'cash')?.id : '')}><option value="">Selecione a conta</option>{data.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>}
    {mode === 'reserve-plans' && <>
      <Field label="Reserva para retirada"><select name="reserveId" required value={selectedReserveId} onChange={(e) => setSelectedReserveId(e.target.value)}><option value="">Selecione a reserva</option>{availableReserves.map((reserve) => <option key={reserve.id} value={reserve.id}>{reserve.name}</option>)}</select></Field>
      <div className="form-footnote"><PiggyBank size={15}/> O valor será retirado da reserva selecionada. O NEXO validará se há saldo suficiente antes de registrar a despesa.</div>
      {!availableReserves.length && <div className="form-footnote">Não há reservas ativas. Crie ou reabra uma reserva antes de usar esta forma de pagamento.</div>}
    </>}
    <Field label="Observações" wide><textarea name="notes" rows={2} defaultValue={source?.notes}/></Field>
    {mode !== 'card-credit' && <div className="form-footnote"><ShieldCheck size={15}/> Para compras no crédito, selecione essa forma de pagamento para registrar cartão, quantidade de parcelas e primeira fatura.</div>}
    <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={saving || (mode === 'card-credit' && !data.cards.length) || (mode === 'reserve-plans' && !availableReserves.length)}>{saving ? 'Salvando…' : editing ? 'Salvar alterações' : copyFrom ? 'Salvar cópia' : 'Salvar movimentação'}</Button></div>
  </form></Modal>;
}
