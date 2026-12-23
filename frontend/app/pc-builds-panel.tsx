'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestJson } from './api-client';
import { PersonalDraft, type DraftControls } from './personal-draft';
import { WorkspaceDialog } from './workspace-dialog';
import { PcConfigurator } from './pc-configurator';
import { OperationDrawer } from './operations-workspace';
import { availableStock, emptyPcConfiguration, type PcConfiguration } from './pc-configurator-model';
import type { CatalogData, PcBuild, SessionUser } from './types';

const labels = { building: 'В сборке', ready: 'Готов', sold: 'Продан', dismantled: 'Разобран' };
const money = (n: number | null) => n === null ? 'Не указана' : `${new Intl.NumberFormat('ru-RU').format(n)} ₸`;

export function PcBuildsPanel({ user, onSell }: { user: SessionUser; onSell: (build: PcBuild) => void }) {
  const [builds,setBuilds] = useState<PcBuild[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [filter,setFilter] = useState('active');
  const [query,setQuery] = useState('');
  const [editor,setEditor] = useState<PcBuild | 'new' | null>(null);
  const [revision,setRevision] = useState(0);
  const [busy,setBusy] = useState(false);
  const [saleId,setSaleId] = useState<string|null>(null);
  const busyRef = useRef(false);
  useEffect(()=>{
    let cancelled=false;
    requestJson('/api/pc-builds').then(result=>{if(!cancelled){setBuilds(result.builds);setError('');}})
      .catch(e=>{if(!cancelled)setError(e.message);}).finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[revision]);
  async function dismantle(build: PcBuild) {
    if(busyRef.current || !window.confirm(`Разобрать «${build.name}»? Все его детали снова станут доступны отдельно. Деньги не изменятся.`))return;
    busyRef.current=true;setBusy(true);setError('');
    try{await requestJson(`/api/pc-builds/${build.id}/dismantle`,{method:'POST',body:JSON.stringify({version:build.version})});setRevision(r=>r+1);}
    catch(e){setError(e instanceof Error?e.message:'Не удалось разобрать ПК');}
    finally{busyRef.current=false;setBusy(false);}
  }
  const active=builds.filter(b=>['building','ready'].includes(b.status));
  const visible=builds.filter(b=>(filter==='active'?['building','ready'].includes(b.status):filter==='history'?['sold','dismantled'].includes(b.status):b.status===filter)
    && (!query.trim() || [b.name,b.number,...b.items.map(i=>i.name)].some(s=>s.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')))));
  return <section className="pc-builds-workspace">
    <header className="page-heading"><div><p className="eyebrow">Компьютеры из твоих комплектующих</p><h1>Сборки ПК</h1><p className="heading-copy">Сохраняй состав, держи готовым и продавай, когда найдётся покупатель.</p></div>{user.canCreateOperations&&<button className="primary-button" onClick={()=>setEditor('new')} disabled={busy}>＋ Собрать ПК</button>}</header>
    <div className="pc-builds-toolbar"><div className="pc-build-tabs" role="group" aria-label="Статус сборок">{[['active',`Все ПК · ${active.length}`],['building','В сборке'],['ready','Готовы'],['history','История']].map(([id,label])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</div><input type="search" aria-label="Поиск сборки" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Найти ПК или комплектующую…"/><button className="secondary-button" onClick={()=>setRevision(r=>r+1)} disabled={busy}>Обновить</button></div>
    {error&&<div className="form-error" role="alert">{error}</div>}
    {loading?<p role="status">Загружаем сборки…</p>:<div className="pc-build-grid">{visible.map(build=><article className="panel pc-build-card" key={build.id}>
      <header><span className="document-number">{build.number}</span><span className={`status status-${build.status==='ready'?'green':build.status==='building'?'amber':'muted'}`}>{labels[build.status]}</span></header>
      <h2>{build.name}</h2><div className="pc-build-price"><strong>{money(build.plannedPrice)}</strong><span>плановая цена</span></div>
      <ul>{build.items.map(part=><li key={part.productId}><span>{part.name}{part.units.length>0&&<small>S/N: {part.units.map(u=>u.serialNumber).join(', ')}</small>}</span><b>×{part.quantity}</b></li>)}</ul>
      {user.canViewFinance&&<p className="pc-build-cost">{build.status==='sold'?'Себестоимость продажи':'Оценка себестоимости'}<b>{build.costKnown?money(build.costAmount):'Есть незаполненные цены'}</b></p>}
      {build.note&&<p className="pc-build-note">{build.note}</p>}
      {build.saleNumber&&<p className="muted"><button className="secondary-button" onClick={()=>setSaleId(build.saleOperationId)}>Открыть {build.saleNumber}</button> Возвращённые детали учитываются отдельно на складе.</p>}
      {user.canCreateOperations&&['building','ready'].includes(build.status)&&<footer>{build.status==='ready'&&<button className="primary-button" disabled={busy} onClick={()=>onSell(build)}>Продать ПК</button>}<button className="secondary-button" disabled={busy} onClick={()=>setEditor(build)}>{build.status==='building'?'Открыть сборку':'Изменить'}</button><button className="secondary-button" disabled={busy} onClick={()=>void dismantle(build)}>Разобрать</button></footer>}
    </article>)}</div>}
    {!loading&&!visible.length&&<div className="panel empty-state"><strong>{query?'Ничего не найдено':filter==='history'?'История пока пуста':'Здесь будут твои компьютеры'}</strong><span>{query?'Измени поиск или фильтр.':'Нажми «Собрать ПК» и выбери комплектующие со склада. Продажу оформлять сейчас не нужно.'}</span></div>}
    <p className="pc-config-hint">Детали внутри ПК заняты и не предлагаются для других сборок. Их стоимость уже входит в склад — второй раз к активам она не прибавляется.</p>
    {editor&&<BuildEditor user={user} build={editor==='new'?null:editor} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setRevision(r=>r+1);}}/>}
    {saleId&&<OperationDrawer id={saleId} user={user} onClose={()=>setSaleId(null)} onChanged={async()=>{setRevision(r=>r+1);}}/>}
  </section>;
}

type BuildEditorProps={ user: SessionUser; build: PcBuild | null; onClose:()=>void; onSaved:()=>void };
type BuildDraft={value:PcConfiguration;status:'building'|'ready';note:string;requestKey:string};
function BuildEditor(props:BuildEditorProps){
  if(!props.build)return <PersonalDraft user={props.user} scope="pc" onClose={props.onClose}>{(initial,controls)=><BuildForm {...props} onClose={()=>{if(controls.canClose())props.onClose();}} initial={initial as Partial<BuildDraft>} draft={controls}/>}</PersonalDraft>;
  return <BuildForm {...props}/>;
}
function BuildForm({ user, build, onClose, onSaved,initial={},draft }: BuildEditorProps&{initial?:Partial<BuildDraft>;draft?:DraftControls}) {
  const [value,setValue]=useState<PcConfiguration>(initial.value||(build?{name:build.name,price:build.plannedPrice===null?'':String(build.plannedPrice),parts:build.items.map(i=>({productId:i.productId,quantity:i.quantity,unitIds:i.unitIds}))}:emptyPcConfiguration));
  const [status,setStatus]=useState<'building'|'ready'>(initial.status||(build?.status==='ready'?'ready':'building'));
  const [initialValue] = useState(() => JSON.stringify(value));
  const [note,setNote]=useState(initial.note||build?.note||'');
  const [catalog,setCatalog]=useState<CatalogData|null>(null);
  const [units,setUnits]=useState<Record<string,Array<{id:string;serialNumber:string}>>>({});
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [adding,setAdding]=useState(false);
  const busyRef=useRef(false);
  const addingRef=useRef(false);
  const [stableRequestKey]=useState(()=>initial.requestKey||crypto.randomUUID());
  const key=useRef(stableRequestKey);
  const snapshot=JSON.stringify({schemaVersion:1,value,status,note,requestKey:stableRequestKey});
  const changeDraft=draft?.change;
  useEffect(()=>{changeDraft?.(JSON.parse(snapshot),Boolean(value.name||value.parts.length||note||value.price));},[snapshot,changeDraft,value.name,value.parts.length,note,value.price]);
  const [loadRevision,setLoadRevision]=useState(0);
  useEffect(()=>{
    let cancelled=false;
    Promise.all([requestJson('/api/catalog'),Promise.all((build?.items.filter(i=>i.serialTracked)||[]).map(async part=>({productId:part.productId,units:[...part.units,...(await requestJson(`/api/products/${part.productId}/units?status=in_stock&available=1`)).units]})))])
      .then(([data,choices])=>{if(cancelled)return;setUnits(Object.fromEntries(choices.map(c=>[c.productId,[...new Map(c.units.map(u=>[u.id,u])).values()]])));setCatalog({...data,products:data.products.map((p:CatalogData['products'][number])=>({...p,availableQuantity:availableStock(p)+(build?.items.find(i=>i.productId===p.id)?.quantity||0)}))});setError('');})
      .catch(e=>{if(!cancelled)setError(e.message);});
    return()=>{cancelled=true;};
  },[build,loadRevision]);
  async function save(event:FormEvent) {
    event.preventDefault();if(busyRef.current||addingRef.current||!catalog)return;
    busyRef.current=true;setSaving(true);draft?.setBusy(true);setError('');
    try{
      if(!value.parts.length)throw new Error('Выбери комплектующие для ПК');
      await requestJson(build?`/api/pc-builds/${build.id}`:'/api/pc-builds',{method:build?'PATCH':'POST',body:JSON.stringify({name:value.name,plannedPrice:value.price===''?null:Number(value.price),status,note,items:value.parts,version:build?.version,requestKey:key.current})});await draft?.complete();onSaved();
    }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить сборку');}
    finally{busyRef.current=false;setSaving(false);draft?.setBusy(false);}
  }
  return <WorkspaceDialog title={build?`${build.number} · Состав ПК`:'Новая сборка ПК'} onClose={onClose} busy={saving} protectChanges={!draft} hasChanges={!draft&&JSON.stringify(value)!==initialValue} wide>
    {draft?.indicator}
    <form onSubmit={save}>{catalog?<PcConfigurator mode="build" catalog={catalog} value={value} onChange={setValue} initialUnits={units} canViewCost={user.canViewFinance} disabled={saving||adding} onBusy={busy=>{addingRef.current=busy;setAdding(busy);}}/>:<p role="status">Загружаем свободные комплектующие…</p>}
      <div className="pc-build-editor-footer"><label><span>Состояние ПК</span><select value={status} onChange={e=>setStatus(e.target.value as 'building'|'ready')} disabled={saving||adding}><option value="building">В сборке</option><option value="ready">Готов к продаже</option></select></label><label><span>Комментарий</span><textarea value={note} maxLength={2000} onChange={e=>setNote(e.target.value)} disabled={saving||adding} placeholder="Например, готов, протестирован, стоит в офисе"/></label></div>
      {error&&<div className="form-error" role="alert">{error}{!catalog&&<button type="button" className="secondary-button" onClick={()=>setLoadRevision(r=>r+1)}>Повторить загрузку</button>}</div>}
      <footer className="appearance-footer"><button type="button" className="secondary-button" data-dialog-dismiss disabled={saving}>Отмена</button><button className="primary-button" disabled={saving||adding||!catalog}>{saving?'Сохраняем…':'Сохранить ПК'}</button></footer>
    </form>
  </WorkspaceDialog>;
}
