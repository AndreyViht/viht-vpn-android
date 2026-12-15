import React,{useState} from 'react';
import {motion,useReducedMotion} from 'framer-motion';
import {Check,ChevronRight,Loader2,Hourglass,BarChart3} from 'lucide-react';
import {totals,bytesText,clock} from './centerEngine.mjs';

export function Switch({value,label,hint,change,disabled,pending}){
 const quiet=useReducedMotion();
 return <button type="button" className="scRow scToggle" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={()=>change(!value)}>
  <span className="scText"><strong>{label}</strong>{hint&&<small>{hint}</small>}</span>
  <span className="scTrack"><motion.i initial={false} animate={{x:value?20:0,rotate:value?0:-90}} transition={quiet?{duration:0}:{type:'spring',stiffness:520,damping:27}}>
    {pending?<Loader2 size={13} className="spinning"/>:value?<Check size={13}/>:null}
  </motion.i></span>
 </button>
}
export function Row({label,hint,icon:Icon=ChevronRight,onClick,disabled=false,extra}){
 return <button className="scRow" type="button" onClick={onClick} disabled={disabled}>
  <span className="scText"><strong>{label}</strong>{hint&&<small>{hint}</small>}</span>{extra}<Icon size={18}/>
 </button>
}
export function Choices({label,items,value,change,disabled}){
 return <div className="scOptions">{label&&<strong>{label}</strong>}<div>{items.map(([id,text])=><button type="button" key={id} disabled={disabled} aria-pressed={id===value} onClick={()=>change(id)}>{text}</button>)}</div></div>
}
export function TimeField({value,label,change,disabled}){
 return <label className="scRow"><span>{label}</span><input type="time" aria-label={label} disabled={disabled} value={clock(value)} onChange={event=>{if(event.target.value){const [h,m]=event.target.value.split(':').map(Number);change(h*60+m)}}}/></label>
}
export function Range({value,max,label,change,disabled}){
 const [draft,setDraft]=useState(null);
 return <label className="scSlider"><span>{label}<b>{draft??value}</b></span>
 <input type="range" min="0" max={max} value={draft??value} disabled={disabled} onChange={e=>setDraft(+e.target.value)} onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)} onPointerCancel={()=>setDraft(null)} onPointerUp={e=>{if(+e.currentTarget.value!==value)change(+e.currentTarget.value);setDraft(null)}} onKeyUp={e=>{change(+e.currentTarget.value);setDraft(null)}} onBlur={()=>{if(draft!=null){change(draft);setDraft(null)}}}/></label>
}
export function History({source}){
 const [days,range]=useState(7),[selected,select]=useState(null);
 const {series,items,top,avg,peak,bytes,ms}=totals(source,days);
 const max=Math.max(1,...series),index=selected??series.length-1;
 const at=new Date();if(days===1)at.setHours(index,0,0,0);else at.setDate(at.getDate()-days+1+index);
 const time=val=>Math.floor(val/3600000)+' ч '+Math.floor(val/60000%60)+' мин';
 return <>
 <Choices value={days} change={d=>{range(d);select(null)}} items={[[1,'Сегодня'],[7,'7 дней'],[30,'30 дней']]}/>
 <div className="scGraph">
 <small>{days===1?clock(index*60):at.toLocaleDateString('ru-RU')} · {bytesText(series[index])}</small>
 <div>{series.map((n,i)=><button type="button" key={i} aria-pressed={i===index} aria-label={String(i+1)+' · '+bytesText(n)} onPointerEnter={()=>select(i)} onClick={()=>select(i)}><i style={{height:Math.max(3,100*n/max)+'%'}}/></button>)}</div>
 </div>
 <div className="scNumbers">{[['Трафик',bytesText(bytes)],['Время',time(ms)],['Средняя',avg.toFixed(2)+' МБ/с'],['Пик',peak.toFixed(2)+' МБ/с'],['Сессии',items.length],['Чаще всего',top||'—']].map(([label,v])=><span key={label}><small>{label}</small><b>{v}</b></span>)}</div>
 <details className="scDetails"><summary>История · {items.length}</summary>
 {items.map(h=><div key={h.id} className="scRow"><span className="scText"><strong>{h.name}</strong><small>{new Date(h.at).toLocaleString('ru-RU')} · {time(h.end-h.at)}</small></span><b>{bytesText(h.bytes)}</b></div>)}
 {!items.length&&<p>Пока нет записанных сеансов.</p>}</details>
 <p className="scNote">Последние 256 сеансов на телефоне. Трафик и время относятся к началу записи сеанса. Разбивка VPN по приложениям недоступна.</p>
 </>
}
