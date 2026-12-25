import './SettingsStudio.css';
import {WinterSky} from './Winter';
import {useReducedMotion} from 'framer-motion';
import {Lights} from './Polar';
import {useAndroidConfirmation} from './AndroidActionSheet';
import {Switch,Row,Choices,TimeField,Range,History} from './CenterKit';
import {studio,quietAt,totals,modes,clock,ipv4,bytesText} from './centerEngine.mjs';
import {Plus,Trash2,ArrowLeft,Search,Gamepad2,Film,Wifi,Power,Leaf,Battery,Blocks,Smartphone,Copy,ChartNoAxesCombined,LockKeyhole,ExternalLink,Zap,Snowflake} from 'lucide-react';
import DesignStudio from './DesignStudio';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sliders,
  Monitor,
  Bell,
  Palette,
  Shield,
  FileText,
  Activity,
  Download,
  Check,
  RefreshCw,
  Info,
  X,
  Sparkles,
  ArrowUpCircle,
  Loader2, ChevronDown, ChevronRight,
} from 'lucide-react';

import { THEMES, t } from '../utils/i18n';
import { springs, buttonPress } from '../utils/motion';
import { isAndroid } from '../utils/platform';
import BypassEditor from './BypassEditor';
import './SettingsModern.css';
import {filterJournal,journalFilters} from '../utils/journalFilters.mjs';

function SettingsScreen({notify,server,state,measure,
  settings,
  onUpdateSetting,
  clientVersion = '2.0.0.17',
  hwid,
  initialCategory = 'home',
}) {
  const currentLang = settings?.language || 'ru';
  const [vpnNotification,setVpnNotification]=useState(true);
  const [tileAdded,setTileAdded]=useState(false);
  const [tileMessage,setTileMessage]=useState('');
  const [addingTile,setAddingTile]=useState(false);
  useEffect(()=>{
    const refresh=()=>window.electronAPI?.getVpnNotificationSettings?.().then(value=>{if(value?.ok){setVpnNotification(value.enabled);setTileAdded(value.tileAdded)}}).catch(()=>{});
    refresh();const unsubscribe=window.electronAPI?.onAppResumed?.(refresh);window.addEventListener('focus',refresh);
    return()=>{unsubscribe?.();window.removeEventListener('focus',refresh)};
  },[]);
  const addTile=async()=>{setAddingTile(true);try{const result=await window.electronAPI?.addQuickTile?.();setTileAdded(!!result?.added||tileAdded);setTileMessage(result?.message||result?.error||'Откройте шторку → Изменить плитки → Viht VPN');}catch(error){setTileMessage(error.message)}finally{setAddingTile(false)}};

  const [activeCategory, setActiveCategory] = useState(initialCategory); // 'connection' | 'windows' | 'notifications' | 'appearance' | 'advanced'
  const [engineInfo, setEngineInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    const refresh = () => window.electronAPI?.getVpnEngineInfo?.().then(value => { if (alive && value?.ok) setEngineInfo(value); }).catch(() => {});
    refresh();
    const off = window.electronAPI?.onVpnStateChanged?.(refresh);
    return () => { alive = false; off?.(); };
  }, [activeCategory]);
  useEffect(() => { setActiveCategory(initialCategory); }, [initialCategory]);
  
  const [bypassOpen, setBypassOpen] = useState(false);
  const [logFilter, setLogFilter] = useState('all');
  
  
  const bypassButton = React.useRef(null);
  const scrollPosition = React.useRef(0);
  const pageRef = React.useRef(null);
  const closeBypass = () => {
    setBypassOpen(false);
    requestAnimationFrame(() => {
      const viewport = pageRef.current?.closest('.fluent-page-motion-wrap');
      if (viewport) viewport.scrollTop = scrollPosition.current;
      bypassButton.current?.focus({preventScroll:true});
    });
  };
  React.useLayoutEffect(() => {
    if (!bypassOpen) return;
    const viewport = pageRef.current?.closest('.fluent-page-motion-wrap');
    if (viewport) viewport.scrollTop = 0;
    pageRef.current?.querySelector('.viht-settings-back')?.focus({preventScroll:true});
  }, [bypassOpen]);
  const [logContent, setLogContent] = useState('');
  const [logCopied,setLogCopied]=useState(false);
  const [logLoading,setLogLoading]=useState(false);
  const [showLogModal, setShowLogModal] = useState(false);
  useEffect(() => {
    const back = event => {
      if (event.key && event.key !== 'Escape') return;
      if (event.defaultPrevented||event.detail?.modal||document.querySelector('dialog[open],[aria-modal="true"]'))return;
      if (!bypassOpen&&!showLogModal&&activeCategory==='home')return;
      event.preventDefault();event.stopImmediatePropagation();
      if(showLogModal)setShowLogModal(false);else if(bypassOpen)closeBypass();else nav('home');
    };
    window.addEventListener('viht-back',back,true);window.addEventListener('keydown',back,true);
    return()=>{window.removeEventListener('viht-back',back,true);window.removeEventListener('keydown',back,true)};
  },[bypassOpen,showLogModal,activeCategory]);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState('idle'); // 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'ready' | 'error'
  const [updateInfo, setUpdateInfo] = useState(null);

  const [releaseHistory, setReleaseHistory] = useState(() => {
    try { const saved=JSON.parse(localStorage.getItem('viht-release-history')||'[]'); return Array.isArray(saved)?saved.filter(item=>item&&typeof item.version==='string'&&Array.isArray(item.changelog)).slice(0,20):[]; }
    catch { return []; }
  });
  useEffect(() => {
    if (!updateInfo?.version || !Array.isArray(updateInfo.changelog)) return;
    setReleaseHistory(previous => {
      const entry={version:String(updateInfo.version),changelog:updateInfo.changelog.filter(item=>typeof item==='string')};
      const next=[entry,...previous.filter(item=>item.version!==entry.version)].slice(0,20);
      try { localStorage.setItem('viht-release-history',JSON.stringify(next)); } catch {}
      return next;
    });
  }, [updateInfo]);
  const [updateProgress, setUpdateProgress] = useState({ percent: 0, downloadedMb: '0', totalMb: '0.0', speedMb: '0.0' });
  const [updateError, setUpdateError] = useState('');
  function restoreDownloadStatus(status) {
    if(status?.ok===false){setUpdateStatus('error');setUpdateError(status.error || 'Не удалось прочитать состояние загрузки');return false;}
    if (!status?.available) return false;
    setUpdateInfo(status.available);
    if (status.progress) setUpdateProgress(status.progress);
    if (status.downloadedVersion === status.available.version) setUpdateStatus('ready');
    else if (status.error) { setUpdateStatus('error'); setUpdateError(status.error); }
    else setUpdateStatus(status.downloading ? 'downloading' : 'available');
    return true;
  }
  useEffect(() => {
    if (!isAndroid || updateStatus !== 'downloading') return;
    let active = true, busy = false;
    const poll = async () => {
      if (busy || document.hidden || window.__vihtUiBackground === true) return; busy = true;
      try { const status=await window.electronAPI?.getUpdateStatus?.(); if(active)restoreDownloadStatus(status); }
      catch(error){if(active)setUpdateError(error.message || 'Не удалось проверить загрузку');}
      finally{busy=false;}
    };
    const timer=setInterval(poll,1500);void poll();
    return()=>{active=false;clearInterval(timer)};
  },[updateStatus]);

  useEffect(() => {
    if (window.electronAPI?.onUpdateProgress) {
      const unsub = window.electronAPI.onUpdateProgress((prog) => {
        if (prog) setUpdateProgress(prog);
      });
      return () => {
        if (typeof unsub === 'function') unsub();
      };
    }
  }, []);


  useEffect(() => {
    let mounted = true;
    const available = release => {
      if (!mounted || !release) return;
      setUpdateInfo(release);
      setUpdateStatus(previous => ['downloading', 'ready'].includes(previous) ? previous : 'available');
    };
    const unsubscribe = window.electronAPI?.onUpdateAvailable?.(available);
    window.electronAPI?.getUpdateStatus?.().then(status => {
      if (!mounted) return;
      if (status?.available) restoreDownloadStatus(status);
    }).catch(() => {});
    return () => { mounted = false; if (typeof unsubscribe === 'function') unsubscribe(); };
  }, []);

  const handleExportLog = async () => {
    if(logLoading)return;setLogLoading(true);setLogCopied(false);setLogFilter('all');
    try {
    if (window.electronAPI?.exportDebugLog) {
      const text = await window.electronAPI.exportDebugLog();
      setLogContent(String(text||""));
      setShowLogModal(true);
    } else {
      setLogContent('Журнал недоступен. Откройте установленное приложение Viht.');
      setShowLogModal(true);
    }
    }catch(error){setLogContent(error.message);setShowLogModal(true)}finally{setLogLoading(false)}
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true); setUpdateStatus('checking'); setUpdateError('');
    try {
      if (!window.electronAPI?.checkForUpdates) throw new Error('Обновления доступны в установленном приложении Viht');
      const result = await window.electronAPI.checkForUpdates();
      if (!result?.ok) throw new Error(result?.error || 'Не удалось проверить обновления');
      setUpdateInfo(result.hasUpdate ? result.releaseInfo : null);
      setUpdateStatus(result.hasUpdate ? 'available' : 'up-to-date');
      if(result.hasUpdate && isAndroid)restoreDownloadStatus(await window.electronAPI.getUpdateStatus());
    } catch (error) {
      if(isAndroid){try{if(restoreDownloadStatus(await window.electronAPI?.getUpdateStatus?.())){setUpdateError('Сервер недоступен. Сохранённая загрузка доступна.');return;}}catch{}}
      setUpdateStatus('error');
      setUpdateError(error.message || 'Не удалось связаться с сервером обновлений');
    } finally { setCheckingUpdate(false); }
  };
  const handleDownloadUpdate = async (restart = false) => {
    if (!updateInfo) return;
    setUpdateStatus('downloading'); setUpdateError('');
    setUpdateProgress({ percent: 0, downloadedMb: '0.0', totalMb: (updateInfo.sizeBytes / 1048576).toFixed(1), speedMb: '0.0' });
    try {
      if (!window.electronAPI?.downloadUpdate) throw new Error('Загрузка обновлений недоступна');
      const result = await window.electronAPI.downloadUpdate({...updateInfo,restart:restart===true});
      if (!result?.ok) throw new Error(result?.error || 'Ошибка загрузки обновления');
      setUpdateStatus(result.downloading ? 'downloading' : 'ready');
    } catch (error) { setUpdateStatus('error'); setUpdateError(error.message || 'Ошибка загрузки обновления'); }
  };
  const handleApplyUpdateAndRestart = async () => {
    if (installingUpdate) return;
    setInstallingUpdate(true); setUpdateError('');
    try {
      if (!window.electronAPI?.applyUpdateAndRestart) throw new Error('Установка обновлений недоступна');
      const result = await window.electronAPI.applyUpdateAndRestart(updateInfo);
      if (result?.needsPermission) { setUpdateError(result.error); return; }
      if (!result?.ok) throw new Error(result?.error || 'Установщик не запущен');
    } catch (error) { setUpdateStatus('error'); setUpdateError(error.message || 'Не удалось запустить установщик'); }
    finally { setInstallingUpdate(false); }
  };

  useEffect(() => { if (initialCategory === 'updates') handleCheckUpdate(); }, [initialCategory]);

  const filteredLog = filterJournal(logContent, logFilter);

  const report=filteredLog.replace(/(?:https?|vless|vmess|trojan|ss):\/\/\S+|\b(?:\d{1,3}\.){3}\d{1,3}\b|[\w.+-]+@[\w.-]+|\b[a-f0-9-]{20,}\b|(?:bearer|token|password|secret|hwid)[\s:=]+\S+/gi,'•••');
  const quiet=useReducedMotion()||settings.control?.motion==='off';
  const [query,search]=useState(''),[pending,busy]=useState(''),[sys,system]=useState(null),[ip,setIp]=useState(''),[minutes,setMinutes]=useState('30'),[probe,setProbe]=useState(null);
  const [confirm,confirmationSheet]=useAndroidConfirmation();
  const [refreshTime,tick]=useState(Date.now);
  const mounted=React.useRef(true),lock=React.useRef(false);
  const c=sys?.config||settings.control||{};
  const refreshSystem=async()=>{try{const next=await studio('read');if(mounted.current)system(next)}catch(e){if(mounted.current)notify(e.message,'error')}};
  useEffect(()=>{
    mounted.current=true;void refreshSystem();
    const off=window.electronAPI?.onAppResumed?.(refreshSystem);
    const interval=setInterval(()=>tick(Date.now()),30000);
    return()=>{mounted.current=false;off?.();clearInterval(interval)}
  },[]);
  useEffect(()=>{if(activeCategory==='statistics'||activeCategory==='android')void refreshSystem()},[activeCategory]);
  const run=async(key,task,success)=>{
    if(lock.current)return;
    lock.current=true;busy(key);
    try{
      const r=await task();
      if(r?.ok===false)return r;
      if(success)notify(success,'success');
      return r
    }catch(error){notify(error.message||'Не удалось выполнить действие','error')}
    finally{lock.current=false;if(mounted.current)busy('')}
  };
  const nav=to=>{
    setActiveCategory(to);
    requestAnimationFrame(()=>{const page=pageRef.current?.closest('.fluent-page-motion-wrap');if(page)page.scrollTop=0});
  };
  const save=(key,value,native=false)=>run(key,async()=>{
    if(c.haptic!==false)window.electronAPI?.vpnHaptic?.().catch(()=>{});
    if(native&&!sys)throw Error('Настройки Android ещё загружаются');
    const next=native?{...c,[key]:value}:value;
    if(native&&['from','until','schedule'].includes(key)&&next.schedule&&(next.from??480)===(next.until??1380))throw Error('Укажите разное время начала и окончания');
    if(native&&['quietStart','quietEnd','quiet'].includes(key)&&next.quiet&&(next.quietStart??1320)===(next.quietEnd??480))throw Error('Укажите разное время начала и окончания');
    const result=await onUpdateSetting(native?'control':key,next);
    if(result?.ok&&native){
      system(s=>({...s,config:next}));
      if(key==='lock'&&value)await studio('lock');
      if(key==='record')void refreshSystem()
    }
    return result
  });
  const control=(key,value)=>save(key,value,true);
  const sw=(key,label,hint,def=false,native=true,disabled=false)=><Switch key={key} label={label} hint={hint} value={!!((native?c:settings)[key]??def)} pending={pending===key} disabled={!!pending||disabled||(native&&!sys)} change={v=>save(key,v,native)}/>;
  const pick=(key,label,items,def,native=true)=><Choices label={label} items={items} value={(native?c:settings)[key]??def} change={v=>save(key,v,native)} disabled={!!pending||native&&!sys}/>;
  const cmd=(key,label,hint,action,icon,success)=><Row label={label} hint={hint} icon={pending===key?Loader2:icon} disabled={!!pending} onClick={()=>run(key,action,success)}/>;
  const action=(key,data)=>async()=>{await studio(key,data);await refreshSystem()};
  const open=key=>async()=>{const result=await window.electronAPI?.[key]?.();if(!result||result.ok===false)throw Error(result?.error||'Откройте настройки Android вручную')};
  const timerAt=sys?.timer||0, left=Math.ceil((timerAt-refreshTime)/60000);
  const timer=mins=>run('timer',async()=>{
    if(!Number.isInteger(mins)||mins<0||mins>1440)throw Error('Введите от 1 до 1440 минут');
    await studio('timer',{minutes:mins});tick(Date.now());await refreshSystem()
  },mins?'Таймер включён':'Таймер отменён');
  const links=[
    ['connection','Подключение',Power,'Запуск, восстановление, таймер, расписание, серверы, Kill Switch','#89f4d0'],
    ['network','Сеть и DNS',Wifi,'Доверенные Wi-Fi, мобильная сеть, LAN, реклама, DNS','#8ddcff'],
    ['apps','Приложения',Blocks,'Раздельное туннелирование, исключения, сайты, игры, банки, избранное','#bfafff'],
    ['appearance','Оформление',Palette,'Язык, тема, снег, кнопка, звук, вибрация, анимация, иконка','#efb2fa'],
    ['notifications','Уведомления',Bell,'События, тихие часы, подписка, оплата, новости, шторка','#ffc18f'],
    ['statistics','Статистика',ChartNoAxesCombined,'Трафик, скорость, график, история сеансов','#99dcff'],
    ['privacy','Конфиденциальность',LockKeyhole,'Биометрия, PIN, скриншоты, защита, диагностика, данные','#a4e7df'],
    ['android','Android',Smartphone,'Виджет, плитка, быстрые действия, автозапуск, батарея, разрешения','#c7ef93'],
    ['diagnostics','Диагностика',Activity,'Интернет, серверы, IP, VPN, журнал, сброс','#f7a4b9'],
    ['updates','Обновления',Download,'Версия, установка APK, загрузка, бета, изменения','#9bd2ff'],
    ['advanced','О приложении',Info,'Поддержка, помощь, устройство, ядро, HWID','#cfbaff']
  ];
  const section=links.find(item=>item[0]===activeCategory);
  const home=!section;
  const openApps=()=>{
    scrollPosition.current=0;setBypassOpen(true)
  };
  const diagnostics=()=>window.dispatchEvent(new Event('viht-vpn-diagnostics'));
  const protectedNow=state==='connected';
  const flag=(key,caption,yes='Разрешено',no='Отключено')=>caption+' · '+(sys?sys[key]?yes:no:'…');
  const modesPanel=<section className="scModes">
    <strong>Режим работы</strong>
    <div>{modes.map(([id,text],i)=>{
      const Icon=[Leaf,Sliders,Zap,Gamepad2,Film][i],chosen=(settings.performance||'balance')===id;
      return <button type="button" key={id} disabled={!!pending} aria-pressed={chosen} onClick={()=>save('performance',id)}>
        {chosen&&<motion.i layoutId="scMode" transition={quiet?{duration:0}:{type:'spring',stiffness:370,damping:31}}/>}<Icon size={19}/><span>{text}</span>
      </button>
    })}</div>
    <small>{modes.find(([id])=>id===(settings.performance||'balance'))?.[2]}</small>
  </section>;
  const sections={
   connection:<>
    <div className="scGroup">
      {sw('autoConnect','При открытии Viht','Подключаться после входа',false,false)}
      {sw('autoReconnect','Восстанавливать VPN','После неожиданного разрыва',true,false)}
      {sw('failover','Запасной сервер','После двух неудачных попыток восстановления',false,false,settings.autoReconnect===false)}
      {sw('smart','Автовыбор сервера','По задержке перед подключением. Режимы «Игры», «Видео» и «Скорость» уже используют замеры.',false,false)}
      {cmd('vpn','Kill Switch','Viht → VPN всегда включен → Блокировать подключения без VPN. Приложения вне VPN потеряют доступ к сети.',open('openVpnSettings'),Shield)}
    </div>
    <div className="scGroup">
      <h3>Таймер отключения</h3>
      <Choices items={[[15,'15 мин'],[30,'30 мин'],[60,'1 час']]} disabled={!!pending} change={timer}/>
      <form className="scForm" onSubmit={e=>{e.preventDefault();if(+minutes>0)timer(+minutes)}}>
        <input aria-label="Минуты" type="number" min="1" max="1440" required value={minutes} onChange={e=>setMinutes(e.target.value)}/>
        <button disabled={!!pending}>Через {minutes||'…'} мин</button>
      </form>
      {left>0&&<Row label={'Отключение в '+new Date(timerAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})} hint="Нажмите для отмены" icon={X} onClick={()=>timer(0)}/>}
    </div>
    <div className="scGroup">
      {sw('schedule','Ежедневное расписание','Нужны сохранённый сервер и разрешение VPN')}
      <TimeField label="Подключить" value={c.from??480} disabled={!!pending} change={v=>control('from',v)}/>
      <TimeField label="Отключить" value={c.until??1380} disabled={!!pending} change={v=>control('until',v)}/>
    </div>
    <p className="scNote">Android может задерживать задания в фоне. При включённой постоянной VPN система может повторно подключить сервис.</p>
   </>,
   network:<>
    <div className="scGroup">
      {pick('dnsServer','DNS для VPN',[['','Авто'],['1.1.1.1','Cloudflare'],['8.8.8.8','Google'],['94.140.14.14','AdGuard']],'',false)}
      <form className="scForm" onSubmit={e=>{e.preventDefault();if(!ipv4(ip.trim()))return notify('Укажите корректный IPv4-адрес DNS','error');save('dnsServer',ip.trim())}}>
        <input value={ip} autoComplete="off" inputMode="decimal" onChange={e=>setIp(e.target.value)} aria-label="Свой DNS" placeholder="Свой DNS · IPv4"/>
        <button disabled={!!pending}>Применить</button>
      </form>
      <p className="scNote">Активный адрес · {settings.dnsServer||(settings.dnsAdblock===false?'1.1.1.1':'94.140.14.14')}</p>
      {sw('dnsAdblock','Фильтрация рекламы','AdGuard DNS в режиме «Авто»',true,false,!!settings.dnsServer)}
      {sw('allowLan','Локальная сеть','Доступ к устройствам в вашей сети',true,false)}
    </div>
    <div className="scGroup">
      {sw('publicWifi','Защита Wi-Fi','Подключать VPN в незнакомой сети')}
      {sw('mobile','Мобильная сеть','Подключать VPN при переходе на мобильные данные')}
      {sw('trustedOff','Отключать VPN при доверии','Только для отмеченного подключения')}
      <Row label={sys?.trusted?'Отменить доверие':'Доверять текущему Wi-Fi'} hint={sys?.networkId?'До смены сети или завершения Viht':'Нужна активная сеть Wi-Fi'} disabled={!sys?.networkId||!!pending} onClick={()=>run('trust',async()=>{
        if(!sys.trusted&&!await confirm('Доверять этому Wi-Fi?', 'До смены сети VPN не будет запускаться по правилу Wi-Fi. Если включено отключение, активный VPN остановится.', 'Доверять'))return;
        await studio('trust',{on:!sys.trusted,networkId:sys.networkId});await refreshSystem();window.dispatchEvent(new Event('viht-network-rule'))
      })}/>
      <Row label="Обновить состояние сети" icon={RefreshCw} onClick={refreshSystem}/>
    </div>
    <p className="scNote">Правила работают при открытом Viht. Доверие снимается при смене подключения или завершении процесса. Названия сетей не читаются.</p>
   </>,
   apps:<div className="scGroup"><Row onClick={openApps} label="Настроить маршруты" hint="Приложения, сайты, пресеты и избранное"/>{sw('bypassRussia','Российские сервисы напрямую','Домены и приложения Яндекса, включая Браузер и Кинопоиск',true,false)}</div>,
   notifications:<>
    <div className="scGroup">
     {sw('notifyConnected','Подключение',null,true,false)}
     {sw('notifyDisconnected','Отключение',null,true,false)}
     {sw('notifyLost','Потеря соединения',null,true,false)}
     {sw('restored','Восстановление соединения',null,true)}
     {sw('serverChange','Смена сервера',null,true)}
     {sw('notifyPayments','Подтверждение платежа',null,true,false)}
     {sw('notifyNews','Новости Viht',null,true,false)}
     {sw('updateNotice','Новые версии',null,true)}
     {sw('deviceNotice','Новое устройство','При росте числа занятых слотов',true)}
     {sw('bonusNotice','Бонусы за друзей','По новым операциям за друзей',true)}
     {sw('expiryNotice','Окончание подписки','При загрузке профиля',true)}
     {c.expiryNotice!==false&&pick('warnDays','Предупредить за',[[1,'День'],[3,'3 дня'],[7,'Неделю']],3)}
    </div>
    <div className="scGroup">
     {pick('duration','Уведомление в шапке',[[1800,'Коротко'],[3200,'Обычно'],[6000,'Дольше']],3200)}
     {sw('vibrate','Виброотклик',null)}
     {sw('quiet','Тихие часы','Скрывать обычные сообщения в шапке и звук')}
     {c.quiet&&<><TimeField label="С" value={c.quietStart??1320} change={v=>control('quietStart',v)}/><TimeField label="До" value={c.quietEnd??480} change={v=>control('quietEnd',v)}/></>}
    </div>
    <div className="scGroup">
     {cmd('channel','Уведомление VPN',vpnNotification?'Разрешено системой':'Отключено в Android',open('openVpnNotificationSettings'),Bell)}
     {sw('speedNotice','Скорость в шторке',null,true)}
     {sw('serverNotice','Сервер в шторке',null,true)}
    </div>
   </>,
   appearance:<>
    <div className="scGroup">
     {pick('language','Язык интерфейса',[['ru','Русский'],['en','English']],'ru',false)}
     <div className="scSwatches">{THEMES.map(th=><button type="button" key={th.id} aria-label={th.nameRu} aria-pressed={(settings.theme||'emerald')===th.id} style={{background:'linear-gradient(125deg,'+th.primaryColor+','+th.secondaryColor+')'}} onClick={()=>save('theme',th.id)}>{(settings.theme||'emerald')===th.id&&<Check size={18}/>}</button>)}</div>
     {pick('scene','Фон главной',[['winter','Зима'],['aurora','Сияние'],['space','Космос'],['plain','Классика']],'winter')}
     {sw('daylight','День и ночь','С 07:00 — сияние, с 19:00 — космос')}
     {pick('orb','Кнопка VPN',[['glass','Стекло'],['ring','Кольцо'],['sphere','Сфера'],['flat','Мини']],'glass')}
     <div className="scPreview"><WinterSky compact/><span><Power size={26}/></span></div>
     {pick('motion','Движение',[['off','Выкл'],['low','Минимум'],['full','Обычно'],['more','Ярко']],'full')}
     {(settings.performance==='eco'||['low','off'].includes(c.motion)||quiet)&&<small>Снег неподвижен в экономном режиме и при ограничении движения.</small>}<Range label="Снег" value={c.snow??2} max={3} change={v=>control('snow',v)} disabled={!!pending}/>
     <Range label="Размытие" value={c.blur??2} max={3} change={v=>control('blur',v)} disabled={!!pending}/>
    </div>
    <div className="scGroup">
      {sw('showRate','Скорость на главной',null,true)}
      {sw('showTimer','Время подключения',null,true)}
      {sw('showIp','IP на главной','При подключении — запрос через VPN к api64.ipify.org')}
      {sw('showPing','Пинг сервера','Каждые 30 секунд')}
      {sw('haptic','Тактильная отдача','При переключении и подключении',true)}
      {sw('sounds','Звуки VPN','При подключении и отключении')}
      {cmd('icon','Сменить значок','Зимний или классический · ярлык может переместиться',async()=>{await studio('icon',{winter:!c.winterIcon});await onUpdateSetting('control',{...c,winterIcon:!c.winterIcon});await refreshSystem()},Snowflake)}
    </div>
    <details className="scDetails"><summary>Студия оформления</summary><DesignStudio design={settings.design} lang={currentLang} onChange={v=>save('design',v)}/></details>
   </>,
   statistics:<><div className="scGroup"><History source={sys?.history||[]}/></div><div className="scGroup">
    {sw('record','Локальная история','Только на этом телефоне',true)}
    {cmd('stats','Очистить историю','Счётчики подписки сохранятся',async()=>{if(await confirm('Очистить статистику?','Записи сеансов будут удалены с телефона.','Очистить'))await action('stats')()},Trash2)}
   </div></>,
   privacy:<><div className="scGroup">
    {sw('lock','Защита входа','Биометрия или код блокировки Android')}
    {c.lock&&<>{pick('lockDelay','Блокировать после сворачивания',[[0,'Сразу'],[30,'30 сек'],[60,'1 мин'],[300,'5 мин']],30)}{cmd('lockNow','Заблокировать сейчас','Подтверждение Android',()=>studio('lock'),LockKeyhole)}</>}
    {sw('secure','Запрет снимков экрана','Также ограничивает запись экрана')}
    {sw('recent','Скрыть в недавних','До Android 13 также блокирует снимки экрана')}
    {sw('mask','Скрыть данные профиля','Имя, почта и данные аккаунтов')}
    {sw('sendDiagnostics','Отчёты о сбоях','Отправлять технические данные Crashlytics',false,false)}
   </div><div className="scGroup">
   {cmd('clean','Очистить локальную историю','Статистика, история выпусков и поиск. Вход сохранится.',async()=>{if(await confirm('Очистить историю?','Локальные записи будут удалены.','Очистить')){await action('stats')();localStorage.removeItem('viht-release-history');setReleaseHistory([]);search('')}},Trash2)}
   </div></>,
   android:<div className="scGroup">
    {cmd('widget','Виджет на рабочем столе','VPN и срок подписки',()=>studio('widget'),Blocks)}
    <Row label={tileAdded?'Плитка Viht добавлена':'Добавить в шторку'} hint={tileMessage||'Управление VPN одним нажатием'} disabled={addingTile||tileAdded} onClick={addTile} icon={Plus}/>
    {cmd('shortcut','Быстрые действия','Добавить команды в меню значка',()=>studio('shortcut',{on:true}),Zap,'Команды добавлены')}
    {cmd('removeShortcut','Убрать быстрые действия','Очистить команды Viht',()=>studio('shortcut',{on:false}),X,'Команды убраны')}
    {sw('boot','При включении телефона','Android может ограничивать автозапуск')}
    {cmd('permission','Разрешение VPN',flag('vpn','Android'),open('openVpnSettings'),Shield)}
    {cmd('notices','Системные уведомления',flag('notices','Android'),open('openNotificationSettings'),Bell)}
    {cmd('battery','Работа в фоне',flag('battery','Батарея','Без ограничений','Оптимизация включена'),open('openBatterySettings'),Battery)}
    {cmd('apps','Все разрешения','Системная карточка приложения',()=>studio('apps'),Smartphone)}
   </div>,

   diagnostics:<>
    <div className="scGroup">
     {cmd('probe','Интернет и DNS',probe?'DNS · '+probe.dnsMs+' мс   /   HTTPS '+probe.status+' · '+probe.ms+' мс':flag('online','Сеть','В сети','Нет подтверждения'),async()=>{setProbe(null);const r=await studio('probe');setProbe(r);await refreshSystem()},Activity)}
     {cmd('ping','Доступность серверов','Измерить задержку серверов подписки',measure,Wifi)}
     <Row label="Проверить VPN" hint="Туннель, маршруты и доступность" onClick={diagnostics} icon={Shield}/>
      {cmd('ip','Проверить внешний IP','Через VPN · api64.ipify.org',async()=>notify((await studio('ip')).ip,'info'),Wifi)}
     {sw('detailedLogs','Подробный журнал','Может содержать адреса и домены',false,false)}
     <Row label="Открыть журнал" hint="Фильтры и копирование" onClick={handleExportLog} disabled={logLoading} icon={FileText}/>
    </div>
    <div className="scGroup">
      {cmd('reset','Восстановить настройки','Оформление, подключение и оповещения. Список маршрутов, аккаунт и блокировка сохранятся.',async()=>{
       if(!await confirm('Вернуть стандартные настройки?','VPN может переподключиться. Текущие правила приложений и защита входа сохранятся.','Восстановить'))return;
       const defaults={autoConnect:false,autoReconnect:true,notifyConnected:true,notifyDisconnected:true,notifyLost:true,notifyNews:true,notifyUpdate:true,notifyPayments:true,language:'ru',theme:'emerald',design:{},smart:false,failover:false,performance:'balance',dnsServer:'',allowLan:true,dnsAdblock:true,bypassRussia:true,detailedLogs:false,control:Object.fromEntries(Object.entries(c).filter(([k])=>['secure','recent','lock','mask','lockDelay','record','winterIcon'].includes(k)))};
       for(const [k,v] of Object.entries(defaults))if(settings[k]!==v){const r=await onUpdateSetting(k,v);if(!r?.ok){await refreshSystem();return}}
       await studio('timer',{minutes:0});await refreshSystem();notify('Настройки восстановлены')
      },RefreshCw)}
    </div>
   </>,
   updates:<>
    <div className="scGroup scVersion">
      <Download size={27}/><h2>Viht {clientVersion}</h2>
      <p role="status">{({idle:'Установленная версия',checking:'Ищем обновления…','up-to-date':'Установлена актуальная версия',available:'Доступна '+updateInfo?.version,downloading:'Загружаем '+updateInfo?.version,ready:'Готово к установке',error:'Не удалось завершить действие'})[updateStatus]}</p>
      {updateError&&<p role="alert">{updateError}</p>}
      {updateStatus==='downloading'&&<>
        <progress value={+updateProgress.percent||0} max="100"/>
        <small>{Math.floor(+updateProgress.percent||0)}% · {updateProgress.downloadedMb} / {updateProgress.totalMb} МБ · {updateProgress.speedMb} МБ/с</small>
        {+updateProgress.speedMb>0&&<small>Осталось около {Math.max(1,Math.ceil((updateProgress.totalMb-updateProgress.downloadedMb)/updateProgress.speedMb))} с</small>}
      </>}
      {updateInfo&&updateStatus==='available'&&<button className="scMain" onClick={()=>handleDownloadUpdate(false)}>Скачать {updateInfo.sizeFormatted||''}</button>}
      {updateStatus==='ready'&&<button className="scMain" disabled={installingUpdate} onClick={handleApplyUpdateAndRestart}>Установить обновление</button>}
      {updateInfo&&['error','downloading'].includes(updateStatus)&&<><button className="scMain" onClick={()=>handleDownloadUpdate(true)}>Начать загрузку заново</button><button className="scMain" onClick={()=>external(updateInfo.downloadUrl)}>Скачать вручную</button></>}
      <button className="scMain" onClick={handleCheckUpdate} disabled={checkingUpdate||installingUpdate||updateStatus==='downloading'}>Проверить обновления</button>
    </div>
    <div className="scGroup">
      {sw('notifyUpdate','Автопроверка','Искать новые версии в фоне',true,false)}
      {sw('autoApk','Автозагрузка по Wi-Fi','При фоновой проверке. Установка только вручную.',false,true,settings.notifyUpdate===false)}
      {sw('beta','Бета-канал','Когда тестовой версии нет, используется стабильная')}
      {cmd('apk','Очистить скачанный APK',bytesText(sys?.apk||0),async()=>{if(updateStatus==='downloading')throw Error('Дождитесь загрузки');if(!await confirm('Удалить файл обновления?','Текущая версия останется установленной.','Удалить'))return;await action('apk')();setUpdateStatus(updateInfo?'available':'idle');notify('Файл удалён')},Trash2)}
    </div>
    <details className="scDetails"><summary>Последние изменения</summary>
     {releaseHistory.map(r=><div key={r.version}><strong>Viht {r.version}</strong>{r.changelog.map((line,i)=><p key={i}>{line}</p>)}</div>)}
     {!releaseHistory.length&&<p>История появится после проверки обновлений.</p>}
    </details>
   </>,
   advanced:<><div className="scGroup">
      {[['Версия',clientVersion],['Адаптер',engineInfo?.adapter||'Android VpnService'],['Движок',engineInfo?.engine||'—'],['HWID',hwid?hwid.slice(0,8)+'…'+hwid.slice(-5):'—']].map(([label,v])=><div className="scRow" key={label}><span>{label}</span><small>{v}</small></div>)}
    </div><div className="scGroup">
     <Row label="Справка" icon={ExternalLink} onClick={()=>external('https://help.anviht.ru/android')}/>
     <Row label="Поддержка" hint="@anviht" icon={ExternalLink} onClick={()=>external('https://t.me/anviht')}/>
     <Row label="Конфиденциальность" icon={ExternalLink} onClick={()=>external('https://help.anviht.ru/privacy')}/>
    </div></>
  };
  function external(url){return run('external',async()=>{const r=await window.electronAPI.openExternal(url);if(r?.ok===false)throw Error(r.error)})}
  const filtered=links.filter(([,label,,terms])=>(label+' '+terms).toLowerCase().includes(query.trim().toLowerCase()));
  const title=showLogModal?'Журнал':section?.[1]||'Настройки';
  if(bypassOpen)return <div ref={pageRef} className="fluent-page fluent-settings-page scBypass"><BypassEditor settings={settings} onUpdateSetting={onUpdateSetting} onBack={closeBypass}/></div>;
  return <div ref={pageRef} className="studioPage" style={{'--tone':section?.[4]||'#99efdc'}}>
    <header className="scHead">{(!home||showLogModal)&&<button aria-label="Назад" onClick={()=>showLogModal?setShowLogModal(false):nav('home')}><ArrowLeft size={20}/></button>}<h1>{title}</h1>
      {home&&<button className="scVer" onClick={()=>nav('updates')}>v{clientVersion}</button>}
    </header>
    <AnimatePresence mode="wait" initial={false}>
      <motion.div className="scStack" key={showLogModal?'journal':activeCategory} initial={{opacity:0,x:quiet?0:home?-14:15}} animate={{opacity:1,x:0}} exit={{opacity:0,x:quiet?0:home?-10:10}} transition={{duration:quiet?0:.15}}>
        {showLogModal?<><div className="scGroup">
          <Choices items={journalFilters} value={logFilter} change={v=>{setLogFilter(v);setLogCopied(false)}}/>
          <Row icon={Copy} label={logCopied?'Скопировано':'Копировать отчёт'} hint="Идентификаторы и адреса маскируются. Перед отправкой просмотрите текст." onClick={()=>run('copy',async()=>{const r=await window.electronAPI.copyText(report);if(r?.ok===false)throw Error(r.error);setLogCopied(true)})}/>
        </div><pre className="scReport">{report||'Нет записей'}</pre></>:home?<><label className="scSearch"><Search size={18}/><input type="search" value={query} onChange={e=>search(e.target.value)} placeholder="Найти настройку" aria-label="Поиск настроек"/></label>
        {!query&&<>
          <button type="button" className="scHero" onClick={()=>nav('connection')}>
            <Lights/><span className="scHalo"><Shield size={25}/></span>
            <span className="scText"><strong>{protectedNow?'VPN подключён':state==='connecting'?'Подключение…':'VPN отключён'}</strong>
            <small>{server?.name||'Viht VPN'}{Number.isFinite(server?.ping)?' · '+server.ping+' мс':''}</small></span><ChevronRight size={17}/>
          </button>{modesPanel}</>}
        {[filtered.slice(0,4),filtered.slice(4,8),filtered.slice(8)].filter(g=>g.length).map(g=><div key={g[0][0]} className="scGroup">{g.map(([key,label,Icon,hint,tone],i)=><motion.button type="button" className="scRow scLink" key={key} style={{'--tile':tone}} initial={quiet?false:{y:7,opacity:0}} animate={{y:0,opacity:1}} transition={{delay:i*.033}} onClick={()=>key==='apps'?openApps():nav(key)}>
          <span className="scGlyph"><Icon size={18}/></span><span className="scText"><strong>{label}</strong>{query&&<small>{hint}</small>}</span>
          {key==='updates'&&updateInfo&&<small>{updateInfo.version}</small>}<ChevronRight size={16}/>
        </motion.button>)}</div>)}
        {!filtered.length&&<p className="scNote">Ничего не найдено</p>}</>:sections[activeCategory]}
      </motion.div>
    </AnimatePresence>
    {confirmationSheet}
  </div>
}
export default React.memo(SettingsScreen);


