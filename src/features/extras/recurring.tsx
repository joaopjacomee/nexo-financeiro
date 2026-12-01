import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bookmark, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, GitCompareArrows, Plus, Repeat2, Trash2 } from 'lucide-react';
import { db } from '../../lib/db';
import { dateBR, fromCents, money, monthBR, today, toCents } from '../../lib/format';
import { deleteRecurringTransaction, deleteTransactionTemplate, saveRecurringTransaction, saveTransaction, saveTransactionTemplate, syncRecurringTransactions } from '../../lib/operations';
import type { Category, RecurringFrequency, RecurringTransaction, Transaction, TransactionTemplate } from '../../types';
import { Heading, MoneyField, Panel, amountText, field, frequencyLabels } from "./kit";
import type { ExtraProps, FrequencyValue } from "./kit";

export function RecurringTransactionsPage({ data, revision, showValues, act }: ExtraProps) {
  const [rules, setRules] = useState<RecurringTransaction[]>([]);
  const [form, setForm] = useState({
    type: 'expense' as 'income' | 'expense', description: '', amount: '', frequency: '' as FrequencyValue,
    startDate: today(), endDate: '', categoryId: '', expenseClass: 'Essencial' as NonNullable<Transaction['expenseClass']>,
    paymentMode: 'pix' as 'pix' | 'cash' | 'card-debit' | 'other', accountId: data.accounts[0]?.id ?? '', notes: '',
  });
  useEffect(() => {
    let active = true;
    Promise.all([db.recurringTransactions.orderBy('startDate').toArray(), syncRecurringTransactions()])
      .then(([items]) => { if (active) setRules(items.sort((a, b) => a.startDate.localeCompare(b.startDate))); });
    return () => { active = false; };
  }, [revision]);
  const save = () => act(async () => {
    if (!form.frequency) throw new Error('Escolha a frequência para configurar a recorrência.');
    await saveRecurringTransaction({
      type: form.type, description: form.description.trim(), amountCents: toCents(form.amount),
      frequency: form.frequency, startDate: form.startDate, endDate: form.endDate || undefined,
      categoryId: form.categoryId || undefined, expenseClass: form.type === 'expense' ? form.expenseClass : undefined,
      paymentMode: form.paymentMode, accountId: form.paymentMode === 'other' ? undefined : form.accountId || undefined, notes: form.notes,
    });
  }, 'Movimentação recorrente salva. Os lançamentos já visíveis foram gerados.').then((ok) => {
    if (ok) setForm({ type: 'expense', description: '', amount: '', frequency: '', startDate: today(), endDate: '', categoryId: '', expenseClass: 'Essencial', paymentMode: 'pix', accountId: data.accounts[0]?.id ?? '', notes: '' });
  });
  return <>
    <Heading eyebrow="AUTOMAÇÃO FINANCEIRA" title="Movimentações recorrentes" description="Cadastre receitas e despesas que se repetem. Os lançamentos aparecem automaticamente a partir de um mês antes da data programada."/>
    <Panel className="recurring-editor">
      <div className="panel-header"><div><h3>Nova recorrência</h3><p>Comece escolhendo a frequência; as opções de período e pagamento aparecem em seguida.</p></div><Repeat2 size={19}/></div>
      <div className="form-grid">
        {field('Tipo', <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as 'income' | 'expense' })}><option value="expense">Saída</option><option value="income">Entrada</option></select>)}
        {field('Descrição', <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Ex.: Salário, internet, aluguel"/>, true)}
        {field('Valor (R$)', <MoneyField value={form.amount} onChange={(amount) => setForm({ ...form, amount })}/>)}
        {field('Frequência', <select value={form.frequency} onChange={(event) => setForm({ ...form, frequency: event.target.value as FrequencyValue })}><option value="">Selecione a frequência</option><option value="daily">Diariamente</option><option value="weekly">Toda semana</option><option value="biweekly">A cada 2 semanas</option><option value="monthly">Todo mês</option><option value="yearly">Todo ano</option></select>)}
        {form.frequency ? <>
          {field('Data de início', <input type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })}/>)}
          {field('Data de fim (opcional)', <input type="date" min={form.startDate} value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })}/>)}
          {field('Categoria', <select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}><option value="">Sem categoria</option>{data.categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select>)}
          {form.type === 'expense' && field('Classificação', <select value={form.expenseClass} onChange={(event) => setForm({ ...form, expenseClass: event.target.value as NonNullable<Transaction['expenseClass']> })}><option value="Investimento">Investimento</option><option value="Essencial">Essencial</option><option value="Supérfluo">Supérfluo</option></select>)}
          {field('Forma de pagamento', <select value={form.paymentMode} onChange={(event) => setForm({ ...form, paymentMode: event.target.value as typeof form.paymentMode })}><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="card-debit">Cartão de débito</option><option value="other">Outro</option></select>)}
          {form.paymentMode !== 'other' && field('Conta utilizada', <select value={form.accountId} onChange={(event) => setForm({ ...form, accountId: event.target.value })}><option value="">Selecione a conta</option>{data.accounts.map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select>)}
          {field('Observações', <textarea rows={2} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })}/>, true)}
          <div className="form-footnote field-wide"><CalendarDays size={15}/> O primeiro lançamento segue a data de início. As próximas datas respeitam a frequência escolhida. Cartão de crédito não é usado diretamente em recorrências; registre a compra no crédito pela área de movimentações para gerar suas parcelas.</div>
          <div className="form-actions field-wide"><button className="btn btn-secondary" onClick={() => setForm({ ...form, frequency: '', endDate: '' })}>Limpar frequência</button><button className="btn btn-primary" onClick={save} disabled={!form.description.trim() || toCents(form.amount || '0') <= 0 || (form.paymentMode !== 'other' && !form.accountId) || !form.startDate || !form.frequency}><Plus size={15}/> Salvar recorrência</button></div>
        </> : <div className="form-footnote field-wide"><Clock3 size={15}/> Escolha uma frequência para mostrar as datas de início e fim e as demais informações do lançamento.</div>}
      </div>
    </Panel>
    <Panel>
      <div className="panel-header"><div><h3>Recorrências cadastradas</h3><p>{rules.length} regra(s) salva(s) neste dispositivo. Excluir uma regra remove apenas lançamentos futuros gerados por ela.</p></div></div>
      <div className="table-scroll"><table><thead><tr><th>DESCRIÇÃO</th><th>TIPO</th><th>FREQUÊNCIA</th><th>PERÍODO</th><th>FORMA</th><th>VALOR</th><th></th></tr></thead><tbody>
        {rules.map((rule) => <tr key={rule.id}><td><strong>{rule.description}</strong><small className="subline">{rule.notes || ' '}</small></td><td>{rule.type === 'income' ? 'Entrada' : 'Saída'}</td><td>{frequencyLabels[rule.frequency]}</td><td>{dateBR(rule.startDate)} até {rule.endDate ? dateBR(rule.endDate) : 'sem fim'}</td><td>{rule.paymentMode === 'pix' ? 'Pix' : rule.paymentMode === 'cash' ? 'Dinheiro' : rule.paymentMode === 'card-debit' ? 'Débito' : 'Outro'}</td><td className={rule.type === 'income' ? 'positive' : 'negative'}>{amountText(rule.amountCents, !showValues)}</td><td><button className="icon-button mini danger-icon" title="Excluir recorrência" onClick={() => { void act(() => deleteRecurringTransaction(rule.id), 'Recorrência excluída.'); }}><Trash2 size={14}/></button></td></tr>)}
      </tbody></table>{!rules.length && <div className="table-empty">Nenhuma movimentação recorrente cadastrada.</div>}</div>
    </Panel>
    <div className="info-note"><CalendarDays size={17}/><span>Para um lançamento futuro, o NEXO só o disponibiliza quando faltar um mês ou menos para a data programada. No dia do lançamento, a movimentação passa de prevista para efetivada automaticamente.</span></div>
  </>;
}
