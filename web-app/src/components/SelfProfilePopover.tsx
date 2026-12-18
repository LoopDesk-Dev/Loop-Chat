import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Pencil } from 'lucide-react';
import type { PeerStatus } from '../types/chat';
import { getPresenceMeta, resolveEffectiveStatus } from '../utils/presence';
import { UserAvatar } from './UserAvatar';

interface StatusDotProps {
  status?: PeerStatus | string;
  dndEnabled?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  borderClassName?: string;
  className?: string;
}

export function StatusDot({
  status,
  dndEnabled,
  size = 'sm',
  borderClassName = 'border-white dark:border-[#111216]',
  className = ''
}: StatusDotProps) {
  const effective = resolveEffectiveStatus(status, dndEnabled);
  const sizeClass =
    size === 'xs'
      ? 'h-2.5 w-2.5 border-[1.5px]'
      : size === 'sm'
        ? 'h-3 w-3 border-2'
        : size === 'md'
          ? 'h-3.5 w-3.5 border-2'
          : 'h-4 w-4 border-2';

  const colorClass =
    effective === 'online'
      ? 'bg-[#22c55e]'
      : effective === 'idle'
        ? 'bg-[#f59e0b]'
        : effective === 'dnd'
          ? 'bg-[#ef4444]'
          : 'bg-zinc-500';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full ${sizeClass} ${borderClassName} ${colorClass} ${className}`}
      aria-label={getPresenceMeta(status, dndEnabled).label}
    >
      {effective === 'dnd' && (
        <span className="block h-[2px] w-[60%] rounded-full bg-white" />
      )}
    </span>
  );
}

interface SelfProfilePopoverProps {
  open: boolean;
  onClose: () => void;
  username: string;
  hostname: string;
  bio: string;
  avatarUrl: string;
  bannerColor?: string;
  nameColor?: string;
  connected: boolean;
  presenceStatus: PeerStatus;
  dndEnabled: boolean;
  onUpdatePresence: (status: PeerStatus, dndEnabled?: boolean) => void;
  onEditProfile: () => void;
  compact?: boolean;
}

const STATUS_OPTIONS: Array<{
  id: PeerStatus;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'online',
    title: 'Conectado (En línea)',
    subtitle: 'Extensión activa en la red'
  },
  {
    id: 'idle',
    title: 'Ausente',
    subtitle: 'PC encendido sin extensión o ausente'
  },
  {
    id: 'dnd',
    title: 'No molestar',
    subtitle: 'No recibirás avisos ni pings'
  },
  {
    id: 'offline',
    title: 'Desconectado (Invisible)',
    subtitle: 'Aparecerás desconectado'
  }
];

export function SelfProfilePopover({
  open,
  onClose,
  username,
  hostname,
  bio,
  avatarUrl,
  bannerColor = '',
  nameColor = '',
  connected,
  presenceStatus,
  dndEnabled,
  onUpdatePresence,
  onEditProfile,
  compact = false
}: SelfProfilePopoverProps) {
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setSubmenuOpen(false);
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        const dockTrigger = (e.target as HTMLElement).closest('[data-self-dock-trigger]');
        if (!dockTrigger) onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const shownStatus: PeerStatus = connected ? presenceStatus : 'offline';
  const effectiveMeta = getPresenceMeta(shownStatus, dndEnabled);

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label="Mi perfil y estado"
      onClick={(e) => e.stopPropagation()}
      className={`absolute ${
        compact ? 'bottom-[68px] left-2 w-[274px]' : 'bottom-[78px] left-2.5 w-[314px]'
      } z-40 rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/[0.1] dark:bg-[#111216]`}
    >
      {/* Banner */}
      <div
        className="relative z-0 h-16 rounded-t-2xl bg-gradient-to-r from-[#EA7D00] to-[#F59E0B] dark:from-[#1374F6] dark:to-[#3B82F6]"
        style={bannerColor ? { background: bannerColor } : undefined}
      />

      {/* Profile Content */}
      <div className="relative z-10 px-4 pb-4">
        <div className="relative z-10 -mt-8 mb-2.5 inline-block rounded-full border-4 border-white bg-white dark:border-[#111216] dark:bg-[#111216]">
          <div className="relative">
            <UserAvatar name={username || hostname} avatarUrl={avatarUrl} size="lg" />
            <StatusDot
              status={shownStatus}
              dndEnabled={dndEnabled}
              size="lg"
              borderClassName="border-white dark:border-[#111216]"
              className="absolute -right-0.5 -bottom-0.5"
            />
          </div>
        </div>

        <p
          className="truncate text-[15px] font-extrabold text-zinc-950 dark:text-white"
          style={nameColor ? { color: nameColor } : undefined}
        >
          {username || hostname}
        </p>
        <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
          @{username || hostname} · {hostname}
        </p>

        <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-zinc-700 dark:border-white/[0.06] dark:bg-[#191B22] dark:text-zinc-300">
          {bio || 'Tu identidad se guarda automáticamente entre actualizaciones.'}
        </p>

        <button
          type="button"
          onClick={() => {
            onClose();
            onEditProfile();
          }}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EA7D00] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
        >
          <Pencil className="h-3.5 w-3.5" />
          Editar perfil
        </button>

        {/* Discord-style Status & Parallel DND Card */}
        <div className="relative mt-2.5 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 dark:divide-white/[0.06] dark:border-white/[0.06] dark:bg-[#191B22]">
          <button
            type="button"
            onClick={() => setSubmenuOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.04]"
          >
            <span className="flex items-center gap-2.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <StatusDot
                status={shownStatus}
                dndEnabled={dndEnabled}
                size="sm"
                borderClassName="border-transparent"
              />
              <span>{effectiveMeta.label}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-zinc-400" />
          </button>

          <label
            title="Silencia avisos y pings a la vez que mantienes tu estado"
            className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5"
          >
            <span className="flex items-center gap-2.5">
              <StatusDot status="dnd" size="sm" borderClassName="border-transparent" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  No molestar
                </span>
                <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                  Silenciar avisos en paralelo
                </span>
              </span>
            </span>
            <input
              type="checkbox"
              checked={dndEnabled}
              onChange={(e) => onUpdatePresence(presenceStatus, e.target.checked)}
              className="h-4 w-4 accent-[#ef4444]"
            />
          </label>

          {/* Floating 4-State Submenu */}
          {submenuOpen && (
            <div className="absolute right-0 bottom-full left-0 mb-2 space-y-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl sm:bottom-0 sm:left-full sm:mb-0 sm:ml-2 sm:w-[248px] dark:border-white/[0.1] dark:bg-[#181A20]">
              {STATUS_OPTIONS.map((opt) => {
                const selected = presenceStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onUpdatePresence(opt.id);
                      setSubmenuOpen(false);
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'bg-orange-50 text-zinc-950 dark:bg-[#232630] dark:text-white'
                        : 'text-zinc-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <StatusDot
                      status={opt.id}
                      size="sm"
                      borderClassName="border-transparent"
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold leading-tight">{opt.title}</span>
                      <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                        {opt.subtitle}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
