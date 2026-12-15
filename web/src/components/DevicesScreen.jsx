import {Lights,Counter,Tabs,PolarTitle} from './Polar';
import {useReducedMotion} from 'framer-motion';

import {Snowflake,Pause,Play,Pencil,Unlink,ChevronDown} from 'lucide-react';
import './DevicesCompact.css';
import './DevicesLight.css';
import {DeviceRate} from './DeviceRate';
import {OwnerInvite} from './SubscriptionInvite';
import {AndroidActionSheet, useAndroidConfirmation} from './AndroidActionSheet';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Smartphone,
  Laptop,
  Monitor,
  Apple,
  RefreshCw,
  Check,
  X,
  PlusCircle,
  ExternalLink,
  Shield,
  AlertCircle,
  Loader2,
  Ellipsis,
} from 'lucide-react';
import { fetchActiveDevices, deviceAction } from '../services/api';
import { slotUsage, deviceState, deviceAppLabel, devicePresenceText } from '../services/devices';
import vihtLogo from '../assets/viht-logo.png';
import { t, fixMojibake } from '../utils/i18n';
import { springs, buttonPress } from '../utils/motion';

const deviceSnapshots=new Map(),deviceRequests=new Map();
export function prefetchDevices(token,hwid){
 if(!token)return Promise.resolve(null);const key=token+':'+hwid;if(deviceRequests.has(key))return deviceRequests.get(key);
 const request=fetchActiveDevices(token,hwid).then(result=>{if(result?.ok){deviceSnapshots.set(token,{devices:result.devices||[],limits:result.limits});if(deviceSnapshots.size>8)deviceSnapshots.delete(deviceSnapshots.keys().next().value);}return result;}).finally(()=>deviceRequests.delete(key));deviceRequests.set(key,request);return request;
}
function maskHwid(value) {
  const text = String(value || '').trim();
  return text.length > 8 ? text.slice(0, 4) + '…' + text.slice(-4) : text ? '••••' : 'ID неизвестен';
}

function DevicesScreen({ notify, token, hwid, limits: propLimits, lang = 'ru', onBindingChanged }) {
  const [confirm, confirmationSheet] = useAndroidConfirmation();
  const [actions, setActions] = useState(null);
  const [devices, setDevices] = useState(() => deviceSnapshots.get(token)?.devices || []);
  const [limits, setLimits] = useState(() => deviceSnapshots.get(token)?.limits || propLimits || { total_slots: 0, active_count: 0, slot_price: 0 });
  const [loading, setLoading] = useState(() => !deviceSnapshots.has(token));
  const [observedAt, setObservedAt] = useState(Date.now);
  const [unidentified, setUnidentified] = useState([]);
  const [bindingDevice, setBindingDevice] = useState(null);
  const [bindingTarget, setBindingTarget] = useState('');
  const [bindingBusy, setBindingBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all' | 'online' | 'offline'

  // Renaming state
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');
  const [renameLoading, setRenameLoading] = useState(false);

  const showToast = (message,isError=false) => notify(message,isError?'error':'success');
  const responseEpoch = useRef(0);
  const pendingActions = useRef(new Set());
  const [busyDevices, setBusyDevices] = useState(new Set());
  const devicesCountRef = useRef(devices.length);
  devicesCountRef.current = devices.length;

  const loadDevices = useCallback(async (silent = false) => {
    if (!token || pendingActions.current.size) return;
    const epoch = ++responseEpoch.current;
    if (!silent && devicesCountRef.current === 0) setLoading(true);
    else if (!silent) setRefreshing(true);

    try {
      const res = await prefetchDevices(token, hwid);
      if (epoch !== responseEpoch.current) return;
      if (res && res.ok) {
        const devList = res.devices || [];
        setObservedAt(Date.now());
        deviceSnapshots.set(token,{devices:devList,limits:res.limits});if(deviceSnapshots.size>8)deviceSnapshots.delete(deviceSnapshots.keys().next().value);
        setDevices(previous=>JSON.stringify(previous)===JSON.stringify(devList)?previous:devList);
        setUnidentified(res.unidentified_devices || []);

        if (res.limits) setLimits(res.limits);
      } else {
        if (!silent) showToast(res?.error || 'Не удалось загрузить устройства', true);
      }
    } catch (err) {
      console.error('Failed to load devices:', err);
      if (epoch === responseEpoch.current && !silent) showToast('Ошибка сети при загрузке устройств', true);
    } finally {
      if (epoch === responseEpoch.current) { setLoading(false); setRefreshing(false); }
    }
  }, [token, hwid]);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let timer;
    const poll = async (initial = false) => {
      if (disposed || inFlight) return;
      inFlight = true;
      try { if (document.visibilityState !== 'hidden' && !window.__vihtUiBackground) await loadDevices(!initial); }
      finally {
        inFlight = false;
        if (!disposed) { clearTimeout(timer); timer = setTimeout(() => poll(), 5000); }
      }
    };
    poll(true);
    const resume = () => { if (document.visibilityState === 'visible' && !window.__vihtUiBackground) { clearTimeout(timer); poll(); } };
    document.addEventListener('visibilitychange', resume);
    return () => { disposed = true; responseEpoch.current += 1; clearTimeout(timer); document.removeEventListener('visibilitychange', resume); };
  }, [loadDevices]);

  const linkToPhone = async () => {
    if (!bindingDevice || !bindingTarget) return;
    setBindingBusy(true);
    try {
      const result=await deviceAction(token,{command:'link',device_id:bindingDevice.device_id||bindingDevice.id,target_device_id:bindingTarget});
      if (!result?.ok) throw new Error(result?.error||'Не удалось привязать приложения');
      setBindingDevice(null); await loadDevices(true); showToast('Приложения привязаны к одному телефону. Занят один слот.');
    } catch(error) { showToast(error.message,true); }
    finally { setBindingBusy(false); }
  };
  const bindCurrentDevice = async device => {
    if (!await confirm('Объединить приложения', `Подтвердите: сейчас Viht открыт на устройстве «${device.custom_name||device.device_model}». Его VPN-приложения должны занимать один слот.`)) return;
    const result=await deviceAction(token,{command:'bind-current',device_id:device.binding_device_id||device.device_id||device.id});
    if (!result?.ok) { showToast(result?.error||'Не удалось привязать Viht',true); return; }
    await loadDevices(true); onBindingChanged?.(); showToast('Viht привязан к этому устройству. Дополнительный слот не занят.');
  };
  const createBindingLink = async device => {
    try {
      const result=await deviceAction(token,{command:'pair',device_id:device.binding_device_id||device.device_id||device.id});
      if (!result?.ok) throw new Error(result?.error||'Не удалось создать ссылку');
      if (window.electronAPI?.copyText) { const copied=await window.electronAPI.copyText(result.binding_url); if (!copied?.ok) throw new Error(copied?.error||'Не удалось скопировать ссылку'); }
      else await navigator.clipboard.writeText(result.binding_url);
      showToast('Ссылка скопирована. Импортируйте её в другое VPN-приложение на этом телефоне в течение 10 минут.');
    } catch(error) { showToast(error.message,true); }
  };
  const separateClient = async client => {
    if (!await confirm('Занять отдельный слот', 'Считать этот клиент отдельным телефоном? Потребуется отдельный свободный слот.')) return;
    const result=await deviceAction(token,{command:'unlink',device_id:client.device_id||client.id});
    if (!result?.ok) showToast(result?.error||'Не удалось отделить клиент',true);
    await loadDevices(true);
  };

  useEffect(()=>{
    const refresh=event=>{if(!document.hidden&&!window.__vihtUiBackground&&(!event?.detail?.token||event.detail.token===token))void loadDevices(true)};
    for(const event of ['focus','online','viht-account-updated','viht-devices-refresh'])window.addEventListener(event,refresh);
    const off=window.electronAPI?.onAppResumed?.(refresh);
    return()=>{for(const event of ['focus','online','viht-account-updated','viht-devices-refresh'])window.removeEventListener(event,refresh);off?.()};
  },[token,loadDevices]);
  // Rename handler
  const handleStartRename = (device) => {
    setEditingId(device.physical_device_id || device.id || device.device_id || device.hwid);
    setEditingName(device.custom_name || device.device_model || device.name || '');
  };

  const handleSaveRename = async (device) => {
    if (!token || !device) return;
    const trimmed = editingName.trim();
    setRenameLoading(true);

    // Optimistic UI update
    setDevices((prev) =>
      prev.map((d) =>
        (d.id === device.id || (d.hwid && d.hwid === device.hwid))
          ? { ...d, custom_name: trimmed || null }
          : d
      )
    );

    try {
      const res = await deviceAction(token, {
        command: 'rename',
        device_id: device.device_id || device.id,
        hwid: device.hwid || null,
        device_model: device.raw_model || device.device_model || null,
        custom_name: trimmed,
      });

      if (res && res.ok) {
        showToast(trimmed ? `Имя устройства обновлено: «${trimmed}»` : 'Название сброшено');
        setEditingId(null);
      } else {
        showToast(res?.error || 'Не удалось сохранить имя', true);
        loadDevices(true);
      }
    } catch (e) {
      showToast('Ошибка сети при сохранении имени', true);
      loadDevices(true);
    } finally {
      setRenameLoading(false);
    }
  };

  const performDeviceAction = async (device, action) => {
    const id = device.physical_device_id || device.id || device.device_id || device.hwid;
    if (pendingActions.current.has(id)) return;
    pendingActions.current.add(id);
    responseEpoch.current += 1;
    setBusyDevices(new Set(pendingActions.current));
    try { await action(); }
    finally {
      pendingActions.current.delete(id);
      setBusyDevices(new Set(pendingActions.current));
      await loadDevices(true);
    }
  };

  // Toggle enable/disable
  const handleToggleDevice = async (device) => {
    if (!token || !device) return;
    const newDisabled = !device.disabled;
    const command = newDisabled ? 'disable' : 'enable';

    // Optimistic UI update
    setDevices((prev) =>
      prev.map((d) =>
        (d.id === device.id || (d.hwid && d.hwid === device.hwid))
          ? { ...d, disabled: newDisabled, online: false, online_known: newDisabled }
          : d
      )
    );

    try {
      const res = await deviceAction(token, {
        command,
        device_id: device.device_id || device.id,
        hwid: device.hwid || null,
      });

      if (res && res.ok) {
        showToast(newDisabled ? 'Устройство временно отключено' : 'Устройство снова активно');
        loadDevices(true);
      } else {
        showToast(res?.error || 'Не удалось изменить состояние', true);
        loadDevices(true);
      }
    } catch (e) {
      showToast('Ошибка сети', true);
      loadDevices(true);
    }
  };

  // Delete / revoke device with shrink animation
  const handleDeleteDevice = async (device) => {
    const devName = device.custom_name || device.device_model || 'устройство';
    if (!await confirm('Отвязать устройство', `Отвязать «${devName}» от подписки${device.client_count > 1 ? ` вместе со всеми ${device.client_count} VPN-приложениями` : ''}?`)) {
      return;
    }

    // Optimistic UI update (triggers Framer Motion exit animation)
    setDevices((prev) => prev.filter((d) => !(d.id === device.id || (d.hwid && d.hwid === device.hwid))));

    try {
      const res = await deviceAction(token, {
        command: 'delete',
        device_id: device.device_id || device.id,
        hwid: device.hwid || null,
      });

      if (res && res.ok) {
        showToast(`Устройство «${devName}» отвязано`);
        loadDevices(true);
      } else {
        showToast(res?.error || 'Не удалось удалить устройство', true);
        loadDevices(true);
      }
    } catch (e) {
      showToast('Ошибка сети', true);
      loadDevices(true);
    }
  };

  const getDeviceIcon = (platform, model = '') => {
    const p = (platform || '').toLowerCase();
    const m = (model || '').toLowerCase();
    if (p === 'windows' || m.includes('pc') || m.includes('windows')) return <Monitor size={18} />;
    if (p === 'ios' || p === 'macos' || m.includes('iphone') || m.includes('mac')) return <Apple size={18} />;
    if (p === 'android' || m.includes('android')) return <Smartphone size={18} />;
    return <Laptop size={18} />;
  };

  const filteredDevices = devices.filter((d) => {
    if (filter === 'online') return deviceState(d) === 'online';
    if (filter === 'offline') return deviceState(d) === 'offline';
    if (filter === 'unknown') return deviceState(d) === 'unknown';
    return true;
  });

  const isCurrentDevice = (d) => {
    if (d.is_current) return true;
    const curHwid = hwid || (typeof localStorage !== 'undefined' ? localStorage.getItem('viht_client_hwid') : null);
    if (curHwid && d.hwid && String(d.hwid).trim().toLowerCase() === String(curHwid).trim().toLowerCase()) {
      return true;
    }
    return false;
  };

  const en=lang==='en', quiet=useReducedMotion();
  const usage=slotUsage(devices,limits);
  const online=devices.filter(item=>deviceState(item)==='online').length;
  const items=[['all',en?'All':'Все',devices.length],['online',en?'Online':'В сети',online],['offline',en?'Offline':'Не в сети'],['unknown',en?'No signal':'Нет связи']];
  const idOf=d=>d.physical_device_id||d.id||d.device_id||d.hwid;
  const nameOf=d=>fixMojibake(d.custom_name||d.device_model||d.name||t('device_fallback_name',lang));
  const openAddSlot=()=>window.dispatchEvent(new CustomEvent('viht-open-tariffs',{detail:{product:'slots'}}));
  return <div className="polar plDevices">
    <PolarTitle busy={refreshing||loading} refresh={()=>loadDevices(false)}>{en?'Devices':'Устройства'}</PolarTitle>
    <section className="plHub">
      <Lights/>
      <div className="plCapacity">
        <div className="plDial">
          <svg viewBox="0 0 90 90" aria-hidden="true"><circle cx="45" cy="45" r="39"/>
            <motion.circle cx="45" cy="45" r="39" initial={{pathLength:quiet?usage.percent/100:0}} animate={{pathLength:usage.percent/100}} transition={{duration:quiet?0:.75,ease:'easeOut'}}/>
          </svg>
          <strong><Counter value={usage.used}/><small> / {usage.total??'—'}</small></strong>
          <span>{en?'Slots':'Слоты'}</span>
        </div>
        <div className="plText">
          <strong className="plLive"><i/><Counter value={online}/>{en?'online':'в сети'}</strong>
          <span>{usage.total==null?(en?'Limit unavailable':'Лимит неизвестен'):usage.used>usage.total?'Сверх лимита · '+(usage.used-usage.total):(en?'Free slots · ':'Свободно слотов · ')+(usage.total-usage.used)}</span>
        </div>
        <Snowflake size={27} className="plCrystal"/>
      </div>
      <div className="plHubActions"><OwnerInvite compact onAdded={()=>loadDevices(true)}/>
        <button type="button" onClick={openAddSlot}><PlusCircle size={16}/>{en?'Buy slot':'Купить слот'}</button>
      </div>
    </section>
    <Tabs id="devices" items={items} active={filter} choose={setFilter}/>
    <div className="plRoster">
      {loading?<div className="plEmpty"><Loader2 className="spinning"/>{t('devices_loading',lang)}</div>:
       !filteredDevices.length?<div className="plEmpty"><Smartphone/>{filter==='all'?t('devices_empty_title',lang):<button onClick={()=>setFilter('all')}>{en?'Show all':'Показать все устройства'}</button>}</div>:
       filteredDevices.map((d,index)=>{
         const id=idOf(d), current=isCurrentDevice(d), state=deviceState(d), busy=busyDevices.has(id), editing=editingId===id;
         return <motion.article key={id} className={'plUnit '+(d.disabled?'paused':state)} initial={quiet?false:{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{duration:.23,delay:Math.min(index,5)*.035}}>
           {editing?<form className="plRename" onSubmit={e=>{e.preventDefault();performDeviceAction(d,()=>handleSaveRename(d))}}>
             <input autoFocus aria-label="Название устройства" maxLength={32} placeholder={t('device_placeholder_name',lang)} value={editingName} onChange={e=>setEditingName(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setEditingId(null)}}/>
             <button aria-label="Сохранить" disabled={renameLoading||busy}><Check size={18}/></button>
             <button type="button" aria-label="Отмена" onClick={()=>setEditingId(null)}><X size={18}/></button>
           </form>:<>
             <button className="plDeviceBtn" disabled={busy} type="button" onClick={()=>setActions(d)} aria-label={'Действия · '+nameOf(d)}>
               <span className="plIcon">{getDeviceIcon(d.platform,d.device_model||'')}<i/></span>
               <span className="plText">
                 <strong>{nameOf(d)}</strong>
                 <span>{current&&(en?'This device · ':'Это устройство · ')}{deviceAppLabel(d)}</span>
                 <small>{d.disabled?(en?'Paused':'Доступ приостановлен'):devicePresenceText(d,lang,observedAt)}</small>
               </span>
               {busy?<Loader2 size={18} className="spinning"/>:<Ellipsis size={21}/>}
             </button>
             {state==='online'&&<div className="plRate"><DeviceRate device={d} current={current} observedAt={observedAt}/></div>}
           </>}
         </motion.article>
       })}
    </div>
    <details className="plHint"><summary>Статусы и скорость <ChevronDown size={16}/></summary>
      «В сети» означает активное VPN-соединение. Если приложение не передаёт статус, показываем последнюю известную активность. Скорость поступает с каждого устройства.
    </details>
      {unidentified.length > 0 && <div className="fluent-card" style={{padding:12,fontSize:12,color:'var(--text-secondary)'}}>Старые клиенты без идентификатора: {unidentified.length}. Слоты не занимают; определить физическое устройство для них нельзя.</div>}
      {bindingDevice && <div style={{position:'fixed',inset:0,zIndex:2000,display:'flex',alignItems:'center',justifyContent:'center',padding:16,background:'rgba(0,0,0,.6)'}} onClick={()=>!bindingBusy&&setBindingDevice(null)}><div className="fluent-card" role="dialog" aria-modal="true" aria-label="Привязка к устройству" style={{padding:18,display:'grid',gap:14,width:'100%',maxWidth:480}} onClick={event=>event.stopPropagation()}>
        <strong>Это то же физическое устройство</strong>
        <span style={{fontSize:13}}>Подтвердите, что приложения «{bindingDevice.custom_name||bindingDevice.device_model}» используются на выбранном ниже устройстве. Они займут один слот.</span>
        <select aria-label="Устройство" value={bindingTarget} onChange={event=>setBindingTarget(event.target.value)} style={{padding:12,borderRadius:12,background:'#101b29',color:'white'}}>
          <option value="">Выберите устройство</option>
          {devices.filter(d=>(d.physical_device_id||d.id)!==(bindingDevice.physical_device_id||bindingDevice.id)&&d.hwid).map(d=><option key={d.id} value={d.device_id||d.id}>{d.is_current?'Это устройство · ':''}{d.custom_name||d.device_model} · {d.app_name} · {d.hwid_short}</option>)}
        </select>
        <div style={{display:'flex',gap:10}}><button className="btn btn--primary" disabled={!bindingTarget||bindingBusy} onClick={linkToPhone}>{bindingBusy?'Привязка…':'Подтвердить'}</button><button className="btn btn--secondary" disabled={bindingBusy} onClick={()=>setBindingDevice(null)}>Отмена</button></div>
      </div></div>}

      {actions && <AndroidActionSheet title={actions.custom_name || actions.device_model || 'Действия с устройством'} onClose={()=>setActions(null)}>
        <div className="snowDetails plDetails"><strong>{deviceAppLabel(actions)}</strong><span>{actions.device_model}</span><code>{maskHwid(actions.hwid || actions.hwid_short)}</code></div>
        <div className="viht-sheet-list snowActions plOptions">
          <button type="button" onClick={()=>{handleStartRename(actions);setActions(null);}}><Pencil size={17}/> Переименовать</button>
          <button type="button" onClick={()=>{
            const device = actions;
            setActions(null);
            performDeviceAction(device, ()=>handleToggleDevice(device));
          }}><span>{actions.disabled?<Play size={17}/>:<Pause size={17}/>}</span>{actions.disabled ? 'Включить доступ' : 'Приостановить доступ'}</button>
          <button type="button" onClick={()=>{
            const device = actions;
            setActions(null);
            performDeviceAction(device, ()=>handleDeleteDevice(device));
          }}><Unlink size={17}/> Отвязать от подписки</button>
        </div>
        <div className="viht-sheet-actions"><button type="button" onClick={()=>setActions(null)}>Закрыть</button></div>
      </AndroidActionSheet>}
      {confirmationSheet}
  </div>;
}
export default React.memo(DevicesScreen);
