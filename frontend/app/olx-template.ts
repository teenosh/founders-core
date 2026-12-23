export type OlxDraft = { title: string; description: string; price: number | null; city: string; warrantyMonths: number; version: number };
export function olxDescription({ name, price, warrantyMonths = 6, available = true, condition = '', equipment = '', components = [] }: {
  name: string; price: number | null; warrantyMonths?: number; available?: boolean; condition?: string; equipment?: string; components?: string[];
}) {
  const priceLabel = price === null || price <= 0 ? '[укажите цену]' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(price);
  const warranty = warrantyMonths === 12 ? '1 год' : warrantyMonths === 6 ? '6 месяцев' : `${warrantyMonths} мес.`;
  return [
    'Подписывайтесь на наш телеграмм канал, чтобы первыми узнавать о поступлении нового товара и скидок: founderspckz',
    '', available ? 'В наличии' : 'Наличие уточняется', '', name, ...(components.length ? ['', ...components] : []),
    ...(condition || equipment ? ['', ...[condition, equipment].filter(Boolean).map((value) => `- ${value}`)] : []),
    '', `Цена: ${priceLabel} тг`, ...(warrantyMonths ? [`Гарантия ${warranty}`] : []),
    'Есть рассрочка 0-0-12, 0-0-24.', 'Есть Trade-In', '',
    '2ГИС - Founders PC, БЦ Business Hall 411 офис', '#Астана, отправка по всей стране',
  ].join('\n');
}
export function initialOlxDraft(product: { name: string; salePrice: number; quantity: number; availableQuantity?: number }): OlxDraft {
  const price = product.salePrice > 0 ? product.salePrice : null;
  return { title: product.name.slice(0, 70), description: olxDescription({ name: product.name, price, available: (product.availableQuantity ?? product.quantity) > 0 }), price, city: 'Астана', warrantyMonths: 6, version: 0 };
}
export function updateOlxDraft<K extends keyof OlxDraft>(draft: OlxDraft, field: K, value: OlxDraft[K]): OlxDraft {
  let description = draft.description;
  if (field === 'price') description = description.replace(/^Цена:.*$/mu, `Цена: ${value === null || Number(value) <= 0 ? '[укажите цену]' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value))} тг`);
  if (field === 'warrantyMonths') {
    const months = Number(value);
    const warranty = months === 12 ? '1 год' : months === 6 ? '6 месяцев' : `${months} мес.`;
    description = description.replace(/^Гарантия.*\n?/mu, months > 0 ? `Гарантия ${warranty}\n` : '');
    if (months > 0 && !/^Гарантия/mu.test(description)) description = description.replace(/^(Есть рассрочка)/mu, `Гарантия ${warranty}\n$1`);
  }
  if (field === 'city') description = description.replace(/^#.+, отправка по всей стране$/mu, `#${String(value).trim()}, отправка по всей стране`);
  return { ...draft, [field]: value, ...(field === 'description' ? {} : { description }) };
}
