import React,{useEffect,useState} from 'react'
import {createPortal} from 'react-dom'
import {Shield,Globe,Tv,Bell,Palette,KeyRound,Download,ChevronRight,X,Check,Snowflake} from 'lucide-react'
import {THEMES} from '../utils/i18n'
import BypassEditor from './BypassEditor'

const api=window.electronAPI
function Row({title,sub,onClick,value,color}){
 const toggle=typeof value==='boolean'
 return <button className="tsRow" role={toggle?'switch':undefined} aria-checked={toggle?value:undefined} onClick={onClick}>
 {color&&<i style={{background:color}}/>}<span>{title}{sub&&<small>{sub}</small>}</span>
 {toggle?<i className="tsSwitch"/>:value||<ChevronRight/>}</button>
}
function useAccess(){
 const [a,set]=useState({})
 useEffect(()=>{
  let alive=true,timer
  async function refresh(){
   try{
    const r=await api.winkState()
    if(alive)set(r?.ok?r:{failed:true})
   }catch{if(alive)set({failed:true})}
  }
  function resume(){refresh();clearTimeout(timer);timer=setTimeout(refresh,1600)}
  resume()
  const off=api?.onAppResumed?.(resume)
  window.addEventListener('focus',resume)
  return ()=>{alive=false;off?.();clearTimeout(timer);window.removeEventListener('focus',resume)}
 },[])
 return a
}
function Access({wink=false}){
 const a=useAccess(),[error,set]=useState('')
 function item(title,sub,active,method,arg){
  return <Row title={title} sub={sub} value={active?<Check/>:null} onClick={async()=>{
   set('')
   try{const r=await api[method](arg);if(r?.ok===false)throw Error()}catch{set('Откройте раздел вручную в настройках Android TV')}
  }}/>
 }
 return <>
 {item('Пульт Wink',a.remote?'Служба работает':a.allowed?'Включён · ожидаем запуска службы':'Спецвозможности · активное окно и кнопки',a.remote,'winkSetup','remote')}
 {item('Плеер Wink','Доступ к уведомлениям для перемотки',a.media,'winkSetup','media')}
 {!wink&&item('Уведомления Viht','Статус VPN и новости',a.notifications,'openNotificationSettings')}
 {!wink&&item('Установка обновлений','Подтверждение APK через Android TV',a.install,'installPermission')}
 {item('О приложении',!a.remote?'Если пульт выключается, проверьте пункт «Разрешить ограниченные настройки» в меню ⋮':'Системные параметры Viht',false,'openBatterySettings')}
 <small role="status">{error||(a.failed?'Статус недоступен':a.installed===false?'Wink не найден на ТВ':wink?'Перемотка доступна в поддерживаемых записях Wink.':'Галочка означает, что доступ уже активен.')}</small></>
}
export function WelcomeAccess(){
 const [open,set]=useState(()=>!localStorage.getItem('tv-access-1'))
 useEffect(()=>{if(open)document.querySelector('.tsWelcome .tsRow')?.focus()},[open])
 if(!open)return null
 return createPortal(<div className="tvShade"><section className="tvUpdate tsWelcome" role="dialog" aria-modal="true" aria-label="Доступы Viht">
 <header><KeyRound/>Настройка Viht TV<button className="fluent-modal-close tsClose" onClick={()=>{localStorage.setItem('tv-access-1','1');set(false)}}>Готово</button></header>
 <Access/></section></div>,document.body)
}
const sections=[['VPN','VPN',Shield],['Сеть','Network',Globe],['Wink','Wink',Tv],['Оповещения','Alerts',Bell],['Оформление','Appearance',Palette],['Доступы','Permissions',KeyRound],['Обновления','Updates',Download]]
export default function SettingsScreen({logout,settings:s,onUpdateSetting:update,clientVersion,hwid,initialCategory}){
 const en=s.language==='en',l=(ru,eng)=>en?eng:ru
 const [tab,go]=useState(initialCategory==='advanced'?6:0),[engine,set]=useState({}),[pages,show]=useState([]),[page,flip]=useState(0)
 useEffect(()=>{if(initialCategory==='advanced')go(6)},[initialCategory])
 useEffect(()=>{api?.getVpnEngineInfo?.().then(set).catch(()=>{})},[])
 const toggle=(key,title,sub)=>{
  const checked=key==='autoConnect'?!!s[key]:s[key]!==false
  return <Row title={title} sub={sub} value={checked} onClick={()=>update(key,!checked)}/>
 }
 function read(text){flip(0);show((text||'Нет записей').replace(/\s+/g,' ').match(/[\s\S]{1,260}/g))}
 const [ru,eng,Icon]=sections[tab]

 const manual=(s.bypassRules?.apps||s.excludedApps||[]).includes('ru.rt.video.app.tv')
 return <div className="tvStudio">
 <div className="tsRail">{sections.map(([r,e,I],i)=><button key={r} className={'tsNav '+(tab===i?'active':'')} aria-pressed={tab===i} onClick={()=>go(i)}><I/>{l(r,e)}</button>)}</div>
 <div className="tsPanel"><header><Icon/>{l(ru,eng)}<small>Viht TV · {clientVersion}</small></header>
 <div className={'tsContent tsPage'+tab} key={tab}>
 {tab===0&&<>
 {toggle('autoConnect',l('Автоподключение','Auto-connect'),l('При запуске Viht','When Viht starts'))}
 {toggle('autoReconnect',l('Восстановление связи','Reconnect'),l('При обрыве VPN','After connection loss'))}
 <Row title={l('Системный VPN','System VPN')} sub={engine?.engine} onClick={()=>api.openVpnSettings()}/>
 <Row title={l('Диагностика','Diagnostics')} sub={engine?.adapter} onClick={async()=>{try{read('ID '+(hwid||'—')+' · '+await api.exportDebugLog())}catch{read('Журнал недоступен')}}}/>
 </>}
 {tab===1&&<>
 {toggle('allowLan',l('Локальная сеть','Local network'),l('Доступ к устройствам дома','Access home devices'))}
 {toggle('dnsAdblock',l('Фильтр DNS','DNS filter'),l('Блокировка рекламных доменов','Block ad domains'))}
 <BypassEditor settings={s} onUpdateSetting={update}/></>}
 {tab===2&&<>
 {toggle('winkDirect','Wink без VPN',!s.winkDirect&&manual?'Также выбран в исключениях':'Напрямую через провайдера')}
 {toggle('winkSeek','Перемотка','← → 30 секунд · удержание 1 с — 5 минут')}
 <Access wink/></>}
 {tab===3&&<>
 {toggle('notifyConnected',l('Подключение','Connected'))}{toggle('notifyDisconnected',l('Отключение','Disconnected'))}
 {toggle('notifyLost',l('Потеря связи','Connection lost'))}{toggle('notifyNews',l('Новости','News'))}
 {toggle('notifyUpdate',l('Обновления','Updates'))}
 <Row title={l('Канал VPN','VPN channel')} onClick={()=>api.openVpnNotificationSettings()}/></>}
 {tab===4&&<>
 <Row title="Русский" value={!en?<Check/>:null} onClick={()=>update('language','ru')}/><Row title="English" value={en?<Check/>:null} onClick={()=>update('language','en')}/>
 {THEMES.map(t=><Row key={t.id} title={l(t.nameRu,t.nameEn)} color={t.primaryColor} value={t.id===(s.theme||'emerald')?<Check/>:null} onClick={()=>update('theme',t.id)}/>)}</>}
 {tab===5&&<Access/>}
 {tab===6&&<>
 <div className="tsVersion"><Snowflake/>Viht TV {clientVersion}</div>
 <button className="tsPrimary" onClick={()=>window.dispatchEvent(new Event('viht-show-update'))}><Download/>{l('Проверить обновления','Check for updates')}</button>
 <Row title={l('История версий','Version history')} onClick={()=>{try{read(JSON.parse(localStorage.getItem('viht-release-history')||'[]').map(r=>r.version+' · '+r.changelog.join(' ')).join(' • '))}catch{read('')}}}/>
 <Row title={l('Выйти из аккаунта','Sign out')} onClick={()=>{if(window.confirm('Выйти из аккаунта Viht?'))logout()}}/>
 </>}
 </div></div>
 {pages.length>0&&createPortal(<div className="tvShade"><section className="tvUpdate" role="dialog" aria-modal="true"><header>{page+1} / {pages.length}<button className="fluent-modal-close tsClose" onClick={()=>show([])}><X/></button></header>
 <p className="tsText">{pages[page]}</p><header><button disabled={!page} onClick={()=>flip(page-1)}>← Назад</button><button disabled={page===pages.length-1} onClick={()=>flip(page+1)}>Далее →</button></header></section></div>,document.body)}
 </div>
}
