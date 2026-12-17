import type { Card } from "../types";
import { monthOffset } from "./format";

/** Alias de `monthOffset`: mantém uma única implementação da aritmética de meses. */
export const addMonths = monthOffset;

export function suggestFirstInvoiceMonth(purchaseDate: string, card?: Card) {
 const purchasedMonth=purchaseDate.slice(0,7);
 const purchaseDay=Number(purchaseDate.slice(8,10));
 return card&&purchaseDay>card.closingDay?addMonths(purchasedMonth,1):purchasedMonth;
}
