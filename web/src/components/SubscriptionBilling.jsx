import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, Loader2, CreditCard } from 'lucide-react';
import { fetchAppTariffs, createAppCheckout, fetchAppPaymentStatus } from '../services/api';
import { reportAndroidPayment } from '../services/paymentTelemetry';
import './SubscriptionBilling.css';
import { normalizePayment, paymentPollDelay, archivePayment, paymentStorageKey, paymentRecordsEvent } from '../services/paymentTracking';

export default function SubscriptionBilling({ token, accountId, profileEmail = "", onPaid, renewTrigger, onRenewHandled, product = 'subscription' }) {
  const [email, setEmail] = useState(profileEmail);
  const [emailStep, setEmailStep] = useState(false);
  const isSlots = product === 'slots';
  const storageKey = paymentStorageKey(accountId, product);
  const [slotCount, setSlotCount] = useState(1);
  const [slotPrice, setSlotPrice] = useState(null);
  const [slotMax, setSlotMax] = useState(20);
  const [open, setOpen] = useState(false);
  const [tariffs, setTariffs] = useState([]);
  const [selected, setSelected] = useState(30);
  const [order, setOrder] = useState(() => {
    try { return normalizePayment(JSON.parse(localStorage.getItem(storageKey))); }
    catch { return null; }
  });
  const [history,setHistory]=useState(()=>{try{return (JSON.parse(localStorage.getItem(storageKey+':history'))||[]).map(item=>normalizePayment(item)).filter(Boolean)}catch{return []}});
  const [checkingPayment,setCheckingPayment]=useState(false);
  const [trackingPaused,setTrackingPaused]=useState(()=>paymentPollDelay(order)===null);
  const manualCheck=useRef(null);
  const historyRef=useRef(history);historyRef.current=history;
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [paid, setPaid] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const inFlight = useRef(false);
  const payLock = useRef(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  const dialog = useRef(null);
  const trigger = useRef(null);
  const funnel = useRef(null);
  const appointment = (forceNew = false) => {
    if (funnel.current) return funnel.current;
    let previous;
    try { previous = JSON.parse(localStorage.getItem(storageKey + ':draft')); } catch {}
    funnel.current = {id: (!forceNew && (order?.attemptId || previous?.attemptId)) || crypto.randomUUID(), selected: false};
    reportAndroidPayment(funnel.current.id, 'opened', {kind: product});
    return funnel.current;
  };
  const emitPhase = (stage, meta = {}, attempt = funnel.current?.id) => reportAndroidPayment(attempt, stage, {kind: product, ...meta});
  const close = () => {
    if (funnel.current) emitPhase('closed');
    funnel.current = null;
    setOpen(false);
  };
  const selectTariff = (item) => { setSelected(item.days); appointment().selected = true; emitPhase('tariff_selected', item); };
  const selectSlots = (n) => { setSlotCount(n); appointment().selected = true; emitPhase('tariff_selected', {price: n * slotPrice}); };

  useLayoutEffect(() => {
    if (!renewTrigger) return;
    appointment();
    trigger.current = renewTrigger;
    setPaid(false);
    setEmail(profileEmail);
    setEmailStep(false);
    setOpen(true);
    onRenewHandled();
  }, [renewTrigger, onRenewHandled, profileEmail]);

  useEffect(() => {
    const show = event => { if ((event.detail?.product || 'subscription') !== product) return; appointment(); trigger.current = document.activeElement; setPaid(false); setEmail(profileEmail); setEmailStep(false); setOpen(true); };
    window.addEventListener('viht-open-tariffs', show);
    return () => window.removeEventListener('viht-open-tariffs', show);
  }, [product, profileEmail, order?.attemptId, storageKey]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setTariffs([]); setSlotPrice(null); setError('');
    fetchAppTariffs(token).then(result => {
      if (!active) return;
      if (!result.ok || (!isSlots && (!Array.isArray(result.data?.tariffs) || !result.data.tariffs.length))) throw Error(result.error || 'Не удалось загрузить тарифы');
      setTariffs(Array.isArray(result.data?.tariffs)?result.data.tariffs:[]);
      if (isSlots && (!Number.isFinite(result.data.slotPrice) || result.data.slotPrice <= 0)) throw Error('Не удалось получить стоимость слота');
      setSlotPrice(result.data.slotPrice); setSlotMax(result.data.maxSlotPurchase || 20);
    }).catch(e => { if (active) { setError(e.message); emitPhase('checkout_failed', {reason: 'tariffs_failed'}); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, token, loadAttempt, isSlots]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    const keyboard = event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const items = [...dialog.current.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled)')];
        if (!items.length) return;
        if (event.shiftKey && (document.activeElement === items[0] || document.activeElement === dialog.current)) { event.preventDefault(); items.at(-1).focus(); }
        else if (!event.shiftKey && (document.activeElement === items.at(-1) || document.activeElement === dialog.current)) { event.preventDefault(); items[0].focus(); }
      }
    };
    const nativeBack=event=>{event.preventDefault();close();};
    window.addEventListener('viht-back',nativeBack);
    document.addEventListener('keydown', keyboard);
    return () => { window.removeEventListener('viht-back',nativeBack); document.body.style.overflow = previous; document.removeEventListener('keydown', keyboard); trigger.current?.focus?.(); };
  }, [open]);
  useEffect(() => {
    if(order)localStorage.setItem(storageKey,JSON.stringify(order));
    window.dispatchEvent(new Event(paymentRecordsEvent));
    let active=true,timer;
    const saveHistory=items=>{historyRef.current=items;localStorage.setItem(storageKey+':history',JSON.stringify(items));setHistory(items);window.dispatchEvent(new Event(paymentRecordsEvent));};
    const check=async(force=false)=>{
      if(inFlight.current||(document.hidden || window.__vihtUiBackground === true))return;
      const paused=paymentPollDelay(order)===null;
      setTrackingPaused(paused);
      if(paused&&!force)return;
      const targets=force?[...(order?[order]:[]),...historyRef.current]:order?[order]:[];
      if(!targets.length)return;
      inFlight.current=true;setCheckingPayment(true);
      try {
        for(const target of targets){
          const result=await fetchAppPaymentStatus(token,target.label);
          if(!active)return;
          if(!result.ok){setError(result.error||'Не удалось проверить оплату. Повторите проверку позже.');break;}
          setError('');
          const status = result.data?.status;
          if (status === 'processing' && target.status !== status) {
            const next = {...target,status};
            if (target.label === order?.label) {
              localStorage.setItem(storageKey,JSON.stringify(next));setOrder(next);
              window.dispatchEvent(new Event(paymentRecordsEvent));
            } else saveHistory(archivePayment(historyRef.current,next));
          }
          if (status === 'canceled' || status === 'expired') {
            if (target.status !== status) saveHistory(archivePayment(historyRef.current,{...target,status}));
            if (target.label === order?.label) {
              localStorage.removeItem(storageKey);localStorage.removeItem(storageKey+':draft');setOrder(null); funnel.current=null;
              window.dispatchEvent(new Event(paymentRecordsEvent));
              setError(status==='expired'?'Срок платежа истёк. Выберите тариф, чтобы оплатить снова.':'Платёж отменён или его срок истёк. Выберите тариф, чтобы оплатить снова.');
            }
          }
          if(status==='paid'){
            if(target.label===order?.label){localStorage.removeItem(storageKey);localStorage.removeItem(storageKey+':draft');setOrder(null);}
            else saveHistory(historyRef.current.filter(item=>item.label!==target.label));
            funnel.current=null;setPaid(true);setOpen(false);onPaidRef.current?.();window.dispatchEvent(new CustomEvent('viht-devices-refresh'));
          }
        }
      }catch(e){if(active)setError(e.message||'Проверьте подключение к интернету');}
      finally{inFlight.current=false;if(active)setCheckingPayment(false);}
    };
    const schedule=()=>{const delay=paymentPollDelay(order);setTrackingPaused(delay===null);if(delay!==null)timer=setTimeout(async()=>{await check();if(active)schedule();},delay);};
    manualCheck.current=()=>check(true);
    const resumed=()=>{void check(true);};
    void check(true);schedule();
    window.addEventListener('focus',resumed);document.addEventListener('visibilitychange',resumed);
    const off=window.electronAPI?.onAppResumed?.(resumed);
    return()=>{active=false;clearTimeout(timer);manualCheck.current=null;window.removeEventListener('focus',resumed);document.removeEventListener('visibilitychange',resumed);off?.();};
  },[order?.label,token,storageKey]);
  const postponeOrder=()=>{
    if(order){const items=archivePayment(historyRef.current,order);historyRef.current=items;localStorage.setItem(storageKey+':history',JSON.stringify(items));setHistory(items);}
    emitPhase('closed'); funnel.current=null;
    localStorage.removeItem(storageKey);localStorage.removeItem(storageKey+':draft');setOrder(null);setPaid(false);
    appointment(true);
  };
  const pay = async () => {
    if (payLock.current || order?.status === 'processing') return;
    let attempt = appointment();
    const meta = {days: isSlots ? undefined : (order?.days || selected), price: order?.price || (isSlots ? slotCount * slotPrice : tariffs.find(t => t.days === selected)?.price)};
    if (!order && !attempt.selected) { attempt.selected = true; emitPhase('tariff_selected', meta, attempt.id); }
    emitPhase('pay_pressed', meta, attempt.id);
    if (!order && !emailStep) { setEmailStep(true); return; }
    if (!order && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { emitPhase('checkout_failed', {...meta, reason: 'invalid_email'}, attempt.id); setError('Укажите корректную электронную почту'); return; }
    let phase = 'checkout_failed';
    let reason = 'checkout_error';
    payLock.current = true; setBusy(true); setError('');
    try {
      if (!window.electronAPI?.openPayment) { phase = 'handoff_failed'; reason = 'handoff_unavailable'; throw Error('Для встроенной оплаты обновите приложение Viht.'); }
      let checkout = order;
      if (!checkout) {
        // Retain this id before requesting checkout: a retry must open the same order.
        const draftKey = storageKey + ':draft';
        let draft;
        try { draft = JSON.parse(localStorage.getItem(draftKey)); } catch {}
        const changed = draft?.requestId && ((draft.product || 'subscription') !== product || (isSlots ? draft.slots !== slotCount : draft.days !== selected) || draft.email !== email.trim());
        if (changed) {
          emitPhase('closed', {}, attempt.id);
          attempt = {id: crypto.randomUUID(), selected: true};
          if (funnel.current) funnel.current = attempt;
          emitPhase('opened', {}, attempt.id); emitPhase('tariff_selected', meta, attempt.id); emitPhase('pay_pressed', meta, attempt.id);
        }
        if (!draft?.requestId || changed) draft = { days: selected, product, slots: slotCount, email: email.trim(), requestId: crypto.randomUUID() };
        draft.attemptId ||= attempt.id;
        localStorage.setItem(draftKey, JSON.stringify(draft));
        const result = await createAppCheckout(token, draft.days, draft.requestId, { product, slots: draft.slots, email: draft.email, attemptId: draft.attemptId });
        if (!mounted.current) return;
        if (!result.ok || !result.data?.checkout?.label) throw Error(result.error || 'Не удалось создать оплату');
        checkout = normalizePayment({...result.data.checkout, attemptId: draft.attemptId});
        if (!checkout) { reason = 'invalid_checkout'; throw Error('Некорректный счёт. Повторите попытку.'); }
        localStorage.setItem(storageKey, JSON.stringify(checkout));
        setOrder(checkout); setPaid(false);
        if (checkout.price !== (isSlots ? slotCount * slotPrice : tariffs.find(t => t.days === selected)?.price)) { emitPhase('checkout_failed', {...meta, reason: 'price_changed'}, draft.attemptId); setError('Цена обновилась. Проверьте новую сумму и нажмите «Продолжить оплату».'); return; }
      }
      if (!mounted.current) return;
      phase = 'handoff_failed'; reason = 'handoff_failed';
      const result = await window.electronAPI.openPayment(checkout.paymentUrl, checkout.label, checkout.attemptId || attempt.id);
      if (!result?.ok) throw Error(result?.error || 'Не удалось открыть оплату');
      emitPhase('handoff_sent', meta, checkout.attemptId || attempt.id);
    } catch (e) { emitPhase(phase, {...meta, reason}, attempt.id); setError(e.message || 'Не удалось открыть оплату'); }
    finally { payLock.current = false; setBusy(false); }
  };
  if (!open) return null;
  return createPortal(<div className="billing-shade" onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <section className="viht-billing-panel" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="billing-title" tabIndex={-1}>
      <header><div><span>VIHT VPN</span><h2 id="billing-title">{isSlots ? 'Дополнительные слоты' : 'Тарифы'}</h2></div><button className="billing-close" aria-label="Закрыть тарифы" onClick={close}><X size={20} /></button></header>
      {paid ? <div className="billing-success"><CheckCircle2 size={44} /><h3>{isSlots ? 'Слоты добавлены' : 'Подписка продлена'}</h3><p>{isSlots ? 'Оплата подтверждена. Обновляем лимит устройств.' : 'Оплата подтверждена. Обновляем срок подписки.'}</p><button onClick={close}>Готово</button></div> : <>
        {order ? <div className="billing-pending"><h3>{isSlots ? `Дополнительные слоты · ${order.slots}` : `Оплата · ${order.days} дней`}</h3><strong>{order.price} ₽</strong><p>{order.status === 'processing' ? 'Оплата получена. Подписка обновляется. Повторно платить не нужно.' : trackingPaused ? 'Автоматическая проверка приостановлена. Платёж не отменён: если банк уже списал деньги, нажмите «Проверить оплату».' : 'Подтверждение появится автоматически. Если вы ещё не оплатили, продолжите оплату ниже.'}</p></div> : <>
          <p className="billing-caption">{isSlots ? 'Слоты добавляются навсегда. Срок подписки не меняется.' : 'Оплаченные дни добавятся к оставшемуся сроку.'}</p>
          {loading ? <p className="billing-loading"><Loader2 className="spinning" size={20} /> Загружаем тарифы…</p> : isSlots ? <div className="billing-slot-picker" hidden={!slotPrice}><p>Один слот · {slotPrice} ₽</p><div><button aria-label="Уменьшить количество слотов" disabled={slotCount <= 1} onClick={() => selectSlots(slotCount - 1)}>−</button><strong aria-live="polite">{slotCount}</strong><button aria-label="Увеличить количество слотов" disabled={slotCount >= slotMax} onClick={() => selectSlots(slotCount + 1)}>+</button></div><span>Итого: {slotCount * slotPrice} ₽</span></div> : <div className="billing-tariffs" role="group" aria-label="Выбор тарифа">{tariffs.map(t => <button key={t.days} aria-pressed={selected === t.days} onClick={() => selectTariff(t)}><span>{t.title || ({7:'7 дней',30:'1 месяц',90:'3 месяца',365:'1 год'}[t.days]) || `${t.days} дней`}</span><strong>{t.price} ₽</strong>{t.days > 0 && <small>{(t.price/t.days).toLocaleString("ru-RU",{maximumFractionDigits:2})} ₽ в день</small>}{selected === t.days && <CheckCircle2 size={18} />}</button>)}</div>}
        </>}
        {!order && emailStep && <label className="billing-email">Электронная почта<input type="email" autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" /><small>Для оформления платежа. Можно указать другую почту.</small></label>}
        {(order||history.length>0)&&<button className="billing-retry" disabled={checkingPayment} onClick={()=>manualCheck.current?.()}>{checkingPayment?'Проверяем оплату…':order?'Проверить оплату':'Проверить отложенные платежи'}</button>}
        {error && <p className="billing-error" role="alert">{error}</p>}
        {!order && !loading && !tariffs.length && <button className="billing-retry" onClick={() => setLoadAttempt(n => n + 1)}>Повторить загрузку</button>}
        <button className="billing-pay" disabled={busy || order?.status === 'processing' || (!order && (loading || (isSlots ? !slotPrice : !tariffs.some(t => t.days === selected))))} onClick={pay}>{busy ? <Loader2 className="spinning" size={18} /> : <CreditCard size={18} />}{order?.status === 'processing' ? 'Ожидаем зачисление' : order ? 'Продолжить оплату' : `Карта / СБП · ${isSlots ? (slotPrice ? slotCount * slotPrice : '—') : (tariffs.find(t => t.days === selected)?.price ?? '')} ₽`}</button>
        <p className="billing-footnote">Карта и СБП — в защищённой форме Платеги. Для подтверждения банк может открыть своё приложение.</p>
        {order && <><button className="billing-retry" onClick={close}>Проверим оплату в фоне · закрыть</button><button className="billing-retry" onClick={postponeOrder}>{isSlots ? 'Изменить количество слотов' : 'Выбрать другой тариф'}</button><p className="billing-footnote">Если уже оплатили, дождитесь подтверждения. Изменение заказа не отменяет платёж в банке.</p></>}
      </>}
    </section>
  </div>, document.body);
}
