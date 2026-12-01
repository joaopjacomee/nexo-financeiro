import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil, Users,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { db, initializeDatabase } from '../lib/db';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import { isExpenseInAccountingPeriod, isMonthInAccountingPeriod, isTransactionVisibleByDate, shouldHideDebtorInstallmentFromExpenses, shouldHideDebtorPurchaseFromMovements } from '../lib/calculations';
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

export function TransactionsPage({ data, month, setMonth, showValues, revision, refresh, act, query, privateSectionsUnlocked, openNewRequested, onNewRequestHandled }: CommonProps & { privateSectionsUnlocked: boolean; openNewRequested: boolean; onNewRequestHandled: () => void }) {
  const [items, setItems] = useState<Transaction[]>([]);
  const [monthInstallments, setMonthInstallments] = useState<Installment[]>([]);
  const [modal, setModal] = useState(false);
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [paymentFilters, setPaymentFilters] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [copying, setCopying] = useState<Transaction | null>(null);
  const [copyingPurchase, setCopyingPurchase] = useState<Purchase | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  useEffect(() => {
    if (!openNewRequested) return;
    setEditing(null);
    setCopying(null);
    setCopyingPurchase(null);
    setModal(true);
    onNewRequestHandled();
  }, [openNewRequested, onNewRequestHandled]);
  useEffect(() => {
    Promise.all([
      db.transactions.where('month').equals(month).toArray(),
      getInstallmentsForMonth(month),
    ]).then(([rows, installments]) => {
      setItems(rows.filter((item) => isTransactionVisibleByDate(item.date, today())).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)));
      setMonthInstallments(installments);
    });
  }, [month, revision]);
  const filtered = items.filter((item) => {
    const hasDebtorLink = item.type === 'expense' && data.debtors.some((debtor) => debtor.sharedExpenseId === item.id);
    const hiddenFromMovements = item.type === 'expense'
      && shouldHideDebtorPurchaseFromMovements(item.amountCents, hasDebtorLink);
    return !hiddenFromMovements &&
      (!typeFilters.length || typeFilters.includes(item.type)) &&
      (!categoryFilters.length || categoryFilters.includes(item.categoryId ?? 'uncategorized')) &&
      (!statusFilters.length || item.type === 'income' || statusFilters.includes(item.expenseClass ?? 'Essencial')) &&
      (!paymentFilters.length || paymentFilters.includes(item.paymentMode)) &&
      `${item.description} ${item.notes ?? ''}`.toLowerCase().includes((search || query).toLowerCase());
  }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const filteredInstallments = monthInstallments.filter((item) => {
    const purchase = data.purchases.find((entry) => entry.id === item.purchaseId);
    const text = `${purchase?.description ?? ''} ${purchase?.notes ?? ''}`.toLowerCase();
    const hasDebtorLink = Boolean(purchase?.isDebtorCredit || data.debtors.some((debtor) => debtor.sharedPurchaseId === purchase?.id));
    const debtorAmountsCents = purchase
      ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === purchase.id).map((debtor) => debtor.originalCents)
      : [];
    const hiddenFromMovements = purchase
      ? shouldHideDebtorPurchaseFromMovements(purchase.totalCents, hasDebtorLink)
        || shouldHideDebtorInstallmentFromExpenses(item.amountCents, purchase.totalCents, debtorAmountsCents)
      : false;
    return !purchase?.isFamilyDebt && !hiddenFromMovements && (!typeFilters.length || typeFilters.includes('expense')) &&
      (!categoryFilters.length || categoryFilters.includes(purchase?.categoryId ?? 'uncategorized')) &&
      (!statusFilters.length || statusFilters.includes(purchase?.expenseClass ?? 'Essencial')) &&
      (!paymentFilters.length || paymentFilters.includes('card-credit')) &&
      text.includes((search || query).toLowerCase());
  });
  const movementRows = [
    ...filtered.map((item) => ({ kind: 'transaction' as const, item, date: item.date, createdAt: item.createdAt })),
    ...filteredInstallments.map((item) => {
      const purchase = data.purchases.find((entry) => entry.id === item.purchaseId);
      return { kind: 'installment' as const, item, date: purchase?.purchaseDate ?? item.dueDate, createdAt: purchase?.createdAt ?? '' };
    }),
  ].sort((a, b) => {
    const aType = a.kind === 'transaction' ? a.item.type : 'expense';
    const bType = b.kind === 'transaction' ? b.item.type : 'expense';
    if (aType !== bType) return aType === 'expense' ? -1 : 1;
    return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
  });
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
      await act(async () => { throw new Error('A forma Reserva de planos exige o código XOTA.'); });
      return;
    }
    const categoryId = String(payload.get('categoryId') || '') || undefined;
    const notes = String(payload.get('notes') || '');
    const expenseClass = String(payload.get('expenseClass') || 'Essencial') as Transaction['expenseClass'];
    const sharedWith = JSON.parse(String(payload.get('sharedWith') || '[]')) as Array<{ id?: string; person: string; amountCents: number }>;
    if (editing?.paymentMode === 'card-credit') { await act(async () => { throw new Error('Para alterar uma compra parcelada, exclua o parcelamento atual e registre a compra novamente.'); }); return; }
    const ok = await act(() => paymentMode === 'card-credit'
      ? createCardPurchase({ description: String(payload.get('description') ?? ''), totalCents: toCents(raw), cardId: String(payload.get('cardId') || ''), installmentsCount: Number(payload.get('installmentsCount') || 1), purchaseDate: String(payload.get('date')), firstDueMonth: String(payload.get('firstDueMonth') || addMonths(String(payload.get('date')).slice(0, 7), 1)), categoryId, expenseClass, notes, sharedWith })
      : saveTransaction({ id: editing?.id, type, description: String(payload.get('description') ?? ''), amountCents: toCents(raw), date: String(payload.get('date')), categoryId, expenseClass: type === 'expense' ? expenseClass : undefined, status: type === 'income' ? 'received' : 'paid', paymentMode, accountId: String(payload.get('accountId') || '') || undefined, reserveId: paymentMode === 'reserve-plans' ? String(payload.get('reserveId') || '') || undefined : undefined, notes, recurringId: editing?.recurringId, recurringDate: editing?.recurringDate, sharedWith }),
      editing ? 'Movimentação atualizada.' : sharedWith.length ? 'Despesa registrada e ' + sharedWith.length + ' dívida(s) vinculada(s).' : paymentMode === 'card-credit' ? 'Compra e parcelas registradas.' : 'Movimentação registrada.');
    if (ok) { const savedMonth = String(payload.get('date') ?? '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(savedMonth)) setMonth(savedMonth); setModal(false); setEditing(null); setCopying(null); }
  };
  const accountName = (id?: string) => data.accounts.find((acc) => acc.id === id)?.name ?? '—';
  return <>
    <PageHeading eyebrow="LANÇAMENTOS" title="Entradas e saídas em um só lugar" description="Registre, pesquise e acompanhe suas movimentações financeiras." action={<div className="inline-actions"><MonthSelector month={month} setMonth={setMonth}/><Button onClick={() => { setEditing(null); setCopying(null); setCopyingPurchase(null); setModal(true); }}><Plus size={16}/> Nova movimentação</Button></div>}/>
    {!isMonthInAccountingPeriod(month) && <div className="info-note"><CircleHelp size={17}/><span>Despesas anteriores a dezembro de 2026 são mantidas neste histórico para consulta, mas não entram nos saldos, relatórios ou previsões. O controle financeiro começa em dezembro de 2026; parcelas com vencimento a partir desse mês continuam valendo.</span></div>}
    <Panel><div className="filter-toolbar"><div className="search-box"><Search size={16}/><input placeholder="Buscar descrição..." value={search} onChange={(e) => setSearch(e.target.value)}/></div><div className="filter-selects">
      <MultiSelectFilter label="Tipo" allLabel="Todos os tipos" options={[{ value: 'income', label: 'Receitas' }, { value: 'expense', label: 'Despesas' }]} selected={typeFilters} onChange={setTypeFilters}/>
      <MultiSelectFilter label="Categoria" allLabel="Todas as categorias" options={[{ value: 'uncategorized', label: 'Sem categoria' }, ...data.categories.map((category) => ({ value: category.id, label: category.name }))]} selected={categoryFilters} onChange={setCategoryFilters}/>
      <MultiSelectFilter label="Pagamento" allLabel="Todos os pagamentos" options={[{ value: 'pix', label: 'Pix' }, { value: 'cash', label: 'Dinheiro' }, { value: 'card-debit', label: 'Cartão de débito' }, { value: 'card-credit', label: 'Cartão de crédito' }, ...(privateSectionsUnlocked ? [{ value: 'reserve-plans', label: 'Reserva de planos' }] : []), { value: 'other', label: 'Outro' }]} selected={paymentFilters} onChange={setPaymentFilters}/>
      <MultiSelectFilter label="Classificação" allLabel="Todas as classificações" options={[{ value: 'Investimento', label: 'Investimento' }, { value: 'Essencial', label: 'Essencial' }, { value: 'Supérfluo', label: 'Supérfluo' }]} selected={statusFilters} onChange={setStatusFilters}/>
    </div></div><div className="table-scroll"><table><thead><tr><th>DESCRIÇÃO</th><th>CATEGORIA</th><th>CONTA / MEIO</th><th>DATA</th><th>CLASSIFICAÇÃO</th><th>VALOR</th><th>AÇÕES</th></tr></thead><tbody>{movementRows.map((row) => row.kind === 'transaction' ? (() => { const item = row.item; const sharedDebtors = data.debtors.filter((debtor) => debtor.sharedExpenseId === item.id); return <tr key={item.id}><td><div className="table-title"><span className={`tx-type-icon ${item.type}`}>{item.type === 'income' ? <ArrowDownLeft size={14}/> : <ArrowUpRight size={14}/>}</span><div><strong>{item.description}</strong>{item.notes && <small>{item.notes}</small>}{sharedDebtors.length > 0 && <div className="movement-split-info"><span className="split-badge"><Users size={12}/> Conta dividida</span><small>Com {sharedDebtors.map((debtor) => debtor.person).join(', ')}</small></div>}</div></div></td><td>{data.categories.find((cat) => cat.id === item.categoryId)?.name ?? '—'}</td><td>{accountName(item.accountId)} <small className="subline">{item.paymentMode === 'pix' ? 'Pix' : item.paymentMode === 'cash' ? 'Dinheiro' : item.paymentMode === 'card-debit' ? 'Cartão débito' : item.paymentMode === 'card-credit' ? 'Cartão de crédito' : item.paymentMode === 'reserve-plans' ? (privateSectionsUnlocked ? 'Reserva de planos' : 'Outro') : 'Outro'}</small></td><td>{dateBR(item.date)}</td><td>{item.type === 'income' ? <span className="status-pill status-received">Receita</span> : <span className="status-pill">{item.expenseClass ?? 'Essencial'}</span>}</td><td className={item.type === 'income' ? 'positive' : 'negative'}>{showValues ? money(item.amountCents) : '••••'}</td><td><div className="row-actions"><button className="icon-button mini" title={item.type === 'expense' ? 'Editar despesa' : 'Editar receita'} aria-label={item.type === 'expense' ? 'Editar despesa' : 'Editar receita'} onClick={() => { setEditing(item); setCopying(null); setModal(true); }}><Pencil size={14}/></button><button className="icon-button mini" title="Copiar movimentação" aria-label="Copiar movimentação" onClick={() => { setEditing(null); setCopying(item); setCopyingPurchase(null); setModal(true); }}><Copy size={14}/></button><button className="icon-button mini danger-icon" title="Excluir" onClick={() => { void act(() => deleteTransaction(item.id)); }}><Trash2 size={14}/></button></div></td></tr>; })() : (() => { const installment = row.item; const purchase = data.purchases.find((entry) => entry.id === installment.purchaseId); const card = data.cards.find((entry) => entry.id === installment.cardId); const sharedDebtors = purchase ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === purchase.id) : []; return <tr key={`installment-${installment.id}`}><td><div className="table-title"><span className="tx-type-icon expense"><CreditCard size={14}/></span><div><strong>{purchase?.description ?? 'Compra parcelada'}</strong><small className="subline">Parcela {installment.number}/{installment.count}</small>{sharedDebtors.length > 0 && <div className="movement-split-info"><span className="split-badge"><Users size={12}/> Conta dividida</span><small>Com {sharedDebtors.map((debtor) => debtor.person).join(', ')}</small></div>}</div></div></td><td>{data.categories.find((cat) => cat.id === purchase?.categoryId)?.name ?? '—'}</td><td>{card?.name ?? 'Cartão'}<small className="subline">Cartão de crédito</small></td><td>{dateBR(purchase?.purchaseDate ?? installment.dueDate)}</td><td><span className="status-pill">{purchase?.expenseClass ?? 'Essencial'}</span></td><td className="negative">{showValues ? money(installment.amountCents) : '••••'}</td><td><div className="row-actions">{purchase && <><button className="icon-button mini" title="Editar parcelamento completo" aria-label="Editar parcelamento completo" onClick={() => setEditingPurchase(purchase)}><Pencil size={14}/></button><button className="icon-button mini" title="Copiar compra" aria-label="Copiar compra" onClick={() => { setCopyingPurchase(purchase); setCopying(null); setModal(false); }}><Copy size={14}/></button><button className="icon-button mini danger-icon" title="Excluir compra e todas as parcelas" aria-label="Excluir compra e todas as parcelas" onClick={() => { void act(() => deletePurchase(purchase.id), 'Compra e todas as parcelas excluídas.'); }}><Trash2 size={14}/></button></>}</div></td></tr>; })())}</tbody></table>{!movementRows.length && <TableEmpty text="Nenhuma movimentação encontrada para os filtros selecionados."/>}</div><div className="movement-totals" aria-live="polite"><div className="movement-total expense"><span>Total gasto</span><strong>{showValues ? money(movementTotals.expensesCents) : '••••'}</strong></div><div className="movement-total income"><span>Total que entrou</span><strong>{showValues ? money(movementTotals.incomeCents) : '••••'}</strong></div></div></Panel>
    {modal && <TransactionModal data={data} month={month} editing={editing} copyFrom={copying} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => { setModal(false); setEditing(null); setCopying(null); }} onSubmit={submit}/> }
    {copyingPurchase && <PurchaseModal data={data} initialPurchase={copyingPurchase} onClose={() => setCopyingPurchase(null)} act={act}/ >}
    {editingPurchase && <PurchaseEditModal purchase={editingPurchase} data={data} act={act} onClose={() => setEditingPurchase(null)}/> }
  </>;
}

export function TransactionModal({ data, month, editing, copyFrom, privateSectionsUnlocked, onClose, onSubmit }: { data: Snapshot; month: string; editing: Transaction | null; copyFrom: Transaction | null; privateSectionsUnlocked: boolean; onClose: () => void; onSubmit: (form: FormData) => Promise<void> }) {
  const currentDate = today();
  const source = editing ?? copyFrom;
  const initialDate = editing?.date ?? (copyFrom ? currentDate : currentDate.slice(0, 7) === month ? currentDate : `${month}-01`);
  const [type, setType] = useState<'income' | 'expense'>(source?.type ?? 'expense');
  const initialPaymentMode = source?.paymentMode === 'reserve-plans' && !privateSectionsUnlocked ? 'pix' : source?.paymentMode ?? 'pix';
  const [mode, setMode] = useState<Transaction['paymentMode']>(initialPaymentMode);
  const paymentModeOptions: Array<{ value: Transaction['paymentMode']; label: string }> = [
    { value: 'pix', label: 'Pix' },
    { value: 'cash', label: 'Dinheiro' },
    { value: 'card-debit', label: 'Cartão de débito' },
    ...(type === 'expense' ? [{ value: 'card-credit' as const, label: 'Cartão de crédito' }] : []),
    ...(type === 'expense' && privateSectionsUnlocked ? [{ value: 'reserve-plans' as const, label: 'Reserva de planos' }] : []),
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
  const [purchaseDate, setPurchaseDate] = useState(initialDate);
  const [firstDueMonth, setFirstDueMonth] = useState(addMonths(initialDate.slice(0, 7), 1));
  const [saving, setSaving] = useState(false);
  const onFormSubmit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setSaving(true); try { await onSubmit(new FormData(e.currentTarget)); } finally { setSaving(false); } };
  return <Modal title={editing ? 'Editar movimentação' : copyFrom ? 'Copiar movimentação' : 'Nova movimentação'} onClose={onClose}><form className="form-grid" onSubmit={onFormSubmit}>
    <Field label="Tipo"><select name="type" value={type} onChange={(e) => { const next = e.target.value as 'income' | 'expense'; setType(next); if (next === 'income' && mode === 'card-credit') setMode('pix'); }}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field>
    <Field label="Descrição" wide><input name="description" required defaultValue={source?.description}/></Field>
    <Field label="Valor total da conta (R$)"><MoneyInput name="amount" required value={amount} onChange={setAmount}/><small className="subline">Use fórmulas como =35,90/5 ou 40*3. Aceita +, −, ×, ÷ e parênteses; o resultado é calculado ao sair do campo.</small></Field>
    <Field label={mode === 'card-credit' ? 'Data da compra' : 'Data'}><input name="date" type="date" required value={purchaseDate} onChange={(e) => { setPurchaseDate(e.target.value); setFirstDueMonth(addMonths(e.target.value.slice(0, 7), 1)); }}/></Field>
    <Field label="Categoria"><select name="categoryId" defaultValue={source?.categoryId ?? ''}><option value="">Sem categoria</option>{data.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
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
    {mode === 'reserve-plans' && <><input type="hidden" name="reserveId" value={data.reserves.find((reserve) => reserve.name.trim().toLocaleLowerCase('pt-BR') === 'planos' && !reserve.closed)?.id ?? ''}/><div className="form-footnote"><PiggyBank size={15}/> O valor será retirado diretamente da caixinha Planos. O saldo disponível será validado ao salvar.</div></>}
    <Field label="Observações" wide><textarea name="notes" rows={2} defaultValue={source?.notes}/></Field>
    {mode !== 'card-credit' && <div className="form-footnote"><ShieldCheck size={15}/> Para compras no crédito, selecione essa forma de pagamento para registrar cartão, quantidade de parcelas e primeira fatura.</div>}
    <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={saving || (mode === 'card-credit' && !data.cards.length)}>{saving ? 'Salvando…' : editing ? 'Salvar alterações' : copyFrom ? 'Salvar cópia' : 'Salvar movimentação'}</Button></div>
  </form></Modal>;
}
