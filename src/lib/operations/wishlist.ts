import { db } from '../db';
import { makeId } from '../format';

export const WISHLIST_INITIAL_KEY = 'wishlistInitialCents';

export async function saveWishlistInitialBalance(initialCents: number) {
  if (!Number.isSafeInteger(initialCents) || initialCents < 0) throw new Error('Informe um valor inicial válido.');
  await db.settings.put({ key: WISHLIST_INITIAL_KEY, value: initialCents });
}

export async function createWishlistPurchase(input: { description: string; amountCents: number; date: string; notes?: string }) {
  if (!input.description.trim()) throw new Error('Informe o nome da compra desejada.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor de compra válido.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Informe uma data válida.');
  await db.wishlistPurchases.add({ id: makeId(), ...input, description: input.description.trim(), createdAt: new Date().toISOString() });
}

export async function deleteWishlistPurchase(purchaseId: string) {
  await db.wishlistPurchases.delete(purchaseId);
}

export async function updateWishlistPurchase(input: { id: string; description: string; amountCents: number; date: string; notes?: string }) {
  if (!input.description.trim()) throw new Error('Informe o nome da compra desejada.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor de compra válido.');
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(input.date)) throw new Error('Informe uma data válida.');
  const current = await db.wishlistPurchases.get(input.id);
  if (!current) throw new Error('Essa compra não foi encontrada.');
  await db.wishlistPurchases.put({
    ...current,
    description: input.description.trim(),
    amountCents: input.amountCents,
    date: input.date,
    notes: input.notes?.trim() || '',
  });
}
