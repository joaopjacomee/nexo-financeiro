import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { db, initializeDatabase } from '../lib/db';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import { calculatePersonalExpenseShareCents, isExpenseInAccountingPeriod, isMonthInAccountingPeriod, isTransactionVisibleByDate, shouldHideDebtorInstallmentFromExpenses, shouldHideDebtorPurchaseFromMovements } from '../lib/calculations';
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
import { Button, Field, Modal, MoneyInput, MonthSelector, PageHeading, Panel, PanelHeader, StatCard, TableEmpty } from "../components/ui";
import { suggestFirstInvoiceMonth } from "../lib/month";

export function CardsPage({ data, showValues, act, revision, onOpenCardPurchases, privateSectionsUnlocked = false }: CommonProps & { onOpenCardPurchases: (cardId: string) => void }) {
  const [metrics, setMetrics] = useState<Awaited<ReturnType<typeof getCardMetrics>>>([]);
  const [modal, setModal] = useState<'card' | 'purchase' | null>(null);
  const [editingCard, setEditingCard] = useState<Card | null>(null);
  useEffect(() => { getCardMetrics().then(setMetrics); }, [revision]);
  return <><PageHeading eyebrow="CRÉDITO" title="Seus cartões" description="Limites, utilização e compras de crédito centralizados em um só lugar." action={<div className="inline-actions"><Button variant="secondary" onClick={() => setModal('purchase')}><Plus size={16}/> Nova compra</Button><Button onClick={() => { setEditingCard(null); setModal('card'); }}><CreditCard size={16}/> Adicionar cartão</Button></div>}/><div className="cards-overview-grid">{metrics.map(({ card, usedCents, availableCents, nextInvoiceCents }) => <div className="credit-card-visual" style={{ background: `linear-gradient(125deg, ${card.color}, #3b176c)` }} key={card.id} role="button" tabIndex={0} aria-label={`Ver compras de ${card.name}`} onClick={() => onOpenCardPurchases(card.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpenCardPurchases(card.id); } }}><div className="credit-card-line"><span>NEXO</span><span>••••</span></div><div className="credit-chip"><span/></div><div className="credit-name"><small>{card.institution}</small><strong>{card.name}</strong></div><div className="credit-card-footer"><div><small>DISPONÍVEL</small><strong>{showValues ? money(availableCents) : '••••••'}</strong></div><div><small>FATURA DO MÊS</small><strong>{showValues ? money(nextInvoiceCents) : '••••'}</strong></div></div><div className="card-limit-line"><div style={{ width: `${card.limitCents ? Math.min(100, usedCents / card.limitCents * 100) : 0}%` }}/></div><div className="credit-details"><span>Limite total {showValues ? money(card.limitCents) : '••••'}</span><span>Utilizado {showValues ? money(usedCents) : '••••'}</span></div></div>)}</div><Panel><PanelHeader title="Cartões cadastrados" subtitle="O limite utilizado considera parcelas ainda não liberadas pelo pagamento da fatura."/><div className="table-scroll"><table><thead><tr><th>CARTÃO</th><th>INSTITUIÇÃO</th><th>TIPO</th><th>FECHAMENTO</th><th>VENCIMENTO</th><th>LIMITE</th><th>DISPONÍVEL</th><th></th></tr></thead><tbody>{metrics.map(({ card, usedCents, availableCents }) => <tr key={card.id}><td><button className="invoice-card-name-link" onClick={() => onOpenCardPurchases(card.id)}>{card.name}</button></td><td>{card.institution}</td><td><span className="status-pill status-received">Crédito</span></td><td>Dia {card.closingDay}</td><td>Dia {card.dueDay}</td><td>{showValues ? money(card.limitCents) : '••••'}</td><td className="positive">{showValues ? money(availableCents) : '••••'}</td><td><div className="row-actions"><Button size="small" variant="secondary" onClick={() => { setEditingCard(card); setModal('card'); }}>Editar</Button><button className="icon-button mini danger-icon" title="Excluir cartão e compras vinculadas" onClick={() => { void act(() => deleteCard(card.id), 'Cartão e compras vinculadas removidos.'); }}><Trash2 size={14}/></button></div></td></tr>)}</tbody></table>{!metrics.length && <TableEmpty text="Cadastre seu primeiro cartão para acompanhar o limite."/>}</div></Panel>{modal === 'card' && <CardModal data={data} editing={editingCard} onClose={() => { setModal(null); setEditingCard(null); }} act={act}/>}{modal === 'purchase' && <PurchaseModal data={data} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => setModal(null)} act={act}/>}</>;
}

export function CardModal({ data, editing, onClose, act }: { data: Snapshot; editing: Card | null; onClose: () => void; act: CommonProps['act'] }) {
  const [form, setForm] = useState({ name: editing?.name ?? '', institution: editing?.institution ?? data.accounts.find((a) => a.type !== 'cash' && a.institution !== 'Dinheiro')?.institution ?? 'Inter', brand: editing?.brand ?? 'Visa', limit: fromCents(editing?.limitCents ?? 0), closingDay: String(editing?.closingDay ?? 1), dueDay: String(editing?.dueDay ?? 10), color: editing?.color ?? '#6d28d9' });
  const submit = () => act(() => saveCard({ id: editing?.id, name: form.name, institution: form.institution, brand: form.brand, kind: 'credit', limitCents: toCents(form.limit), closingDay: Number(form.closingDay), dueDay: Number(form.dueDay), color: form.color }), editing ? 'Cartão atualizado.' : 'Cartão cadastrado.').then((ok) => { if (ok) onClose(); });
  return <Modal title={editing ? 'Editar cartão' : 'Adicionar cartão'} onClose={onClose}><div className="form-grid"><Field label="Nome do cartão"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Cartão Inter"/></Field><Field label="Instituição"><select value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })}>{data.accounts.filter((a) => a.type !== 'cash' && a.institution !== 'Dinheiro').map((a) => <option key={a.id} value={a.institution}>{a.institution}</option>)}{!data.accounts.some((a) => a.type !== 'cash' && a.institution !== 'Dinheiro') && <option>Outra</option>}</select></Field><Field label="Tipo do cartão"><select value="credit" disabled><option value="credit">Crédito</option></select></Field><Field label="Bandeira"><select value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })}><option>Visa</option><option>Mastercard</option><option>Elo</option><option>American Express</option><option>Não informada</option></select></Field><Field label="Limite total (R$)"><MoneyInput value={form.limit} onChange={(limit) => setForm({ ...form, limit })}/></Field><Field label="Dia de fechamento"><input type="number" min="1" max="31" value={form.closingDay} onChange={(e) => setForm({ ...form, closingDay: e.target.value })}/></Field><Field label="Dia de vencimento"><input type="number" min="1" max="31" value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: e.target.value })}/></Field><Field label="Cor de identificação"><input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })}/></Field><div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit}>Salvar cartão</Button></div></div></Modal>;
}

export function PurchaseModal({ data, onClose, act, initialPurchase = null, privateSectionsUnlocked = false }: { data: Snapshot; onClose: () => void; act: CommonProps['act']; initialPurchase?: Purchase | null; privateSectionsUnlocked?: boolean }) {
  const initialCard = data.cards.find((card) => card.id === initialPurchase?.cardId) ?? data.cards[0];
  const [form, setForm] = useState({
    description: initialPurchase?.description ?? '', total: initialPurchase ? fromCents(initialPurchase.totalCents) : '', cardId: initialPurchase?.cardId ?? data.cards[0]?.id ?? '', categoryId: initialPurchase?.categoryId ?? '',
    expenseClass: (initialPurchase?.expenseClass ?? 'Essencial') as NonNullable<Transaction['expenseClass']>,
    purchaseDate: today(), firstDueMonth: suggestFirstInvoiceMonth(today(), initialCard),
    installmentsCount: String(initialPurchase?.installmentsCount ?? 1), notes: initialPurchase?.notes ?? '', tags: initialPurchase?.tags?.join(', ') ?? '',
  });
  const [linkedDebts, setLinkedDebts] = useState<DebtLinkDraft[]>(initialPurchase
    ? data.debtors.filter((item) => item.sharedPurchaseId === initialPurchase.id).map((item) => ({ person: item.person, amount: fromCents(item.originalCents) }))
    : []);
  const knownPeople = Array.from(new Set(data.debtors.map((item) => item.person.trim()).filter(Boolean)));
  const submit = () => {
    const sharedWith = linkedDebts
      .filter((item) => item.person.trim() || item.amount.trim())
      .map((item) => ({ person: item.person, amountCents: toCents(item.amount) }));
    const success = sharedWith.length
      ? 'Compra registrada e ' + sharedWith.length + ' vínculo(s) de dívida criado(s).'
      : 'Compra e parcelas registradas.';
    return act(() => createCardPurchase({
      ...form, totalCents: toCents(form.total), installmentsCount: Number(form.installmentsCount),
      categoryId: form.categoryId || undefined, sharedWith, tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    }), success).then((ok) => { if (ok) onClose(); });
  };
  return <Modal title={initialPurchase ? 'Copiar compra no crédito' : 'Registrar compra no crédito'} onClose={onClose}>
    <div className="form-grid">
      <Field label="Descrição" wide><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></Field>
      <Field label="Valor total (R$)"><MoneyInput value={form.total} onChange={(total) => setForm({ ...form, total })}/></Field>
      <Field label="Cartão"><select value={form.cardId} onChange={(e) => { const cardId = e.target.value; setForm({ ...form, cardId, firstDueMonth: suggestFirstInvoiceMonth(form.purchaseDate, data.cards.find((card) => card.id === cardId)) }); }}>{data.cards.map((card) => <option key={card.id} value={card.id}>{card.name} · {card.institution}</option>)}</select></Field>
      <Field label="Quantidade de parcelas"><input type="number" min="1" max="240" value={form.installmentsCount} onChange={(e) => setForm({ ...form, installmentsCount: e.target.value })}/></Field>
      <Field label="Data da compra"><input type="date" value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value, firstDueMonth: suggestFirstInvoiceMonth(e.target.value, data.cards.find((card) => card.id === form.cardId)) })}/></Field>
      <Field label="Mês da primeira fatura"><input type="month" value={form.firstDueMonth} onChange={(e) => setForm({ ...form, firstDueMonth: e.target.value })}/></Field>
      <Field label="Categoria"><select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}><option value="">Sem categoria</option>{data.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
      <Field label="Classificação"><select value={form.expenseClass} onChange={(e) => setForm({ ...form, expenseClass: e.target.value as NonNullable<Transaction['expenseClass']> })}><option value="Investimento">Investimento</option><option value="Essencial">Essencial</option><option value="Supérfluo">Supérfluo</option></select></Field>
      {privateSectionsUnlocked && <DebtLinksEditor items={linkedDebts} onChange={setLinkedDebts} knownPeople={knownPeople} listId="nexo-purchase-debt-people"/>}
      <Field label="Etiquetas (separe por vírgula)" wide><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Ex.: viagem, faculdade, lazer"/></Field>
      <Field label="Etiquetas (separe por vírgula)" wide><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Ex.: viagem, faculdade, lazer"/></Field>
      <Field label="Observações" wide><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}/></Field>
      <div className="form-footnote field-wide"><CreditCard size={15}/> A primeira fatura é sugerida pelo fechamento do cartão. Se a compra ocorreu após o fechamento, a primeira parcela vai para o mês seguinte; você ainda pode ajustar o mês manualmente.</div>
      <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit} disabled={!data.cards.length}>{initialPurchase ? 'Salvar cópia' : 'Criar parcelamento'}</Button></div>
    </div>
  </Modal>;
}

export function PurchaseEditModal({ purchase, data, act, onClose, privateSectionsUnlocked = false }: {
  purchase: Purchase; data: Snapshot; act: CommonProps['act']; onClose: () => void; privateSectionsUnlocked?: boolean;
}) {
  const linkedDebtors = data.debtors.filter((item) => item.sharedPurchaseId === purchase.id);
  const knownPeople = Array.from(new Set(data.debtors.map((item) => item.person.trim()).filter(Boolean)));
  const [form, setForm] = useState({
    description: purchase.description, total: fromCents(purchase.totalCents), cardId: purchase.cardId,
    categoryId: purchase.categoryId ?? '',
    expenseClass: (purchase.expenseClass ?? 'Essencial') as NonNullable<Transaction['expenseClass']>,
    purchaseDate: purchase.purchaseDate, firstDueMonth: purchase.firstDueMonth,
    installmentsCount: String(purchase.installmentsCount), notes: purchase.notes ?? '', tags: purchase.tags?.join(', ') ?? '',
  });
  const [linkedDebts, setLinkedDebts] = useState<DebtLinkDraft[]>(linkedDebtors.map((item) => ({
    id: item.id, person: item.person, amount: fromCents(item.originalCents),
  })));
  const [hasPayments, setHasPayments] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    db.installments.where('purchaseId').equals(purchase.id).toArray()
      .then((items) => { if (active) setHasPayments(items.some((item) => item.paidCents > 0)); });
    return () => { active = false; };
  }, [purchase.id]);
  const submit = async () => {
    setSaving(true);
    try {
      const sharedWith = linkedDebts
        .filter((item) => item.person.trim() || item.amount.trim())
        .map((item) => ({ id: item.id, person: item.person, amountCents: toCents(item.amount) }));
      const ok = await act(() => updateCardPurchase({
        id: purchase.id, description: form.description, totalCents: toCents(form.total),
        cardId: form.cardId, categoryId: form.categoryId || undefined, expenseClass: form.expenseClass,
        purchaseDate: form.purchaseDate, firstDueMonth: form.firstDueMonth,
        installmentsCount: Number(form.installmentsCount), notes: form.notes, sharedWith, tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      }), 'Parcelamento atualizado.');
      if (ok) onClose();
    } finally { setSaving(false); }
  };
  return <Modal title="Editar parcelamento" onClose={onClose}>
    <div className="form-grid">
      <Field label="Descrição" wide><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></Field>
      <Field label="Valor total (R$)"><MoneyInput value={form.total} onChange={(total) => setForm({ ...form, total })}/></Field>
      <Field label="Cartão"><select value={form.cardId} disabled={hasPayments} onChange={(e) => setForm({ ...form, cardId: e.target.value })}>{data.cards.map((card) => <option key={card.id} value={card.id}>{card.name} · {card.institution}</option>)}</select></Field>
      <Field label="Quantidade de parcelas"><input type="number" min="1" max="240" value={form.installmentsCount} disabled={hasPayments} onChange={(e) => setForm({ ...form, installmentsCount: e.target.value })}/></Field>
      <Field label="Data da compra"><input type="date" value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}/></Field>
      <Field label="Primeira fatura"><input type="month" value={form.firstDueMonth} disabled={hasPayments} onChange={(e) => setForm({ ...form, firstDueMonth: e.target.value })}/></Field>
      <Field label="Categoria"><select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}><option value="">Sem categoria</option>{data.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
      <Field label="Classificação"><select value={form.expenseClass} onChange={(e) => setForm({ ...form, expenseClass: e.target.value as NonNullable<Transaction['expenseClass']> })}><option value="Investimento">Investimento</option><option value="Essencial">Essencial</option><option value="Supérfluo">Supérfluo</option></select></Field>
      {privateSectionsUnlocked && <DebtLinksEditor items={linkedDebts} onChange={setLinkedDebts} knownPeople={knownPeople} listId="nexo-edit-purchase-debt-people"/>}
      <Field label="Observações" wide><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}/></Field>
      {hasPayments
        ? <div className="form-footnote field-wide"><ShieldCheck size={15}/> Já existe pagamento de fatura vinculado. Você ainda pode editar descrição, valor, data da compra, categoria e demais detalhes; cartão, quantidade de parcelas e primeira fatura ficam bloqueados para preservar os pagamentos.</div>
        : <div className="form-footnote field-wide"><CreditCard size={15}/> Alterar a quantidade de parcelas ou a primeira fatura atualizará o cronograma completo desta compra.</div>}
      <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={() => void submit()} disabled={saving || !data.cards.length}>{saving ? 'Salvando…' : 'Salvar alterações'}</Button></div>
    </div>
  </Modal>;
}

export function InvoicesPage({ data, month, setMonth, showValues, act, revision, selectedCardId, onSelectCard, privateSectionsUnlocked = false }: CommonProps & {
  selectedCardId: string | null;
  onSelectCard: (cardId: string | null) => void;
}) {
  const [payments, setPayments] = useState<InvoicePayment[]>([]);
  const [installments, setInstallments] = useState<Awaited<ReturnType<typeof getInstallmentsForMonth>>>([]);
  const [modal, setModal] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      db.invoicePayments.where('month').equals(month).toArray(),
      getInstallmentsForMonth(month),
    ]).then(([rows, monthInstallments]) => {
      if (!active) return;
      setPayments(rows);
      setInstallments(monthInstallments);
    });
    return () => { active = false; };
  }, [month, revision]);

  const visibleCards = data.cards.filter((card) => !selectedCardId || card.id === selectedCardId);
  const grouped = visibleCards.map((card) => {
    const rows = installments.filter((item) => item.cardId === card.id);
    return { card, total: rows.reduce((sum, item) => sum + item.amountCents, 0), paid: rows.reduce((sum, item) => sum + item.paidCents, 0) };
  });
  const purchaseById = new Map(data.purchases.map((purchase) => [purchase.id, purchase]));
  const debtorPurchaseIds = new Set(data.debtors.map((debtor) => debtor.sharedPurchaseId).filter((id): id is string => Boolean(id)));
  const isDebtorInstallment = (item: Installment) => {
    const purchase = purchaseById.get(item.purchaseId);
    return Boolean(purchase?.isDebtorCredit || purchase?.isFamilyDebt || debtorPurchaseIds.has(item.purchaseId));
  };
  const visibleInstallments = installments.filter((item) => !selectedCardId || item.cardId === selectedCardId);
  const isFullyDebtorOwned = (purchase: Purchase | undefined) => {
    if (!purchase) return false;
    if (purchase.isDebtorCredit || purchase.isFamilyDebt) return true;
    const debtorTotal = data.debtors
      .filter((debtor) => debtor.sharedPurchaseId === purchase.id)
      .reduce((sum, debtor) => sum + debtor.originalCents, 0);
    return calculatePersonalExpenseShareCents(purchase.totalCents, [debtorTotal]) <= 0;
  };
  const ownInstallments = privateSectionsUnlocked
    ? visibleInstallments.filter((item) => !isDebtorInstallment(item))
    : visibleInstallments.filter((item) => !isFullyDebtorOwned(purchaseById.get(item.purchaseId)));
  const debtInstallments = privateSectionsUnlocked ? visibleInstallments.filter(isDebtorInstallment) : [];
  const renderInstallmentRows = (rows: Installment[]) => rows.map((item) => {
    const purchase = purchaseById.get(item.purchaseId);
    const linkedPeople = privateSectionsUnlocked ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === item.purchaseId).map((debtor) => debtor.person) : [];
    const status = item.paidCents >= item.amountCents ? 'Paga' : item.paidCents > 0 ? 'Parcial' : 'Em aberto';
    return <tr key={item.id}>
      <td><strong>{purchase?.description ?? 'Compra no crédito'}</strong>{linkedPeople.length > 0 && <small className="subline">Devedores: {linkedPeople.join(', ')}</small>}{privateSectionsUnlocked && purchase?.isFamilyDebt && !linkedPeople.length && <small className="subline">Família</small>}</td>
      <td>{item.number}/{item.count}</td>
      <td>{purchase ? dateBR(purchase.purchaseDate) : '—'}</td>
      <td>{showValues ? money(purchase?.totalCents ?? item.amountCents) : '••••'}</td>
      <td>{showValues ? money(item.amountCents) : '••••'}</td>
      <td><span className={`status-pill ${status === 'Paga' ? 'status-received' : 'status-pending'}`}>{status}</span></td>
    </tr>;
  });
  const paymentsForCard = payments.filter((payment) => !selectedCardId || payment.cardId === selectedCardId);

  return <>
    <PageHeading eyebrow="FATURAS" title={selectedCardId ? 'Compras da fatura' : 'Acompanhe e pague suas faturas'} description={privateSectionsUnlocked ? "Consulte as compras que formam cada fatura, separe suas parcelas e as dívidas e registre pagamentos." : "Consulte as compras que formam cada fatura e registre pagamentos."} action={<div className="inline-actions"><MonthSelector month={month} setMonth={setMonth}/><Button onClick={() => setModal(true)}><Plus size={16}/> Registrar pagamento</Button></div>}/>
    <div className="invoice-filter-row">
      <div><strong>Cartão selecionado</strong><small>{monthBR(month)} · {visibleInstallments.length} parcela(s) na fatura</small></div>
      <select aria-label="Filtrar faturas por cartão" value={selectedCardId ?? 'all'} onChange={(event) => onSelectCard(event.target.value === 'all' ? null : event.target.value)}>
        <option value="all">Todos os cartões</option>
        {data.cards.map((card) => <option key={card.id} value={card.id}>{card.name}</option>)}
      </select>
    </div>
    <div className="invoice-cards">{grouped.map(({ card, total, paid }) => <Panel key={card.id} className="invoice-card">
      <div className="invoice-card-head"><div className="bank-icon"><CreditCard size={17}/></div><div><strong>{card.name}</strong><small>{card.institution}</small></div></div>
      <div className="invoice-total"><span>Fatura do período</span><strong>{showValues ? money(total) : '••••••'}</strong></div>
      <div className="progress-track"><i style={{ width: `${total ? Math.min(100, paid / total * 100) : 0}%` }}/></div>
      <div className="invoice-foot"><span>Alocado como pago</span><strong>{showValues ? money(paid) : '••••'}</strong></div>
      <div className="invoice-foot"><span>Em aberto</span><strong>{showValues ? money(Math.max(0, total - paid)) : '••••'}</strong></div>
      <button className="link-button invoice-view-purchases" onClick={() => onSelectCard(card.id)}>Ver compras desta fatura <ArrowRight size={13}/></button>
    </Panel>)}</div>
    <Panel className="invoice-purchases-panel">
      <PanelHeader title="Compras desta fatura" subtitle="Cada linha representa uma parcela que compõe o mês selecionado."/>
      <div className="invoice-installment-grid">
        <section className="invoice-purchase-group">
          <div className="invoice-purchase-heading"><h3>{privateSectionsUnlocked ? "Minhas parcelas" : "Compras"}</h3><span>{ownInstallments.length} item(ns)</span></div>
          <div className="table-scroll"><table><thead><tr><th>COMPRA</th><th>PARCELA</th><th>DATA DA COMPRA</th><th>VALOR TOTAL</th><th>VALOR NA FATURA</th><th>STATUS</th></tr></thead><tbody>{renderInstallmentRows(ownInstallments)}</tbody></table>{!ownInstallments.length && <TableEmpty text="Nenhuma parcela própria nesta fatura."/>}</div>
        </section>
        {privateSectionsUnlocked && (
<section className="invoice-purchase-group">
                  <div className="invoice-purchase-heading"><h3>Parcelas de dívidas</h3><span>{debtInstallments.length} item(ns)</span></div>
                  <div className="table-scroll"><table><thead><tr><th>COMPRA / DÍVIDA</th><th>PARCELA</th><th>DATA DA COMPRA</th><th>VALOR TOTAL</th><th>VALOR NA FATURA</th><th>STATUS</th></tr></thead><tbody>{renderInstallmentRows(debtInstallments)}</tbody></table>{!debtInstallments.length && <TableEmpty text="Nenhuma parcela de dívida nesta fatura."/>}</div>
                </section>
        )}
      </div>
    </Panel>
    <Panel><PanelHeader title="Pagamentos registrados" subtitle="Histórico de pagamentos da fatura selecionada."/><div className="table-scroll"><table><thead><tr><th>CARTÃO</th><th>CONTA DE PAGAMENTO</th><th>DATA</th><th>VALOR PAGO</th><th></th></tr></thead><tbody>{paymentsForCard.map((payment) => <tr key={payment.id}><td>{data.cards.find((card) => card.id === payment.cardId)?.name ?? '—'}</td><td>{data.accounts.find((account) => account.id === payment.accountId)?.name ?? '—'}</td><td>{dateBR(payment.date)}</td><td className="negative">{showValues ? money(payment.amountCents) : '••••'}</td><td><button className="icon-button mini danger-icon" title="Excluir pagamento e reabrir parcelas" onClick={() => { void act(() => deleteInvoicePayment(payment.id), 'Pagamento removido e parcelas reabertas.'); }}><Trash2 size={14}/></button></td></tr>)}</tbody></table>{!paymentsForCard.length && <TableEmpty text="Nenhum pagamento registrado neste cartão e mês."/>}</div></Panel>
    {modal && <InvoicePaymentModal data={data} month={month} onClose={() => setModal(false)} act={act}/>}
  </>;
}

export function InvoicePaymentModal({ data, month, onClose, act }: { data: Snapshot; month: string; onClose: () => void; act: CommonProps['act'] }) {
  const [form, setForm] = useState({ cardId: data.cards[0]?.id ?? '', accountId: data.accounts[0]?.id ?? '', amount: '', date: today() });
  const submit = () => act(() => payInvoice({ ...form, month, amountCents: toCents(form.amount) }), 'Pagamento registrado. A conta foi debitada e o limite liberado conforme as parcelas pagas.').then((ok) => { if (ok) onClose(); });
  return <Modal title="Pagar fatura" onClose={onClose}><div className="form-grid"><Field label="Cartão"><select value={form.cardId} onChange={(e) => setForm({ ...form, cardId: e.target.value })}>{data.cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="Conta para pagamento"><select value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field><Field label="Valor pago (R$)"><MoneyInput value={form.amount} onChange={(amount) => setForm({ ...form, amount })}/></Field><Field label="Data do pagamento"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}/></Field><div className="form-footnote"><ShieldCheck size={15}/> O pagamento será distribuído às parcelas em aberto até {monthBR(month)}. Ele não será lançado como despesa novamente.</div><div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit}>Confirmar pagamento</Button></div></div></Modal>;
}

export function InstallmentsPage({ data, month, setMonth, showValues, revision, act, privateSectionsUnlocked = false }: CommonProps) {
  const [items, setItems] = useState<Installment[]>([]);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [filter, setFilter] = useState('active');
  const [ownershipFilter, setOwnershipFilter] = useState<'mine' | 'debtors'>('mine');
  useEffect(() => { db.installments.toArray().then(setItems); }, [revision]);
  const purchases = new Map(data.purchases.map((purchase) => [purchase.id, purchase]));
  const eligibleItems = items.filter((item) => (purchases.get(item.purchaseId)?.installmentsCount ?? item.count) > 1 && isMonthInAccountingPeriod(item.dueMonth));
  const isDebtorInstallment = (item: Installment) => {
    const purchase = purchases.get(item.purchaseId);
    return Boolean(purchase?.isDebtorCredit || purchase?.isFamilyDebt
      || data.debtors.some((debtor) => debtor.sharedPurchaseId === item.purchaseId));
  };
  const isFullyDebtorOwned = (purchase: Purchase | undefined) => {
    if (!purchase) return false;
    if (purchase.isDebtorCredit || purchase.isFamilyDebt) return true;
    const debtorTotal = data.debtors
      .filter((debtor) => debtor.sharedPurchaseId === purchase.id)
      .reduce((sum, debtor) => sum + debtor.originalCents, 0);
    return calculatePersonalExpenseShareCents(purchase.totalCents, [debtorTotal]) <= 0;
  };
  const ownershipItems = privateSectionsUnlocked
    ? eligibleItems.filter((item) => ownershipFilter === 'debtors' ? isDebtorInstallment(item) : !isDebtorInstallment(item))
    : eligibleItems.filter((item) => !isFullyDebtorOwned(purchases.get(item.purchaseId)));
  const filtered = ownershipItems.filter((item) => item.dueMonth === month && (filter === 'all' || (filter === 'active' ? item.paidCents < item.amountCents : item.paidCents >= item.amountCents))).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const unpaidTotal = filtered.reduce((sum, item) => sum + item.amountCents - item.paidCents, 0);
  return <><PageHeading eyebrow="COMPROMISSOS FUTUROS" title="Parcelamentos" description="Cada compra aparece no mês da parcela, com a data original da compra e o número da parcela atualizado." action={<div className="inline-actions"><MonthSelector month={month} setMonth={setMonth}/><span className="subtle-tag">{filtered.length} PARCELAS NO MÊS</span></div>}/><div className="stat-grid stat-grid-three"><StatCard label="Parcelas no mês" value={String(filtered.length)} icon={CalendarDays}/><StatCard label="Valor restante no mês" value={money(unpaidTotal)} icon={Wallet} hidden={!showValues}/><StatCard label="Parcelamentos ativos" value={String(new Set(ownershipItems.filter((item) => item.paidCents < item.amountCents).map((item) => item.purchaseId)).size)} icon={CreditCard}/></div><Panel><div className="filter-toolbar"><div><h3>Compras parceladas</h3><p className="panel-subtitle">A compra se repete nos meses seguintes até completar todas as parcelas.</p></div><div className="inline-actions">{privateSectionsUnlocked && <><Button size="small" variant={ownershipFilter === 'mine' ? undefined : 'secondary'} onClick={() => setOwnershipFilter('mine')}>Minhas parcelas</Button><Button size="small" variant={ownershipFilter === 'debtors' ? undefined : 'secondary'} onClick={() => setOwnershipFilter('debtors')}>Parcelas de devedores</Button></>}<select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="active">Ativos</option><option value="done">Concluídos</option><option value="all">Todos</option></select></div></div><div className="table-scroll"><table><thead><tr><th>COMPRA</th><th>CARTÃO</th><th>PARCELAS</th><th>DATA DA COMPRA</th><th>VENCIMENTO</th><th>VALOR</th><th>STATUS</th><th></th></tr></thead><tbody>{filtered.map((item) => { const purchase = purchases.get(item.purchaseId); const linkedPeople = privateSectionsUnlocked ? data.debtors.filter((debtor) => debtor.sharedPurchaseId === item.purchaseId) : []; return <tr key={item.id}><td><strong>{purchase?.description ?? 'Compra removida'}</strong>{linkedPeople.length > 0 && <small className="subline">Dividida com {linkedPeople.map((debtor) => debtor.person).join(', ')}</small>}{privateSectionsUnlocked && purchase?.isFamilyDebt && !linkedPeople.length && <small className="subline">Família</small>}<small className="subline">Total: {showValues ? money(purchase?.totalCents ?? 0) : '••••'}</small></td><td>{data.cards.find((card) => card.id === item.cardId)?.name ?? '—'}</td><td>{item.number}/{item.count}</td><td>{purchase ? dateBR(purchase.purchaseDate) : '—'}</td><td>{dateBR(item.dueDate)}</td><td>{showValues ? money(item.amountCents) : '••••'}</td><td><span className={`status-pill ${item.paidCents >= item.amountCents ? 'status-received' : 'status-pending'}`}>{item.paidCents >= item.amountCents ? 'Paga' : item.paidCents > 0 ? 'Parcial' : 'Em aberto'}</span></td><td><div className="row-actions">{purchase && <button className="icon-button mini" title="Editar parcelamento completo" aria-label="Editar parcelamento completo" onClick={() => setEditingPurchase(purchase)}><Pencil size={14}/></button>}<button className="icon-button mini danger-icon" title="Excluir compra e todas as parcelas" onClick={() => { void act(() => deletePurchase(item.purchaseId), 'Compra e parcelas excluídas.'); }}><Trash2 size={14}/></button></div></td></tr>; })}</tbody></table>{!filtered.length && <TableEmpty text="Nenhuma parcela para este mês e filtro."/>}</div></Panel>{editingPurchase && <PurchaseEditModal purchase={editingPurchase} data={data} act={act} privateSectionsUnlocked={privateSectionsUnlocked} onClose={() => setEditingPurchase(null)}/>}</>;
}
