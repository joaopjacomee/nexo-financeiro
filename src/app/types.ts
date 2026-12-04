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

export interface Snapshot {
  categories: Category[]; accounts: Account[]; cards: Card[]; transactions: Transaction[]; purchases: Purchase[];
  debtors: Debtor[]; reserves: Reserve[]; months: { id: string; month: string }[];
}

export type CommonProps = { data: Snapshot; month: string; setMonth: (v: string) => void; showValues: boolean; revision: number; refresh: () => void; act: (action: () => Promise<unknown>, success?: string) => Promise<boolean>; query: string; privateSectionsUnlocked?: boolean };
