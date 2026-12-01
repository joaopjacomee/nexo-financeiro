import { db, initializeDatabase } from '../db';

export async function deleteDebtor(debtorId: string, removeLinkedPurchase = true) {
  const debtor = await db.debtors.get(debtorId);
  if (!debtor) return;
  const payments = await db.debtorPayments.where('debtorId').equals(debtorId).toArray();
  const linkedPurchase = debtor.sharedPurchaseId ? await db.purchases.get(debtor.sharedPurchaseId) : undefined;
  await db.transaction('rw', db.debtors, db.debtorPayments, db.transactions, async () => {
    await db.transactions.bulkDelete([debtor.linkedTransactionId, ...payments.map((item) => item.linkedTransactionId)].filter((id): id is string => Boolean(id)));
    await db.debtorPayments.where('debtorId').equals(debtorId).delete();
    await db.debtors.delete(debtorId);
  });
  if (removeLinkedPurchase && linkedPurchase?.isDebtorCredit) await deletePurchase(linkedPurchase.id, false);
}

export async function deletePurchase(purchaseId: string, removeLinkedDebtors = true) {
  const linkedDebtors = await db.debtors.where('sharedPurchaseId').equals(purchaseId).toArray();
  if (removeLinkedDebtors) {
    for (const debtor of linkedDebtors) await deleteDebtor(debtor.id, false);
  }
  const installments = await db.installments.where('purchaseId').equals(purchaseId).toArray();
  const installmentIds = new Set(installments.map((item) => item.id));
  const payments = await db.invoicePayments.toArray();
  await db.transaction('rw', db.purchases, db.installments, db.invoicePayments, async () => {
    for (const payment of payments) {
      const removed = payment.allocations.filter((allocation) => installmentIds.has(allocation.installmentId));
      if (!removed.length) continue;
      const refundedAllocationCents = removed.reduce((sum, allocation) => sum + allocation.amountCents, 0);
      const allocations = payment.allocations.filter((allocation) => !installmentIds.has(allocation.installmentId));
      const amountCents = Math.max(0, payment.amountCents - refundedAllocationCents);
      if (amountCents === 0 || allocations.length === 0) await db.invoicePayments.delete(payment.id);
      else await db.invoicePayments.update(payment.id, { amountCents, allocations });
    }
    await db.installments.bulkDelete([...installmentIds]);
    await db.purchases.delete(purchaseId);
  });
}
