'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { requestJson } from './api-client';
import { productCategoryOptions } from './product-categories';
import { hasProductDetailsChanges, productDetailsChanges, productDetailsDraft, type ProductDetailsProduct, type ProductFields, type RecordFields } from './product-inline-model';
import type { InventoryRecordStatus, Product } from './types';

const statuses: Record<InventoryRecordStatus, string> = { in_stock: 'На складе', in_transit: 'В пути', reserved: 'Зарезервировано', defective: 'Брак', repair: 'На ремонте', in_build: 'В сборке' };
const money = (value: number | null) => value === null ? 'Не заполнено' : `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;

function DetailField({ label, value, onChange, editable, disabled, wide = false, type = 'text', multiline = false, maxLength, required = false, placeholder = 'Не заполнено' }: {
  label: string; value: string; onChange: (value: string) => void; editable: boolean; disabled: boolean; wide?: boolean;
  type?: 'text' | 'date' | 'number'; multiline?: boolean; maxLength?: number; required?: boolean; placeholder?: string;
}) {
  return <label className={`product-inline-field${wide ? ' wide' : ''}`}><span>{label}</span>{!editable
    ? <span className="product-inline-value">{value || placeholder}</span>
    : multiline ? <textarea value={value} onChange={event => onChange(event.target.value)} disabled={disabled} rows={2} maxLength={maxLength} placeholder={placeholder} />
      : <input type={type} value={value} onChange={event => onChange(event.target.value)} disabled={disabled} maxLength={maxLength} required={required} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 1 : undefined} placeholder={placeholder} />}</label>;
}

export function ProductInlineEditor({ product, categoryOptions, canManage, canViewCost, busy = false, onBusyChange, onDirtyChange, onSaved, onToggleArchive, renderActions }: {
  product: ProductDetailsProduct; categoryOptions: string[]; canManage: boolean; canViewCost: boolean; busy?: boolean;
  onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void;
  onSaved: () => Promise<ProductDetailsProduct | null>; onToggleArchive: () => void;
  renderActions?: (product: Product, disabled: boolean) => ReactNode;
}) {
  const [source, setSource] = useState(product);
  const [draft, setDraft] = useState(() => productDetailsDraft(product));
  const [saving, setSaving] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const guard = useRef(false);
  const dirty = hasProductDetailsChanges(source, draft) && !committed;
  const locked = saving || busy || committed;
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function field(name: keyof ProductFields, value: string) {
    onDirtyChange(true);
    setDraft(current => ({ ...current, product: { ...current.product, [name]: value } }));
    setMessage('');
  }
  function recordField(id: string, name: keyof RecordFields, value: string) {
    onDirtyChange(true);
    setDraft(current => ({ ...current, records: { ...current.records, [id]: { ...current.records[id], [name]: value } } }));
    setMessage('');
  }
  async function refresh() {
    const updated = await onSaved();
    if (!updated) { setMessage('Изменения сохранены. Обновите карточку, чтобы продолжить.'); return; }
    setSource(updated); setDraft(productDetailsDraft(updated)); setCommitted(false); setMessage('Изменения применены');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canManage || guard.current || locked || !dirty) return;
    guard.current = true; setSaving(true); onBusyChange(true); setError(''); setMessage('');
    try {
      const payload = productDetailsChanges(source, draft);
      await requestJson(`/api/products/${source.id}/details`, { method: 'PATCH', body: JSON.stringify(payload) });
      // The mutation has committed. A failed reload must not offer the same mutation again.
      setCommitted(true); onDirtyChange(false);
      try { await refresh(); }
      catch { setMessage('Изменения сохранены. Обновите карточку, чтобы продолжить.'); }
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось применить изменения'); }
    finally { guard.current = false; setSaving(false); onBusyChange(false); }
  }
  async function retryRefresh() {
    if (guard.current) return;
    guard.current = true; setSaving(true); onBusyChange(true);
    try { await refresh(); } catch { setMessage('Изменения сохранены, но карточка пока не обновилась. Повторите позже.'); }
    finally { guard.current = false; setSaving(false); onBusyChange(false); }
  }
  const options = productCategoryOptions([...categoryOptions, draft.product.category]);
  return <form className="product-inline-editor inventory-item-detail" onSubmit={submit}>
    <dl className="inventory-item-facts">
      <div><dt>На складе</dt><dd>{product.quantity} {product.unit}</dd></div>
      <div><dt>В пути</dt><dd>{product.incomingQuantity} {product.unit}</dd></div>
      <div><dt>Стоимость остатка</dt><dd>{canViewCost ? money(product.stockValue) : 'Скрыто'}</dd></div>
      <div><dt>Фото</dt><dd>{product.photoCount || product.inventoryRecords.filter(record => record.photoFilename).length || 'Не заполнено'}</dd></div>
      {Object.entries(statuses).filter(([status]) => status !== 'in_stock' && status !== 'in_transit' && Number(product.statusCounts[status as InventoryRecordStatus] || 0) > 0).map(([status, label]) => <div key={status}><dt>{label}</dt><dd>{product.statusCounts[status as InventoryRecordStatus]} {product.unit}</dd></div>)}
    </dl>
    {canManage && <p className="product-inline-hint">Нажмите на значение, чтобы изменить его. Сохраните всё одной кнопкой внизу.</p>}
    <div className="product-inline-grid">
      <DetailField label="Название" value={draft.product.name} onChange={value => field('name', value)} editable={canManage} disabled={locked} maxLength={240} required wide />
      <label className="product-inline-field"><span>Категория</span>{canManage ? <select value={draft.product.category} onChange={event => field('category', event.target.value)} disabled={locked} required>{options.map(option => <option key={option}>{option}</option>)}</select> : <span className="product-inline-value">{draft.product.category}</span>}</label>
      <DetailField label="Цена продажи, ₸" type="number" value={draft.product.salePrice} onChange={value => field('salePrice', value)} editable={canManage} disabled={locked} />
    </div>
    <details className="product-inline-extra"><summary>Настройки товара · {product.sku}</summary><div className="product-inline-grid">
      <DetailField label={product.inventoryRecords.length ? 'Цена покупки по партиям, ₸' : 'Справочная цена покупки, ₸'} type="number" value={canViewCost ? draft.product.purchasePrice : 'Скрыто'} onChange={value => field('purchasePrice', value)} editable={canManage && canViewCost && !product.inventoryRecords.length} disabled={locked} />
      <DetailField label="Порог уведомления об остатке" type="number" value={draft.product.minimumQuantity} onChange={value => field('minimumQuantity', value)} editable={canManage} disabled={locked} />
      <label className="product-inline-tracking wide">{canManage && <input type="checkbox" checked={draft.product.trackingMode === 'serial'} disabled={locked} onChange={event => field('trackingMode', event.target.checked ? 'serial' : 'quantity')} />}<span>Учёт {draft.product.trackingMode === 'serial' ? 'по серийным номерам' : 'по количеству'}</span></label>
    </div></details>
    {product.inventoryRecords.length > 0 && <div className="inventory-record-list"><h3>Партии и статусы</h3>{product.inventoryRecords.map((record, index) => {
      const values = draft.records[record.id];
      const cost = record.basePurchasePrice === null ? null : record.basePurchasePrice + Math.round((record.deliveryCostTotal || 0) / record.originalQuantity);
      return <section className="inventory-record-card" key={record.id} aria-label={`Партия ${index + 1}`}><header><span><em className={`record-status record-${record.status}`}>{statuses[record.status]}</em><small>Партия {index + 1}{record.warehouseName ? ` · ${record.warehouseName}` : ''}</small></span><b>{record.quantity} {product.unit}</b></header>
        <div className="product-inline-grid">
          <DetailField label={`Серийные номера · ${record.originalQuantity} шт. в партии`} value={values.serialNumbers} onChange={value => recordField(record.id, 'serialNumbers', value)} editable={canManage} disabled={locked} multiline wide />
          <DetailField label="Штрихкод" value={values.barcode} onChange={value => recordField(record.id, 'barcode', value)} editable={canManage} disabled={locked} maxLength={160} />
          <DetailField label="Поставщик" value={values.supplierName} onChange={value => recordField(record.id, 'supplierName', value)} editable={canManage} disabled={locked} maxLength={200} />
          <DetailField label="Покупка за штуку, ₸" type="number" value={canViewCost ? values.basePurchasePrice : 'Скрыто'} onChange={value => recordField(record.id, 'basePurchasePrice', value)} editable={canManage && canViewCost} disabled={locked} />
          <DetailField label="Доставка / карго за партию, ₸" type="number" value={canViewCost ? values.deliveryCostTotal : 'Скрыто'} onChange={value => recordField(record.id, 'deliveryCostTotal', value)} editable={canManage && canViewCost} disabled={locked} />
          <DetailField label="Дата покупки" type="date" value={values.purchasedAt} onChange={value => recordField(record.id, 'purchasedAt', value)} editable={canManage} disabled={locked} />
          <DetailField label="План продажи за штуку, ₸" type="number" value={values.plannedSalePrice} onChange={value => recordField(record.id, 'plannedSalePrice', value)} editable={canManage} disabled={locked} />
          <DetailField label="Имя файла фото" value={values.photoFilename} onChange={value => recordField(record.id, 'photoFilename', value)} editable={canManage} disabled={locked} maxLength={255} />
          <div className="product-inline-field"><span>Учтённый итог за штуку</span><span className="product-inline-value">{canViewCost ? money(cost) : 'Скрыто'}</span></div>
          <DetailField label="Комментарий" value={values.comment} onChange={value => recordField(record.id, 'comment', value)} editable={canManage} disabled={locked} multiline wide maxLength={4000} />
        </div>
      </section>;
    })}</div>}
    {canManage && <p className="product-inline-hint">Пустая цена — неизвестна, 0 — известная нулевая стоимость. Имя файла не загружает фото. Остаток и статус партии здесь не меняются.</p>}
    {error && <div className="form-error" role="alert">{error}</div>}
    {message && <p role="status" className="product-inline-message">{message}</p>}
    <div className="product-inline-actions" onKeyDownCapture={event => {
      // Inputs in a nested action dialog must not implicitly submit this product form.
      if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement && event.target.closest('dialog[open]')) event.preventDefault();
    }}>
      {renderActions?.(product, locked || dirty)}
      {canManage && <><button type="button" className="row-action" disabled={locked || dirty} onClick={onToggleArchive}>{product.archived ? 'Вернуть из архива' : 'В архив'}</button>
        {committed ? <button type="button" className="primary-button" disabled={saving || busy} onClick={() => void retryRefresh()}>Обновить карточку</button>
          : <button type="submit" className="primary-button" disabled={locked || !dirty}>{saving ? 'Применяем…' : 'Применить изменения'}</button>}</>}
    </div>
  </form>;
}
