import React from 'react';
import { ChevronRight, Power, ShieldCheck, LoaderCircle, RotateCw } from 'lucide-react';
import CountryFlag from './CountryFlag';
import { SessionTimer } from './LiveVpnValues';
import { getServerCountry } from '../services/servers';
import { t } from '../utils/i18n';

const labels = {
  ru: { connected: 'VPN подключён', disconnected: 'VPN выключен', connecting: 'Подключение…', disconnecting: 'Отключение…', error: 'Ошибка подключения' },
  en: { connected: 'VPN connected', disconnected: 'VPN off', connecting: 'Connecting…', disconnecting: 'Disconnecting…', error: 'Connection error' },
};

export default function MainVpnScreen({
  accessDisabled, currentServer, connectionState, connectedAt,
  onToggleConnection, onOpenServerSelector, lang = 'ru',
}) {
  const connected = connectionState === 'connected';
  const busy = connectionState === 'connecting' || connectionState === 'disconnecting';
  const status = labels[lang] || labels.ru;
  return (
    <section className="tv-home" data-link={connectionState} aria-label="VPN">
      <div className="tv-home-status">
        <div className="tvKicker"><i/>{lang==='en'?'Connection':'Соединение'}</div>
        <h1 role="status">{status[connectionState] || status.disconnected}</h1>
        <div className="tv-home-session">
          {connected && <>{t('session_label', lang)} <strong><SessionTimer connectedAt={connectedAt} /></strong></>}
        </div>
      </div>
      {accessDisabled && <p className="tv-home-notice" role="alert">Доступ отключён владельцем подписки.</p>}
      <div className="tv-home-actions">
        <button type="button" className="tv-home-power" disabled={busy || (!connected && (!currentServer || accessDisabled))} onClick={onToggleConnection}>
          <span className="tvOrbit" aria-hidden="true" />
          {busy ? <LoaderCircle className="tvSpinner"/> : connected ? <ShieldCheck/> : connectionState==='error'? <RotateCw/> : <Power/>}
          <span>{busy ? status[connectionState] :
          t(connected ? 'btn_disconnect' : 'btn_connect', lang)}</span>
        </button>
        <button type="button" className="tv-home-server" onClick={onOpenServerSelector}>
          {currentServer && <CountryFlag country={getServerCountry(currentServer)} />}
          <span><small>{lang==='en'?'Server':'Сервер'}</small>{currentServer?.name?.replace(/[\uD83C][\uDDE6-\uDDFF]|\uFE0F/g,'').trim().replace(/^(DE|NL|SE|RU|EU)\s+/i,'') || (lang === 'en' ? 'Choose a server' : 'Выбрать сервер')}</span>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
