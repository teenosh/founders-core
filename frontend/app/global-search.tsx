'use client';
import { useEffect, useState } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';
export type SearchResult = { kind:'product'|'operation'|'contact'|'serial'; id:string; title:string; detail:string; productId?:string };
const labels = { product:'Товары',serial:'Серийные номера',operation:'Документы',contact:'Контакты' };
export function GlobalSearch({onClose,onSelect}:{onClose:()=>void;onSelect:(item:SearchResult)=>void}) {
  const [query,setQuery]=useState('');
  const [results,setResults]=useState<SearchResult[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    if(query.trim().length<2)return;
    const timer=setTimeout(()=>{
      requestJson<{results:SearchResult[]}>(`/api/search?q=${encodeURIComponent(query.trim())}`,{signal:controller.signal})
        .then(data=>{if(!controller.signal.aborted)setResults(data.results);})
        .catch(e=>{if(!controller.signal.aborted)setError(e.message);})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    },250);
    return()=>{clearTimeout(timer);controller.abort();};
  },[query]);
  return <WorkspaceDialog title="Поиск по всему сайту" onClose={onClose} protectChanges={false}>
    <input className="site-search-input" autoFocus type="search" aria-label="Поиск по всему сайту" placeholder="Товар, серийник, клиент или номер продажи…" value={query} onChange={e=>{setQuery(e.target.value);setResults([]);setLoading(e.target.value.trim().length>=2);setError('');}} onKeyDown={e=>{if(e.key==='Enter'&&results.length===1){e.preventDefault();onSelect(results[0]);}}}/>
    <div aria-live="polite" className="site-search-status">{error|| (loading?'Ищем…':query.trim().length<2?'Введите хотя бы 2 символа':results.length?'':'Ничего не найдено. Попробуйте часть названия или номера.')}</div>
    {(Object.keys(labels) as SearchResult['kind'][]).map(kind=>{const group=results.filter(i=>i.kind===kind);return group.length>0&&<section className="search-group" key={kind}><h3>{labels[kind]}</h3>{group.map(item=><button type="button" key={item.id} onClick={()=>onSelect(item)}><span><strong>{item.title}</strong><small>{item.detail}</small></span><span aria-hidden="true">↗</span></button>)}</section>;})}
  </WorkspaceDialog>;
}
