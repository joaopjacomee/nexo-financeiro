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
import {
  getAccountBalances, getCardMetrics, getCategorySpend, getDebtorMetrics, getInstallmentsForMonth,
  getMonthSummary, getPatrimony, getReserveBalances,
} from '../lib/finance';
import {
  clearTestData, createCardPurchase, createDebtor, createTransfer, createWishlistPurchase, decryptBackup,
  deleteAccount, deleteCard, deleteCategory, deleteDebtor, deleteDebtorPayment, deleteInvoicePayment,
  deletePurchase, deleteReserve, deleteReserveMovement, deleteTransaction, deleteTransfer, deleteWishlistPurchase, editReserveMovement, encryptBackup, exportBackup, moveReserve, saveReserveClosing,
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
import { Button, EmptyState, Field, Modal, MoneyInput, PageHeading, Panel, PanelHeader, StatCard, TableEmpty } from "../components/ui";

export function ReservesPage({ data, showValues, revision, act }: CommonProps) {
  const [balances, setBalances] = useState<Awaited<ReturnType<typeof getReserveBalances>>>([]);
  const [movements, setMovements] = useState<ReserveMovement[]>([]);
  const [closings, setClosings] = useState<ReserveClosing[]>([]);
  const [modal, setModal] = useState<'new' | { id: string; type: 'deposit' | 'withdrawal' | 'edit' | 'closing' | 'movement-edit' } | null>(null);
  useEffect(() => {
    Promise.all([
      getReserveBalances(),
      db.reserveMovements.orderBy('date').reverse().toArray(),
      db.reserveClosings.orderBy('month').reverse().toArray(),
    ]).then(([b, m, c]) => { setBalances(b); setMovements(m); setClosings(c); });
  }, [revision]);
  const total = balances.reduce((sum, item) => sum + item.balanceCents, 0);
  return <>
    <PageHeading eyebrow="OBJETIVOS FINANCEIROS" title="Minhas caixinhas" description="Separe dinheiro por objetivo, configure a taxa anual e confira o saldo real no fechamento de cada mês." action={<Button onClick={() => setModal('new')}><Plus size={16}/> Nova caixinha</Button>}/>
    <div className="stat-grid stat-grid-three"><StatCard label="Total nas caixinhas" value={money(total)} icon={PiggyBank} tone="lavender" hidden={!showValues}/><StatCard label="Objetivos ativos" value={String(balances.filter((item) => !item.reserve.closed).length)} icon={Target}/><StatCard label="Metas cadastradas" value={money(balances.reduce((sum, item) => sum + item.reserve.targetCents, 0))} icon={Goal} hidden={!showValues}/></div>
    <div className="reserve-grid">
      {balances.map(({ reserve, balanceCents }) => {
        const percent = reserve.targetCents ? Math.min(100, balanceCents / reserve.targetCents * 100) : 0;
        const missing = Math.max(0, reserve.targetCents - balanceCents);
        const latestClosing = closings.filter((item) => item.reserveId === reserve.id).sort((a, b) => b.month.localeCompare(a.month))[0];
        return <Panel className="reserve-card" key={reserve.id}>
          <div className="reserve-card-top"><div className="reserve-icon"><PiggyBank size={19}/></div><span className={`status-pill ${percent >= 100 ? 'status-received' : 'status-pending'}`}>{percent >= 100 ? 'Meta atingida' : reserve.closed ? 'Concluída' : 'Em andamento'}</span></div>
          <h3>{reserve.name}</h3><div className="reserve-amount"><strong>{showValues ? money(balanceCents) : '••••••'}</strong><span>de {showValues ? money(reserve.targetCents) : '••••'}</span></div>
          <div className="progress-track tall"><i style={{ width: `${percent}%` }}/></div>
          <div className="reserve-progress-text"><span>{Math.round(percent)}% concluído</span><span>{showValues ? `${money(missing)} faltando` : '••••'}</span></div>
          <div className="reserve-yield-label">Rendimento anual: <strong>{(reserve.annualYieldPercent ?? 0).toFixed(2).replace('.', ',')}%</strong></div>
          <div className="reserve-actions"><Button size="small" onClick={() => setModal({ id: reserve.id, type: 'deposit' })}><Plus size={14}/> Adicionar</Button><Button size="small" variant="secondary" onClick={() => setModal({ id: reserve.id, type: 'withdrawal' })}>Retirar</Button><Button size="small" variant="secondary" onClick={() => setModal({ id: reserve.id, type: 'closing' })}>Fechar mês</Button><Button size="small" variant="secondary" onClick={() => setModal({ id: reserve.id, type: 'edit' })}>Editar</Button><Button size="small" variant="danger" onClick={() => { void act(() => deleteReserve(reserve.id), 'Caixinha removida.'); }}><Trash2 size={14}/> Excluir</Button></div>
          {latestClosing && <small className="reserve-deadline">Último fechamento: {monthBR(latestClosing.month)} · Real: {showValues ? money(latestClosing.actualBalanceCents) : '••••'}</small>}
          {reserve.targetDate && <small className="reserve-deadline">Prazo: {dateBR(reserve.targetDate)}</small>}
        </Panel>;
      })}
      {!balances.length && <Panel><EmptyState icon={PiggyBank} title="Crie sua primeira caixinha" text="Defina um objetivo, uma taxa anual e acompanhe o saldo crescer." action={<Button onClick={() => setModal('new')}><Plus size={16}/> Nova caixinha</Button>}/></Panel>}
    </div>
    <Panel><PanelHeader title="Fechamentos mensais" subtitle="Compare a estimativa do NEXO com o saldo real informado. O ajuste fica registrado e passa a compor o saldo da caixinha."/><div className="table-scroll"><table><thead><tr><th>CAIXINHA</th><th>MÊS</th><th>ESTIMATIVA</th><th>VALOR REAL</th><th>DIFERENÇA</th></tr></thead><tbody>{closings.map((closing) => <tr key={closing.id}><td>{data.reserves.find((reserve) => reserve.id === closing.reserveId)?.name ?? '—'}</td><td>{monthBR(closing.month)}</td><td>{showValues ? money(closing.estimatedBalanceCents) : '••••'}</td><td><strong>{showValues ? money(closing.actualBalanceCents) : '••••'}</strong></td><td className={closing.differenceCents < 0 ? 'negative' : 'positive'}>{showValues ? money(closing.differenceCents) : '••••'}</td></tr>)}</tbody></table>{!closings.length && <TableEmpty text="Nenhum fechamento mensal registrado."/>}</div></Panel>
    <Panel><PanelHeader title="Movimentações das caixinhas" subtitle="Depósitos, retiradas, rendimentos diários e ajustes de fechamento."/><div className="table-scroll"><table><thead><tr><th>CAIXINHA</th><th>TIPO</th><th>DATA</th><th>ORIGEM / DESTINO</th><th>OBSERVAÇÕES</th><th>VALOR</th><th></th></tr></thead><tbody>{movements.map((move) => <tr key={move.id}><td>{data.reserves.find((reserve) => reserve.id === move.reserveId)?.name ?? '—'}</td><td>{move.type === 'deposit' ? 'Depósito' : move.type === 'withdrawal' ? 'Retirada' : move.type === 'adjustment' ? 'Ajuste de fechamento' : 'Rendimento'}</td><td>{dateBR(move.date)}</td><td>{move.sourceName ?? move.destinationName ?? '—'}</td><td>{move.notes ?? '—'}</td><td className={move.type === 'withdrawal' || (move.type === 'adjustment' && move.amountCents < 0) ? 'negative' : 'positive'}>{showValues ? money(move.amountCents) : '••••'}</td><td><div className="inline-actions">{(move.type === 'deposit' || (move.type === 'withdrawal' && !move.linkedTransactionId)) && <button className="icon-button mini" title={move.type === 'deposit' ? 'Editar aporte' : 'Editar retirada'} onClick={() => setModal({ id: move.id, type: 'movement-edit' })}><Pencil size={14}/></button>}{move.type !== 'adjustment' && <button className="icon-button mini danger-icon" title="Excluir movimentação" onClick={() => { void act(() => deleteReserveMovement(move.id), 'Movimentação excluída.'); }}><Trash2 size={14}/></button>}</div></td></tr>)}</tbody></table>{!movements.length && <TableEmpty text="Nenhuma movimentação de caixinha registrada."/>}</div></Panel>
    <div className="info-note"><Activity size={17}/><span>O NEXO calcula rendimento composto somente em dias úteis do calendário bancário nacional, considerando fins de semana e feriados bancários. Ao fechar um mês, informe o saldo real: ele será salvo como saldo de referência, a diferença ficará registrada e os rendimentos posteriores serão recalculados a partir dele. Feriados estaduais e municipais podem variar e não estão incluídos.</span></div>
    {modal === 'new' && <ReserveModal editing={null} onClose={() => setModal(null)} act={act}/>}
    {modal && typeof modal === 'object' && modal.type === 'edit' && <ReserveModal editing={balances.find((item) => item.reserve.id === modal.id)?.reserve ?? null} onClose={() => setModal(null)} act={act}/>}
    {modal && typeof modal === 'object' && (modal.type === 'deposit' || modal.type === 'withdrawal') && <ReserveMovementModal reserveId={modal.id} type={modal.type} data={data} onClose={() => setModal(null)} act={act}/>}
    {modal && typeof modal === 'object' && modal.type === 'movement-edit' && (() => { const movement = movements.find((item) => item.id === modal.id); return movement && (movement.type === 'deposit' || (movement.type === 'withdrawal' && !movement.linkedTransactionId)) ? <ReserveMovementModal reserveId={movement.reserveId} type={movement.type} movement={movement} data={data} onClose={() => setModal(null)} act={act}/> : null; })()}
    {modal && typeof modal === 'object' && modal.type === 'closing' && <ReserveClosingModal reserveId={modal.id} reserveName={balances.find((item) => item.reserve.id === modal.id)?.reserve.name ?? 'Caixinha'} movements={movements} closings={closings} onClose={() => setModal(null)} act={act}/>}
  </>;
}

export function ReserveModal({ editing, onClose, act }: { editing: Reserve | null; onClose: () => void; act: CommonProps['act'] }) {
  const [form, setForm] = useState({ name: editing?.name ?? '', target: fromCents(editing?.targetCents ?? 0), date: editing?.targetDate ?? '', notes: editing?.notes ?? '', annualYieldPercent: String(editing?.annualYieldPercent ?? 14.33) });
  const submit = () => act(() => saveReserve({ id: editing?.id, name: form.name, targetCents: toCents(form.target), targetDate: form.date || undefined, notes: form.notes, closed: editing?.closed ?? false, annualYieldPercent: Number(form.annualYieldPercent) }), editing ? 'Caixinha atualizada.' : 'Caixinha criada.').then((ok) => { if (ok) onClose(); });
  return <Modal title={editing ? 'Editar caixinha' : 'Criar caixinha'} onClose={onClose}><div className="form-grid">
    <Field label="Nome do objetivo"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Viagem"/></Field>
    <Field label="Meta (R$)"><MoneyInput value={form.target} onChange={(target) => setForm({ ...form, target })}/></Field>
    <Field label="Rendimento anual (%)"><input type="number" min="0" max="100" step="0.01" value={form.annualYieldPercent} onChange={(e) => setForm({ ...form, annualYieldPercent: e.target.value })}/></Field>
    <Field label="Prazo desejado"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}/></Field>
    <Field label="Observações" wide><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}/></Field>
    <div className="form-footnote"><Activity size={15}/> A taxa anual é convertida em taxa diária equivalente, considerando 252 dias úteis bancários, e aplicada ao saldo acumulado da caixinha.</div>
    <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit}>{editing ? 'Salvar alterações' : 'Criar caixinha'}</Button></div>
  </div></Modal>;
}

export function previousCompletedMonth() {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function ReserveClosingModal({ reserveId, reserveName, movements, closings, onClose, act }: {
  reserveId: string;
  reserveName: string;
  movements: ReserveMovement[];
  closings: ReserveClosing[];
  onClose: () => void;
  act: CommonProps['act'];
}) {
  const [form, setForm] = useState({ month: previousCompletedMonth(), actual: '' });
  const validMonth = /^\\d{4}-(0[1-9]|1[0-2])$/.test(form.month);
  const existing = validMonth ? closings.find((item) => item.reserveId === reserveId && item.month === form.month) : undefined;
  const closingDate = validMonth ? `${form.month}-${String(daysInMonth(form.month)).padStart(2, '0')}` : '';
  const estimatedCents = !validMonth ? 0 : existing?.estimatedBalanceCents ?? movements
    .filter((move) => move.reserveId === reserveId && move.date <= closingDate)
    .reduce((sum, move) => sum + (move.type === 'withdrawal' ? -move.amountCents : move.amountCents), 0);
  const actualCents = form.actual.trim() ? toCents(form.actual) : null;
  const differenceCents = actualCents === null ? null : actualCents - estimatedCents;
  useEffect(() => {
    setForm((current) => ({
      ...current,
      actual: closings.find((item) => item.reserveId === reserveId && item.month === current.month)
        ? fromCents(closings.find((item) => item.reserveId === reserveId && item.month === current.month)!.actualBalanceCents)
        : '',
    }));
  }, [form.month, reserveId, closings]);
  const submit = () => act(
    () => saveReserveClosing({ reserveId, month: form.month, actualBalanceCents: toCents(form.actual) }),
    `Fechamento de ${monthBR(form.month)} salvo. O saldo real passou a ser a referência da caixinha.`,
  ).then((ok) => { if (ok) onClose(); });
  return <Modal title={`Fechamento mensal · ${reserveName}`} onClose={onClose}><div className="form-grid">
    <Field label="Mês de referência"><input type="month" max={previousCompletedMonth()} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })}/></Field>
    <Field label="Saldo real no último dia do mês (R$)"><MoneyInput value={form.actual} onChange={(actual) => setForm({ ...form, actual })}/></Field>
    <div className="form-footnote" style={{ gridColumn: '1 / -1' }}><Activity size={15}/> Estimativa do NEXO para {validMonth ? monthBR(form.month) : '—'}: <strong>{money(estimatedCents)}</strong></div>
    {differenceCents !== null && <div className="form-footnote" style={{ gridColumn: '1 / -1' }}>Diferença (valor real − estimativa): <strong className={differenceCents < 0 ? 'negative' : 'positive'}>{money(differenceCents)}</strong></div>}
    <div className="form-footnote" style={{ gridColumn: '1 / -1' }}>O valor real informado será salvo como saldo da caixinha. O NEXO registra a diferença e recalcula os rendimentos posteriores. Fechamentos precisam ser feitos em ordem cronológica.</div>
    <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit} disabled={!/^\d{4}-\d{2}$/.test(form.month) || !form.actual.trim() || toCents(form.actual) < 0 || form.month >= today().slice(0, 7)}>Salvar valor real</Button></div>
  </div></Modal>;
}

export function ReserveMovementModal({ reserveId, type, movement, data, onClose, act }: { reserveId: string; type: 'deposit' | 'withdrawal'; movement?: ReserveMovement; data: Snapshot; onClose: () => void; act: CommonProps['act'] }) {
  const [form, setForm] = useState({
    amount: movement ? fromCents(movement.amountCents) : '',
    date: movement?.date ?? today(),
    notes: movement?.notes ?? '',
    sourceAccountId: movement?.sourceAccountId ?? '',
    destinationAccountId: movement?.destinationAccountId ?? '',
  });
  const isEditing = Boolean(movement);
  const submit = () => act(
    () => isEditing && movement
      ? editReserveMovement({
          movementId: movement.id, amountCents: toCents(form.amount), date: form.date, notes: form.notes,
          sourceAccountId: type === 'deposit' ? form.sourceAccountId : undefined,
          destinationAccountId: type === 'withdrawal' ? form.destinationAccountId : undefined,
        })
      : moveReserve({
          reserveId, type, amountCents: toCents(form.amount), date: form.date, notes: form.notes,
          sourceAccountId: type === 'deposit' ? form.sourceAccountId : undefined,
          destinationAccountId: type === 'withdrawal' ? form.destinationAccountId : undefined,
        }),
    isEditing ? 'Movimentação da caixinha atualizada.' : type === 'deposit' ? 'Aporte adicionado.' : 'Retirada registrada.',
  ).then((ok) => { if (ok) onClose(); });
  const reserve = data.reserves.find((item) => item.id === reserveId);
  const sourceOptions = data.accounts.map((account) => ({
    id: account.id,
    label: [account.institution.trim(), account.name.trim() !== account.institution.trim() ? account.name.trim() : ''].filter(Boolean).join(' · ') || account.name,
  }));
  const sourceIsRequired = type === 'deposit';
  const destinationIsRequired = type === 'withdrawal';
  const title = isEditing
    ? `Editar ${type === 'deposit' ? 'aporte' : 'retirada'} · ${reserve?.name ?? 'caixinha'}`
    : type === 'deposit' ? `Adicionar à ${reserve?.name ?? 'caixinha'}` : `Retirar da ${reserve?.name ?? 'caixinha'}`;
  return <Modal title={title} onClose={onClose}><div className="form-grid">
    <Field label="Valor (R$)"><MoneyInput value={form.amount} onChange={(amount) => setForm({ ...form, amount })}/></Field>
    <Field label="Data"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}/></Field>
    {sourceIsRequired && <Field label="Conta de origem"><select required value={form.sourceAccountId} onChange={(e) => setForm({ ...form, sourceAccountId: e.target.value })}><option value="">Selecione de onde veio o dinheiro</option>{sourceOptions.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}</select></Field>}
    {destinationIsRequired && <Field label="Conta de destino"><select required value={form.destinationAccountId} onChange={(e) => setForm({ ...form, destinationAccountId: e.target.value })}><option value="">Selecione para onde vai o dinheiro</option>{sourceOptions.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}</select></Field>}
    <Field label="Observações" wide><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}/></Field>
    <div className="form-footnote"><PiggyBank size={15}/> {sourceIsRequired ? 'O valor será refletido no saldo da conta de origem em Contas Bancárias.' : 'O valor será refletido no saldo da conta de destino em Contas Bancárias.'} {isEditing && 'Os rendimentos da caixinha também serão recalculados quando a data ou o valor mudar.'}</div>
    {(sourceIsRequired || destinationIsRequired) && !sourceOptions.length && <div className="form-footnote">Cadastre uma conta bancária antes de movimentar o valor da caixinha.</div>}
    <div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit} disabled={(sourceIsRequired && !form.sourceAccountId) || (destinationIsRequired && !form.destinationAccountId) || !sourceOptions.length}>{isEditing ? 'Salvar alterações' : 'Confirmar'}</Button></div>
  </div></Modal>;
}
