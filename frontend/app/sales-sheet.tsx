'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';
import { manualSaleAmount, ManualSaleEditor, type ManualSale, type ManualSalesData } from './manual-sale-editor';
import { saleTaxFromBase, saleTaxIsManual } from './sale-tax';
import type { OperationDocument, OperationsData, SessionUser } from './types';

type SaleView = 'completed' | 'cancelled' | 'open' | 'archive';
type Source = 'live' | 'excel' | 'manual';
type LiveSale = OperationDocument & { date?: string; category?: string | null; paymentMethod?: string | null };
type SalesPage = OperationsData & { operations: LiveSale[]; pagination: { limit: number; offset: number; total: number; hasMore: boolean } };
type ArchiveRow = {
  id: string; sourceRow: number; date: string; name: string; buyer?: string; category: string;
  paymentMethod: string; note: string; kind: string; reviewStatus: string; sourceStatus?: string;
  revenue: number | null; cost: number | null; taxableBase: number | null; accrued: number | null;
  profit: number | null; calculatedProfit: number | null; scriptTax: number | null;
  margin?: number | string | null; issues: string[]; missing: string[];
  acceptedHistorical?: boolean; sourceName?: string; warranty?: ArchiveWarranty | null;
};
type ArchiveWarranty = { id: string; sourceRow: number; date: string | null; name: string; buyer: string; contact: string;
  number: string; savedDays: number | null; sourceStatus: string; deliveryStatus: string; expiresAt: string | null; remainingDays: number | null };
type ArchiveSource = { id: string; sourceName: string; importedAt: string; rowCount: number };
type ArchiveData = {
  sources: ArchiveSource[]; selectedSourceId: string | null;
  report: null | { rows: ArchiveRow[]; invalidDateRows: number; invalidDateSourceRows: number[] };
  warranties?: ArchiveWarranty[];
};
type SheetRow = {
  id: string; source: Source; date: string; timestamp: string; name: string; buyer: string;
  category: string; paymentMethod: string; note: string; number: string; status: string;
  cost: number | null; revenue: number | null; taxableBase: number | null; tax: number | null;
  profit: number | null; margin: number | string | null; itemCount: number;
  archive?: ArchiveRow;
  manual?: ManualSale;
};
type Filters = { query: string; period: string; category: string; payment: string; issues: boolean };
type InlineField = 'cost' | 'revenue' | 'taxableBase' | 'taxAmount';
type InlineDraft = { base: ManualSale; values: Partial<Record<InlineField, string>>; userId: string; taxManual?: boolean };
type InlineAttempt = { signature: string; key: string };
const inlineLabels: Record<InlineField, string> = { cost: 'Себестоимость', revenue: 'Продажа', taxableBase: 'Сумма для налога', taxAmount: 'Налог' };
// The dashboard switches sections by unmounting them. Keep unsaved cells and uncertain
// request keys in this tab's memory, scoped to the user; never write customer data to storage.
const inlineMemory = new Map<string, { drafts: Record<string, InlineDraft>; attempts: Map<string, InlineAttempt> }>();
const emptyFilters: Filters = { query: '', period: '', category: '', payment: '', issues: false };
const viewLabels: Record<SaleView, string> = { completed: 'Продажи', cancelled: 'Отменено', open: 'Проверить старые', archive: 'Корзина' };
const statusLabels: Record<string, string> = { draft: 'Черновик', pending: 'Ждёт оплаты', paid: 'Продано', partial: 'Частично', overdue: 'Просрочено', cancelled: 'Отменено', closed: 'Продано' };
const reviewLabels: Record<string, string> = { approved: 'Проверена', ignored: 'Пропущена при разборе импорта', review: 'Требует проверки', ready: 'Готова к проверке', pending: 'Ожидает проверки', conflict: 'Требует проверки', rejected: 'Отклонена' };
const fieldLabels: Record<string, string> = { revenue: 'цена продажи', cost: 'себестоимость', taxableBase: 'база налога', accrued: 'налог', profit: 'прибыль' };
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 });
const rowPlural = new Intl.PluralRules('ru-RU');
function rowCountLabel(count: number) {
  const form = rowPlural.select(count);
  return `${numberFormat.format(count)} ${form === 'one' ? 'запись' : form === 'few' ? 'записи' : 'записей'}`;
}
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const businessDateFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Almaty' });

export function sheetMoney(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? numberFormat.format(value) : '—';
}

/** Do not resend the rest of the record: its date, contacts and notes belong to the saved source. */
export function sheetInlinePatch(draft: InlineDraft) {
  return Object.fromEntries(Object.entries(draft.values).map(([key, value]) => [key, manualSaleAmount(value, inlineLabels[key as InlineField])])) as Partial<Record<InlineField, number | null>>;
}

function inlineValue(draft: InlineDraft, field: InlineField) {
  return draft.values[field] ?? (draft.base[field] === null ? '' : String(draft.base[field]));
}

function inlineValues(draft: InlineDraft, updates: Partial<Record<InlineField, string>>) {
  const values = { ...draft.values, ...updates };
  for (const field of Object.keys(updates) as InlineField[]) {
    try { if (manualSaleAmount(values[field]!) === draft.base[field]) delete values[field]; } catch { /* Invalid input stays visible and blocks Save. */ }
  }
  return values;
}

export function sheetInlineDraft(entry: ManualSale, userId: string, existing?: InlineDraft): InlineDraft {
  if (!existing || existing.userId !== userId) return { base: entry, values: {}, userId };
  // Mode-only preferences can follow the latest saved record. Value edits keep
  // their original version so they cannot overwrite a concurrent update.
  return Object.keys(existing.values).length ? existing : { ...existing, base: entry };
}

export function sheetInlineEdit(draft: InlineDraft, field: InlineField, value: string): InlineDraft {
  const taxManual = field === 'taxAmount' || (draft.taxManual ?? saleTaxIsManual(
    draft.base.taxableBase === null ? '' : String(draft.base.taxableBase),
    draft.base.taxAmount === null ? '' : String(draft.base.taxAmount)));
  const updates: Partial<Record<InlineField, string>> = { [field]: value };
  if (field === 'taxableBase' && !taxManual) {
    const calculated = value.trim() ? saleTaxFromBase(value) : '';
    if (calculated !== null) updates.taxAmount = calculated;
  }
  return { ...draft, taxManual, values: inlineValues(draft, updates) };
}

export function sheetInlineAutoTax(draft: InlineDraft): InlineDraft {
  const calculated = saleTaxFromBase(inlineValue(draft, 'taxableBase'));
  return calculated === null ? draft : { ...draft, taxManual: false, values: inlineValues(draft, { taxAmount: calculated }) };
}

export function sheetInlineProfit(draft: InlineDraft) {
  try {
    const entry = { ...draft.base, ...sheetInlinePatch(draft) };
    if ([entry.revenue, entry.cost, entry.taxAmount].some(value => value === null || !Number.isFinite(value))) return null;
    return (Math.round(entry.revenue! * 100) - Math.round(entry.cost! * 100) - Math.round(entry.taxAmount! * 100)
      - Math.round((entry.fee ?? 0) * 100) - Math.round((entry.expenses ?? 0) * 100)) / 100;
  } catch { return null; }
}

export function sheetTotals(rows: SheetRow[]) {
  // Sum saved, included records only. Draft values and unresolved historical rows do not silently become income.
  const included = rows.filter(row => row.manual ? row.manual.financialConfirmed && !row.manual.archived
    : row.archive ? row.archive.acceptedHistorical || row.archive.reviewStatus === 'approved' : row.status === 'Продано');
  const sum = (key: 'revenue' | 'tax' | 'profit') => included.reduce((total, row) =>
    total + (typeof row[key] === 'number' && Number.isFinite(row[key]) && !(key === 'revenue' && row.manual?.kind === 'bonus_income') ? Math.round(row[key]! * 100) : 0), 0) / 100;
  return { revenue: sum('revenue'), tax: sum('tax'), profit: sum('profit'), count: included.length };
}

export async function saveSheetDrafts(drafts: InlineDraft[], attempts: Map<string, InlineAttempt>,
  send: (id: string, body: Record<string, unknown>) => Promise<{ entry: ManualSale }>, onSaved: (entry: ManualSale) => void) {
  // Validate the whole batch before the first request. Successful rows are removed independently,
  // so a later network failure cannot revert them or replay them with a new request key.
  const prepared = drafts.map(draft => ({ draft, patch: sheetInlinePatch(draft) })).filter(({ patch }) => Object.keys(patch).length);
  for (const { draft, patch } of prepared) {
    const signature = JSON.stringify({ ...patch, version: draft.base.version });
    const attemptKey = `${draft.userId}:${draft.base.id}`;
    let attempt = attempts.get(attemptKey);
    if (attempt?.signature !== signature) { attempt = { signature, key: crypto.randomUUID() }; attempts.set(attemptKey, attempt); }
    const result = await send(draft.base.id, { ...patch, version: draft.base.version, requestKey: attempt.key });
    if (result.entry?.id !== draft.base.id || !Number.isSafeInteger(result.entry.version) || result.entry.version <= draft.base.version) throw new Error('Сервер не подтвердил сохранение строки. Повторите попытку.');
    onSaved(result.entry);
    attempts.delete(attemptKey);
  }
}

function dayLabel(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('.') : 'Без даты'; }
function monthLabel(value: string) { return /^\d{4}-\d{2}$/.test(value) ? monthFormat.format(new Date(`${value}-01T00:00:00Z`)) : 'Без даты'; }
function businessDay(value: string) {
  if (!Number.isFinite(Date.parse(value))) return '';
  const parts = businessDateFormat.formatToParts(new Date(value));
  return ['year', 'month', 'day'].map((name) => parts.find((part) => part.type === name)?.value).join('-');
}

export function liveSheetRows(rows: LiveSale[]): SheetRow[] {
  return rows.map((row) => ({
    id: row.id, source: 'live', date: row.date || businessDay(row.occurredAt), timestamp: row.occurredAt,
    name: row.pcName || row.productName || 'Без товарной позиции', buyer: row.clientName || '',
    category: row.category || '', paymentMethod: row.paymentMethod || '', note: row.note || '',
    number: row.number, status: statusLabels[row.status] || row.status,
    cost: row.costAmount, revenue: row.totalAmount, taxableBase: row.taxableAmount, tax: row.taxAmount,
    profit: row.profit, margin: row.profit !== null && row.totalAmount !== null && row.totalAmount > 0 ? row.profit / row.totalAmount : null,
    itemCount: row.pcName ? 1 : row.itemCount,
  }));
}

export function archiveSheetRows(rows: ArchiveRow[]): SheetRow[] {
  return rows.map((row) => ({
    id: row.id, source: 'excel', date: row.date, timestamp: row.date, name: row.name,
    buyer: row.buyer || '', category: row.category, paymentMethod: row.paymentMethod, note: row.note,
    number: `Строка ${row.sourceRow}`, status: row.sourceStatus || '', cost: row.cost, revenue: row.revenue,
    taxableBase: row.taxableBase, tax: row.accrued, profit: row.profit, margin: row.margin ?? null,
    itemCount: 1, archive: row,
  }));
}

export function manualSheetRows(rows: ManualSale[]): SheetRow[] {
  return rows.map((row) => ({
    id: row.id, source: 'manual', date: row.date || businessDay(row.occurredAt), timestamp: row.occurredAt,
    name: row.title, buyer: row.buyer, category: row.category, paymentMethod: row.paymentMethod, note: row.note,
    number: row.number, status: row.archived ? 'В корзине' : row.financialConfirmed ? '' : 'Заполнить данные',
    cost: row.cost, revenue: row.revenue, taxableBase: row.taxableBase, tax: row.taxAmount,
    profit: row.financialConfirmed ? row.profit : null,
    margin: row.financialConfirmed && row.profit !== null && row.revenue !== null && row.revenue > 0 ? row.profit / row.revenue : null,
    itemCount: 1, manual: row,
  }));
}

export function mergeSheetRows(liveRows: LiveSale[], historicalRows: ArchiveRow[], manualRows: ManualSale[] = []): SheetRow[] {
  const seen = new Set<string>();
  // IDs identify source facts. Similar dates, products or amounts are not proof
  // of a duplicate sale, and two workbook snapshots must never be merged here.
  return [...liveSheetRows(liveRows), ...archiveSheetRows(historicalRows), ...manualSheetRows(manualRows)].filter((row) => {
    const key = `${row.source}:${row.id}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

export function sheetMargin(row: Pick<SheetRow, 'source' | 'margin'>) {
  if (row.margin === null || row.margin === undefined || row.margin === '') return '—';
  if (typeof row.margin === 'string') return row.margin;
  if (!Number.isFinite(row.margin)) return '—';
  // The source workbook's K column was verified as 0.00%: numeric values are fractions.
  return percentFormat.format(row.margin);
}

export function filterSheetRows(rows: SheetRow[], filters: Filters) {
  const query = filters.query.trim().toLocaleLowerCase('ru-RU');
  return rows.filter((row) => (!filters.period || row.date.startsWith(filters.period))
    && (!filters.category || row.category === filters.category)
    && (!filters.payment || row.paymentMethod === filters.payment)
    && (!filters.issues || Boolean(row.archive?.issues.length) || Boolean(row.manual && !row.manual.financialConfirmed))
    && (!query || [row.number, row.name, row.buyer, row.category, row.paymentMethod, row.note, row.status, row.manual?.sourceText || '', row.manual?.contact || '', row.manual?.serialNumbers || ''].some((value) => value.toLocaleLowerCase('ru-RU').includes(query))))
    .sort((a, b) => b.date.localeCompare(a.date) || (Date.parse(b.timestamp) - Date.parse(a.timestamp) || 0) || (b.archive?.sourceRow ?? 0) - (a.archive?.sourceRow ?? 0));
}

export async function fetchSalesRows(
  request: (url: string, options: RequestInit) => Promise<SalesPage>, view: SaleView,
  signal: AbortSignal, onProgress: (count: number, total: number) => void,
): Promise<LiveSale[]> {
  const rows: LiveSale[] = [];
  const seen = new Set<string>();
  let offset = 0;
  // Fetch every page before applying local category/payment filters. A partial page is not a full register.
  while (!signal.aborted) {
    const params = new URLSearchParams({ type: 'sale', saleView: view === 'archive' ? 'all' : view, archive: view === 'archive' ? '1' : '0', limit: '200', offset: String(offset) });
    const page = await request(`/api/operations?${params}`, { signal });
    if (signal.aborted) return [];
    const pagination = page.pagination;
    if (!pagination || pagination.offset !== offset || typeof pagination.hasMore !== 'boolean' || !Number.isSafeInteger(pagination.total) || pagination.total < 0) {
      throw new Error('Сервер не подтвердил полноту списка продаж. Обновите страницу и попробуйте ещё раз.');
    }
    for (const row of page.operations) {
      if (seen.has(row.id)) throw new Error('Список продаж изменился во время загрузки. Нажмите «Повторить».');
      seen.add(row.id); rows.push(row);
    }
    onProgress(rows.length, pagination.total);
    if (!pagination.hasMore) {
      if (rows.length !== pagination.total) throw new Error('Список продаж изменился во время загрузки. Нажмите «Повторить».');
      return rows;
    }
    if (page.operations.length === 0 || rows.length >= pagination.total) throw new Error('Не удалось загрузить все продажи. Нажмите «Повторить».');
    offset += page.operations.length;
  }
  return [];
}

export function SalesSheet({ user, onCreate, onOpenOperation, refreshKey = 0 }: {
  user: SessionUser; onCreate: () => void; onOpenOperation: (id: string) => void; refreshKey?: number;
}) {
  const canReadArchive = user.canViewFinance && ['owner', 'admin', 'manager'].includes(user.role);
  const [source, setSource] = useState<'live' | 'excel'>('live');
  const activeSource = canReadArchive ? source : 'live';
  const [view, setView] = useState<SaleView>('completed');
  const [liveRows, setLiveRows] = useState<LiveSale[]>([]);
  const [archive, setArchive] = useState<ArchiveData | null>(null);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [expanded, setExpanded] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [retry, setRetry] = useState(0);
  const requestKey = JSON.stringify([activeSource, canReadArchive, view, refreshKey, retry, user.id, user.role]);
  const [loadState, setLoadState] = useState({ key: '', loading: true, progress: '', error: '' });
  const loading = loadState.key !== requestKey || loadState.loading;
  const progress = loadState.key === requestKey ? loadState.progress : '';
  const error = loadState.key === requestKey ? loadState.error : '';
  const [selectedArchiveRow, setSelectedArchiveRow] = useState<ArchiveRow | null>(null);
  const [manualRows, setManualRows] = useState<ManualSale[]>([]);
  const [selectedManualRow, setSelectedManualRow] = useState<ManualSale | null>(null);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, InlineDraft>>(() => inlineMemory.get(user.id)?.drafts || {});
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const saveGuard = useRef(false);
  const attempts = useRef(inlineMemory.get(user.id)?.attempts || new Map<string, InlineAttempt>());
  const ownDrafts = Object.values(inlineDrafts).filter(draft => draft.userId === user.id && Object.keys(draft.values).length);
  const changedCells = ownDrafts.reduce((sum, draft) => sum + Object.keys(draft.values).length, 0);

  useEffect(() => {
    if (!changedCells) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changedCells]);

  useEffect(() => {
    const controller = new AbortController();
    const pending = Promise.all([
      canReadArchive && (activeSource === 'excel' || view === 'completed')
        ? requestJson<ArchiveData>('/api/sales/history', { signal: controller.signal })
          .then((result) => { if (!controller.signal.aborted) setArchive(result); }) : Promise.resolve(),
      activeSource === 'live' ? fetchSalesRows((url, options) => requestJson<SalesPage>(url, options), view, controller.signal, (count, total) => {
        if (!controller.signal.aborted) setLoadState({ key: requestKey, loading: true, progress: `${numberFormat.format(count)} из ${numberFormat.format(total)}`, error: '' });
      }).then((result) => { if (!controller.signal.aborted) setLiveRows(result); }) : Promise.resolve(),
      canReadArchive && activeSource === 'live' && (view === 'completed' || view === 'archive')
        ? requestJson<ManualSalesData>(`/api/manual-sales${view === 'archive' ? '?archived=1' : ''}`, { signal: controller.signal })
          .then((result) => { if (!controller.signal.aborted) setManualRows(result.entries); }) : Promise.resolve(),
    ]);
    void pending.then(() => {
      if (!controller.signal.aborted) setLoadState({ key: requestKey, loading: false, progress: '', error: '' });
    }).catch((caught) => {
      if (!controller.signal.aborted) setLoadState({ key: requestKey, loading: false, progress: '', error: caught instanceof Error ? caught.message : 'Не удалось загрузить продажи' });
    });
    return () => controller.abort();
  }, [activeSource, canReadArchive, view, requestKey]);

  const rows = useMemo(() => activeSource === 'excel' ? archiveSheetRows(archive?.report?.rows || [])
    : mergeSheetRows(liveRows, canReadArchive && view === 'completed' ? archive?.report?.rows || [] : [], canReadArchive && (view === 'completed' || view === 'archive') ? manualRows : []), [activeSource, archive, liveRows, manualRows, canReadArchive, view]);
  const visible = useMemo(() => filterSheetRows(rows, filters), [rows, filters]);
  const months = [...new Set(rows.map((row) => row.date.slice(0, 7)).filter(Boolean))].sort().reverse();
  const years = [...new Set(months.map((month) => month.slice(0, 4)))];
  const categories = [...new Set(rows.map((row) => row.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  const payments = [...new Set(rows.map((row) => row.paymentMethod).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  const selectedSource = archive?.sources.find((item) => item.id === archive.selectedSourceId);
  const filtered = Boolean(filters.query || filters.period || filters.category || filters.payment || filters.issues);
  const additionalFilterCount = Number(Boolean(filters.category)) + Number(Boolean(filters.payment)) + Number(filters.issues);
  const columnCount = expanded ? 12 : 7;
  const totals = sheetTotals(visible);
  const groups: { month: string; rows: SheetRow[] }[] = [];
  for (const row of visible) {
    const month = row.date.slice(0, 7);
    if (groups.at(-1)?.month !== month) groups.push({ month, rows: [] });
    groups.at(-1)!.rows.push(row);
  }

  function changeSource(next: 'live' | 'excel') { setSource(next); setFilters(emptyFilters); setSelectedArchiveRow(null); setSelectedManualRow(null); }
  function updateFilter<K extends keyof Filters>(key: K, value: Filters[K]) { setFilters((current) => ({ ...current, [key]: value })); }
  function updateInline(entry: ManualSale, update: (draft: InlineDraft) => InlineDraft) {
    if (saving || entry.archived || !canReadArchive) return;
    setInlineDrafts(current => {
      const draft = sheetInlineDraft(entry, user.id, current[entry.id]);
      const next = Object.fromEntries(Object.entries(current).filter(([, item]) => item.userId === user.id));
      // Keep mode-only choices in memory without turning them into a financial write.
      next[entry.id] = update(draft);
      inlineMemory.set(user.id, { drafts: next, attempts: attempts.current });
      return next;
    });
    setSaveError(''); setSaveMessage('');
  }
  function editInline(entry: ManualSale, field: InlineField, value: string) { updateInline(entry, draft => sheetInlineEdit(draft, field, value)); }
  async function saveInline() {
    if (saveGuard.current || !ownDrafts.length || !canReadArchive) return;
    saveGuard.current = true; setSaving(true); setSaveError(''); setSaveMessage('');
    let saved = 0;
    try {
      await saveSheetDrafts(ownDrafts, attempts.current,
        (id, body) => requestJson<{ entry: ManualSale }>(`/api/manual-sales/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
        entry => {
          saved++;
          const memory = inlineMemory.get(user.id);
          if (memory) { const next = { ...memory.drafts }; delete next[entry.id]; inlineMemory.set(user.id, { drafts: next, attempts: attempts.current }); }
          setManualRows(current => current.map(row => row.id === entry.id ? entry : row));
          setInlineDrafts(current => { const next = { ...current }; delete next[entry.id]; return next; });
        });
      setSaveMessage(`Сохранено ${rowCountLabel(saved)}. Итоги обновлены.`);
    } catch (caught) {
      const conflict = (caught as { status?: number })?.status === 409;
      setSaveError(`${saved ? `Сохранено ${rowCountLabel(saved)}. ` : ''}${conflict ? 'Одна из продаж изменена в другом окне. Ваш ввод сохранён в строках. Сверьте данные, затем отмените правки и откройте актуальную запись.' : caught instanceof Error ? caught.message : 'Не удалось сохранить. Ваш ввод остался в таблице - повторите попытку.'}`);
    } finally { saveGuard.current = false; setSaving(false); }
  }
  function resetInline() {
    if (saving) return;
    inlineMemory.delete(user.id);
    setInlineDrafts({}); attempts.current.clear(); setSaveError(''); setSaveMessage('Несохранённые правки отменены.');
    setRetry(value => value + 1);
  }

  return <>
    <section className="page-heading sales-sheet-heading"><div><span className="sales-sheet-eyebrow">Учёт продаж</span><h1>Лист сделок</h1></div>{user.canViewFinance && !loading && !error && (activeSource === 'excel' || view === 'completed') && <div className="sales-sheet-hero-profit"><span>Прибыль по учтённым продажам</span><strong>{sheetMoney(totals.profit)} ₸</strong></div>}{user.canCreateOperations && <button type="button" className="primary-button" onClick={onCreate}>＋ Новая продажа</button>}</section>
    {user.canViewFinance && !loading && !error && (activeSource === 'excel' || view === 'completed') && <div className="sales-sheet-financial-summary"><span>Выручка <strong>{sheetMoney(totals.revenue)} ₸</strong></span><span>Начисленный налог <strong>{sheetMoney(totals.tax)} ₸</strong></span><span>{rowCountLabel(totals.count)} в итогах{changedCells ? ' · без несохранённых правок' : ''}</span></div>}
    <section className="panel sales-sheet-panel" aria-label="Таблица продаж">
      <div className="sales-sheet-toolbar">
        <div className="sales-sheet-sources" role="group" aria-label="Источник продаж">
          <button type="button" aria-pressed={activeSource === 'live'} onClick={() => changeSource('live')}>Все продажи</button>
          {canReadArchive && <button type="button" aria-pressed={activeSource === 'excel'} onClick={() => changeSource('excel')}>История из Excel</button>}
        </div>
        {activeSource === 'live' ? <label className="sales-sheet-view"><span className="sr-only">Статус продаж</span><select value={view} onChange={(event) => { setView(event.target.value as SaleView); setFilters(emptyFilters); }}>{Object.entries(viewLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          : selectedSource && <span className="sales-sheet-source sales-sheet-count">{selectedSource.sourceName}</span>}
      </div>
      <div className="sales-sheet-filters">
        <label className="sales-sheet-search"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg><span className="sr-only">Поиск по продажам</span><input type="search" value={filters.query} onChange={(event) => updateFilter('query', event.target.value)} placeholder="Найти товар, покупателя или комментарий" /></label>
        <label className="sales-sheet-period"><span className="sr-only">Период</span><select aria-label="Период" value={filters.period} onChange={(event) => updateFilter('period', event.target.value)}><option value="">За всё время</option>{years.map((year) => <optgroup key={year} label={year}><option value={year}>Весь {year} год</option>{months.filter((month) => month.startsWith(year)).map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}</optgroup>)}</select></label>
        <button type="button" className="sales-sheet-filter-toggle" aria-expanded={showFilters} aria-controls="sales-sheet-more-filters" onClick={() => setShowFilters((value) => !value)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" fill="var(--surface)" /><circle cx="15" cy="17" r="2" fill="var(--surface)" /></svg>Фильтры{additionalFilterCount > 0 && <span>{additionalFilterCount}</span>}</button>
        <div className="sales-sheet-density" role="group" aria-label="Вид таблицы"><button type="button" aria-pressed={!expanded} onClick={() => setExpanded(false)}>Обзор</button><button type="button" aria-pressed={expanded} onClick={() => setExpanded(true)}>Все столбцы</button></div>
      </div>
      <div id="sales-sheet-more-filters" className="sales-sheet-more-filters" hidden={!showFilters}>
        <label><span>Категория</span><select aria-label="Категория" value={filters.category} onChange={(event) => updateFilter('category', event.target.value)}><option value="">Все категории</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
        <label><span>Способ оплаты</span><select aria-label="Способ оплаты" value={filters.payment} onChange={(event) => updateFilter('payment', event.target.value)}><option value="">Любая оплата</option>{payments.map((payment) => <option key={payment} value={payment}>{payment}</option>)}</select></label>
      </div>
      <div className="sales-sheet-context"><span className="sales-sheet-count" aria-live="polite">{loading ? 'Загрузка…' : error ? '' : filtered ? `Найдено ${numberFormat.format(visible.length)} из ${numberFormat.format(rows.length)}` : rowCountLabel(rows.length)}</span>
        {filters.category && <button type="button" className="sales-sheet-chip" onClick={() => updateFilter('category', '')} aria-label={`Убрать категорию: ${filters.category}`}>{filters.category}<span aria-hidden="true">×</span></button>}
        {filters.payment && <button type="button" className="sales-sheet-chip" onClick={() => updateFilter('payment', '')} aria-label={`Убрать способ оплаты: ${filters.payment}`}>{filters.payment}<span aria-hidden="true">×</span></button>}
        {filters.issues && <button type="button" className="sales-sheet-chip" onClick={() => updateFilter('issues', false)} aria-label="Убрать фильтр замечаний">С замечаниями<span aria-hidden="true">×</span></button>}
        {filtered && <button type="button" className="sales-sheet-clear" onClick={() => setFilters(emptyFilters)}>Сбросить всё</button>}
        <span className="sales-sheet-open-hint">Суммы из заметок - прямо в ячейках · Название - подробности</span>
      </div>
      {activeSource === 'excel' && <details className="sales-sheet-source-note"><summary>История принята · исходные данные</summary><p>Суммы и даты сохранены как в таблице. Эти записи также включены в общий список продаж.</p></details>}
      {loading ? <div className="sales-sheet-empty" role="status"><strong>{activeSource === 'excel' ? 'Загружаем историю из Excel…' : 'Загружаем продажи…'}</strong>{progress && <span>{progress}</span>}</div>
        : error ? <div className="sales-sheet-empty" role="alert"><strong>{error}</strong><button type="button" className="secondary-button" onClick={() => setRetry((value) => value + 1)}>Повторить</button></div>
          : rows.length === 0 ? <div className="sales-sheet-empty"><strong>{activeSource === 'excel' ? archive?.sources.length ? 'В этом файле нет записей с корректной датой' : 'История из Excel ещё не загружена' : view === 'completed' ? 'Продаж пока нет' : 'В этом разделе нет продаж'}</strong><span>{activeSource === 'excel' ? 'Загрузите файл с листом «Продажи» в разделе «Импорт» или выберите другой файл.' : view === 'completed' ? 'Новая продажа появится здесь после сохранения.' : 'Выберите другой статус в меню над таблицей.'}</span></div>
            : <div className="sales-sheet-scroll" tabIndex={0} role="region" aria-label={expanded ? 'Продажи по датам; таблицу можно прокручивать вправо' : 'Обзор продаж по датам'}>
              <table className={`sales-sheet-table ${expanded ? 'sales-sheet-table-full' : 'sales-sheet-table-overview'}`}><caption className="sr-only">{activeSource === 'excel' ? `История продаж: ${selectedSource?.sourceName || 'выбранный файл'}` : 'Продажи на сайте'}. Все денежные суммы в тенге. Даты от новых к старым.</caption>
                <colgroup>{expanded && <col className="sales-sheet-date-col" />}<col className="sales-sheet-product-col" />{expanded && <><col className="sales-sheet-buyer-col" /><col className="sales-sheet-category-col" /><col className="sales-sheet-payment-col" /></>}<col className="sales-sheet-cost-col" /><col className="sales-sheet-amount-col" /><col className="sales-sheet-tax-base-col" /><col className="sales-sheet-tax-col" /><col className="sales-sheet-profit-col" />{expanded ? <><col className="sales-sheet-margin-col" /><col className="sales-sheet-note-col" /></> : <col className="sales-sheet-action-col" />}</colgroup>
                <thead><tr>{expanded && <th scope="col" className="sales-sheet-date">Дата <span aria-hidden="true">↓</span></th>}<th scope="col" className="sales-sheet-product">Продажа</th>{expanded && <><th scope="col" className="sales-sheet-buyer">Клиент</th><th scope="col">Категория</th><th scope="col">Оплата</th></>}<th scope="col" className="sales-sheet-number sales-sheet-cost">Себестоимость</th><th scope="col" className="sales-sheet-number">Продажа</th><th scope="col" className="sales-sheet-number sales-sheet-tax-base-heading">Сумма для налога</th><th scope="col" className="sales-sheet-number">Налог</th><th scope="col" className="sales-sheet-number">Прибыль</th>{expanded ? <><th scope="col" className="sales-sheet-number" title={activeSource === 'excel' ? 'Маржа сохранена в исходном файле' : 'Прибыль / сумма продажи × 100%'}>{activeSource === 'excel' ? 'Маржа · Excel' : 'Маржа'}</th><th scope="col">Комментарий</th></> : <th aria-label="Подробности" />}</tr></thead>
                {groups.map((group) => <tbody key={group.month}><tr className="sales-sheet-month"><th colSpan={columnCount} scope="rowgroup"><span>{monthLabel(group.month)}<small>{rowCountLabel(group.rows.length)}</small></span>{user.canViewFinance && (activeSource === 'excel' || view === 'completed') && <span className="sales-sheet-month-profit">Прибыль <b>{sheetMoney(sheetTotals(group.rows).profit)} ₸</b></span>}</th></tr>{group.rows.map((row) => <SalesSheetRow key={`${row.source}:${row.id}`} row={row} expanded={expanded} draft={inlineDrafts[row.id]?.userId === user.id ? inlineDrafts[row.id] : undefined} busy={saving} onEdit={canReadArchive && row.manual && !row.manual.archived ? (field, value) => editInline(row.manual!, field, value) : undefined} onAutoTax={canReadArchive && row.manual && !row.manual.archived ? () => updateInline(row.manual!, sheetInlineAutoTax) : undefined} onOpen={() => row.manual ? setSelectedManualRow(row.manual) : row.archive ? setSelectedArchiveRow(row.archive) : onOpenOperation(row.id)} />)}</tbody>)}
              </table>
              {visible.length === 0 && <div className="sales-sheet-empty"><strong>По этим фильтрам ничего не найдено</strong><button type="button" className="secondary-button" onClick={() => setFilters(emptyFilters)}>Сбросить фильтры</button></div>}
            </div>}
      {(changedCells > 0 || saveMessage || saveError) && <div className="sales-sheet-savebar"><div><span role="status">{saving ? 'Сохраняем…' : changedCells ? `${changedCells} ${changedCells === 1 ? 'ячейка изменена' : 'ячеек изменено'} · ${rowCountLabel(ownDrafts.length)}` : saveMessage}</span>{saveError && <p role="alert">{saveError}</p>}</div>{changedCells > 0 && <div className="sales-sheet-save-actions"><button type="button" className="secondary-button" disabled={saving} onClick={resetInline}>Отменить правки</button><button type="button" className="primary-button" disabled={saving} onClick={() => void saveInline()}>{saving ? 'Сохраняем…' : 'Сохранить изменения'}</button></div>}</div>}
      {!loading && !error && <footer className="sales-sheet-footer"><span>Суммы в ₸ · Пусто - неизвестно · 0 - нет налога или затрат{!user.canViewFinance ? ' · финансы скрыты для вашей роли' : ''}</span><span>{expanded ? 'Прокрутите вправо, чтобы увидеть все столбцы' : 'Налог: 3% от указанной суммы или вручную. Старые записи не пересчитываются.'}</span></footer>}
    </section>
    {!loading && !error && canReadArchive && (activeSource === 'excel' || view === 'completed') && Boolean(archive?.warranties?.length) && <details className="panel sales-sheet-warranties"><summary>Гарантии из старой таблицы · {archive!.warranties!.length}</summary><p>Сохранённые сведения о проданных ПК. Дни указаны на момент заполнения таблицы.</p><div className="table-scroll"><table><thead><tr><th>Дата / номер</th><th>Что продано / покупатель</th><th>Гарантия в таблице</th><th>Контакт</th></tr></thead><tbody>{archive!.warranties!.filter((row) => (!filters.period || row.date?.startsWith(filters.period)) && (!filters.query || `${row.name} ${row.buyer} ${row.number} ${row.contact}`.toLocaleLowerCase('ru').includes(filters.query.toLocaleLowerCase('ru')))).map((row) => <tr key={row.id}><td>{dayLabel(row.date || '')}<small>{row.number || '—'}</small></td><td>{row.name || '—'}<small>{row.buyer || '—'}</small></td><td>{row.sourceStatus || '—'}<small>{row.savedDays === null ? 'Срок не записан' : `Дней в таблице: ${row.savedDays}`}</small></td><td>{row.contact || '—'}</td></tr>)}</tbody></table></div></details>}
    {selectedArchiveRow && canReadArchive && <ArchiveSaleDetail row={selectedArchiveRow} source={selectedSource} onClose={() => setSelectedArchiveRow(null)} />}
    {selectedManualRow && canReadArchive && <ManualSaleEditor key={selectedManualRow.id} entry={selectedManualRow} onClose={() => setSelectedManualRow(null)} onSaved={() => {
      // The modal uses the saved record, so retire any earlier mode-only draft.
      const memory = inlineMemory.get(user.id);
      if (memory) { const drafts = { ...memory.drafts }; delete drafts[selectedManualRow.id]; inlineMemory.set(user.id, { ...memory, drafts }); }
      setInlineDrafts(current => { const next = { ...current }; delete next[selectedManualRow.id]; return next; });
      setSelectedManualRow(null); setRetry(value => value + 1);
    }} />}
  </>;
}

export function SalesSheetRow({ row, onOpen, expanded = false, draft, onEdit, onAutoTax, busy = false }: {
  row: SheetRow; onOpen: () => void; expanded?: boolean; draft?: InlineDraft;
  onEdit?: (field: InlineField, value: string) => void; onAutoTax?: () => void; busy?: boolean;
}) {
  const changed = Boolean(draft && Object.keys(draft.values).length);
  const profit = draft && changed ? sheetInlineProfit(draft) : row.profit;
  const currentTaxBase = draft?.values.taxableBase ?? (row.taxableBase === null ? '' : String(row.taxableBase));
  const invalidTaxBase = saleTaxFromBase(currentTaxBase) === null;
  const open = () => { if (!busy && !changed) onOpen(); };
  const amount = (field: InlineField, value: number | null) => onEdit ? <input className={`sales-sheet-inline-input${draft?.values[field] !== undefined ? ' is-edited' : ''}`}
    inputMode="decimal" aria-label={`${inlineLabels[field]}, ${row.number}, ${row.name}`} disabled={busy}
    value={draft?.values[field] ?? (value === null ? '' : String(value))} placeholder="Указать"
    onFocus={event => event.currentTarget.select()} onChange={event => onEdit(field, event.target.value)}
    onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const inputs = Array.from(event.currentTarget.closest('table')?.querySelectorAll<HTMLInputElement>(`input[data-money-field="${field}"]`) || []);
      inputs[inputs.indexOf(event.currentTarget) + (event.shiftKey ? -1 : 1)]?.focus();
    }} data-money-field={field} /> : <span className="sales-sheet-cell-primary">{sheetMoney(value)}</span>;
  const pc = /ПК|компьютер|сборк|системн/i.test(`${row.name} ${row.category}`);
  const label = `${row.manual ? 'Редактировать запись из заметки' : row.source === 'excel' ? 'Открыть строку Excel' : 'Открыть продажу'}: ${row.name}, ${row.number}`;
  return <tr className={`sales-sheet-row${changed ? ' sales-sheet-unsaved' : ''}`} onClick={event => {
    if ((event.target as HTMLElement).closest('button,input,select,textarea,a')) return;
    open();
  }}>
    {expanded && <td className="sales-sheet-date"><time dateTime={row.date}>{dayLabel(row.date)}</time></td>}
    <td className="sales-sheet-product"><div className="sales-sheet-product-layout">
      {!expanded && <span className="sales-sheet-product-icon" aria-hidden="true">{pc ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="5" y="5" width="14" height="14" rx="2" /><rect x="9" y="9" width="6" height="6" rx="1" /><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3" /></svg>}</span>}
      <div className="sales-sheet-product-copy"><button type="button" className="sales-sheet-open" aria-label={label} disabled={busy || changed} onClick={open} title={changed ? 'Сначала сохраните или отмените правки строки' : row.name}>
        <span className="sales-sheet-product-name">{row.name}{row.manual && row.manual.quantity !== null && row.manual.quantity > 1 ? ` · ${row.manual.quantity} шт.` : row.itemCount > 1 ? ` + ещё ${row.itemCount - 1}` : ''}</span>
      </button>
      {!expanded && <span className="sales-sheet-deal-context"><time dateTime={row.date}>{dayLabel(row.date)}</time>{row.note ? <span className="sales-sheet-note-preview" title={row.note}>{row.note}</span> : row.buyer ? <span title={row.buyer}>{row.buyer}</span> : row.paymentMethod ? <span>{row.paymentMethod}</span> : null}</span>}
      {(expanded || changed || row.manual?.kind === 'bonus_income' || row.archive?.kind === 'financial' || (!row.archive?.acceptedHistorical && Boolean(row.archive?.issues.length)) || ['Отменено', 'В корзине'].includes(row.status)) && <small className="sales-sheet-row-meta">
        {expanded && <><span>{row.number}</span>{row.manual && <span>Из заметки</span>}{row.archive?.acceptedHistorical && <span>История</span>}</>}
        {changed && <span className="sales-sheet-dirty-label">Не сохранено</span>}{row.manual?.kind === 'bonus_income' && <span>Доход от бонусов</span>}{row.archive?.kind === 'financial' && <span>финансовая запись</span>}{!row.archive?.acceptedHistorical && Boolean(row.archive?.issues.length) && <span className="sales-sheet-issue">проверить</span>}{['Отменено', 'В корзине'].includes(row.status) && <span>{row.status}</span>}
      </small>}
      </div></div></td>
    {expanded && <><td className="sales-sheet-buyer" title={row.buyer}>{row.buyer || '—'}</td><td title={row.category}>{row.category || '—'}</td><td title={row.paymentMethod}>{row.paymentMethod || '—'}</td></>}
    <td className="sales-sheet-number sales-sheet-cost">{amount('cost', row.cost)}</td>
    <td className="sales-sheet-number sales-sheet-revenue">{amount('revenue', row.revenue)}</td>
    <td className="sales-sheet-number">{amount('taxableBase', row.taxableBase)}</td>
    <td className="sales-sheet-number sales-sheet-tax">{amount('taxAmount', row.tax)}{onEdit && onAutoTax && <button type="button" className="sales-sheet-tax-auto" disabled={busy || invalidTaxBase} aria-label={`Рассчитать налог 3%: ${row.name}, ${row.number}`} title={invalidTaxBase ? 'Укажите корректную сумму для налога' : 'Вернуть расчёт 3% от суммы для налога'} onClick={event => { event.stopPropagation(); onAutoTax(); }}>Рассчитать 3%</button>}</td>
    <td className={`sales-sheet-number sales-sheet-profit${profit !== null && profit < 0 ? ' sales-sheet-negative' : profit !== null && profit > 0 ? ' sales-sheet-positive' : ''}`}><span className="sales-sheet-profit-value" title={changed ? 'Предварительная прибыль. Изменения ещё не сохранены.' : undefined}>{sheetMoney(profit)}</span></td>
    {expanded ? <><td className="sales-sheet-number">{sheetMargin(row)}</td><td className="sales-sheet-note" title={row.note}>{row.note || '—'}</td></> : <td className="sales-sheet-row-action"><button type="button" className="sales-sheet-detail-arrow" onClick={open} disabled={busy || changed} aria-label={`Подробности: ${row.name}, ${row.number}`} title={changed ? 'Сначала сохраните правки строки' : 'Подробности продажи'}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M6 18 18 6M7 6h11v11" /></svg></button></td>}
  </tr>;
}
export function ArchiveSaleDetail({ row, source, onClose }: { row: ArchiveRow; source?: ArchiveSource; onClose: () => void }) {
  return <WorkspaceDialog title={row.name} context={`История из Excel · строка ${row.sourceRow}`} onClose={onClose} protectChanges={false} wide>
    <div className="sales-sheet-detail">
      <p className="sales-sheet-detail-source">{source?.sourceName || 'Выбранный файл'} · лист «Продажи»</p>
      <dl className="sales-sheet-detail-fields"><div><dt>Дата</dt><dd>{dayLabel(row.date)}</dd></div><div><dt>Покупатель</dt><dd>{row.buyer || '—'}</dd></div><div><dt>Категория</dt><dd>{row.category || '—'}</dd></div><div><dt>Оплата</dt><dd>{row.paymentMethod || '—'}</dd></div><div><dt>Статус в Excel</dt><dd>{row.sourceStatus || '—'}</dd></div>{!row.acceptedHistorical && <div><dt>Проверка импорта</dt><dd>{reviewLabels[row.reviewStatus] || row.reviewStatus || '—'}</dd></div>}</dl>
      <h3>Сохранённые суммы</h3>
      <dl className="sales-sheet-detail-amounts">{([['Себестоимость', row.cost], ['Цена продажи / доход', row.revenue], ['База налога', row.taxableBase], ['Начисленный налог', row.accrued], ['Прибыль по таблице', row.profit]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{sheetMoney(value)}{value !== null ? ' ₸' : ''}</dd></div>)}<div><dt>Маржа · значение Excel</dt><dd>{sheetMargin({ source: 'excel', margin: row.margin ?? null })}</dd></div></dl>
      <p className="sales-sheet-detail-explanation">Маржа сохранена как в исходной таблице. Прибыль и налог не пересчитывались.</p>
      {row.note && <section><h3>Комментарий</h3><p className="sales-sheet-detail-note">{row.note}</p></section>}
      {row.kind === 'financial' && <p className="sales-sheet-detail-explanation">Прочая финансовая строка из листа «Продажи».</p>}
      {!row.acceptedHistorical && row.issues.length > 0 && <section className="sales-sheet-detail-check"><h3>Требует проверки</h3><ul>{row.issues.map((issue) => <li key={issue}>{issue === 'profit_mismatch' ? `Прибыль по старой формуле: ${sheetMoney(row.calculatedProfit)} ₸. В таблице сохранено другое значение.` : issue === 'tax_mismatch' ? `Налог по старой формуле: ${sheetMoney(row.scriptTax)} ₸. Сохранённое значение отличается.` : issue === 'missing_values' ? `Нет данных: ${row.missing.map((field) => fieldLabels[field] || field).join(', ')}.` : issue === 'possible_duplicate' ? 'Возможный дубль. Строка сохранена как в исходном файле.' : issue === 'negative_tax_base' ? 'Отрицательная база налога.' : issue}</li>)}</ul></section>}
      {row.warranty && <section><h3>Гарантия</h3><p>{row.warranty.sourceStatus || 'Статус не записан'}{row.warranty.savedDays !== null ? ` · дней в исходной таблице: ${row.warranty.savedDays}` : ''}</p><p className="sales-sheet-detail-explanation">Дата окончания не записана; оставшийся срок не рассчитывается.</p></section>}
      <p className="sales-sheet-detail-warning">Это сохранённая история, доступная для просмотра. Она не проводит новые продажи, движения склада или денег. Налог здесь начислен; фактическая уплата неизвестна.</p>
    </div>
  </WorkspaceDialog>;
}
