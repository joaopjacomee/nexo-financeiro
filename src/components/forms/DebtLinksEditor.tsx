import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { Button, Field, MoneyInput } from "../ui";

export type DebtLinkDraft = { id?: string; person: string; amount: string };

export function DebtLinksEditor({ items, onChange, knownPeople, listId }: {
  items: DebtLinkDraft[];
  onChange: (items: DebtLinkDraft[]) => void;
  knownPeople: string[];
  listId: string;
}) {
  const updateItem = (index: number, patch: Partial<DebtLinkDraft>) => {
    onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };
  return <div className="field-wide debt-links-editor">
    <div className="debt-links-heading">
      <strong>Dividir conta com alguém (opcional)</strong>
      <span>Informe quanto cada pessoa deverá reembolsar. O Nexo marcará a movimentação como dividida e registrará cada valor em Devedores.</span>
    </div>
    {items.map((item, index) => <div className="debt-link-row" key={item.id ?? 'new-' + index}>
      <Field label="Pessoa"><input list={listId} value={item.person} placeholder="Nome da pessoa" onChange={(event) => updateItem(index, { person: event.target.value })}/></Field>
      <Field label="Valor a receber (R$)"><MoneyInput value={item.amount} onChange={(amount) => updateItem(index, { amount })}/></Field>
      <button type="button" className="icon-button mini danger-icon debt-link-remove" title="Remover pessoa" aria-label="Remover pessoa" onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14}/></button>
    </div>)}
    <datalist id={listId}>{knownPeople.map((person) => <option key={person.toLocaleLowerCase('pt-BR')} value={person}/>)}</datalist>
    <div className="debt-links-footer">
      <Button variant="secondary" size="small" onClick={() => onChange([...items, { person: '', amount: '' }])}><Plus size={14}/> Adicionar pessoa</Button>
      <small>Os valores informados representam a parte que cada pessoa deverá reembolsar.</small>
    </div>
  </div>;
}
