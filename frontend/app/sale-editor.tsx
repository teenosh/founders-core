'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';
import { SalePaymentBuilder, newPaymentPart, type SalePaymentPartDraft } from './sale-payment-builder';
import { warrantyMonthValue } from './sale-warranty';
import type { Contact, OperationDetailData, SaleExpense } from './types';

export const localDateInput = (value: string) => { const d=new Date(value); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16); };
export function paymentPayload(parts: SalePaymentPartDraft[]) {
  return parts.map(p=>({methodCode:p.methodCode,productCode:p.productCode,mode:'received',customerAmount:Number(p.customerAmount||0),actualReceivedAmount:Number(p.actualReceivedAmount.replace(',','.')||0),installmentMonths:Number(p.installmentMonths)||null,installmentRatePercent:Number(p.installmentRatePercent.replace(',','.')||0),cashbackRatePercent:Number(p.cashbackRatePercent.replace(',','.')||0),taxable:p.taxable,note:p.note,invoiceRatePercent:0.95,serviceVatPercent:16}));
}
export function recordedPaymentDrafts(data: OperationDetailData): SalePaymentPartDraft[] {
  return data.paymentParts.map(part => ({
    ...newPaymentPart(part.customerAmount), methodCode: part.methodCode, productCode: part.productCode || '',
    mode: 'received', customerAmount: String(part.customerAmount), actualReceivedAmount: String(part.receivedAmount),
    installmentMonths: String(part.installmentMonths || 24),
    installmentRatePercent: String(part.calculation.installmentRatePercent ?? 0),
    cashbackRatePercent: String(part.calculation.cashbackRatePercent ?? 0),
    taxable: part.calculation.taxable !== false, note: part.note || '',
  }));
}
export function SaleEditor({ data, onClose, onSaved }: {data:OperationDetailData;onClose:()=>void;onSaved:()=>Promise<void>}) {
  const op=data.operation;
  const [form,setForm]=useState({occurredAt:localDateInput(op.occurredAt),clientName:op.clientName==='Без контрагента'?'':op.clientName,contactId:op.contactId||'',channel:op.channel,note:op.note||'',taxableAmount:String(op.taxableAmount||0),pcName:op.pcName||''});
  const [prices,setPrices]=useState(data.items.map(i=>({id:i.id,lineTotal:String(i.lineTotal||0)})));
  const [totalAmount,setTotalAmount]=useState(String(op.totalAmount||0));
  const [warrantyMonths,setWarrantyMonths]=useState(op.warrantyMonths == null ? null : String(op.warrantyMonths));
  const [changePayments,setChangePayments]=useState(false);
  const [parts,setParts]=useState<SalePaymentPartDraft[]>([]);
  const [contacts,setContacts]=useState<Contact[]>([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const key=useRef(crypto.randomUUID());
  const total=prices.length?prices.reduce((s,i)=>s+Number(i.lineTotal||0),0):Number(totalAmount||0);
  const historical=Boolean(data.historicalSettlements?.length);
  useEffect(()=>{
    let cancelled=false;
    requestJson('/api/contacts').then(c=>{
      if(cancelled)return;
      setContacts(c.contacts);
    }).catch(e=>{if(!cancelled)setError(e.message);});
    return()=>{cancelled=true;};
  },[]);
  function editPayments() {
    setParts(recordedPaymentDrafts(data));
    setChangePayments(true);
  }
  async function save(e:FormEvent) {
    e.preventDefault();if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');
    try {
      if(total!==op.totalAmount&&!changePayments) throw new Error('Цена изменилась. Откройте «Изменить оплату» и укажите новые суммы.');
      await requestJson(`/api/sales/${op.id}`,{method:'PATCH',body:JSON.stringify({...form,occurredAt:new Date(form.occurredAt).toISOString(),taxableAmount:Number(form.taxableAmount||0),items:prices.map(i=>({id:i.id,lineTotal:Number(i.lineTotal||0)})),totalAmount:total,version:op.version,requestKey:key.current,paymentParts:changePayments?paymentPayload(parts):undefined,warrantyMonths:warrantyMonths === null ? undefined : warrantyMonthValue(warrantyMonths)})});
      await onSaved();onClose();
    } catch(e) {setError(e instanceof Error?e.message:'Не удалось сохранить');}
    finally{busyRef.current=false;setBusy(false);}
  }
  return <WorkspaceDialog title={`Изменить ${op.number}`} context="Номер и история продажи сохранятся" onClose={onClose} busy={busy} hasChanges={changePayments} wide><form onSubmit={save} onChangeCapture={() => { key.current=crypto.randomUUID(); }} onClickCapture={e => { if(e.target instanceof Element && e.target.closest('button[type="button"]')) key.current=crypto.randomUUID(); }}>
    <div className="sale-editor-fields"><label><span>Дата и время продажи</span><input type="datetime-local" required value={form.occurredAt} disabled={busy} onChange={e=>setForm({...form,occurredAt:e.target.value})}/></label><label><span>Канал продажи</span><input value={form.channel} disabled={busy} onChange={e=>setForm({...form,channel:e.target.value})}/></label><label><span>Покупатель из контактов</span><select value={form.contactId} disabled={busy} onChange={e=>setForm({...form,contactId:e.target.value})}><option value="">Указать вручную</option>{contacts.filter(c=>!c.archived).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label><span>Имя покупателя</span><input value={form.clientName} disabled={busy||!!form.contactId} onChange={e=>setForm({...form,clientName:e.target.value})}/></label>{op.pcName&&<label className="full"><span>Название ПК</span><input value={form.pcName} required disabled={busy} onChange={e=>setForm({...form,pcName:e.target.value})}/></label>}</div>
    {warrantyMonths !== null && <div className="sale-editor-fields"><label className="sale-warranty-term"><span>Гарантия, месяцев</span><input type="number" min="0" max="120" step="1" inputMode="numeric" required value={warrantyMonths} disabled={busy} onChange={event => setWarrantyMonths(event.target.value)} /><small>Дата и срок обновят существующий талон. 0 — без гарантии.</small></label></div>}
    <section className="sale-edit-lines"><h3>Цена продажи</h3>{data.items.map(i=><div className="sale-edit-line" key={i.id}><div><strong>{i.productName}</strong><small>{i.quantity} {i.unit} · себестоимость {new Intl.NumberFormat('ru-RU').format(i.lineCost||0)} ₸</small></div><label><span>За всю позицию, ₸</span><input inputMode="numeric" required value={prices.find(p=>p.id===i.id)?.lineTotal||''} disabled={busy||historical} onChange={e=>setPrices(prices.map(p=>p.id===i.id?{...p,lineTotal:e.target.value.replace(/\D/g,'')}:p))}/></label></div>)}{!prices.length&&<label>Сумма продажи, ₸<input inputMode="numeric" required value={totalAmount} disabled={busy||historical} onChange={e=>setTotalAmount(e.target.value.replace(/\D/g,''))}/></label>}<strong>Итого: {new Intl.NumberFormat('ru-RU').format(total)} ₸</strong><p className="pc-config-hint">Выданные комплектующие и их партии сохраняются. Замена физического товара оформляется возвратом, чтобы не потерять серийники и гарантийную историю.</p></section>
    <div className="sale-editor-fields"><label><span>Сумма для расчёта налога, ₸</span><input required inputMode="numeric" value={form.taxableAmount} disabled={busy} onChange={e=>setForm({...form,taxableAmount:e.target.value.replace(/\D/g,'')})}/></label><label className="full"><span>Комментарий</span><textarea rows={3} value={form.note} disabled={busy} onChange={e=>setForm({...form,note:e.target.value})}/></label></div>
    {changePayments?<SalePaymentBuilder total={total} parts={parts} onChange={setParts} disabled={busy}/>:<section className="sale-edit-footer"><span>Записанная оплата не изменится.</span><button type="button" className="secondary-button" disabled={busy||historical} onClick={editPayments}>Изменить оплату</button></section>}
    {historical&&<p className="pc-config-hint">Это восстановленная историческая сделка с Trade-In. Дата, покупатель, комментарий и налоговая база доступны. Цену и способы расчёта нужно исправлять вместе при отдельной сверке.</p>}
    {changePayments&&<p className="pc-config-hint">Укажите способы оплаты и фактически полученные суммы. Комиссия — разница между суммой покупателя и полученной суммой.</p>}
    {error&&<p className="form-error" role="alert">{error}</p>}<footer className="sale-edit-footer"><button type="button" className="secondary-button" data-dialog-dismiss disabled={busy}>Отмена</button><button className="primary-button" disabled={busy}>{busy?'Сохраняем…':'Сохранить изменения'}</button></footer>
  </form></WorkspaceDialog>;
}

export function SaleExpenseEditor({data,expense,onClose,onSaved}:{data:OperationDetailData;expense:SaleExpense|null;onClose:()=>void;onSaved:()=>Promise<void>}) {
  const [form,setForm]=useState({category:expense?.category||'Доставка покупателю',amount:expense?String(expense.amount):'',occurredAt:localDateInput(expense?.occurredAt||new Date().toISOString()),note:expense?.note||''});
  const [error,setError]=useState('');const [busy,setBusy]=useState(false);const guard=useRef(false);const key=useRef(crypto.randomUUID());
  async function save(e:FormEvent){e.preventDefault();if(guard.current)return;guard.current=true;setBusy(true);setError('');try{await requestJson(`/api/sales/${data.operation.id}/expenses${expense?`/${expense.id}`:''}`,{method:expense?'PATCH':'POST',body:JSON.stringify({...form,amount:Number(form.amount.replace(',','.')),occurredAt:new Date(form.occurredAt).toISOString(),version:data.operation.version,requestKey:key.current})});await onSaved();onClose();}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить расход');}finally{guard.current=false;setBusy(false);}}
  return <WorkspaceDialog title={expense?'Изменить расход':'Расход по продаже'} context={data.operation.number} onClose={onClose} busy={busy}><form onSubmit={save} onChangeCapture={() => { key.current=crypto.randomUUID(); }} onClickCapture={e => { if(e.target instanceof Element && e.target.closest('button[type="button"]')) key.current=crypto.randomUUID(); }}><div className="sale-editor-fields"><label className="full"><span>За что заплатили</span><input required value={form.category} disabled={busy} onChange={e=>setForm({...form,category:e.target.value})}/></label><label><span>Сумма, ₸</span><input required inputMode="decimal" value={form.amount} disabled={busy} onChange={e=>setForm({...form,amount:e.target.value.replace(/[^\d.,]/g,'')})}/></label><label className="full"><span>Когда оплачен расход</span><input required type="datetime-local" value={form.occurredAt} disabled={busy} onChange={e=>setForm({...form,occurredAt:e.target.value})}/></label><label className="full"><span>Комментарий</span><textarea rows={2} value={form.note} disabled={busy} onChange={e=>setForm({...form,note:e.target.value})}/></label></div><p className="pc-config-hint">Расход учитывается в прибыли этой продажи.</p>{error&&<p className="form-error" role="alert">{error}</p>}<footer className="sale-edit-footer"><button type="button" className="secondary-button" disabled={busy} data-dialog-dismiss>Отмена</button><button className="primary-button" disabled={busy}>{busy?'Сохраняем…':'Сохранить расход'}</button></footer></form></WorkspaceDialog>;
}
