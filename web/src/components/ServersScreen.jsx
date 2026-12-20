import {pingPeriod} from './centerEngine.mjs';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {motion, useReducedMotion} from 'framer-motion';
import {Activity, Check, RefreshCw, Pause, Play, ArrowDownUp} from 'lucide-react';
import CountryFlag from './CountryFlag';
import {getServerCountry} from '../services/servers';
import {ChevronRight, Zap, Globe2} from 'lucide-react';
import {WinterSky,WinterBadge} from './Winter';

const WavingFlag = React.memo(function WavingFlag({country}) {
  return <span aria-hidden="true" className="winterPennant">
    {Array.from({length:8},(_,i)=>
      <span key={i} style={{'--strip':i}}>
        <CountryFlag country={country}/>
      </span>)}
  </span>;
});

function serverName(name) {
  return String(name || '').replace(/[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, '').replace(/^(DE|NL|SE|RU|EU)\s+/i, '').replace(/^[-–—•\s]+/, '').trim();
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  const middle = Math.floor(sorted.length / 2);
  if (!sorted.length) return null;
  return Math.round((sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2);
}

function useLivePing(servers, enabled, period) {
  const [samples, setSamples] = useState({});
  const [measuring, setMeasuring] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(servers);
  const request = useRef(null);
  const active = useRef(false);
  const generation = useRef(0);
  current.current = servers;
  const signature = JSON.stringify(servers.map(server => [server.id, server.vless_uri]));
  const measure = useCallback(async () => {
    if (!active.current || document.hidden || window.__vihtUiBackground || request.current || !current.current.length) return;
    if (!window.electronAPI?.pingServers) { setError('Замер доступен в приложении Viht'); return; }
    const snapshot = current.current;
    const epoch = generation.current;
    const flight = {};
    request.current = flight;
    setMeasuring(true);
    try {
      const result = await window.electronAPI.pingServers(snapshot.map(server => ({...server, timeoutMs:1200})));
      if (!active.current || epoch !== generation.current) return;
      const at = Date.now();
      setSamples(previous => Object.fromEntries(snapshot.map(server => {
        const value = result?.[server.id];
        const reachable = Number.isFinite(value) && value >= 0;
        const history = [...(previous[server.id]?.history || []), reachable ? value : null].slice(-12);
        const consecutiveMisses = reachable ? 0 : (previous[server.id]?.consecutiveMisses || 0) + 1;
        const ping = consecutiveMisses < 2 ? median(history.slice(-5)) : null;
        return [server.id, {ping, at, history, consecutiveMisses}];
      })));
      setError('');
    } catch {
      if (active.current && epoch === generation.current) setError('Не удалось измерить задержку. Повторяем автоматически.');
    } finally {
      if (request.current === flight) request.current = null;
      if (active.current) setMeasuring(false);
    }
  }, []);
  useEffect(() => {
    active.current = enabled;
    generation.current += 1;
    setSamples(previous => Object.fromEntries(current.current.filter(server => previous[server.id]).map(server => [server.id, previous[server.id]])));
    setError('');
    setMeasuring(false);
    if (!enabled) return;
    void measure();
    const interval = setInterval(measure,period);
    const resume = () => { if (!document.hidden && !window.__vihtUiBackground) void measure(); };
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('focus',resume);
    return () => {
      active.current = false;
      generation.current += 1;
      clearInterval(interval);
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('focus',resume);
    };
  }, [enabled, signature, measure,period]);
  return {samples, measuring, error, measure};
}

export default React.memo(function ServersScreen({performanceMode,accessDisabled=false,servers=[],currentServer,connectionState,onSelectServer,onRefreshKeys,refreshingKeys,lang='ru'}) {
  const [live,setLive] = useState(true);
  const [syncResult,setSyncResult] = useState('');
  const [syncTime,setSyncTime] = useState(null);
  const [syncing,setSyncing] = useState(false);
  const mounted = useRef(true);
  const syncFlight = useRef(false);
  const reduced = useReducedMotion();
  const {samples,measuring,error} = useLivePing(servers,live && !accessDisabled,pingPeriod(performanceMode));
  const best = servers.map(server => {
    const sample = samples[server.id];
    const recent = (sample?.history || []).slice(-5);
    return {server, score: sample?.ping, eligible: recent.filter(Number.isFinite).length >= 3 &&
      sample.consecutiveMisses === 0 && Date.now() - sample.at < 10000};
  }).filter(item=>item.eligible).sort((a,b)=>a.score-b.score)[0];
  const english = lang === 'en';
  useEffect(() => {mounted.current=true;return()=>{mounted.current=false;};},[]);
  const synchronize = async () => {
    if (syncFlight.current) return;
    syncFlight.current=true;
    setSyncing(true);
    setSyncResult('');
    try {
      let reason = '';
      const result = await onRefreshKeys(message => { reason = message; });
      if (!mounted.current) return;
      if (Array.isArray(result)) {
        setSyncTime(Date.now());
      } else setSyncResult(reason || (english ? 'Sync failed. Try again.' : 'Не удалось обновить список. Повторите синхронизацию.'));
    } catch {
      if (mounted.current) setSyncResult(english ? 'Sync failed. Try again.' : 'Не удалось обновить список. Повторите синхронизацию.');
    } finally {
      syncFlight.current=false;
      if (mounted.current) setSyncing(false);
    }
  };
  const busy = syncing || refreshingKeys;
  const unit=english?' ms':' мс';
  const canPick=live&&best&&!accessDisabled;
  return <section className="frost frostServers">
    <div className="frostSummary">
      <WinterSky compact/>
      <header><h1>{english?'Servers':'Серверы'}</h1><span>{servers.length}</span>
        <button type="button" className="frostRefresh" disabled={busy||accessDisabled} onClick={synchronize} aria-busy={busy} aria-label={english?'Refresh servers':'Обновить серверы'}>
          <RefreshCw size={19} className={busy?'frostSpin':''}/>
        </button>
      </header>
      {!!servers.length&&<button type="button" className="frostBest" disabled={!canPick} onClick={()=>canPick&&onSelectServer(best.server)}>
        <WinterBadge active={!!canPick}/>
        <span><small>{english?'Best server':'Лучший сервер'}</small>
          <b>{canPick?serverName(best.server.name):!live?(english?'Ping paused':'Пинг на паузе'):(english?'Measuring…':'Измеряем…')}</b></span>
        {canPick&&<strong>{Math.round(best.score)}{unit}</strong>}<ChevronRight size={17}/>
      </button>}
    </div>
    <div className="frostControls">
      <button type="button" aria-pressed={live} onClick={()=>setLive(v=>!v)} disabled={accessDisabled}>
        <Activity size={17} className={measuring&&live?'frostPulse':''}/>{live?(english?'Live ping':'Живой пинг'):(english?'Resume ping':'Включить пинг')}
        {live?<Pause size={13}/>:<Play size={13}/>}
      </button>
      <span>{syncTime?new Date(syncTime).toLocaleTimeString(english?'en-GB':'ru-RU',{hour:'2-digit',minute:'2-digit'}):live?(english?'Every '+pingPeriod(performanceMode)/1000+' s':'Каждые '+pingPeriod(performanceMode)/1000+' с'):(english?'Paused':'Пауза')}</span>
    </div>
    {accessDisabled&&<p role="alert" className="frostNotice">{english?'Access revoked by owner':'Доступ отключён владельцем'}</p>}
    {(error||syncResult)&&<p className="frostNotice" role="status">{error||syncResult}</p>}
    <div className="frostList">
      {servers.map((server,index)=>{
        const selected=server.id===currentServer?.id;
        const sample=samples[server.id],ping=sample?.ping,ok=Number.isFinite(ping);
        const history=sample?.history?.slice(-10)||[];
        const max=Math.max(80,...history.filter(Number.isFinite));
        const status=connectionState==='connected'?(english?'Connected':'Подключено'):connectionState==='connecting'?(english?'Connecting…':'Подключаем…'):(english?'Selected':'Выбран');
        const extras=[server.isLte&&'LTE',server.isYouTubeNoAds&&'YouTube',selected&&status].filter(Boolean).join(' · ');
        return <motion.button type="button" className="frostRow" key={server.id} aria-pressed={selected} disabled={accessDisabled} onClick={()=>onSelectServer(server)}
          initial={reduced?false:{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{duration:.26,delay:Math.min(.035*index,.18)}} whileTap={reduced?undefined:{scale:.975}}>
          <WavingFlag country={getServerCountry(server)}/>
          <span className="frostName"><b>{serverName(server.name)||server.name}</b>{extras&&<small>{extras}</small>}</span>
          <span className="frostPing" data-speed={!live||!ok?'off':ping<80?'good':ping<160?'fair':'slow'}>
            <b>{!live?(english?'Paused':'Пауза'):!sample?'…':ok?Math.round(ping)+unit:(english?'No reply':'Нет ответа')}</b>
            <span aria-hidden="true">{Array.from({length:10},(_,i)=>{
              const v=history[history.length-10+i];
              return <i key={i} style={{height:Number.isFinite(v)?4+Math.round(v/max*12):3,opacity:v==null ? .23 : .85}}/>
            })}</span>
          </span>
          <span className="frostCheck">{selected&&<Check size={14}/>}</span>
        </motion.button>
      })}
    </div>
    {!servers.length&&<div className="frostEmpty"><Globe2 size={32}/><b>{english?'No servers':'Нет серверов'}</b><button type="button" onClick={synchronize} disabled={busy||accessDisabled}>{english?'Refresh list':'Обновить список'}</button></div>}
  </section>;
});