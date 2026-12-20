import {THEMES} from './utils/i18n';
import { designAttributes } from './components/designOptions';
import {useCenterRuntime} from './components/CenterRuntime';
import {smartTarget,quietAt,studio} from './components/centerEngine.mjs';
import IosDeviceAccess from './components/IosDeviceAccess.jsx';
import {restoreStoredSession} from './services/sessionRestore';
import {iosCabinetRequest} from './services/api';
import UpdateBanner from './components/UpdateBanner';
import {GuestMembership,JoinSubscription,OwnerPairConfirmation} from './components/SubscriptionInvite';
import AppAnnouncements from './components/AppAnnouncements';
import SubscriptionBilling from './components/SubscriptionBilling';
import {fetchAccountProfile} from './services/api';
import {observeAccount,accountRevision} from './services/accountRefresh.mjs';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import TitleBar from './components/TitleBar';
import MainVpnScreen from './components/MainVpnScreen';
import ServersScreen from './components/ServersScreen';
import DevicesScreen, {prefetchDevices} from './components/DevicesScreen';
import ProfileScreen from './components/ProfileScreen';
import SettingsScreen from './components/SettingsScreen';
import LoginScreen from './components/LoginScreen';
import NoSubscriptionScreen from './components/NoSubscriptionScreen';

import ForeignVpnModal from './components/ForeignVpnModal';
import IosBottomNav from './components/IosBottomNav';
import { isMobile, isAndroid } from './utils/platform';
import { parseApiClients, fetchCabinetProfile, fetchSubscriptionClients } from './services/api';
import {freshConnectionTarget} from './services/connectionRefresh.mjs';
import { Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { springs, pageVariants } from './utils/motion';
import './App.css';
import './liquid-glass.css';
import './android.css';
import './AndroidMaterials.css';
import VpnDiagnosticsPanel from './components/VpnDiagnosticsPanel';
import ProfileErrorScreen from './components/ProfileErrorScreen';
import { clearAccountStorage, normalizeProfile, subscriptionIsActive } from './services/account';
import { publishTelemetry } from './services/telemetry';
import LiquidBackdrop, { useGlassPointer } from './components/LiquidBackdrop';

export default function App() {
  const glassRef = useGlassPointer();
  const pageMotionRef=useRef(null);
  const preparePageMotion=useCallback(()=>{if(pageMotionRef.current)pageMotionRef.current.style.willChange='transform, opacity, filter'},[]);
  const releasePageMotion=useCallback(()=>{if(pageMotionRef.current)pageMotionRef.current.style.willChange='auto'},[]);

  const [isWindowDragging, setIsWindowDragging] = useState(false);
  useEffect(() => window.electronAPI?.onWindowDragState?.(setIsWindowDragging), []);
  const [token, setToken] = useState(() => {
    const savedToken = localStorage.getItem('viht_desktop_token') || '';
    if (savedToken.startsWith('tg:')) {
      for (const key of ['viht_desktop_token', 'viht_chosen_provider', 'viht_subscription_token', 'viht_servers_cache', 'viht_devices_cache']) {
        localStorage.removeItem(key);
      }
      return '';
    }
    return savedToken;
  });
  const [loading, setLoading] = useState(true);
  const [guestState,setGuestState]=useState('');
  const guestStateRef=useRef('');
  const [removalNotice,setRemovalNotice]=useState(()=>localStorage.getItem('viht_guest_removed_notice')==='1');
  const [profileError, setProfileError] = useState('');
  const [sessionRestoring,setSessionRestoring]=useState(()=>typeof window.electronAPI?.getStoredOwnerSession==='function');
  const [sessionRestoreError,setSessionRestoreError]=useState('');
  const sessionRestoreAttempt=useRef(0);
  const [profileRetry, setProfileRetry] = useState(0);
  const [newsUnread,setNewsUnread]=useState(0);
  const [user, setUser] = useState(null);
  const [renewTrigger, setRenewTrigger] = useState(null);
  const consumeRenewTrigger = useCallback(() => setRenewTrigger(null), []);
  const [hwid, setHwid] = useState('');
  const [appVersion, setAppVersion] = useState('2.0.0.21');
  const [manualConnectOnly, setManualConnectOnly] = useState(true);
  const [toast, setToast] = useState(null); // { id, message, type: 'success' | 'ping' | 'error' }
  const [foreignVpnWarning, setForeignVpnWarning] = useState(null);

  // Navigation tab: 'home' | 'servers' | 'devices' | 'profile' | 'settings'
  const [activeTab, setActiveTab] = useState('home');
  useEffect(() => {
    const root = document.documentElement;
    root.style.removeProperty('--viht-header-collapse');
    return () => root.style.removeProperty('--viht-header-collapse');
  },[activeTab]);
  const updateHeader = useCallback(event => {
    if (window.electronAPI?.platform !== 'android') return;
    const collapse = Math.min(12, Math.max(0,event.currentTarget.scrollTop / 4));
    const style = document.documentElement.style;
    const height = collapse+'px';
    if (style.getPropertyValue('--viht-header-collapse') !== height) style.setProperty('--viht-header-collapse',height);
  },[]);
  useEffect(() => { const back=e=>{ if(!e.defaultPrevented&&!e.detail?.modal&&activeTab!=='home'){e.preventDefault();setActiveTab('home');} };window.addEventListener('viht-back',back);return()=>window.removeEventListener('viht-back',back); },[activeTab]);

  // Connection keys come exclusively from the current subscription.
  const [servers, setServers] = useState([]);
  const [quickConnectRequested, setQuickConnectRequested] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState(null);
  const [focusUpdates, setFocusUpdates] = useState(false);
  useEffect(()=>{if(activeTab!=='settings')setFocusUpdates(false)},[activeTab]);
  const [currentServer, setCurrentServer] = useState(null);
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const keySyncRequestRef = useRef(0);
  const keySyncInFlightRef = useRef(null);
  const settingsChangeRef = useRef(false);
  const lastKeySyncAtRef = useRef(0);

  const restoreSession=useCallback(async()=>{
    if(!window.electronAPI?.getStoredOwnerSession)return;
    const attempt=++sessionRestoreAttempt.current,before=tokenRef.current;
    setSessionRestoring(true);setSessionRestoreError('');
    try{
      const saved=await restoreStoredSession(window.electronAPI);
      if(attempt!==sessionRestoreAttempt.current||before!==tokenRef.current)return;
      if(saved){guestStateRef.current=saved.guestAccessState||'';setGuestState(guestStateRef.current);try{localStorage.setItem('viht_desktop_token',saved.token);localStorage.setItem('viht_chosen_provider',saved.provider)}catch{}tokenRef.current=saved.token;setToken(saved.token);setProfileRetry(v=>v+1)}
      else{clearAccountStorage();tokenRef.current='';setToken('');setUser(null);setLoading(false)}
    }catch(error){if(attempt===sessionRestoreAttempt.current)setSessionRestoreError(error.message)}
    finally{if(attempt===sessionRestoreAttempt.current)setSessionRestoring(false)}
  },[]);
  useEffect(()=>{void restoreSession();return()=>{sessionRestoreAttempt.current++}},[restoreSession]);

  useEffect(() => {
    let active=true;
    window.electronAPI?.getUiSnapshot?.().then(result=>{
      if(!active || !result?.snapshot?.user) return;
      const cached=result.snapshot;
      if (!tokenRef.current || (cached._owner && cached._owner!==sessionOwner(tokenRef.current))) return;
      setUser(previous=>previous||cached.user);
      setProfileError('');
      if(!['disabled','removed','mismatch'].includes(guestStateRef.current) && Array.isArray(cached.servers) && cached.servers.length) {
        setServers(previous=>previous.length?previous:cached.servers);
        setCurrentServer(previous=>previous||cached.servers.find(server=>server.id===result.vpn?.connectionId)||cached.servers.find(server=>server.id===cached.currentServerId)||cached.servers[0]);
      }
      setLoading(false);
    }).catch(()=>{});
    return ()=>{active=false};
  },[]);
  useEffect(()=>{
    if(user && token) void window.electronAPI?.cacheUiSnapshot?.({_owner:sessionOwner(token),user,servers,currentServerId:currentServer?.id}).catch(()=>{});
  },[user,servers,currentServer,token]);

  // Loading states for actions
  const [refreshingKeys, setRefreshingKeys] = useState(false);
  const [refreshingPing, setRefreshingPing] = useState(false);

  // VPN Connection State
  const [connectionError, setConnectionError] = useState('');
  const [connectionState, setConnectionState] = useState('disconnected'); // 'disconnected' | 'connecting' | 'connected' | 'disconnecting' | 'error'
  useEffect(() => { document.documentElement.dataset.vpnState = connectionState; }, [connectionState]);
  const connectionStateRef = useRef(connectionState);
  connectionStateRef.current = connectionState;
  const [nativeServerName,setNativeServerName] = useState('');
  const [connectedAt, setConnectedAt] = useState(null);

  // Settings
  const [settings, setSettings] = useState(() => {
    try {
      const s = localStorage.getItem('viht_settings');
      if (s) return JSON.parse(s);
    } catch {}
    return {
      theme: 'emerald',
      language: 'ru',
      autoConnect: false,
      autoReconnect: true,
      autoLaunch: true,
      startMinimized: false,
      startInTray: false,
      minimizeToTray: true,
      notifyConnected: true,
      notifyDisconnected: true,
      notifyLost: true,
      notifyUpdate: true,
      notifyNews: true,
      killSwitch: true,
      allowLan: true,
      bypassRussia: true,
      dnsAdblock: true,
    };
  });

  // Reconnection & AutoConnect state tracking
  const RECONNECT_DELAYS = [2000, 5000, 10000, 20000, 30000];
  const autoConnectAttemptedRef = useRef(false);
  const manualDisconnectRef = useRef(false);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const hadConnectedSessionRef = useRef(false);
  const stableConnectionTimerRef = useRef(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const currentServerRef = useRef(currentServer);
  currentServerRef.current = currentServer;
  const userRef = useRef(user);
  userRef.current = user;

  const applyServerList = useCallback((clients) => {
    if(['disabled','removed','mismatch'].includes(guestStateRef.current)) clients=[];
    const previousKeys = new Map(serversRef.current.map(server => [server.vless_uri, server]));
    const updated = parseApiClients(clients).map(server => {
      const previous = previousKeys.get(server.vless_uri);
      return previous && Date.now() - (previous.pingMeasuredAt || 0) < 180000
        ? { ...server, ping: previous.ping, pingStatus: previous.pingStatus, pingMeasuredAt: previous.pingMeasuredAt, isRecommended: previous.isRecommended }
        : server;
    });
    lastKeySyncAtRef.current = Date.now();
    serversRef.current = updated;
    void window.electronAPI?.syncServers?.(updated).catch(() => {});
    setServers(updated);
    setCurrentServer(previous => {
      const selected = updated.find(server => server.vless_uri === previous?.vless_uri) || updated[0] || null;
      currentServerRef.current = selected;
      return selected;
    });
    return updated;
  }, []);


  const handleSelectServerRef = useRef();
  const handleToggleConnectionRef = useRef();
  const synchronizeKeysRef = useRef(null), connectionIntentRef = useRef(0);
  const connectToServer = useCallback(async (server, preferences, manual=false) => {
    if (!isAndroid) return window.electronAPI.vpnConnect(server, preferences);
    const owner = tokenRef.current, intent = ++connectionIntentRef.current;
    if(!manual)server=await smartTarget(server,serversRef.current,preferences);
    if(owner!==tokenRef.current||intent!==connectionIntentRef.current||manualDisconnectRef.current)return {ok:false,cancelled:true};
    const target = await freshConnectionTarget(server, () => synchronizeKeysRef.current?.(true),
      () => owner === tokenRef.current && intent === connectionIntentRef.current && !manualDisconnectRef.current && !['disabled','removed','mismatch'].includes(guestStateRef.current));
    if (target.cancelled) return {ok:false,cancelled:true};
    if (target.error) return {ok:false,error:target.error};
    currentServerRef.current = target.server; setCurrentServer(target.server);
    return window.electronAPI.vpnConnect(target.server, preferences);
  }, []);

  const showToast = (message, type = 'success') => {
    const c=settingsRef.current.control||{};
    if(type!=='error'&&quietAt(c))return;
    if(c.vibrate&&!quietAt(c))window.electronAPI?.vpnHaptic?.().catch(()=>{});
    const id = performance.now();
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, type === 'error' ? 8000 : (c.duration||3200));
  };

  // Helper to trigger automated VPN reconnection on unexpected drop
  const triggerAutoReconnect = (sourceState, eventData) => {
    if (isAndroid) return; // Android foreground service owns recovery, including while UI is closed.
    if (eventData?.retryable === false || !hadConnectedSessionRef.current || manualDisconnectRef.current || reconnectTimerRef.current) return;
    const s = settingsRef.current;
    if (s.autoReconnect === false) {
      if (s.notifyLost !== false) {
        showToast(eventData?.error || 'Связь с VPN прервана', 'error');
      }
      return;
    }

    const u = userRef.current;
    const isSubActive =
      subscriptionIsActive(u);

    if (!isSubActive) {
      console.log('[VihtVPN] AutoReconnect skipped: subscription is not active');
      return;
    }

    const targetServer = currentServerRef.current;
    if (!targetServer) {
      console.log('[VihtVPN] AutoReconnect skipped: no target server');
      return;
    }

    const attempt = reconnectAttemptsRef.current;
    if (attempt >= RECONNECT_DELAYS.length) {
      hadConnectedSessionRef.current = false;
      manualDisconnectRef.current = true;
      console.log('[VihtVPN] AutoReconnect max retries reached (5). Stopping retries.');
      showToast(
        s.language === 'en'
          ? 'Failed to reconnect to VPN automatically. Please check your internet connection.'
          : 'Не удалось восстановить связь с VPN автоматически. Проверьте интернет-соединение.',
        'error'
      );
      return;
    }

    const delay = RECONNECT_DELAYS[attempt];
    reconnectAttemptsRef.current += 1;
    const delaySec = Math.round(delay / 1000);

    const alertMsg =
      s.language === 'en'
        ? `VPN connection lost. Reconnecting in ${delaySec}s... (attempt ${attempt + 1}/${RECONNECT_DELAYS.length})`
        : `Связь с VPN потеряна. Повторное подключение через ${delaySec} сек... (попытка ${attempt + 1}/${RECONNECT_DELAYS.length})`;
    showToast(alertMsg, 'ping');

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
    }

    reconnectTimerRef.current = setTimeout(async () => {
      reconnectTimerRef.current = null;
      if (manualDisconnectRef.current || !hadConnectedSessionRef.current) {
        console.log('[VihtVPN] AutoReconnect cancelled by manual user action.');
        return;
      }

      console.log(`[VihtVPN] Executing auto-reconnect attempt #${attempt + 1} to ${targetServer.name}...`);
      setConnectionState('connecting');

      try {
        if (window.electronAPI?.vpnConnect) {
          const res = await connectToServer(targetServer, settingsRef.current);
          if (!res?.ok) {
            if (res?.cancelled) return;
            setConnectionState('error');
          }
        }
      } catch (err) {
        console.warn('[VihtVPN] Auto-reconnect exception:', err);
        setConnectionState('error');
      }
    }, delay);
  };

  // Helper to decode JWT token
  function sessionOwner(tok){return tok?.startsWith('vg_')?'guest:'+tok.slice(3,19):decodeJwt(tok)?.sub;}
  function decodeJwt(tok) {
    if (!tok || typeof tok !== 'string') return null;
    try {
      const parts = tok.split('.');
      if (parts.length < 2) return null;
      const base64Url = parts[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  // 1. Initialize system HWID, synchronize login items, listen for OAuth & VPN events
  useEffect(() => {
    const preventDragDrop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('dragover', preventDragDrop, false);
    window.addEventListener('drop', preventDragDrop, false);

    if (window.electronAPI?.getAppVersion) {
      window.electronAPI.getAppVersion().then((ver) => {
        if (ver) {
          setAppVersion(ver);
          try { localStorage.setItem('viht_app_version', ver); } catch {}
        }
      }).catch(console.error);
    }

    if (window.electronAPI?.getSystemInfo) {
      window.electronAPI.getSystemInfo().then((info) => {
        setManualConnectOnly(Boolean(info?.manualConnectOnly));
        if (info?.hwid) {
          setHwid(info.hwid);
          try { localStorage.setItem('viht_client_hwid', info.hwid); } catch {}
        }
      }).catch(console.error);
    }

    // Synchronize autoLaunch / startMinimized with actual Windows login item settings
    if (window.electronAPI?.getLoginItemSettings) {
      window.electronAPI.getLoginItemSettings().then((loginSettings) => {
        if (loginSettings && typeof loginSettings === 'object') {
          setSettings((prev) => {
            const next = {
              ...prev,
              autoLaunch: Boolean(loginSettings.openAtLogin),
              startMinimized: Boolean(loginSettings.openAsHidden ?? loginSettings.startMinimized ?? prev.startMinimized),
            };
            try {
              localStorage.setItem('viht_settings', JSON.stringify(next));
            } catch {}
            return next;
          });
        }
      }).catch(console.error);
    }

    // Check if another VPN is already active on system launch (Requirements 10 & 11)
    if (window.electronAPI?.checkForeignVpn) {
      window.electronAPI.checkForeignVpn().then((res) => {
        if (res && res.hasForeignVpn && connectionStateRef.current === 'disconnected') {
          setForeignVpnWarning(res);
        }
      }).catch(console.error);
    }

    // Listen for duplicate instance attempt (Requirement 9: Single Instance)
    if (window.electronAPI?.onSingleInstanceAlert) {
      window.electronAPI.onSingleInstanceAlert((data) => {
        showToast(data?.message || 'Viht уже запущен на компьютере', 'ping');
      });
    }

    // Listen for route hijacking / conflicts during active connection (Requirement 16)
    if (window.electronAPI?.onVpnConflict) {
      window.electronAPI.onVpnConflict((conflict) => {
        showToast(`Внимание: сторонний VPN (${conflict?.summary || 'соединение'}) перехватил сетевые маршруты!`, 'error');
      });
    }

    const authUnsubscribe = window.electronAPI?.onAuthSuccess?.((data) => {
      const resolvedToken = data?.originalToken || data?.token;
      if (!resolvedToken) { showToast('Не удалось получить сессию. Повторите вход.', 'error'); return; }
      guestStateRef.current='';setGuestState('');localStorage.removeItem('viht_guest_removed_notice');setRemovalNotice(false);
      setSessionRestoreError('');setSessionRestoring(false);
      if (resolvedToken === tokenRef.current) { if (!data?.restore) setProfileRetry(value => value + 1); return; }
      if (sessionOwner(resolvedToken) && sessionOwner(resolvedToken) === sessionOwner(tokenRef.current)) { localStorage.setItem('viht_desktop_token',resolvedToken); setToken(resolvedToken); return; }
      clearAccountStorage();
      applyServerList([]);
      localStorage.setItem('viht_desktop_token', resolvedToken);
      localStorage.setItem('viht_chosen_provider', data.provider || 'yandex');
      setUser(null);
      setProfileError('');
      setToken(resolvedToken);
    });
    const unsubs = [authUnsubscribe];

    // Listen for VPN status changes from background TunnelManager
    if (window.electronAPI?.onVpnStateChanged) {
      unsubs.push(
        window.electronAPI.onVpnStateChanged((data) => {
          console.log('[VihtVPN] VPN state changed:', data);
          if (data?.state) {
            const previousState=connectionStateRef.current;
            if(previousState==='connected'&&data.state==='connecting'&&!manualDisconnectRef.current&&isAndroid){
              reconnectAttemptsRef.current=1;
              if(settingsRef.current.notifyLost!==false)showToast('Восстанавливаем соединение','info');
            }
            if(data.state==='connected'&&data.connectionId&&currentServerRef.current?.id!==data.connectionId){
              const match=serversRef.current.find(s=>s.id===data.connectionId);
              if(match){currentServerRef.current=match;setCurrentServer(match)}
            }
            setConnectionState(data.state);
            setConnectionError(data.state === 'error' ? data.error || '' : '');
            if(data.serverName) setNativeServerName(data.serverName);
            if(data.state==='disconnected') setNativeServerName('');
            try { localStorage.setItem('viht_vpn_state', data.state); } catch {}
            if (data.state === 'connected') {
              setConnectedAt(data?.connectedAt || Date.now());
              hadConnectedSessionRef.current = true;
              clearTimeout(stableConnectionTimerRef.current);
              stableConnectionTimerRef.current = setTimeout(() => {
                if (connectionStateRef.current === 'connected') reconnectAttemptsRef.current = 0;
              }, 15000);
              if (reconnectTimerRef.current) {
                clearTimeout(reconnectTimerRef.current);
                reconnectTimerRef.current = null;
              }
              if (!data.snapshot && previousState !== 'connected' && (reconnectAttemptsRef.current>0?settingsRef.current.control?.restored!==false:settingsRef.current.notifyConnected !== false)) {
                const name=data.serverName||currentServerRef.current?.name;
                showToast(reconnectAttemptsRef.current>0?'Соединение восстановлено':data.message || (name ? `VPN подключён · ${name}` : 'VPN подключён'), 'success');
              }
            } else if (data.state === 'disconnected') {
              clearTimeout(stableConnectionTimerRef.current);
              setConnectedAt(null);
              publishTelemetry(null);
              if (manualDisconnectRef.current) {
                if (settingsRef.current.notifyDisconnected !== false) {
                  showToast('VPN отключен', 'default');
                }
              } else {
                // Unexpected disconnection (sing-box crashed or tunnel dropped)
                triggerAutoReconnect('disconnected', data);
              }
            } else if (data.state === 'error') {
              clearTimeout(stableConnectionTimerRef.current);
              setConnectedAt(null);
              publishTelemetry(null);
              if (manualDisconnectRef.current || !hadConnectedSessionRef.current || data.retryable === false) {
                if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
                reconnectTimerRef.current = null;
                hadConnectedSessionRef.current = false;
                if (settingsRef.current.notifyLost !== false) {
                  showToast(data.error || 'Ошибка подключения VPN', 'error');
                }
              } else {
                // Unexpected error
                triggerAutoReconnect('error', data);
              }
            }
          }
        })
      );
    }

    // Listen for live traffic telemetry
    if (window.electronAPI?.onVpnTrafficStats) {
      unsubs.push(
        window.electronAPI.onVpnTrafficStats((stats) => {
          publishTelemetry(stats);
        })
      );
    }

    // Check initial VPN status
    if (window.electronAPI?.getVpnStatus) {
      window.electronAPI.getVpnStatus().then((status) => {
        if (status?.state) {
          setConnectionState(status.state);
          if(status.serverName) setNativeServerName(status.serverName);
          hadConnectedSessionRef.current = status.state === 'connected';
          if (status.state === 'error' && status.lastError) showToast(status.lastError, 'error');
        }
        if (status?.connectedAt) setConnectedAt(status.connectedAt);
        if (status?.stats) publishTelemetry(status.stats);
      }).catch(console.error);
    }

    return () => {
      unsubs.forEach((fn) => { if (typeof fn === 'function') fn(); });
    };
  }, []);

  // A profile error never creates a subscription or invents an expiry date.
  useEffect(() => {
    let mounted = true;
    async function loadProfile() {
      if (!token) { setLoading(false); return; }
      setLoading(!userRef.current);
      try {
        const result = await fetchCabinetProfile(token, hwid, {includeKeys:false});
        if (!mounted) return;
        if (!result.ok) {
          if (!result.unauthorized) { if (userRef.current) showToast('Не удалось обновить данные. Показана сохранённая информация.', 'info'); else setProfileError(result.error || 'Не удалось загрузить профиль. Повторите попытку.'); }
          return;
        }
        const profile = result.data.profile || result.data.user;
        const chosen = localStorage.getItem('viht_chosen_provider') || profile.current_provider || 'yandex';
        setUser({ ...normalizeProfile(profile), auth_provider: chosen, chosen_provider: chosen });
        if (profile.subscription_token) localStorage.setItem('viht_subscription_token', profile.subscription_token);
        else localStorage.removeItem('viht_subscription_token');
        if (profile.subscription_token && subscriptionIsActive(profile)) {
          void fetchSubscriptionClients(profile.subscription_token).then(keys=>{
            if(mounted && tokenRef.current===token && keys.ok) applyServerList(keys.clients);
          });
        } else applyServerList([]);
        setProfileError('');
      } finally { if (mounted) setLoading(false); }
    }
    void loadProfile();
    return () => { mounted = false; };
  }, [token, hwid, profileRetry, applyServerList]);

  // 3. Tray events & Tray status sync (Requirement 11)
  useEffect(() => {
    if (window.electronAPI?.updateTrayStatus) {
      window.electronAPI.updateTrayStatus({
        state: connectionState,
        serverName: currentServer?.name,
        servers: servers,
      });
    }
  }, [connectionState, currentServer, servers]);

  useEffect(() => {
    const unsubs = [];
    if (window.electronAPI?.onTraySelectServer) {
      unsubs.push(
        window.electronAPI.onTraySelectServer((srv) => {
          handleSelectServerRef.current?.(srv);
        })
      );
    }
    if (window.electronAPI?.onTrayToggleVpn) {
      unsubs.push(
        window.electronAPI.onTrayToggleVpn(() => {
          handleToggleConnectionRef.current?.();
        })
      );
    }
    if (window.electronAPI?.onNavigateTo) {
      unsubs.push(
        window.electronAPI.onNavigateTo((page) => {
          setActiveTab(page);
        })
      );
    }
    return () => {
      unsubs.forEach((fn) => { if (typeof fn === 'function') fn(); });
    };
  }, []);

  useEffect(() => {
    const first = window.electronAPI?.onQuickConnect?.(() => setQuickConnectRequested(true));
    const second = window.electronAPI?.onOpenUpdates?.(() => { window.dispatchEvent(new Event('viht-show-update'));if(tokenRef.current){setFocusUpdates(true);setActiveTab('settings')} });
    return () => { first?.(); second?.(); };
  }, []);
  useEffect(() => {
    if (!quickConnectRequested || loading || !user || !currentServer) return;
    setQuickConnectRequested(false);
    if (connectionStateRef.current !== 'connected' && connectionStateRef.current !== 'connecting') handleToggleConnectionRef.current?.();
  }, [quickConnectRequested, loading, user, currentServer]);

  // 4. Background subscription check every 15 minutes (Safe disconnect on expiry, zero disruption if active)
  useEffect(() => {
    if (!token) return;

    const checkExpiry = async () => {
      try {
        const res = await fetchAccountProfile(token, hwid);
        if (tokenRef.current !== token) return;
        if (res && res.ok && res.data) {
          const profile = res.data.profile || res.data.user || res.data;
          if(['disabled','mismatch'].includes(profile.guest_access_state)){setUser(prev=>({...prev,...normalizeProfile(profile)}));return;}
          const isSubActive =
            subscriptionIsActive(profile);

          const previous=userRef.current;
          if(isSubActive && profile.subscription_token && (!serversRef.current.length || !subscriptionIsActive(previous) || previous?.subscription_token!==profile.subscription_token || (previous?.expires_at||previous?.subscription_expires_at)!==(profile.expires_at||profile.subscription_expires_at))){
            const request=++keySyncRequestRef.current;
            void fetchSubscriptionClients(profile.subscription_token).then(keys=>{if(tokenRef.current===token && request===keySyncRequestRef.current && keys.ok)applyServerList(keys.clients)}).catch(()=>{});
          }
          if(accountRevision(previous)!==accountRevision(profile))window.dispatchEvent(new CustomEvent('viht-account-updated',{detail:{token}}));
          if (Array.isArray(res.data.clients)) applyServerList(res.data.clients);
          if (!isSubActive) {
            applyServerList([]);
            console.warn('[VihtVPN] Subscription expired in background!');
            if (connectionStateRef.current === 'connected' || connectionStateRef.current === 'connecting') {
              try {
                await window.electronAPI?.vpnDisconnect();
              } catch {}
              showToast('Срок действия подписки истёк. VPN был безопасно отключён.', 'error');
            }
            setUser((prev) => ({
              ...prev,
              ...normalizeProfile(profile),
              subscription_active: false,
              subscription_days_left: 0,
            }));
          } else {
            // Subscription is active — update state smoothly without resetting tunnel or network
            setUser((prev) => ({
              ...prev,
              ...normalizeProfile(profile),
            }));

          }
        }
      } catch (err) {
        console.warn('[VihtVPN] Background expiry check network error:', err);
      }
    };

    return observeAccount({refresh:checkExpiry,token,interval:token.startsWith('vg_')?15000:30000,bridge:window.electronAPI});
  }, [token, hwid]);

  // 5. Auto-Connect on application startup (Requirement 5)
  useEffect(() => {
    if (loading || manualConnectOnly || !token || !user) return;
    if (autoConnectAttemptedRef.current) return;
    if (!settings.autoConnect) {
      autoConnectAttemptedRef.current = true;
      console.log('[VihtVPN] AutoConnect disabled in settings.');
      return;
    }

    if (!token) {
      console.log('[VihtVPN] AutoConnect skipped: not authorized.');
      return;
    }

    const subActive =
      subscriptionIsActive(user);

    if (!subActive) {
      console.log('[VihtVPN] AutoConnect skipped: subscription inactive or expired.');
      return;
    }

    const targetServer = currentServer || servers[0];
    if (!targetServer) {
      console.log('[VihtVPN] AutoConnect skipped: no available servers.');
      return;
    }

    autoConnectAttemptedRef.current = true;
    if (connectionStateRef.current === 'disconnected') {
      console.log(`[VihtVPN] AutoConnect executing on startup for: ${targetServer.name}`);
      manualDisconnectRef.current = false;
      reconnectAttemptsRef.current = 0;
      setConnectionState('connecting');

      if (window.electronAPI?.vpnConnect) {
        connectToServer(targetServer, settings).then((res) => {
          if (res?.cancelled) return;
          if (!res?.ok) {
            setConnectionState('error');
            showToast(res?.error || 'Не удалось автоподключиться к VPN', 'error');
          }
        }).catch((err) => {
          setConnectionState('error');
          showToast(err.message || 'Ошибка автоподключения к VPN', 'error');
        });
      }
    }
  }, [loading, manualConnectOnly, user, token, settings.autoConnect, currentServer, servers]);

  // 6. Connect / Disconnect Action
  const toggleInFlight = useRef(false);
  const handleToggleConnection = async () => {
    if(['disabled','removed','mismatch'].includes(guestStateRef.current))return;
    if (toggleInFlight.current || ['connecting','disconnecting'].includes(connectionStateRef.current)) return;
    toggleInFlight.current = true;
    try {
    if (connectionState === 'disconnected' || connectionState === 'error') {
      hadConnectedSessionRef.current = false;
      clearTimeout(stableConnectionTimerRef.current);
      if (foreignVpnWarning) {
        setForeignVpnWarning(null);
        showToast('Проверка готовности сетевого подключения...', 'ping');
      }

      manualDisconnectRef.current = false;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      reconnectAttemptsRef.current = 0;

      setConnectionState('connecting');
      try {
        if (window.electronAPI?.vpnConnect) {
          const res = await connectToServer(currentServer, settings);
          if (res?.cancelled) return;
          if (!res?.ok) {
            setConnectionState('error');
            showToast(res?.error || 'Не удалось подключиться к VPN', 'error');
          }
        } else {
          throw new Error('Подключение к VPN доступно только в приложении Windows');
        }
      } catch (err) {
        console.error('Failed to connect VPN:', err);
        setConnectionState('error');
        showToast(err.message || 'Ошибка подключения к VPN', 'error');
      }
    } else if (connectionState === 'connected' || connectionState === 'connecting') {
      hadConnectedSessionRef.current = false;
      clearTimeout(stableConnectionTimerRef.current);
      manualDisconnectRef.current = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      reconnectAttemptsRef.current = 0;

      setConnectionState('disconnecting');
      try {
        if (window.electronAPI?.vpnDisconnect) {
          await window.electronAPI.vpnDisconnect();
        } else {
          setConnectionState('disconnected');
        }
      } catch (err) {
        console.error('Failed to disconnect VPN:', err);
        setConnectionState('disconnected');
      }
    }
    } finally { toggleInFlight.current = false; }
  };

  // 7. Safe Server Selection (Requirement 10)
  const serverSelectionEpoch = useRef(0),serverHandover = useRef(false);
  const handleSelectServer = useCallback(async srv => {
    if(['disabled','removed','mismatch'].includes(guestStateRef.current))return;
    if(!srv||srv.id===currentServerRef.current?.id)return;
    const epoch=++serverSelectionEpoch.current;
    const handover=serverHandover.current||['connected','connecting'].includes(connectionStateRef.current);
    serverHandover.current=handover;setCurrentServer(srv);currentServerRef.current=srv;
    clearTimeout(reconnectTimerRef.current);reconnectTimerRef.current=null;reconnectAttemptsRef.current=0;
    if(!handover){if(settingsRef.current.control?.serverChange!==false)showToast('Выбран сервер: '+srv.name,'success');return;}
    manualDisconnectRef.current=true;hadConnectedSessionRef.current=false;clearTimeout(stableConnectionTimerRef.current);setConnectionState('disconnecting');
    try{await window.electronAPI?.vpnDisconnect();if(epoch!==serverSelectionEpoch.current)return;
      manualDisconnectRef.current=false;setConnectionState('connecting');
      const result=await connectToServer(srv,settingsRef.current,true);if(epoch!==serverSelectionEpoch.current||result?.cancelled)return;
      if(!result?.ok){setConnectionState('error');showToast(result?.error||'Ошибка подключения к серверу','error');}
    }catch(error){if(epoch===serverSelectionEpoch.current){setConnectionState('error');showToast('Ошибка при переключении сервера','error');}}
    finally{if(epoch===serverSelectionEpoch.current)serverHandover.current=false;}
  },[connectToServer]);
  useEffect(()=>{if(!token||!user||user.is_guest)return;const timer=setTimeout(()=>{void prefetchDevices(token,hwid).catch(()=>{});},250);return()=>clearTimeout(timer);},[token,hwid,!!user,user?.is_guest]);

  handleSelectServerRef.current = handleSelectServer;
  handleToggleConnectionRef.current = handleToggleConnection;

  // Every sync replaces the complete list, including an empty subscription.
  const synchronizeKeys = useCallback(async (silent = false, reportFailure) => {
    if (!token) {
      if (!silent) showToast('Войдите в аккаунт для синхронизации', 'error');
      return null;
    }
    let flight = keySyncInFlightRef.current;
    if (!flight || flight.token !== token) {
      const request = ++keySyncRequestRef.current;
      flight = { token, promise: null };
      flight.promise = (async () => {
        try {
          const subscriptionToken = userRef.current?.subscription_token;
          const res = subscriptionToken
            ? await fetchSubscriptionClients(subscriptionToken)
            : await fetchCabinetProfile(token, hwid);
          if (tokenRef.current !== token || request !== keySyncRequestRef.current) return { ok: false };
          const clients = res.clients || res.data?.clients;
          if (!res.ok || !Array.isArray(clients)) {
            if (res.unauthorized) applyServerList([]);
            return { ok: false, error: res.unauthorized ? 'Сессия истекла. Войдите снова.' : res.error || 'Не удалось синхронизировать подписку' };
          }
          const updated = applyServerList(clients);
          const profile = res.data?.profile || res.data?.user;
          if (profile) setUser(previous => ({ ...previous, ...normalizeProfile(profile) }));
          return { ok: true, servers: updated };
        } catch {
          return { ok: false, error: 'Ошибка при синхронизации подписки' };
        }
      })();
      keySyncInFlightRef.current = flight;
    }
    if (!silent) setRefreshingKeys(true);
    try {
      const result = await flight.promise;
      if (tokenRef.current !== token) return null;
      if (!silent) showToast(result.ok
        ? result.servers.length ? 'Ключи обновлены из подписки' : 'В подписке нет доступных ключей'
        : result.error || 'Синхронизация отменена', result.ok ? 'success' : 'error');
      if (!result.ok && result.error) reportFailure?.(result.error);
      return result.ok ? result.servers : null;
    } finally {
      if (keySyncInFlightRef.current === flight) keySyncInFlightRef.current = null;
      if (!silent && tokenRef.current === token) setRefreshingKeys(false);
    }
  }, [token, hwid, applyServerList]);

  const handleRefreshKeys = useCallback((reportFailure) => synchronizeKeys(false, reportFailure), [synchronizeKeys]);
  synchronizeKeysRef.current = synchronizeKeys;

  useEffect(() => {
    if (activeTab !== 'servers' || !token || !hwid) return;
    const refresh = () => {
      if (document.hidden || window.__vihtUiBackground === true) return;
      if (Date.now() - lastKeySyncAtRef.current >= 60000) void synchronizeKeys(true);
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [activeTab, token, hwid, synchronizeKeys]);

  const handleRefreshPing = useCallback(async () => {
    setRefreshingPing(true);
    let pingTimer;
    try {
      const latest = serversRef.current;
      if (!latest.length) {
        showToast('В подписке нет доступных серверов', 'error');
        return;
      }
      if (!window.electronAPI?.pingServers) {
        showToast('Замер пинга доступен только в приложении Windows', 'error');
        return;
      }
      const results = await Promise.race([
        window.electronAPI.pingServers(latest.map(({ id, host, port, vless_uri }) => ({ id, host, port, vless_uri }))),
        new Promise((_, reject) => { pingTimer = setTimeout(() => reject(new Error('Ping timed out')), 6500); }),
      ]);
      // Ignore a result belonging to a superseded subscription snapshot.
      const current = serversRef.current;
      if (tokenRef.current !== token || current.length !== latest.length
        || current.some((server, index) => server.vless_uri !== latest[index].vless_uri)) return;
      const measured = latest.map(server => {
        const value = results?.[server.id];
        const reachable = Number.isFinite(value) && value >= 0;
        return { ...server, ping: reachable ? value : null, pingStatus: reachable ? 'measured' : 'unreachable', pingMeasuredAt: Date.now(), isRecommended: false };
      });
      const candidates = measured.filter(server => server.ping !== null && !server.isYouTubeNoAds);
      const best = candidates.reduce((previous, server) => !previous || server.ping < previous.ping ? server : previous, null);
      const updated = measured.map(server => ({ ...server, isRecommended: server.id === best?.id }));
      serversRef.current = updated;
      setServers(updated);
      setCurrentServer(previous => {
        const selected = updated.find(server => server.id === previous?.id) || updated[0] || null;
        currentServerRef.current = selected;
        return selected;
      });
      showToast(best ? 'Пинг измерен • Лучший: ' + best.ping + ' ms' : 'Замер завершён. Доступных серверов не найдено.', best ? 'ping' : 'error');
    } catch (error) {
      showToast(error.message?.includes('Ping timed out') ? 'Истекло время проверки ключей' : error.message || 'Ошибка при проверке ключей', 'error');
    } finally {
      clearTimeout(pingTimer);
      setRefreshingPing(false);
    }
  }, [token]);

  const handleUpdateSetting = useCallback(async (key, value) => {
    const networkChange = ['dnsServer','appMode','performance','killSwitch', 'allowLan', 'bypassRussia', 'dnsAdblock', 'legacyVpnCore', 'excludedApps', 'excludedDomains', 'bypassRules', 'detailedLogs'].includes(key);
    if ((networkChange || key === 'autoReconnect') && settingsChangeRef.current) {
      showToast('Дождитесь применения предыдущей сетевой настройки', 'info');
      return {ok:false,error:'Дождитесь применения предыдущей сетевой настройки'};
    }
    if (networkChange) settingsChangeRef.current = true;
    const previous = settingsRef.current;
    const next = { ...previous, [key]: value };
    settingsRef.current = next;
    setSettings(next);
    const wasManual = manualDisconnectRef.current;
    try {
      localStorage.setItem('viht_settings', JSON.stringify(next));
      let result = { ok: true };
      if(key==='control'){result=await studio('save',value)} else if (['autoLaunch', 'startMinimized'].includes(key)) {
        result = await window.electronAPI?.setLoginItemSettings?.({ openAtLogin: Boolean(next.autoLaunch), startMinimized: Boolean(next.startMinimized) });
      } else if (['minimizeToTray', 'notifyUpdate', 'notifyNews', 'autoReconnect', 'sendDiagnostics'].includes(key)) {
        result = await window.electronAPI?.setDesktopPreferences?.({ [key]: value });
      } else if (networkChange) {
        // Reconfiguring the current tunnel is deliberate, not an unexpected drop.
        manualDisconnectRef.current = true;
        result = await window.electronAPI?.vpnUpdateSettings?.(next);
      }
      if (!result?.ok) throw new Error(result?.error || 'Перезапустите приложение, чтобы применить настройку');
      return result;
    } catch (error) {
      if (settingsRef.current[key] === value) {
        const restored = { ...settingsRef.current, [key]: previous[key] };
        settingsRef.current = restored;
        setSettings(restored);
        try { localStorage.setItem('viht_settings', JSON.stringify(restored)); } catch {}
      }
      showToast(error.message || 'Не удалось применить настройку', 'error');
      return {ok:false,error:error.message};
    } finally {
      if (networkChange) settingsChangeRef.current = false;
      if (networkChange) manualDisconnectRef.current = tokenRef.current ? wasManual : true;
    }
  }, []);

  useEffect(() => {
    window.electronAPI?.setDesktopPreferences?.({ minimizeToTray: settingsRef.current.minimizeToTray !== false, notifyUpdate: settingsRef.current.notifyUpdate !== false, notifyNews:settingsRef.current.notifyNews!==false, autoReconnect:settingsRef.current.autoReconnect!==false }).catch(() => {});
    return window.electronAPI?.onUpdateAvailable?.(release => {
      setAvailableUpdate(release);
      if (settingsRef.current.notifyUpdate !== false&&settingsRef.current.control?.updateNotice!==false) showToast('Доступна версия ' + release.version + '. Скачать можно в панели сверху.', 'info');
    });
  }, []);

  const logoutBusy=useRef(false);
  const handleLogout = useCallback(async (skipGuestLeave=false) => {
    if(logoutBusy.current)return;logoutBusy.current=true;
    try{
    sessionRestoreAttempt.current++;setSessionRestoring(false);setSessionRestoreError('');
    if(tokenRef.current.startsWith("vg_")&&skipGuestLeave!==true){
      await window.electronAPI?.vpnDisconnect?.();
      const left=await window.electronAPI?.cabinetRequest?.({action:"guest-leave",method:"POST",body:{}});
      if(!left?.ok&&!left?.unauthorized){showToast(left?.error||"Не удалось покинуть подписку. Повторите при подключённом интернете.","error");return;}
    }
    hadConnectedSessionRef.current = false;
    clearTimeout(stableConnectionTimerRef.current);
    manualDisconnectRef.current = true;
    clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
    reconnectAttemptsRef.current = 0;
    ++keySyncRequestRef.current;
    tokenRef.current = '';
    keySyncInFlightRef.current = null;
    clearAccountStorage();
    applyServerList([]);
    setToken(''); setUser(null); setNewsUnread(0); setProfileError(''); setLoading(false);
    setConnectionState('disconnected'); setActiveTab('home');
    await Promise.allSettled([
      window.electronAPI?.clearOwnerSession?.(),
      window.electronAPI?.vpnDisconnect?.(),
    ]);
    }finally{logoutBusy.current=false;}
  }, [applyServerList]);

  useEffect(() => {
    const expired = event => { if(tokenRef.current.startsWith('vg_'))return; if(event.detail?.token&&event.detail.token!==tokenRef.current)return;void handleLogout(true); };
    window.addEventListener('viht-auth-required', expired);
    return () => window.removeEventListener('viht-auth-required', expired);
  }, [handleLogout]);

  useEffect(()=>{
    const receive=event=>{
      const {token:source,state}=event.detail||{};
      if(source!==tokenRef.current || !source?.startsWith('vg_'))return;
      const previous=guestStateRef.current;
      guestStateRef.current=state;setGuestState(state);
      if(state==='removed'){
        localStorage.setItem('viht_guest_removed_notice','1');setRemovalNotice(true);void handleLogout(true);
      }else if(state==='disabled'||state==='mismatch'){
        manualDisconnectRef.current=true;clearTimeout(reconnectTimerRef.current);++keySyncRequestRef.current;
        applyServerList([]);setProfileError('');
        if(previous!==state)void window.electronAPI?.vpnDisconnect?.();
      }else if(state==='active' && previous && previous!=='active')setProfileRetry(v=>v+1);
    };
    window.addEventListener('viht-guest-access',receive);
    if(token.startsWith('vg_')&&guestStateRef.current==='removed')receive({detail:{token,state:'removed'}});
    if(!token.startsWith('vg_')){guestStateRef.current='';setGuestState('')}
    return()=>window.removeEventListener('viht-guest-access',receive);
  },[token,handleLogout,applyServerList]);

  const handleSwitchProvider = (newProvider) => {
    localStorage.setItem('viht_chosen_provider', newProvider);
    setUser((prev) => (prev ? { ...prev, chosen_provider: newProvider, auth_provider: newProvider } : null));
    const label = newProvider === 'vk' ? 'VK ID' : newProvider === 'yandex' ? 'Яндекс ID' : 'Telegram';
    showToast(`Выбран аккаунт: ${label}`, 'success');
  };

  // Requirement 5: Open external Help guide
  const handleOpenHelp = () => {
    const helpUrl = 'https://help.anviht.ru/';
    if (window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(helpUrl);
    } else {
      window.open(helpUrl, '_blank');
    }
  };

  // Determine current screen view
  const isSubActive =
    subscriptionIsActive(user);

  useEffect(()=>{const el=document.documentElement;
    const t=THEMES.find(t=>t.id===settings?.theme)||THEMES[0];
    el.dataset.vihtTheme=t.id;
    el.style.setProperty('--ice-a',t.primaryColor);
    el.style.setProperty('--ice-b',t.secondaryColor);
    el.style.setProperty('--ice-base',t.bg||'#07090e')},[settings?.theme]);
  const currentLang = settings?.language || 'ru';
  const centerAttrs=useCenterRuntime({settings,user,token,connectionState,currentServer,setActiveTab,handleToggleConnection,showToast});

  return (
    <div {...centerAttrs} ref={glassRef} {...(isAndroid ? designAttributes(settings.design) : {})} className={`fluent-window liquid-window theme-${settings?.theme || 'emerald'} ${isWindowDragging ? 'is-window-dragging' : ''} ${isMobile ? 'is-mobile' : ''} ${isAndroid ? 'is-android' : ''}`}>
      {/* Living Ambient Aura (Dynamic Island / Fluent glow) */}
      <LiquidBackdrop />

      {/* Native Windows 11 TitleBar */}
      <TitleBar state={connectionState} lang={currentLang} toast={toast} clearToast={()=>setToast(null)}
        update={<UpdateBanner enabled={settings.notifyUpdate!==false&&settings.control?.updateNotice!==false} release={availableUpdate} onDismiss={()=>setAvailableUpdate(null)}/>} title="Viht" isConnected={connectionState === 'connected'} user={user} onOpenHelp={handleOpenHelp} onOpenNews={()=>window.dispatchEvent(new Event('viht-open-news'))} newsUnread={newsUnread} minimizeToTray={settings.minimizeToTray !== false} />
      <OwnerPairConfirmation onOpen={()=>setActiveTab('devices')} onAdded={()=>window.dispatchEvent(new Event('viht-devices-refresh'))}/>
      <VpnDiagnosticsPanel server={currentServer}/>
      <IosDeviceAccess allowOpen={false} copyLink={link=>window.electronAPI.copyText(link)} enabled={!!token&&!!user&&!user.is_guest} request={(action,body)=>iosCabinetRequest(token,action,body)} qrForLink={async link=>{const r=await window.electronAPI.inviteQr(link);if(!r.ok)throw Error(r.error);return r.dataUrl}} onChanged={()=>window.dispatchEvent(new Event("viht-devices-refresh"))}/>
      <JoinSubscription signedIn={!!token} beforeJoin={handleLogout}/>

      {token&&user&&<AppAnnouncements key={'news:'+String(user.id||user.telegram_id||user.yandex_email)} accountId={String(user.id||user.telegram_id||user.yandex_email)} enabled={settings.notifyNews!==false} onUnreadChange={setNewsUnread}/>}
      {token && user && !user.is_guest && <SubscriptionBilling renewTrigger={renewTrigger} onRenewHandled={consumeRenewTrigger} key={String(user.id || user.telegram_id || user.yandex_email || token)} token={token} profileEmail={user.yandex_email || user.email || ""} accountId={String(user.id || user.telegram_id || user.yandex_email || 'current')} onPaid={() => { setProfileRetry(n => n + 1); setActiveTab("home"); if(settingsRef.current.notifyPayments!==false)showToast("Оплата получена. Обновляем подписку.", "success"); }} />}
      {token && user && !user.is_guest && <SubscriptionBilling product="slots" key={'slots:' + String(user.id || user.telegram_id || user.yandex_email || token)} token={token} profileEmail={user.yandex_email || user.email || ""} accountId={String(user.id || user.telegram_id || user.yandex_email || 'current')} onPaid={() => { setProfileRetry(n => n + 1); setActiveTab("home"); if(settingsRef.current.notifyPayments!==false)showToast("Оплата получена. Обновляем подписку.", "success"); }} />}

      <ForeignVpnModal
        detection={foreignVpnWarning}
        onClose={() => setForeignVpnWarning(null)}
        lang={currentLang}
      />

      <div className="fluent-window-body">
        {loading || sessionRestoring ? (
          <div className="fluent-splash">
            <Loader2 size={38} className="spinning fluent-spinner-glow" />
            <span className="fluent-splash-text">
              {currentLang === 'en' ? 'Loading Viht ID profile...' : 'Загрузка профиля Viht ID...'}
            </span>
          </div>
        ) : sessionRestoreError ? (
          <ProfileErrorScreen error={sessionRestoreError} onRetry={restoreSession} onLogout={handleLogout}/>
        ) : !token ? (
          <LoginScreen removalNotice={removalNotice} onDismissRemoval={()=>{localStorage.removeItem('viht_guest_removed_notice');setRemovalNotice(false)}} />
        ) : profileError ? (
          <ProfileErrorScreen error={profileError} onRetry={() => setProfileRetry(value => value + 1)} onLogout={handleLogout} />
        ) : !isSubActive && !['disabled','mismatch'].includes(guestState) ? (
          user?.is_guest ? <GuestMembership user={user} onLogout={handleLogout}/> : <NoSubscriptionScreen
            user={user}
            onRefresh={() => setProfileRetry(value => value + 1)}
            onLogout={handleLogout}
          />
        ) : (
          <div className="fluent-app-layout">
            {/* Main Content Workspace with Silky Page Transitions */}
            <main className="fluent-main-viewport">
              <AnimatePresence initial={false} mode="sync">
                {activeTab === 'home' && (
                  <motion.div
                    key="page-home"
                    className="fluent-page-motion-wrap winterHomePage"
                    ref={pageMotionRef}
                    onScroll={updateHeader}
                    
                    
                    {...pageVariants}
                  >
                    <MainVpnScreen prefs={settings.control||{}} accessDisabled={['disabled','mismatch'].includes(guestState)}
                      user={user}
                      currentServer={connectionState === 'connected' && nativeServerName ? {...currentServer,name:nativeServerName} : currentServer}
                      connectionState={connectionState}
                      connectedAt={connectedAt}
                      connectionError={connectionError}
                      reconnecting={connectionState==='connecting' && hadConnectedSessionRef.current}
                      onToggleConnection={handleToggleConnection}
                      onOpenServerSelector={() => setActiveTab('servers')}
                      onRenew={event => setRenewTrigger(event.currentTarget)}
                      lang={currentLang}
                    />
                  </motion.div>
                )}

                {activeTab === 'servers' && (
                  <motion.div
                    key="page-servers"
                    className="fluent-page-motion-wrap"
                    ref={pageMotionRef}
                    onScroll={updateHeader}
                    
                    
                    {...pageVariants}
                  >
                    <ServersScreen performanceMode={settings.performance} accessDisabled={['disabled','mismatch'].includes(guestState)}
                      servers={servers}
                      currentServer={connectionState === 'connected' && nativeServerName ? {...currentServer,name:nativeServerName} : currentServer}
                      connectionState={connectionState}
                      onSelectServer={handleSelectServer}
                      onRefreshKeys={handleRefreshKeys}
                      refreshingKeys={refreshingKeys}
                      onRefreshPing={handleRefreshPing}
                      refreshingPing={refreshingPing}
                      lang={currentLang}
                    />
                  </motion.div>
                )}

                {activeTab === 'devices' && (
                  <motion.div
                    key="page-devices"
                    className="fluent-page-motion-wrap"
                    ref={pageMotionRef}
                    onScroll={updateHeader}
                    
                    
                    {...pageVariants}
                  >
                    {user?.is_guest ? <GuestMembership user={user} onLogout={handleLogout}/> : <DevicesScreen notify={showToast} onBindingChanged={() => synchronizeKeys(true)}
                      token={token}
                      hwid={hwid}
                      limits={user?.limits}
                      lang={currentLang}
                    />}
                  </motion.div>
                )}

                {activeTab === 'profile' && (
                  <motion.div
                    key="page-profile"
                    className="fluent-page-motion-wrap"
                    ref={pageMotionRef}
                    onScroll={updateHeader}
                    
                    
                    {...pageVariants}
                  >
                    {user?.is_guest ? <GuestMembership user={user} onLogout={handleLogout}/> : <ProfileScreen notify={showToast}
                      user={user}
                      hwid={hwid}
                      token={token}
                      onLogout={handleLogout}
                      onSwitchProvider={handleSwitchProvider}
                      lang={currentLang}
                    />}
                  </motion.div>
                )}

                {activeTab === 'settings' && (
                  <motion.div
                    key="page-settings"
                    className="fluent-page-motion-wrap"
                    ref={pageMotionRef}
                    onScroll={updateHeader}
                    
                    
                    {...pageVariants}
                  >
                    <SettingsScreen notify={showToast} server={currentServer} state={connectionState} measure={handleRefreshPing} initialCategory={focusUpdates ? 'updates' : 'home'}
                      settings={settings}
                      onUpdateSetting={handleUpdateSetting}
                      clientVersion={appVersion}
                      hwid={hwid}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </main>

            {/* iOS Style Floating Island Bottom Navigation (Mobile only) */}
            <IosBottomNav
                activeTab={activeTab}
                onTabChange={setActiveTab}
                lang={currentLang}
            />
          </div>
        )}
      </div>
    </div>
  );
}
