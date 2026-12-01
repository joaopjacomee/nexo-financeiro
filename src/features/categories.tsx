import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { db, initializeDatabase } from '../lib/db';
import { CATEGORY_PALETTE } from '../lib/categoryColors';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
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
import { Button, Field, PageHeading, Panel, PanelHeader } from "../components/ui";

export function CategoriesPage({ data, act }: CommonProps) {
  const [name, setName] = useState(''); const [color, setColor] = useState<string>(CATEGORY_PALETTE[data.categories.length % CATEGORY_PALETTE.length]); const [editing, setEditing] = useState<Category | null>(null);
  useEffect(() => {
    if (!editing && !name.trim()) setColor(CATEGORY_PALETTE[data.categories.length % CATEGORY_PALETTE.length]);
  }, [data.categories.length, editing, name]);
  const clearForm = () => { setEditing(null); setName(''); };
  const save = () => act(async () => { if (!name.trim()) throw new Error('Informe o nome da categoria.'); await db.categories.put({ id: editing?.id ?? makeId(), name: name.trim(), color, icon: editing?.icon ?? 'circle', sortOrder: editing?.sortOrder ?? data.categories.length }); clearForm(); }, 'Categoria salva.');
  const remove = (category: Category) => act(() => deleteCategory(category.id), 'Categoria removida. Os lançamentos relacionados foram mantidos sem categoria.');
  return <><PageHeading eyebrow="PERSONALIZAÇÃO" title="Categorias financeiras" description="Personalize nomes e cores ou crie novas opções."/><div className="two-column-layout"><Panel><PanelHeader title={editing ? 'Editar categoria' : 'Nova categoria'} subtitle="Use nomes claros para facilitar seus relatórios."/><div className="category-form"><Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Cursos"/></Field><Field label="Cor de identificação"><input type="color" value={color} onChange={(e) => setColor(e.target.value)}/></Field><div className="form-actions"><Button variant="secondary" onClick={clearForm}>Limpar</Button><Button onClick={save}><Plus size={15}/> {editing ? 'Salvar' : 'Adicionar categoria'}</Button></div></div></Panel><Panel><PanelHeader title={`${data.categories.length} categorias`} subtitle="Ao excluir, os lançamentos vinculados continuam salvos sem categoria."/><div className="category-management-list">{data.categories.map((category) => <div className="category-manage-row" key={category.id}><span className="category-dot" style={{ background: category.color }}/><strong>{category.name}</strong><div className="row-actions"><button className="icon-button mini" onClick={() => { setEditing(category); setName(category.name); setColor(category.color); }} title="Editar"><Settings size={14}/></button><button className="icon-button mini danger-icon" onClick={() => { void remove(category); }} title="Excluir"><Trash2 size={14}/></button></div></div>)}</div></Panel></div></>;
}
