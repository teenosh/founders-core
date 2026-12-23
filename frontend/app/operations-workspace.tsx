'use client';

import { OperationNote } from './operation-note';
import { HistoricalSalePayments } from './historical-sale-payments';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { PhotoCapture } from './photo-capture';
import { PAYMENT_METHOD_LABELS } from './sale-payment-builder';
import { SaleEditor, SaleExpenseEditor } from './sale-editor';
import { SaleWarrantyCard } from './sale-warranty';
import { SalesSheet } from './sales-sheet';
import { CloseIcon } from './close-icon';
import type { OperationDetailData, OperationDocument, OperationsData, ScannerTarget, SessionUser } from './types';

const sectionMeta: Record<string, { eyebrow: string; title: string; action: string; copy: string; empty: string }> = {
  sale: { eyebrow: 'Клиенты и оплаты', title: 'Продажи', action: 'Новая продажа', copy: 'Заказы клиентов, оплаты и выдача товара в одном рабочем потоке.', empty: 'Продаж пока нет' },
  purchase: { eyebrow: 'Поставщики и поступления', title: 'Закупки', action: 'Новая закупка', copy: 'Поставщики, поступление товара и обязательства к оплате.', empty: 'Закупок пока нет' },
  return: { eyebrow: 'Обратный учёт', title: 'Возвраты', action: 'Оформить возврат', copy: 'Возврат товара, денег и полная история каждого решения.', empty: 'Возвратов пока нет' },
};
const typeLabels: Record<string, string> = { sale: 'Продажа', purchase: 'Закупка', return: 'Возврат', expense: 'Расход', transfer: 'Перевод' };
const statusLabels: Record<string, string> = { draft: 'Черновик', pending: 'Ожидает оплаты', paid: 'Оплачено', partial: 'Частично', overdue: 'Просрочено', cancelled: 'Отменено', closed: 'Закрыто' };
const auditLabels: Record<string, string> = {
  'sale.edited': 'Продажа изменена', 'sale.archived': 'Изменена видимость продажи', 'sale.expense_changed': 'Изменён расход по продаже',
  'operation.created': 'Документ создан', 'operation.posted': 'Документ проведён',
  'operation.payment_added': 'Добавлена оплата', 'operation.closed': 'Документ закрыт',
  'operation.payment_allocated': 'Привязано полученное поступление',
  'operation.payment_unlinked': 'Поступление отвязано',
  'purchase.bonus_allocated': 'Фактический бонус сверён',
  'purchase.bonus_unlinked': 'Бонус отвязан от закупки',
  'purchase.cost_adjusted': 'Себестоимость увеличена',
  'purchase.cost_adjustment_voided': 'Допрасход отменён',
  'sale.cashback_allocated': 'Freedom-кешбэк сверён',
  'sale.cashback_reversed': 'Freedom-кешбэк возвращён',
  'sale.cashback_unlinked': 'Freedom-кешбэк отвязан',
  'operation.cancelled': 'Документ отменён',
  'warranty.issued': 'Гарантийный талон создан',
  'warranty.revised': 'Гарантийный талон обновлён',
};
const bonusStatusLabels: Record<string, string> = {
  none: 'Без бонусов', waiting_payment: 'Ждёт полной оплаты', pending: 'Ожидается до 48 часов',
  partial: 'Пришла часть', received: 'Получено', missing: 'Не поступило в срок',
  shortfall: 'Пришло меньше', excess: 'Пришло больше', cancelled: 'Отменено',
  reversal_pending: 'Ожидается возврат бонуса', reversed: 'Возвращено банку',
};
const purchaseCostLabels: Record<string, string> = {
  delivery: 'Доставка', cargo: 'Карго из Китая', customs: 'Таможня / пошлины',
  commission: 'Комиссия', other: 'Другой допрасход',
};

function money(value: number | null) {
  return value === null ? 'Скрыто' : `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;
}
function dateTime(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}
function statusTone(status: string) {
  if (['paid', 'closed'].includes(status)) return 'green';
  if (status === 'cancelled') return 'muted';
  if (status === 'overdue') return 'red';
  if (['pending', 'partial'].includes(status)) return 'amber';
  return 'blue';
}

function stockLabel(item: { type: string; status: string; stockApplied: boolean }) {
  if (item.status === 'cancelled') return 'Отменён';
  if (item.stockApplied) return item.type === 'sale' ? 'Выдано' : 'Принято на склад';
  if (item.type === 'purchase' && item.status !== 'draft') return 'В пути';
  return 'Не проведён';
}

export function OperationsWorkspace({ type, user, onCreate }: { type: 'sale' | 'purchase' | 'return'; user: SessionUser; onCreate: () => void }) {
  if (type === 'sale') return <SalesSheetWorkspace user={user} onCreate={onCreate} />;
  return <DocumentOperationsWorkspace type={type} user={user} onCreate={onCreate} />;
}

function SalesSheetWorkspace({ user, onCreate }: { user: SessionUser; onCreate: () => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  return <>
    <SalesSheet user={user} onCreate={onCreate} onOpenOperation={setSelected} refreshKey={refreshKey} />
    {selected && <OperationDrawer id={selected} user={user} onClose={() => setSelected(null)} onChanged={async () => setRefreshKey(value => value + 1)} />}
  </>;
}

function DocumentOperationsWorkspace({ type, user, onCreate }: { type: 'sale' | 'purchase' | 'return'; user: SessionUser; onCreate: () => void }) {
  const [data, setData] = useState<OperationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [detailed, setDetailed] = useState(false);
  const archiveMode = type === 'sale' && status === 'archive';
  const meta = sectionMeta[type];

  async function load() {
    setLoading(true); setError('');
    try { setData(await requestJson(`/api/operations?type=${type}${archiveMode ? '&archive=1' : ''}`)); setError(''); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить документы'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let cancelled = false;
    requestJson(`/api/operations?type=${type}${archiveMode ? '&archive=1' : ''}`)
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить документы'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [type, archiveMode]);

  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru');
    return (data?.operations || []).filter((item) => (type === 'sale'
      ? status === 'archive' ? item.archived : status === 'all' ? ['paid','closed'].includes(item.status) : status === 'legacy' ? !['paid','closed','cancelled'].includes(item.status) : item.status === status
      : status === 'all' || item.status === status) && (!normalized ||
      [item.number, item.clientName, item.productName, item.sku, item.channel].some((value) => value?.toLocaleLowerCase('ru').includes(normalized)))).sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt));
  }, [data?.operations, query, status, type]);
  const summary = data?.summary;
  const filtered = Boolean(query.trim()) || status !== 'all';
  const initialLoading = loading && !data;
  const initialLoadFailed = !loading && !data && Boolean(error);

  return <>
    <section className="page-heading"><div><h1>{meta.title}</h1></div>{!initialLoading && !initialLoadFailed && user.canCreateOperations && (user.canViewFinance || type === 'sale') && <button className="primary-button" onClick={onCreate}>＋ {meta.action}</button>}</section>
    {error && !initialLoadFailed && <div className="context-banner error-banner"><span>!</span><p>{error}</p></div>}
    {initialLoading ? <section className="panel loading-panel">Загружаем документы…</section> : initialLoadFailed ? <section className="panel documents-panel"><div className="empty-state drawer-load-error"><strong>{error}</strong><span>Проверьте соединение с сервером и попробуйте ещё раз.</span><button className="secondary-button" onClick={load}>Повторить</button></div></section> : <><section className="module-summary document-summary">
      <article><span>Документов</span><strong>{summary?.count || 0}</strong><small>{summary?.cancelled || 0} отменено</small></article>
      <article><span>Общая сумма</span><strong>{money(summary?.total ?? null)}</strong><small>Без отменённых документов</small></article>
      <article><span>Оплачено</span><strong className="positive">{money(summary?.paid ?? null)}</strong><small>Фактические платежи</small></article>
      <article className={(summary?.pending || 0) > 0 ? 'warning' : ''}><span>Требует внимания</span><strong>{summary?.pending || 0}</strong><small>Остаток: {money(summary?.outstanding ?? null)}</small></article>
    </section>
    <section className="panel documents-panel">
      <div className="panel-heading document-toolbar"><div className="document-tabs">{(type === 'sale' ? ['all','cancelled','legacy','archive'] : ['all', 'draft', 'pending', 'partial', 'overdue', 'paid', 'closed', 'cancelled']).map((item) => <button key={item} className={status === item ? 'active' : ''} onClick={() => setStatus(item)}>{item === 'all' ? type === 'sale' ? 'Продажи' : 'Все' : item === 'legacy' ? 'Проверить старые' : item === 'archive' ? 'Корзина' : statusLabels[item]}</button>)}</div><label className="module-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Номер, клиент, товар…" /></label></div>
      <div className="document-view-options"><button type="button" className="row-action" aria-pressed={detailed} onClick={() => setDetailed((value) => !value)}>{detailed ? 'Скрыть финансовые колонки' : 'Показать налог и результат'}</button><span>{visible.length} документов</span></div>
      {loading && !data ? <div className="empty-state">Загружаем документы…</div> : <div className="table-scroll"><table className={`documents-table ${detailed ? 'documents-expanded' : 'documents-compact'}`}><thead><tr><th>Документ / {type === 'purchase' ? 'поставщик' : 'клиент'}</th><th>Сумма</th><th>{type === 'sale' ? 'Оплата / зачёт' : type === 'return' ? 'Возвращено' : 'Оплачено'}</th><th>Статус</th>{detailed && <><th>Налог / бонус</th><th>Результат</th></>}</tr></thead><tbody>{visible.map((item) => <DocumentRow key={item.id} item={item} detailed={detailed} onOpen={() => setSelected(item.id)} />)}</tbody></table>{visible.length === 0 && <div className="empty-state"><strong>{filtered ? 'Ничего не найдено' : meta.empty}</strong><span>{filtered ? 'Измените фильтр или очистите строку поиска.' : 'Создайте первый документ — склад, деньги и история обновятся автоматически.'}</span></div>}</div>}
    </section>
    </>}
    {selected && <OperationDrawer id={selected} user={user} onClose={() => setSelected(null)} onChanged={load} />}
  </>;
}

function DocumentRow({ item, onOpen, detailed }: { item: OperationDocument; onOpen: () => void; detailed: boolean }) {
  return <tr className="clickable-row" onClick={onOpen}>
    <td className="studio-document-identity"><div><button type="button" className="document-link" aria-label={`Открыть ${item.number}`}>{item.number}</button><strong>{item.clientName}</strong></div><small>{item.productName || 'Без товарной позиции'}{item.pcName ? ` · готовый ПК · ${item.itemCount} позиций` : item.itemCount > 1 ? ` + ещё ${item.itemCount - 1}` : ''}</small><small><time>{dateTime(item.occurredAt)}</time>{item.sourceOperationNumber ? ` · к ${item.sourceOperationNumber}` : ''}</small><OperationNote note={item.note} preview /></td>
    <td className="amount">{money(item.totalAmount)}</td>
    <td>{money(item.paidAmount)}<small className={(item.outstanding || 0) > 0 ? 'amber-text' : 'muted'}>{(item.outstanding || 0) > 0 ? `Осталось ${money(item.outstanding)}` : item.outstanding === null ? 'Скрыто' : 'Без задолженности'}</small></td>
    <td><span className={`status status-${statusTone(item.status)}`}><i />{item.type === 'sale' && ['paid','closed'].includes(item.status) ? 'Продано' : statusLabels[item.status]}</span>{item.type !== 'sale' && <small>{stockLabel(item)}</small>}</td>
    {detailed && <>
    <td>{item.type === 'purchase' ? (item.bonusAmount === null ? 'Скрыто' : (item.bonusAmount || 0) > 0 ? <span className={(item.bonusReceivedAmount || 0) > 0 ? 'positive' : 'amber-text'}>{money(item.bonusReceivedAmount || 0)} / {money(item.bonusAmount)}</span> : <span className="muted">Без бонусов</span>) : item.taxAmount === null ? 'Скрыто' : (item.taxAmount || 0) > 0 ? money(item.taxAmount) : <span className="muted">Не облагается</span>}</td>
    <td className={(item.profit || 0) < 0 ? 'negative' : item.type === 'sale' || item.type === 'purchase' ? 'positive' : ''}>{item.type === 'sale' ? money(item.profit) : item.type === 'purchase' && item.totalAmount !== null && item.bonusReceivedAmount !== null ? money(item.totalAmount + (item.additionalCostAmount || 0) - item.bonusReceivedAmount) : '—'}</td>
    </>}
  </tr>;
}

export function OperationDrawer({ id, user, onClose, onChanged }: { id: string; user: SessionUser; onClose: () => void; onChanged: () => Promise<void> }) {
  const [data, setData] = useState<OperationDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [acting, setActing] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [showCostForm, setShowCostForm] = useState(false);
  const [editingSale, setEditingSale] = useState(false);
  const [expenseEditor, setExpenseEditor] = useState<string | null>(null);
  const [costForm, setCostForm] = useState({ operationItemId: '', category: 'cargo', amount: '', note: '' });
  const costRequestKey = useRef(crypto.randomUUID());
  const [serialInput, setSerialInput] = useState<Record<string, string>>({});
  const [scanTarget, setScanTarget] = useState<ScannerTarget | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const actingRef = useRef(acting);
  const onCloseRef = useRef(onClose);
  const serialSubmitBusy = useRef(false);
  async function load() {
    setLoading(true);
    try { setData(await requestJson(`/api/operations/${id}`)); setError(''); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось открыть документ'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let cancelled = false;
    requestJson(`/api/operations/${id}`).then((result) => { if (!cancelled) setData(result); })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось открыть документ'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);
  useEffect(() => {
    actingRef.current = acting;
    onCloseRef.current = onClose;
  }, [acting, onClose]);
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusDrawer = window.requestAnimationFrame(() => drawerRef.current?.focus());
    function handleDialogKeys(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      const drawer = drawerRef.current;
      if (event.key === 'Escape') {
        if (!actingRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !drawer) return;
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'))
        .filter((element) => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true');
      if (!focusable.length) {
        event.preventDefault(); drawer.focus(); return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === drawer || !drawer.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    }
    window.addEventListener('keydown', handleDialogKeys);
    return () => {
      window.cancelAnimationFrame(focusDrawer);
      window.removeEventListener('keydown', handleDialogKeys);
      previouslyFocused?.focus();
    };
  }, [id]);
  useEffect(() => {
    if (!scanTarget) return;
    const interval = window.setInterval(async () => {
      try {
        const [detail, scanner] = await Promise.all([
          requestJson(`/api/operations/${id}`), requestJson('/api/scanner'),
        ]);
        setData(detail);
        setScanTarget(scanner.activeTarget?.id === scanTarget.id ? scanner.activeTarget : null);
      } catch { /* regular drawer error handling stays authoritative */ }
    }, 2500);
    return () => window.clearInterval(interval);
  }, [id, scanTarget]);
  async function action(name: 'post' | 'close' | 'cancel') {
    if (actingRef.current) return;
    actingRef.current = true;
    setActing(true); setError('');
    try {
      await requestJson(`/api/operations/${id}/${name}`, { method: 'POST', body: JSON.stringify(name === 'cancel' ? { reason } : {}) });
      setShowCancel(false); setReason(''); await load(); await onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Действие не выполнено'); }
    finally { actingRef.current = false; setActing(false); }
  }
  async function addPurchaseCost(event: FormEvent) {
    event.preventDefault();
    if (!data || actingRef.current) return;
    const operationItemId = costForm.operationItemId || data.items[0]?.id || '';
    actingRef.current = true;
    setActing(true); setError('');
    try {
      await requestJson(`/api/purchases/${id}/cost-adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          operationItemId, category: costForm.category,
          amount: Number(costForm.amount), note: costForm.note,
          requestKey: `purchase-cost:${costRequestKey.current}`,
        }),
      });
      setCostForm({ operationItemId: '', category: 'cargo', amount: '', note: '' });
      costRequestKey.current = crypto.randomUUID();
      setShowCostForm(false); await load(); await onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось добавить расход в себестоимость'); }
    finally { actingRef.current = false; setActing(false); }
  }
  async function voidPurchaseCost(adjustmentId: string) {
    const reason = window.prompt('Почему отменяем допрасход в себестоимости?');
    if (!reason?.trim()) return;
    setActing(true); setError('');
    try {
      await requestJson(`/api/purchase-cost-adjustments/${adjustmentId}/void`, {
        method: 'POST', body: JSON.stringify({ reason }),
      });
      await load(); await onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось отменить допрасход'); }
    finally { setActing(false); }
  }
  async function addSerial(event: FormEvent, itemId: string) {
    event.preventDefault();
    if (serialSubmitBusy.current) return;
    const serialNumber = serialInput[itemId]?.trim();
    if (!serialNumber) return;
    serialSubmitBusy.current = true;
    setActing(true); setError('');
    try {
      await requestJson(`/api/operation-items/${itemId}/serials`, {
        method: 'POST', body: JSON.stringify({ serialNumber }),
      });
      setSerialInput((current) => ({ ...current, [itemId]: '' }));
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось добавить серийник'); }
    finally { serialSubmitBusy.current = false; setActing(false); }
  }
  async function removeSerial(itemId: string, unitId: string) {
    setActing(true); setError('');
    try {
      await requestJson(`/api/operation-items/${itemId}/serials/${unitId}`, { method: 'DELETE', body: '{}' });
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось удалить серийник'); }
    finally { setActing(false); }
  }
  async function startScanner(itemId: string) {
    setActing(true); setError('');
    try {
      const result = await requestJson('/api/scanner-targets', {
        method: 'POST', body: JSON.stringify({ operationItemId: itemId }),
      });
      setScanTarget(result.target);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось включить сканер'); }
    finally { setActing(false); }
  }
  const operation = data?.operation;
  async function saleAction(action: 'archive' | 'void-expense', expenseId?: string) {
    if (actingRef.current || !operation) return;
    const restore = Boolean(operation.archived);
    if (!window.confirm(action === 'archive' ? restore ? 'Вернуть продажу из корзины?' : 'Убрать отменённую продажу в корзину? История останется доступной, деньги и склад не изменятся.' : 'Отменить этот расход? Он перестанет учитываться в прибыли продажи.')) return;
    actingRef.current = true; setActing(true); setError('');
    try { await requestJson(action === 'archive' ? `/api/sales/${id}/archive` : `/api/sales/${id}/expenses/${expenseId}`, {method: action === 'archive' ? 'POST' : 'PATCH', body: JSON.stringify({version:operation.version,requestKey:crypto.randomUUID(),restore,void:action==='void-expense'})}); await load();await onChanged(); }
    catch(e){setError(e instanceof Error?e.message:'Не удалось выполнить действие');}
    finally {actingRef.current=false;setActing(false);}
  }
  const canCaptureStock = ['owner', 'admin', 'manager', 'staff'].includes(user.role);
  const serialShortages = operation?.type === 'purchase' && !operation.stockApplied
    ? (data?.items || []).filter((item) => item.serialTracked && item.serialUnits.filter((unit) => unit.status !== 'cancelled').length !== item.quantity)
    : [];

  return <div className={`drawer-backdrop ${operation?.type === 'sale' ? 'sale-card-backdrop' : ''}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !acting && !editingSale && !expenseEditor) onClose(); }}>
    <aside ref={drawerRef} tabIndex={-1} className="operation-drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" aria-busy={acting}>
      <header><div><p className="eyebrow">{operation?.type === 'sale' ? 'Карточка продажи' : 'Карточка документа'}</p><h2 id="drawer-title">{operation?.number || 'Документ'}</h2></div><button onClick={onClose} disabled={acting} aria-label="Закрыть"><CloseIcon /></button></header>
      {loading && !data ? <div className="empty-state">Загружаем карточку…</div> : !operation ? <div className="empty-state drawer-load-error"><strong>{error || 'Документ не загрузился'}</strong><button className="secondary-button" onClick={load}>Повторить</button></div> : <>
        {operation.type === 'sale' && <section className="drawer-actions sale-main-actions">{user.canViewFinance && operation.status !== 'cancelled' && <button className="primary-button" disabled={acting} onClick={()=>setEditingSale(true)}>Редактировать продажу</button>}{user.canViewFinance && <button className="secondary-button" disabled={acting} onClick={()=>setExpenseEditor('new')}>＋ Расход по продаже</button>}{['owner','admin'].includes(user.role) && operation.status === 'cancelled' && <button className="secondary-button" disabled={acting} onClick={()=>void saleAction('archive')}>{operation.archived?'Восстановить из корзины':'Убрать в корзину'}</button>}</section>}
        <section className="drawer-hero"><div><span className={`status status-${statusTone(operation.status)}`}><i />{operation.type === 'sale' && ['paid','closed'].includes(operation.status) ? 'Продано' : statusLabels[operation.status]}</span><h3>{operation.pcName || typeLabels[operation.type]} · {operation.clientName}</h3><p>{operation.sourceOperationNumber ? `Возврат из продажи ${operation.sourceOperationNumber}` : data.items.length ? `${operation.pcName ? 'Готовый ПК · ' : ''}${data.items.length} товарных позиций` : 'Без товарной позиции'}</p></div><strong>{money(operation.totalAmount)}</strong></section>
        <OperationNote note={operation.note} />
        {user.canViewFinance && <HistoricalSalePayments rows={data.historicalSettlements || []} />}
        <section className="drawer-facts"><div><span>{operation.type === 'sale' ? 'Оплачено и зачтено' : 'Оплачено'}</span><strong>{money(operation.paidAmount)}</strong></div><div><span>Остаток</span><strong className={(operation.outstanding || 0) > 0 ? 'amber-text' : ''}>{money(operation.outstanding)}</strong></div><div><span>Склад</span><strong>{stockLabel(operation)}</strong></div><div><span>Ответственный</span><strong>{operation.createdByName || 'Система'}</strong></div><div><span>Срок оплаты</span><strong>{operation.dueAt ? dateTime(operation.dueAt) : 'Не задан'}</strong></div><div><span>{operation.type === 'sale' ? 'Дата продажи' : 'Дата операции'}</span><strong>{dateTime(operation.occurredAt)}</strong></div></section>
        {user.canViewFinance && ['sale', 'return', 'purchase'].includes(operation.type) && <section className="operation-finance-strip">
          <div><span>{operation.type === 'purchase' ? 'Сумма закупки' : 'Цена'}</span><strong>{money(operation.totalAmount)}</strong></div>
          {operation.type === 'purchase' ? <><div><span>Доставка / карго</span><strong className={(operation.additionalCostAmount || 0) > 0 ? 'amber-text' : ''}>{money(operation.additionalCostAmount)}</strong></div><div><span>Полная себестоимость</span><strong>{money(operation.costAmount)}</strong></div><div><span>Ожидается бонусов {operation.bonusRatePercent ? `· ${operation.bonusRatePercent}%` : ''}</span><strong className="amber-text">{money(operation.bonusAmount)}</strong></div><div><span>Получено бонусов</span><strong className={(operation.bonusReceivedAmount || 0) > 0 ? 'positive' : ''}>{money(operation.bonusReceivedAmount)}</strong></div><div><span>Статус бонусов</span><strong>{bonusStatusLabels[operation.bonusStatus || 'none'] || operation.bonusStatus}</strong></div><div><span>Чистый денежный расход</span><strong>{money((operation.totalAmount || 0) + (operation.additionalCostAmount || 0) - (operation.bonusReceivedAmount || 0))}</strong></div></> : operation.type === 'sale' ? <><div><span>Реально поступило</span><strong>{money(operation.receivedAmount || 0)}</strong></div><div><span>Комиссии банка</span><strong className={(operation.paymentFeeAmount || 0) > 0 ? 'amber-text' : ''}>{money(operation.paymentFeeAmount || 0)}</strong></div><div><span>Себестоимость</span><strong>{money(operation.costAmount)}</strong></div><div><span>Налоговая база</span><strong>{(operation.taxableAmount || 0) > 0 ? money(operation.taxableAmount) : 'Не облагается'}</strong></div><div><span>Начисленный налог {operation.taxRatePercent || 0}%</span><strong>{money(operation.taxAmount)}</strong></div></> : <><div><span>Себестоимость</span><strong>{money(operation.costAmount)}</strong></div><div><span>Налоговая база</span><strong>{(operation.taxableAmount || 0) > 0 ? money(operation.taxableAmount) : 'Не облагается'}</strong></div><div><span>Налог {operation.taxRatePercent || 0}%</span><strong>{money(operation.taxAmount)}</strong></div></>}
          {operation.type === 'sale' && <div className="finance-result"><span>Прибыль после комиссии и налога</span><strong className={(operation.profit || 0) < 0 ? 'negative' : 'positive'}>{money(operation.profit)}</strong></div>}
        </section>}
        {operation.type === 'sale' && user.canViewFinance && data.paymentParts.length > 0 && <section className="sale-payment-breakdown">
          <div className="sale-payment-breakdown-head"><div><h3>Как оплачена продажа</h3></div><span><small>Покупатель</small><strong>{money(operation.paidAmount)}</strong></span><span><small>Фактически получено</small><strong>{money(operation.receivedAmount || 0)}</strong></span></div>
          <div className="sale-payment-breakdown-list">{data.paymentParts.map((part) => {
            const shownFee = part.status === 'expected' ? part.expectedFeeAmount : part.actualFeeAmount;
            return <article key={part.id}>
              <header><span>{String(part.position).padStart(2, '0')}</span><div><strong>{PAYMENT_METHOD_LABELS[part.methodCode] || part.methodCode}{part.productCode ? ` · ${part.productCode}` : ''}{part.installmentMonths ? ` · ${part.installmentMonths} мес.` : ''}</strong><small>{part.status === 'received' ? 'Получено полностью' : part.status === 'partial' ? 'Получена часть' : 'Ожидается'}</small></div><b className={part.status === 'received' ? 'positive' : 'amber-text'}>{money(part.paidCustomerAmount)} / {money(part.customerAmount)}</b></header>
              <div className="sale-payment-breakdown-grid"><span><small>Заплатил покупатель</small><b>{money(part.customerAmount)}</b></span><span><small>Фактически получено</small><b>{money(part.receivedAmount)}</b></span><span><small>{part.status === 'expected' ? 'Комиссия · прогноз' : 'Комиссия банка'}</small><b className={shownFee > 0 ? 'amber-text' : ''}>{money(shownFee)}</b></span>{part.expectedCashbackAmount > 0 && <><span><small>Ожидаемый Freedom-бонус</small><b className="amber-text">{money(part.expectedCashbackAmount)}</b></span><span><small>Фактически бонусов</small><b className={part.receivedCashbackAmount > 0 ? 'positive' : ''}>{money(part.receivedCashbackAmount - part.reversedCashbackAmount)}</b></span><span><small>Статус бонуса</small><b>{bonusStatusLabels[part.cashbackStatus] || part.cashbackStatus}</b></span></>}</div>
            </article>;
          })}</div>
        </section>}
        {error && <div className="form-error">{error}</div>}
        {operation.type === 'purchase' && data.items.some((item) => item.serialTracked) && <section className="serial-receipt-block"><div className="serial-receipt-head"><div><p className="eyebrow">PHYSICAL UNIT CONTROL // S/N</p><h3>Серийники перед приёмкой</h3><small>На склад попадут только конкретные единицы. Один серийник нельзя продать дважды.</small></div>{serialShortages.length ? <b className="amber-text">Заполнено не полностью</b> : <b className="positive">Готово к приёмке</b>}</div>{data.items.filter((item) => item.serialTracked).map((item) => { const activeUnits = item.serialUnits.filter((unit) => unit.status !== 'cancelled'); const complete = activeUnits.length === item.quantity; return <article key={item.id} className={complete ? 'complete' : ''}><div className="serial-item-title"><span><strong>{item.productName}</strong><small>{item.sku}</small></span><b>{activeUnits.length} / {item.quantity}</b></div><div className="serial-chip-list">{activeUnits.map((unit) => <span key={unit.id}><b>{unit.serialNumber}</b><small>{unit.status === 'in_stock' ? 'на складе' : 'в пути'}</small>{canCaptureStock && !operation.stockApplied && <button type="button" disabled={acting} onClick={() => removeSerial(item.id, unit.id)}><CloseIcon /></button>}</span>)}</div>{canCaptureStock && !operation.stockApplied && activeUnits.length < item.quantity && <div className="serial-capture-actions"><form onSubmit={(event) => addSerial(event, item.id)}><input value={serialInput[item.id] || ''} onChange={(event) => setSerialInput((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Введите S/N вручную" autoCapitalize="characters" /><button className="secondary-button" disabled={acting || !serialInput[item.id]?.trim()}>Добавить</button></form><button className={`primary-button ${scanTarget?.operationItemId === item.id ? 'scanner-live' : ''}`} type="button" disabled={acting} onClick={() => startScanner(item.id)}>{scanTarget?.operationItemId === item.id ? `● Сканер слушает · ${scanTarget.captured}/${scanTarget.quantity}` : '▣ Сканировать телефоном'}</button></div>}</article>; })}{canCaptureStock && <p className="serial-receipt-note">В приложении Founders Scanner должен быть открыт тот же пользовательский токен. Активная позиция действует 20 минут.</p>}</section>}
        <section className="drawer-actions">{!operation.stockApplied && operation.status !== 'cancelled' && ['sale', 'purchase', 'return'].includes(operation.type) && ['owner', 'admin', 'manager'].includes(user.role) && <button className="primary-button" disabled={acting || serialShortages.length > 0} title={serialShortages.length ? 'Сначала добавьте все серийники' : undefined} onClick={() => action('post')}>{operation.type === 'purchase' ? serialShortages.length ? 'Сначала заполните серийники' : 'Принять на склад' : 'Провести документ'}</button>}{['owner', 'admin', 'manager'].includes(user.role) && operation.type !== 'sale' && operation.status === 'paid' && (operation.stockApplied || !['sale', 'purchase', 'return'].includes(operation.type)) && <button className="primary-button" disabled={acting} onClick={() => action('close')}>Закрыть документ</button>}{operation.type === 'purchase' && operation.status !== 'cancelled' && ['owner', 'admin', 'manager'].includes(user.role) && <button className="secondary-button" disabled={acting} onClick={() => setShowCostForm(!showCostForm)}>＋ Доставка / карго</button>}{['owner', 'admin'].includes(user.role) && operation.status !== 'cancelled' && <button className="danger-button" disabled={acting} onClick={() => setShowCancel(!showCancel)}>Отменить</button>}</section>
        {operation.type === 'purchase' && operation.status !== 'cancelled' && <PhotoCapture operationId={operation.id} items={data.items} photos={data.photos} canUpload={canCaptureStock} canDelete={['owner', 'admin', 'manager'].includes(user.role)} onChanged={load} />}
        {showCostForm && operation.type === 'purchase' && <form className="purchase-cost-form" onSubmit={addPurchaseCost} onChangeCapture={() => { costRequestKey.current = crypto.randomUUID(); }}><div className="purchase-cost-form-head"><div><p className="eyebrow">LANDED COST // ПАРТИЯ</p><h3>Добавить расход в себестоимость</h3><small>Сумма добавится в себестоимость выбранной комплектующей.</small></div><button type="button" onClick={() => setShowCostForm(false)} disabled={acting} aria-label="Закрыть"><CloseIcon /></button></div><div className="purchase-cost-grid"><label><span>Комплектующая</span><select disabled={acting} value={costForm.operationItemId || data.items[0]?.id || ''} onChange={(event) => setCostForm((current) => ({ ...current, operationItemId: event.target.value }))} required>{data.items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.productName} · {item.quantity} {item.unit}</option>)}</select></label><label><span>Тип расхода</span><select disabled={acting} value={costForm.category} onChange={(event) => setCostForm((current) => ({ ...current, category: event.target.value }))}>{Object.entries(purchaseCostLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label><span>Сумма</span><div className="input-suffix"><input inputMode="numeric" disabled={acting} value={costForm.amount} onChange={(event) => setCostForm((current) => ({ ...current, amount: event.target.value.replace(/\D/g, '') }))} required placeholder="0" /><b>₸</b></div></label><label className="wide"><span>Комментарий</span><input disabled={acting} value={costForm.note} onChange={(event) => setCostForm((current) => ({ ...current, note: event.target.value }))} placeholder="Например: карго Гуанчжоу — Алматы" /></label></div><button className="primary-button" disabled={acting || !costForm.amount}>{acting ? 'Добавляем…' : 'Добавить в себестоимость'}</button></form>}
        {showCancel && <section className="cancel-box"><label><span>Причина отмены</span><textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Например: ошибочно созданный документ" /></label><button className="danger-button" disabled={acting || !reason.trim()} onClick={() => action('cancel')}>{acting ? 'Отменяем…' : 'Подтвердить отмену'}</button></section>}
        {data.items.length > 0 && <section className="drawer-section"><div className="drawer-section-title"><span>≡</span><div><p className="eyebrow">Состав документа</p><h3>{operation.pcName ? 'Конфигурация ПК' : 'Товарные позиции'}</h3></div></div><div className="document-lines">{data.items.map((item) => <div key={item.id}><span><b>{item.sku} {item.serialTracked && <em className="serial-badge">S/N</em>}</b><strong>{item.productName}</strong><small>{item.quantity} {item.unit}{item.returnedQuantity > 0 ? ` · возвращено ${item.returnedQuantity}` : ''}</small>{item.serialTracked && item.serialUnits.length > 0 && <small className="document-serials">{item.serialUnits.map((unit) => `${unit.serialNumber} · ${unit.status === 'in_stock' ? 'склад' : unit.status === 'in_transit' ? 'в пути' : unit.status === 'sold' ? 'продано' : unit.status}`).join('  /  ')}</small>}</span>{operation.type === 'purchase' && user.canViewFinance ? <span className="landed-cost-line"><small>Товар: {money(item.lineCost)}</small><small>Доставка: <b className={(item.additionalCostAmount || 0) > 0 ? 'amber-text' : ''}>{money(item.additionalCostAmount)}</b></small><small>Себестоимость / шт: <b>{money(item.landedUnitCost)}</b></small><strong>Итого: {money(item.landedLineCost)}</strong></span> : <span><small>{operation.pcName ? 'Часть общей цены ПК' : 'Сумма позиции'}</small><b>{money(item.lineTotal)}</b></span>}</div>)}</div></section>}
        {operation.type === 'purchase' && data.costAdjustments.length > 0 && <section className="drawer-section"><div className="drawer-section-title"><span>＋</span><div><p className="eyebrow">Затраты по закупке</p><h3>Доставка и допрасходы</h3></div></div><div className="trace-list purchase-cost-list">{data.costAdjustments.map((adjustment) => { const item = data.items.find((line) => line.id === adjustment.operationItemId); return <div key={adjustment.id} className={adjustment.voidedAt ? 'voided-cost' : ''}><span>{adjustment.voidedAt ? '×' : '+'}</span><div><strong>{purchaseCostLabels[adjustment.category] || adjustment.category} · {item?.productName || 'Позиция'}</strong><small>{dateTime(adjustment.occurredAt)}{adjustment.note ? ` · ${adjustment.note}` : ''}{adjustment.voidedAt ? ` · отменено ${dateTime(adjustment.voidedAt)}` : ''}</small></div><b>{money(adjustment.amount)}</b>{!adjustment.voidedAt && ['owner', 'admin'].includes(user.role) && <button className="row-action allocation-unlink" disabled={acting} onClick={() => voidPurchaseCost(adjustment.id)}>Отменить</button>}</div>; })}</div></section>}
        {operation.type === 'sale' && user.canViewFinance && <section className="drawer-section"><div className="drawer-section-title"><span>−</span><div><h3>Расходы по продаже</h3><small>Итого: {money(operation.saleExpenseAmount || 0)} · учтены в прибыли</small></div></div><div className="sale-expenses-list">{(data.saleExpenses || []).map(e=><div key={e.id} className="sale-expense-row"><div><strong>{e.category}{e.voidedAt?' · отменён':''}</strong><small>{dateTime(e.occurredAt)}{e.note?` · ${e.note}`:''}</small></div><b>{money(e.amount)}</b>{!e.voidedAt&&<><button className="row-action" disabled={acting} onClick={()=>setExpenseEditor(e.id)}>Изменить</button><button className="row-action" disabled={acting} onClick={()=>void saleAction('void-expense',e.id)}>Отменить</button></>}</div>)}{!data.saleExpenses?.length&&<p className="muted">Дополнительных расходов нет.</p>}</div></section>}
        {operation.type === 'sale' && <SaleWarrantyCard key={`${operation.id}:${operation.version}:${operation.status}`} operation={operation} user={user} onIssued={load} />}
        <section className="drawer-section"><div className="drawer-section-title"><span>□</span><div><p className="eyebrow">Склад</p><h3>Движение товара</h3></div></div>{data.inventoryMovements.length ? <div className="trace-list">{data.inventoryMovements.map((item) => <div key={item.id}><span className={item.quantityDelta > 0 ? 'positive' : 'negative'}>{item.quantityDelta > 0 ? '+' : ''}{item.quantityDelta}</span><div><strong>{item.productName}</strong><small>{item.sku} · {item.warehouseName}</small></div><b>{dateTime(item.occurredAt)}</b></div>)}</div> : <div className="drawer-empty">Складских движений ещё нет</div>}</section>
        <section className="drawer-section"><div className="drawer-section-title"><span>⌁</span><div><p className="eyebrow">Изменения</p><h3>История документа</h3></div></div><div className="history-list">{data.history.map((item) => <div key={item.id}><i /><div><strong>{auditLabels[item.action] || item.action}</strong><small>{item.actorName} · {dateTime(item.occurredAt)}</small></div></div>)}</div></section>
      </>}
    </aside>
    {editingSale && data && <SaleEditor data={data} onClose={()=>setEditingSale(false)} onSaved={async()=>{await load();await onChanged();}}/>}
    {expenseEditor && data && <SaleExpenseEditor data={data} expense={(data.saleExpenses||[]).find(e=>e.id===expenseEditor)||null} onClose={()=>setExpenseEditor(null)} onSaved={async()=>{await load();await onChanged();}}/>}
  </div>;
}
