import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Download,RefreshCw,X,Check,Loader2} from 'lucide-react';
import {motion,useAnimation,useDragControls,useMotionValue,useTransform,useReducedMotion} from 'framer-motion';
import './UpdateBanner.css';
export default function UpdateBanner({release,onDismiss,enabled=true}){
 const [open,setOpen]=useState(false);
 const dock=useRef(null);
 useEffect(()=>{
   if(!open)return;
   const close=e=>{if(!dock.current?.contains(e.target))setOpen(false)};
   const back=e=>{if(e.type==='viht-back'||e.key==='Escape'){e.preventDefault();setOpen(false)}};
   document.addEventListener('pointerdown',close,true);
   window.addEventListener('viht-back',back,true);
   window.addEventListener('keydown',back);
   return ()=>{document.removeEventListener('pointerdown',close,true);window.removeEventListener('viht-back',back,true);window.removeEventListener('keydown',back)};
 },[open]);
 const [manual,setManual]=useState(false);
 const [info,setInfo]=useState(release),[phase,setPhase]=useState('available'),[progress,setProgress]=useState(null),[error,setError]=useState(''),[hidden,setHidden]=useState('');
 const controls=useAnimation(),dragControls=useDragControls(),x=useMotionValue(0),reducedMotion=useReducedMotion();
 const opacity=useTransform(x,[-320,0,320],[0.15,1,0.15]),dismissing=useRef(false);
 const resetSwipe=()=>{controls.stop();x.set(0);dismissing.current=false;};
 async function dismiss(direction=1){if(dismissing.current)return;dismissing.current=true;const version=infoRef.current?.version;await controls.start({x:direction*(window.innerWidth+40),transition:{duration:reducedMotion?0:.2,ease:"easeOut"}});if(infoRef.current?.version!==version)return;setOpen(false);setHidden(version);onDismiss?.();}
 const infoRef=useRef(info),installing=useRef(false),busy=useRef(false);infoRef.current=info;
 const refresh=useCallback(async()=>{if(busy.current)return;busy.current=true;try{const state=await window.electronAPI?.getUpdateStatus?.();if(!state)return;if(state.available)setInfo(state.available);if(state.progress)setProgress(state.progress);if(!installing.current){if(state.downloadedVersion){setPhase('ready');setError('')}else if(state.downloading){setPhase('downloading');setError('')}else if(state.error){setPhase('error');setError(state.error)}else setPhase('available')}}catch(e){setError(e.message)}finally{busy.current=false}},[]);
 useEffect(()=>{if(release){setOpen(false);resetSwipe();setInfo(release);setHidden('');void refresh()}},[release,refresh]);
 useEffect(()=>{void refresh();const timer=setInterval(()=>{if(!(document.hidden || window.__vihtUiBackground === true))void refresh()},1500);const off=window.electronAPI?.onAppResumed?.(()=>{installing.current=false;void refresh()});const open=()=>{setOpen(true);setManual(true);resetSwipe();setHidden('');void refresh()};window.addEventListener('viht-show-update',open);return()=>{clearInterval(timer);off?.();window.removeEventListener('viht-show-update',open)}},[refresh]);
 async function download(){setHidden('');setError('');setPhase('downloading');try{const r=await window.electronAPI.downloadUpdate({...infoRef.current,restart:phase==='error'});if(!r?.ok)throw Error(r?.error||'Не удалось начать загрузку');await refresh()}catch(e){setPhase('error');setError(e.message)}}
 async function install(){if(installing.current)return;installing.current=true;setError('');setPhase('installing');try{const r=await window.electronAPI.applyUpdateAndRestart(infoRef.current);if(r?.needsPermission){setError(r.error);setPhase('permission');return}if(!r?.ok)throw Error(r?.error||'Не удалось открыть установщик');setError('Подтвердите обновление в системном окне Android.')}catch(e){installing.current=false;setPhase('error');setError(e.message)}finally{installing.current=false}}
 if(!info||hidden===info.version||(!enabled&&!manual&&['available','error'].includes(phase)))return null;
 const downloading=phase==='downloading',ready=['ready','permission'].includes(phase),percent=Math.max(0,Math.min(100,Number(progress?.percent)||0));
 return <div ref={dock} className="snowUpdate">
   <button type="button" className={'snowUpdateChip '+phase} aria-expanded={open} onClick={()=>setOpen(!open)} aria-label={'Обновление '+info.version+(downloading?' · '+Math.round(percent)+'%':'')}>
     {ready?<Check size={14}/>:<Download size={14}/>}
     <span>{downloading?Math.round(percent)+'%':ready?'Установить':phase==='installing'?'Установка':phase==='error'?'Повторить':'Новая '+String(info.version).replace(/^v/,'')}</span>
     {downloading&&<i style={{transform:'scaleX('+percent/100+')'}}/>}
   </button>
   {open&&<motion.section initial={{y:reducedMotion?0:-12,opacity:0}} whileInView={{y:0,opacity:1}} transition={{duration:reducedMotion?0:.25}} drag="x" dragListener={false} dragControls={dragControls} dragMomentum={false} animate={controls} style={{x,opacity,touchAction:"pan-y"}} onPointerDown={event=>{if(!dismissing.current&&!event.target.closest("button,a,input"))dragControls.start(event)}} onDragEnd={(_,gesture)=>{if(dismissing.current)return;const threshold=Math.min(100,window.innerWidth*.24);if(Math.abs(gesture.offset.x)>threshold||(Math.abs(gesture.offset.x)>20&&Math.abs(gesture.velocity.x)>650))void dismiss(Math.sign(gesture.offset.x));else void controls.start({x:0,transition:{type:"spring",stiffness:450,damping:35}})}} className={`viht-update-banner phase-${phase}`} aria-label="Обновление Viht VPN" aria-live="polite"><div className="viht-update-banner__head"><span className="viht-update-banner__icon">{downloading||phase==='installing'?<Loader2 size={17} className="spinning"/>:ready?<Check size={17}/>:<Download size={17}/>}</span><div className="viht-update-banner__copy"><strong>{downloading?'Скачивание обновления':ready?'Обновление готово':phase==='installing'?'Установка обновления':'Доступно обновление'} <span>{info.version}</span></strong><small>{downloading?(progress?.downloadedMb||'0')+' / '+(progress?.totalMb||info.sizeFormatted||'—')+' МБ · '+percent+'% · '+(progress?.speedMb||'0')+' МБ/с · напрямую':ready?'Можно установить без входа в аккаунт':phase==='installing'?'Открываем системный установщик':'Новая версия Viht VPN'}</small></div>{!downloading&&phase!=='installing'&&<button className="viht-update-banner__action" onClick={ready?install:download}>{ready?'Установить':phase==='error'?'Повторить':'Скачать'}</button>}{<button className="viht-update-banner__close" aria-label="Скрыть уведомление об обновлении" onClick={()=>void dismiss(1)}><X size={15}/></button>}</div>{downloading&&<div className="viht-update-banner__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><motion.i initial={false} animate={{scaleX:percent/100}} transition={{duration:reducedMotion?0:.45,ease:'easeOut'}}/></div>}{error&&<p className={phase==='error'?'is-error':''}>{error}</p>}{phase==='error'&&info.downloadUrl&&<button className="viht-update-banner__manual" onClick={()=>window.electronAPI.openExternal(info.downloadUrl)}>Скачать APK вручную</button>}</motion.section>}</div>;
}
