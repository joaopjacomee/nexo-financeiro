import type { Card } from "../types";

export function addMonths(month: string, offset: number) { const [year,m] = month.split("-").map(Number); const date = new Date(year,m-1+offset,1); return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0"); }

export function suggestFirstInvoiceMonth(purchaseDate: string, card?: Card) {
 const purchasedMonth=purchaseDate.slice(0,7);
 const purchaseDay=Number(purchaseDate.slice(8,10));
 return card&&purchaseDay>card.closingDay?addMonths(purchasedMonth,1):purchasedMonth;
}
