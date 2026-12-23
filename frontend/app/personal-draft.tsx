'use client';
/* eslint-disable react-hooks/refs -- imperative draft controls are called only by event/effect handlers, never during child render */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';
import type { SessionUser } from './types';
import { validDraftPayload } from '../server/draft-shape.mjs';
import { draftValue } from '../server/draft-value.mjs';
// Only form input lives here. Posting an operation is never retried by this buffer.
export type DraftPayload = Record<string, unknown>;
type BufferRecord = {payload:DraftPayload|null;version:number;completed?:boolean;writer?:string};
const writers=new Map<string,string>();
const queues=new Map<string,Promise<void>>();
export type DraftControls = { change:(payload:DraftPayload,meaningful:boolean)=>void; complete:()=>Promise<void>; canClose:()=>boolean; setBusy:(value:boolean)=>void; indicator:ReactNode };
export function PersonalDraft({user,scope,onClose,children}:{user:SessionUser;scope:string;onClose:()=>void;children:(initial:DraftPayload,controls:DraftControls)=>ReactNode}) {
  const storageKey=`fc:draft:v1:${user.businessId}:${user.id}:${scope}`;
  const url=`/api/drafts/${scope}`;
  const [initial,setInitial]=useState<DraftPayload|null>(null);
  const [message,setMessage]=useState('Загружаем черновик…');
  const [warning,setWarning]=useState(false);
  const [conflict,setConflict]=useState<BufferRecord|null>(null);
  const [retry,setRetry]=useState(0);
  const [lockRetry,setLockRetry]=useState(0),[lockState,setLockState]=useState<'loading'|'owned'|'blocked'|'unsupported'>('loading');
  const [busy,setBusy]=useState(false),[deleting,setDeleting]=useState(false);
  const [confirmDelete,setConfirmDelete]=useState(false);
  const writer=useRef(crypto.randomUUID());
  const busyRef=useRef(false);
  const pendingLocal=useRef<BufferRecord|null>(null);
  const version=useRef(0), latest=useRef<DraftPayload|null>(null), saved=useRef('');
  const queue=useRef<Promise<void>>(Promise.resolve()), timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const stopped=useRef(false), blocked=useRef(false), mounted=useRef(true);
  const localOK=useRef(true);
  const storeLocal=useCallback((record:BufferRecord)=>{
    if(writers.get(storageKey)!==writer.current)return;
    try{localStorage.setItem(storageKey,JSON.stringify({...record,writer:writer.current}));localOK.current=true;}
    catch{localOK.current=false;if(mounted.current){setWarning(true);setMessage('Не удалось сохранить на устройстве. Не закрывайте форму до синхронизации.');}}
  },[storageKey]);
  const sync=useCallback(()=>{
    queue.current=(queues.get(storageKey)||Promise.resolve()).then(async()=>{
      if(stopped.current||blocked.current||!latest.current)return;
      const payload=latest.current, snapshot=draftValue(payload);
      if(snapshot===saved.current)return;
      if(mounted.current)setMessage('Сохраняем черновик…');
      try{
        const result=await requestJson<{version:number}>(url,{method:'PUT',body:JSON.stringify({version:version.current,payload}),signal:AbortSignal.timeout(12000)});
        version.current=result.version;saved.current=snapshot;
        const currentLocal=JSON.parse(localStorage.getItem(storageKey)||'null');
        // A newly mounted form waits for this queue. Update the old buffer's revision
        // only while it still belongs to this writer; never overwrite newer input.
        if(currentLocal?.writer===writer.current)localStorage.setItem(storageKey,JSON.stringify({...currentLocal,version:version.current,payload:latest.current}));
        if(mounted.current){setWarning(false);setMessage(draftValue(latest.current)===snapshot?'Черновик сохранён · только для вас':'Сохраняем изменения…');}
      }catch(e){
        const status=(e as Error&{status?:number}).status;
        if(status===409)blocked.current=true;
        if(mounted.current){setWarning(true);setMessage(status===409?'Черновик изменён на другом устройстве. Закройте и откройте форму для выбора версии.':localOK.current?'Черновик сохранён на устройстве · ждём соединения':'Нет связи и локального сохранения. Не закрывайте форму.');}
      }
    });queues.set(storageKey,queue.current);return queue.current;
  },[url,storageKey]);
  useEffect(()=>{
    let cancelled=false;let release:(()=>void)|undefined;
    if(!navigator.locks){queueMicrotask(()=>{if(!cancelled)setLockState('unsupported');});return()=>{cancelled=true;};}
    void Promise.resolve().then(()=>queues.get(storageKey)).then(()=>navigator.locks.request(storageKey,{ifAvailable:true},async lock=>{
      if(cancelled)return;
      if(!lock){setLockState('blocked');return;}
      setLockState('owned');
      await new Promise<void>(resolve=>{release=resolve;});
    })).catch(()=>{if(!cancelled)setLockState('unsupported');});
    return()=>{
      cancelled=true;
      // Other cleanup handlers enqueue their final flush in the same React commit.
      void Promise.resolve().then(()=>queues.get(storageKey)).finally(()=>release?.());
    };
  },[storageKey,lockRetry]);
  useEffect(()=>{
    if(lockState!=='owned')return;
    mounted.current=true;
    writers.set(storageKey,writer.current);
    let cancelled=false;
    let local:BufferRecord|null=null;
    function readLocal(){try{local=JSON.parse(localStorage.getItem(storageKey)||'null');if(local&&(!Number.isSafeInteger(local.version)||local.version<0||(local.payload!==null&&!validDraftPayload(local.payload,scope))))local=null;}catch{local=null;}pendingLocal.current=local;}
    readLocal();
    (queues.get(storageKey)||Promise.resolve()).then(()=>{if(cancelled)return null;readLocal();return requestJson<BufferRecord>(url,{signal:AbortSignal.timeout(12000)});}).then(async remote=>{
      if(!remote)return;
      if(cancelled)return;
      if(remote.payload&&!validDraftPayload(remote.payload,scope))throw new Error('Неизвестный формат черновика');
      version.current=remote.version;
      if(local?.completed){
        if(local.version===remote.version){await requestJson(url,{method:'DELETE',body:JSON.stringify({version:remote.version})});if(cancelled)return;version.current=remote.version+1;}
        localStorage.removeItem(storageKey);local=null;
        if(remote.payload&&version.current===remote.version){setConflict(remote);setMessage('На другом устройстве есть более новый черновик.');return;}
        saved.current='';setInitial({});setMessage('Черновик сохраняется автоматически');return;
      }
      if(local?.payload&&local.version!==remote.version&&draftValue(local.payload)!==draftValue(remote.payload)){
        setConflict(remote);setMessage('На другом устройстве изменён черновик. Локальный ввод сохранён в этом браузере.');return;
      }
      const payload=local?.payload||remote.payload;
      latest.current=payload;saved.current=draftValue(remote.payload);
      if(payload)storeLocal({version:version.current,payload});
      setInitial(payload||{});setMessage(payload?'Продолжен ваш черновик · остатки проверятся при сохранении':'Черновик сохраняется автоматически');
      if(payload)void sync();
    }).catch(()=>{
      if(cancelled)return;
      setWarning(true);
      if(local?.payload&&!local.completed){version.current=local.version;latest.current=local.payload;setInitial(local.payload);setMessage('Открыта локальная копия · нет соединения');}
      else setMessage('Не удалось проверить черновик. Повторите загрузку, чтобы не затереть сохранённое.');
    });
    const online=()=>void sync();window.addEventListener('online',online);
    const interval=setInterval(online,15000);
    const beforeUnload=(e:BeforeUnloadEvent)=>{if(latest.current&&!localOK.current&&draftValue(latest.current)!==saved.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',beforeUnload);
    return()=>{cancelled=true;mounted.current=false;if(timer.current)clearTimeout(timer.current);void sync();window.removeEventListener('online',online);window.removeEventListener('beforeunload',beforeUnload);clearInterval(interval);};
  },[storageKey,url,sync,retry,scope,storeLocal,lockState]);
  const change=useCallback((payload:DraftPayload,meaningful:boolean)=>{
    if(stopped.current||(!meaningful&&!latest.current))return;
    if(draftValue(payload)===draftValue(latest.current))return;
    latest.current=payload;storeLocal({version:version.current,payload});
    if(timer.current)clearTimeout(timer.current);
    timer.current=setTimeout(()=>void sync(),700);
  },[storeLocal,sync]);
  const complete=useCallback(async()=>{
    stopped.current=true;if(timer.current)clearTimeout(timer.current);
    await queue.current;
    storeLocal({version:version.current,payload:null,completed:true});
    try{await requestJson(url,{method:'DELETE',body:JSON.stringify({version:version.current}),signal:AbortSignal.timeout(12000)});localStorage.removeItem(storageKey);}catch{/* tombstone retries cleanup next open, never re-posts the operation */}
  },[url,storageKey,storeLocal]);
  async function discard(confirmed=false){
    if(busyRef.current||deleting)return;
    if(!confirmed){setConfirmDelete(true);return;}
    setDeleting(true);
    await complete();onClose();
  }
  if(lockState!=='owned')return <WorkspaceDialog title="Ваш черновик" onClose={onClose} protectChanges={false}><p role="status">{lockState==='blocked'?'Эта форма уже открыта в другой вкладке. Закройте её там, чтобы продолжить здесь.':lockState==='unsupported'?'Для безопасного автосохранения откройте сайт по HTTPS в актуальном браузере.':'Открываем личный черновик…'}</p>{lockState==='blocked'&&<button className="secondary-button" onClick={()=>setLockRetry(n=>n+1)}>Продолжить здесь</button>}</WorkspaceDialog>;
  if(initial===null)return <WorkspaceDialog title="Ваш черновик" onClose={onClose} protectChanges={false}><p role="status">{message}</p>{conflict?<><button className="secondary-button" onClick={()=>{localStorage.removeItem(storageKey);setConflict(null);setInitial(conflict.payload||{});latest.current=conflict.payload;saved.current=draftValue(conflict.payload);setMessage('Открыта серверная версия черновика');}}>Открыть серверную версию, отбросив локальную</button>{pendingLocal.current?.payload&&<button className="secondary-button" onClick={()=>{const payload=pendingLocal.current!.payload!;version.current=conflict.version;blocked.current=false;latest.current=payload;storeLocal({version:version.current,payload});setInitial(payload);setConflict(null);void sync();}}>Продолжить локальную и заменить серверный черновик</button>}</>:<button className="secondary-button" onClick={()=>setRetry(r=>r+1)}>Повторить</button>}</WorkspaceDialog>;
  if(deleting)return <WorkspaceDialog title="Удаление черновика" busy onClose={()=>{}} protectChanges={false}><p>Удаляем черновик…</p></WorkspaceDialog>;
  return children(initial,{change,complete,setBusy:(value)=>{busyRef.current=value;setBusy(value);},canClose:()=>!busyRef.current&&(localOK.current||draftValue(latest.current)===saved.current||window.confirm('Черновик не сохранён ни на устройстве, ни на сервере. Закрыть и потерять введённое?')),indicator:<div className={`draft-status ${warning?'draft-warning':''}`}><span role="status">{message}</span>{warning&&<button disabled={busy} type="button" onClick={()=>void sync()}>Синхронизировать</button>}{confirmDelete?<><span>Удалить введённое?</span><button disabled={busy} type="button" onClick={()=>void discard(true)}>Да, удалить</button><button disabled={busy} type="button" onClick={()=>setConfirmDelete(false)}>Оставить</button></>:<button disabled={busy} type="button" onClick={()=>void discard()}>Удалить черновик</button>}</div>});
}
