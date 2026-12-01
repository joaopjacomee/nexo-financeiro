import { db, initializeDatabase } from '../db';

export async function deleteCategory(categoryId: string) {
  const [transactions, purchases, debtors, budgets] = await Promise.all([
    db.transactions.where('categoryId').equals(categoryId).toArray(),
    db.purchases.where('categoryId').equals(categoryId).toArray(),
    db.debtors.where('categoryId').equals(categoryId).toArray(),
    db.monthlyBudgets.where('categoryId').equals(categoryId).toArray(),
  ]);
  await db.transaction('rw', db.categories, db.transactions, db.purchases, db.debtors, db.monthlyBudgets, async () => {
    for (const item of transactions) await db.transactions.update(item.id, { categoryId: undefined });
    for (const item of purchases) await db.purchases.update(item.id, { categoryId: undefined });
    for (const item of debtors) await db.debtors.update(item.id, { categoryId: undefined });
    await db.monthlyBudgets.bulkDelete(budgets.map((item) => item.id));
    await db.categories.delete(categoryId);
  });
}
