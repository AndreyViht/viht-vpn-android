import {fetchActiveDevices,fetchPayments} from '../services/api';
import React,{useEffect,useRef,useState} from 'react';
import {studio,quietAt} from './centerEngine.mjs';

export function useCenterRuntime({settings,user,token,connectionState,currentServer,setActiveTab,handleToggleConnection,showToast}){
 const ref=useRef(),last=useRef({}),[hour,time]=useState(new Date().getHours());
 ref.current={settings,token,user,connectionState,handleToggleConnection,showToast};
 useEffect(()=>{
   const c=settings.control||{};
   const expiry=Date.parse(user?.subscription_expires_at);
   if(user||!token)studio('expiry',{at:Number.isFinite(expiry)?expiry:0}).catch(()=>{});
   if(!user||!token)return;
   const who=user.id||user.telegram_id||user.email||token;
   if(c.expiryNotice!==false&&expiry>Date.now()&&expiry-Date.now()<=(c.warnDays||3)*86400000&&!quietAt(c)){
     const key='viht-reminder-'+expiry;
     if(!sessionStorage.getItem(key)){showToast('Подписка до '+new Date(expiry).toLocaleDateString('ru-RU'),'info');sessionStorage.setItem(key,'1')}
   }
 },[user,token,settings.control]);
 useEffect(()=>{
   if(!token||!user)return;
   let stopped=false,network='',busy=false;
   const tab=async()=>{try{const {tab}=await studio('tab');if(!stopped&&['settings','devices','servers'].includes(tab))setActiveTab(tab)}catch{}};
   const watch=async()=>{
     if(stopped||busy||document.hidden||window.__vihtUiBackground)return;
     time(new Date().getHours());
     const c=ref.current.settings.control||{};
     if(!c.publicWifi&&!c.trustedOff&&!c.mobile)return;
     busy=true;
     try{
       const r=await studio('network');
       if(stopped||!r.online||!r.wifi&&!r.mobile)return;
       const name=r.wifi?'wifi-'+r.networkId+'-'+r.trusted:'mobile';
       if(network===name)return;
       const {connectionState:state,handleToggleConnection:toggle}=ref.current;
       if(!['connected','disconnected','error'].includes(state))return;
       network=name;
       const trusted=r.wifi&&r.trusted;
       if(state==='connected'&&trusted&&c.trustedOff)await toggle();
       else if(state!=='connected'&&((r.wifi&&!trusted&&c.publicWifi)||(!r.wifi&&r.mobile&&c.mobile)))await toggle();
     }catch{}finally{busy=false}
   };
   const resume=()=>{void tab();void watch()};
   const off=window.electronAPI?.onAppResumed?.(resume);
   window.addEventListener('viht-network-rule',watch);resume();const timer=setInterval(watch,8000);
   return()=>{window.removeEventListener('viht-network-rule',watch);stopped=true;clearInterval(timer);off?.()}
 },[token,!!user,settings.control?.publicWifi,settings.control?.trustedOff,settings.control?.trusted,settings.control?.mobile]);
 useEffect(()=>{
   if(!token||!user||user.is_guest)return;
   let stopped=false,lock=false;
   const refresh=async()=>{
     if(stopped||lock||document.hidden||window.__vihtUiBackground)return;
     lock=true;
     try{
       const opt=ref.current.settings.control||{};
       const [devices,payments]=await Promise.all([opt.deviceNotice===false?null:fetchActiveDevices(token).catch(()=>null),opt.bonusNotice===false?null:fetchPayments(token).catch(()=>null)]);
       if(stopped)return;
       const old=last.current.who===token?last.current:{};
       const count=devices?.limits?.active_count??devices?.devices?.length;
       const bonus=payments?.payments?.find(p=>p.source==='referral');
       const bonusKey=bonus?.id||bonus?.created_at;
       if(old.count!=null&&count>old.count)showToast('Добавлено устройство · '+count,'info');
       if(old.checked&&bonusKey&&bonusKey!==old.bonus)showToast('Получен бонус за друга','success');
       last.current={who:token,count:count??old.count,bonus:bonusKey??old.bonus,checked:!!payments?.payments||old.checked}
     }finally{lock=false}
   };
   const timer=setInterval(refresh,180000),start=setTimeout(refresh,2000);
   const off=window.electronAPI?.onAppResumed?.(refresh);
   return()=>{stopped=true;clearTimeout(start);clearInterval(timer);off?.()}
 },[token,!!user,user?.is_guest]);
 const prev=useRef(null);
 useEffect(()=>{
   const p=prev.current,c=settings.control||{},up=connectionState==='connected';
   prev.current={state:connectionState,id:currentServer?.id};
   if(!p||!token)return;
   if(up&&p.id&&currentServer?.id&&p.id!==currentServer.id&&c.serverChange!==false)showToast('Сервер · '+currentServer.name,'info');
   if(p.state!==connectionState&&(up||connectionState==='disconnected')&&c.sounds&&!quietAt(c))studio('sound',{up}).catch(()=>{});
 },[connectionState,currentServer?.id]);
 const c=settings.control||{};
 return {'data-scenery':c.daylight?(hour>=7&&hour<19?'aurora':'space'):c.scene||'winter','data-power':settings.performance||'balance','data-orb':c.orb||'glass','data-motion':c.motion||'full','data-snow':c.snow??2,'data-mask':c.mask?'yes':'no','data-blur':c.blur??2};
}
