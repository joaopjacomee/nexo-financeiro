import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bookmark, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, GitCompareArrows, Plus, Repeat2, Trash2 } from 'lucide-react';
import { db } from '../../lib/db';
import { dateBR, fromCents, money, monthBR, today, toCents } from '../../lib/format';
import { deleteRecurringTransaction, deleteTransactionTemplate, saveRecurringTransaction, saveTransaction, saveTransactionTemplate, syncRecurringTransactions } from '../../lib/operations';
import type { Category, RecurringFrequency, RecurringTransaction, Transaction, TransactionTemplate } from '../../types';
import { Heading, MoneyField, Panel, amountText, field } from "./kit";
import type { ExtraProps } from "./kit";

export function TransactionTemplatesPage({ data, revision, showValues, act }: ExtraProps) {
  const [templates, setTemplates] = useState<TransactionTemplate[]>([]);
  const [form, setForm] = useState({
    name: '', type: 'expense' as 'income' | 'expense', description: '', amount: '', categoryId: '',
    expenseClass: 'Essencial' as NonNullable<Transaction['expenseClass']>, paymentMode: 'pix' as 'pix' | 'cash' | 'card-debit' | 'other',
    accountId: data.accounts[0]?.id ?? '', notes: '',
  });
  useEffect(() => {
    let active = true;
    db.transactionTemplates.orderBy('name').toArray().then((items) => { if (active) setTemplates(items); });
    return () => { active = false; };
  }, [revision]);
  const save = () => act(() => saveTransactionTemplate({
    name: form.name.trim(), type: form.type, description: form.description.trim(), amountCents: toCents(form.amount),
    categoryId: form.categoryId || undefined, expenseClass: form.type === 'expense' ? form.expenseClass : undefined,
    paymentMode: form.paymentMode, accountId: form.paymentMode === 'other' ? undefined : form.accountId || undefined, notes: form.notes,
  }), 'Modelo de movimentação salvo.').then((ok) => {
    if (ok) setForm({ name: '', type: 'expense', description: '', amount: '', categoryId: '', expenseClass: 'Essencial', paymentMode: 'pix', accountId: data.accounts[0]?.id ?? '', notes: '' });
  });
  const launch = (template: TransactionTemplate) => act(() => saveTransaction({
    type: template.type, description: template.description, amountCents: template.amountCents, date: today(),
    categoryId: template.categoryId, expenseClass: template.type === 'expense' ? template.expenseClass : undefined,
    status: template.type === 'income' ? 'received' : 'paid', paymentMode: template.paymentMode,
    accountId: template.accountId, notes: template.notes,
  }), 'Movimentação criada a partir do modelo.');
  return <>
    <Heading eyebrow="ORGANIZAÇÃO" title="Modelos de movimentação" description="Guarde contas e receitas frequentes com suas informações e registre-as novamente com um toque."/>
    <Panel><div className="panel-header"><div><h3>Novo modelo</h3></div><Bookmark size={19}/></div>
      <div className="form-grid">
        {field('Nome do modelo', <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Ex.: Conta de internet"/>)}
        {field('Tipo', <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as 'income' | 'expense' })}><option value="expense">Saída</option><option value="income">Entrada</option></select>)}
        {field('Descrição ao lançar', <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Ex.: Internet"/>, true)}
        {field('Valor (R$)', <MoneyField value={form.amount} onChange={(amount) => setForm({ ...form, amount })}/>)}
        {field('Categoria', <select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}><option value="">Sem categoria</option>{data.categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select>)}
        {form.type === 'expense' && field('Classificação', <select value={form.expenseClass} onChange={(event) => setForm({ ...form, expenseClass: event.target.value as NonNullable<Transaction['expenseClass']> })}><option value="Investimento">Investimento</option><option value="Essencial">Essencial</option><option value="Supérfluo">Supérfluo</option></select>)}
        {field('Forma de pagamento', <select value={form.paymentMode} onChange={(event) => setForm({ ...form, paymentMode: event.target.value as typeof form.paymentMode })}><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="card-debit">Débito</option><option value="other">Outro</option></select>)}
        {form.paymentMode !== 'other' && field('Conta utilizada', <select value={form.accountId} onChange={(event) => setForm({ ...form, accountId: event.target.value })}><option value="">Selecione a conta</option>{data.accounts.map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select>)}
        {field('Observações', <textarea rows={2} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })}/>, true)}
        <div className="form-actions field-wide"><button className="btn btn-primary" onClick={save} disabled={!form.name.trim() || !form.description.trim() || toCents(form.amount || '0') <= 0 || (form.paymentMode !== 'other' && !form.accountId)}><Plus size={15}/> Salvar modelo</button></div>
      </div>
    </Panel>
    <Panel><div className="panel-header"><div><h3>Modelos salvos</h3><p>{templates.length} modelo(s) disponível(is) para reutilização.</p></div></div>
      <div className="template-list">{templates.map((template) => <div className="template-row" key={template.id}>
        <div className="template-main"><strong>{template.name}</strong><span>{template.description} · {template.type === 'income' ? 'Entrada' : 'Saída'} · {template.paymentMode === 'pix' ? 'Pix' : template.paymentMode === 'cash' ? 'Dinheiro' : template.paymentMode === 'card-debit' ? 'Débito' : 'Outro'}</span></div>
        <strong className={template.type === 'income' ? 'positive' : 'negative'}>{amountText(template.amountCents, !showValues)}</strong>
        <div className="template-actions"><button className="btn btn-secondary btn-small" onClick={() => { void launch(template); }}><Check size={14}/> Lançar hoje</button><button className="icon-button mini danger-icon" onClick={() => { void act(() => deleteTransactionTemplate(template.id), 'Modelo excluído.'); }} title="Excluir modelo"><Trash2 size={14}/></button></div>
      </div>)}</div>{!templates.length && <div className="table-empty">Nenhum modelo salvo. Cadastre uma conta frequente acima.</div>}
    </Panel>
    <div className="info-note"><Bookmark size={17}/><span>Ao usar um modelo, o NEXO cria uma nova movimentação com a data de hoje. O modelo original permanece salvo para o próximo uso.</span></div>
  </>;
}
