'use client';
import { useState } from 'react';
export type PeriodChoice = { mode:string; from?:string; to?:string };
export function periodQuery(period:PeriodChoice) { const p=new URLSearchParams({period:period.mode});if(period.mode==='custom'){p.set('from',period.from||'');p.set('to',period.to||'');}return p.toString(); }
export function DashboardPeriod({value,onChange}:{value:PeriodChoice;onChange:(value:PeriodChoice)=>void}) {
  const [custom,setCustom]=useState(false);
  const [from,setFrom]=useState(value.from||'');const [to,setTo]=useState(value.to||'');
  const [error,setError]=useState('');
  return <div className="dashboard-period"><div role="group" aria-label="Период показателей">{[['today','Сегодня'],['week','7 дней'],['month','Этот месяц'],['all','Всё время']].map(([id,label])=><button type="button" key={id} aria-pressed={value.mode===id&&!custom} onClick={()=>{setCustom(false);setError('');onChange({mode:id});}}>{label}</button>)}<button type="button" aria-pressed={custom||value.mode==='custom'} onClick={()=>setCustom(v=>!v)}>Свои даты</button></div>
    {custom&&<form className="period-dates" onSubmit={e=>{e.preventDefault();if(!from||!to||from>to){setError('Укажите начало и конец периода');return;}setError('');onChange({mode:'custom',from,to});}}><label>С<input type="date" required value={from} onChange={e=>setFrom(e.target.value)}/></label><label>По<input type="date" required value={to} min={from} onChange={e=>setTo(e.target.value)}/></label><button className="secondary-button">Применить</button>{error&&<span role="alert">{error}</span>}</form>}
  </div>;
}
