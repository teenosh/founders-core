'use client';
import { useRef, useState, type FormEvent } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';
import type { InventoryRecord, Product } from './types';
const fields={basePurchasePrice:'Покупка за штуку, ₸',deliveryCostTotal:'Карго за всю партию, ₸',supplierName:'Поставщик',purchasedAt:'Дата покупки',plannedSalePrice:'Цена продажи, ₸',serialNumbers:'Серийники · с новой строки',comment:'Комментарий',photoFilename:'Имя файла фото'};
type Field=keyof typeof fields;
const numbers=new Set(['basePurchasePrice','deliveryCostTotal','plannedSalePrice']);
const statuses={in_stock:'На складе',in_transit:'В пути',reserved:'Резерв',defective:'Брак',repair:'Ремонт',in_build:'В сборке'};
export function InventoryQuickFill({products,onClose,onSaved}:{products:Product[];onClose:()=>void;onSaved:()=>Promise<void>}){
  const [query,setQuery]=useState(''),[field,setField]=useState('all'),[limit,setLimit]=useState(20);
  const [busy,setBusy]=useState(false),[dirtyIds,setDirtyIds]=useState<string[]>([]);
  const dirty=dirtyIds.length>0;
  const [sourceProducts]=useState(products);
  const rows=sourceProducts.filter(p=>!p.archived&&(!query.trim()||p.name.toLowerCase().includes(query.trim().toLowerCase()))).flatMap(product=>product.inventoryRecords.filter(record=>record.quantity>0&&record.missingFields.length&&(field==='all'||record.missingFields.includes(field))).map(record=>({product,record})));
  return <WorkspaceDialog title="Дополнить данные склада" context="По отдельным партиям" wide busy={busy} protectChanges={dirty} hasChanges={dirty} onClose={onClose}>
    <p className="helper-text">Заполняйте только известное. Ноль — известная нулевая стоимость, пустое поле — пока неизвестно. Изменение цены покупки или карго уточняет стоимость склада, но не списывает деньги. Имя файла не загружает фотографию.</p>
    <div className="quick-fill-toolbar" data-dialog-filter><input disabled={dirty||busy} type="search" aria-label="Найти комплектующую для заполнения" placeholder="Название комплектующей" value={query} onChange={e=>{setQuery(e.target.value);setLimit(20);}}/><select disabled={dirty||busy} aria-label="Какого поля не хватает" value={field} onChange={e=>{setField(e.target.value);setLimit(20);}}><option value="all">Все незаполненные поля</option>{Object.entries(fields).map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></div>
    <p className="helper-text">{rows.length} партий · каждая строка сохраняется отдельно</p>
    {rows.slice(0,limit).map(({product,record})=><QuickRow key={record.id} product={product} record={products.find(p=>p.id===product.id)?.inventoryRecords.find(r=>r.id===record.id)||record} disabled={busy} onBusy={setBusy} onDirty={()=>setDirtyIds(ids=>ids.includes(record.id)?ids:[...ids,record.id])} onClean={()=>setDirtyIds(ids=>ids.filter(id=>id!==record.id))} onSaved={onSaved}/>)}
    {!rows.length&&<p>По этим условиям незаполненных партий нет.</p>}{rows.length>limit&&<button type="button" className="secondary-button" onClick={()=>setLimit(n=>n+20)}>Показать ещё 20</button>}
  </WorkspaceDialog>;
}
function QuickRow({product,record:latestRecord,disabled,onBusy,onDirty,onSaved,onClean}:{product:Product;record:InventoryRecord;disabled:boolean;onBusy:(b:boolean)=>void;onDirty:()=>void;onClean:()=>void;onSaved:()=>Promise<void>}){
  const [record,setRecord]=useState(latestRecord);
  const [changes,setChanges]=useState<Partial<Record<Field,string>>>({});
  const [message,setMessage]=useState('');const [done,setDone]=useState(false);const saving=useRef(false);
  async function save(e:FormEvent){
    e.preventDefault();if(saving.current||disabled||!Object.keys(changes).length)return;saving.current=true;onBusy(true);setMessage('');
    try{
      const payload:Record<string,unknown>={version:record.version,serialNumbers:record.serialNumbers,barcode:record.barcode,basePurchasePrice:record.basePurchasePrice,deliveryCostTotal:record.deliveryCostTotal,supplierName:record.supplierName,purchasedAt:record.purchasedAt?.slice(0,10)||null,plannedSalePrice:record.plannedSalePrice,comment:record.comment,photoFilename:record.photoFilename};
      for(const [key,value] of Object.entries(changes)){
        payload[key]=key==='serialNumbers'?value.split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean):numbers.has(key)?value===''?null:Number(value):value||null;
      }
      await requestJson(`/api/inventory-records/${record.id}`,{method:'PATCH',body:JSON.stringify(payload)});
      setDone(true);setChanges({});onClean();setMessage('Сохранено');await onSaved();
    }catch(e){setMessage(e instanceof Error?e.message:'Не удалось сохранить. Ввод оставлен в строке.');}
    finally{saving.current=false;onBusy(false);}
  }
  return <form className="quick-fill-row" onSubmit={save}><header><div><strong>{product.name}</strong><small>{statuses[record.status]} · {record.quantity} шт. · партия {product.inventoryRecords.findIndex(r=>r.id===record.id)+1}{record.supplierName?` · ${record.supplierName}`:''}</small></div>{done&&<span className="positive">✓ Сохранено</span>}</header>
    {!done&&<div className="quick-fill-fields">{(Object.keys(fields) as Field[]).filter(key=>record.missingFields.includes(key)).map(key=>{
      const costLocked=(key==='basePurchasePrice'||key==='deliveryCostTotal')&&record.quantity<record.originalQuantity;
      const value=changes[key]??(key==='serialNumbers'?record.serialNumbers.join('\n'):'');
      const update=(text:string)=>{setChanges(c=>({...c,[key]:text}));onDirty();};
      return <label key={key}><span>{fields[key]}</span>{key==='serialNumbers'||key==='comment'?<textarea rows={2} disabled={disabled} value={value} onChange={e=>update(e.target.value)}/>:<input type={key==='purchasedAt'?'date':numbers.has(key)?'number':'text'} min={numbers.has(key)?0:undefined} step={numbers.has(key)?1:undefined} disabled={disabled||costLocked} value={value} onChange={e=>update(e.target.value)} placeholder={costLocked?'Часть партии уже продана':'Не заполнено'}/>}</label>;
    })}</div>}
    <footer>{done&&latestRecord.version>record.version&&latestRecord.missingFields.length>0&&<button type="button" className="secondary-button" disabled={disabled} onClick={()=>{setRecord(latestRecord);setDone(false);setMessage('');}}>Дополнить ещё</button>}{done&&latestRecord.version===record.version&&<button type="button" className="secondary-button" disabled={disabled} onClick={()=>void onSaved()}>Обновить данные</button>}{!done&&<button className="secondary-button" disabled={disabled||!Object.keys(changes).length}>Сохранить строку</button>}<span role="status">{message}</span></footer>
  </form>;
}
