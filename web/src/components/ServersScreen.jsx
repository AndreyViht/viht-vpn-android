import {usePages} from '../TvPages';
import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Globe,
  RefreshCw,
  Activity,
  Check,
  Zap,
} from 'lucide-react';
import CountryFlag from './CountryFlag';
import { t } from '../utils/i18n';
import { springs, buttonPress } from '../utils/motion';
import { formatServerPing, getServerCountry } from '../services/servers';

function ServersScreen({
  accessDisabled=false,
  servers,
  currentServer,
  connectionState,
  onSelectServer,
  onRefreshKeys,
  refreshingKeys,
  onRefreshPing,
  refreshingPing,
  lang = 'ru',
}) {
  const getCountryCode = getServerCountry;

  const getPingColorClass = (ping) => {
    if (!ping || ping <= 0) return 'gray';
    if (ping < 60) return 'green';
    if (ping < 120) return 'yellow';
    return 'orange';
  };

  const cleanServerName = (rawName) => {
    if (!rawName) return '';
    let str = rawName;
    str = str.replace(/[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, '');
    str = str.replace(/^(DE|NL|SE|RU|EU)\s+/gi, '');
    str = str.trim().replace(/^[-–—•\s]+/, '').trim();
    return str || rawName;
  };

  const availableServers = servers || [];
  const pages=usePages(availableServers,4)
  const en=lang==='en'
  return <div className="tsServers">
   <header><Globe/>{en?'Servers':'Серверы'}{pages.controls}
    <button disabled={accessDisabled||refreshingPing} onClick={onRefreshPing} aria-busy={refreshingPing}><Activity/>{en?'Ping':'Пинг'}</button>
    <button disabled={accessDisabled||refreshingKeys} onClick={onRefreshKeys} aria-busy={refreshingKeys}><RefreshCw/>{en?'Sync':'Обновить'}</button>
   </header>
   {accessDisabled?<p role="alert">Доступ отключён владельцем подписки</p>:!availableServers.length?<p>{en?'Sync to load servers':'Нет серверов. Нажмите «Обновить».'}</p>:
    <div className="tsGrid">{pages.rows.map(server=>{
     const selected=currentServer?.id===server.id
     const live=selected&&connectionState==='connected'
     return <button key={server.id} className="tsServer" aria-pressed={selected} onClick={()=>onSelectServer(server)}>
      <CountryFlag country={getCountryCode(server)}/>
      <strong>{cleanServerName(server.name)}</strong>
      {selected&&<Check/>}
      <small>{live?(en?'Connected':'Подключено'):selected?(en?'Selected':'Выбран'):[server.isLte?'LTE':'',server.isYouTubeNoAds?t('no_ads',lang):''].filter(Boolean).join(' · ')}</small>
      <span className={getPingColorClass(server.ping)} aria-busy={refreshingPing}><Activity/>{formatServerPing(server,lang)}</span>
     </button>
    })}</div>}
   </div>
}
export default React.memo(ServersScreen)
