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
import type { CommonProps } from "../app/types";
import { Button, Field, Modal, MoneyInput, PageHeading, Panel, PanelHeader, TableEmpty } from "../components/ui";

export function AccountsPage({ data, showValues, act, revision }: CommonProps) {
  const [balances, setBalances] = useState<Awaited<ReturnType<typeof getAccountBalances>>>([]);
  const [modal, setModal] = useState<'account' | 'transfer' | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  useEffect(() => { getAccountBalances({ includeReserveTransfers: true }).then(setBalances); }, [revision]);
  const [transfer, setTransfer] = useState({ fromAccountId: '', toAccountId: '', amount: '', date: today(), description: 'Transferência entre contas' });
  const saveTransfer = () => act(() => createTransfer({ ...transfer, amountCents: toCents(transfer.amount) }), 'Transferência registrada sem alterar receitas, despesas ou patrimônio.').then((ok) => { if (ok) setModal(null); });
  return <><PageHeading eyebrow="SALDOS REAIS" title="Contas bancárias" description="Acompanhe o dinheiro efetivamente disponível em cada instituição." action={<div className="inline-actions"><Button variant="secondary" onClick={() => setModal('transfer')}><ArrowLeftRight size={16}/> Transferir</Button><Button onClick={() => setModal('account')}><Plus size={16}/> Nova conta</Button></div>}/><div className="account-cards-grid">{balances.map(({ account, balanceCents }) => <div className="bank-account-card" key={account.id}><div className="bank-card-top"><BankLogo institution={account.institution} large/><span className="subtle-tag">{account.type === 'cash' ? 'DINHEIRO' : account.type.toUpperCase()}</span></div><strong>{account.name}</strong><small>{account.institution}</small><div className="bank-balance"><span>Saldo atual</span><b>{showValues ? money(balanceCents) : '••••••'}</b></div><div className="bank-initial">Saldo inicial: {showValues ? money(account.initialBalanceCents) : '••••'}</div>{[account.institution, account.name].some((value) => value.trim().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]/g, '').includes('mercadopago')) && <small className="subline">Rendimento automático: 14,33% a.a. em dias úteis</small>}<div className="bank-account-actions"><Button size="small" variant="secondary" onClick={() => { setEditingAccount(account); setModal('account'); }}>Editar</Button><Button size="small" variant="danger" onClick={() => { void act(() => deleteAccount(account.id), 'Conta e registros vinculados removidos.'); }}><Trash2 size={14}/> Excluir</Button></div></div>)}</div><Panel><PanelHeader title="Histórico de transferências" subtitle="Transferências próprias não são consideradas receitas nem despesas."/><TransferHistory revision={revision} accounts={data.accounts} showValues={showValues} act={act}/></Panel>{modal === 'account' && <AccountModal editing={editingAccount} onClose={() => { setModal(null); setEditingAccount(null); }} act={act}/>}{modal === 'transfer' && <Modal title="Transferir entre contas" onClose={() => setModal(null)}><div className="form-grid"><Field label="Conta de origem"><select value={transfer.fromAccountId} onChange={(e) => setTransfer({ ...transfer, fromAccountId: e.target.value })}><option value="">Selecione</option>{data.accounts.map((a) => <option value={a.id} key={a.id}>{a.name}</option>)}</select></Field><Field label="Conta de destino"><select value={transfer.toAccountId} onChange={(e) => setTransfer({ ...transfer, toAccountId: e.target.value })}><option value="">Selecione</option>{data.accounts.map((a) => <option value={a.id} key={a.id}>{a.name}</option>)}</select></Field><Field label="Valor (R$)"><MoneyInput value={transfer.amount} onChange={(amount) => setTransfer({ ...transfer, amount })}/></Field><Field label="Data"><input type="date" value={transfer.date} onChange={(e) => setTransfer({ ...transfer, date: e.target.value })}/></Field><Field label="Descrição" wide><input value={transfer.description} onChange={(e) => setTransfer({ ...transfer, description: e.target.value })}/></Field><div className="form-footnote"><ArrowLeftRight size={15}/> O valor sai de uma conta e entra na outra sem criar receita ou despesa.</div><div className="form-actions"><Button variant="secondary" onClick={() => setModal(null)}>Cancelar</Button><Button onClick={saveTransfer}>Confirmar transferência</Button></div></div></Modal>}</>;
}

export function TransferHistory({ revision, accounts, showValues, act }: { revision: number; accounts: Account[]; showValues: boolean; act: CommonProps['act'] }) {
  const [items, setItems] = useState<Transfer[]>([]);
  useEffect(() => { db.transfers.orderBy('date').reverse().toArray().then(setItems); }, [revision]);
  return items.length ? <div className="table-scroll"><table><thead><tr><th>ORIGEM</th><th>DESTINO</th><th>DATA</th><th>VALOR</th><th></th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{accounts.find((a) => a.id === item.fromAccountId)?.name ?? '—'}</td><td>{accounts.find((a) => a.id === item.toAccountId)?.name ?? '—'}</td><td>{dateBR(item.date)}</td><td>{showValues ? money(item.amountCents) : '••••'}</td><td><button className="icon-button mini danger-icon" title="Excluir transferência" onClick={() => { void act(() => deleteTransfer(item.id), 'Transferência excluída.'); }}><Trash2 size={14}/></button></td></tr>)}</tbody></table></div> : <TableEmpty text="Nenhuma transferência registrada."/>;
}

export function BankLogo({ institution, large = false }: { institution: string; large?: boolean }) {
  const normalized = institution.toLowerCase().replace(/[^a-z]/g, '');
  const logos: Record<string, string> = { mercadopago: 'mercadopago', bradesco: 'bradesco', inter: 'inter', nubank: 'nubank', nu: 'nubank' };
  const slug = logos[normalized];
  return <div className={`bank-icon ${large ? 'large' : ''} bank-brand-icon`}>
    {slug ? <img src={`${import.meta.env.BASE_URL}banks/${slug}.svg`} alt={institution} loading="lazy"/> : <Landmark size={large ? 19 : 17}/>}
  </div>;
}

export function AccountModal({ editing, onClose, act }: { editing: Account | null; onClose: () => void; act: CommonProps['act'] }) {
  const [name, setName] = useState(editing?.name ?? ''); const [institution, setInstitution] = useState(editing?.institution ?? ''); const [type, setType] = useState<Account['type']>(editing?.type ?? 'checking'); const [balance, setBalance] = useState(fromCents(editing?.initialBalanceCents ?? 0));
  const submit = () => act(() => saveAccount({ id: editing?.id, name, institution: institution || name, type, initialBalanceCents: toCents(balance) }), editing ? 'Conta atualizada.' : 'Conta cadastrada.').then((ok) => { if (ok) onClose(); });
  return <Modal title={editing ? 'Editar conta' : 'Cadastrar conta'} onClose={onClose}><div className="form-grid"><Field label="Nome da conta"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Inter principal"/></Field><Field label="Instituição"><input value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="Ex.: Inter"/></Field><Field label="Tipo"><select value={type} onChange={(e) => setType(e.target.value as Account['type'])}><option value="checking">Conta corrente</option><option value="savings">Poupança</option><option value="payment">Conta de pagamento</option><option value="cash">Dinheiro</option><option value="other">Outro</option></select></Field><Field label="Saldo inicial (R$)"><MoneyInput value={balance} onChange={setBalance}/></Field><div className="form-actions"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={submit}>Salvar conta</Button></div></div></Modal>;
}
