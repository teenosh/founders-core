'use client';

import { useEffect, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { CloseIcon } from './close-icon';
import { preventSearchSubmit } from './ui-events';
import { PC_SLOTS, availableStock, pcEstimatedCost, pcSlot, type PcConfiguration } from './pc-configurator-model';
import type { CatalogData, InventoryUnit } from './types';

const money = (value: number) => `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;

export function PcConfigurator({ catalog, value, onChange, canViewCost, disabled, onBusy, mode = 'sale', initialUnits = {}, compact = false }: {
  catalog: CatalogData | null; value: PcConfiguration; onChange: (value: PcConfiguration) => void;
  canViewCost: boolean; disabled: boolean; onBusy: (busy: boolean) => void;
  mode?: 'sale' | 'build'; initialUnits?: Record<string, Array<Pick<InventoryUnit, 'id' | 'serialNumber'>>>; compact?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [units, setUnits] = useState<Record<string, Array<Pick<InventoryUnit, 'id' | 'serialNumber'>>>>(initialUnits);
  const [loadingId, setLoadingId] = useState('');
  const [error, setError] = useState('');
  const [compositionExpanded, setCompositionExpanded] = useState(value.parts.length === 0);
  const [activeSlot, setActiveSlot] = useState<string>(() => {
    const first = catalog?.products.find(product => product.id === value.parts[0]?.productId);
    return first ? pcSlot(first.category) : PC_SLOTS[0][0];
  });
  const [serialExpanded, setSerialExpanded] = useState<Record<string, boolean>>({});
  const mounted = useRef(false);
  const pending = useRef(false);
  const pendingRequest = useRef<AbortController | null>(null);
  const restoredSerialIds=(catalog?.products||[]).filter(p=>p.serialTracked&&value.parts.some(i=>i.productId===p.id)).map(p=>p.id).sort().join(',');
  useEffect(()=>{
    const controller=new AbortController();
    if(!restoredSerialIds)return;
    Promise.all(restoredSerialIds.split(',').map(async id=>({id,choices:(await requestJson(`/api/products/${id}/units?status=in_stock&available=1`,{signal:controller.signal})).units as InventoryUnit[]})))
      .then(rows=>{if(!controller.signal.aborted)setUnits(current=>({...current,...Object.fromEntries(rows.map(r=>[r.id,[...new Map([...(initialUnits[r.id]||[]),...r.choices].map(u=>[u.id,u])).values()]]))}));})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return()=>controller.abort();
    // IDs drive reloading; the initial units are reserved units supplied by the build editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[restoredSerialIds]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; pendingRequest.current?.abort(); }; }, []);
  const products = (catalog?.products || []).filter((item) => !item.archived);
  const normalizedQuery = query.trim().toLocaleLowerCase('ru');
  const estimate = pcEstimatedCost(value.parts, products);
  const locked = disabled || Boolean(loadingId);
  const partCount = value.parts.reduce((sum, part) => sum + part.quantity, 0);
  const needsSerials = value.parts.some(part => products.find(product => product.id === part.productId)?.serialTracked && part.unitIds.length !== part.quantity);

  async function add(productId: string) {
    if (!productId || pending.current || disabled) return;
    const product = products.find((item) => item.id === productId);
    if (!product || availableStock(product) < 1 || value.parts.some((part) => part.productId === productId)) return;
    pending.current = true; setLoadingId(productId); setError(''); onBusy(true);
    const controller = new AbortController();
    pendingRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      if (product.serialTracked) {
        const result = await requestJson(`/api/products/${productId}/units?status=in_stock&available=1`, { signal: controller.signal });
        if (!mounted.current) return;
        const choices = [...(initialUnits[productId] || []), ...result.units];
        if (!choices.length) throw new Error('Нет доступных серийных единиц этой комплектующей');
        setUnits((current) => ({ ...current, [productId]: [...new Map(choices.map(unit => [unit.id, unit])).values()] }));
      }
      if (mounted.current) {
        onChange({ ...value, parts: [...value.parts, { productId, quantity: 1, unitIds: [] }] });
        if (compact) {
          setActiveSlot(pcSlot(product.category));
          setSerialExpanded(current => ({ ...current, [productId]: true }));
        }
      }
    } catch (caught) { if (mounted.current) setError(controller.signal.aborted ? 'Сервер не ответил вовремя. Попробуйте выбрать комплектующую ещё раз.' : caught instanceof Error ? caught.message : 'Не удалось добавить комплектующую'); }
    finally { window.clearTimeout(timeout); pendingRequest.current = null; pending.current = false; if (mounted.current) { setLoadingId(''); onBusy(false); } }
  }

  return <section className={`pc-configurator full${compact ? ' pc-config-compact' : ''}`} aria-label="Конфигуратор готового ПК">
    <div className="pc-config-head"><label><span>Название ПК</span><input value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} maxLength={160} placeholder="Например, игровой ПК · 7500F / RTX 3070" disabled={locked} required /></label><label><span>{mode === 'build' ? 'Плановая цена ПК · необязательно' : 'Цена всего ПК для покупателя'}</span><div className="input-suffix"><input value={value.price} inputMode="numeric" onChange={(event) => onChange({ ...value, price: event.target.value.replace(/\D/g, '') })} placeholder="Можно заполнить позже" disabled={locked} required={mode === 'sale'} /><b>₸</b></div></label></div>
    {compact && <button type="button" className="pc-composition-toggle" aria-expanded={compositionExpanded} disabled={locked} onClick={() => setCompositionExpanded(current => !current)}><span><strong>{partCount ? 'Состав ПК' : 'Выбрать комплектующие'}</strong><small>{partCount ? `${partCount} комплектующих` : 'Добавьте товары со склада'}{needsSerials ? ' · выберите серийные номера' : ''}</small></span><b>{compositionExpanded ? 'Свернуть' : 'Открыть'}</b></button>}
    <div className={compact ? 'pc-composition-body' : undefined} hidden={compact && !compositionExpanded}>
    <label className="pc-config-search" data-dialog-filter><span>Найти комплектующую</span><input type="search" value={query} onChange={(event) => {
      const nextQuery = event.target.value;
      setQuery(nextQuery);
      if (compact && nextQuery.trim()) {
        const match = products.find(product => availableStock(product) > 0 && [product.name, product.sku, ...product.inventoryRecords.flatMap(record => record.serialNumbers)].some(text => text.toLocaleLowerCase('ru').includes(nextQuery.trim().toLocaleLowerCase('ru'))));
        if (match) setActiveSlot(pcSlot(match.category));
      }
    }} onKeyDown={preventSearchSubmit} placeholder="Название или код товара" disabled={locked} /></label>
    {!catalog ? <p role="status">Загружаем склад…</p> : <div className="pc-config-slots">{PC_SLOTS.map(([slot, label]) => {
      const selected = value.parts.filter((part) => pcSlot(products.find((item) => item.id === part.productId)?.category || '') === slot);
      const options = products.filter((product) => pcSlot(product.category) === slot && !value.parts.some((part) => part.productId === product.id)
        && (!normalizedQuery || [product.name, product.sku, ...product.inventoryRecords.flatMap((record) => record.serialNumbers)].some((text) => text.toLocaleLowerCase('ru').includes(normalizedQuery))))
        .sort((a, b) => Number(availableStock(b) > 0) - Number(availableStock(a) > 0) || a.name.localeCompare(b.name, 'ru'));
      const slotExpanded = !compact || activeSlot === slot;
      const selectedCount = selected.reduce((sum, part) => sum + part.quantity, 0);
      return <section className={`pc-config-slot ${selected.length ? 'pc-slot-selected' : ''}`} key={slot} hidden={compact && Boolean(normalizedQuery) && !selected.length && !options.length}>
        {compact ? <h3><button type="button" className="pc-slot-toggle" aria-expanded={slotExpanded} disabled={locked} onClick={() => setActiveSlot(current => current === slot ? '' : slot)}><span><strong>{label}</strong>{selected.length > 0 && <small className="pc-slot-preview">{selected.map(part => products.find(product => product.id === part.productId)?.name || 'Комплектующая недоступна').join(', ')}</small>}</span><span>{selectedCount || 'Выбрать'}<b aria-hidden="true">{slotExpanded ? ' −' : ' +'}</b></span></button></h3> : <h3>{label}<span>{selectedCount || '—'}</span></h3>}
        <div className={compact ? 'pc-slot-body' : undefined} hidden={!slotExpanded}>
        {selected.map((part) => {
          const product = products.find((item) => item.id === part.productId)!;
          if (!product) return <div className="form-error" data-pc-product-id={part.productId} key={part.productId}>Комплектующая недоступна.<button type="button" disabled={locked} onClick={()=>onChange({...value,parts:value.parts.filter(row=>row.productId!==part.productId)})}>Убрать из ПК</button></div>;
          const showSerials = !compact || (serialExpanded[part.productId] ?? part.unitIds.length !== part.quantity);
          const serialChoices = <>
            {part.unitIds.length>0&&<button type="button" disabled={locked} onClick={()=>onChange({...value,parts:value.parts.map(row=>row.productId===part.productId?{...row,unitIds:[]}:row)})}>Сбросить выбор серийников</button>}
            <div>{(units[part.productId] || []).map((unit) => <label key={unit.id}><input type="checkbox" checked={part.unitIds.includes(unit.id)} disabled={locked || (!part.unitIds.includes(unit.id) && part.unitIds.length >= part.quantity)} onChange={() => onChange({ ...value, parts: value.parts.map((row) => row.productId === part.productId ? { ...row, unitIds: row.unitIds.includes(unit.id) ? row.unitIds.filter((id) => id !== unit.id) : [...row.unitIds, unit.id] } : row) })} /><b>{unit.serialNumber}</b></label>)}</div>
          </>;
          return <div className="pc-selected-part" data-pc-product-id={part.productId} key={part.productId}><div><strong>{product.name}</strong><small>{availableStock(product)} {product.unit} доступно{canViewCost && pcEstimatedCost([part], products) === null ? ' · цена закупки не заполнена' : ''}</small></div><label className="pc-part-quantity"><span>Количество</span><input aria-label={`Количество ${product.name}`} type="number" min={1} max={availableStock(product)} step={1} value={part.quantity || ''} disabled={locked} onInvalid={(event) => {
            if (!compact || (compositionExpanded && slotExpanded)) return;
            event.preventDefault();
            const input = event.currentTarget;
            setCompositionExpanded(true);
            setActiveSlot(slot);
            window.requestAnimationFrame(() => { if (input.getClientRects().length) { input.focus(); input.reportValidity(); } });
          }} onChange={(event) => { const quantity = Number(event.target.value); onChange({ ...value, parts: value.parts.map((row) => row.productId === part.productId ? { ...row, quantity, unitIds: row.unitIds.slice(0, Math.max(0, quantity)) } : row) }); }} /></label><button type="button" className="pc-remove-part" aria-label={`Убрать ${product.name} из ПК`} disabled={locked} onClick={() => onChange({ ...value, parts: value.parts.filter((row) => row.productId !== part.productId) })}><CloseIcon /></button>
            {product.serialTracked && <div className="serial-unit-picker pc-serials">
              {compact ? <button type="button" className="pc-serial-toggle" aria-expanded={showSerials} disabled={locked} onClick={() => setSerialExpanded(current => ({ ...current, [part.productId]: !showSerials }))}>Серийные номера: {part.unitIds.length} из {part.quantity}<b aria-hidden="true">{showSerials ? ' −' : ' +'}</b></button> : <span>Серийные номера: {part.unitIds.length} из {part.quantity}</span>}
              {compact ? <div className="pc-serial-options" hidden={!showSerials}>{serialChoices}</div> : serialChoices}
            </div>}
          </div>;
        })}
        <label className="pc-slot-picker"><span className="sr-only">Добавить: {label}</span><select value="" onChange={(event) => void add(event.target.value)} disabled={locked || !options.some((item) => availableStock(item) > 0)}><option value="">{loadingId && options.some((item) => item.id === loadingId) ? 'Загружаем серийники…' : options.some((item) => availableStock(item) > 0) ? `＋ ${selected.length ? 'Ещё комплектующая' : 'Выбрать со склада'}` : normalizedQuery ? 'Нет совпадений' : 'Нет доступных комплектующих'}</option>{options.map((product) => <option value={product.id} key={product.id} disabled={availableStock(product) < 1}>{product.name} · {availableStock(product)} {product.unit}{availableStock(product) < 1 && product.statusCounts.in_build ? ' · в другой сборке' : ''}</option>)}</select></label>
        </div>
      </section>;
    })}</div>}
    </div>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="pc-config-summary"><span><b>1 ПК</b> · {partCount} комплектующих</span>{canViewCost && <span>Оценка себестоимости: <b>{estimate === null ? 'Есть незаполненные цены' : money(estimate)}</b></span>}</div>
    <p className="pc-config-hint">{mode === 'build' ? 'Состав будет закреплён за этим ПК. Продажи, списания денег и налогов сейчас не будет.' : 'При сохранении продажи спишется весь состав; точная себестоимость возьмётся из партий склада.'} Совместимость комплектующих проверьте самостоятельно.</p>
  </section>;
}
