'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { CloseIcon } from './close-icon';
import type { SessionUser } from './types';

type ImportIssue = { code: string; label: string; severity: 'warning' | 'error' };
type ImportBatch = {
  id: string; sourceName: string; sourceKind: string; status: string; summary: { entities?: Record<string, number>; sheets?: string[] };
  createdAt: string; createdBy: string | null; totalRows: number; readyRows: number; reviewRows: number; approvedRows: number; ignoredRows: number; appliedProducts: number;
  acceptedHistory?: boolean;
};
type ImportRow = {
  id: string; sheetName: string; sourceRow: number; entityType: string; reviewStatus: string; sourceKey: string;
  normalizedData: Record<string, unknown>; issues: ImportIssue[]; resolutionNote: string; decidedBy: string | null;
  rawData?: Record<string, unknown>;
};
type ImportDetail = { batch: ImportBatch; rows: ImportRow[] };

const kindLabels: Record<string, string> = { sales: 'Продажи', stock: 'Склад', mixed: 'Смешанный' };
const entityLabels: Record<string, string> = { sale: 'Продажа', financial: 'Финансы', warranty: 'Гарантия', product: 'Товар', purchase: 'Закупка', build: 'Сборка', unknown: 'Неизвестно' };
const statusLabels: Record<string, string> = { ready: 'Готово к проверке', review: 'Есть вопросы', approved: 'Подтверждено', ignored: 'Не учитывать' };
const fieldLabels: Record<string, string> = {
  occurredAt: 'Дата продажи', soldAt: 'Дата продажи', purchasedAt: 'Дата закупки', category: 'Категория',
  paymentMethod: 'Способ оплаты', buyer: 'Покупатель', name: 'Товар', cost: 'Себестоимость',
  salePrice: 'Цена продажи', taxableAmount: 'Сумма для налогов', expenses: 'Расходы', profit: 'Прибыль',
  margin: 'Маржа', sourceStatus: 'Статус в таблице', note: 'Заметка', days: 'Дней гарантии',
  contact: 'Контакт', number: 'Номер', warrantyStatus: 'Статус гарантии', deliveryStatus: 'Статус доставки',
  quantity: 'Количество', serialNumber: 'Серийный номер', store: 'Поставщик', saleNumber: 'Номер продажи',
  totalCost: 'Себестоимость сборки', archived: 'Архивная запись',
  accruedTax: 'Начисленный налог',
};

function shortDate(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function money(value: unknown) {
  return typeof value === 'number' ? `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value)} ₸` : '—';
}

function rowMeta(row: ImportRow, accepted = false) {
  if (accepted && row.rawData) {
    if (row.sheetName === 'Продажи') return `${text(row.rawData['2'])} · ${money(row.rawData['7'])}`;
    if (row.entityType === 'warranty') return `${text(row.rawData['6'])} · ${text(row.rawData['7'])}`;
    return row.sheetName;
  }
  const data = row.normalizedData;
  if (row.entityType === 'sale') return `${text(data.category)} · продажа ${money(data.salePrice)} · себест. ${money(data.cost)}`;
  if (row.entityType === 'financial') return `${text(data.category)} · ${money(data.salePrice || data.profit)}`;
  if (row.entityType === 'warranty') return `${text(data.number)} · ${text(data.warrantyStatus)}`;
  if (row.entityType === 'product') return `${text(data.category)} · ${text(data.quantity)} шт. · ${money(data.cost)}`;
  if (row.entityType === 'purchase') return `${text(data.category)} · ${money(data.cost)} · ${text(data.sourceStatus)}`;
  if (row.entityType === 'build') return `${Array.isArray(data.components) ? data.components.length : 0} компонентов · ${money(data.totalCost)} · ${text(data.sourceStatus || (data.archived ? 'Архив' : 'Без статуса'))}`;
  return row.sheetName;
}

function text(value: unknown) {
  return value == null || value === '' ? '—' : String(value);
}

function fieldValue(key: string, value: unknown) {
  if (['cost', 'salePrice', 'taxableAmount', 'accruedTax', 'expenses', 'profit', 'totalCost'].includes(key)) return typeof value === 'number' ? money(value) : text(value);
  if (key === 'margin' && typeof value === 'number') return `${(value * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
  if (['occurredAt', 'soldAt', 'purchasedAt'].includes(key) && value && Number.isFinite(Date.parse(String(value)))) return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(String(value)));
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  return text(value);
}

export function importDisplayFields(row: ImportRow, accepted: boolean): [string, unknown][] {
  if (!accepted || !row.rawData) return Object.entries(row.normalizedData).filter(([key]) => key !== 'components');
  const columns = row.sheetName === 'Продажи'
    ? ['occurredAt', 'category', 'paymentMethod', 'buyer', 'name', 'cost', 'salePrice', 'taxableAmount', 'accruedTax', 'profit', 'margin', 'sourceStatus', 'note']
    : row.entityType === 'warranty' ? ['soldAt', 'days', 'buyer', 'name', 'contact', 'number', 'warrantyStatus', 'deliveryStatus'] : [];
  return Object.entries(row.rawData).map(([key, value]) => [columns[Number(key) - 1] || `Столбец ${key}`, value]);
}

export function ImportPanel({ user, onOpenInventory }: { user: SessionUser; onOpenInventory: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const batchRequestRef = useRef(0);
  const drawerRef = useRef<HTMLElement>(null);
  const decisionBusyRef = useRef(false);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [detail, setDetail] = useState<ImportDetail | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState('all');
  const [entity, setEntity] = useState('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [selectedRow, setSelectedRow] = useState<ImportRow | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [confirmCleanStart, setConfirmCleanStart] = useState(false);
  const [cleanStartBusy, setCleanStartBusy] = useState(false);
  const [cleanStartMessage, setCleanStartMessage] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);

  async function loadBatches(preferredId = '') {
    const result = await requestJson('/api/import-batches');
    setBatches(result.batches);
    const nextId = preferredId || selectedId || result.batches[0]?.id || '';
    if (nextId) await openBatch(nextId);
    else setDetail(null);
  }

  const openBatch = useCallback(async (id: string) => {
    const requestId = ++batchRequestRef.current;
    setSelectedId(id); setSelectedRow(null); setDetail(null); setFilter('all'); setEntity('all'); setConfirmCleanStart(false); setCleanStartMessage(''); setLoading(true);
    try {
      const opened = await requestJson(`/api/import-batches/${id}`);
      if (batchRequestRef.current === requestId) { setDetail(opened); setError(''); }
    } catch (caught) {
      if (batchRequestRef.current === requestId) setError(caught instanceof Error ? caught.message : 'Не удалось открыть импорт');
    } finally {
      if (batchRequestRef.current === requestId) setLoading(false);
    }
  }, []);

  const initializeBatches = useCallback(async () => {
    const requestId = ++batchRequestRef.current;
    setLoading(true); setError('');
    try {
      const result = await requestJson('/api/import-batches');
      if (batchRequestRef.current !== requestId) return;
      setBatches(result.batches);
      const id = result.batches[0]?.id || '';
      if (id) await openBatch(id);
      else { setSelectedId(''); setDetail(null); setLoading(false); }
    } catch (caught) {
      if (batchRequestRef.current === requestId) {
        setError(caught instanceof Error ? caught.message : 'Не удалось загрузить импорт');
        setLoading(false);
      }
    }
  }, [openBatch]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => { void initializeBatches(); });
    return () => { window.cancelAnimationFrame(frame); batchRequestRef.current += 1; };
  }, [initializeBatches]);

  useEffect(() => {
    if (!selectedRow) return undefined;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = drawerRef.current;
    const focusFrame = window.requestAnimationFrame(() => drawer?.focus());
    function handleKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (!decisionBusyRef.current) { event.preventDefault(); setSelectedRow(null); }
        return;
      }
      if (event.key !== 'Tab' || !drawer) return;
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) { event.preventDefault(); drawer.focus(); return; }
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === drawer)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    window.addEventListener('keydown', handleKeys);
    return () => { window.cancelAnimationFrame(focusFrame); window.removeEventListener('keydown', handleKeys); previouslyFocused?.focus(); };
  }, [selectedRow]);

  function inspectRow(row: ImportRow) {
    if (decisionBusyRef.current) return;
    setSelectedRow(row);
    setDecisionNote(row.resolutionNote || '');
  }

  async function upload(file: File) {
    setUploading(true); setError('');
    try {
      const response = await fetch(`/api/import-batches/upload?name=${encodeURIComponent(file.name)}`, {
        method: 'POST', credentials: 'include', headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: file,
      });
      const raw = await response.text();
      let result: { error?: string; id?: string } = {};
      try { result = raw ? JSON.parse(raw) : {}; }
      catch { result = { error: response.status === 413 ? 'Файл слишком большой. Максимальный размер — 20 МБ.' : `Сервер не смог обработать загрузку (HTTP ${response.status})` }; }
      if (!response.ok) throw new Error(result.error || (response.status === 413 ? 'Файл слишком большой. Максимальный размер — 20 МБ.' : 'Не удалось загрузить файл'));
      if (!result.id) throw new Error('Сервер не вернул идентификатор импорта');
      await loadBatches(result.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить файл'); }
    finally { setUploading(false); if (inputRef.current) inputRef.current.value = ''; }
  }

  async function decide(row: ImportRow, reviewStatus: string, resolutionNote = row.resolutionNote || '') {
    if (!detail || decisionBusyRef.current) return;
    decisionBusyRef.current = true; setDecisionBusy(true);
    try {
      await requestJson(`/api/import-batches/${detail.batch.id}/rows/${row.id}`, { method: 'PATCH', body: JSON.stringify({ reviewStatus, resolutionNote }) });
      await loadBatches(detail.batch.id);
      setSelectedRow(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить решение'); }
    finally { decisionBusyRef.current = false; setDecisionBusy(false); }
  }

  async function createCleanStart() {
    if (!detail) return;
    setCleanStartBusy(true); setError('');
    try {
      const result = await requestJson(`/api/import-batches/${detail.batch.id}/clean-start`, { method: 'POST', body: '{}' });
      setCleanStartMessage(`Каталог готов: создано ${result.created}, уже существовало ${result.linked}. Остатки — 0.`);
      setConfirmCleanStart(false);
      await loadBatches(detail.batch.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось подготовить чистый старт'); }
    finally { setCleanStartBusy(false); }
  }

  const visibleRows = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru');
    return (detail?.rows || []).filter((row) =>
      (filter === 'all' || row.reviewStatus === filter) &&
      (entity === 'all' || row.entityType === entity) &&
      (!normalized || `${row.sourceKey} ${row.sheetName} ${JSON.stringify(row.normalizedData)}`.toLocaleLowerCase('ru').includes(normalized)),
    );
  }, [detail, filter, entity, query]);
  const initialLoading = loading && batches.length === 0;
  const initialLoadFailed = !loading && batches.length === 0 && Boolean(error);
  const acceptedHistory = Boolean(detail?.batch.acceptedHistory);

  if (!['owner', 'admin', 'manager'].includes(user.role)) return <section className="panel import-no-access"><strong>Импорт доступен менеджеру и администраторам</strong><span>Сотрудники могут работать с уже подтверждёнными данными в основных разделах.</span></section>;

  return <>
    <section className="page-heading import-heading">
      <div><p className="eyebrow">Исходные файлы</p><h1>История и импорт</h1><p className="heading-copy">Старые таблицы и сохранённые сведения о продажах, товарах и гарантиях.</p></div>
      <input ref={inputRef} type="file" accept=".xlsx" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) upload(file); }} />
      {batches.length > 0 && <button className="primary-button" disabled={uploading} onClick={() => inputRef.current?.click()}>{uploading ? 'Разбираю файл…' : '＋ Загрузить XLSX'}</button>}
    </section>
    <div className="context-banner import-safety"><span>◆</span><p>Принятая история доступна в продажах. Исходные файлы сохраняются вместе с датами и суммами.</p></div>
    {error && !initialLoadFailed && <div className="context-banner error-banner"><span>!</span><p><strong>{error}</strong></p></div>}
    {initialLoading ? <section className="panel loading-panel">Загружаем партии импорта…</section> : initialLoadFailed ? <section className="panel access-denied"><span>!</span><div><h2>Импорт не загрузился</h2><p>Проверьте соединение с сервером и повторите запрос.</p><button className="secondary-button" onClick={() => { void initializeBatches(); }}>Повторить</button></div></section> : batches.length === 0 ? <section className="panel import-empty"><span>⇩</span><div><p className="eyebrow">NO DATA IN AIRLOCK</p><h2>Загрузите первую таблицу</h2><p>Поддерживается текущая структура файлов «Founders PC Продажи» и «Founders PC Склад» в формате XLSX.</p></div><button className="primary-button" onClick={() => inputRef.current?.click()}>Выбрать файл</button></section> : <>
      <section className="import-batch-strip" aria-label="Партии импорта">
        {batches.map((batch) => <button key={batch.id} className={selectedId === batch.id ? 'active' : ''} onClick={() => openBatch(batch.id)}><span className="import-kind">{kindLabels[batch.sourceKind] || batch.sourceKind}</span><strong>{batch.sourceName}</strong><small>{batch.totalRows} строк{batch.acceptedHistory ? ' · история принята' : ''}</small><time>{shortDate(batch.createdAt)}</time></button>)}
      </section>
      {detail && <>
        {!acceptedHistory && ['stock', 'mixed'].includes(detail.batch.sourceKind) && (detail.batch.summary.entities?.product || 0) > 0 && <section className={`clean-start-panel ${detail.batch.appliedProducts ? 'completed' : ''}`}>
          <div className="clean-start-icon">{detail.batch.appliedProducts ? '✓' : '01'}</div>
          <div><p className="eyebrow">RECOMMENDED // ЧИСТЫЙ СТАРТ</p><h2>{detail.batch.appliedProducts ? 'Каталог подготовлен' : 'Не восстанавливать старые закупки'}</h2><p>{detail.batch.appliedProducts ? `${detail.batch.appliedProducts} позиций добавлены с нулевым остатком. Теперь фактический склад задаётся одной инвентаризацией.` : `Возьмём ${detail.batch.summary.entities?.product || 0} названий товаров и справочные цены. Старые продажи, закупки и предполагаемые остатки не попадут в рабочий учёт.`}</p>{cleanStartMessage && <strong className="clean-start-message">{cleanStartMessage}</strong>}</div>
          <div className="clean-start-actions">{detail.batch.appliedProducts ? <button className="primary-button" onClick={onOpenInventory}>Перейти к инвентаризации</button> : ['owner', 'admin'].includes(user.role) ? <button className="primary-button" onClick={() => setConfirmCleanStart(true)}>Подготовить чистый каталог</button> : <span>Подтвердить может владелец</span>}</div>
          {confirmCleanStart && !detail.batch.appliedProducts && <div className="clean-start-confirm"><div><strong>Будет создан только каталог с остатком 0</strong><span>Ни одна старая закупка, продажа, оплата или складское движение не будет перенесено. Действие не удаляет импортированные таблицы.</span></div><button className="secondary-button" onClick={() => setConfirmCleanStart(false)}>Отмена</button><button className="primary-button" disabled={cleanStartBusy} onClick={createCleanStart}>{cleanStartBusy ? 'Подготавливаю…' : 'Да, начать с нуля'}</button></div>}
        </section>}
        {!acceptedHistory && <section className="import-metrics">
          <article><span>Всего распознано</span><strong>{detail.batch.totalRows}</strong><small>{Object.keys(detail.batch.summary.entities || {}).length} типов данных</small></article>
          <article><span>Автопроверка</span><strong className="positive">{detail.batch.readyRows}</strong><small>без критичных ошибок</small></article>
          <article><span>Требует внимания</span><strong className="negative">{detail.batch.reviewRows}</strong><small>неполные или спорные строки</small></article>
          <article><span>Решено вручную</span><strong>{detail.batch.approvedRows + detail.batch.ignoredRows}</strong><small>{detail.batch.approvedRows} принять · {detail.batch.ignoredRows} исключить</small></article>
        </section>}
        <section className="panel import-table-panel">
          <div className="panel-heading import-toolbar"><div><p className="eyebrow">{acceptedHistory ? 'Принятая история' : 'Исходные записи'}</p><h2>{detail.batch.sourceName}</h2></div><label className="module-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Товар, покупатель, лист…" /></label></div>
          <div className="import-filter-row">
            <div>{(acceptedHistory ? ['all'] : ['all', 'review', 'ready', 'approved', 'ignored']).map((value) => <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{value === 'all' ? 'Все' : statusLabels[value]}</button>)}</div>
            <select value={entity} onChange={(event) => setEntity(event.target.value)}><option value="all">Все типы</option>{Object.entries(detail.batch.summary.entities || {}).map(([value, count]) => <option key={value} value={value}>{entityLabels[value] || value} · {count}</option>)}</select>
            <span>{visibleRows.length} строк</span>
          </div>
          {loading ? <div className="loading-panel">Загружаю строки…</div> : <div className="import-row-list">
            {visibleRows.map((row) => <article key={row.id} className={`import-row import-row-${row.reviewStatus}`} onClick={() => inspectRow(row)}>
              <div className="import-source"><span>{row.sheetName}</span><b>#{row.sourceRow}</b></div>
              <div className="import-row-main"><div><span className={`import-entity entity-${row.entityType}`}>{entityLabels[row.entityType] || row.entityType}</span><strong>{row.sourceKey || 'Без названия'}</strong></div><p>{rowMeta(row, acceptedHistory)}</p>{!acceptedHistory && row.issues.length > 0 && <div className="issue-list">{row.issues.map((item) => <span key={item.code} className={item.severity}>{item.label}</span>)}</div>}</div>
              <div className="import-row-state"><span className={`stock-state ${acceptedHistory ? 'muted' : row.reviewStatus === 'review' ? 'shortage' : row.reviewStatus === 'approved' ? 'ready' : 'muted'}`}>{acceptedHistory ? 'История' : statusLabels[row.reviewStatus]}</span>{!acceptedHistory && row.decidedBy && <small>{row.decidedBy}</small>}</div>
              <div className="import-row-actions"><button className="open-row" disabled={decisionBusy} onClick={(event) => { event.stopPropagation(); inspectRow(row); }}>Открыть</button>{!acceptedHistory && <><button className="approve" disabled={decisionBusy || row.reviewStatus === 'approved'} onClick={(event) => { event.stopPropagation(); void decide(row, 'approved'); }}>Принять</button><button disabled={decisionBusy || row.reviewStatus === 'ignored'} onClick={(event) => { event.stopPropagation(); void decide(row, 'ignored'); }}>Исключить</button>{['approved', 'ignored'].includes(row.reviewStatus) && <button disabled={decisionBusy} onClick={(event) => { event.stopPropagation(); void decide(row, row.issues.some((item) => item.severity === 'error') ? 'review' : 'ready'); }}>Вернуть</button>}</>}</div>
            </article>)}
            {visibleRows.length === 0 && <div className="empty-state"><strong>В этом фильтре строк нет</strong><span>Измените статус, тип данных или строку поиска.</span></div>}
          </div>}
        </section>
      </>}
    </>}
    {selectedRow && <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !decisionBusy) setSelectedRow(null); }}>
      <aside ref={drawerRef} tabIndex={-1} className="operation-drawer import-detail-drawer" role="dialog" aria-modal="true" aria-label="Карточка импортированной записи" aria-busy={decisionBusy}>
        <header><div><p className="eyebrow">{acceptedHistory ? 'Исходная запись' : 'Проверка записи'}</p><h2>{entityLabels[selectedRow.entityType] || selectedRow.entityType}</h2></div><button disabled={decisionBusy} onClick={() => setSelectedRow(null)} aria-label="Закрыть"><CloseIcon /></button></header>
        <section className="import-detail-hero"><div><span className={`import-entity entity-${selectedRow.entityType}`}>{entityLabels[selectedRow.entityType] || selectedRow.entityType}</span><h3>{selectedRow.sourceKey || 'Без названия'}</h3>{!acceptedHistory && <p>{rowMeta(selectedRow)}</p>}</div><span className={`stock-state ${acceptedHistory ? 'muted' : selectedRow.reviewStatus === 'review' ? 'shortage' : selectedRow.reviewStatus === 'approved' ? 'ready' : 'muted'}`}>{acceptedHistory ? 'История' : statusLabels[selectedRow.reviewStatus]}</span></section>
        <section className="import-trace"><div><span>Источник</span><strong>{detail?.batch.sourceName}</strong></div><div><span>Лист</span><strong>{selectedRow.sheetName}</strong></div><div><span>Строка</span><strong>#{selectedRow.sourceRow}</strong></div></section>
        {!acceptedHistory && <section className="drawer-section"><div className="drawer-section-title"><span>!</span><div><p className="eyebrow">Результат проверки</p><h3>Почему строка отмечена</h3></div></div>{selectedRow.issues.length ? <div className="import-issue-cards">{selectedRow.issues.map((item) => <article key={item.code} className={item.severity}><strong>{item.label}</strong><small>{item.severity === 'error' ? 'Нужно принять решение вручную' : 'Стоит проверить перед переносом'}</small></article>)}</div> : <div className="drawer-empty">Критичных проблем автоматическая проверка не нашла.</div>}</section>}
        <section className="drawer-section"><div className="drawer-section-title"><span>≡</span><div><p className="eyebrow">Исходная таблица</p><h3>Данные из таблицы</h3></div></div><dl className="import-detail-grid">{importDisplayFields(selectedRow, acceptedHistory).map(([key, value]) => <div key={key}><dt>{fieldLabels[key] || key}</dt><dd>{fieldValue(key, value)}</dd></div>)}</dl></section>
        {Array.isArray(selectedRow.normalizedData.components) && <section className="drawer-section"><div className="drawer-section-title"><span>□</span><div><p className="eyebrow">BUILD CONTENTS</p><h3>Комплектующие сборки</h3></div></div><div className="import-components">{(selectedRow.normalizedData.components as Array<{ category?: string; name?: string; cost?: number }>).map((component, index) => <div key={`${component.name}-${index}`}><span>{component.category || `${index + 1}`}</span><strong>{component.name || 'Без названия'}</strong><b>{money(component.cost)}</b></div>)}</div></section>}
        {!acceptedHistory && <section className="import-decision-box"><label><span>Комментарий к решению</span><textarea rows={3} value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="Комментарий к исходной записи" disabled={decisionBusy} /></label><div><button className="danger-button" disabled={decisionBusy} onClick={() => { void decide(selectedRow, 'ignored', decisionNote); }}>Исключить</button><button className="secondary-button" disabled={decisionBusy} onClick={() => { void decide(selectedRow, selectedRow.issues.some((item) => item.severity === 'error') ? 'review' : 'ready', decisionNote); }}>Оставить на проверке</button><button className="primary-button" disabled={decisionBusy} onClick={() => { void decide(selectedRow, 'approved', decisionNote); }}>{decisionBusy ? 'Сохраняем…' : 'Принять строку'}</button></div><p>Решение фиксируется в журнале.</p></section>}
      </aside>
    </div>}
  </>;
}
