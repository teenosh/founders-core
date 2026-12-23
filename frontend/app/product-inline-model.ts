import type { InventoryRecord, Product } from './types';

export type ProductDetailsProduct = Product & { version?: string };
export type ProductFields = {
  name: string; category: string; purchasePrice: string; salePrice: string;
  minimumQuantity: string; trackingMode: Product['trackingMode'];
};
export type RecordFields = {
  serialNumbers: string; barcode: string; basePurchasePrice: string; deliveryCostTotal: string;
  supplierName: string; purchasedAt: string; plannedSalePrice: string; comment: string; photoFilename: string;
};
export type ProductDetailsDraft = { product: ProductFields; records: Record<string, RecordFields> };
const numberText = (value: number | null) => value === null ? '' : String(value);

function recordFields(record: InventoryRecord): RecordFields {
  return {
    serialNumbers: record.serialNumbers.join('\n'), barcode: record.barcode || '',
    basePurchasePrice: numberText(record.basePurchasePrice), deliveryCostTotal: numberText(record.deliveryCostTotal),
    supplierName: record.supplierName || '', purchasedAt: record.purchasedAt?.slice(0, 10) || '',
    plannedSalePrice: numberText(record.plannedSalePrice), comment: record.comment || '', photoFilename: record.photoFilename || '',
  };
}

export function productDetailsDraft(product: Product): ProductDetailsDraft {
  return {
    product: { name: product.name, category: product.category, purchasePrice: numberText(product.purchasePrice),
      salePrice: numberText(product.salePrice), minimumQuantity: String(product.minimumQuantity), trackingMode: product.trackingMode },
    records: Object.fromEntries(product.inventoryRecords.map(record => [record.id, recordFields(record)])),
  };
}

export function hasProductDetailsChanges(product: Product, draft: ProductDetailsDraft): boolean {
  return JSON.stringify(productDetailsDraft(product)) !== JSON.stringify(draft);
}

function optionalAmount(value: string, label: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(`${label}: укажите целую сумму от нуля или оставьте поле пустым`);
  return amount;
}

/** One request contains only changed entities; the backend applies them in one transaction. */
export function productDetailsChanges(source: ProductDetailsProduct, draft: ProductDetailsDraft) {
  const original = productDetailsDraft(source);
  const changedProduct = JSON.stringify(original.product) !== JSON.stringify(draft.product);
  if (changedProduct && !source.version) throw new Error('Обновите карточку перед сохранением изменений товара');
  if (changedProduct && (!draft.product.name.trim() || !draft.product.category.trim())) throw new Error('Укажите название и категорию товара');
  const inventoryRecords = source.inventoryRecords.filter(record => JSON.stringify(original.records[record.id]) !== JSON.stringify(draft.records[record.id])).map(record => {
    const fields = draft.records[record.id];
    if (!fields) throw new Error('Данные партии потеряны. Откройте карточку повторно');
    const serialNumbers = fields.serialNumbers.split(/[\n,;]+/u).map(value => value.trim()).filter(Boolean);
    if (serialNumbers.length > record.originalQuantity) throw new Error(`Партия: можно указать не больше ${record.originalQuantity} серийных номеров`);
    return {
      id: record.id, version: record.version, serialNumbers, barcode: fields.barcode || null,
      basePurchasePrice: optionalAmount(fields.basePurchasePrice, 'Цена покупки'),
      deliveryCostTotal: optionalAmount(fields.deliveryCostTotal, 'Доставка / карго'),
      plannedSalePrice: optionalAmount(fields.plannedSalePrice, 'Плановая цена продажи'),
      supplierName: fields.supplierName || null, purchasedAt: fields.purchasedAt || null,
      comment: fields.comment || null, photoFilename: fields.photoFilename || null,
    };
  });
  return {
    product: changedProduct ? {
      version: source.version, sku: source.sku, unit: source.unit, name: draft.product.name, category: draft.product.category,
      ...(source.inventoryRecords.length ? {} : { purchasePrice: optionalAmount(draft.product.purchasePrice, 'Справочная цена покупки') }),
      salePrice: optionalAmount(draft.product.salePrice, 'Цена продажи') ?? 0,
      minimumQuantity: optionalAmount(draft.product.minimumQuantity, 'Порог уведомления') ?? 0,
      trackingMode: draft.product.trackingMode,
    } : null,
    inventoryRecords,
  };
}
