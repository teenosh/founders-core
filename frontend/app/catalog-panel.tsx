'use client';
/* eslint-disable @next/next/no-img-element -- authenticated private media cannot use the public image optimizer */

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { requestJson } from './api-client';
import { InventoryQuickFill } from './inventory-quick-fill';
import { ProductInlineEditor } from './product-inline-editor';
import { CloseIcon } from './close-icon';
import { OlxPublishButton } from './olx-publish';
import type { ProductDetailsProduct } from './product-inline-model';
import './product-inline-editor.css';
import { catalogAvailability, filterCatalogContext, groupCatalogProducts, sortCatalogProducts, type StockFilter, type SortMode } from './catalog-view';
import { PRODUCT_CATEGORIES, productCategoryOptions } from './product-categories';
import type { CatalogData, Product, SessionUser } from './types';

const movementLabels: Record<string, string> = {
  receipt: 'Приход', sale: 'Продажа', return: 'Возврат', writeoff: 'Списание', adjustment: 'Корректировка', inventory: 'Инвентаризация',
};


const purchaseStatusLabels: Record<string, string> = {
  pending: 'Ожидает оплаты', paid: 'Оплачено', partial: 'Частично оплачено',
  overdue: 'Оплата просрочена', closed: 'Закрыто',
};

function money(value: number | null) {
  return value === null ? 'Скрыто' : `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;
}

function optionalMoney(value: number | null, canViewCost = true) {
  if (value === null) return canViewCost ? 'Не заполнено' : 'Скрыто';
  return `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;
}

function date(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(value));
}

function stockState(product: Product) {
  if (product.archived) return { className: 'muted', label: 'Архив' };
  if (product.quantity > 0) return { className: 'ready', label: 'В наличии' };
  if (product.incomingQuantity > 0) return { className: 'incoming', label: 'В пути' };
  if (product.statusCounts.repair) return { className: 'shortage', label: 'На ремонте' };
  if (product.statusCounts.in_build) return { className: 'incoming', label: 'В сборке' };
  if (product.statusCounts.defective) return { className: 'shortage', label: 'Брак' };
  if (product.statusCounts.reserved) return { className: 'incoming', label: 'Резерв' };
  return { className: 'empty', label: 'Нет в наличии' };
}

function isoDate(value: string | null) {
  if (!value) return 'Не заполнено';
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));
}


function averageStockCost(product: Product) {
  const activeRecords = product.inventoryRecords.filter((record) => record.quantity > 0);
  if (activeRecords.length && activeRecords.some((record) => !record.basePurchasePriceKnown)) return null;
  if (product.stockValue === null) return null;
  if (product.quantity > 0) return Math.round(product.stockValue / product.quantity);
  if (activeRecords.length) {
    const totalQuantity = activeRecords.reduce((sum, record) => sum + record.quantity, 0);
    const totalPurchaseCost = activeRecords.reduce(
      (sum, record) => sum + Number(record.basePurchasePrice || 0) * record.quantity,
      0,
    );
    return totalQuantity > 0 ? Math.round(totalPurchaseCost / totalQuantity) : null;
  }
  return product.purchasePrice;
}

function purchaseStatusClass(status: string) {
  if (['paid', 'closed'].includes(status)) return 'ready';
  if (status === 'overdue') return 'shortage';
  return 'incoming';
}

function plural(value: number, one: string, few: string, many: string) {
  const lastTwo = value % 100;
  const last = value % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export function CatalogPanel({ user, onCreatePurchase, onOpenPurchases, initialProductId, renderProductActions }: {
  initialProductId?: string;
  user: SessionUser;
  onCreatePurchase: () => void;
  onOpenPurchases: () => void;
  renderProductActions?: (product: Product, disabled: boolean) => ReactNode;
}) {
  const [data, setData] = useState<CatalogData | null>(null);
  const [quickFill,setQuickFill]=useState(false);
  const [query, setQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('active');
  const [sortMode, setSortMode] = useState<SortMode>('category');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [togglingProductId, setTogglingProductId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState(initialProductId||'');
  const [failedPhotoIds, setFailedPhotoIds] = useState<string[]>([]);
  const [itemModalBusy, setItemModalBusyState] = useState(false);
  const itemModalRef = useRef<HTMLElement>(null);
  const itemModalBusyRef = useRef(false);
  const itemModalDirtyRef = useRef(false);
  const canManage = ['owner', 'admin', 'manager'].includes(user.role);
  const canViewCost = canManage;
  const initialLoading = loading && !data;
  const initialLoadFailed = !loading && !data && Boolean(error);

  async function load(): Promise<CatalogData | null> {
    setLoading(true);
    try { const result = await requestJson<CatalogData>('/api/catalog'); setData(result); setFailedPhotoIds([]); setError(''); return result; }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить склад'); return null; }
    finally { setLoading(false); }
  }

  useEffect(() => {
    let cancelled = false;
    requestJson('/api/catalog')
      .then((result) => { if (!cancelled) { setData(result); setFailedPhotoIds([]); setError(''); } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить склад'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const categoryOptions = useMemo(() => productCategoryOptions(data?.products.map((item) => item.category) || []), [data]);
  const contextualProducts = useMemo(() => filterCatalogContext(data?.products || [], query, stockFilter), [data, query, stockFilter]);
  const products = useMemo(() => sortCatalogProducts(contextualProducts, 'all', sortMode), [contextualProducts, sortMode]);
  const shelves = useMemo(() => groupCatalogProducts(products, PRODUCT_CATEGORIES), [products]);

  const selectedProduct: ProductDetailsProduct | null = (data?.products || []).find((item) => item.id === selectedProductId) || null;
  const itemModalOpen = showForm || Boolean(selectedProduct);
  const itemModalView = showForm ? 'create' : selectedProduct ? `detail:${selectedProduct.id}` : 'closed';

  const setItemModalBusy = useCallback((busy: boolean) => {
    itemModalBusyRef.current = busy;
    setItemModalBusyState(busy);
  }, []);

  const setItemModalDirty = useCallback((dirty: boolean) => { itemModalDirtyRef.current = dirty; }, []);

  const closeItemModal = useCallback(() => {
    if (itemModalBusyRef.current) return;
    if (itemModalDirtyRef.current && !window.confirm('Закрыть карточку без сохранения изменений?')) return;
    itemModalDirtyRef.current = false;
    setShowForm(false);
    setSelectedProductId('');
    setError('');
  }, []);

  useEffect(() => {
    if (!itemModalOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    function handleModalKeys(event: KeyboardEvent) {
      // A nested native dialog (for example the OLX draft) owns Escape and focus itself.
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
      const modal = itemModalRef.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeItemModal();
        return;
      }
      if (event.key !== 'Tab' || !modal) return;
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [href], [tabindex]:not([tabindex="-1"])'))
        .filter((element) => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        modal.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!modal.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === modal || !modal.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', handleModalKeys);
    return () => {
      window.removeEventListener('keydown', handleModalKeys);
      previouslyFocused?.focus();
    };
  }, [closeItemModal, itemModalOpen]);

  useEffect(() => {
    if (!itemModalOpen) return;
    const focusFrame = window.requestAnimationFrame(() => {
      const modal = itemModalRef.current;
      if (!modal) return;
      const formControl = modal.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
      (showForm ? formControl : modal)?.focus();
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [itemModalOpen, itemModalView, showForm]);

  async function toggle(product: Product) {
    if (togglingProductId) return;
    setTogglingProductId(product.id); setItemModalBusy(true); setError('');
    try { await requestJson(`/api/products/${product.id}/toggle`, { method: 'POST', body: '{}' }); await load(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось изменить товар'); }
    finally { setTogglingProductId(''); setItemModalBusy(false); }
  }

  const incomingUnits = data?.summary.incomingUnits || 0;
  const inboundPurchases = data?.inboundPurchases || [];
  const importedInboundRecords = (data?.products || []).flatMap((product) => product.inventoryRecords
    .filter((record) => record.status === 'in_transit')
    .map((record) => ({ ...record, productName: product.name, unit: product.unit })));
  const inboundBatchCount = inboundPurchases.length + importedInboundRecords.length;

  return <>
    {quickFill&&data&&<InventoryQuickFill products={data.products} onClose={()=>setQuickFill(false)} onSaved={async()=>{await load();}}/>}
    {canManage&&data&&<button type="button" className="secondary-button" style={{marginBottom:12}} onClick={()=>setQuickFill(true)}>Дополнить данные склада</button>}
    <section className="page-heading"><div><h1>Склад</h1></div>{canManage && !initialLoading && !initialLoadFailed && !itemModalOpen && <div className="heading-actions"><button className="secondary-button" onClick={() => { setShowForm(true); setSelectedProductId(''); }}>Добавить товар</button><button className="primary-button" onClick={onCreatePurchase}>＋ Новая закупка</button></div>}</section>
    {error && !initialLoadFailed && !itemModalOpen && <div className="context-banner error-banner"><span>!</span><p><strong>{error}</strong></p></div>}
    {initialLoading ? <section className="panel loading-panel">Загружаем склад…</section> : initialLoadFailed ? <section className="panel access-denied"><span>!</span><div><h2>Склад не загрузился</h2><p>Проверьте соединение с сервером и повторите запрос.</p><button className="secondary-button" onClick={load}>Повторить</button></div></section> : <>
      <div className="workspace-stock-summary" aria-label="Сводка склада">
        <span><strong>{data?.summary.totalUnits || 0}</strong> единиц на складе</span>
        <span><strong>{incomingUnits}</strong> в пути</span>
        <span>Учтённая стоимость: <strong>{money(data?.summary.stockValue ?? null)}</strong></span>
      </div>
      <section className="workspace-stock-panel">
          <div className="workspace-stock-toolbar">
            <label className="module-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Поиск по складу" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Найти товар, серийник или штрихкод" /></label>
            <label><span>Показывать</span><select value={stockFilter} onChange={(event) => setStockFilter(event.target.value as StockFilter)}><option value="active">Все активные</option><option value="in_stock">На складе</option><option value="incoming">В пути</option><option value="repair">На ремонте</option><option value="in_build">В сборке</option><option value="reserved">Зарезервировано</option><option value="defective">Брак</option><option value="incomplete">Нужно заполнить</option><option value="out">Нет в наличии</option><option value="archived">Архив</option></select></label>
            <label><span>Порядок в категории</span><select value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)}><option value="category">По названию</option><option value="quantity_desc">Больше остаток</option><option value="value_desc">Дороже склад</option></select></label>
          </div>
        <div className="catalog-result-line" aria-live="polite"><span>{products.length} {plural(products.length, 'модель', 'модели', 'моделей')} · {shelves.length} {plural(shelves.length, 'категория', 'категории', 'категорий')}</span>{(query || stockFilter !== 'active') && <button type="button" onClick={() => { setQuery(''); setStockFilter('active'); }}>Сбросить фильтры</button>}</div>
        <div className="studio-shelves">
          {shelves.map((shelf) => <section className={`studio-shelf ${shelf.products.length > 1 ? 'shelf-wide' : ''}`} key={shelf.category} aria-label={shelf.category}>
            <header><h2>{shelf.category}</h2><span>{shelf.products.length} {plural(shelf.products.length, 'модель', 'модели', 'моделей')}</span></header>
            <div className={`studio-shelf-cards ${shelf.products.length === 2 ? 'shelf-pair' : ''}`}>{shelf.products.map((product) => {
            const averageCost = averageStockCost(product);
            const state = stockState(product);
            const incompleteLabel = `Нужно дополнить ${product.missingCount} ${plural(product.missingCount, 'поле', 'поля', 'полей')}`;
            return <button key={product.id} className="studio-stock-card" type="button" aria-haspopup="dialog" aria-controls="inventory-item-modal" onClick={() => { setError(''); setSelectedProductId(product.id); setShowForm(false); }}>
              <span className="studio-stock-title">{product.photoId && !failedPhotoIds.includes(product.photoId) && <span className="workspace-stock-photo"><img src={`/api/photos/${product.photoId}/content`} alt="" loading="lazy" onError={() => setFailedPhotoIds((current) => current.includes(product.photoId as string) ? current : [...current, product.photoId as string])} /></span>}<strong>{product.name}</strong>{product.missingCount > 0 && <span className="workspace-stock-warning" role="img" aria-label={incompleteLabel} title={incompleteLabel}>!</span>}<span className="studio-card-arrow" aria-hidden="true">↗</span></span>
              <span className="studio-stock-availability"><b className={product.quantity > 0 ? 'positive' : 'muted'}>{product.quantity} {product.unit} на складе</b><span className={state.className}>{catalogAvailability(product)}</span></span>
              <span className="studio-stock-prices"><span><small>Себестоимость / шт.</small><b className={averageCost === null && canViewCost ? 'muted' : ''}>{optionalMoney(averageCost, canViewCost)}</b></span><span><small>Цена продажи</small><b className="studio-price">{product.salePrice > 0 ? money(product.salePrice) : 'Не заполнено'}</b></span></span>
            </button>;
          })}</div></section>)}
          {products.length === 0 && <div className="empty-state"><strong>{data?.products.length ? 'По этим фильтрам ничего нет' : 'Склад пока пуст'}</strong><span>{data?.products.length ? 'Измените статус или поисковый запрос.' : 'Создайте закупку или добавьте комплектующие, которые уже есть.'}</span></div>}
        </div>
      </section>
      <details className="panel workspace-disclosure" style={{ marginTop: 20 }}>
        <summary><span><strong>Ожидает приёмки</strong><small>{inboundBatchCount} {plural(inboundBatchCount, 'партия', 'партии', 'партий')} в пути</small></span></summary>
        <div className="workspace-incoming-body">
            <div className="catalog-inbound-list">{inboundPurchases.map((purchase) => <article className="catalog-inbound-card" key={purchase.id}>
              <div><span>{purchase.number}</span><em className={`stock-state ${purchaseStatusClass(purchase.status)}`}>{purchaseStatusLabels[purchase.status] || purchase.status}</em></div>
              <h3>{purchase.supplierName}</h3>
              <ul>{purchase.items.slice(0, 3).map((item) => <li key={item.id}><span>{item.productName}</span><b>{item.quantity} {item.unit}</b></li>)}</ul>
              {purchase.itemCount > 3 && <small>Ещё {purchase.itemCount - 3} поз.</small>}
              <dl>
                <div><dt>Закуплено</dt><dd>{shortDate(purchase.occurredAt)}</dd></div>
                {purchase.dueAt && <div><dt>Оплатить до</dt><dd>{shortDate(purchase.dueAt)}</dd></div>}
                {purchase.totalAmount !== null && <div><dt>Сумма</dt><dd>{money(purchase.totalAmount)}</dd></div>}
                {purchase.deliveryCostAdded !== null && <div><dt>Доп. расходы</dt><dd className={purchase.deliveryCostAdded ? 'ready-text' : 'attention-text'}>{purchase.deliveryCostAdded ? money(purchase.additionalCostAmount) : 'не добавлены'}</dd></div>}
              </dl>
            </article>)}{importedInboundRecords.map((record) => <article className="catalog-inbound-card imported" key={record.id}>
              <div><span>Текущая партия</span><em className="stock-state incoming">В пути</em></div>
              <h3>{record.supplierName || 'Поставщик не заполнен'}</h3>
              <ul><li><span>{record.productName}</span><b>{record.quantity} {record.unit}</b></li></ul>
              <dl>
                <div><dt>Дата покупки</dt><dd className={!record.purchasedAt ? 'attention-text' : ''}>{record.purchasedAt ? isoDate(record.purchasedAt) : 'не заполнена'}</dd></div>
                <div><dt>Цена / шт.</dt><dd className={!record.basePurchasePriceKnown ? 'attention-text' : ''}>{optionalMoney(record.basePurchasePrice, canViewCost)}</dd></div>
                <div><dt>Карго</dt><dd className={!record.deliveryCostKnown ? 'attention-text' : ''}>{optionalMoney(record.deliveryCostTotal, canViewCost)}</dd></div>
              </dl>
            </article>)}{!inboundBatchCount && <div className="catalog-inbound-empty"><strong>Всё принято</strong><span>Новых поставок в пути сейчас нет.</span></div>}</div>
            <button className="catalog-open-purchases" type="button" onClick={onOpenPurchases}>Открыть все закупки →</button>

        </div>
      </details>

      <details className="panel catalog-movement-details">
        <summary><span><b>Последние движения</b><small>Приходы, продажи, возвраты и корректировки</small></span><strong>{data?.movements.length || 0}</strong></summary>
        <div className="movement-list">{(data?.movements || []).map((movement) => <div className="movement-row" key={movement.id}><span className={movement.quantityDelta > 0 ? 'movement-in' : 'movement-out'}>{movement.quantityDelta > 0 ? '+' : ''}{movement.quantityDelta}</span><span><strong>{movement.productName}</strong><small>{movementLabels[movement.type] || movement.type} · {movement.operationNumber || `код ${movement.sku}`}</small></span><time>{date(movement.occurredAt)}</time></div>)}{!loading && !error && !data?.movements.length && <div className="empty-state"><span>Движений пока нет</span></div>}</div>
      </details>
    </>}
    {itemModalOpen && <div className="modal-backdrop inventory-item-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeItemModal(); }}>
      <section ref={itemModalRef} id="inventory-item-modal" tabIndex={-1} className="modal inventory-item-modal" role="dialog" aria-modal="true" aria-labelledby="inventory-item-modal-title" aria-busy={itemModalBusy}>
        <header className="inventory-item-modal-header">
          <div>
            <p className="eyebrow">{showForm ? 'Новая позиция' : 'Карточка комплектующей'}</p>
            <h2 id="inventory-item-modal-title">{showForm ? 'Внести комплектующую' : selectedProduct?.name || 'Комплектующая'}</h2>
            <span>{showForm ? 'Добавление текущего остатка без оформления закупки' : selectedProduct ? `${selectedProduct.category} · ${selectedProduct.sku}` : ''}</span>
          </div>
          <button type="button" onClick={closeItemModal} disabled={itemModalBusy} aria-label="Закрыть карточку"><CloseIcon /></button>
        </header>
        <div className="inventory-item-modal-body" onInputCapture={() => { if (showForm) itemModalDirtyRef.current = true; }}>
          {error && <div className="form-error inventory-item-modal-error">{error}</div>}
          {showForm && <ProductForm product={null} categoryOptions={categoryOptions} embedded onBusyChange={setItemModalBusy} onSaved={async () => { itemModalDirtyRef.current = false; await load(); setShowForm(false); }} onCancel={closeItemModal} />}
          {selectedProduct && !showForm && <ProductInlineEditor key={`${selectedProduct.id}:${selectedProduct.version}:${selectedProduct.inventoryRecords.map(record => record.version).join(',')}`} product={selectedProduct} categoryOptions={categoryOptions} canManage={canManage} canViewCost={canViewCost} busy={itemModalBusy} onBusyChange={setItemModalBusy} onDirtyChange={setItemModalDirty} onSaved={async () => (await load())?.products.find(product => product.id === selectedProduct.id) || null} onToggleArchive={() => void toggle(selectedProduct)} renderActions={renderProductActions || ((product, disabled) => <OlxPublishButton product={product} user={user} disabled={disabled} />)} />}
        </div>
      </section>
    </div>}
  </>;
}

function ProductForm({ product, categoryOptions, onSaved, onCancel, onBusyChange, embedded = false }: { product: Product | null; categoryOptions: string[]; onSaved: () => Promise<void>; onCancel: () => void; onBusyChange?: (busy: boolean) => void; embedded?: boolean }) {
  const [form, setForm] = useState({
    sku: product?.sku || '', name: product?.name || '', category: product?.category || '',
    purchasePrice: String(product?.purchasePrice || ''), salePrice: String(product?.salePrice || ''),
    minimumQuantity: String(product?.minimumQuantity || ''), openingQuantity: product ? '' : '1',
    trackingMode: product?.trackingMode || 'quantity',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const options = productCategoryOptions([...categoryOptions, form.category]);
  function field(name: keyof typeof form, value: string) { setForm((current) => ({ ...current, [name]: value })); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); onBusyChange?.(true); setError('');
    try {
      await requestJson(product ? `/api/products/${product.id}` : '/api/products', { method: product ? 'PATCH' : 'POST', body: JSON.stringify({
        sku: form.sku, name: form.name, category: form.category, unit: 'шт', trackingMode: form.trackingMode,
        purchasePrice: form.purchasePrice === '' ? null : Number(form.purchasePrice),
        salePrice: form.salePrice === '' ? null : Number(form.salePrice),
        minimumQuantity: Number(form.minimumQuantity || 0), openingQuantity: Number(form.openingQuantity || 0),
      }) });
      await onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить комплектующую'); }
    finally { setSaving(false); onBusyChange?.(false); }
  }
  const helper = product ? 'Название и справочные цены изменятся только для будущих документов.' : 'Это не создаёт новую трату. Неизвестные данные можно оставить пустыми и заполнить позже.';
  return <section className={`panel entity-form-panel product-form-panel${embedded ? ' embedded-form-panel' : ''}`}>{embedded ? <p className="embedded-form-copy">{helper}</p> : <div><p className="eyebrow">{product ? 'Карточка комплектующей' : 'Текущий склад'}</p><h2>{product ? 'Изменить комплектующую' : 'Внести то, что уже есть'}</h2><p className="helper-text">{helper}</p></div>}<form className="entity-form product-form" onSubmit={submit}><label className="wide"><span>Название</span><input disabled={saving} value={form.name} onChange={(event) => field('name', event.target.value)} placeholder="Например, Ryzen 7 7800X3D" required /></label><label><span>Категория</span><select disabled={saving} value={form.category} onChange={(event) => field('category', event.target.value)} required><option value="">Выберите категорию</option>{options.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>{!product && <label><span>Сколько сейчас есть</span><input inputMode="numeric" value={form.openingQuantity} disabled={saving || form.trackingMode === 'serial'} onChange={(event) => field('openingQuantity', event.target.value.replace(/\D/g, ''))} required /></label>}<label><span>Себестоимость одной</span><input disabled={saving} inputMode="numeric" value={form.purchasePrice} onChange={(event) => field('purchasePrice', event.target.value.replace(/\D/g, ''))} placeholder="Не заполнено" /></label><label><span>Плановая цена продажи</span><input disabled={saving} inputMode="numeric" value={form.salePrice} onChange={(event) => field('salePrice', event.target.value.replace(/\D/g, ''))} placeholder="Не заполнено" /></label><details className="product-advanced wide"><summary>Дополнительные настройки</summary><div><span className="internal-code">Внутренний код: <b>{product?.sku || 'создастся автоматически'}</b></span><label><span>Порог уведомления</span><input disabled={saving} inputMode="numeric" value={form.minimumQuantity} onChange={(event) => field('minimumQuantity', event.target.value.replace(/\D/g, ''))} placeholder="Не задан" /><small>Оставьте пустым, если уведомления об остатке не нужны.</small></label><label className="serial-mode-toggle"><input type="checkbox" disabled={saving} checked={form.trackingMode === 'serial'} onChange={(event) => setForm((current) => ({ ...current, trackingMode: event.target.checked ? 'serial' : 'quantity', openingQuantity: event.target.checked ? '' : current.openingQuantity || '1' }))} /><span><strong>Учёт по серийным номерам</strong><small>{product ? 'Каждая физическая единица будет учитываться отдельно.' : 'Серийный товар удобнее завести через закупку и сразу отсканировать S/N.'}</small></span></label></div></details><span className="entity-form-actions"><button type="button" className="secondary-button" onClick={onCancel} disabled={saving}>{embedded && product ? 'Назад к карточке' : 'Отмена'}</button><button className="primary-button" disabled={saving}>{saving ? 'Сохраняем…' : product ? 'Сохранить' : Number(form.openingQuantity || 0) > 0 ? 'Внести на склад' : 'Создать карточку'}</button></span></form>{error && <div className="form-error">{error}</div>}</section>;
}
