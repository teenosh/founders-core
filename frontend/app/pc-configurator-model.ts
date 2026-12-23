import type { Product } from './types';

export type PcPart = { productId: string; quantity: number; unitIds: string[] };
export type PcConfiguration = { name: string; price: string; parts: PcPart[] };
export const emptyPcConfiguration: PcConfiguration = { name: '', price: '', parts: [] };
export const availableStock = (product: Pick<Product, 'quantity' | 'availableQuantity'>) => product.availableQuantity ?? product.quantity;
export const PC_SLOTS = [
  ['cpu', 'Процессор'], ['gpu', 'Видеокарта'], ['board', 'Материнская плата'],
  ['ram', 'Оперативная память'], ['storage', 'Накопители'], ['psu', 'Блок питания'],
  ['case', 'Корпус'], ['cooling', 'Охлаждение'], ['other', 'Другие комплектующие'],
] as const;

export function pcSlot(category: string) {
  const value = category.toLocaleLowerCase('ru');
  if (/процессор|cpu/.test(value)) return 'cpu';
  if (/видеокарт|gpu/.test(value)) return 'gpu';
  if (/материн|мат\.? плат/.test(value)) return 'board';
  if (/озу|память|ddr|ram/.test(value)) return 'ram';
  if (/ssd|hdd|накопител|ж[её]стк/.test(value)) return 'storage';
  if (/блок.*пит|бп|psu/.test(value)) return 'psu';
  if (/корпус/.test(value)) return 'case';
  if (/охлажд|кулер|водян|сжо/.test(value)) return 'cooling';
  return 'other';
}

export function pcEstimatedCost(parts: PcPart[], products: Product[]): number | null {
  let total = 0;
  for (const part of parts) {
    const product = products.find((item) => item.id === part.productId);
    if (!product || product.stockValue === null || product.quantity <= 0
        || product.inventoryRecords.some((record) => record.status === 'in_stock' && !record.basePurchasePriceKnown)) return null;
    total += product.stockValue / product.quantity * part.quantity;
  }
  return Math.round(total);
}

/** Matches backend allocation of the remaining return value (not rounded unitPrice). */
export function returnLineAmount(item: { availableToReturn: number; availableReturnAmount?: number | null; unitPrice: number | null }, quantity: number) {
  if (quantity < 1 || item.availableToReturn < 1) return 0;
  const amount = item.availableReturnAmount;
  if (amount === undefined || amount === null) return quantity * (item.unitPrice || 0);
  return Math.floor(amount / item.availableToReturn) * quantity + Math.min(amount % item.availableToReturn, quantity);
}
