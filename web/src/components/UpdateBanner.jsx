import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Download,ShieldCheck,X} from 'lucide-react'

const api=window.electronAPI
const labels={check:'Проверяем версию',current:'Установлена последняя версия',offer:'Новое обновление',start:'Подготовка загрузки',download:'Загрузка APK',verify:'Проверка APK',ready:'Готово к установке',install:'Запускаем установщик',permission:'Разрешите установку Viht',opened:'Подтвердите установку в Android',error:'Обновление прервано'}
const busy=['start','check','install','download','verify']
export default function UpdateBanner({release,onDismiss}){
 const ref=useRef({phase:'idle',open:false}),[,render]=useState(0)
 const s=ref.current
 function patch(values){Object.assign(s,values);render(n=>n+1)}
 function fail(e){patch({phase:'error',auto:false,error:e?.message||e?.error||'Не удалось получить ответ Android',open:true})}
 async function install(){
   if(s.phase==='install')return
   s.returned=false
   if(document.hidden||window.__vihtUiBackground){patch({phase:'ready'});return}
   patch({phase:'install',auto:false,open:true})
   try{
    const r=await api.applyUpdateAndRestart(s.info)
    if(r?.needsPermission){patch({phase:'permission'});if(s.returned)resume()}
    else if(r?.ok)patch({phase:'opened'})
    else fail(r)
   }catch(e){fail(e)}
 }
 function ready(){
   patch({phase:'ready',pct:100})
   if(s.auto)install()
 }
 async function poll(){
   if(s.polling||!['download','verify'].includes(s.phase))return
   s.polling=true
   try{
    const r=await api.getUpdateStatus()
    if(r.ok===false||r.error)throw Error(r.error||'Ошибка загрузки')
    if(r.downloadedVersion===s.info.version)return ready()
    if(!r.downloading)throw Error('Загрузка остановлена. Повторите попытку.')
    const pct=Math.min(100,Number(r.progress?.percent)||0)
    if(s.bytes!==r.progress?.downloadedMb){s.bytes=r.progress?.downloadedMb;s.changed=Date.now()}
    if(Date.now()-s.changed>120000)throw Error('Нет прогресса более двух минут')
    patch({pct,phase:pct>=100?'verify':'download'})
   }catch(e){fail(e)}finally{s.polling=false}
 }
 async function download(){
   const restart=s.phase==='error'
   patch({phase:'start',auto:true,pct:0,bytes:null,changed:Date.now()})
   try{
    const r=await api.downloadUpdate({...s.info,restart})
    if(!r?.ok)return fail(r)
    if(r.ready)return ready()
    patch({phase:'download'});poll()
   }catch(e){fail(e)}
 }
 async function check(){
   patch({phase:'check',info:null,open:true,auto:false})
   try{
    const r=await api.checkForUpdates()
    if(!r?.ok)return fail(r)
    const info=r.releaseInfo
    if(info?.version&&Array.isArray(info.changelog))try{
     const key='viht-release-history',old=JSON.parse(localStorage.getItem(key)||'[]')
     localStorage.setItem(key,JSON.stringify([info,...old.filter(i=>i.version!==info.version)].slice(0,20)))
    }catch{}
    patch({info,phase:r.hasUpdate?'offer':'current'})
   }catch(e){fail(e)}
 }
 async function resume(){
   if(document.hidden||window.__vihtUiBackground)return
   if(s.phase==='install'){s.returned=true;return}
   if(s.phase==='opened'){patch({phase:'ready'});return}
   if(s.phase==='ready'&&s.auto)return install()
   if(s.phase==='permission'){
     try{const r=await api.getUpdateStatus();if(s.phase==='permission'&&r.canInstall)install()}catch(e){fail(e)}
   }
 }
 useEffect(()=>{
   if(release?.version&&['idle','current','offer'].includes(s.phase))patch({info:release,phase:'offer'})
 },[release])
 useEffect(()=>{
   function show(){
    if(busy.includes(s.phase)||['ready','permission','opened'].includes(s.phase))patch({open:true})
    else check()
   }
   window.addEventListener('viht-show-update',show)
   const off=api?.onAppResumed?.(resume)
   const timer=setInterval(poll,750)
   api?.getUpdateStatus?.().then(r=>{
    if(s.phase!=='idle'||!r?.available)return
    patch({info:r.available,phase:r.downloadedVersion===r.available.version?'ready':r.downloading?'download':'offer',changed:Date.now()})
   }).catch(()=>{})
   return ()=>{clearInterval(timer);off?.();window.removeEventListener('viht-show-update',show)}
 },[])
 const {phase,info,open,pct}=s
 useEffect(()=>{if(open)document.querySelector('.tvUpdate .tsPrimary,.tvUpdate .tsClose')?.focus()},[open,phase])
 if(!open)return null
 const loading=busy.includes(phase)
 const close=()=>{patch({open:false});onDismiss()}
 const action=phase==='current'?close:['ready','permission','opened'].includes(phase)?()=>{s.returned=false;install()}:info?download:check
 const hint=phase==='error'?s.error:phase==='permission'?'Разрешите Viht устанавливать приложения и вернитесь назад.':phase==='download'?s.bytes+' МБ · '+pct+'%':phase==='verify'?'100% · Проверяем подпись и целостность':phase==='opened'?'Если окно закрыто, запустите установку снова.':phase==='offer'?(info.sizeFormatted||'APK')+' · После загрузки откроется установщик Android.':phase==='ready'?'APK проверен. Подтвердите установку на телевизоре.':''
 return createPortal(<div className="tvShade"><section className="tvUpdate" role="dialog" aria-modal="true" aria-label="Обновление Viht">
 <header><Download/> Viht TV {info?.version}<button className="fluent-modal-close tsClose" aria-label="Закрыть" onClick={close}><X/></button></header>
 <h2 aria-live="polite">{labels[phase]}</h2>
 {loading&&<div className={'tsBar '+(['download','verify'].includes(phase)?'':'pulse')}><i style={{width:(pct||0)+'%'}}/></div>}
 <p>{hint}</p>
 {!loading&&<button className="tsPrimary" onClick={action}><ShieldCheck/>{phase==='current'?'Готово':phase==='offer'?'Скачать и установить':phase==='permission'?'Продолжить':phase==='error'?'Повторить':'Установить'}</button>}
 </section></div>,document.body)
}
