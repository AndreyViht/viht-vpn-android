import React, {useEffect, useState} from 'react';
import {motion, AnimatePresence, useReducedMotion} from 'framer-motion';
import {Power, ShieldCheck, ArrowDown, ArrowUp, ArrowUpRight, Loader2, CreditCard, AlertTriangle, RotateCw} from 'lucide-react';
import {SessionTimer, TransferValue, PhoneTrafficDetails} from './LiveVpnValues';
import {ChevronRight, CalendarDays, Snowflake} from 'lucide-react';
import CountryFlag from './CountryFlag';
import {getServerCountry} from '../services/servers';
import {WinterSky} from './Winter';

export default function MainVpnScreen({accessDisabled=false, user, currentServer, connectionState, connectedAt, connectionError, reconnecting = false, onToggleConnection, onOpenServerSelector, onRenew, lang='ru'}) {
  const reduced = useReducedMotion();
  const connected = connectionState === 'connected';
  const pending = ['connecting', 'disconnecting'].includes(connectionState);
  const english = lang === 'en';
  const label = connected ? (english ? 'Connected' : 'Подключено')
    : connectionState === 'connecting' ? (reconnecting ? (english ? 'Reconnecting' : 'Переподключение') : (english ? 'Connecting' : 'Подключение'))
    : connectionState === 'disconnecting' ? (english ? 'Disconnecting' : 'Отключение')
    : connectionState === 'error' ? (english ? 'Try again' : 'Повторить')
    : (english ? 'Connect' : 'Подключиться');


  const [, refreshExpiry] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => refreshExpiry(value => value + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  const expires = user?.subscription_expires_at ? new Date(user.subscription_expires_at).getTime() : null;
  const hours = expires ? Math.max(0, Math.floor((expires - Date.now()) / 3600000)) : Number(user?.subscription_days_left || 0) * 24 + Number(user?.subscription_hours_left || 0);
  const validity = expires && expires>Date.now() && hours===0 ? (english?'< 1 h':'< 1 ч.') : hours > 0 ? Math.floor(hours / 24) + (english ? ' d ' : ' дн. ') + hours % 24 + (english ? ' h' : ' ч.') : (english ? 'Expired' : 'Истекла');


  const state = connected?'online':pending?'pending':connectionState==='error'?'failed':'idle';
  const location = currentServer?.name?.replace(/^[🇦-🇿]{2}\s*/u,'') || (english?'Choose server':'Выбрать сервер');
  return <section className={'frost frostHome '+state}>
    <div className="frostScene">
      <WinterSky/>
      <div className="frostTop"><Snowflake size={17}/>Viht VPN<span className="frostDot"/><span>{connected?(english?'Protected':'Защищено'):pending?label:(english?'VPN off':'VPN выключен')}</span></div>
      <div className="frostStage">
        <motion.button type="button" className="frostOrb" aria-label={connected?(english?'Disconnect VPN':'Отключить VPN'):label}
          disabled={pending||accessDisabled||(!connected&&!currentServer)} aria-busy={pending}
          whileTap={reduced?undefined:{scale:.94}} transition={{type:'spring',stiffness:340,damping:21}}
          onClick={()=>{void window.electronAPI?.vpnHaptic?.()?.catch?.(()=>{});onToggleConnection?.()}}>
          <span className="frostRing" aria-hidden="true"/>
          <span key={state} className="frostPower">
            {pending?<Loader2 size={37} className="frostSpin"/>:connected?<ShieldCheck size={34}/>:connectionState==='error'?<RotateCw size={34}/>:<Power size={42}/>}
          </span>
          <strong aria-live="polite">{label}</strong>
          {connected&&<span className="frostTimer"><SessionTimer connectedAt={connectedAt}/></span>}
          {connected&&<small>{english?'Tap to disconnect':'Нажмите для отключения'}</small>}
        </motion.button>
      </div>
      <button type="button" className="frostPlace" onClick={onOpenServerSelector} disabled={accessDisabled}>
        <span className="frostFlag">{currentServer?<CountryFlag country={getServerCountry(currentServer)}/>:<Snowflake/>}</span>
        <b>{location}</b><ChevronRight size={20}/>
      </button>
    </div>
    {accessDisabled&&<p className="frostNotice" role="alert">{english?'Access revoked by owner':'Доступ отключён владельцем'}</p>}
    {state==='failed'&&<div className="frostNotice" role="alert">{connectionError||(english?'Connection failed':'Не удалось подключиться')}
      {window.electronAPI?.checkVpnConnection&&<button type="button" onClick={()=>window.dispatchEvent(new Event('viht-vpn-diagnostics'))}>{english?'Diagnostics':'Диагностика'}</button>}</div>}
    {connected&&<div className="frostTraffic">
      <div><ArrowDown size={16}/><span><small>{english?'VPN download':'Приём VPN'}</small><TransferValue field="speedDown"/></span></div>
      <div><ArrowUp size={16}/><span><small>{english?'VPN upload':'Отдача VPN'}</small><TransferValue field="speedUp"/></span></div>
      <PhoneTrafficDetails/>
    </div>}
    <div className="frostSub"><CalendarDays size={20}/><span><small>{user?.is_guest?(english?'Owner subscription':'Подписка владельца'):(english?'Subscription':'Подписка')}</small><b>{validity}</b></span>
      {!user?.is_guest&&<button type="button" disabled={!user} onClick={onRenew}>{english?'Renew':'Продлить'}<ArrowUpRight size={16}/></button>}
    </div>
  </section>;
}
