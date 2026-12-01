import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../../lib/format';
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
} from '../../types';

export function MultiSelectFilter({ label, allLabel, options, selected, onChange }: {
  label: string;
  allLabel: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const summary = selected.length === 0
    ? allLabel
    : selected.length === 1
      ? options.find((option) => option.value === selected[0])?.label ?? '1 selecionado'
      : `${selected.length} selecionados`;
  return <details className="multi-filter">
    <summary title={summary}><span>{label}</span><strong>{summary}</strong><ChevronRight size={13}/></summary>
    <div className="multi-filter-menu">
      <button type="button" className="multi-filter-clear" onClick={() => onChange([])}>Todas as opções</button>
      {options.map((option) => <label key={option.value} className="multi-filter-option">
        <input type="checkbox" checked={selected.includes(option.value)} onChange={(event) => onChange(event.target.checked ? [...selected, option.value] : selected.filter((value) => value !== option.value))}/>
        <span>{option.label}</span>
      </label>)}
    </div>
  </details>;
}

export function PageHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h2>{title}</h2>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}

export function evaluateMoneyExpression(value: string): string {
  const source = value.trim();
  if (!source) return '';
  const isExpression = source.startsWith('=') || /[+*/()]/.test(source) || /-/.test(source);
  if (!isExpression) return normalizedPlainMoney(source);
  const expression = (source.startsWith('=') ? source.slice(1) : source).replace(/\\s+/g, '').replace(/,/g, '.');
  let position = 0;
  const parseNumber = (): number => {
    const match = expression.slice(position).match(/^(?:\\d+(?:\\.\\d*)?|\\.\\d+)/);
    if (!match) throw new Error('Confira a fórmula do valor. Ex.: =35,90/5 ou 40*3.');
    position += match[0].length;
    const number = Number(match[0]);
    if (!Number.isFinite(number)) throw new Error('A fórmula contém um número inválido.');
    return number;
  };
  const parseFactor = (): number => {
    if (expression[position] === '+') { position += 1; return parseFactor(); }
    if (expression[position] === '-') { position += 1; return -parseFactor(); }
    if (expression[position] === '(') {
      position += 1;
      const result = parseSum();
      if (expression[position] !== ')') throw new Error('Feche os parênteses da fórmula.');
      position += 1;
      return result;
    }
    return parseNumber();
  };
  const parseProduct = (): number => {
    let result = parseFactor();
    while (expression[position] === '*' || expression[position] === '/') {
      const operator = expression[position++];
      const next = parseFactor();
      if (operator === '/' && next === 0) throw new Error('Não é possível dividir por zero.');
      result = operator === '*' ? result * next : result / next;
    }
    return result;
  };
  const parseSum = (): number => {
    let result = parseProduct();
    while (expression[position] === '+' || expression[position] === '-') {
      const operator = expression[position++];
      const next = parseProduct();
      result = operator === '+' ? result + next : result - next;
    }
    return result;
  };
  if (!expression) throw new Error('Digite uma fórmula depois do sinal de igual.');
  const result = parseSum();
  if (position !== expression.length || !Number.isFinite(result) || result < 0 || result > 999999999999) {
    throw new Error('Fórmula inválida ou resultado fora do limite permitido.');
  }
  return fromCents(Math.round(result * 100));
}

export function normalizedPlainMoney(value: string) {
  const cents = toCents(value);
  return Number.isSafeInteger(cents) ? fromCents(cents) : value;
}

export function normalizedMoneyInput(value: string) {
  return evaluateMoneyExpression(value);
}

export function MoneyInput({ name, value, defaultValue, onChange, onBlur, required = false, placeholder = '0,00', className }: { name?: string; value?: string; defaultValue?: string; onChange?: (value: string) => void; onBlur?: (value: string) => void; required?: boolean; placeholder?: string; className?: string }) {
  const blur = (event: FocusEvent<HTMLInputElement>) => {
    const formatted = normalizedMoneyInput(event.currentTarget.value);
    event.currentTarget.value = formatted;
    onChange?.(formatted);
    onBlur?.(formatted);
  };
  return <input type="text" inputMode="decimal" name={name} value={value} defaultValue={defaultValue} onChange={onChange ? (event) => onChange(event.target.value) : undefined} onBlur={blur} required={required} placeholder={placeholder} className={className}/>;
}

export function Button({ children, onClick, variant = 'primary', size = 'normal', type = 'button', disabled = false }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'normal' | 'small'; type?: 'button' | 'submit'; disabled?: boolean }) {
  return <button type={type} disabled={disabled} className={`btn btn-${variant} ${size === 'small' ? 'btn-small' : ''}`} onClick={onClick}>{children}</button>;
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) { return <section className={`panel ${className}`}>{children}</section>; }

export function PanelHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) { return <div className="panel-header"><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action}</div>; }

export function StatCard({ label, value, sub, icon: Icon, tone = 'purple', hidden = false }: { label: string; value: string; sub?: string; icon: typeof Wallet; tone?: string; hidden?: boolean }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19}/></div><div className="stat-info"><span>{label}</span><strong className="stat-value">{hidden ? '••••••' : value}</strong>{sub && <small>{sub}</small>}</div></div>;
}

export function MoneyText({ cents, hidden, className = '' }: { cents: number; hidden: boolean; className?: string }) { return <span className={className}>{hidden ? '••••••' : money(cents)}</span>; }

export function MonthSelector({ month, setMonth }: { month: string; setMonth: (v: string) => void }) { return <div className="month-selector"><button className="icon-button" onClick={() => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 2, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }} aria-label="Mês anterior"><ChevronLeft size={17}/></button><input type="month" value={month} onChange={(e) => setMonth(e.target.value)}/><button className="icon-button" onClick={() => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }} aria-label="Próximo mês"><ChevronRight size={17}/></button></div>; }

export function Field({ label, children, wide = false, hint }: { label: string; children: ReactNode; wide?: boolean; hint?: string }) { return <label className={`form-field ${wide ? 'field-wide' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }

export function Modal({ title, children, onClose, width = 'medium' }: { title: string; children: ReactNode; onClose: () => void; width?: 'medium' | 'large' }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className={`modal modal-${width}`}><div className="modal-header"><div><h3>{title}</h3></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div><div className="modal-content">{children}</div></div></div>;
}

export function EmptyState({ icon: Icon = FolderOpen, title, text, action }: { icon?: typeof FolderOpen; title: string; text: string; action?: ReactNode }) { return <div className="empty-state"><div className="empty-icon"><Icon size={23}/></div><strong>{title}</strong><p>{text}</p>{action}</div>; }

export function TableEmpty({ text }: { text: string }) { return <div className="table-empty">{text}</div>; }

export function StatusPill({ status }: { status: Transaction['status'] }) {
  const map: Record<Transaction['status'], string> = { paid: 'Pago', pending: 'Pendente', received: 'Recebido', receivable: 'A receber', cancelled: 'Cancelado' };
  return <span className={`status-pill status-${status}`}>{map[status]}</span>;
}
