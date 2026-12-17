import { useEffect, useState } from 'react';
import { Check, Plus, Target, Wallet, Trash2, ShoppingBag, Pencil, X } from 'lucide-react';
import { db } from '../lib/db';
import { dateBR, fromCents, money, today, toCents } from '../lib/format';
import { createWishlistPurchase, deleteWishlistPurchase, saveWishlistInitialBalance, updateWishlistPurchase } from '../lib/operations';
import type { WishlistPurchase } from '../types';
import type { CommonProps } from "../types";
import { Button, Field, MoneyInput, PageHeading, Panel, PanelHeader, StatCard, TableEmpty } from "../components/ui";

export function WishlistPage({ showValues, revision, act }: CommonProps) {
  const [initialBalance, setInitialBalance] = useState('0,00');
  const [items, setItems] = useState<WishlistPurchase[]>([]);
  const [form, setForm] = useState({ description: '', amount: '', date: today(), notes: '' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ description: '', amount: '', date: today(), notes: '' });
  useEffect(() => {
    let active = true;
    Promise.all([db.settings.get('wishlistInitialCents'), db.wishlistPurchases.orderBy('date').reverse().toArray()])
      .then(([setting, purchases]) => {
        if (!active) return;
        const initial = typeof setting?.value === 'number' ? setting.value : 0;
        setInitialBalance(fromCents(initial));
        setItems(purchases);
      });
    return () => { active = false; };
  }, [revision]);

  const initialCents = toCents(initialBalance || '0');
  const spentCents = items.reduce((sum, item) => sum + item.amountCents, 0);
  const remainingCents = initialCents - spentCents;
  const saveInitial = () => act(() => saveWishlistInitialBalance(initialCents), 'Valor inicial da lista salvo.');
  const startEditing = (item: WishlistPurchase) => {
    setEditingId(item.id);
    setEditForm({ description: item.description, amount: fromCents(item.amountCents), date: item.date, notes: item.notes ?? '' });
  };
  const saveEdit = () => {
    if (!editingId) return;
    void act(() => updateWishlistPurchase({ id: editingId, description: editForm.description, amountCents: toCents(editForm.amount), date: editForm.date, notes: editForm.notes }), 'Compra da lista atualizada.')
      .then((ok) => { if (ok) setEditingId(null); });
  };
  const addPurchase = () => act(
    () => createWishlistPurchase({ description: form.description, amountCents: toCents(form.amount), date: form.date, notes: form.notes }),
    'Compra adicionada à Lista de desejo.',
  ).then((ok) => { if (ok) setForm({ description: '', amount: '', date: today(), notes: '' }); });

  return <>
    <PageHeading eyebrow="PLANEJAMENTO PESSOAL" title="Lista de desejo" description="Separe um valor para suas compras desejadas e acompanhe quanto ainda resta, sem interferir no patrimônio."/>
    <div className="stat-grid stat-grid-three">
      <StatCard label="Valor inicial" value={money(initialCents)} icon={Wallet} hidden={!showValues}/>
      <StatCard label="Total de compras" value={money(spentCents)} icon={ShoppingBag} tone="pink" hidden={!showValues}/>
      <StatCard label="Saldo disponível" value={money(remainingCents)} icon={Target} tone={remainingCents >= 0 ? 'green' : 'pink'} hidden={!showValues}/>
    </div>
    <div className="wishlist-layout">
      <Panel>
        <PanelHeader title="Definir valor inicial" subtitle="Esse valor é exclusivo da sua lista e não entra no cálculo do patrimônio."/>
        <div className="wishlist-initial-form">
          <Field label="Valor disponível para desejos (R$)">
            <MoneyInput value={initialBalance} onChange={setInitialBalance}/>
          </Field>
          <Button onClick={saveInitial}><Check size={15}/> Salvar valor inicial</Button>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Registrar uma compra" subtitle="Ao registrar uma compra, seu valor será descontado do saldo da lista."/>
        <div className="form-grid">
          <Field label="O que você comprou?" wide><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Ex.: Fone de ouvido"/></Field>
          <Field label="Valor da compra (R$)"><MoneyInput value={form.amount} onChange={(amount) => setForm({ ...form, amount })}/></Field>
          <Field label="Data"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}/></Field>
          <Field label="Observações" wide><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}/></Field>
          <div className="form-actions field-wide"><Button onClick={addPurchase} disabled={!form.description.trim() || toCents(form.amount || '0') <= 0}><Plus size={15}/> Registrar compra</Button></div>
        </div>
      </Panel>
    </div>
    <Panel>
      <PanelHeader title="Histórico de compras" subtitle="Excluir uma compra devolve esse valor ao saldo da lista."/>
      <div className="table-scroll"><table><thead><tr><th>COMPRA</th><th>DATA</th><th>OBSERVAÇÕES</th><th>VALOR</th><th>AÇÕES</th></tr></thead><tbody>
        {items.map((item) => <tr key={item.id}>
          {editingId === item.id ? <>
            <td><input aria-label="Nome da compra" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}/></td>
            <td><input aria-label="Data da compra" type="date" value={editForm.date} onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}/></td>
            <td><input aria-label="Observações" value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}/></td>
            <td><MoneyInput value={editForm.amount} onChange={(amount) => setEditForm({ ...editForm, amount })}/></td>
            <td><div className="row-actions">
              <button className="icon-button mini" title="Salvar edição" aria-label="Salvar edição" disabled={!editForm.description.trim() || toCents(editForm.amount || '0') <= 0} onClick={saveEdit}><Check size={14}/></button>
              <button className="icon-button mini" title="Cancelar edição" aria-label="Cancelar edição" onClick={() => setEditingId(null)}><X size={14}/></button>
            </div></td>
          </> : <>
            <td><strong>{item.description}</strong></td>
            <td>{dateBR(item.date)}</td>
            <td>{item.notes || '—'}</td>
            <td className="negative">{showValues ? money(item.amountCents) : '••••'}</td>
            <td><div className="row-actions">
              <button className="icon-button mini" title="Editar compra" aria-label="Editar compra" onClick={() => startEditing(item)}><Pencil size={14}/></button>
              <button className="icon-button mini danger-icon" title="Excluir compra" aria-label="Excluir compra" onClick={() => { void act(() => deleteWishlistPurchase(item.id), 'Compra removida e valor devolvido à lista.'); }}><Trash2 size={14}/></button>
            </div></td>
          </>}
        </tr>)}
      </tbody></table>{!items.length && <TableEmpty text="Nenhuma compra registrada na Lista de desejo."/>}</div>
    </Panel>
    <div className="info-note"><ShoppingBag size={17}/><span>A Lista de desejo é independente. O valor inicial e as compras cadastradas aqui não alteram contas bancárias, caixinhas, investimentos ou patrimônio.</span></div>
  </>;
}
