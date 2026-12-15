import {Lights,Tabs,PolarTitle} from './Polar';
import {useReducedMotion} from 'framer-motion';
import {KeyRound,ChevronRight,ReceiptText,Snowflake} from 'lucide-react';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  CreditCard,
  ExternalLink,
  Shield,
  RotateCcw,
  LogOut,
  Check,
  RefreshCw,
  Calendar,
  Clock,
  Send,
  Loader2,
  Copy,
  AlertTriangle,
} from 'lucide-react';
import SocialIcon from './SocialIcon';
import {useAndroidConfirmation} from './AndroidActionSheet';
import { reportAndroidPayment } from '../services/paymentTelemetry';
import { readLocalPayments, paymentRecordsEvent } from '../services/paymentTracking';
import { fetchPayments, fetchAppPaymentStatus, resetSubscriptionKeys } from '../services/api';
import { fixMojibake, t } from '../utils/i18n';
import { springs, buttonPress, cardPress } from '../utils/motion';

function ProfileScreen({ notify,
  user,
  hwid,
  token,
  onLogout,
  onSwitchProvider,
  lang = 'ru',
}) {
  const [confirm, confirmationSheet] = useAndroidConfirmation();
  const [activeTab, setActiveTab] = useState('accounts'); // 'accounts' | 'payments'

  // Payments data
  const accountId = String(user?.id || user?.telegram_id || user?.yandex_email || 'current');
  const [localPayments, setLocalPayments] = useState([]);
  const [resumingPayment, setResumingPayment] = useState(null);
  useEffect(() => {
    const refresh = () => setLocalPayments(readLocalPayments(accountId));
    refresh();
    window.addEventListener(paymentRecordsEvent,refresh);
    return () => window.removeEventListener(paymentRecordsEvent,refresh);
  },[accountId]);
  const [payments, setPayments] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsLoaded, setPaymentsLoaded] = useState(false);

  // Key reset state
  const [resettingKeys, setResettingKeys] = useState(false);
  const showToast=(message,isError=false)=>notify(message,isError?'error':'success');
  const paymentEpoch=useRef(0),paymentToken=useRef(token);paymentToken.current=token;
  const loadPayments = useCallback(async () => {
    if (!token) return;
    const epoch=++paymentEpoch.current;
    setPaymentsLoading(true);
    try {
      const res = await fetchPayments(token);
      if(epoch!==paymentEpoch.current||token!==paymentToken.current)return;
      if (res && res.ok) {
        setPayments(res.payments || []);
        setPaymentsLoaded(true);
      } else {
        showToast(res?.error || 'Не удалось загрузить историю платежей', true);
      }
    } catch (e) {
      showToast('Ошибка сети при загрузке платежей', true);
    } finally {
      if(epoch===paymentEpoch.current&&token===paymentToken.current)setPaymentsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (activeTab === 'payments' && !paymentsLoaded) {
      loadPayments();
    }
  }, [activeTab, paymentsLoaded, loadPayments]);

  useEffect(()=>{
    if(activeTab!=='payments')return;
    const refresh=event=>{if(!document.hidden&&(!event?.detail?.token||event.detail.token===token))void loadPayments()};
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);window.addEventListener('viht-account-updated',refresh);
    const off=window.electronAPI?.onAppResumed?.(refresh);
    return()=>{window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);window.removeEventListener('viht-account-updated',refresh);off?.()};
  },[activeTab,token,loadPayments]);
  const resumePayment = async payment => {
    setResumingPayment(payment.label);
    const info = {kind: payment.product, price: payment.price, days: payment.days};
    reportAndroidPayment(payment.attemptId, 'pay_pressed', info);
    try {
      const result = await fetchAppPaymentStatus(token,payment.label);
      if (!result.ok) throw Error(result.error || 'Не удалось проверить статус платежа.');
      if (result.data?.status !== 'pending') {
        window.dispatchEvent(new Event('focus'));
        showToast(result.data?.status === 'processing' ? 'Платёж получен. Ожидаем зачисление.' : 'Статус платежа изменился. Обновляем историю.');
        return;
      }
      const launch = await window.electronAPI?.openPayment?.(payment.paymentUrl,payment.label,payment.attemptId).catch(() => null);
      reportAndroidPayment(payment.attemptId, launch?.ok ? 'handoff_sent' : 'handoff_failed', launch?.ok ? info : {...info, reason: 'handoff_failed'});
      if (!launch?.ok) throw Error(launch?.error || 'Не удалось открыть оплату.');
    } catch (error) { showToast(error.message,true); }
    finally { setResumingPayment(null); }
  };

  const handleResetKeys = async () => {
    if (!await confirm('Сбросить ключи?', 'Текущие ссылки перестанут работать. На устройствах потребуется обновить подключение.', 'Сбросить ключи')) {
      return;
    }
    setResettingKeys(true);
    try {
      const res = await resetSubscriptionKeys(token);
      if (res && res.ok) {
        showToast('Ключи подписки успешно обновлены!');
      } else {
        showToast(res?.error || 'Не удалось сбросить ключи', true);
      }
    } catch (e) {
      showToast('Ошибка сети при сбросе ключей', true);
    } finally {
      setResettingKeys(false);
    }
  };

  const openCabinet = () => {
    const url = 'https://anviht.ru/lk';
    if (window.electronAPI?.openExternal) window.electronAPI.openExternal(url);
    else window.open(url, '_blank');
  };

  const formatSource = (src) => {
    switch (src) {
      case 'site': return 'ЮMoney / Сайт';
      case 'bot_grant': return 'Telegram Stars';
      case 'admin': return 'Администратор';
      case 'referral': return 'Бонус за друга';
      default: return src || 'Оплата онлайн';
    }
  };

  const formatSubTime = (u) => {
    if (!u) return '—';
    if (u.subscription_expires_at) {
      const diff = new Date(u.subscription_expires_at).getTime() - Date.now();
      if(Number.isFinite(diff)&&diff<=0)return 'Истекла';
      if(diff>0&&diff<3600000)return '< 1 ч.';
      if (diff > 0) {
        const totalHours = Math.floor(diff / (1000 * 60 * 60));
        const d = Math.floor(totalHours / 24);
        const h = totalHours % 24;
        return `${d} дн. ${h} ч.`;
      }
    }
    const d = u.subscription_days_left ?? 0;
    const h = u.subscription_hours_left ?? 0;
    return `${d} дн. ${h} ч.`;
  };

  const hasTelegram = Boolean(user?.telegram_id || (user?.authorizations || []).some(a => a.provider === 'telegram'));
  const hasVk = Boolean(user?.vk_ids?.length || (user?.authorizations || []).some(a => a.provider === 'vk'));
  const hasYandex = Boolean(user?.yandex_email || (user?.authorizations || []).some(a => a.provider === 'yandex'));

  const currentProvider = user?.auth_provider || user?.chosen_provider || (hasVk ? 'vk' : hasYandex ? 'yandex' : 'tg');

  const displayName=fixMojibake(user?.name||user?.first_name||user?.username||user?.email||'Мой профиль');
  const accounts=user?.authorizations?.length?user.authorizations:[{provider:currentProvider,identifier:user?.yandex_email||user?.email||user?.telegram_username||user?.phone||'Аккаунт Viht'}];
  const quiet=useReducedMotion(), en=lang==='en';
  const date=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleDateString(en?'en-GB':'ru-RU',{day:'numeric',month:'short',year:'numeric'}):'';
  const rub=value=>value!=null&&Number.isFinite(Number(value))?Number(value).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽':'—';
  const expires=date(user?.subscription_expires_at);
  const initials=displayName.trim().split(/\s+/).slice(0,2).map(str=>Array.from(str)[0]).join('').toUpperCase();
  const signOut=async()=>{if(await confirm('Выйти из аккаунта?', 'Подписка и остальные устройства сохранятся.', 'Выйти'))onLogout?.()};
  return <div className="polar plProfile">
    <PolarTitle>{en?'Profile':'Профиль'}</PolarTitle>
    <section className="plPass">
      <Lights/>
      <div className="plWho">
        <span className="plMonogram">{initials||<User/>}</span>
        <div className="plText"><small>VIHT ID</small><strong>{displayName}</strong>
          <span>{user?.email||user?.yandex_email||user?.telegram_username||user?.phone}</span>
        </div>
        <Snowflake size={20} className="plCrystal"/>
      </div>
      <div className="plRenew">
        <div className="plText"><strong>{formatSubTime(user)}</strong><span>{expires?'До '+expires:'Подписка Viht'}</span></div>
        <button type="button" onClick={()=>window.dispatchEvent(new Event('viht-open-tariffs'))}><CreditCard size={16}/>Продлить</button>
      </div>
    </section>
    <Tabs id="profile" active={activeTab} choose={setActiveTab} items={pTabs(en,accounts.length)}/>
    <AnimatePresence mode="wait" initial={false}>
      <motion.section key={activeTab} className="plRoster" initial={{opacity:0,x:quiet?0:activeTab==='payments'?14:-14}} animate={{opacity:1,x:0}} exit={{opacity:0}} transition={{duration:quiet?0:.18}}>
        {activeTab==='accounts'?<>
          {accounts.map((a,i)=>{
            const provider=a.provider==='telegram'?'tg':a.provider;
            return <div className="plAccount" key={provider+':'+i}>
              <SocialIcon type={provider} size={29}/>
              <div className="plText"><strong>{a.title||({yandex:'Яндекс ID',vk:'VK ID',tg:'Telegram'})[provider]||'Viht ID'}</strong>
                <span>{a.identifier||a.email||a.username||'Подключён'}</span>
              </div>
            </div>
          })}
          <button type="button" className="plWeb" onClick={openCabinet}>Управлять в кабинете <ExternalLink size={15}/></button>
        </>:<>
          <div className="plPaymentTitle">История операций<button type="button" aria-label="Обновить историю" onClick={loadPayments} disabled={paymentsLoading}><RefreshCw size={17} className={paymentsLoading?'spinning':''}/></button></div>
          {localPayments.map(payment=><div className="plRecord" key={payment.label}>
            <Clock size={17}/><div className="plText"><strong>{payment.product==='slots'?'Покупка слотов':'Продление подписки'}</strong>
            <span>{({expired:'Срок истёк',canceled:'Отменён или истёк',processing:'Ожидаем зачисление'})[payment.status]||'Ожидаем подтверждение'}</span></div>
            {['expired','canceled','processing'].includes(payment.status)?<b>{rub(payment.price)}</b>:<button type="button" disabled={resumingPayment!==null} onClick={()=>resumePayment(payment)}>{resumingPayment===payment.label?'Проверяем…':'Продолжить'}</button>}
          </div>)}
          {payments.map((payment,i)=><div className="plRecord" key={payment.id||i}>
            <ReceiptText size={17}/><div className="plText"><strong>{formatSource(payment.source||payment.provider)}</strong><span>{date(payment.created_at||payment.paid_at)}</span></div>
            <b>{rub(payment.amount_rub??payment.amount??payment.price)}</b>
          </div>)}
          {!payments.length&&!localPayments.length&&<div className="plEmpty">{paymentsLoading?<Loader2 className="spinning"/>:paymentsLoaded?'Платежей пока нет':'Не удалось получить историю'}</div>}
        </>}
      </motion.section>
    </AnimatePresence>
    <section className="plSafety">
      <button type="button" onClick={handleResetKeys} disabled={resettingKeys}><KeyRound size={18}/>{resettingKeys?'Сбрасываем…':'Сбросить ключи'}<ChevronRight size={16}/></button>
      <button type="button" onClick={signOut}><LogOut size={18}/>Выйти из аккаунта<ChevronRight size={16}/></button>
    </section>
    {confirmationSheet}
  </div>;
}
function pTabs(en,count){return [['accounts',en?'Accounts':'Аккаунты',count],['payments',en?'Payments':'Платежи']]}
export default React.memo(ProfileScreen);
