'use client';
/* eslint-disable @next/next/no-img-element -- marketplace thumbnails are optional and use a local fallback when blocked */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';

type Source = 'olx' | 'ozon';
type ListingState = 'new' | 'saved' | 'hidden';
type MarketWatch = { id: string; query: string; maxPrice: number | null; sources: Source[]; enabled: boolean; excludeWords: string; exactMatch: boolean };
type MarketListing = { id: string; watchId: string; source: Source; title: string; url: string; imageUrl: string | null; price: number | null; currency: string; location: string | null; condition: string | null; firstSeenAt: string; lastSeenAt: string; previousPrice: number | null; state: ListingState };
type SourceState = { watchId: string; source: Source; status: 'never_run' | 'ok' | 'error' | 'queued' | 'running'; checkedAt: string | null; error: string | null; nextCheckAt: string | null };
type MarketData = { watches: MarketWatch[]; listings: MarketListing[]; sourceStates: SourceState[]; collector?: {online:boolean;lastSeenAt:string|null}; limits?: { activeWatches: number; refreshCooldownMinutes: number }; canManage: boolean };
type WatchInput = Omit<MarketWatch, 'id'>;
type IconName = 'search' | 'plus' | 'refresh' | 'edit' | 'bookmark' | 'hide' | 'restore' | 'arrow' | 'chip';

const sourceNames: Record<Source, string> = { olx: 'OLX', ozon: 'Ozon' };
const sources: Source[] = ['olx', 'ozon'];
const numberFormat = new Intl.NumberFormat('ru-RU');
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const statusLabels: Record<SourceState['status'], string> = { never_run: 'Ещё не проверяли', ok: 'Проверка завершена', error: 'Ошибка проверки', queued: 'В очереди', running: 'Проверяем' };

function money(value: number | null) { return value === null ? 'Цена не указана' : `${numberFormat.format(value)} ₸`; }
function date(value: string | null) {
  if (!value) return 'ещё не было';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'дата неизвестна' : dateFormat.format(parsed);
}
function safeUrl(value: string | null, source?: Source) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return undefined;
    if (source) {
      const hosts = source === 'olx' ? ['olx.kz'] : ['ozon.kz', 'ozon.ru'];
      if (!hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return undefined;
    }
    return url.href;
  } catch { return undefined; }
}
function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  const paths: Record<IconName, React.ReactNode> = {
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.7 7a7.5 7.5 0 0 1 12.4-1L20 9M4 15l1.9 3A7.5 7.5 0 0 0 18.3 17" /></>,
    edit: <><path d="m15 5 4 4M5 19l4-1L20 7a2.8 2.8 0 0 0-4-4L5 14Z" /><path d="M13 20h7" /></>,
    bookmark: <path d="M6 4h12v17l-6-4-6 4Z" />,
    hide: <><path d="M3 3l18 18M10.6 5.1A11.5 11.5 0 0 1 22 12a14 14 0 0 1-3.1 4M6.3 6.3A15 15 0 0 0 2 12c4 8 11 8 15.7 5.7M10 10a3 3 0 0 0 4 4" /></>,
    restore: <><path d="M4 4v6h6" /><path d="M4.5 9a8 8 0 1 1-.3 6" /></>,
    arrow: <path d="M6 18 18 6M6 6h12v12" />,
    chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4" /><rect x="9" y="9" width="6" height="6" rx="1" /></>,
  };
  return <svg className={`market-icon ${className}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function MarketPanel() {
  const [data, setData] = useState<MarketData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [watchId, setWatchId] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<Source | 'all'>('all');
  const [stateFilter, setStateFilter] = useState<'visible' | 'saved' | 'hidden'>('visible');
  const [sort, setSort] = useState<'new' | 'price'>('new');
  const [editor, setEditor] = useState<MarketWatch | 'new' | null>(null);
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const readRequest = useRef<AbortController | null>(null);
  const readRevision = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const revision = ++readRevision.current;
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    if (!quiet) setLoading(true);
    try {
      const result = await requestJson<MarketData>('/api/market?includeHidden=1', { signal: controller.signal });
      if (!Array.isArray(result.watches) || !Array.isArray(result.listings) || !Array.isArray(result.sourceStates)) throw new Error('Не удалось прочитать результаты поиска');
      if (mounted.current && revision === readRevision.current) { setData(result); setError(''); }
    } catch (caught) {
      if (mounted.current && !controller.signal.aborted && revision === readRevision.current) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить поиск');
    } finally {
      if (mounted.current && revision === readRevision.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    queueMicrotask(() => { if (active) void load(true); });
    return () => { active = false; mounted.current = false; readRequest.current?.abort(); };
  }, [load]);

  const hasData = Boolean(data);
  const isChecking = data?.sourceStates.some((item) =>
    (item.status === 'queued' || item.status === 'running') &&
    data.watches.some((watch) => watch.id === item.watchId && watch.enabled && watch.sources.includes(item.source))) ?? false;
  useEffect(() => {
    if (!hasData) return;
    const timer = window.setInterval(() => { if (!busyRef.current && document.visibilityState === 'visible') void load(true); }, isChecking ? 8000 : 60000);
    return () => window.clearInterval(timer);
  }, [hasData, isChecking, load]);

  async function change(key: string, url: string, body: unknown, message: string, onCommitted?: () => void, method = 'PATCH') {
    if (busyRef.current) return;
    busyRef.current = true;
    ++readRevision.current;
    readRequest.current?.abort();
    setBusy(key); setError(''); setNotice('');
    try {
      const result = await requestJson<{queued?:number;skipped?:number;cooldownMinutes?:number}>(url, { method, body: JSON.stringify(body) });
      if (mounted.current) {
        setNotice(key === 'refresh' && result.queued === 0
          ? `Повторная проверка пока недоступна: действует интервал между запросами или пауза после ошибки. Время следующей попытки — в состоянии площадки.`
          : message);
        onCommitted?.(); await load();
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) { setBusy(''); setLoading(false); }
    }
  }

  function action(key: string, url: string, body: unknown, message: string, method = 'PATCH') {
    void change(key, url, body, message, undefined, method).catch((caught) => {
      if (mounted.current) setError(caught instanceof Error ? caught.message : 'Не удалось сохранить изменение');
    });
  }

  const watches = data?.watches ?? [];
  const selectedWatch = watches.find((watch) => watch.id === watchId);
  const activeCount = watches.filter((watch) => watch.enabled).length;
  const limit = data?.limits?.activeWatches ?? 10;
  const canManage = data?.canManage ?? false;
  const unavailable = Boolean(busy) || loading;
  const listings = useMemo(() => {
    const visible = (data?.listings ?? []).filter((item) =>
      (watchId === 'all' || item.watchId === watchId) && (sourceFilter === 'all' || item.source === sourceFilter) &&
      (stateFilter === 'visible' ? item.state !== 'hidden' : item.state === stateFilter));
    return visible.sort((a, b) => sort === 'price'
      ? (a.price ?? Infinity) - (b.price ?? Infinity) || b.firstSeenAt.localeCompare(a.firstSeenAt)
      : b.firstSeenAt.localeCompare(a.firstSeenAt));
  }, [data, watchId, sourceFilter, stateFilter, sort]);
  const filtered = watchId !== 'all' || sourceFilter !== 'all' || stateFilter !== 'visible';
  function resetFilters() { setWatchId('all'); setSourceFilter('all'); setStateFilter('visible'); }

  return <section className="market-panel">
    <header className="page-heading market-heading">
      <div><h1>Поиск комплектующих</h1><p>OLX · весь Казахстан <span aria-hidden="true">/</span> Ozon · доставка в Астану</p></div>
      <div className="market-heading-actions"><button type="button" className="secondary-button" disabled={unavailable} onClick={() => void load()} aria-label="Обновить результаты на экране"><Icon name="refresh" />{loading && data ? 'Загружаем…' : 'Обновить'}</button>{canManage && <button type="button" className="primary-button" disabled={unavailable || !activeCount || isChecking} onClick={() => action('refresh', '/api/market/refresh', {}, 'Проверка запрошена. Результаты появятся после обработки очереди.', 'POST')}><Icon name="search" />{busy === 'refresh' ? 'Запрашиваем…' : isChecking ? 'Проверка в очереди' : 'Проверить площадки'}</button>}</div>
    </header>
    {error && <div className="market-message market-message-error" role="alert"><span>{error}{data ? ' На экране — ранее загруженные данные.' : ''}</span><button className="row-action" type="button" onClick={() => void load()} disabled={unavailable}>Повторить</button></div>}
    {notice && <div className="market-message" role="status">{notice}</div>}
    {data && !data.collector?.online && <div className="market-message market-message-error" role="status">Фоновый сборщик сейчас недоступен. Модели и сохранённые предложения доступны, но новые проверки не выполняются.{data.collector?.lastSeenAt && ` Последняя связь: ${date(data.collector.lastSeenAt)}.`}</div>}
    {!data ? <div className="market-empty market-initial" role="status"><Icon name="search" /><h2>{loading ? 'Загружаем поиск…' : 'Поиск пока недоступен'}</h2><p>{loading ? 'Собираем ваши модели и сохранённые предложения.' : 'Повторите загрузку, чтобы увидеть модели и объявления.'}</p></div> : <>
      <div className="market-layout">
        <aside className="market-watchlist" aria-label="Отслеживаемые модели">
          <header><div><h2>Мои модели</h2><span>{activeCount} из {limit} активны</span></div>{canManage && <button className="market-icon-button" type="button" title="Добавить модель" aria-label="Добавить модель" disabled={unavailable || activeCount >= limit} onClick={() => setEditor('new')}><Icon name="plus" /></button>}</header>
          <button className="market-all-watches" type="button" aria-pressed={watchId === 'all'} onClick={() => setWatchId('all')}><span><Icon name="search" />Все модели</span><b>{watches.length}</b></button>
          <div className="market-watch-items">{watches.map((watch) => <article className={`market-watch${watch.id === watchId ? ' market-watch-selected' : ''}`} key={watch.id}>
            <button className="market-watch-select" type="button" aria-pressed={watch.id === watchId} onClick={() => setWatchId(watch.id)}><strong>{watch.query}</strong><span>{watch.maxPrice === null ? 'Без лимита цены' : `До ${money(watch.maxPrice)}`}</span><small>{watch.sources.map((source) => sourceNames[source]).join(' + ')}{!watch.enabled && ' · На паузе'}</small></button>
            {canManage && <button className="market-icon-button market-watch-edit" type="button" aria-label={`Изменить ${watch.query}`} disabled={unavailable} onClick={() => setEditor(watch)}><Icon name="edit" /></button>}
          </article>)}</div>
          {!watches.length && <p className="market-watch-hint">Добавьте название модели и предел цены — предложения появятся здесь после проверки.</p>}
          {canManage && <button className="market-add-watch" type="button" disabled={unavailable || activeCount >= limit} onClick={() => setEditor('new')}><Icon name="plus" />Добавить модель</button>}
          <p className="market-shared-note">Общий список для команды.{activeCount >= limit ? ' Лимит достигнут: поставьте одну из моделей на паузу, чтобы добавить новую.' : ' До 10 активных моделей.'}</p>
        </aside>

        <div className="market-results">
          <div className="market-source-statuses" aria-label="Состояние проверки площадок">{sources.map((source) => <SourceStatus key={source} source={source} watches={watchId === 'all' ? watches : selectedWatch ? [selectedWatch] : []} states={data.sourceStates} />)}</div>
          <div className="market-results-toolbar">
            <div className="market-source-filter" role="group" aria-label="Площадка"><button type="button" aria-pressed={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>Все</button>{sources.map((source) => <button type="button" key={source} aria-pressed={sourceFilter === source} onClick={() => setSourceFilter(source)}>{sourceNames[source]}</button>)}</div>
            <div className="market-select-filters"><label><span className="market-sr-only">Статус объявлений</span><select value={stateFilter} onChange={(event) => setStateFilter(event.target.value as typeof stateFilter)}><option value="visible">Все предложения</option><option value="saved">Сохранённые</option><option value="hidden">Скрытые</option></select></label><label><span className="market-sr-only">Сортировка объявлений</span><select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option value="new">Сначала новые</option><option value="price">Сначала дешевле</option></select></label></div>
          </div>
          <div className="market-result-summary"><span aria-live="polite">{selectedWatch ? `${selectedWatch.query} · ` : ''}Предложений: {listings.length}</span>{filtered && <button className="row-action" type="button" onClick={resetFilters}>Сбросить фильтры</button>}</div>
          {listings.length > 0 ? <div className="market-offer-grid">{listings.map((listing) => <ListingCard key={listing.id} listing={listing} query={watches.find((watch) => watch.id === listing.watchId)?.query} canManage={canManage} busy={unavailable} onState={(state) => action(listing.id, `/api/market/listings/${encodeURIComponent(listing.id)}`, { state }, state === 'saved' ? 'Предложение сохранено.' : state === 'hidden' ? 'Предложение скрыто. Его можно вернуть из фильтра «Скрытые».' : 'Предложение возвращено в общий список.')} />)}</div> : <div className="market-empty">
            <div className="market-empty-art" aria-hidden="true"><span /><Icon name="chip" /><i /><Icon name="search" /></div>
            <h2>{!watches.length ? 'Начните с нужной модели' : stateFilter === 'saved' ? 'Сохранённых предложений пока нет' : stateFilter === 'hidden' ? 'Скрытых предложений нет' : 'Здесь появятся найденные предложения'}</h2>
            <p>{!watches.length ? 'Например, RTX 4070 или Ryzen 7 5700X. Укажите максимальную цену, и поиск будет проверять выбранные площадки.' : stateFilter === 'saved' ? 'Нажмите закладку на интересном объявлении, чтобы вернуться к нему позже.' : stateFilter === 'hidden' ? 'Скрытые объявления хранятся здесь — их можно вернуть в общий список.' : 'Проверьте состояние площадок выше. Если проверка завершена, попробуйте изменить название модели, цену или фильтры.'}</p>
            {!watches.length && canManage && <button className="primary-button" type="button" onClick={() => setEditor('new')} disabled={unavailable}><Icon name="plus" />Добавить первую модель</button>}
            {watches.length > 0 && filtered && <button className="secondary-button" type="button" onClick={resetFilters}>Показать все предложения</button>}
          </div>}
          <footer className="market-footnote"><p>Фоновая проверка — примерно раз в час. Просматриваем ограниченное число страниц: здесь только найденные совпадения, а не весь каталог площадок.</p><p>Объявления не добавляются на склад. Автоматических покупок нет. Цену, наличие и доставку в Астану уточняйте на площадке.</p></footer>
        </div>
      </div>
    </>}
    {editor && <WatchEditor key={editor === 'new' ? 'new' : editor.id} watch={editor === 'new' ? null : editor} activeCount={activeCount} limit={limit} onClose={() => { if (!busyRef.current) setEditor(null); }} onSave={async (input) => {
      const editingId = editor === 'new' ? null : editor.id;
      await change('watch', editingId ? `/api/market/watches/${encodeURIComponent(editingId)}` : '/api/market/watches', input, 'Модель сохранена. Настройки доступны всей команде.', () => setEditor(null), editingId ? 'PATCH' : 'POST');
    }} />}
  </section>;
}

function SourceStatus({ source, watches, states }: { source: Source; watches: MarketWatch[]; states: SourceState[] }) {
  const selected = watches.filter((watch) => watch.sources.includes(source));
  const rows = selected.map((watch) => ({ watch, state: states.find((item) => item.source === source && item.watchId === watch.id) }));
  const activeRows = rows.filter(({ watch }) => watch.enabled);
  const failures = activeRows.filter(({ state }) => state?.status === 'error');
  const pending = activeRows.filter(({ state }) => state?.status === 'queued' || state?.status === 'running');
  const unchecked = activeRows.filter(({ state }) => !state || state.status === 'never_run');
  const checkedDates = rows.flatMap(({ state }) => state?.checkedAt ? [state.checkedAt] : []).sort();
  const latest = checkedDates.at(-1) ?? null;
  const summary = !rows.length ? 'Нет моделей для проверки' : !activeRows.length ? 'Отслеживание на паузе' : failures.length ? `Ошибок проверки: ${failures.length}` : pending.length ? `Ожидают проверки: ${pending.length}` : unchecked.length ? `Ещё не проверяли: ${unchecked.length}` : 'Проверки завершены';
  return <details className={`market-source-status${failures.length ? ' market-source-error' : ''}`}>
    <summary><span className={`market-source-mark market-source-${source}`}>{sourceNames[source]}</span><span className="market-source-copy"><strong>{summary}</strong><small>Последняя проверка: {date(latest)}</small></span><span className="market-details-arrow" aria-hidden="true">⌄</span></summary>
    {failures.length > 0 && <p className="market-source-warning">Результаты могут быть неполными. Сохранены ранее найденные объявления.</p>}
    <div className="market-source-detail">{!rows.length ? <p>Выберите площадку в настройках модели.</p> : rows.map(({ watch, state }) => <div className="market-source-check" key={watch.id}><strong>{watch.query}{!watch.enabled && ' · на паузе'}</strong><span>{statusLabels[state?.status ?? 'never_run']}{state?.checkedAt ? ` · ${date(state.checkedAt)}` : ''}</span>{state?.status === 'error' && <p>{state.error || 'Площадка не ответила. Следующая фоновая проверка попробует снова.'}</p>}{watch.enabled && state?.nextCheckAt && <small>Следующая попытка: {date(state.nextCheckAt)}</small>}</div>)}</div>
  </details>;
}

function ListingCard({ listing, query, canManage, busy, onState }: { listing: MarketListing; query?: string; canManage: boolean; busy: boolean; onState: (state: ListingState) => void }) {
  const [failedImage, setFailedImage] = useState('');
  const imageUrl = safeUrl(listing.imageUrl);
  const url = safeUrl(listing.url, listing.source);
  const priceDropped = listing.price !== null && listing.previousPrice !== null && listing.previousPrice > listing.price;
  return <article className={`market-offer${listing.state === 'hidden' ? ' market-offer-hidden' : ''}`}>
    <div className="market-offer-photo">{imageUrl && failedImage !== imageUrl ? <img src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedImage(imageUrl)} /> : <div className="market-photo-fallback"><Icon name="chip" /><span>Фото на площадке</span></div>}<span className={`market-source-mark market-source-${listing.source}`}>{sourceNames[listing.source]}</span>{listing.state === 'new' && <span className="market-new-badge">Новое</span>}</div>
    <div className="market-offer-content"><div className="market-offer-price"><strong>{money(listing.price)}</strong>{priceDropped && <span title="Предыдущая найденная цена"><s>{money(listing.previousPrice)}</s><b>Цена ниже</b></span>}</div>
      <h3>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{listing.title}</a> : listing.title}</h3>
      <p className="market-offer-meta">{[listing.location || (listing.source === 'olx' ? 'Казахстан' : 'Доставку уточняйте'), listing.condition].filter(Boolean).join(' · ')}</p>
      <p className="market-offer-watch">{query || 'Отслеживаемая модель'}</p><p className="market-offer-date">Найдено {date(listing.firstSeenAt)}<br />Последний раз замечено {date(listing.lastSeenAt)}</p>
      <div className="market-offer-actions">{url ? <a className="market-offer-link" href={url} target="_blank" rel="noopener noreferrer">На {sourceNames[listing.source]}<Icon name="arrow" /></a> : <span className="market-link-unavailable">Ссылка недоступна</span>}{canManage && <div><button className="market-icon-button" type="button" disabled={busy} aria-pressed={listing.state === 'saved'} aria-label={`${listing.state === 'saved' ? 'Убрать из сохранённых' : 'Сохранить'}: ${listing.title}`} title={listing.state === 'saved' ? 'Убрать из сохранённых' : 'Сохранить'} onClick={() => onState(listing.state === 'saved' ? 'new' : 'saved')}><Icon name="bookmark" /></button><button className="market-icon-button" type="button" disabled={busy} aria-label={`${listing.state === 'hidden' ? 'Вернуть' : 'Скрыть'}: ${listing.title}`} title={listing.state === 'hidden' ? 'Вернуть в предложения' : 'Скрыть'} onClick={() => onState(listing.state === 'hidden' ? 'new' : 'hidden')}><Icon name={listing.state === 'hidden' ? 'restore' : 'hide'} /></button></div>}</div>
    </div>
  </article>;
}

function WatchEditor({ watch, activeCount, limit, onSave, onClose }: { watch: MarketWatch | null; activeCount: number; limit: number; onSave: (input: WatchInput) => Promise<void>; onClose: () => void }) {
  const [query, setQuery] = useState(watch?.query ?? '');
  const [maxPrice, setMaxPrice] = useState(watch?.maxPrice?.toString() ?? '');
  const [selectedSources, setSelectedSources] = useState<Source[]>(watch?.sources ?? ['olx', 'ozon']);
  const [excludeWords, setExcludeWords] = useState(watch?.excludeWords ?? '');
  const [exactMatch, setExactMatch] = useState(watch?.exactMatch ?? true);
  const [enabled, setEnabled] = useState(watch?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const limitReached = activeCount - (watch?.enabled ? 1 : 0) >= limit;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current) return;
    const price = maxPrice.trim() ? Number(maxPrice) : null;
    if (!query.trim()) { setError('Введите название модели.'); return; }
    if (!selectedSources.length) { setError('Выберите хотя бы одну площадку.'); return; }
    if (price !== null && (!Number.isFinite(price) || price <= 0)) { setError('Укажите цену больше нуля или оставьте поле пустым.'); return; }
    if (enabled && limitReached) { setError(`Можно отслеживать до ${limit} активных моделей. Поставьте другую модель на паузу.`); return; }
    savingRef.current = true; setSaving(true); setError('');
    try { await onSave({ query: query.trim(), maxPrice: price, sources: selectedSources, excludeWords: excludeWords.trim(), exactMatch, enabled }); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить модель'); }
    finally { savingRef.current = false; setSaving(false); }
  }

  return <WorkspaceDialog title={watch ? 'Изменить модель' : 'Добавить модель'} context="Поиск комплектующих · для всей команды" busy={saving} onClose={onClose}>
    <form className="market-watch-form" onSubmit={submit}><fieldset disabled={saving}>
      <label><span>Модель или поисковая фраза</span><input autoFocus required minLength={2} maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Например, GeForce RTX 4070" /></label>
      <label><span>Максимальная цена, ₸</span><input type="number" min="1" step="1" inputMode="numeric" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} placeholder="Без ограничения" /></label>
      <fieldset className="market-form-sources"><legend>Где искать</legend>{sources.map((source) => <label className="market-checkbox" key={source}><input type="checkbox" checked={selectedSources.includes(source)} onChange={(event) => setSelectedSources((current) => event.target.checked ? [...current, source] : current.filter((item) => item !== source))} /><span><strong>{sourceNames[source]}</strong><small>{source === 'olx' ? 'Весь Казахстан' : 'Доставка в Астану'}</small></span></label>)}</fieldset>
      <label><span>Исключить слова</span><input value={excludeWords} maxLength={300} onChange={(event) => setExcludeWords(event.target.value)} placeholder="Например: неисправный, обмен, запчасти" /><small>Через запятую. Объявления с этими словами не попадут в результаты.</small></label>
      <label className="market-checkbox"><input type="checkbox" checked={exactMatch} onChange={(event) => setExactMatch(event.target.checked)} /><span><strong>Строже отбирать модель</strong><small>Отсеивать похожие модели, готовые ПК и аксессуары. Соответствие проверяйте в объявлении.</small></span></label>
      <label className="market-checkbox"><input type="checkbox" checked={enabled} disabled={limitReached && !enabled} onChange={(event) => setEnabled(event.target.checked)} /><span><strong>Отслеживание включено</strong><small>Снимите галочку, чтобы поставить модель на паузу.</small></span></label>
      <p className="market-form-note">Настройки общие для команды. Активно моделей: {activeCount} из {limit}. Поиск работает в фоне примерно раз в час.</p>
    </fieldset>{error && <div className="form-error" role="alert">{error}</div>}
      <footer className="market-form-actions"><button className="secondary-button" type="button" data-dialog-dismiss disabled={saving}>Отмена</button><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Сохраняем…' : watch ? 'Сохранить' : 'Добавить модель'}</button></footer>
    </form>
  </WorkspaceDialog>;
}

export default MarketPanel;
