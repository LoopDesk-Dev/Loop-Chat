import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Laptop,
  Monitor,
  Moon,
  Radio,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
  User,
  X
} from 'lucide-react';
import type { HostSessionInfo, PeerStatus, SystemInfo } from '../types/chat';
import { AVATAR_PRESETS } from '../utils/avatarPresets';
import { PROFILE_COLOR_PRESETS, sanitizeHexColor } from '../utils/colors';
import { readPersistedValue, writePersistedValue } from '../utils/cookies';
import { getPresenceMeta } from '../utils/presence';
import { StatusDot } from './SelfProfilePopover';
import { resizeImageToAvatar, UserAvatar } from './UserAvatar';

export type SettingsSection =
  | 'account'
  | 'network'
  | 'appearance'
  | 'notifications'
  | 'updates'
  | 'systems';

interface AccountSettingsModalProps {
  open: boolean;
  initialSection?: SettingsSection;
  onClose: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  username: string;
  bio: string;
  hostname: string;
  avatarUrl: string;
  bannerColor?: string;
  nameColor?: string;
  presenceStatus?: PeerStatus;
  dndEnabled?: boolean;
  selfIp?: string;
  profileError?: string | null;
  connected: boolean;
  hubUrl: string;
  hubError: string | null;
  systemInfo: SystemInfo | null;
  hostSession: HostSessionInfo | null;
  onUpdateProfile: (
    name: string,
    avatarUrl?: string,
    bio?: string,
    bannerColor?: string,
    nameColor?: string
  ) => void;
  onUpdatePresence?: (status: PeerStatus, dndEnabled?: boolean) => void;
  onResetUsername: () => void;
  onStartHosting: () => Promise<HostSessionInfo | null>;
  onStopHosting: () => void;
  onConnectIp: (address: string) => void;
  onResetHub: () => void;
}

interface GithubUpdateResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  downloadUrl: string;
}

export function AccountSettingsModal({
  open,
  initialSection = 'account',
  onClose,
  theme,
  onToggleTheme,
  username,
  bio,
  hostname,
  avatarUrl,
  bannerColor = '',
  nameColor = '',
  presenceStatus = 'online',
  dndEnabled = false,
  selfIp,
  profileError,
  connected,
  hubUrl,
  hubError,
  systemInfo,
  hostSession,
  onUpdateProfile,
  onUpdatePresence,
  onResetUsername,
  onStartHosting,
  onStopHosting,
  onConnectIp,
  onResetHub
}: AccountSettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [nameDraft, setNameDraft] = useState(username);
  const [bioDraft, setBioDraft] = useState(bio);
  const [bannerColorDraft, setBannerColorDraft] = useState(bannerColor);
  const [nameColorDraft, setNameColorDraft] = useState(nameColor);
  const [showPrivateIp, setShowPrivateIp] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [ipDraft, setIpDraft] = useState(hubUrl);
  const [ipWarning, setIpWarning] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<GithubUpdateResult | null>(null);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    () => readPersistedValue('loop_notify_sound') !== '0'
  );
  const [pingPopupEnabled, setPingPopupEnabled] = useState<boolean>(
    () => readPersistedValue('loop_notify_ping') !== '0'
  );
  const [unreadDotEnabled, setUnreadDotEnabled] = useState<boolean>(
    () => readPersistedValue('loop_notify_dots') !== '0'
  );

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setNameDraft(username || hostname);
    setBioDraft(bio || '');
    setBannerColorDraft(bannerColor || '');
    setNameColorDraft(nameColor || '');
    setIpDraft(hubUrl);
    setIpWarning(null);
    setSavedNotice(null);
    setShowPrivateIp(false);
  }, [open, initialSection, username, bio, bannerColor, nameColor, hostname, hubUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(null), 2400);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) return;
    onUpdateProfile(cleaned, undefined, bioDraft.trim(), bannerColorDraft, nameColorDraft);
    flashSaved('Perfil guardado y sincronizado');
  };

  const handleUploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToAvatar(file);
      onUpdateProfile(username || hostname, dataUrl, bioDraft.trim(), bannerColorDraft, nameColorDraft);
      flashSaved('Avatar actualizado');
    } catch {
      // ignore invalid file
    }
  };

  const handleSelectPreset = (dataUrl: string) => {
    onUpdateProfile(username || hostname, dataUrl, bioDraft.trim(), bannerColorDraft, nameColorDraft);
    flashSaved('Icono de avatar aplicado');
  };

  const handleApplyBannerColor = (nextColor: string) => {
    const normalized = nextColor ? sanitizeHexColor(nextColor) || '' : '';
    setBannerColorDraft(normalized);
    onUpdateProfile(username || hostname, undefined, bioDraft.trim(), normalized, nameColorDraft);
    flashSaved(normalized ? 'Color de banner actualizado' : 'Banner restaurado por defecto');
  };

  const handleApplyNameColor = (nextColor: string) => {
    const normalized = nextColor ? sanitizeHexColor(nextColor) || '' : '';
    setNameColorDraft(normalized);
    onUpdateProfile(username || hostname, undefined, bioDraft.trim(), bannerColorDraft, normalized);
    flashSaved(normalized ? 'Color de nombre actualizado' : 'Color de nombre restaurado');
  };

  const handleConnectIp = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = ipDraft.trim();
    if (!trimmed) return;
    if (/github\.com/i.test(trimmed)) {
      setIpWarning(
        'La URL de GitHub es solo para actualizaciones. Para conectar equipos usa el código LC-... o la IP del Host (ej. 192.168.1.50:3980).'
      );
      return;
    }
    setIpWarning(null);
    onConnectIp(trimmed);
    flashSaved('Conectando al servidor de red local...');
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const res = await fetch('/api/github/check-update', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as GithubUpdateResult;
        setUpdateInfo(data);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const privateLanIp = selfIp || systemInfo?.lanIps?.[0] || 'Solo visible para ti en red local';

  const navItems: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: 'account', label: 'Mi cuenta', icon: <User className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'network', label: 'Conexión y Red', icon: <Globe className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'appearance', label: 'Apariencia', icon: <Monitor className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'notifications', label: 'Notificaciones', icon: <Bell className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'updates', label: 'Actualizaciones GitHub', icon: <RefreshCw className="h-3.5 w-3.5 shrink-0" /> },
    { id: 'systems', label: 'Navegador y Sistemas', icon: <Laptop className="h-3.5 w-3.5 shrink-0" /> }
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Configuración de Loop Chat"
      onClick={onClose}
    >
      <div
        className="flex h-[590px] w-full max-w-[820px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Discord/Vencord-style Settings Rail */}
        <aside className="flex w-[225px] shrink-0 flex-col justify-between border-r border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]">
          <div>
            <p className="px-2.5 pb-2 text-[11px] font-bold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
              Ajustes de Loop Chat
            </p>
            <nav className="space-y-1">
              {navItems.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-orange-100 text-[#EA7D00] dark:bg-[#1374F6]/20 dark:text-[#60A5FA]'
                        : 'text-zinc-700 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-slate-200 pt-3 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <p className="truncate font-semibold text-zinc-800 dark:text-zinc-200">
              {username || hostname}
            </p>
            <p className="truncate font-mono">
              {hostname} · v{updateInfo?.currentVersion || '1.3.0'}
            </p>
          </div>
        </aside>

        {/* Right Detail Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-zinc-800">
            <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-100">
              {section === 'account' && 'Mi cuenta y perfil público'}
              {section === 'network' && 'Conexión y Red local (LAN)'}
              {section === 'appearance' && 'Apariencia e iluminación'}
              {section === 'notifications' && 'Notificaciones y Pings'}
              {section === 'updates' && 'Actualizaciones desde GitHub'}
              {section === 'systems' && 'Navegadores y Sistemas Operativos'}
            </h2>
            <div className="flex items-center gap-3">
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  {savedNotice}
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-zinc-600 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                title="Cerrar configuración (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {section === 'account' && (
              <div className="space-y-6">
                {/* Profile Card */}
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <div
                    className="relative z-0 h-16 bg-gradient-to-r from-[#EA7D00] to-[#F59E0B] dark:from-[#1374F6] dark:to-[#3B82F6]"
                    style={bannerColorDraft ? { background: bannerColorDraft } : undefined}
                  />
                  <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 px-5 pb-5">
                    <div className="relative z-10 -mt-8 flex items-end gap-3.5">
                      <div className="relative z-10 rounded-full border-4 border-slate-50 bg-slate-50 dark:border-[#0B0C10] dark:bg-[#0B0C10]">
                        <UserAvatar name={username || hostname} avatarUrl={avatarUrl} size="lg" />
                        <StatusDot
                          status={connected ? presenceStatus : 'offline'}
                          dndEnabled={dndEnabled}
                          size="lg"
                          borderClassName="border-slate-50 dark:border-[#0B0C10]"
                          className="absolute -right-0.5 -bottom-0.5"
                        />
                      </div>
                      <div className="pb-1 pt-2">
                        <p
                          className="text-base font-bold text-zinc-950 dark:text-zinc-100"
                          style={nameColorDraft ? { color: nameColorDraft } : undefined}
                        >
                          {username || hostname}
                        </p>
                        <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                          Equipo: {hostname} · {getPresenceMeta(connected ? presenceStatus : 'offline', dndEnabled).label}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#EA7D00] px-3 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]">
                        <Camera className="h-3.5 w-3.5" />
                        Subir foto
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleUploadAvatar}
                          className="hidden"
                        />
                      </label>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateProfile(username || hostname, '', bioDraft.trim(), bannerColorDraft, nameColorDraft);
                            flashSaved('Avatar restablecido a iniciales');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Preset Icons */}
                <div>
                  <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Iconos de avatar rápidos
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Todos los equipos conectados verán tu imagen, nombre, banner y colores al instante.
                  </p>
                  <div className="mt-3 grid grid-cols-4 gap-2.5 sm:grid-cols-8">
                    {AVATAR_PRESETS.map((preset) => {
                      const active = avatarUrl === preset.dataUrl;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset.dataUrl)}
                          title={preset.label}
                          className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors ${
                            active
                              ? 'border-[#EA7D00] bg-orange-50 dark:border-[#1374F6] dark:bg-[#1374F6]/15'
                              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700'
                          }`}
                        >
                          <img
                            src={preset.dataUrl}
                            alt={preset.label}
                            className="h-9 w-9 rounded-lg object-cover"
                          />
                          <span className="truncate text-[10px] font-medium text-zinc-700 dark:text-zinc-300">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Banner Color & Chat Name Color */}
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Color del banner de perfil
                      </p>
                      <button
                        type="button"
                        onClick={() => handleApplyBannerColor('')}
                        className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                      >
                        Por defecto
                      </button>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {PROFILE_COLOR_PRESETS.map((c) => (
                        <button
                          key={`banner-${c}`}
                          type="button"
                          onClick={() => handleApplyBannerColor(c)}
                          aria-label={`Banner ${c}`}
                          style={{ backgroundColor: c }}
                          className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 ${
                            bannerColorDraft.toUpperCase() === c
                              ? 'ring-2 ring-zinc-900 ring-offset-2 ring-offset-slate-50 dark:ring-white dark:ring-offset-[#0B0C10]'
                              : ''
                          }`}
                        />
                      ))}
                      <input
                        type="color"
                        value={bannerColorDraft || (theme === 'dark' ? '#1374F6' : '#EA7D00')}
                        onChange={(e) => handleApplyBannerColor(e.target.value)}
                        title="Elegir color personalizado para el banner"
                        className="h-6 w-8 cursor-pointer rounded border border-slate-300 bg-transparent p-0 dark:border-zinc-700"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Color de tu nombre en los chats
                      </p>
                      <button
                        type="button"
                        onClick={() => handleApplyNameColor('')}
                        className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                      >
                        Por defecto
                      </button>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {PROFILE_COLOR_PRESETS.map((c) => (
                        <button
                          key={`name-${c}`}
                          type="button"
                          onClick={() => handleApplyNameColor(c)}
                          aria-label={`Color de nombre ${c}`}
                          style={{ backgroundColor: c }}
                          className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 ${
                            nameColorDraft.toUpperCase() === c
                              ? 'ring-2 ring-zinc-900 ring-offset-2 ring-offset-slate-50 dark:ring-white dark:ring-offset-[#0B0C10]'
                              : ''
                          }`}
                        />
                      ))}
                      <input
                        type="color"
                        value={nameColorDraft || (theme === 'dark' ? '#3B82F6' : '#EA7D00')}
                        onChange={(e) => handleApplyNameColor(e.target.value)}
                        title="Elegir color personalizado para tu nombre en chats"
                        className="h-6 w-8 cursor-pointer rounded border border-slate-300 bg-transparent p-0 dark:border-zinc-700"
                      />
                    </div>
                  </div>
                </div>

                {/* Username & Bio Form */}
                <form
                  onSubmit={handleSaveAccount}
                  className="space-y-4 border-t border-slate-200 pt-5 dark:border-zinc-800"
                >
                  <div>
                    <label
                      htmlFor="settings-username"
                      className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      Nombre de usuario único en la red
                    </label>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <input
                        id="settings-username"
                        type="text"
                        maxLength={32}
                        required
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-[#1374F6]"
                      />
                        <button
                          type="button"
                          onClick={() => {
                            onResetUsername();
                            flashSaved('Nuevo código Anonimo_XXXXX asignado');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Nuevo Anonimo_XXXXX
                        </button>
                    </div>
                    {onUpdatePresence && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {(['online', 'idle', 'dnd', 'offline'] as const).map((st) => {
                          const meta = getPresenceMeta(st, false);
                          const active = presenceStatus === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => {
                                onUpdatePresence(st);
                                flashSaved(`Estado cambiado a ${meta.label}`);
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#EA7D00] bg-orange-50 text-zinc-950 dark:border-[#1374F6] dark:bg-[#1374F6]/15 dark:text-white'
                                  : 'border-slate-200 bg-white text-zinc-600 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                              }`}
                            >
                              <StatusDot status={st} size="xs" borderClassName="border-transparent" />
                              {meta.label}
                            </button>
                          );
                        })}
                        <label className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                          <input
                            type="checkbox"
                            checked={dndEnabled}
                            onChange={(e) => {
                              onUpdatePresence(presenceStatus, e.target.checked);
                              flashSaved(e.target.checked ? 'No molestar activado en paralelo' : 'No molestar desactivado');
                            }}
                            className="h-3.5 w-3.5 accent-[#ef4444]"
                          />
                          No molestar en paralelo
                        </label>
                      </div>
                    )}
                    {profileError && (
                      <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        {profileError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="settings-bio"
                      className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      Descripción pública (Sobre mí)
                    </label>
                    <textarea
                      id="settings-bio"
                      rows={2}
                      maxLength={160}
                      value={bioDraft}
                      onChange={(e) => setBioDraft(e.target.value)}
                      placeholder="Escribe una breve descripción que verán los demás al pinchar en tu perfil..."
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-[#1374F6]"
                    />
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {bioDraft.length}/160 caracteres
                      </span>
                      <button
                        type="submit"
                        className="rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                      >
                        Guardar perfil
                      </button>
                    </div>
                  </div>
                </form>

                {/* Private Self IP Row (Only visible to self!) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-zinc-950 dark:text-zinc-100">
                        Mi IP privada de este equipo
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        Privacidad activa: el resto de usuarios de la red nunca pueden ver tu dirección IP.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPrivateIp((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      {showPrivateIp ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {showPrivateIp ? 'Ocultar mi IP' : 'Mostrar mi IP'}
                    </button>
                  </div>
                  <p className="mt-2 font-mono text-xs text-zinc-800 dark:text-zinc-200">
                    {showPrivateIp ? privateLanIp : '•••.•••.•••.••• (oculta)'}
                  </p>
                </div>
              </div>
            )}

            {section === 'network' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500 dark:text-zinc-400">Estado de red local</span>
                    <span
                      className={`font-semibold ${
                        connected
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {connected
                        ? 'Conectado al servidor compartido de tu red'
                        : 'Sin servidor local conectado'}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-zinc-500 dark:text-zinc-400">Dirección del servidor</span>
                    <span className="font-mono text-zinc-800 dark:text-zinc-200">{hubUrl}</span>
                  </div>
                </div>

                {/* Paso 1: Hacer de Host */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-2 text-xs font-bold text-zinc-950 dark:text-white">
                        <Radio className="h-4 w-4 text-[#EA7D00] dark:text-[#1374F6]" />
                        Crear servidor de red local (Hacer de Host)
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                        Para conectar hasta 30+ PCs en la misma red local, abre{' '}
                        <span className="font-mono">lan-hub/iniciar-host-mac-linux.sh</span> (Linux/Mac) o{' '}
                        <span className="font-mono">.bat</span> (Windows) y comparte este código sin enseñar IPs.
                      </p>
                    </div>
                    {!hostSession ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await onStartHosting();
                          flashSaved('Modo Host activado');
                        }}
                        className="rounded-lg bg-[#EA7D00] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                      >
                        Empezar a hacer de Host
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onStopHosting();
                          flashSaved('Modo Host detenido');
                        }}
                        className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                      >
                        Dejar de hacer Host
                      </button>
                    )}
                  </div>

                  {hostSession && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-zinc-800 dark:bg-[#17181E]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                            Comparte este código con los demás ordenadores
                          </span>
                          <p className="font-mono text-lg font-extrabold tracking-wider text-[#EA7D00] dark:text-[#3B82F6]">
                            {hostSession.lanCode || hostSession.code}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard
                              ?.writeText(hostSession.lanCode || hostSession.code)
                              .catch(() => {});
                            setCopiedCode(true);
                            window.setTimeout(() => setCopiedCode(false), 1800);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        >
                          {copiedCode ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedCode ? '¡Copiado!' : 'Copiar código'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Paso 2: Entrar al chat de otro ordenador */}
                <form
                  onSubmit={handleConnectIp}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]"
                >
                  <label
                    htmlFor="settings-hub-ip"
                    className="block text-xs font-bold text-zinc-950 dark:text-white"
                  >
                    Unirme al servidor de la red local
                  </label>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    Pega el código del Host (ej. <span className="font-mono">LC-3K8X9M</span>) o dirección del servidor.
                  </p>
                  <div className="flex gap-2">
                    <input
                      id="settings-hub-ip"
                      type="text"
                      value={ipDraft}
                      onChange={(e) => setIpDraft(e.target.value)}
                      placeholder="Ej: LC-3K8X9M, HOST-XXXXXX o localhost:3980"
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-[#1374F6]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                    >
                      Conectar
                    </button>
                  </div>
                  {(ipWarning || hubError) && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {ipWarning || hubError}
                    </p>
                  )}
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        onResetHub();
                        setIpDraft(window.location.origin);
                        setIpWarning(null);
                        flashSaved('Restaurado servidor actual');
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Volver al servidor actual
                    </button>
                  </div>
                </form>
              </div>
            )}

            {section === 'appearance' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Elige el tema de la aplicación y la extensión: modo oscuro (negro + azul) o modo claro (blanco + naranja). Cambia también el logo y los puntos de no leídos.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (theme !== 'dark') onToggleTheme();
                    }}
                    className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors ${
                      theme === 'dark'
                        ? 'border-[#1374F6] bg-[#1374F6]/10'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-[#09090B] text-[#1374F6]">
                      <Moon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-zinc-950 dark:text-zinc-100">
                        Oscuro (Negro y Azul)
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Logo oscuro + puntos azules
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (theme !== 'light') onToggleTheme();
                    }}
                    className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors ${
                      theme === 'light'
                        ? 'border-[#EA7D00] bg-orange-50'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#EA7D00]">
                      <Sun className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-zinc-950 dark:text-zinc-100">
                        Claro (Blanco y Naranja)
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Logo claro + puntos naranjas
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {section === 'notifications' && (
              <div className="space-y-3">
                {[
                  {
                    id: 'ping',
                    title: 'Avisos de Ping directo',
                    desc: 'Muestra un aviso destacado cuando otro usuario te hace ping desde el menú contextual.',
                    value: pingPopupEnabled,
                    onToggle: () => {
                      const next = !pingPopupEnabled;
                      setPingPopupEnabled(next);
                      writePersistedValue('loop_notify_ping', next ? '1' : '0');
                      flashSaved('Preferencia guardada');
                    }
                  },
                  {
                    id: 'dots',
                    title: 'Indicadores de mensajes no leídos',
                    desc: 'Muestra pin rojo en el rail lateral y punto azul/naranja junto al usuario cuando hay mensajes nuevos.',
                    value: unreadDotEnabled,
                    onToggle: () => {
                      const next = !unreadDotEnabled;
                      setUnreadDotEnabled(next);
                      writePersistedValue('loop_notify_dots', next ? '1' : '0');
                      flashSaved('Preferencia guardada');
                    }
                  },
                  {
                    id: 'sound',
                    title: 'Sonido suave de aviso',
                    desc: 'Emite un tono sutil cuando llega un ping o un mensaje directo.',
                    value: soundEnabled,
                    onToggle: () => {
                      const next = !soundEnabled;
                      setSoundEnabled(next);
                      writePersistedValue('loop_notify_sound', next ? '1' : '0');
                      flashSaved('Preferencia guardada');
                    }
                  }
                ].map((opt) => (
                  <div
                    key={opt.id}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]"
                  >
                    <div>
                      <p className="text-sm font-bold text-zinc-950 dark:text-zinc-100">
                        {opt.title}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{opt.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={opt.onToggle}
                      className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors ${
                        opt.value
                          ? 'bg-[#EA7D00] dark:bg-[#1374F6]'
                          : 'bg-slate-300 dark:bg-zinc-700'
                      }`}
                      aria-pressed={opt.value}
                    >
                      <span
                        className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                          opt.value ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {section === 'updates' && (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Al abrir la extensión se muestra el cargador animado con el logo de Loop Chat mientras conecta a la red local y comprueba versiones superiores en{' '}
                  <span className="font-mono text-zinc-800 dark:text-zinc-200">
                    github.com/LoopDesk-Dev/Loop-Chat
                  </span>.
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500 dark:text-zinc-400">Versión instalada</span>
                    <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      v{updateInfo?.currentVersion || '1.3.0'}
                    </span>
                  </div>
                  {updateInfo && (
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">Última en GitHub</span>
                      <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        v{updateInfo.latestVersion}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleCheckUpdates}
                    disabled={checkingUpdate}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] disabled:opacity-55 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    Comprobar GitHub ahora
                  </button>
                  {updateInfo?.hasUpdate && (
                    <a
                      href={updateInfo.downloadUrl || updateInfo.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Actualizar a v{updateInfo.latestVersion}
                    </a>
                  )}
                  <a
                    href="https://github.com/LoopDesk-Dev/Loop-Chat/releases"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Ir a GitHub
                  </a>
                </div>
              </div>
            )}

            {section === 'systems' && (
              <div className="space-y-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <p className="font-bold text-zinc-950 dark:text-zinc-100">
                    Compatibilidad multi-navegador
                  </p>
                  <p className="mt-1">
                    La extensión usa un adaptador unificado <span className="font-mono">browser / chrome</span> compatible con Chrome, Opera, Edge, Brave, Vivaldi, Firefox (MV3) y Safari Web Extensions.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#0B0C10]">
                  <p className="font-bold text-zinc-950 dark:text-zinc-100">
                    Linux y Windows en la misma LAN
                  </p>
                  <p className="mt-1">
                    Ejecuta <span className="font-mono">iniciar-host-mac-linux.sh</span> en tus PCs Linux o <span className="font-mono">iniciar-host-windows.bat</span> en Windows. Solo requiere Node.js, sin dependencias externas ni configuración compleja.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
