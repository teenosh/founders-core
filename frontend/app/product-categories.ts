export const PRODUCT_CATEGORIES = [
  'Видеокарты',
  'Процессоры',
  'Материнские платы',
  'ОЗУ DDR4',
  'ОЗУ DDR5',
  'SSD M.2',
  'Блоки питания',
  'Корпуса',
  'Охлаждение',
  'Мониторы',
  'Ноутбуки',
  'Периферия',
  'Кабели и адаптеры',
  'Прочее',
] as const;

export function productCategoryOptions(existing: Array<string | null | undefined> = []) {
  return [...new Set([...PRODUCT_CATEGORIES, ...existing.filter((value): value is string => Boolean(value?.trim()))])]
    .sort((left, right) => left.localeCompare(right, 'ru'));
}
