import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Camera,
  Check,
  Download,
  FolderPlus,
  GitBranch,
  GripHorizontal,
  Hash,
  ImagePlus,
  Laptop,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings,
  Smile,
  Tag,
  UserCheck,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { useLoopChat } from '../hooks/useLoopChat';
import type { ChatAttachment, ChatMessage, MiniGroup, Peer, ReplyReference } from '../types/chat';
import { processSelectedFiles } from '../utils/attachments';
import { sanitizeHexColor } from '../utils/colors';
import { readPersistedValue, removePersistedValue, writePersistedValue } from '../utils/cookies';
import { getPresenceMeta, resolveEffectiveStatus, sortPeersByPresence } from '../utils/presence';
import { AccountSettingsModal, type SettingsSection } from './AccountSettingsModal';
import {
  ComposerPendingBar,
  ImageLightboxModal,
  MessageExtras,
  MessageHoverToolbar,
  MessageReplyQuote,
  QuickEmojiPopover
} from './MessageMedia';
import { SelfProfilePopover, StatusDot } from './SelfProfilePopover';
import { resizeImageToAvatar, UserAvatar } from './UserAvatar';

interface ExtensionPreviewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGoToWorkspace: () => void;
  onGoToInstall: () => void;
  onDownloadZip: () => void;
  onDownloadGitHubZip: () => void;
  downloadingZip?: boolean;
  downloadingRepoZip?: boolean;
}

const CAT_COLORS = ['#1374F6', '#EA7D00', '#10B981', '#EC4899', '#8B5CF6'];

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function ExtensionPreview({
  theme,
  onToggleTheme,
  onGoToWorkspace,
  onGoToInstall,
  onDownloadZip,
  onDownloadGitHubZip,
  downloadingZip = false,
  downloadingRepoZip = false
}: ExtensionPreviewProps) {
  const [overlayOpen, setOverlayOpen] = useState(true);
  const [splashVisible, setSplashVisible] = useState(true);
  const [simulatedSite, setSimulatedSite] = useState<'docs' | 'github' | 'panel'>('docs');
  const [activeView, setActiveView] = useState<string>('group'); // 'friends' | 'devices' | 'group' | 'dm:<id>' | 'mg:<id>' | 'forum:<id>'
  const [friendsTab, setFriendsTab] = useState<'online' | 'all' | 'pending' | 'add'>('online');
  const [peerFilter, setPeerFilter] = useState('');
  const [friendNameInput, setFriendNameInput] = useState('');
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [showMemberDrawer, setShowMemberDrawer] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('account');
  const [selfPopoverOpen, setSelfPopoverOpen] = useState(false);

  const [dmModalOpen, setDmModalOpen] = useState(false);
  const [dmModalTab, setDmModalTab] = useState<'dm' | 'mg'>('dm');
  const [dmSearch, setDmSearch] = useState('');
  const [mgName, setMgName] = useState('');
  const [mgMembers, setMgMembers] = useState<string[]>([]);

  const [editMg, setEditMg] = useState<MiniGroup | null>(null);
  const [editMgName, setEditMgName] = useState('');
  const [editMgAvatar, setEditMgAvatar] = useState<string | undefined>(undefined);

  const [newForumOpen, setNewForumOpen] = useState(false);
  const [newForumTitle, setNewForumTitle] = useState('');
  const [newForumDesc, setNewForumDesc] = useState('');
  const [newForumIcon, setNewForumIcon] = useState<string | undefined>(undefined);

  const [contextMenu, setContextMenu] = useState<{ peerId: string; x: number; y: number } | null>(
    null
  );
  const [profilePeerId, setProfilePeerId] = useState<string | null>(null);
  const [motePeerId, setMotePeerId] = useState<string | null>(null);
  const [moteDraft, setMoteDraft] = useState('');
  const [catPeerId, setCatPeerId] = useState<string | null>(null);
  const [catNameDraft, setCatNameDraft] = useState('');
  const [catColorDraft, setCatColorDraft] = useState(CAT_COLORS[0]);

  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [replyTarget, setReplyTarget] = useState<ReplyReference | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; caption: string } | null>(null);

  const [winSize, setWinSize] = useState<{ width: number; height: number }>(() => {
    try {
      const raw = readPersistedValue('loop_ext_win_size');
      if (raw) {
        const parsed = JSON.parse(raw) as { width?: number; height?: number };
        if (parsed.width && parsed.height) {
          return {
            width: Math.max(400, Math.min(940, parsed.width)),
            height: Math.max(410, Math.min(620, parsed.height))
          };
        }
      }
    } catch {
      // ignore
    }
    return { width: 760, height: 530 };
  });

  const [winPos, setWinPos] = useState<{ left: number; top: number } | null>(() => {
    try {
      const raw = readPersistedValue('loop_ext_win_pos');
      if (raw) {
        const parsed = JSON.parse(raw) as { left?: number; top?: number };
        if (typeof parsed.left === 'number' && typeof parsed.top === 'number') {
          return { left: parsed.left, top: parsed.top };
        }
      }
    } catch {
      // ignore
    }
    return null;
  });

  const interactionRef = useRef<{
    mode:
      | 'drag'
      | 'resize-n'
      | 'resize-s'
      | 'resize-e'
      | 'resize-w'
      | 'resize-nw'
      | 'resize-ne'
      | 'resize-sw'
      | 'resize-se'
      | null;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    origW: number;
    origH: number;
  }>({ mode: null, startX: 0, startY: 0, origLeft: 0, origTop: 0, origW: 760, origH: 530 });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const windowRef = useRef<HTMLDivElement | null>(null);
  const headerToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);

  const extChat = useLoopChat({
    storagePrefix: 'loop_ext_preview',
    defaultBrowserLabel: 'Extensión Loop Chat',
    hostnameSuffix: '-Ext',
    requireOnboarding: false
  });

  useEffect(() => {
    if (!overlayOpen) return;
    setSplashVisible(true);
    const t = window.setTimeout(() => setSplashVisible(false), 750);
    return () => clearTimeout(t);
  }, [overlayOpen]);

  useEffect(() => {
    if (!winPos && viewportRef.current) {
      const vw = viewportRef.current.clientWidth;
      const vh = viewportRef.current.clientHeight;
      const initW = Math.min(winSize.width, vw - 24);
      const initH = Math.min(winSize.height, vh - 96);
      setWinPos({
        left: Math.max(12, vw - initW - 20),
        top: Math.max(54, vh - initH - 80)
      });
    }
  }, [winPos, winSize.width, winSize.height]);

  useEffect(() => {
    setReplyTarget(null);
    setPendingAttachments([]);
    setComposerError(null);
    setEmojiOpen(false);
    extChat.markChannelRead(activeView);
  }, [activeView]);

  useEffect(() => {
    const closeCtx = () => setContextMenu(null);
    window.addEventListener('click', closeCtx);
    return () => window.removeEventListener('click', closeCtx);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxImage) setLightboxImage(null);
        else if (emojiOpen) setEmojiOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (overlayOpen) setOverlayOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage, emojiOpen, settingsOpen, overlayOpen]);

  const logoSrc =
    theme === 'dark'
      ? '/assets/aistudio/LoopChat01_f29c3a21.png'
      : '/assets/aistudio/LoopChat02_71bba67c.png';

  const getDisplayName = (peer: { id: string; username: string }) =>
    extChat.nicknamesByPeerId[peer.id] || peer.username;

  const otherPeers = useMemo(() => {
    const seen = new Set<string>();
    const res: Peer[] = [];
    for (const p of extChat.peers) {
      if (p.id === extChat.selfId || seen.has(p.id)) continue;
      seen.add(p.id);
      res.push(p);
    }
    return sortPeersByPresence(res);
  }, [extChat.peers, extChat.selfId]);

  const friendIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of extChat.friendRequests) {
      if (r.status === 'accepted') {
        if (r.fromId === extChat.selfId) set.add(r.toId);
        if (r.toId === extChat.selfId) set.add(r.fromId);
      }
    }
    return set;
  }, [extChat.friendRequests, extChat.selfId]);

  const pendingIncoming = useMemo(
    () =>
      extChat.friendRequests.filter((r) => r.status === 'pending' && r.toId === extChat.selfId),
    [extChat.friendRequests, extChat.selfId]
  );

  const sortedDms = useMemo(() => {
    return otherPeers
      .filter((p) => !extChat.closedDmIds.includes(p.id))
      .sort((a, b) => {
        const diff = (extChat.lastActivityByDm[b.id] || 0) - (extChat.lastActivityByDm[a.id] || 0);
        if (diff !== 0) return diff;
        return (a.status === 'offline' ? 1 : 0) - (b.status === 'offline' ? 1 : 0);
      });
  }, [otherPeers, extChat.closedDmIds, extChat.lastActivityByDm]);

  const activePeer = useMemo(
    () =>
      activeView.startsWith('dm:')
        ? extChat.peers.find((p) => p.id === activeView.slice(3)) || null
        : null,
    [activeView, extChat.peers]
  );

  const activeMg = useMemo(
    () =>
      activeView.startsWith('mg:')
        ? extChat.miniGroups.find((g) => g.id === activeView.slice(3)) || null
        : null,
    [activeView, extChat.miniGroups]
  );

  const activeForum = useMemo(
    () =>
      activeView.startsWith('forum:')
        ? extChat.forums.find((f) => f.id === activeView.slice(6)) || null
        : null,
    [activeView, extChat.forums]
  );

  const profilePeer = useMemo(
    () => (profilePeerId ? extChat.peers.find((p) => p.id === profilePeerId) || null : null),
    [profilePeerId, extChat.peers]
  );

  const rawMessages = useMemo(() => {
    if (activeView === 'group') return extChat.groupMessages;
    if (activePeer) {
      return extChat.dmMessages.filter(
        (m) =>
          (m.senderId === extChat.selfId && m.recipientId === activePeer.id) ||
          (m.senderId === activePeer.id && m.recipientId === extChat.selfId)
      );
    }
    if (activeMg) return activeMg.messages;
    if (activeForum) {
      return activeForum.posts.map(
        (p): ChatMessage => ({
          id: p.id,
          channel: 'group',
          senderId: p.authorId,
          senderName: p.authorName,
          senderHostname: p.authorHostname,
          senderAvatar: p.authorAvatar,
          senderNameColor: p.authorNameColor,
          text: p.text,
          attachments: p.attachments,
          replyTo: p.replyTo,
          reactions: p.reactions,
          timestamp: p.timestamp,
          kind: 'message'
        })
      );
    }
    return [];
  }, [activeView, activePeer, activeMg, activeForum, extChat.groupMessages, extChat.dmMessages, extChat.selfId]);

  const visibleMessages = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return rawMessages;
    return rawMessages.filter(
      (m) => m.text.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q)
    );
  }, [rawMessages, chatSearchQuery]);

  const selectView = (next: string) => {
    setActiveView(next);
    if (next.startsWith('dm:')) {
      const pid = next.slice(3);
      extChat.reopenDm(pid);
      extChat.startP2PSession(pid);
    }
    extChat.markChannelRead(next);
  };

  const clampGeometry = (left: number, top: number, width: number, height: number) => {
    const vw = viewportRef.current?.clientWidth || 1000;
    const vh = viewportRef.current?.clientHeight || 700;
    const w = Math.max(400, Math.min(vw - 24, width));
    const h = Math.max(410, Math.min(vh - 64, height));
    const l = Math.max(12, Math.min(vw - w - 12, left));
    const t = Math.max(52, Math.min(vh - h - 12, top));
    return { left: Math.round(l), top: Math.round(t), width: Math.round(w), height: Math.round(h) };
  };

  const beginWindowInteraction = (
    mode:
      | 'drag'
      | 'resize-n'
      | 'resize-s'
      | 'resize-e'
      | 'resize-w'
      | 'resize-nw'
      | 'resize-ne'
      | 'resize-sw'
      | 'resize-se',
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (mode === 'drag' && (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const vw = viewportRef.current?.clientWidth || 1000;
    const vh = viewportRef.current?.clientHeight || 700;
    const currentLeft = winPos ? winPos.left : Math.max(12, vw - winSize.width - 20);
    const currentTop = winPos ? winPos.top : Math.max(54, vh - winSize.height - 80);
    interactionRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: currentLeft,
      origTop: currentTop,
      origW: winSize.width,
      origH: winSize.height
    };
  };

  const moveWindowInteraction = (e: React.PointerEvent<HTMLElement>) => {
    const st = interactionRef.current;
    if (!st.mode) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const vw = viewportRef.current?.clientWidth || 1000;
    const vh = viewportRef.current?.clientHeight || 700;

    if (st.mode === 'drag') {
      const next = clampGeometry(st.origLeft + dx, st.origTop + dy, st.origW, st.origH);
      setWinPos({ left: next.left, top: next.top });
      return;
    }

    let nextLeft = st.origLeft;
    let nextTop = st.origTop;
    let nextW = st.origW;
    let nextH = st.origH;

    if (st.mode === 'resize-e' || st.mode === 'resize-se' || st.mode === 'resize-ne') {
      nextW = Math.min(vw - st.origLeft - 12, Math.max(400, st.origW + dx));
    }
    if (st.mode === 'resize-w' || st.mode === 'resize-sw' || st.mode === 'resize-nw') {
      const rightEdge = st.origLeft + st.origW;
      const clampedW = Math.min(rightEdge - 12, Math.max(400, st.origW - dx));
      nextW = clampedW;
      nextLeft = rightEdge - clampedW;
    }
    if (st.mode === 'resize-s' || st.mode === 'resize-se' || st.mode === 'resize-sw') {
      nextH = Math.min(vh - st.origTop - 12, Math.max(410, st.origH + dy));
    }
    if (st.mode === 'resize-n' || st.mode === 'resize-ne' || st.mode === 'resize-nw') {
      const bottomEdge = st.origTop + st.origH;
      const clampedH = Math.min(bottomEdge - 52, Math.max(410, st.origH - dy));
      nextH = clampedH;
      nextTop = bottomEdge - clampedH;
    }

    const next = clampGeometry(nextLeft, nextTop, nextW, nextH);
    setWinPos({ left: next.left, top: next.top });
    setWinSize({ width: next.width, height: next.height });
  };

  const endWindowInteraction = (e: React.PointerEvent<HTMLElement>) => {
    if (!interactionRef.current.mode) return;
    interactionRef.current.mode = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (winPos) writePersistedValue('loop_ext_win_pos', JSON.stringify(winPos));
    writePersistedValue('loop_ext_win_size', JSON.stringify(winSize));
  };

  const resetWindowLayout = () => {
    removePersistedValue('loop_ext_win_pos');
    removePersistedValue('loop_ext_win_size');
    setWinSize({ width: 760, height: 530 });
    setWinPos(null);
  };

  const attachFiles = async (files: FileList | File[]) => {
    setComposerError(null);
    const { attachments, error } = await processSelectedFiles(files, pendingAttachments.length);
    if (attachments.length > 0) {
      setPendingAttachments((prev) => [...prev, ...attachments].slice(0, 3));
    }
    if (error) setComposerError(error);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await attachFiles(files);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!draft.trim() && pendingAttachments.length === 0) || !extChat.connected) return;
    const atts = pendingAttachments.length > 0 ? pendingAttachments : undefined;
    const rep = replyTarget || undefined;
    if (activeView === 'group') {
      extChat.sendGroupMessage(draft.trim(), atts, rep);
    } else if (activePeer) {
      extChat.sendDirectMessage(activePeer.id, draft.trim(), atts, rep);
    } else if (activeMg) {
      extChat.sendMiniGroupMessage(activeMg.id, draft.trim(), atts, rep);
    } else if (activeForum) {
      extChat.postInForum(activeForum.id, draft.trim(), atts, rep);
    }
    setDraft('');
    setPendingAttachments([]);
    setReplyTarget(null);
    setComposerError(null);
    setEmojiOpen(false);
    window.setTimeout(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    }, 30);
  };

  const hotbarContext = useMemo(() => {
    if (activeView === 'friends') return 'Amigos';
    if (activeView === 'devices') return 'Equipos';
    if (activeView === 'group') return '#general';
    if (activePeer) return getDisplayName(activePeer);
    if (activeMg) return activeMg.name;
    if (activeForum) return activeForum.title;
    return 'Chats';
  }, [activeView, activePeer, activeMg, activeForum, extChat.nicknamesByPeerId]);

  const showComposer =
    activeView === 'group' || Boolean(activePeer) || Boolean(activeMg) || Boolean(activeForum);
  const unreadDotColor = theme === 'dark' ? 'bg-[#1374F6]' : 'bg-[#EA7D00]';
  const railUnreadEntries = Object.entries(extChat.unreadSenders).filter(([, v]) => v.count > 0);

  const siteUrl =
    simulatedSite === 'docs'
      ? 'https://intranet.oficina.local/documentacion'
      : simulatedSite === 'github'
        ? 'https://github.com/LoopDesk-Dev/Loop-Chat'
        : 'https://panel.proyecto.local/tablero';

  return (
    <div className="mx-auto max-w-[1380px] px-6 py-7">
      {/* Intro Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-100 text-balance">
            Loop Chat v1.3.0 — Extensión flotante multi-navegador
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            Asignación automática de identidad persistente (<span className="font-mono">Anonimo_XXXXX</span>), selector de 4 estados (<span className="font-semibold">Conectado, Ausente, No molestar, Desconectado</span>), banner y color de nombre personalizables en chats, barra arrastrable con botón cerrar, 8 bordes estirables y privacidad total de IPs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={downloadingZip}
            className="inline-flex items-center gap-2 rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#CF6D00] disabled:opacity-60 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {downloadingZip ? 'Empaquetando...' : 'ZIP Extensión v1.3.0'}
          </button>
          <button
            type="button"
            onClick={onDownloadGitHubZip}
            disabled={downloadingRepoZip}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <GitBranch className="h-3.5 w-3.5" />
            {downloadingRepoZip ? 'Generando...' : 'ZIP GitHub Repo'}
          </button>
          <button
            type="button"
            onClick={onGoToInstall}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            Guía y Orden GitHub
          </button>
        </div>
      </div>

      {/* Simulated Browser Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={(e) => {
          if (!overlayOpen || interactionRef.current.mode || lightboxImage || settingsOpen) return;
          const target = e.target as Node;
          if (
            windowRef.current?.contains(target) ||
            headerToggleBtnRef.current?.contains(target)
          ) {
            return;
          }
          setOverlayOpen(false);
        }}
        className="relative min-h-[710px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-[#0B0D12]"
      >
        {/* Browser Address Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-100 px-4 py-2.5 dark:border-zinc-800 dark:bg-[#09090B]">
          <div className="flex items-center gap-1.5">
            {(['docs', 'github', 'panel'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSimulatedSite(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  simulatedSite === key
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {key === 'docs' ? 'Documentación' : key === 'github' ? 'GitHub Repo' : 'Panel Interno'}
              </button>
            ))}
          </div>

          <div className="min-w-0 flex-1 max-w-md rounded-md border border-slate-200 bg-white px-3 py-1 font-mono text-xs text-zinc-600 truncate dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            {siteUrl}
          </div>

          <div className="flex items-center gap-2">
            {(winPos || winSize.width !== 760 || winSize.height !== 530) && (
              <button
                type="button"
                onClick={resetWindowLayout}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                Restablecer
              </button>
            )}
            <button
              ref={headerToggleBtnRef}
              type="button"
              onClick={() => setOverlayOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 whitespace-nowrap"
            >
              <img src={logoSrc} alt="" className="h-4 w-4 object-contain" />
              {overlayOpen ? 'Ocultar extensión' : 'Abrir extensión'}
            </button>
          </div>
        </div>

        {/* Underlying Webpage Content */}
        <div className="p-8">
          <div className="max-w-md space-y-4">
            <p className="text-xs font-semibold text-[#EA7D00] dark:text-[#3B82F6]">
              Página activa en el navegador
            </p>
            <h2 className="text-2xl font-bold text-zinc-950 dark:text-zinc-100">
              {simulatedSite === 'docs' && 'Portal de documentación interna'}
              {simulatedSite === 'github' && 'LoopDesk-Dev / Loop-Chat'}
              {simulatedSite === 'panel' && 'Tablero de operaciones Linux / Windows'}
            </h2>
            <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Mueve la ventana arrastrando desde arriba, escala cualquier borde, cierra con el botón <span className="font-mono font-semibold">✕</span> o pincha fuera de la extensión cuando quieras ocultarla.
            </p>
            <button
              type="button"
              onClick={onGoToWorkspace}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Abrir vista completa de Chat en red
            </button>
          </div>
        </div>

        {/* DRAGGABLE & RESIZABLE FLOATING EXTENSION WINDOW */}
        <div className="pointer-events-none absolute inset-0">
          {overlayOpen && (
            <div
              ref={windowRef}
              style={{
                left: `${winPos ? winPos.left : 200}px`,
                top: `${winPos ? winPos.top : 64}px`,
                width: `${winSize.width}px`,
                height: `${winSize.height}px`,
                colorScheme: theme === 'light' ? 'only light' : 'dark'
              }}
              className="pointer-events-auto absolute flex max-w-[calc(100%-24px)] max-h-[calc(100%-64px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl transition-opacity duration-200 dark:border-white/[0.08] dark:bg-[#0B0C0E]"
            >
              {/* CLEAN DRAG TITLEBAR: Logo + Loop Chat | <Context> + Close button */}
              <div
                onPointerDown={(e) => beginWindowInteraction('drag', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="flex h-9 shrink-0 cursor-grab items-center justify-between gap-2 border-b border-slate-200 bg-[#E6E9EF] px-3 select-none active:cursor-grabbing dark:border-white/[0.06] dark:bg-[#090A0D]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <img src={logoSrc} alt="Loop Chat" className="h-4 w-4 shrink-0 object-contain" />
                  <span className="truncate text-xs font-bold text-zinc-950 dark:text-white">
                    Loop Chat | {hotbarContext}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                    v1.3.0
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setOverlayOpen(false)}
                    title="Cerrar ventana"
                    aria-label="Cerrar"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-red-500/15 hover:text-red-500 dark:text-zinc-400 dark:hover:text-red-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Animated Logo Splash Loader (Requirement 10) */}
              {splashVisible ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-white dark:bg-[#0B0C0E]">
                  <img src={logoSrc} alt="Loop Chat" className="h-14 w-14 animate-pulse object-contain" />
                  <p className="text-xs font-bold text-zinc-900 dark:text-white">
                    Conectando con la red local y GitHub...
                  </p>
                </div>
              ) : (
                <div className="relative flex min-h-0 flex-1">
                  {/* Col 1: Guilds Rail */}
                  <div className="flex w-[60px] shrink-0 flex-col items-center justify-between overflow-y-auto bg-[#E6E9EF] py-2.5 pb-16 dark:bg-[#0B0C0E]">
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectView('group')}
                        title="Loop Chat · #general y Chats"
                        className={`relative flex h-10 w-10 items-center justify-center transition-all ${
                          activeView === 'group' ||
                          activeView === 'friends' ||
                          activeView === 'devices' ||
                          activeView.startsWith('dm:') ||
                          activeView.startsWith('mg:')
                            ? 'rounded-[13px] bg-white ring-2 ring-[#EA7D00] dark:bg-[#151822] dark:ring-[#1374F6]'
                            : 'rounded-full bg-white hover:rounded-[13px] dark:bg-[#1A1C23]'
                        }`}
                      >
                        <img src={logoSrc} alt="" className="h-6 w-6 object-contain" />
                      </button>

                      {/* Unread Senders with Red Count Badge */}
                      {railUnreadEntries.length > 0 && (
                        <>
                          <div className="h-[2px] w-7 rounded-full bg-slate-300 dark:bg-white/10" />
                          {railUnreadEntries.map(([sid, meta]) => {
                            const peer = extChat.peers.find((p) => p.id === sid);
                            if (!peer) return null;
                            return (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => selectView(meta.channelKey)}
                                className="relative flex h-10 w-10 items-center justify-center rounded-full"
                              >
                                <UserAvatar
                                  name={getDisplayName(peer)}
                                  avatarUrl={peer.avatarUrl}
                                  size="sm"
                                />
                                <span className="absolute -right-0.5 -bottom-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold text-white">
                                  {meta.count}
                                </span>
                              </button>
                            );
                          })}
                        </>
                      )}

                      <div className="h-[2px] w-7 rounded-full bg-slate-300 dark:bg-white/10" />

                      {/* Forums as Discord Server Circles */}
                      {extChat.forums.map((forum) => (
                        <button
                          key={forum.id}
                          type="button"
                          onClick={() => selectView(`forum:${forum.id}`)}
                          title={forum.title}
                          className={`relative flex h-10 w-10 items-center justify-center transition-all ${
                            activeView === `forum:${forum.id}`
                              ? 'rounded-[13px] ring-2 ring-[#EA7D00] dark:ring-[#1374F6]'
                              : 'rounded-full hover:rounded-[13px]'
                          }`}
                        >
                          <UserAvatar
                            name={forum.title}
                            avatarUrl={forum.iconUrl || forum.creatorAvatar}
                            size="sm"
                          />
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={() => setNewForumOpen(true)}
                        title="Crear nuevo foro"
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-emerald-600 hover:rounded-[13px] hover:bg-emerald-600 hover:text-white dark:bg-[#1A1C23] dark:text-emerald-400"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSettingsSection('account');
                        setSettingsOpen(true);
                      }}
                      title="Configuración"
                      className="mt-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-700 hover:text-[#EA7D00] dark:bg-[#1A1C23] dark:text-zinc-300 dark:hover:text-[#3B82F6]"
                    >
                      <Settings className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Col 2: Sidebar (Amigos, Equipos, #general #1, Mini-groups, DMs) */}
                  <aside className="hidden w-[216px] shrink-0 flex-col border-x border-slate-200 bg-[#F3F5F8] pb-[62px] sm:flex dark:border-white/[0.06] dark:bg-[#111216]">
                    <div className="border-b border-slate-200 p-2 dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          setDmModalTab('dm');
                          setDmModalOpen(true);
                        }}
                        className="w-full rounded-md bg-white px-2.5 py-1.5 text-center text-[11px] font-medium text-zinc-500 shadow-2xs dark:bg-[#1B1D24] dark:text-zinc-300"
                      >
                        Busca o inicia conversación
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto px-2 py-2">
                      <div className="space-y-0.5">
                        <button
                          type="button"
                          onClick={() => selectView('friends')}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-semibold ${
                            activeView === 'friends'
                              ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                              : 'text-zinc-600 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-[#1A1C23]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <UserCheck className="h-3.5 w-3.5" />
                            Amigos
                          </span>
                          {pendingIncoming.length > 0 && (
                            <span className="rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white">
                              {pendingIncoming.length}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => selectView('devices')}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-semibold ${
                            activeView === 'devices'
                              ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                              : 'text-zinc-600 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-[#1A1C23]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Laptop className="h-3.5 w-3.5" />
                            Equipos
                          </span>
                          <span className="font-mono text-[10px]">{otherPeers.length}</span>
                        </button>
                      </div>

                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between px-1.5">
                          <span className="text-[10px] font-bold uppercase text-zinc-500 dark:text-zinc-400">
                            Mensajes directos
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDmModalTab('dm');
                              setDmModalOpen(true);
                            }}
                            className="text-zinc-500 hover:text-zinc-950 dark:hover:text-white"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Always #1: #general */}
                        <button
                          type="button"
                          onClick={() => selectView('group')}
                          className={`mb-1 flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-left ${
                            activeView === 'group'
                              ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                              : 'text-zinc-700 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-[#1A1C23]'
                          }`}
                        >
                          <span className="flex items-center gap-2 text-xs font-bold">
                            <Hash className="h-3.5 w-3.5 text-[#EA7D00] dark:text-[#60A5FA]" />
                            #general
                          </span>
                          {(extChat.unreadByChannel.group || 0) > 0 && (
                            <span className={`h-2 w-2 rounded-full ${unreadDotColor}`} />
                          )}
                        </button>

                        {extChat.miniGroups.map((mg) => (
                          <button
                            key={mg.id}
                            type="button"
                            onClick={() => selectView(`mg:${mg.id}`)}
                            className={`flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-left ${
                              activeView === `mg:${mg.id}`
                                ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                                : 'text-zinc-700 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-[#1A1C23]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <UserAvatar name={mg.name} avatarUrl={mg.avatarUrl} size="xs" />
                              <span className="truncate text-xs font-semibold">{mg.name}</span>
                            </span>
                            {(extChat.unreadByChannel[`mg:${mg.id}`] || 0) > 0 && (
                              <span className={`h-2 w-2 rounded-full ${unreadDotColor}`} />
                            )}
                          </button>
                        ))}

                        {sortedDms.map((peer) => {
                          const unread = extChat.unreadByChannel[`dm:${peer.id}`] || 0;
                          return (
                            <div
                              key={peer.id}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setContextMenu({ peerId: peer.id, x: e.clientX, y: e.clientY });
                              }}
                              className={`group flex w-full items-center justify-between rounded-md px-1.5 py-1.5 ${
                                activeView === `dm:${peer.id}`
                                  ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                                  : 'text-zinc-700 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-[#1A1C23]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => selectView(`dm:${peer.id}`)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <div className="relative shrink-0">
                                  <UserAvatar
                                    name={getDisplayName(peer)}
                                    avatarUrl={peer.avatarUrl}
                                    size="xs"
                                  />
                                  <StatusDot
                                    status={peer.status}
                                    dndEnabled={peer.dndEnabled}
                                    size="xs"
                                    borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                                    className="absolute -right-0.5 -bottom-0.5"
                                  />
                                </div>
                                <span className="truncate text-xs font-semibold">
                                  {getDisplayName(peer)}
                                </span>
                              </button>
                              <div className="flex items-center gap-1">
                                {unread > 0 && (
                                  <span className={`h-2 w-2 rounded-full ${unreadDotColor}`} />
                                )}
                                <button
                                  type="button"
                                  onClick={() => extChat.closeDm(peer.id)}
                                  className="hidden text-zinc-400 hover:text-zinc-900 group-hover:block dark:hover:text-white"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </aside>

                  <SelfProfilePopover
                    open={selfPopoverOpen}
                    onClose={() => setSelfPopoverOpen(false)}
                    username={extChat.username}
                    hostname={extChat.hostname}
                    bio={extChat.bio}
                    avatarUrl={extChat.avatarUrl}
                    bannerColor={extChat.bannerColor}
                    nameColor={extChat.nameColor}
                    connected={extChat.connected}
                    presenceStatus={extChat.presenceStatus}
                    dndEnabled={extChat.dndEnabled}
                    onUpdatePresence={extChat.updatePresenceStatus}
                    onEditProfile={() => {
                      setSettingsSection('account');
                      setSettingsOpen(true);
                    }}
                    compact
                  />

                  {/* Bottom-Left Profile Dock */}
                  <div className="absolute bottom-2 left-2 z-20 hidden w-[260px] items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1.5 shadow-lg sm:flex dark:border-white/[0.08] dark:bg-[#1D1F27]">
                    <button
                      type="button"
                      data-self-dock-trigger="true"
                      onClick={() => setSelfPopoverOpen((v) => !v)}
                      title="Cambiar estado (Conectado, Ausente, No molestar, Desconectado) o editar perfil"
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-0.5 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                    >
                      <div className="relative shrink-0">
                        <UserAvatar
                          name={extChat.username || extChat.hostname}
                          avatarUrl={extChat.avatarUrl}
                          size="sm"
                        />
                        <StatusDot
                          status={extChat.connected ? extChat.presenceStatus : 'offline'}
                          dndEnabled={extChat.dndEnabled}
                          size="xs"
                          borderClassName="border-white dark:border-[#1D1F27]"
                          className="absolute -right-0.5 -bottom-0.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold leading-tight text-zinc-950 dark:text-white">
                          {extChat.username || extChat.hostname}
                        </p>
                        <p className="truncate font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                          {getPresenceMeta(
                            extChat.connected ? extChat.presenceStatus : 'offline',
                            extChat.dndEnabled
                          ).label}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsSection('account');
                        setSettingsOpen(true);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                    >
                      <Settings className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Col 3: Main Stage */}
                  <div
                    onDragOver={(e) => {
                      if (!showComposer) return;
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget === e.target) setIsDragging(false);
                    }}
                    onDrop={async (e) => {
                      if (!showComposer) return;
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer?.files?.length) await attachFiles(e.dataTransfer.files);
                    }}
                    className="relative flex min-w-0 flex-1 flex-col bg-white dark:bg-[#17181E]"
                  >
                    {isDragging && showComposer && (
                      <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-[#EA7D00] bg-orange-50/90 text-xs font-bold text-[#EA7D00] dark:border-[#1374F6] dark:bg-[#0D1420]/90 dark:text-[#60A5FA]">
                        Suelta imágenes o archivos aquí
                      </div>
                    )}

                    {/* Stage Subheader */}
                    <div className="flex h-10 shrink-0 items-center justify-between border-b border-slate-200 px-3.5 dark:border-white/[0.06]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate text-xs font-bold text-zinc-950 dark:text-white">
                          {hotbarContext}
                        </span>
                        {activeMg && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditMg(activeMg);
                              setEditMgName(activeMg.name);
                              setEditMgAvatar(activeMg.avatarUrl);
                            }}
                            className="text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {showComposer && (
                          <button
                            type="button"
                            onClick={() => setChatSearchOpen((v) => !v)}
                            className="rounded p-1 text-zinc-500 hover:bg-slate-100 dark:hover:bg-white/10"
                          >
                            <Search className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {(activeView === 'group' || Boolean(activeMg)) && (
                          <button
                            type="button"
                            onClick={() => setShowMemberDrawer((v) => !v)}
                            className="rounded p-1 text-zinc-500 hover:bg-slate-100 dark:hover:bg-white/10"
                          >
                            <Users className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {showComposer && chatSearchOpen && (
                      <div className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-white/[0.06] dark:bg-[#111216]">
                        <input
                          type="text"
                          value={chatSearchQuery}
                          onChange={(e) => setChatSearchQuery(e.target.value)}
                          placeholder="Buscar en el chat..."
                          className="w-full bg-transparent text-xs outline-none dark:text-white"
                        />
                      </div>
                    )}

                    {/* View Content */}
                    {activeView === 'friends' ? (
                      <div className="flex-1 overflow-y-auto p-3.5 text-xs">
                        <div className="mb-3 flex flex-wrap gap-1.5">
                          {(['online', 'all', 'pending', 'add'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setFriendsTab(t)}
                              className={`rounded px-2.5 py-1 font-semibold ${
                                friendsTab === t
                                  ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]'
                                  : 'bg-slate-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                              }`}
                            >
                              {t === 'online'
                                ? 'En línea'
                                : t === 'all'
                                  ? 'Todos'
                                  : t === 'pending'
                                    ? `Pendiente (${pendingIncoming.length})`
                                    : 'Añadir amigo'}
                            </button>
                          ))}
                        </div>

                        {friendsTab === 'add' ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!friendNameInput.trim()) return;
                              extChat.sendFriendRequest(friendNameInput.trim());
                              setFriendNameInput('');
                            }}
                            className="space-y-2"
                          >
                            <input
                              type="text"
                              required
                              value={friendNameInput}
                              onChange={(e) => setFriendNameInput(e.target.value)}
                              placeholder="Nombre de usuario único..."
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
                            />
                            {extChat.friendError && (
                              <p className="text-red-500">{extChat.friendError}</p>
                            )}
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA7D00] px-3 py-1.5 font-semibold text-white dark:bg-[#1374F6]"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              Enviar solicitud
                            </button>
                          </form>
                        ) : friendsTab === 'pending' ? (
                          <div className="space-y-2">
                            {pendingIncoming.length === 0 ? (
                              <p className="text-zinc-500">Sin solicitudes pendientes.</p>
                            ) : (
                              pendingIncoming.map((req) => (
                                <div
                                  key={req.id}
                                  className="flex items-center justify-between rounded-lg border border-slate-200 p-2 dark:border-zinc-800"
                                >
                                  <span className="font-bold">{req.fromUsername}</span>
                                  <div className="flex gap-1">
                                    <button
                                      type="button"
                                      onClick={() => extChat.respondFriendRequest(req.id, 'accept')}
                                      className="rounded bg-emerald-600 p-1 text-white"
                                    >
                                      <Check className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => extChat.respondFriendRequest(req.id, 'reject')}
                                      className="rounded bg-red-600 p-1 text-white"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {otherPeers
                              .filter(
                                (p) =>
                                  friendIds.has(p.id) &&
                                  (friendsTab === 'all' || p.status !== 'offline')
                              )
                              .map((peer) => (
                                <div
                                  key={peer.id}
                                  className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-2 dark:border-zinc-800"
                                >
                                  <span className="font-bold">{getDisplayName(peer)}</span>
                                  <button
                                    type="button"
                                    onClick={() => selectView(`dm:${peer.id}`)}
                                    className="rounded bg-slate-100 p-1.5 dark:bg-zinc-800"
                                  >
                                    <MessageSquare className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    ) : activeView === 'devices' ? (
                      <div className="flex-1 overflow-y-auto p-3.5 text-xs">
                        <input
                          type="text"
                          value={peerFilter}
                          onChange={(e) => setPeerFilter(e.target.value)}
                          placeholder="Buscar equipo en red..."
                          className="mb-3 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                        />
                        {otherPeers
                          .filter(
                            (p) =>
                              !peerFilter.trim() ||
                              p.username.toLowerCase().includes(peerFilter.toLowerCase()) ||
                              p.hostname.toLowerCase().includes(peerFilter.toLowerCase())
                          )
                          .map((peer) => {
                            const pMeta = getPresenceMeta(peer.status, peer.dndEnabled);
                            return (
                              <div
                                key={peer.id}
                                className="mb-1.5 flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-2 dark:border-zinc-800"
                              >
                                <button
                                  type="button"
                                  onClick={() => setProfilePeerId(peer.id)}
                                  className="flex items-center gap-2 text-left"
                                >
                                  <div className="relative shrink-0">
                                    <UserAvatar
                                      name={getDisplayName(peer)}
                                      avatarUrl={peer.avatarUrl}
                                      size="xs"
                                    />
                                    <StatusDot
                                      status={peer.status}
                                      dndEnabled={peer.dndEnabled}
                                      size="xs"
                                      borderClassName="border-white dark:border-[#17181E]"
                                      className="absolute -right-0.5 -bottom-0.5"
                                    />
                                  </div>
                                  <div>
                                    <p className="font-bold">{getDisplayName(peer)}</p>
                                    <p className="text-[10px] text-zinc-500">
                                      {pMeta.label} · {peer.hostname}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => selectView(`dm:${peer.id}`)}
                                  className="rounded bg-slate-100 p-1.5 dark:bg-zinc-800"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    ) : (
                      <div className="flex min-h-0 flex-1 overflow-hidden">
                        <div className="flex min-w-0 flex-1 flex-col">
                          <div ref={listRef} className="flex-1 overflow-y-auto px-3.5 py-3">
                            {visibleMessages.length === 0 ? (
                              <p className="py-10 text-center text-xs text-zinc-500">
                                Sin mensajes aquí todavía. Escribe abajo para probarlo.
                              </p>
                            ) : (
                              visibleMessages.map((msg) => {
                                const isSelf = msg.senderId === extChat.selfId;
                                const channelCtx: 'group' | 'dm' | 'minigroup' | 'forum' =
                                  activeView === 'group'
                                    ? 'group'
                                    : activePeer
                                      ? 'dm'
                                      : activeMg
                                        ? 'minigroup'
                                        : 'forum';
                                return (
                                  <div
                                    key={msg.id}
                                    className="group/msg relative mb-2.5 flex items-start gap-2.5 rounded-md p-1 hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                                  >
                                    <MessageHoverToolbar
                                      onReact={(em) =>
                                        extChat.toggleReaction(
                                          channelCtx,
                                          msg.id,
                                          em,
                                          activeForum?.id,
                                          activePeer?.id,
                                          activeMg?.id
                                        )
                                      }
                                      onReply={() => {
                                        setReplyTarget({
                                          id: msg.id,
                                          senderName: msg.senderName,
                                          text: (msg.text || 'Adjunto').slice(0, 80)
                                        });
                                        composerInputRef.current?.focus();
                                      }}
                                    />
                                    <UserAvatar
                                      name={msg.senderName}
                                      avatarUrl={isSelf ? extChat.avatarUrl : msg.senderAvatar}
                                      size="sm"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <MessageReplyQuote replyTo={msg.replyTo} />
                                      <p className="text-[11px] text-zinc-500">
                                        {(() => {
                                          const authorPeer = extChat.peers.find((p) => p.id === msg.senderId);
                                          const authorColor = sanitizeHexColor(
                                            isSelf
                                              ? extChat.nameColor || msg.senderNameColor
                                              : authorPeer?.nameColor || msg.senderNameColor
                                          );
                                          return (
                                            <strong
                                              style={authorColor ? { color: authorColor } : undefined}
                                              className={
                                                isSelf
                                                  ? 'text-[#EA7D00] dark:text-[#3B82F6]'
                                                  : 'text-zinc-950 dark:text-white'
                                              }
                                            >
                                              {extChat.nicknamesByPeerId[msg.senderId] || msg.senderName}
                                            </strong>
                                          );
                                        })()}{' '}
                                        · {formatClock(msg.timestamp)}
                                      </p>
                                      {msg.text && (
                                        <p className="text-xs leading-relaxed text-zinc-800 dark:text-zinc-200 break-words">
                                          {msg.text}
                                        </p>
                                      )}
                                      <MessageExtras
                                        selfId={extChat.selfId}
                                        attachments={msg.attachments}
                                        reactions={msg.reactions}
                                        compact
                                        onOpenImage={(src, caption) =>
                                          setLightboxImage({ src, caption })
                                        }
                                        onReact={(em) =>
                                          extChat.toggleReaction(
                                            channelCtx,
                                            msg.id,
                                            em,
                                            activeForum?.id,
                                            activePeer?.id,
                                            activeMg?.id
                                          )
                                        }
                                      />
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          {showComposer && (
                            <form
                              onSubmit={handleSend}
                              className="border-t border-slate-200 bg-slate-50 p-2.5 dark:border-white/[0.06] dark:bg-[#17181E]"
                            >
                              <ComposerPendingBar
                                replyTarget={replyTarget}
                                pendingAttachments={pendingAttachments}
                                error={composerError}
                                onClearReply={() => setReplyTarget(null)}
                                onRemoveAttachment={(idx) =>
                                  setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                                }
                              />
                              <input
                                ref={fileInputRef}
                                type="file"
                                multiple
                                accept="image/*,.txt,.md,.json,.pdf,.csv,.zip"
                                className="hidden"
                                onChange={async (e) => {
                                  if (e.target.files?.length) await attachFiles(e.target.files);
                                  e.target.value = '';
                                }}
                              />
                              <div className="relative flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => fileInputRef.current?.click()}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-zinc-600 dark:border-white/10 dark:bg-[#22242D] dark:text-zinc-300"
                                >
                                  <ImagePlus className="h-4 w-4" />
                                </button>
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={() => setEmojiOpen((v) => !v)}
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-zinc-600 dark:border-white/10 dark:bg-[#22242D] dark:text-zinc-300"
                                  >
                                    <Smile className="h-4 w-4" />
                                  </button>
                                  {emojiOpen && (
                                    <QuickEmojiPopover
                                      onPick={(em) => {
                                        setDraft((prev) => `${prev}${em}`);
                                        setEmojiOpen(false);
                                        composerInputRef.current?.focus();
                                      }}
                                    />
                                  )}
                                </div>
                                <input
                                  ref={composerInputRef}
                                  type="text"
                                  value={draft}
                                  onChange={(e) => setDraft(e.target.value)}
                                  onPaste={handlePaste}
                                  placeholder={`Escribe en ${hotbarContext}...`}
                                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none dark:border-white/[0.06] dark:bg-[#22242D] dark:text-white"
                                />
                                <button
                                  type="submit"
                                  disabled={
                                    !extChat.connected ||
                                    (!draft.trim() && pendingAttachments.length === 0)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#EA7D00] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45 dark:bg-[#1374F6]"
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  Enviar
                                </button>
                              </div>
                            </form>
                          )}
                        </div>

                        {showMemberDrawer && (activeView === 'group' || Boolean(activeMg)) && (
                          <div className="hidden w-[166px] shrink-0 overflow-y-auto border-l border-slate-200 bg-[#F3F5F8] p-2.5 text-xs md:block dark:border-white/[0.06] dark:bg-[#111216]">
                            <p className="mb-1.5 text-[10px] font-bold uppercase text-zinc-500">
                              En red ({extChat.peers.filter((p) => resolveEffectiveStatus(p.status, p.dndEnabled) !== 'offline').length})
                            </p>
                            {sortPeersByPresence(extChat.peers).map((p) => {
                              const isSelfPeer = p.id === extChat.selfId;
                              const stProp = isSelfPeer
                                ? extChat.connected
                                  ? extChat.presenceStatus
                                  : 'offline'
                                : p.status;
                              const dndProp = isSelfPeer ? extChat.dndEnabled : p.dndEnabled;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => (isSelfPeer ? setSelfPopoverOpen(true) : setProfilePeerId(p.id))}
                                  className="mb-1 flex w-full items-center gap-2 rounded p-1 text-left hover:bg-slate-200/70 dark:hover:bg-white/5"
                                >
                                  <div className="relative shrink-0">
                                    <UserAvatar
                                      name={getDisplayName(p)}
                                      avatarUrl={isSelfPeer ? extChat.avatarUrl : p.avatarUrl}
                                      size="xs"
                                    />
                                    <StatusDot
                                      status={stProp}
                                      dndEnabled={dndProp}
                                      size="xs"
                                      borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                                      className="absolute -right-0.5 -bottom-0.5"
                                    />
                                  </div>
                                  <span className="truncate text-[11px] font-semibold">
                                    {getDisplayName(p)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 8-Direction Pointer Resize Handles */}
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-n', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute top-0 right-3 left-3 z-20 h-1.5 cursor-ns-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-e', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute top-3 right-0 bottom-3 z-20 w-1.5 cursor-ew-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-w', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute top-3 bottom-3 left-0 z-20 w-1.5 cursor-ew-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-s', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute right-3 bottom-0 left-3 z-20 h-1.5 cursor-ns-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-nw', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute top-0 left-0 z-30 h-3.5 w-3.5 cursor-nwse-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-ne', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute top-0 right-0 z-30 h-3.5 w-3.5 cursor-nesw-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-sw', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute bottom-0 left-0 z-30 h-3.5 w-3.5 cursor-nesw-resize"
              />
              <div
                onPointerDown={(e) => beginWindowInteraction('resize-se', e)}
                onPointerMove={moveWindowInteraction}
                onPointerUp={endWindowInteraction}
                onPointerCancel={endWindowInteraction}
                className="absolute right-0 bottom-0 z-30 h-4 w-4 cursor-nwse-resize"
              />
            </div>
          )}
        </div>
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-2xl dark:border-zinc-700 dark:bg-[#18191E]"
        >
          <button
            type="button"
            onClick={() => {
              setProfilePeerId(contextMenu.peerId);
              setContextMenu(null);
            }}
            className="flex w-full rounded-md px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Ver perfil
          </button>
          <button
            type="button"
            onClick={() => {
              extChat.pingPeer(contextMenu.peerId);
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left font-semibold text-[#EA7D00] dark:text-[#60A5FA]"
          >
            Hacer Ping <BellRing className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMotePeerId(contextMenu.peerId);
              setMoteDraft(extChat.nicknamesByPeerId[contextMenu.peerId] || '');
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Cambiar mote <Tag className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCatPeerId(contextMenu.peerId);
              setCatNameDraft('');
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Añadir a categoría <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Modals */}
      {dmModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setDmModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <div className="mb-3 flex gap-2">
              <button
                type="button"
                onClick={() => setDmModalTab('dm')}
                className={`rounded px-3 py-1 text-xs font-bold ${
                  dmModalTab === 'dm' ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]' : 'text-zinc-500'
                }`}
              >
                Abrir MD
              </button>
              <button
                type="button"
                onClick={() => setDmModalTab('mg')}
                className={`rounded px-3 py-1 text-xs font-bold ${
                  dmModalTab === 'mg' ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]' : 'text-zinc-500'
                }`}
              >
                Mini-Grupo
              </button>
            </div>
            {dmModalTab === 'dm' ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={dmSearch}
                  onChange={(e) => setDmSearch(e.target.value)}
                  placeholder="Buscar equipo o amigo..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
                />
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {otherPeers
                    .filter((p) =>
                      getDisplayName(p).toLowerCase().includes(dmSearch.toLowerCase())
                    )
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          selectView(`dm:${p.id}`);
                          setDmModalOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded p-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-white/5"
                      >
                        <UserAvatar name={getDisplayName(p)} avatarUrl={p.avatarUrl} size="xs" />
                        <span className="font-semibold">{getDisplayName(p)}</span>
                      </button>
                    ))}
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!mgName.trim() || mgMembers.length === 0) return;
                  extChat.createMiniGroup(mgName.trim(), mgMembers);
                  setMgName('');
                  setMgMembers([]);
                  setDmModalOpen(false);
                }}
                className="space-y-2.5"
              >
                <input
                  type="text"
                  required
                  value={mgName}
                  onChange={(e) => setMgName(e.target.value)}
                  placeholder="Nombre del mini-grupo..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
                />
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {otherPeers.map((p) => (
                    <label key={p.id} className="flex items-center justify-between text-xs">
                      <span>{getDisplayName(p)}</span>
                      <input
                        type="checkbox"
                        checked={mgMembers.includes(p.id)}
                        onChange={() =>
                          setMgMembers((prev) =>
                            prev.includes(p.id)
                              ? prev.filter((id) => id !== p.id)
                              : [...prev, p.id]
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-[#EA7D00] py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
                >
                  Crear Mini-Grupo
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {editMg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setEditMg(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              extChat.updateMiniGroup(editMg.id, editMgName.trim(), editMgAvatar);
              setEditMg(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-xs font-bold">Editar Mini-Grupo</h3>
            <div className="flex items-center gap-2">
              <label className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-dashed border-zinc-500">
                <Camera className="h-4 w-4" />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setEditMgAvatar(await resizeImageToAvatar(f));
                  }}
                />
              </label>
              <input
                type="text"
                required
                value={editMgName}
                onChange={(e) => setEditMgName(e.target.value)}
                className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#EA7D00] py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
            >
              Guardar
            </button>
          </form>
        </div>
      )}

      {newForumOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setNewForumOpen(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newForumTitle.trim()) return;
              extChat.createForum(newForumTitle.trim(), newForumDesc.trim(), 'General', '', newForumIcon);
              setNewForumTitle('');
              setNewForumDesc('');
              setNewForumIcon(undefined);
              setNewForumOpen(false);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-xs font-bold">Crear nuevo Foro</h3>
            <input
              type="text"
              required
              value={newForumTitle}
              onChange={(e) => setNewForumTitle(e.target.value)}
              placeholder="Título del foro..."
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <input
              type="text"
              value={newForumDesc}
              onChange={(e) => setNewForumDesc(e.target.value)}
              placeholder="Descripción..."
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#EA7D00] py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
            >
              Crear foro
            </button>
          </form>
        </div>
      )}

      {profilePeer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setProfilePeerId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <div
              className="relative z-0 h-16 bg-gradient-to-r from-[#EA7D00] to-[#F59E0B] dark:from-[#1374F6] dark:to-[#3B82F6]"
              style={
                sanitizeHexColor(profilePeer.bannerColor)
                  ? { background: sanitizeHexColor(profilePeer.bannerColor) }
                  : undefined
              }
            >
              <button
                type="button"
                onClick={() => setProfilePeerId(null)}
                className="absolute top-2.5 right-2.5 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-black/30 text-white hover:bg-black/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="relative z-10 px-4 pb-4">
              <div className="relative z-10 -mt-8 mb-2 inline-block rounded-full border-4 border-white bg-white dark:border-[#111216] dark:bg-[#111216]">
                <UserAvatar
                  name={getDisplayName(profilePeer)}
                  avatarUrl={profilePeer.avatarUrl}
                  size="lg"
                />
                <StatusDot
                  status={profilePeer.status}
                  dndEnabled={profilePeer.dndEnabled}
                  size="lg"
                  borderClassName="border-white dark:border-[#111216]"
                  className="absolute -right-0.5 -bottom-0.5"
                />
              </div>
              <div>
                <p
                  className="text-sm font-bold text-zinc-950 dark:text-white"
                  style={
                    sanitizeHexColor(profilePeer.nameColor)
                      ? { color: sanitizeHexColor(profilePeer.nameColor) }
                      : undefined
                  }
                >
                  {getDisplayName(profilePeer)}
                </p>
                <p className="font-mono text-[11px] text-zinc-500">
                  @{profilePeer.username} · {profilePeer.hostname} ·{' '}
                  {getPresenceMeta(profilePeer.status, profilePeer.dndEnabled).label}
                </p>
              </div>
              <p className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                {profilePeer.bio || 'Sin descripción pública.'}
              </p>
              <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  selectView(`dm:${profilePeer.id}`);
                  setProfilePeerId(null);
                }}
                className="flex-1 rounded-lg bg-[#EA7D00] py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
              >
                Abrir MD
              </button>
              <button
                type="button"
                onClick={() => {
                  extChat.pingPeer(profilePeer.id);
                  setProfilePeerId(null);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold dark:border-zinc-700"
              >
                Ping
              </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {motePeerId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setMotePeerId(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              extChat.setLocalNickname(motePeerId, moteDraft);
              setMotePeerId(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-xs font-bold">Mote privado (solo para ti)</h3>
            <input
              type="text"
              value={moteDraft}
              onChange={(e) => setMoteDraft(e.target.value)}
              placeholder="Ej. PC Diseño"
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#EA7D00] py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
            >
              Guardar mote
            </button>
          </form>
        </div>
      )}

      {catPeerId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setCatPeerId(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!catNameDraft.trim()) return;
              extChat.createPinCategory(catNameDraft.trim(), catColorDraft, catPeerId);
              setCatPeerId(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-xs font-bold">Crear categoría</h3>
            <input
              type="text"
              required
              value={catNameDraft}
              onChange={(e) => setCatNameDraft(e.target.value)}
              placeholder="Nombre..."
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <div className="flex gap-2">
              {CAT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatColorDraft(c)}
                  className={`h-5 w-5 rounded-full ${catColorDraft === c ? 'ring-2 ring-white' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#EA7D00] py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
            >
              Guardar
            </button>
          </form>
        </div>
      )}

      <AccountSettingsModal
        open={settingsOpen}
        initialSection={settingsSection}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={onToggleTheme}
        username={extChat.username}
        bio={extChat.bio}
        hostname={extChat.hostname}
        avatarUrl={extChat.avatarUrl}
        bannerColor={extChat.bannerColor}
        nameColor={extChat.nameColor}
        presenceStatus={extChat.presenceStatus}
        dndEnabled={extChat.dndEnabled}
        selfIp={extChat.selfIp}
        profileError={extChat.profileError}
        connected={extChat.connected}
        hubUrl={extChat.hubUrl}
        hubError={extChat.hubError}
        systemInfo={extChat.systemInfo}
        hostSession={extChat.hostSession}
        onUpdateProfile={extChat.updateProfile}
        onUpdatePresence={extChat.updatePresenceStatus}
        onResetUsername={extChat.resetToHostname}
        onStartHosting={extChat.startHosting}
        onStopHosting={extChat.stopHosting}
        onConnectIp={extChat.connectToHubAddress}
        onResetHub={extChat.resetHubAddress}
      />

      <ImageLightboxModal image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
