import type { DashboardDeepLink, DashboardSection } from './types';

const sectionMap: Record<string, DashboardSection> = {
  sales: 'Продажи',
  finance: 'Деньги',
  catalog: 'Товары',
  inventory: 'Инвентаризация',
};

export function parseDashboardDeepLink(search: string): DashboardDeepLink {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const section = sectionMap[params.get('section') || ''];
  const action = params.get('action') === 'new-sale' ? 'new-sale' : undefined;
  return { ...(section ? { section } : {}), ...(action ? { action } : {}) };
}
