import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bookmark, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, GitCompareArrows, Plus, Repeat2, Trash2 } from 'lucide-react';
import { dateBR, fromCents, money, monthBR, today, toCents } from '../../lib/format';
import { getCategorySpend, getInstallmentsForMonth, getMonthSummary } from '../../lib/finance';
import { Heading, MonthControl, Panel, amountText, shiftMonth } from "./kit";
import type { ExtraProps } from "./kit";

export function MonthComparisonPage({ month, setMonth, showValues, revision }: ExtraProps) {
  const previousMonth = shiftMonth(month, -1);
  const [current, setCurrent] = useState<Awaited<ReturnType<typeof getMonthSummary>> | null>(null);
  const [previous, setPrevious] = useState<Awaited<ReturnType<typeof getMonthSummary>> | null>(null);
  const [currentCategories, setCurrentCategories] = useState<Awaited<ReturnType<typeof getCategorySpend>>>([]);
  const [previousCategories, setPreviousCategories] = useState<Awaited<ReturnType<typeof getCategorySpend>>>([]);
  useEffect(() => {
    let active = true;
    Promise.all([getMonthSummary(month), getMonthSummary(previousMonth), getCategorySpend(month), getCategorySpend(previousMonth)])
      .then(([nowSummary, previousSummary, nowCategories, oldCategories]) => {
        if (!active) return;
        setCurrent(nowSummary); setPrevious(previousSummary);
        setCurrentCategories(nowCategories); setPreviousCategories(oldCategories);
      });
    return () => { active = false; };
  }, [month, previousMonth, revision]);
  const metrics = [
    { label: 'Receitas', current: current?.incomeCents ?? 0, previous: previous?.incomeCents ?? 0, kind: 'income' },
    { label: 'Despesas à vista', current: current?.cashExpensesCents ?? 0, previous: previous?.cashExpensesCents ?? 0, kind: 'expense' },
    { label: 'Parcelas de crédito', current: current?.installmentsCents ?? 0, previous: previous?.installmentsCents ?? 0, kind: 'expense' },
    { label: 'Saldo livre', current: current?.freeCents ?? 0, previous: previous?.freeCents ?? 0, kind: 'income' },
  ];
  const categories = useMemo(() => {
    const values = new Map<string, { name: string; current: number; previous: number }>();
    for (const item of currentCategories) values.set(item.category.id, { name: item.category.name, current: item.spentCents, previous: 0 });
    for (const item of previousCategories) {
      const value = values.get(item.category.id) ?? { name: item.category.name, current: 0, previous: 0 };
      value.previous = item.spentCents; values.set(item.category.id, value);
    }
    return [...values.values()].sort((a, b) => (b.current + b.previous) - (a.current + a.previous));
  }, [currentCategories, previousCategories]);
  return <>
    <Heading eyebrow="ANÁLISE DE EVOLUÇÃO" title="Comparativo entre meses" description="Compare receitas, despesas, parcelas e gastos por categoria com o mês imediatamente anterior." action={<MonthControl month={month} setMonth={setMonth}/>}/>
    <div className="comparison-period-label"><span>{monthBR(previousMonth)}</span><ChevronRight size={15}/><strong>{monthBR(month)}</strong></div>
    <div className="comparison-metric-grid">
      {metrics.map((item) => {
        const difference = item.current - item.previous;
        const percentage = item.previous !== 0 ? (difference / Math.abs(item.previous)) * 100 : null;
        const positive = item.kind === 'income' ? difference >= 0 : difference <= 0;
        return <Panel className="comparison-metric" key={item.label}>
          <span>{item.label}</span><strong>{amountText(item.current, !showValues)}</strong>
          <small className={positive ? 'positive' : 'negative'}>{showValues ? (difference > 0 ? '+' : '') + money(difference) + (percentage === null ? ' · sem base anterior' : ' · ' + (percentage > 0 ? '+' : '') + percentage.toFixed(1).replace('.', ',') + '%') : 'Comparação oculta'}</small>
          <div className="comparison-bars"><i style={{ width: Math.min(100, item.previous ? item.previous / Math.max(item.current, item.previous) * 100 : 0) + '%' }}/><i style={{ width: Math.min(100, item.current ? item.current / Math.max(item.current, item.previous) * 100 : 0) + '%' }}/></div>
          <div className="comparison-small-labels"><small>Anterior</small><small>Atual</small></div>
        </Panel>;
      })}
    </div>
    <Panel><div className="panel-header"><div><h3>Despesas por categoria</h3><p>Valores de {monthBR(previousMonth)} e {monthBR(month)}.</p></div></div>
      <div className="table-scroll"><table><thead><tr><th>CATEGORIA</th><th>MÊS ANTERIOR</th><th>MÊS ATUAL</th><th>DIFERENÇA</th></tr></thead><tbody>
        {categories.map((item) => <tr key={item.name}><td><strong>{item.name}</strong></td><td>{amountText(item.previous, !showValues)}</td><td>{amountText(item.current, !showValues)}</td><td className={item.current > item.previous ? 'negative' : 'positive'}>{showValues ? (item.current - item.previous > 0 ? '+' : '') + money(item.current - item.previous) : '••••'}</td></tr>)}
      </tbody></table>{!categories.length && <div className="table-empty">Não há despesas por categoria para comparar.</div>}</div>
    </Panel>
    <div className="info-note"><GitCompareArrows size={17}/><span>O comparativo usa os registros que já estão visíveis em cada período. Lançamentos futuros só entram na comparação quando faltarem até um mês para sua data.</span></div>
  </>;
}
