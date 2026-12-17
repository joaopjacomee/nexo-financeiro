import Dexie, { type Table } from 'dexie';
import { firstUsageMonth } from './format';
import { CATEGORY_PALETTE } from './categoryColors';
import type {
  Account, Card, Category, CdiAccrual, CdiRate, Debtor, DebtorPayment, Installment, Investment,
  InvestmentMovement, InvoicePayment, MonthRecord, MonthlyBudget, Purchase, Reserve, ReserveClosing, ReserveMovement,
  Setting, Transaction, Transfer, WishlistPurchase, RecurringTransaction, TransactionTemplate, AuditLog,
} from '../types';

/** Tabelas incluídas no desfazer/refazer. `auditLogs` fica de fora porque é o próprio histórico. */
export const HISTORY_TABLES = [
  'categories', 'accounts', 'cards', 'transactions', 'purchases', 'installments', 'invoicePayments', 'transfers',
  'debtors', 'debtorPayments', 'reserves', 'reserveMovements', 'reserveClosings', 'monthlyBudgets', 'months', 'investments',
  'investmentMovements', 'cdiRates', 'cdiAccruals', 'settings', 'wishlistPurchases', 'recurringTransactions', 'transactionTemplates',
] as const;

/** Todas as tabelas: usadas por backup, restauração e limpeza de dados de teste. */
export const DB_TABLES = [...HISTORY_TABLES, 'auditLogs'] as const;

class NexoDatabase extends Dexie {
  categories!: Table<Category, string>;
  accounts!: Table<Account, string>;
  cards!: Table<Card, string>;
  transactions!: Table<Transaction, string>;
  purchases!: Table<Purchase, string>;
  installments!: Table<Installment, string>;
  invoicePayments!: Table<InvoicePayment, string>;
  transfers!: Table<Transfer, string>;
  debtors!: Table<Debtor, string>;
  debtorPayments!: Table<DebtorPayment, string>;
  reserves!: Table<Reserve, string>;
  reserveMovements!: Table<ReserveMovement, string>;
  reserveClosings!: Table<ReserveClosing, string>;
  monthlyBudgets!: Table<MonthlyBudget, string>;
  months!: Table<MonthRecord, string>;
  investments!: Table<Investment, string>;
  investmentMovements!: Table<InvestmentMovement, string>;
  cdiRates!: Table<CdiRate, string>;
  cdiAccruals!: Table<CdiAccrual, string>;
  settings!: Table<Setting, string>;
  wishlistPurchases!: Table<WishlistPurchase, string>;
  recurringTransactions!: Table<RecurringTransaction, string>;
  transactionTemplates!: Table<TransactionTemplate, string>;
  auditLogs!: Table<AuditLog, string>;

  constructor() {
    super('NexoFinanceiro');
    this.version(1).stores({
      categories: 'id, name, parentId, sortOrder',
      accounts: 'id, name, institution, type',
      cards: 'id, name, institution',
      transactions: 'id, type, date, month, categoryId, status, accountId, paymentMode',
      purchases: 'id, cardId, purchaseDate, firstDueMonth, categoryId',
      installments: 'id, purchaseId, cardId, dueMonth, [cardId+dueMonth]',
      invoicePayments: 'id, cardId, accountId, month, date',
      transfers: 'id, fromAccountId, toAccountId, date',
      debtors: 'id, person, dueDate, linkedTransactionId',
      debtorPayments: 'id, debtorId, accountId, date',
      reserves: 'id, name, closed',
      reserveMovements: 'id, reserveId, date, type',
      monthlyBudgets: 'id, month, categoryId, [month+categoryId]',
      months: 'id, month',
      investments: 'id, name, institution',
      investmentMovements: 'id, investmentId, date, type',
      cdiRates: 'id, date',
      cdiAccruals: 'id, investmentId, date, [investmentId+date]',
      settings: 'key',
    });
    this.version(2).stores({
      debtors: 'id, person, dueDate, linkedTransactionId, categoryId, originAccountId, sharedExpenseId, sharedPurchaseId',
      wishlistPurchases: 'id, date',
    });
    this.version(3).stores({
      reserveClosings: 'id, reserveId, month, [reserveId+month]',
    });
    this.version(4).stores({
      transactions: 'id, type, date, month, categoryId, status, accountId, paymentMode, recurringId, [recurringId+recurringDate]',
      recurringTransactions: 'id, active, startDate, frequency',
      transactionTemplates: 'id, name, type',
    });
    this.version(5).stores({
      auditLogs: 'id, createdAt',
    });
  }
}

export const db = new NexoDatabase();

const defaultCategoryNames = [
  'Alimentação', 'Assinaturas', 'Beleza', 'Contas', 'Diversos', 'Doação', 'Educação',
  'Entretenimento', 'Investimentos', 'Lazer', 'Moradia', 'Pets', 'Presentes', 'Roupas', 'Saúde',
  'Trabalho', 'Transporte', 'Viagens',
];
const defaultInstitutions = ['MercadoPago', 'Bradesco', 'Inter', 'NuBank'];

export async function initializeDatabase() {
  const count = await db.categories.count();
  if (count === 0) {
    await db.categories.bulkPut(defaultCategoryNames.map((name, index) => ({
      id: `default-category-${index + 1}`, name, color: CATEGORY_PALETTE[index % CATEGORY_PALETTE.length], icon: 'circle', sortOrder: index,
    })));
  }
  // Recolor only built-in categories that still have one of the original repeated colors.
  // Any custom color selected by the user is preserved.
  if (!(await db.settings.get('categoryColorsInitialized'))) {
    const legacyColors = new Set(['#7c3aed', '#a78bfa', '#c4b5fd']);
    await db.transaction('rw', db.categories, db.settings, async () => {
      for (let index = 0; index < defaultCategoryNames.length; index += 1) {
        const category = await db.categories.get(`default-category-${index + 1}`);
        if (category && legacyColors.has(category.color.toLowerCase())) {
          await db.categories.update(category.id, { color: CATEGORY_PALETTE[index % CATEGORY_PALETTE.length] });
        }
      }
      await db.settings.put({ key: 'categoryColorsInitialized', value: true });
    });
  }
  // Remove the old built-in "Devedores" category without touching custom categories.
  const legacyDebtorCategory = await db.categories.get('default-category-5');
  if (legacyDebtorCategory?.name === 'Devedores') {
    await db.transaction('rw', db.categories, db.transactions, db.purchases, db.debtors, db.monthlyBudgets, async () => {
      await db.transactions.where('categoryId').equals(legacyDebtorCategory.id).modify({ categoryId: undefined });
      await db.purchases.where('categoryId').equals(legacyDebtorCategory.id).modify({ categoryId: undefined });
      await db.debtors.where('categoryId').equals(legacyDebtorCategory.id).modify({ categoryId: undefined });
      await db.monthlyBudgets.where('categoryId').equals(legacyDebtorCategory.id).delete();
      await db.categories.delete(legacyDebtorCategory.id);
    });
  }
  // Consolidate duplicate built-in/custom "Diversos" categories without losing links.
  const diverseCategories = (await db.categories.toArray())
    .filter((category) => category.name.trim().toLocaleLowerCase('pt-BR') === 'diversos')
    .sort((a, b) => {
      const aIsDefault = a.id.startsWith('default-category-') ? 0 : 1;
      const bIsDefault = b.id.startsWith('default-category-') ? 0 : 1;
      return aIsDefault - bIsDefault || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
    });
  if (diverseCategories.length > 1) {
    const canonical = diverseCategories[0];
    const duplicateIds = diverseCategories.slice(1).map((category) => category.id);
    await db.transaction('rw', db.categories, db.transactions, db.purchases, db.debtors, db.monthlyBudgets, async () => {
      await db.transactions.where('categoryId').anyOf(duplicateIds).modify({ categoryId: canonical.id });
      await db.purchases.where('categoryId').anyOf(duplicateIds).modify({ categoryId: canonical.id });
      await db.debtors.where('categoryId').anyOf(duplicateIds).modify({ categoryId: canonical.id });

      const duplicateBudgets = await db.monthlyBudgets.where('categoryId').anyOf(duplicateIds).toArray();
      for (const budget of duplicateBudgets) {
        const existing = await db.monthlyBudgets.where('[month+categoryId]').equals([budget.month, canonical.id]).first();
        if (existing) {
          await db.monthlyBudgets.update(existing.id, { budgetCents: existing.budgetCents + budget.budgetCents });
          await db.monthlyBudgets.delete(budget.id);
        } else {
          await db.monthlyBudgets.update(budget.id, { categoryId: canonical.id });
        }
      }
      await db.categories.bulkDelete(duplicateIds);
    });
  }

  // Recolor only untouched built-in category colors for the navy/aqua theme.
  // Custom category colors selected by the user remain unchanged.
  if (!(await db.settings.get('navyAquaCategoryPaletteInitialized'))) {
    const previousDefaultColors = new Set([
      '#0F9D75', '#0EA5E9', '#D9468A', '#E69A22', '#64748B', '#8B5CF6',
      '#2563EB', '#C026D3', '#0D9488', '#EA580C', '#A16207', '#65A30D',
      '#E11D48', '#7C3AED', '#DC2626', '#475569', '#0891B2', '#CA8A04',
    ]);
    await db.transaction('rw', db.categories, db.settings, async () => {
      for (let index = 0; index < defaultCategoryNames.length; index += 1) {
        const category = await db.categories.get(`default-category-${index + 1}`);
        if (category && previousDefaultColors.has(category.color.toUpperCase())) {
          await db.categories.update(category.id, { color: CATEGORY_PALETTE[index % CATEGORY_PALETTE.length] });
        }
      }
      await db.settings.put({ key: 'navyAquaCategoryPaletteInitialized', value: true });
    });
  }

  // Restore the vivid category palette for built-in categories that still use
  // the muted colors from the navy/aqua theme. Custom category colors are untouched.
  if (!(await db.settings.get('vividCategoryPaletteRestored'))) {
    const mutedDefaultColors = new Set([
      '#61C3AE', '#4CC38A', '#F07E81', '#8FB5C2', '#A8C9C1', '#D8A0A2',
      '#6E9BAA', '#9CB7CF', '#75B8A8', '#C88D93', '#568C89', '#B7CED5',
      '#D7A4A4', '#7EA8B8', '#A2B9C9', '#6CAFA0', '#C18E98', '#83C9B8',
    ]);
    await db.transaction('rw', db.categories, db.settings, async () => {
      for (let index = 0; index < defaultCategoryNames.length; index += 1) {
        const category = await db.categories.get(`default-category-${index + 1}`);
        if (category && mutedDefaultColors.has(category.color.toUpperCase())) {
          await db.categories.update(category.id, { color: CATEGORY_PALETTE[index % CATEGORY_PALETTE.length] });
        }
      }
      await db.settings.put({ key: 'vividCategoryPaletteRestored', value: true });
    });
  }

  // Refresh built-in category colors with a brighter, more distinct palette.
  // Only known previous default colors are changed; custom colors are preserved.
  if (!(await db.settings.get('vibrantCategoryPaletteV2Restored'))) {
    const previousVibrantColors = new Set([
      '#0F9D75', '#0EA5E9', '#D9468A', '#E69A22', '#64748B', '#8B5CF6',
      '#2563EB', '#C026D3', '#0D9488', '#EA5808', '#A16207', '#65A30D',
      '#E11D48', '#7C3AED', '#DC2626', '#475569', '#0891B2', '#CA8A04',
    ]);
    await db.transaction('rw', db.categories, db.settings, async () => {
      for (let index = 0; index < defaultCategoryNames.length; index += 1) {
        const category = await db.categories.get(`default-category-${index + 1}`);
        if (category && previousVibrantColors.has(category.color.toUpperCase())) {
          await db.categories.update(category.id, { color: CATEGORY_PALETTE[index % CATEGORY_PALETTE.length] });
        }
      }
      await db.settings.put({ key: 'vibrantCategoryPaletteV2Restored', value: true });
    });
  }

  const accountCount = await db.accounts.count();
  if (accountCount === 0) {
    await db.accounts.bulkPut([
      ...defaultInstitutions.map((institution) => ({
        id: `default-account-${institution.toLowerCase()}`, name: institution, institution, type: 'payment' as const, initialBalanceCents: 0, createdAt: new Date().toISOString(),
      })),
      { id: 'default-account-cash', name: 'Dinheiro', institution: 'Dinheiro', type: 'cash' as const, initialBalanceCents: 0, createdAt: new Date().toISOString() },
    ]);
  }
  const cardCount = await db.cards.count();
  if (cardCount === 0) {
    const banks = await db.accounts.toArray();
    const initialCards = [
      { name: 'Cartão MP', institution: 'MercadoPago', color: '#6d28d9' },
      { name: 'Cartão Inter', institution: 'Inter', color: '#f97316' },
      { name: 'Cartão NuBank', institution: 'NuBank', color: '#7c3aed' },
    ];
    await db.cards.bulkPut(initialCards.map((card) => ({
      id: `default-card-${card.institution.toLowerCase()}`, ...card, brand: 'Não informada', kind: 'credit' as const, limitCents: 0, closingDay: 1, dueDay: 10, createdAt: new Date().toISOString(),
    })).filter((card) => banks.some((bank) => bank.institution === card.institution)));
  }
  // Receita não possui categoria: remove vínculos legados uma única vez.
  if (!(await db.settings.get('incomeCategoriesRemoved'))) {
    await db.transaction('rw', db.transactions, db.settings, async () => {
      await db.transactions.where('type').equals('income').modify({ categoryId: undefined });
      await db.settings.put({ key: 'incomeCategoriesRemoved', value: true });
    });
  }
  // Recebimentos da Família permanecem no histórico da dívida e no saldo bancário,
  // mas não devem gerar receitas nem aparecer na lista de movimentações.
  if (!(await db.settings.get('familyDebtorPaymentsExcludedFromIncome'))) {
    await db.transaction('rw', db.settings, db.debtors, db.debtorPayments, db.transactions, async () => {
      const familyDebtorIds = new Set(
        (await db.debtors.toArray())
          .filter((debtor) => debtor.person.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') === 'familia')
          .map((debtor) => debtor.id),
      );
      const payments = await db.debtorPayments.toArray();
      for (const payment of payments) {
        if (!familyDebtorIds.has(payment.debtorId) || !payment.linkedTransactionId) continue;
        await db.transactions.delete(payment.linkedTransactionId);
        await db.debtorPayments.update(payment.id, { linkedTransactionId: undefined });
      }
      await db.settings.put({ key: 'familyDebtorPaymentsExcludedFromIncome', value: true });
    });
  }
  const currentMonth = firstUsageMonth();
  if (!(await db.months.get(currentMonth))) {
    await db.months.put({ id: currentMonth, month: currentMonth, createdAt: new Date().toISOString() });
  }
  if (!(await db.settings.get('privacyNoticeDismissed'))) await db.settings.put({ key: 'privacyNoticeDismissed', value: false });

  // Preserve the reserve balance that already existed when this accounting rule
  // was introduced. Only deposits made after this one-time migration reduce free cash.
  if (!(await db.settings.get('reserveBalanceTrackingInitialized'))) {
    await db.transaction('rw', db.settings, db.reserveMovements, async () => {
      const existingMovements = await db.reserveMovements.toArray();
      for (const movement of existingMovements) {
        await db.reserveMovements.update(movement.id, { availableBalanceImpactCents: 0 });
      }
      await db.settings.put({ key: 'reserveBalanceTrackingInitialized', value: true });
    });
  }
}
