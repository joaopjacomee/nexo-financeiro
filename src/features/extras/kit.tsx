import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bookmark, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, GitCompareArrows, Plus, Repeat2, Trash2 } from 'lucide-react';
import { dateBR, fromCents, money, monthBR, today, toCents } from '../../lib/format';
import type { Category, Debtor, RecurringFrequency, RecurringTransaction, Transaction, TransactionTemplate } from '../../types';

export type ExtraData = { categories: Category[]; accounts: Array<{ id: string; name: string }>; cards: Array<{ id: string; name: string }>; debtors: Debtor[] };

export type ExtraProps = {
  data: ExtraData; month: string; setMonth: (value: string) => void; showValues: boolean; revision: number;
  act: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
  privateSectionsUnlocked?: boolean;
};

export type FrequencyValue = '' | RecurringFrequency;

export const frequencyLabels: Record<RecurringFrequency, string> = {
  daily: 'Diariamente', weekly: 'Toda semana', biweekly: 'A cada 2 semanas', monthly: 'Todo mês', yearly: 'Todo ano',
};

export function Heading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2><p>{description}</p></div>{action && <div className="heading-action">{action}</div>}</div>;
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'panel ' + className}>{children}</section>;
}

export function MonthControl({ month, setMonth }: { month: string; setMonth: (value: string) => void }) {
  return <div className="month-selector">
    <button className="icon-button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior"><ChevronLeft size={17}/></button>
    <input type="month" value={month} onChange={(event) => setMonth(event.target.value)}/>
    <button className="icon-button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Próximo mês"><ChevronRight size={17}/></button>
  </div>;
}

export function shiftMonth(month: string, offset: number) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(year, value - 1 + offset, 1);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

export function field(label: string, child: ReactNode, wide = false) {
  return <label className={'form-field ' + (wide ? 'field-wide' : '')}><span>{label}</span>{child}</label>;
}

export function MoneyField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <input value={value} onChange={(event) => onChange(event.target.value)} onBlur={(event) => { onChange(fromCents(toCents(event.target.value))); }} inputMode="decimal" placeholder="0,00"/>;
}

export function amountText(amount: number, hidden: boolean) { return hidden ? '••••••' : money(amount); }
