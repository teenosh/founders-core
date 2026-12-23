import type { Product } from './types';

/** Group only the filtered records, preserving the selected ordering within each shelf. */
export function groupCatalogProducts(products: Product[], categories: readonly string[] = []) {
  const groups = new Map<string, Product[]>();
  for (const product of products) {
    const group = groups.get(product.category);
    if (group) group.push(product);
    else groups.set(product.category, [product]);
  }
  const order = (name: string) => { const index = categories.indexOf(name); return index < 0 ? categories.length : index; };
  return [...groups.entries()].sort(([left], [right]) => order(left) - order(right) || left.localeCompare(right, 'ru'))
    .map(([category, products]) => ({ category, products }));
}

export type StockFilter = 'active' | 'in_stock' | 'incoming' | 'repair' | 'defective' | 'in_build' | 'reserved' | 'incomplete' | 'out' | 'archived';
export type SortMode = 'category' | 'name' | 'quantity_desc' | 'value_desc';

/** Available quantity stays in its own column; other states are never counted as ready stock. */
export function catalogAvailability(product: Product): string {
  if (product.archived) return 'Архив';
  const details: string[] = [];
  if (product.reservedQuantity) details.push(`Свободно: ${product.availableQuantity ?? product.quantity - product.reservedQuantity}`, `В ПК: ${product.reservedQuantity}`);
  // incomingQuantity already includes in_transit records as well as pending purchases.
  if (product.incomingQuantity > 0) details.push(`В пути: ${product.incomingQuantity}`);
  const labels = { repair: 'Ремонт', in_build: 'В сборке', reserved: 'Резерв', defective: 'Брак' } as const;
  for (const [status, label] of Object.entries(labels)) {
    const quantity = product.statusCounts[status as keyof typeof labels] || 0;
    if (quantity > 0) details.push(`${label}: ${quantity}`);
  }
  if (product.lowStock) details.push('Ниже порога');
  return details.join(' · ') || (product.quantity > 0 ? 'В наличии' : 'Нет в наличии');
}

/** Category counts and the list use the same search/status scope. Never mutate source data. */
export function filterCatalogContext(products: Product[], query: string, status: StockFilter): Product[] {
  const normalized = query.trim().toLocaleLowerCase('ru');
  return products.filter((item) => {
    if (normalized) {
      const matches = (value: string) => value.toLocaleLowerCase('ru').includes(normalized);
      if (![item.sku, item.name, item.category].some(matches)
          && !item.inventoryRecords.some((record) => matches(record.barcode || '') || matches(record.supplierName || '') || record.serialNumbers.some(matches))) return false;
    }
    if (status === 'active') return !item.archived;
    if (status === 'archived') return item.archived;
    if (item.archived) return false;
    if (status === 'in_stock') return (item.availableQuantity ?? item.quantity) > 0;
    if (status === 'in_build' && (item.reservedQuantity || 0) > 0) return true;
    if (status === 'incoming') return item.incomingQuantity > 0;
    if (['repair', 'defective', 'in_build', 'reserved'].includes(status)) return Number(item.statusCounts[status as 'repair' | 'defective' | 'in_build' | 'reserved'] || 0) > 0;
    if (status === 'incomplete') return item.missingCount > 0;
    return item.quantity === 0 && item.incomingQuantity === 0;
  });
}

export function sortCatalogProducts(products: Product[], category: string, sort: SortMode): Product[] {
  return products.filter((item) => category === 'all' || item.category === category).sort((left, right) => {
    if (sort === 'quantity_desc') return right.quantity - left.quantity || left.name.localeCompare(right.name, 'ru');
    if (sort === 'value_desc') return (right.stockValue || 0) - (left.stockValue || 0) || left.name.localeCompare(right.name, 'ru');
    if (sort === 'name') return left.name.localeCompare(right.name, 'ru');
    return left.category.localeCompare(right.category, 'ru') || left.name.localeCompare(right.name, 'ru');
  });
}
