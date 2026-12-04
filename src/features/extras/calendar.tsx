import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bookmark, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, GitCompareArrows, Plus, Repeat2, Trash2 } from 'lucide-react';
import { db } from '../../lib/db';
import { dateBR, fromCents, money, monthBR, today, toCents } from '../../lib/format';
import { getCategorySpend, getInstallmentsForMonth, getMonthSummary } from '../../lib/finance';
import { calculatePersonalExpenseShareCents, isTransactionVisibleByDate } from '../../lib/calculations';
import { Heading, MonthControl, Panel } from "./kit";
import type { ExtraProps } from "./kit";

export type CalendarEvent = { id: string; date: string; title: string; kind: 'income' | 'expense' | 'installment' | 'reserve' | 'card-due'; amountCents: number; detail: string };

export function FinancialCalendarPage({ month, setMonth, revision, showValues, data, privateSectionsUnlocked = false }: ExtraProps) {
  const [selectedDate, setSelectedDate] = useState(month + '-01');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  useEffect(() => { setSelectedDate(month + '-01'); }, [month]);
  useEffect(() => {
    let active = true;
    Promise.all([
      db.transactions.where('month').equals(month).toArray(),
      getInstallmentsForMonth(month),
      db.purchases.toArray(),
      db.reserveMovements.where('date').between(month + '-01', month + '-31', true, true).toArray(),
      db.cards.toArray(),
      db.debtorPayments.toArray(),
    ]).then(([transactions, installments, purchases, reserves, cards, debtorPayments]) => {
      if (!active) return;
      const debtorRelatedTransactionIds = new Set([
        ...data.debtors.map((debtor) => debtor.linkedTransactionId).filter((id): id is string => Boolean(id)),
        ...debtorPayments.map((payment) => payment.linkedTransactionId).filter((id): id is string => Boolean(id)),
      ]);
      const rows: CalendarEvent[] = transactions.filter((item) =>
        item.status !== 'cancelled'
        && isTransactionVisibleByDate(item.date, today())
        && (privateSectionsUnlocked || !debtorRelatedTransactionIds.has(item.id))
      ).map((item) => ({
        id: item.id, date: item.date, title: item.description, kind: item.type, amountCents: item.amountCents,
        detail: item.type === 'income' ? 'Entrada' : 'Saída',
      }));
      const purchaseMap = new Map(purchases.map((item) => [item.id, item]));
      for (const card of cards) {
        const cardInstallments = installments.filter((item) => item.cardId === card.id);
        if (!cardInstallments.length) continue;
        const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
        const dueDate = month + '-' + String(Math.min(Math.max(1, card.dueDay), lastDay)).padStart(2, '0');
        if (!isTransactionVisibleByDate(dueDate, today())) continue;
        const remainingCents = cardInstallments.reduce((total, item) => total + Math.max(0, item.amountCents - item.paidCents), 0);
        rows.push({
          id: 'card-due-' + card.id + '-' + month, date: dueDate, title: 'Vencimento · ' + card.name,
          kind: 'card-due', amountCents: remainingCents,
          detail: remainingCents > 0 ? 'Vencimento da fatura' : 'Fatura paga',
        });
      }
      for (const item of installments.filter((entry) => isTransactionVisibleByDate(entry.dueDate, today()))) {
        const purchase = purchaseMap.get(item.purchaseId);
        if (purchase?.isFamilyDebt) continue;
        if (!privateSectionsUnlocked && purchase) {
          const debtorTotalCents = data.debtors
            .filter((debtor) => debtor.sharedPurchaseId === purchase.id)
            .reduce((sum, debtor) => sum + debtor.originalCents, 0);
          if (purchase.isDebtorCredit || calculatePersonalExpenseShareCents(purchase.totalCents, [debtorTotalCents]) <= 0) continue;
        }
        rows.push({ id: item.id, date: item.dueDate, title: purchase?.description ?? 'Compra no crédito', kind: 'installment', amountCents: item.amountCents, detail: 'Parcela ' + item.number + '/' + item.count + ' · Fatura' });
      }
      for (const move of reserves.filter((entry) => isTransactionVisibleByDate(entry.date, today()))) {
        rows.push({ id: move.id, date: move.date, title: move.notes || 'Movimentação de caixinha', kind: 'reserve', amountCents: move.amountCents, detail: move.type === 'withdrawal' ? 'Retirada de caixinha' : move.type === 'deposit' ? 'Depósito em caixinha' : 'Rendimento / ajuste' });
      }
      setEvents(rows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title)));
    });
    return () => { active = false; };
  }, [month, revision, privateSectionsUnlocked, data.debtors]);
  const [year, monthNumber] = month.split('-').map(Number);
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay();
  const totalDays = new Date(year, monthNumber, 0).getDate();
  const calendarCells = [...Array(firstWeekday).fill(null), ...Array.from({ length: totalDays }, (_, index) => index + 1)];
  const selectedEvents = events.filter((event) => event.date === selectedDate);
  const todayKey = today();
  return <>
    <Heading eyebrow="AGENDA FINANCEIRA" title="Calendário financeiro" description="Visualize entradas, saídas e vencimentos de parcelas no dia em que acontecem." action={<MonthControl month={month} setMonth={setMonth}/>}/>
    <Panel className="financial-calendar-panel">
      <div className="calendar-weekdays">{['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="financial-calendar-grid">
        {calendarCells.map((day, index) => {
          if (!day) return <div className="calendar-blank" key={'blank-' + index}/>;
          const key = month + '-' + String(day).padStart(2, '0');
          const dayEvents = events.filter((event) => event.date === key);
          return <button key={key} className={'calendar-day' + (selectedDate === key ? ' selected' : '') + (todayKey === key ? ' is-today' : '')} onClick={() => setSelectedDate(key)}>
            <strong>{day}</strong><span className="calendar-day-dots">{dayEvents.slice(0, 4).map((event) => <i key={event.id} className={'calendar-dot ' + event.kind}/>)}</span>
            {dayEvents.length > 0 && <small>{dayEvents.length} evento(s)</small>}
          </button>;
        })}
      </div>
    </Panel>
    <Panel>
      <div className="panel-header"><div><h3>{dateBR(selectedDate)}</h3><p>{selectedEvents.length} evento(s) neste dia</p></div></div>
      {selectedEvents.length ? <div className="event-list">{selectedEvents.map((event) => <div className="event-row" key={event.id}><span className={'event-marker ' + event.kind}/><div className="event-main"><strong>{event.title}</strong><span>{event.detail}</span></div><strong className={event.kind === 'income' ? 'positive' : 'negative'}>{showValues ? (event.kind === 'income' ? '+' : '−') + money(event.amountCents) : '••••'}</strong></div>)}</div> : <div className="table-empty">Nenhuma movimentação visível neste dia.</div>}
    </Panel>
    <div className="info-note"><CalendarDays size={17}/><span>As parcelas aparecem pelo vencimento da fatura; as compras no crédito continuam registradas pela data original na lista de movimentações.</span></div>
  </>;
}
