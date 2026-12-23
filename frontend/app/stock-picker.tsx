'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { preventSearchSubmit } from './ui-events';
import type { CatalogData } from './types';
import { availableStock } from './pc-configurator-model';

export function StockPicker({ products, value, onChange, disabled = false, includeEmpty = false, compact = false }: {
  products: CatalogData['products']; value: string; onChange: (id: string) => void; disabled?: boolean; includeEmpty?: boolean; compact?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [expanded, setExpanded] = useState(!value);
  const [browsing, setBrowsing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const selected = products.find(p => p.id === value);
  const selectionRef = useRef<HTMLButtonElement>(null);
  const focusAfterSelection = useRef('');
  useEffect(() => {
    if (selected && focusAfterSelection.current === selected.id && !expanded) {
      selectionRef.current?.focus();
      focusAfterSelection.current = '';
    }
  }, [selected, expanded]);
  const eligible = useMemo(() => products.filter(p => !p.archived && (includeEmpty || availableStock(p) > 0)), [products, includeEmpty]);
  const categories = [...new Set(eligible.map(p => p.category))].sort((a,b) => a.localeCompare(b,'ru'));
  const visible = eligible.filter(p => (!category || p.category === category) && (!query.trim() || `${p.name} ${p.sku} ${p.category}`.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')))).sort((a,b) => a.name.localeCompare(b.name,'ru'));
  const showResults = !compact || browsing || Boolean(query.trim()) || Boolean(category);
  const results = compact && !showAll ? visible.slice(0, 5) : visible;
  return <div className={`stock-picker${compact ? ' stock-picker-compact' : ''}`}>
    {selected && <button ref={selectionRef} type="button" className="stock-picker-selection" disabled={disabled} aria-expanded={expanded} onClick={() => setExpanded(v => !v)}><span><strong>{selected.name}</strong><small>{selected.category} · свободно {availableStock(selected)} {selected.unit}</small></span><b>{expanded ? 'Свернуть' : 'Изменить'}</b></button>}
    {(expanded || !selected) && <><div className="stock-picker-filters" data-dialog-filter><input type="search" aria-label="Поиск комплектующей" placeholder="Название или модель…" value={query} onChange={e => { setQuery(e.target.value); setShowAll(false); }} onKeyDown={preventSearchSubmit} disabled={disabled}/><select aria-label="Категория комплектующих" value={category} onChange={e => { setCategory(e.target.value); setShowAll(false); }} disabled={disabled}><option value="">Все категории</option>{categories.map(c => <option key={c}>{c}</option>)}</select></div>
      {!showResults && <button type="button" className="stock-picker-browse" disabled={disabled} aria-expanded={false} onClick={() => setBrowsing(true)}>Показать товары со склада <span>{eligible.length}</span></button>}
      {showResults && <><div className="stock-picker-results" aria-label="Комплектующие на складе">{results.map(p => <button type="button" key={p.id} disabled={disabled} aria-pressed={p.id === value} onClick={() => {focusAfterSelection.current=p.id;onChange(p.id);setExpanded(false);setBrowsing(false);setShowAll(false);}}><span><strong>{p.name}</strong><small>{p.category}</small></span><span className="stock-picker-count">{availableStock(p)} {p.unit}</span></button>)}{!visible.length && <p>Нет подходящих комплектующих. Измените поиск или категорию.</p>}</div>
        {compact && visible.length > 5 && <div className="stock-picker-footer"><span>Показано {results.length} из {visible.length}</span><button type="button" disabled={disabled} aria-expanded={showAll} onClick={() => setShowAll(current => !current)}>{showAll ? 'Показать меньше' : 'Показать все'}</button></div>}
      </>}
    </>}
  </div>;
}
