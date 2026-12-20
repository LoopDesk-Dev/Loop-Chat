import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  FolderPlus,
  Hash,
  ImagePlus,
  Laptop,
  MessageSquare,
  Pencil,
  Plus,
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
import type { PingAlert } from '../hooks/useLoopChat';
import type {
  ChatAttachment,
  ChatMessage,
  ForumTopic,
  FriendRequest,
  HostSessionInfo,
  MiniGroup,
  P2PStatus,
  Peer,
  PeerStatus,
  PinCategory,
  ReplyReference,
  SystemInfo
} from '../types/chat';
import { processSelectedFiles } from '../utils/attachments';
import { sanitizeHexColor } from '../utils/colors';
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

interface ChatWorkspaceProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  selfId: string;
  selfIp: string;
  connected: boolean;
  hubUrl: string;
  hubError: string | null;
  systemInfo: SystemInfo | null;
  hostname: string;
  username: string;
  bio: string;
  avatarUrl: string;
  bannerColor?: string;
  nameColor?: string;
  presenceStatus: PeerStatus;
  dndEnabled: boolean;
  profileError: string | null;
  friendError: string | null;
  hostSession: HostSessionInfo | null;
  peers: Peer[];
  groupMessages: ChatMessage[];
  dmMessages: ChatMessage[];
  miniGroups: MiniGroup[];
  friendRequests: FriendRequest[];
  forums: ForumTopic[];
  typingByTarget: Record<string, string[]>;
  p2pStatusByPeer: Record<string, P2PStatus>;
  nicknamesByPeerId: Record<string, string>;
  pinCategories: PinCategory[];
  closedDmIds: string[];
  lastActivityByDm: Record<string, number>;
  unreadByChannel: Record<string, number>;
  unreadSenders: Record<string, { count: number; channelKey: string }>;
  pingAlert: PingAlert | null;
  onDismissPingAlert: () => void;
  onUpdateProfile: (
    name: string,
    avatarUrl?: string,
    bio?: string,
    bannerColor?: string,
    nameColor?: string
  ) => void;
  onUpdatePresence: (status: PeerStatus, dndEnabled?: boolean) => void;
  onResetUsername: () => void;
  onStartHosting: () => Promise<HostSessionInfo | null>;
  onStopHosting: () => void;
  onConnectIp: (address: string) => void;
  onResetHub: () => void;
  onStartP2P: (peerId: string) => void;
  onSendGroup: (text: string, attachments?: ChatAttachment[], replyTo?: ReplyReference) => void;
  onSendDm: (
    peerId: string,
    text: string,
    attachments?: ChatAttachment[],
    replyTo?: ReplyReference
  ) => void;
  onCreateMiniGroup: (name: string, memberIds: string[], avatarUrl?: string) => void;
  onUpdateMiniGroup: (groupId: string, name: string, avatarUrl?: string) => void;
  onSendMiniGroupMessage: (
    groupId: string,
    text: string,
    attachments?: ChatAttachment[],
    replyTo?: ReplyReference
  ) => void;
  onSendFriendRequest: (toUsername: string, note?: string) => void;
  onRespondFriendRequest: (requestId: string, action: 'accept' | 'reject') => void;
  onRemoveFriend: (friendId: string) => void;
  onPingPeer: (peerId: string) => void;
  onCreateForum: (
    title: string,
    description: string,
    category: string,
    initialPost?: string,
    iconUrl?: string
  ) => void;
  onPostInForum: (
    forumId: string,
    text: string,
    attachments?: ChatAttachment[],
    replyTo?: ReplyReference
  ) => void;
  onToggleReaction: (
    channel: 'group' | 'dm' | 'minigroup' | 'forum',
    messageId: string,
    emoji: string,
    forumId?: string,
    peerId?: string,
    groupId?: string
  ) => void;
  onTyping: (target: 'group' | string) => void;
  onMarkChannelRead: (channelKey: string) => void;
  onSetLocalNickname: (peerId: string, nickname: string) => void;
  onCreatePinCategory: (name: string, color: string, initialPeerId?: string) => void;
  onTogglePeerInCategory: (peerId: string, categoryId: string) => void;
  onCloseDm: (peerId: string) => void;
  onReopenDm: (peerId: string) => void;
  onOpenExtensionPreview: () => void;
}

const CATEGORY_COLORS = ['#1374F6', '#EA7D00', '#10B981', '#EC4899', '#8B5CF6', '#EF4444'];

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function p2pStatusLabel(status: P2PStatus | undefined): string {
  if (status === 'connected') return 'P2P directo';
  if (status === 'connecting') return 'Conectando P2P...';
  return 'Red local';
}

export function ChatWorkspace({
  theme,
  onToggleTheme,
  selfId,
  selfIp,
  connected,
  hubUrl,
  hubError,
  systemInfo,
  hostname,
  username,
  bio,
  avatarUrl,
  bannerColor = '',
  nameColor = '',
  presenceStatus,
  dndEnabled,
  profileError,
  friendError,
  hostSession,
  peers,
  groupMessages,
  dmMessages,
  miniGroups,
  friendRequests,
  forums,
  typingByTarget,
  p2pStatusByPeer,
  nicknamesByPeerId,
  pinCategories,
  closedDmIds,
  lastActivityByDm,
  unreadByChannel,
  unreadSenders,
  pingAlert,
  onDismissPingAlert,
  onUpdateProfile,
  onUpdatePresence,
  onResetUsername,
  onStartHosting,
  onStopHosting,
  onConnectIp,
  onResetHub,
  onStartP2P,
  onSendGroup,
  onSendDm,
  onCreateMiniGroup,
  onUpdateMiniGroup,
  onSendMiniGroupMessage,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onPingPeer,
  onCreateForum,
  onPostInForum,
  onToggleReaction,
  onTyping,
  onMarkChannelRead,
  onSetLocalNickname,
  onCreatePinCategory,
  onTogglePeerInCategory,
  onCloseDm,
  onReopenDm,
  onOpenExtensionPreview
}: ChatWorkspaceProps) {
  // Active view: 'friends' | 'devices' | 'group' | 'dm:<peerId>' | 'mg:<groupId>' | 'forum:<forumId>'
  const [activeView, setActiveView] = useState<string>('group');
  const [friendsTab, setFriendsTab] = useState<'online' | 'all' | 'pending' | 'add'>('online');
  const [peerSearch, setPeerSearch] = useState('');
  const [friendUsernameInput, setFriendUsernameInput] = useState('');
  const [friendNoteInput, setFriendNoteInput] = useState('');
  const [friendFeedback, setFriendFeedback] = useState<string | null>(null);

  const [showMemberDrawer, setShowMemberDrawer] = useState(true);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');

  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [replyTarget, setReplyTarget] = useState<ReplyReference | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; caption: string } | null>(null);

  // Settings Modal & Self Profile Popover
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('account');
  const [selfPopoverOpen, setSelfPopoverOpen] = useState(false);

  // Conversation Search / New DM / Mini-Group Modal
  const [dmPickerOpen, setDmPickerOpen] = useState(false);
  const [dmPickerTab, setDmPickerTab] = useState<'dm' | 'minigroup'>('dm');
  const [dmPickerQuery, setDmPickerQuery] = useState('');
  const [newMgName, setNewMgName] = useState('');
  const [newMgMembers, setNewMgMembers] = useState<string[]>([]);
  const [newMgAvatar, setNewMgAvatar] = useState<string | undefined>(undefined);

  // Edit Mini-Group Modal
  const [editMgModal, setEditMgModal] = useState<MiniGroup | null>(null);
  const [editMgName, setEditMgName] = useState('');
  const [editMgAvatar, setEditMgAvatar] = useState<string | undefined>(undefined);

  // Create Forum Modal (Guild "+" button)
  const [newForumOpen, setNewForumOpen] = useState(false);
  const [newForumTitle, setNewForumTitle] = useState('');
  const [newForumDesc, setNewForumDesc] = useState('');
  const [newForumCat, setNewForumCat] = useState('General');
  const [newForumIcon, setNewForumIcon] = useState<string | undefined>(undefined);

  // Context Menu, Profile Card, Mote & Category Modals
  const [contextMenu, setContextMenu] = useState<{ peerId: string; x: number; y: number } | null>(
    null
  );
  const [contextCatSubOpen, setContextCatSubOpen] = useState(false);
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [profilePeerId, setProfilePeerId] = useState<string | null>(null);
  const [moteModalPeerId, setMoteModalPeerId] = useState<string | null>(null);
  const [moteDraft, setMoteDraft] = useState('');
  const [catModalPeerId, setCatModalPeerId] = useState<string | null>(null);
  const [catNameDraft, setCatNameDraft] = useState('');
  const [catColorDraft, setCatColorDraft] = useState(CATEGORY_COLORS[0]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);

  const logoSrc =
    theme === 'dark'
      ? '/assets/aistudio/LoopChat01_f29c3a21.png'
      : '/assets/aistudio/LoopChat02_71bba67c.png';

  const getDisplayName = (peer: { id: string; username: string }) =>
    nicknamesByPeerId[peer.id] || peer.username;

  // Deduplicated other peers sorted: online -> dnd -> idle -> offline
  const allOtherPeers = useMemo(() => {
    const seen = new Set<string>();
    const list: Peer[] = [];
    for (const p of peers) {
      if (p.id === selfId || seen.has(p.id)) continue;
      seen.add(p.id);
      list.push(p);
    }
    return sortPeersByPresence(list);
  }, [peers, selfId]);

  const onlinePeers = useMemo(
    () => allOtherPeers.filter((p) => p.status !== 'offline'),
    [allOtherPeers]
  );

  // Friend relationships from friendRequests
  const friendPeerIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of friendRequests) {
      if (req.status === 'accepted') {
        if (req.fromId === selfId) set.add(req.toId);
        if (req.toId === selfId) set.add(req.fromId);
      }
    }
    return set;
  }, [friendRequests, selfId]);

  const pendingIncoming = useMemo(
    () => friendRequests.filter((r) => r.status === 'pending' && r.toId === selfId),
    [friendRequests, selfId]
  );

  const pendingOutgoing = useMemo(
    () => friendRequests.filter((r) => r.status === 'pending' && r.fromId === selfId),
    [friendRequests, selfId]
  );

  const friendPeers = useMemo(
    () => allOtherPeers.filter((p) => friendPeerIds.has(p.id)),
    [allOtherPeers, friendPeerIds]
  );

  const visibleFriends = useMemo(() => {
    const q = peerSearch.trim().toLowerCase();
    const base =
      friendsTab === 'online'
        ? friendPeers.filter((p) => p.status !== 'offline')
        : friendPeers;
    if (!q) return base;
    return base.filter(
      (p) =>
        p.username.toLowerCase().includes(q) ||
        getDisplayName(p).toLowerCase().includes(q) ||
        p.hostname.toLowerCase().includes(q)
    );
  }, [friendPeers, friendsTab, peerSearch, nicknamesByPeerId]);

  const filteredDevices = useMemo(() => {
    const q = peerSearch.trim().toLowerCase();
    if (!q) return allOtherPeers;
    return allOtherPeers.filter(
      (p) =>
        p.username.toLowerCase().includes(q) ||
        getDisplayName(p).toLowerCase().includes(q) ||
        p.hostname.toLowerCase().includes(q) ||
        (p.osName || '').toLowerCase().includes(q)
    );
  }, [allOtherPeers, peerSearch, nicknamesByPeerId]);

  // Pin category lookup
  const categorizedPeerIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of pinCategories) {
      for (const pid of c.peerIds) set.add(pid);
    }
    return set;
  }, [pinCategories]);

  // Uncategorized visible DMs sorted by most recent message activity!
  const sortedUncategorizedDms = useMemo(() => {
    return allOtherPeers
      .filter((p) => !closedDmIds.includes(p.id) && !categorizedPeerIds.has(p.id))
      .sort((a, b) => {
        const diff = (lastActivityByDm[b.id] || 0) - (lastActivityByDm[a.id] || 0);
        if (diff !== 0) return diff;
        const ao = a.status === 'offline' ? 1 : 0;
        const bo = b.status === 'offline' ? 1 : 0;
        return ao - bo;
      });
  }, [allOtherPeers, closedDmIds, categorizedPeerIds, lastActivityByDm]);

  // Active target derivations
  const activePeer = useMemo(() => {
    if (!activeView.startsWith('dm:')) return null;
    const pid = activeView.slice(3);
    return peers.find((p) => p.id === pid) || null;
  }, [activeView, peers]);

  const activeMiniGroup = useMemo(() => {
    if (!activeView.startsWith('mg:')) return null;
    const gid = activeView.slice(3);
    return miniGroups.find((g) => g.id === gid) || null;
  }, [activeView, miniGroups]);

  const activeForum = useMemo(() => {
    if (!activeView.startsWith('forum:')) return null;
    const fid = activeView.slice(6);
    return forums.find((f) => f.id === fid) || null;
  }, [activeView, forums]);

  const profilePeer = useMemo(
    () => (profilePeerId ? peers.find((p) => p.id === profilePeerId) || null : null),
    [profilePeerId, peers]
  );

  useEffect(() => {
    if (activeView.startsWith('dm:') && !activePeer) {
      setActiveView('group');
    } else if (activeView.startsWith('mg:') && !activeMiniGroup) {
      setActiveView('group');
    } else if (activeView.startsWith('forum:') && !activeForum) {
      setActiveView('group');
    }
  }, [activeView, activePeer, activeMiniGroup, activeForum]);

  useEffect(() => {
    onMarkChannelRead(activeView);
  }, [activeView, onMarkChannelRead]);

  useEffect(() => {
    const closeCtx = () => {
      setContextMenu(null);
      setContextCatSubOpen(false);
    };
    window.addEventListener('click', closeCtx);
    return () => window.removeEventListener('click', closeCtx);
  }, []);

  const rawMessages = useMemo(() => {
    if (activeView === 'group') return groupMessages;
    if (activeView.startsWith('dm:')) {
      const pid = activeView.slice(3);
      return dmMessages.filter(
        (m) =>
          (m.senderId === selfId && m.recipientId === pid) ||
          (m.senderId === pid && m.recipientId === selfId)
      );
    }
    if (activeMiniGroup) return activeMiniGroup.messages;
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
  }, [activeView, groupMessages, dmMessages, activeMiniGroup, activeForum, selfId]);

  const visibleMessages = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return rawMessages;
    return rawMessages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q)
    );
  }, [rawMessages, chatSearchQuery]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length, activeView]);

  const selectView = (target: string) => {
    setActiveView(target);
    setReplyTarget(null);
    setPendingAttachments([]);
    setComposerError(null);
    setChatSearchOpen(false);
    setChatSearchQuery('');
    if (target.startsWith('dm:')) {
      const pid = target.slice(3);
      onReopenDm(pid);
      onStartP2P(pid);
    }
    onMarkChannelRead(target);
  };

  const openSettings = (sec: SettingsSection) => {
    setSettingsSection(sec);
    setSettingsOpen(true);
  };

  const openContextForPeer = (e: React.MouseEvent, peerId: string) => {
    if (peerId === selfId) return;
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(window.innerWidth - 230, e.clientX);
    const y = Math.min(window.innerHeight - 310, e.clientY);
    setContextMenu({ peerId, x, y });
    setContextCatSubOpen(false);
  };

  const attachFiles = async (files: FileList | File[]) => {
    const res = await processSelectedFiles(files, pendingAttachments.length);
    if (res.attachments.length > 0) {
      setPendingAttachments((prev) => [...prev, ...res.attachments].slice(0, 3));
    }
    setComposerError(res.error);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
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
    if (!draft.trim() && pendingAttachments.length === 0) return;
    if (activeView === 'group') {
      if (!connected) return;
      onSendGroup(draft, pendingAttachments, replyTarget || undefined);
    } else if (activeView.startsWith('dm:')) {
      onSendDm(activeView.slice(3), draft, pendingAttachments, replyTarget || undefined);
    } else if (activeMiniGroup) {
      onSendMiniGroupMessage(activeMiniGroup.id, draft, pendingAttachments, replyTarget || undefined);
    } else if (activeForum) {
      onPostInForum(activeForum.id, draft, pendingAttachments, replyTarget || undefined);
    }
    setDraft('');
    setPendingAttachments([]);
    setReplyTarget(null);
    setComposerError(null);
  };

  const handleCreateMiniGroupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMgName.trim() || newMgMembers.length === 0) return;
    onCreateMiniGroup(newMgName.trim(), newMgMembers, newMgAvatar);
    setNewMgName('');
    setNewMgMembers([]);
    setNewMgAvatar(undefined);
    setDmPickerOpen(false);
  };

  const handleEditMiniGroupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMgModal || !editMgName.trim()) return;
    onUpdateMiniGroup(editMgModal.id, editMgName.trim(), editMgAvatar);
    setEditMgModal(null);
  };

  const handleCreateForumSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForumTitle.trim()) return;
    onCreateForum(newForumTitle.trim(), newForumDesc.trim(), newForumCat, '', newForumIcon);
    setNewForumTitle('');
    setNewForumDesc('');
    setNewForumIcon(undefined);
    setNewForumOpen(false);
  };

  const handleSendFriendSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!friendUsernameInput.trim()) return;
    onSendFriendRequest(friendUsernameInput.trim(), friendNoteInput.trim() || undefined);
    setFriendFeedback(`Solicitud enviada a ${friendUsernameInput.trim()}`);
    setFriendUsernameInput('');
    setFriendNoteInput('');
    window.setTimeout(() => setFriendFeedback(null), 2600);
  };

  const hotbarTitle = useMemo(() => {
    if (activeView === 'friends') return 'Amigos';
    if (activeView === 'devices') return 'Equipos en la red';
    if (activeView === 'group') return '#general (Grupo LAN)';
    if (activePeer) return `@${getDisplayName(activePeer)}`;
    if (activeMiniGroup) return activeMiniGroup.name;
    if (activeForum) return `Foro · ${activeForum.title}`;
    return 'Chat';
  }, [activeView, activePeer, activeMiniGroup, activeForum, nicknamesByPeerId]);

  const activeTypingUsers =
    activeView === 'group'
      ? typingByTarget.group || []
      : activeView.startsWith('dm:')
        ? typingByTarget[activeView.slice(3)] || []
        : [];

  const groupUnreadCount = unreadByChannel.group || 0;
  const unreadDotColor = theme === 'dark' ? 'bg-[#1374F6]' : 'bg-[#EA7D00]';
  const railUnreadEntries = Object.entries(unreadSenders).filter(([, v]) => v.count > 0);
  const showChatStage =
    activeView === 'group' ||
    activeView.startsWith('dm:') ||
    Boolean(activeMiniGroup) ||
    Boolean(activeForum);

  // Member list for group / minigroups
  const drawerPeers = useMemo(() => {
    if (activeMiniGroup) {
      const set = new Set(activeMiniGroup.memberIds);
      return peers.filter((p) => set.has(p.id));
    }
    return peers;
  }, [activeMiniGroup, peers]);

  const drawerOnline = useMemo(
    () =>
      drawerPeers.filter((p) => {
        const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
        return eff === 'online' || eff === 'dnd';
      }),
    [drawerPeers]
  );
  const drawerIdle = useMemo(
    () => drawerPeers.filter((p) => resolveEffectiveStatus(p.status, p.dndEnabled) === 'idle'),
    [drawerPeers]
  );
  const drawerOffline = useMemo(
    () => drawerPeers.filter((p) => resolveEffectiveStatus(p.status, p.dndEnabled) === 'offline'),
    [drawerPeers]
  );

  const selfEffectiveMeta = getPresenceMeta(connected ? presenceStatus : 'offline', dndEnabled);

  return (
    <div className="relative mx-auto flex h-[calc(100vh-65px)] max-w-[1460px] flex-col overflow-hidden border-x border-slate-200 bg-white dark:border-white/5 dark:bg-[#0B0C0E]">
      {/* TOP BAR: Loop Chat | Active context (Requirement 12 - no Compacto/Cerrar buttons) */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-4 dark:border-white/[0.06] dark:bg-[#090A0D]">
        <div className="flex min-w-0 items-center gap-2.5">
          <img src={logoSrc} alt="Loop Chat" className="h-5 w-5 shrink-0 object-contain" />
          <span className="text-xs font-extrabold tracking-tight text-zinc-950 dark:text-white whitespace-nowrap">
            Loop Chat
          </span>
          <span className="text-zinc-400 dark:text-zinc-600">|</span>
          <span className="truncate text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            {hotbarTitle}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? 'bg-emerald-500' : 'bg-red-500'
              }`}
            />
            {connected ? `${onlinePeers.length + 1} en red` : 'Reconectando...'}
          </span>
        </div>
      </div>

      {/* Ping Toast Alert */}
      {pingAlert && (
        <div className="flex items-center justify-between gap-3 border-b border-orange-200 bg-orange-50 px-4 py-2 text-xs text-orange-950 dark:border-[#1374F6]/30 dark:bg-[#1374F6]/15 dark:text-blue-100">
          <div className="flex items-center gap-2 font-semibold">
            <BellRing className="h-4 w-4 text-[#EA7D00] dark:text-[#3B82F6]" />
            <span>{pingAlert.fromUsername} te ha hecho un Ping directo</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                selectView(`dm:${pingAlert.fromId}`);
                onDismissPingAlert();
              }}
              className="rounded-md bg-[#EA7D00] px-2.5 py-1 font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6]"
            >
              Abrir MD
            </button>
            <button
              type="button"
              onClick={onDismissPingAlert}
              className="rounded-md px-2 py-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* COLUMN 1: Discord Circular Servers & Unread Sender Pins Rail */}
        <nav
          aria-label="Servidores y chats"
          className="hidden w-[72px] shrink-0 flex-col items-center justify-between overflow-y-auto bg-[#E6E9EF] py-3 pb-20 dark:bg-[#0B0C0E] sm:flex"
        >
          <div className="flex flex-col items-center gap-2.5">
            {/* Requirement 1: Top Logo Button = Home Chats & #general */}
            <button
              type="button"
              onClick={() => selectView('group')}
              title="Loop Chat · Chats, Amigos y #general"
              className={`group relative flex h-12 w-12 items-center justify-center transition-all duration-150 ${
                activeView === 'group' ||
                activeView === 'friends' ||
                activeView === 'devices' ||
                activeView.startsWith('dm:') ||
                activeView.startsWith('mg:')
                  ? 'rounded-[15px] bg-white ring-2 ring-[#EA7D00] shadow-md dark:bg-[#151822] dark:ring-[#1374F6]'
                  : 'rounded-full bg-white hover:rounded-[15px] hover:ring-2 hover:ring-[#EA7D00]/70 dark:bg-[#1A1C23] dark:hover:ring-[#1374F6]/70'
              }`}
            >
              <img src={logoSrc} alt="Loop Chat" className="h-7 w-7 object-contain" />
              {groupUnreadCount > 0 && (
                <span className="absolute -right-0.5 -bottom-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#E6E9EF] bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums dark:border-[#0B0C0E]">
                  {groupUnreadCount > 99 ? '99+' : groupUnreadCount}
                </span>
              )}
            </button>

            {/* Requirement 15: Separated Unread Sender Avatar Pins with Red Count Badge */}
            {railUnreadEntries.length > 0 && (
              <>
                <div className="my-0.5 h-[2px] w-8 rounded-full bg-slate-300 dark:bg-white/10" />
                {railUnreadEntries.map(([senderId, meta]) => {
                  const sender = peers.find((p) => p.id === senderId);
                  if (!sender) return null;
                  return (
                    <button
                      key={`unread-${senderId}`}
                      type="button"
                      onClick={() => selectView(meta.channelKey)}
                      title={`${getDisplayName(sender)} (${meta.count} sin leer)`}
                      className="group relative flex h-12 w-12 items-center justify-center rounded-full transition-all duration-150 hover:rounded-[15px]"
                    >
                      <UserAvatar
                        name={getDisplayName(sender)}
                        avatarUrl={sender.avatarUrl}
                        size="md"
                      />
                      <span className="absolute -right-0.5 -bottom-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#E6E9EF] bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums dark:border-[#0B0C0E]">
                        {meta.count > 99 ? '99+' : meta.count}
                      </span>
                    </button>
                  );
                })}
              </>
            )}

            <div className="my-0.5 h-[2px] w-8 rounded-full bg-slate-300 dark:bg-white/10" />

            {/* Requirement 8: Forums as Discord Server Guild Circles */}
            {forums.map((forum) => {
              const selected = activeView === `forum:${forum.id}`;
              const unread = unreadByChannel[`forum:${forum.id}`] || 0;
              return (
                <button
                  key={forum.id}
                  type="button"
                  onClick={() => selectView(`forum:${forum.id}`)}
                  title={`Foro: ${forum.title}`}
                  className={`group relative flex h-12 w-12 items-center justify-center transition-all duration-150 ${
                    selected
                      ? 'rounded-[15px] ring-2 ring-[#EA7D00] dark:ring-[#1374F6]'
                      : 'rounded-full hover:rounded-[15px]'
                  }`}
                >
                  <span
                    className={`absolute -left-3 w-1 rounded-r-full bg-zinc-950 transition-all dark:bg-white ${
                      selected ? 'h-9' : 'h-0 group-hover:h-5'
                    }`}
                  />
                  <UserAvatar
                    name={forum.title}
                    avatarUrl={forum.iconUrl || forum.creatorAvatar}
                    size="md"
                  />
                  {unread > 0 && (
                    <span className="absolute -right-0.5 -bottom-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#E6E9EF] bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums dark:border-[#0B0C0E]">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Create Forum Guild "+" Button */}
            <button
              type="button"
              onClick={() => setNewForumOpen(true)}
              title="Crear nuevo servidor de foro"
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-emerald-600 transition-all duration-150 hover:rounded-[15px] hover:bg-emerald-600 hover:text-white dark:bg-[#1A1C23] dark:text-emerald-400 dark:hover:bg-emerald-600 dark:hover:text-white"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-4 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => openSettings('appearance')}
              title="Configuración de Loop Chat"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-700 hover:rounded-[13px] hover:text-[#EA7D00] dark:bg-[#1A1C23] dark:text-zinc-300 dark:hover:text-[#3B82F6]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </nav>

        {/* COLUMN 2: Discord Home Channels, Pin Categories & Sorted Direct Messages */}
        <aside className="flex w-full shrink-0 flex-col border-r border-slate-200 bg-[#F3F5F8] pb-[76px] dark:border-white/[0.06] dark:bg-[#111216] md:w-[264px]">
          {/* Search / Open Closed DM Trigger (Requirement 19) */}
          <div className="flex h-12 shrink-0 items-center border-b border-slate-200 px-3 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setDmPickerTab('dm');
                setDmPickerQuery('');
                setDmPickerOpen(true);
              }}
              className="w-full rounded-md bg-white px-3 py-1.5 text-center text-xs font-medium text-zinc-600 shadow-2xs transition-colors hover:text-zinc-950 dark:bg-[#1B1D24] dark:text-zinc-300 dark:hover:text-white"
            >
              Busca o inicia una conversación
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 py-3">
            {/* Home Tabs: Amigos + Equipos */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => selectView('friends')}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                  activeView === 'friends'
                    ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                    : 'text-zinc-600 hover:bg-slate-200/70 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-[#1A1C23] dark:hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <UserCheck className="h-4 w-4 shrink-0" />
                  <span>Amigos</span>
                </span>
                {pendingIncoming.length > 0 ? (
                  <span className="rounded-full bg-[#DC2626] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                    {pendingIncoming.length}
                  </span>
                ) : (
                  <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {friendPeers.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => selectView('devices')}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                  activeView === 'devices'
                    ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                    : 'text-zinc-600 hover:bg-slate-200/70 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-[#1A1C23] dark:hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Laptop className="h-4 w-4 shrink-0" />
                  <span>Equipos</span>
                </span>
                <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  {onlinePeers.length}/{allOtherPeers.length}
                </span>
              </button>
            </div>

            {/* Direct Messages & Pinned #general #1 (Requirement 17) */}
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <span className="text-[11px] font-bold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
                  Mensajes directos
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDmPickerTab('dm');
                    setDmPickerQuery('');
                    setDmPickerOpen(true);
                  }}
                  title="Nuevo MD o Mini-grupo"
                  className="text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* ALWAYS #1 PINNED: #general */}
              <button
                type="button"
                onClick={() => selectView('group')}
                className={`mb-1.5 flex w-full items-center justify-between rounded-md px-2 py-2 text-left transition-colors ${
                  activeView === 'group'
                    ? 'bg-orange-100/90 text-zinc-950 dark:bg-[#232630] dark:text-white'
                    : 'text-zinc-700 hover:bg-slate-200/70 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-[#1A1C23] dark:hover:text-white'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EA7D00]/15 text-[#EA7D00] dark:bg-[#1374F6]/20 dark:text-[#60A5FA]">
                    <Hash className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-bold leading-tight">#general</p>
                    <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      Grupo de toda la red · {onlinePeers.length + 1}
                    </p>
                  </div>
                </div>
                {groupUnreadCount > 0 && (
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${unreadDotColor}`} />
                )}
              </button>

              {/* Custom Pin Categories (Requirement 16) */}
              {pinCategories.map((cat) => {
                const catPeers = allOtherPeers.filter(
                  (p) => cat.peerIds.includes(p.id) && !closedDmIds.includes(p.id)
                );
                if (catPeers.length === 0) return null;
                const collapsed = Boolean(collapsedCats[cat.id]);
                return (
                  <div key={cat.id} className="mt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedCats((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }))
                      }
                      className="mb-1 flex w-full items-center gap-1 px-1.5 text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: cat.color }}
                    >
                      {collapsed ? (
                        <ChevronRight className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                      <span className="truncate">{cat.name}</span>
                    </button>
                    {!collapsed &&
                      catPeers.map((peer) => {
                        const selected = activeView === `dm:${peer.id}`;
                        const unread = unreadByChannel[`dm:${peer.id}`] || 0;
                        const pMeta = getPresenceMeta(peer.status, peer.dndEnabled);
                        return (
                          <div
                            key={peer.id}
                            onContextMenu={(e) => openContextForPeer(e, peer.id)}
                            className={`group flex w-full items-center justify-between rounded-md px-2 py-1.5 transition-colors ${
                              selected
                                ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                                : 'text-zinc-700 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-[#1A1C23]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectView(`dm:${peer.id}`)}
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            >
                              <div className="relative shrink-0">
                                <UserAvatar
                                  name={getDisplayName(peer)}
                                  avatarUrl={peer.avatarUrl}
                                  size="sm"
                                />
                                <StatusDot
                                  status={peer.status}
                                  dndEnabled={peer.dndEnabled}
                                  size="sm"
                                  borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                                  className="absolute -right-0.5 -bottom-0.5"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-[13px] font-semibold leading-tight">
                                  {getDisplayName(peer)}
                                </p>
                                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {pMeta.key === 'online'
                                    ? peer.osName || peer.hostname
                                    : pMeta.label}
                                </p>
                              </div>
                            </button>
                            <div className="flex items-center gap-1.5">
                              {unread > 0 && (
                                <span className={`h-2.5 w-2.5 rounded-full ${unreadDotColor}`} />
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCloseDm(peer.id);
                                }}
                                title="Cerrar MD"
                                className="hidden rounded p-0.5 text-zinc-400 hover:text-zinc-900 group-hover:block dark:hover:text-white"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })}

              {/* Mini-Groups (Requirement 21 & 22) */}
              {miniGroups.length > 0 && (
                <div className="mt-3 space-y-0.5">
                  <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Mini-grupos
                  </p>
                  {miniGroups.map((mg) => {
                    const selected = activeView === `mg:${mg.id}`;
                    const unread = unreadByChannel[`mg:${mg.id}`] || 0;
                    return (
                      <button
                        key={mg.id}
                        type="button"
                        onClick={() => selectView(`mg:${mg.id}`)}
                        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors ${
                          selected
                            ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                            : 'text-zinc-700 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-[#1A1C23]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar name={mg.name} avatarUrl={mg.avatarUrl} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold leading-tight">
                              {mg.name}
                            </p>
                            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                              {mg.memberIds.length} miembros
                            </p>
                          </div>
                        </div>
                        {unread > 0 && (
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${unreadDotColor}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Regular DMs Sorted by Last Message Activity (Requirement 17 & 18 & 19) */}
              {sortedUncategorizedDms.length === 0 ? (
                <div className="mx-1 mt-3 rounded-lg border border-dashed border-slate-300 p-3 text-center dark:border-zinc-800">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Sin mensajes directos abiertos.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenExtensionPreview}
                    className="mt-2 w-full rounded-md bg-[#EA7D00] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                  >
                    Probar en Extensión
                  </button>
                </div>
              ) : (
                <div className="mt-2 space-y-0.5">
                  {sortedUncategorizedDms.map((peer) => {
                    const selected = activeView === `dm:${peer.id}`;
                    const unread = unreadByChannel[`dm:${peer.id}`] || 0;
                    const pMeta = getPresenceMeta(peer.status, peer.dndEnabled);
                    return (
                      <div
                        key={peer.id}
                        onContextMenu={(e) => openContextForPeer(e, peer.id)}
                        className={`group flex w-full items-center justify-between rounded-md px-2 py-1.5 transition-colors ${
                          selected
                            ? 'bg-orange-100/80 text-zinc-950 dark:bg-[#232630] dark:text-white'
                            : 'text-zinc-700 hover:bg-slate-200/70 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-[#1A1C23] dark:hover:text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectView(`dm:${peer.id}`)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <div className="relative shrink-0">
                            <UserAvatar
                              name={getDisplayName(peer)}
                              avatarUrl={peer.avatarUrl}
                              size="sm"
                            />
                            <StatusDot
                              status={peer.status}
                              dndEnabled={peer.dndEnabled}
                              size="sm"
                              borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                              className="absolute -right-0.5 -bottom-0.5"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold leading-tight">
                              {getDisplayName(peer)}
                            </p>
                            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                              {pMeta.key === 'online'
                                ? peer.osName || peer.hostname
                                : pMeta.label}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {unread > 0 && (
                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${unreadDotColor}`} />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCloseDm(peer.id);
                            }}
                            title="Cerrar MD (sin borrar historial)"
                            className="hidden rounded p-0.5 text-zinc-400 hover:text-zinc-900 group-hover:block dark:hover:text-white"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        <SelfProfilePopover
          open={selfPopoverOpen}
          onClose={() => setSelfPopoverOpen(false)}
          username={username}
          hostname={hostname}
          bio={bio}
          avatarUrl={avatarUrl}
          bannerColor={bannerColor}
          nameColor={nameColor}
          connected={connected}
          presenceStatus={presenceStatus}
          dndEnabled={dndEnabled}
          onUpdatePresence={onUpdatePresence}
          onEditProfile={() => openSettings('account')}
        />

        {/* FLOATING BOTTOM-LEFT PROFILE DOCK */}
        <div className="absolute bottom-2.5 left-2.5 z-20 flex w-[calc(100%-20px)] items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-lg dark:border-white/[0.08] dark:bg-[#1D1F27] md:w-[314px]">
          <button
            type="button"
            data-self-dock-trigger="true"
            onClick={() => setSelfPopoverOpen((v) => !v)}
            title="Cambiar estado (Conectado, Ausente, No molestar, Desconectado) o editar perfil"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.06]"
          >
            <div className="relative shrink-0">
              <UserAvatar name={username || hostname} avatarUrl={avatarUrl} size="sm" />
              <StatusDot
                status={connected ? presenceStatus : 'offline'}
                dndEnabled={dndEnabled}
                size="sm"
                borderClassName="border-white dark:border-[#1D1F27]"
                className="absolute -right-0.5 -bottom-0.5"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold leading-tight text-zinc-950 dark:text-white">
                {username || hostname}
              </p>
              <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {selfEffectiveMeta.label} · {hostname}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openSettings('account')}
            title="Abrir configuración de Loop Chat"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-slate-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>

        {/* COLUMN 3: Main Discord Stage */}
        <main className="flex min-h-0 flex-1 flex-col bg-white dark:bg-[#17181E]">
          {/* Stage Sub-Header */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 dark:border-white/[0.06]">
            {activeView === 'friends' ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
                  <UserCheck className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
                  <span>Amigos</span>
                </div>
                <span className="text-zinc-300 dark:text-zinc-700">·</span>
                <button
                  type="button"
                  onClick={() => setFriendsTab('online')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    friendsTab === 'online'
                      ? 'bg-orange-100 text-[#EA7D00] dark:bg-[#232630] dark:text-white'
                      : 'text-zinc-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/5'
                  }`}
                >
                  En línea
                </button>
                <button
                  type="button"
                  onClick={() => setFriendsTab('all')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    friendsTab === 'all'
                      ? 'bg-orange-100 text-[#EA7D00] dark:bg-[#232630] dark:text-white'
                      : 'text-zinc-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/5'
                  }`}
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => setFriendsTab('pending')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    friendsTab === 'pending'
                      ? 'bg-orange-100 text-[#EA7D00] dark:bg-[#232630] dark:text-white'
                      : 'text-zinc-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/5'
                  }`}
                >
                  Pendiente
                  {pendingIncoming.length > 0 && (
                    <span className="rounded-full bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {pendingIncoming.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setFriendsTab('add')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold text-white ${
                    friendsTab === 'add'
                      ? 'bg-[#CF6D00] dark:bg-[#0D5FD1]'
                      : 'bg-[#EA7D00] hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]'
                  }`}
                >
                  Añadir amigo
                </button>
              </div>
            ) : activeView === 'devices' ? (
              <div className="flex items-center gap-2.5">
                <Laptop className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
                <h1 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Equipos de la red local
                </h1>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  · IPs ocultas por privacidad
                </span>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2.5">
                {activePeer ? (
                  <button
                    type="button"
                    onClick={() => setProfilePeerId(activePeer.id)}
                    className="flex min-w-0 items-center gap-2.5 text-left hover:opacity-85"
                  >
                    <UserAvatar
                      name={getDisplayName(activePeer)}
                      avatarUrl={activePeer.avatarUrl}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <h1 className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                        {getDisplayName(activePeer)}
                      </h1>
                    </div>
                  </button>
                ) : activeMiniGroup ? (
                  <>
                    <UserAvatar
                      name={activeMiniGroup.name}
                      avatarUrl={activeMiniGroup.avatarUrl}
                      size="xs"
                    />
                    <h1 className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                      {activeMiniGroup.name}
                    </h1>
                    <button
                      type="button"
                      onClick={() => {
                        setEditMgModal(activeMiniGroup);
                        setEditMgName(activeMiniGroup.name);
                        setEditMgAvatar(activeMiniGroup.avatarUrl);
                      }}
                      title="Editar nombre e imagen del mini-grupo"
                      className="rounded p-1 text-zinc-500 hover:bg-slate-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : activeForum ? (
                  <>
                    <Compass className="h-4 w-4 text-[#EA7D00] dark:text-[#3B82F6]" />
                    <h1 className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                      {activeForum.title}
                    </h1>
                    <span className="hidden truncate text-xs text-zinc-500 dark:text-zinc-400 sm:inline">
                      · {activeForum.category}
                    </span>
                  </>
                ) : (
                  <>
                    <Hash className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                    <h1 className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                      general
                    </h1>
                    <span className="hidden truncate text-xs text-zinc-500 dark:text-zinc-400 sm:inline">
                      · Servidor compartido de la red local
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              {showChatStage && (
                <button
                  type="button"
                  onClick={() => setChatSearchOpen((v) => !v)}
                  title="Buscar mensajes en este chat"
                  className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                    chatSearchOpen
                      ? 'border-[#EA7D00] bg-orange-50 text-[#EA7D00] dark:border-[#1374F6] dark:bg-[#1374F6]/15 dark:text-[#60A5FA]'
                      : 'border-slate-200 bg-white text-zinc-600 hover:bg-slate-50 dark:border-white/10 dark:bg-[#1E2028] dark:text-zinc-300'
                  }`}
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              )}

              {(activeView === 'group' || Boolean(activeMiniGroup)) && (
                <button
                  type="button"
                  onClick={() => setShowMemberDrawer((v) => !v)}
                  title="Mostrar u ocultar lista de miembros"
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showMemberDrawer
                      ? 'border-[#EA7D00] bg-orange-50 text-[#EA7D00] dark:border-[#1374F6] dark:bg-[#1374F6]/15 dark:text-[#60A5FA]'
                      : 'border-slate-200 bg-white text-zinc-700 hover:bg-slate-50 dark:border-white/10 dark:bg-[#1E2028] dark:text-zinc-200'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  Miembros ({drawerOnline.length})
                </button>
              )}

              {activePeer && p2pStatusByPeer[activePeer.id] !== 'connected' && (
                <button
                  type="button"
                  onClick={() => onStartP2P(activePeer.id)}
                  className="hidden items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-slate-50 dark:border-white/10 dark:bg-[#1E2028] dark:text-zinc-200 sm:inline-flex whitespace-nowrap"
                >
                  {p2pStatusLabel(p2pStatusByPeer[activePeer.id])}
                </button>
              )}
            </div>
          </div>

          {/* Search inside active chat bar (Requirement 21) */}
          {showChatStage && chatSearchOpen && (
            <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2 dark:border-white/[0.06] dark:bg-[#111216]">
              <Search className="h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                autoFocus
                value={chatSearchQuery}
                onChange={(e) => setChatSearchQuery(e.target.value)}
                placeholder="Buscar mensajes o autor en este chat..."
                className="min-w-0 flex-1 bg-transparent text-xs text-zinc-950 outline-none dark:text-white"
              />
              {chatSearchQuery && (
                <button
                  type="button"
                  onClick={() => setChatSearchQuery('')}
                  className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  Limpiar
                </button>
              )}
            </div>
          )}

          {/* VIEW: AMIGOS (Requirement 13) */}
          {activeView === 'friends' && (
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {friendsTab === 'add' ? (
                <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-slate-50 p-6 dark:border-white/[0.06] dark:bg-[#111216]">
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    Añadir amigo en la red local
                  </h2>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    Escribe el nombre de usuario único de la persona (por ejemplo{' '}
                    <span className="font-mono">Draco</span> o{' '}
                    <span className="font-mono">DangerHoster</span>).
                  </p>
                  <form onSubmit={handleSendFriendSubmit} className="mt-4 space-y-3">
                    <input
                      type="text"
                      required
                      value={friendUsernameInput}
                      onChange={(e) => setFriendUsernameInput(e.target.value)}
                      placeholder="Introduce el nombre de usuario exacto"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:focus:border-[#1374F6]"
                    />
                    <input
                      type="text"
                      maxLength={120}
                      value={friendNoteInput}
                      onChange={(e) => setFriendNoteInput(e.target.value)}
                      placeholder="Mensaje opcional para tu solicitud..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:focus:border-[#1374F6]"
                    />
                    {friendError && (
                      <p className="text-xs font-medium text-red-600 dark:text-red-400">
                        {friendError}
                      </p>
                    )}
                    {friendFeedback && !friendError && (
                      <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        {friendFeedback}
                      </p>
                    )}
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Enviar solicitud de amistad
                    </button>
                  </form>
                </div>
              ) : friendsTab === 'pending' ? (
                <div className="space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Solicitudes recibidas — {pendingIncoming.length}
                  </p>
                  {pendingIncoming.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                      No tienes solicitudes de amistad pendientes por aceptar.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-white/[0.06] dark:border-white/[0.06]">
                      {pendingIncoming.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between gap-4 px-4 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <UserAvatar
                              name={req.fromUsername}
                              avatarUrl={req.fromAvatar}
                              size="md"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                                {req.fromUsername}
                              </p>
                              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                {req.note || 'Solicitud de amistad recibida'}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onRespondFriendRequest(req.id, 'accept')}
                              title="Aceptar"
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRespondFriendRequest(req.id, 'reject')}
                              title="Rechazar"
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-zinc-700 hover:bg-red-600 hover:text-white dark:bg-zinc-800 dark:text-zinc-300"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {pendingOutgoing.length > 0 && (
                    <div className="pt-3">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Enviadas — {pendingOutgoing.length}
                      </p>
                      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-white/[0.06] dark:border-white/[0.06]">
                        {pendingOutgoing.map((req) => (
                          <div
                            key={req.id}
                            className="flex items-center justify-between px-4 py-2.5 text-xs"
                          >
                            <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                              Para: @{req.toUsername}
                            </span>
                            <span className="text-zinc-500 dark:text-zinc-400">Esperando respuesta</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <div className="relative mb-5">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <input
                      type="text"
                      value={peerSearch}
                      onChange={(e) => setPeerSearch(e.target.value)}
                      placeholder="Buscar amigos..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-white/[0.06] dark:bg-[#111216] dark:text-white dark:focus:border-[#1374F6]"
                    />
                  </div>
                  <p className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {friendsTab === 'online' ? 'Amigos en línea' : 'Todos los amigos'} —{' '}
                    {visibleFriends.length}
                  </p>
                  {visibleFriends.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-white/10">
                      <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                        No hay amigos en esta lista todavía
                      </p>
                      <button
                        type="button"
                        onClick={() => setFriendsTab('add')}
                        className="mt-3 rounded-lg bg-[#EA7D00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6]"
                      >
                        Añadir amigo por usuario
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-white/[0.06] dark:border-white/[0.06]">
                      {visibleFriends.map((peer) => {
                        const pMeta = getPresenceMeta(peer.status, peer.dndEnabled);
                        return (
                          <div
                            key={peer.id}
                            onContextMenu={(e) => openContextForPeer(e, peer.id)}
                            className="flex items-center justify-between gap-4 rounded-lg px-2.5 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                          >
                            <button
                              type="button"
                              onClick={() => setProfilePeerId(peer.id)}
                              className="flex min-w-0 items-center gap-3 text-left"
                            >
                              <div className="relative shrink-0">
                                <UserAvatar
                                  name={getDisplayName(peer)}
                                  avatarUrl={peer.avatarUrl}
                                  size="md"
                                />
                                <StatusDot
                                  status={peer.status}
                                  dndEnabled={peer.dndEnabled}
                                  size="md"
                                  borderClassName="border-white dark:border-[#17181E]"
                                  className="absolute -right-0.5 -bottom-0.5"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                                  {getDisplayName(peer)}
                                  {nicknamesByPeerId[peer.id] && (
                                    <span className="ml-1.5 text-xs font-normal text-zinc-500">
                                      (@{peer.username})
                                    </span>
                                  )}
                                </p>
                                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                  {pMeta.label} · {peer.hostname}
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => selectView(`dm:${peer.id}`)}
                              title="Enviar mensaje directo"
                              className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-zinc-700 hover:bg-[#EA7D00] hover:text-white dark:bg-[#111216] dark:text-zinc-300 dark:hover:bg-[#1374F6] dark:hover:text-white"
                            >
                              <MessageSquare className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* VIEW: EQUIPOS DE LA RED LOCAL (1º En línea/DND, 2º Ausente sin extensión, 3º Desconectado, ZERO IPs) */}
          {activeView === 'devices' && (
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="relative mb-5">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={peerSearch}
                  onChange={(e) => setPeerSearch(e.target.value)}
                  placeholder="Buscar equipo por nombre de usuario o sistema (Linux, Windows...)"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-white/[0.06] dark:bg-[#111216] dark:text-white dark:focus:border-[#1374F6]"
                />
              </div>

              {(['online', 'idle', 'offline'] as const).map((groupStatus) => {
                const sectionList = filteredDevices.filter((p) => {
                  const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
                  if (groupStatus === 'online') return eff === 'online' || eff === 'dnd';
                  return eff === groupStatus;
                });
                const sectionTitle =
                  groupStatus === 'online'
                    ? 'Conectados (con extensión)'
                    : groupStatus === 'idle'
                      ? 'Ausente (PC encendido sin extensión)'
                      : 'Desconectado (PC apagado)';
                if (groupStatus === 'idle' && sectionList.length === 0) return null;
                return (
                  <div key={groupStatus} className="mb-6">
                    <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      {sectionTitle} — {sectionList.length}
                    </p>
                    {sectionList.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                        {groupStatus === 'online'
                          ? 'No hay otros equipos conectados con la extensión abierta ahora.'
                          : 'No hay equipos desconectados.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-white/[0.06] dark:border-white/[0.06]">
                        {sectionList.map((peer) => {
                          const pMeta = getPresenceMeta(peer.status, peer.dndEnabled);
                          return (
                            <div
                              key={peer.id}
                              onContextMenu={(e) => openContextForPeer(e, peer.id)}
                              className="flex items-center justify-between gap-4 rounded-lg px-2.5 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                            >
                              <button
                                type="button"
                                onClick={() => setProfilePeerId(peer.id)}
                                className="flex min-w-0 items-center gap-3 text-left"
                              >
                                <div className="relative shrink-0">
                                  <UserAvatar
                                    name={getDisplayName(peer)}
                                    avatarUrl={peer.avatarUrl}
                                    size="md"
                                  />
                                  <StatusDot
                                    status={peer.status}
                                    dndEnabled={peer.dndEnabled}
                                    size="md"
                                    borderClassName="border-white dark:border-[#17181E]"
                                    className="absolute -right-0.5 -bottom-0.5"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                                      {getDisplayName(peer)}
                                    </span>
                                    {peer.isAccessPoint && (
                                      <span className="font-mono text-[10px] font-bold text-[#EA7D00] dark:text-[#60A5FA]">
                                        DangerHoster / Red
                                      </span>
                                    )}
                                    <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                      {peer.hostname}
                                    </span>
                                  </div>
                                  <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                    {pMeta.label} ·{' '}
                                    {peer.osName || peer.browser || 'Equipo LAN'}
                                  </p>
                                </div>
                              </button>
                              <div className="flex shrink-0 items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => selectView(`dm:${peer.id}`)}
                                  title="Abrir mensaje directo"
                                  className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-zinc-700 hover:bg-[#EA7D00] hover:text-white dark:bg-[#111216] dark:text-zinc-300 dark:hover:bg-[#1374F6] dark:hover:text-white"
                                >
                                  <MessageSquare className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* VIEW: CHAT STAGE (#general, DM, Mini-Group, Forum Server) + MEMBER DRAWER */}
          {showChatStage && (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div className="flex min-w-0 flex-1 flex-col">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget === e.target) setIsDragging(false);
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files?.length) {
                      await attachFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`flex-1 overflow-y-auto px-5 py-4 transition-colors ${
                    isDragging
                      ? 'bg-orange-50/40 ring-2 ring-inset ring-[#EA7D00] dark:bg-blue-950/20 dark:ring-[#1374F6]'
                      : ''
                  }`}
                >
                  {visibleMessages.length === 0 ? (
                    <div className="mx-auto my-12 max-w-md text-center">
                      <p className="text-base font-bold text-zinc-950 dark:text-white">
                        {chatSearchQuery
                          ? 'Sin resultados para tu búsqueda'
                          : activeView === 'group'
                            ? 'Bienvenido a #general de tu red local'
                            : activeMiniGroup
                              ? `Inicio del mini-grupo ${activeMiniGroup.name}`
                              : activeForum
                                ? activeForum.description || activeForum.title
                                : `Inicio del chat con @${activePeer ? getDisplayName(activePeer) : 'equipo'}`}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                        {activeView === 'group'
                          ? 'Todos los ordenadores conectados a esta red local comparten este canal general.'
                          : 'Envía texto, imágenes o archivos adjuntos al instante.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      {visibleMessages.map((msg, idx) => {
                        if (msg.kind === 'system') {
                          return (
                            <div
                              key={msg.id}
                              className="py-2 text-center text-xs text-zinc-500 tabular-nums dark:text-zinc-400"
                            >
                              — {msg.text} · {formatClock(msg.timestamp)} —
                            </div>
                          );
                        }

                        const prev = idx > 0 ? visibleMessages[idx - 1] : null;
                        const grouped =
                          Boolean(prev) &&
                          prev!.kind === 'message' &&
                          prev!.senderId === msg.senderId &&
                          msg.timestamp - prev!.timestamp < 300_000 &&
                          !msg.replyTo;

                        const isSelf = msg.senderId === selfId;
                        const displaySender =
                          nicknamesByPeerId[msg.senderId] || msg.senderName;
                        const authorPeer = peers.find((p) => p.id === msg.senderId);
                        const authorNameColor = sanitizeHexColor(
                          isSelf
                            ? nameColor || msg.senderNameColor
                            : authorPeer?.nameColor || msg.senderNameColor
                        );

                        const channelContext: 'group' | 'dm' | 'minigroup' | 'forum' =
                          activeView === 'group'
                            ? 'group'
                            : activeView.startsWith('dm:')
                              ? 'dm'
                              : activeMiniGroup
                                ? 'minigroup'
                                : 'forum';

                        const handleReact = (emoji: string) =>
                          onToggleReaction(
                            channelContext,
                            msg.id,
                            emoji,
                            activeForum?.id,
                            activePeer?.id,
                            activeMiniGroup?.id
                          );

                        const handleReply = () => {
                          setReplyTarget({
                            id: msg.id,
                            senderName: displaySender,
                            text: msg.text || '📎 Adjunto'
                          });
                          composerInputRef.current?.focus();
                        };

                        if (grouped) {
                          return (
                            <div
                              key={msg.id}
                              className="group/msg relative flex items-baseline gap-3.5 rounded-md px-2.5 py-0.5 hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                            >
                              <MessageHoverToolbar onReact={handleReact} onReply={handleReply} />
                              <span className="w-10 shrink-0 text-right font-mono text-[10px] text-zinc-400 opacity-0 tabular-nums group-hover/msg:opacity-100">
                                {formatClock(msg.timestamp)}
                              </span>
                              <div className="min-w-0 flex-1">
                                {msg.text && (
                                  <p className="text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 break-words">
                                    {msg.text}
                                  </p>
                                )}
                                <MessageExtras
                                  selfId={selfId}
                                  attachments={msg.attachments}
                                  reactions={msg.reactions}
                                  onOpenImage={(src, caption) =>
                                    setLightboxImage({ src, caption })
                                  }
                                  onReact={handleReact}
                                />
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={msg.id}
                            className="group/msg relative mt-2.5 flex items-start gap-3.5 rounded-md px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                          >
                            <MessageHoverToolbar onReact={handleReact} onReply={handleReply} />
                            <button
                              type="button"
                              onClick={() => {
                                if (!isSelf) setProfilePeerId(msg.senderId);
                              }}
                              onContextMenu={(e) => openContextForPeer(e, msg.senderId)}
                              className="shrink-0"
                            >
                              <UserAvatar
                                name={displaySender}
                                avatarUrl={isSelf ? avatarUrl : msg.senderAvatar}
                                size="md"
                              />
                            </button>
                            <div className="min-w-0 flex-1">
                              <MessageReplyQuote replyTo={msg.replyTo} />
                              <div className="flex flex-wrap items-baseline gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isSelf) setProfilePeerId(msg.senderId);
                                  }}
                                  onContextMenu={(e) => openContextForPeer(e, msg.senderId)}
                                  style={authorNameColor ? { color: authorNameColor } : undefined}
                                  className={`text-sm font-bold hover:underline ${
                                    isSelf
                                      ? 'text-[#EA7D00] dark:text-[#3B82F6]'
                                      : 'text-zinc-950 dark:text-white'
                                  }`}
                                >
                                  {displaySender}
                                </button>
                                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {msg.senderHostname} · {formatClock(msg.timestamp)}
                                </span>
                                {msg.transport === 'p2p' && (
                                  <span className="font-mono text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    P2P
                                  </span>
                                )}
                              </div>
                              {msg.text && (
                                <p className="mt-0.5 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 break-words">
                                  {msg.text}
                                </p>
                              )}
                              <MessageExtras
                                selfId={selfId}
                                attachments={msg.attachments}
                                reactions={msg.reactions}
                                onOpenImage={(src, caption) => setLightboxImage({ src, caption })}
                                onReact={handleReact}
                              />
                            </div>
                          </div>
                        );
                      })}
                      <div ref={messagesEndRef} />
                    </div>
                  )}
                </div>

                {/* Composer */}
                <div className="relative px-5 pt-2 pb-4">
                  {activeTypingUsers.length > 0 && (
                    <p className="mb-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {activeTypingUsers.join(', ')}{' '}
                      {activeTypingUsers.length === 1 ? 'está' : 'están'} escribiendo...
                    </p>
                  )}

                  <ComposerPendingBar
                    replyTarget={replyTarget}
                    pendingAttachments={pendingAttachments}
                    error={composerError}
                    onClearReply={() => setReplyTarget(null)}
                    onRemoveAttachment={(index) =>
                      setPendingAttachments((prev) => prev.filter((_, idx) => idx !== index))
                    }
                  />

                  <form
                    onSubmit={handleSend}
                    className="relative flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 dark:border-white/[0.06] dark:bg-[#22242D]"
                  >
                    {emojiOpen && (
                      <QuickEmojiPopover
                        onPick={(em) => {
                          setDraft((prev) => `${prev}${em}`);
                          setEmojiOpen(false);
                          composerInputRef.current?.focus();
                        }}
                      />
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*,.txt,.pdf,.json,.csv,.md,.zip"
                      className="hidden"
                      onChange={async (e) => {
                        if (e.target.files?.length) await attachFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Adjuntar imagen o archivo"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-slate-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      <ImagePlus className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setEmojiOpen((v) => !v)}
                      title="Emojis"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-slate-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      <Smile className="h-4 w-4" />
                    </button>

                    <input
                      ref={composerInputRef}
                      type="text"
                      value={draft}
                      onPaste={handlePaste}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (activeView === 'group' || activeView.startsWith('dm:')) {
                          onTyping(activeView === 'group' ? 'group' : activeView.slice(3));
                        }
                      }}
                      placeholder={
                        activeView === 'group'
                          ? 'Enviar mensaje a #general'
                          : activePeer
                            ? `Enviar mensaje a @${getDisplayName(activePeer)}`
                            : activeMiniGroup
                              ? `Enviar mensaje a ${activeMiniGroup.name}`
                              : `Responder en ${activeForum?.title || 'foro'}`
                      }
                      className="min-w-0 flex-1 bg-transparent text-sm text-zinc-950 outline-none placeholder:text-zinc-500 dark:text-white dark:placeholder:text-zinc-400"
                    />
                    <button
                      type="submit"
                      disabled={
                        (!connected && activeView === 'group') ||
                        (!draft.trim() && pendingAttachments.length === 0)
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#EA7D00] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#CF6D00] disabled:opacity-45 dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Enviar
                    </button>
                  </form>
                </div>
              </div>

              {/* Right Member List Drawer for #general & Mini-Groups (Conectados, Ausente sin extensión, Desconectados) */}
              {showMemberDrawer && (activeView === 'group' || Boolean(activeMiniGroup)) && (
                <aside className="hidden w-[228px] shrink-0 overflow-y-auto border-l border-slate-200 bg-[#F3F5F8] p-3 dark:border-white/[0.06] dark:bg-[#111216] lg:block">
                  <div className="mb-4">
                    <p className="mb-2 px-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      Conectados — {drawerOnline.length}
                    </p>
                    <div className="space-y-1">
                      {drawerOnline.map((peer) => {
                        const isSelf = peer.id === selfId;
                        const statusProp = isSelf ? (connected ? presenceStatus : 'offline') : peer.status;
                        const dndProp = isSelf ? dndEnabled : peer.dndEnabled;
                        return (
                          <button
                            key={peer.id}
                            type="button"
                            onClick={() => {
                              if (!isSelf) setProfilePeerId(peer.id);
                              else setSelfPopoverOpen(true);
                            }}
                            onContextMenu={(e) => openContextForPeer(e, peer.id)}
                            className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-slate-200/70 dark:hover:bg-[#1A1C23]"
                          >
                            <div className="relative shrink-0">
                              <UserAvatar
                                name={getDisplayName(peer)}
                                avatarUrl={isSelf ? avatarUrl : peer.avatarUrl}
                                size="xs"
                              />
                              <StatusDot
                                status={statusProp}
                                dndEnabled={dndProp}
                                size="xs"
                                borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                                className="absolute -right-0.5 -bottom-0.5"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {isSelf ? `${username} (tú)` : getDisplayName(peer)}
                              </p>
                              <p className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                                {getPresenceMeta(statusProp, dndProp).label} · {peer.hostname}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {drawerIdle.length > 0 && (
                    <div className="mb-4">
                      <p className="mb-2 px-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        Ausente (sin ext.) — {drawerIdle.length}
                      </p>
                      <div className="space-y-1">
                        {drawerIdle.map((peer) => (
                          <button
                            key={peer.id}
                            type="button"
                            onClick={() => setProfilePeerId(peer.id)}
                            onContextMenu={(e) => openContextForPeer(e, peer.id)}
                            className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-slate-200/70 dark:hover:bg-[#1A1C23]"
                          >
                            <div className="relative shrink-0">
                              <UserAvatar
                                name={getDisplayName(peer)}
                                avatarUrl={peer.avatarUrl}
                                size="xs"
                              />
                              <StatusDot
                                status="idle"
                                dndEnabled={peer.dndEnabled}
                                size="xs"
                                borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                                className="absolute -right-0.5 -bottom-0.5"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                                {getDisplayName(peer)}
                              </p>
                              <p className="truncate text-[10px] text-amber-600 dark:text-amber-400">
                                PC encendido sin extensión
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {drawerOffline.length > 0 && (
                    <div>
                      <p className="mb-2 px-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Desconectados — {drawerOffline.length}
                      </p>
                      <div className="space-y-1 opacity-70">
                        {drawerOffline.map((peer) => (
                          <button
                            key={peer.id}
                            type="button"
                            onClick={() => setProfilePeerId(peer.id)}
                            onContextMenu={(e) => openContextForPeer(e, peer.id)}
                            className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-slate-200/70 dark:hover:bg-[#1A1C23]"
                          >
                            <div className="relative shrink-0">
                              <UserAvatar
                                name={getDisplayName(peer)}
                                avatarUrl={peer.avatarUrl}
                                size="xs"
                              />
                              <StatusDot
                                status="offline"
                                size="xs"
                                borderClassName="border-[#F3F5F8] dark:border-[#111216]"
                                className="absolute -right-0.5 -bottom-0.5"
                              />
                            </div>
                            <p className="truncate text-xs font-medium text-zinc-700 dark:text-zinc-300">
                              {getDisplayName(peer)}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </aside>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Right-Click Context Menu (Requirement 16 & 23) */}
      {contextMenu && (() => {
        const targetPeer = peers.find((p) => p.id === contextMenu.peerId);
        if (!targetPeer) return null;
        const isFriend = friendPeerIds.has(targetPeer.id);
        return (
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-56 rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-2xl dark:border-zinc-700 dark:bg-[#18191E]"
          >
            <button
              type="button"
              onClick={() => {
                setProfilePeerId(targetPeer.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              Ver perfil
            </button>
            <button
              type="button"
              onClick={() => {
                onPingPeer(targetPeer.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-semibold text-[#EA7D00] hover:bg-orange-50 dark:text-[#60A5FA] dark:hover:bg-[#1374F6]/15"
            >
              <span>Hacer Ping</span>
              <BellRing className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                selectView(`dm:${targetPeer.id}`);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              Enviar mensaje directo
            </button>
            <button
              type="button"
              onClick={() => {
                setMoteModalPeerId(targetPeer.id);
                setMoteDraft(nicknamesByPeerId[targetPeer.id] || '');
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              <span>Cambiar mote (solo tú)</span>
              <Tag className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (isFriend) onRemoveFriend(targetPeer.id);
                else onSendFriendRequest(targetPeer.username);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              {isFriend ? 'Quitar amigo' : 'Añadir amigo'}
            </button>

            <div className="my-1 h-px bg-slate-200 dark:bg-white/10" />

            <div className="relative">
              <button
                type="button"
                onClick={() => setContextCatSubOpen((v) => !v)}
                className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-white/10"
              >
                <span>Añadir a categoría</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {contextCatSubOpen && (
                <div className="mt-1 space-y-0.5 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-zinc-700 dark:bg-[#111216]">
                  {pinCategories.map((cat) => {
                    const assigned = cat.peerIds.includes(targetPeer.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          onTogglePeerInCategory(targetPeer.id, cat.id);
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-white dark:hover:bg-white/10"
                      >
                        <span className="flex items-center gap-2 font-medium" style={{ color: cat.color }}>
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cat.color }} />
                          {cat.name}
                        </span>
                        {assigned && <Check className="h-3 w-3 text-emerald-500" />}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setCatModalPeerId(targetPeer.id);
                      setCatNameDraft('');
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 font-semibold text-zinc-700 hover:bg-white dark:text-zinc-200 dark:hover:bg-white/10"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    + Añadir categoría
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onCloseDm(targetPeer.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              Cerrar MD
            </button>
          </div>
        );
      })()}

      {/* Modal: Busca o inicia una conversación / Crear Mini-Grupo (Requirements 5, 19, 21) */}
      {dmPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setDmPickerOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-zinc-800">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDmPickerTab('dm')}
                  className={`rounded-md px-3 py-1 text-xs font-bold ${
                    dmPickerTab === 'dm'
                      ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Mensaje directo
                </button>
                <button
                  type="button"
                  onClick={() => setDmPickerTab('minigroup')}
                  className={`rounded-md px-3 py-1 text-xs font-bold ${
                    dmPickerTab === 'minigroup'
                      ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Crear Mini-Grupo
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDmPickerOpen(false)}
                className="text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dmPickerTab === 'dm' ? (
              <div className="p-4">
                <input
                  type="text"
                  autoFocus
                  value={dmPickerQuery}
                  onChange={(e) => setDmPickerQuery(e.target.value)}
                  placeholder="Buscar ordenador o usuario (incluye MDs cerrados)..."
                  className="mb-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:focus:border-[#1374F6]"
                />
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {allOtherPeers
                    .filter((p) => {
                      const q = dmPickerQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        p.username.toLowerCase().includes(q) ||
                        getDisplayName(p).toLowerCase().includes(q) ||
                        p.hostname.toLowerCase().includes(q)
                      );
                    })
                    .map((peer) => (
                      <button
                        key={peer.id}
                        type="button"
                        onClick={() => {
                          selectView(`dm:${peer.id}`);
                          setDmPickerOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/5"
                      >
                        <div className="flex items-center gap-2.5">
                          <UserAvatar
                            name={getDisplayName(peer)}
                            avatarUrl={peer.avatarUrl}
                            size="sm"
                          />
                          <div>
                            <p className="text-xs font-bold text-zinc-950 dark:text-white">
                              {getDisplayName(peer)}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {getPresenceMeta(peer.status, peer.dndEnabled).label} ·{' '}
                              {peer.hostname}
                            </p>
                          </div>
                        </div>
                        {closedDmIds.includes(peer.id) && (
                          <span className="text-[10px] font-semibold text-[#EA7D00] dark:text-[#60A5FA]">
                            Reabrir MD
                          </span>
                        )}
                      </button>
                    ))}
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateMiniGroupSubmit} className="space-y-3 p-4">
                <div className="flex items-center gap-3">
                  <label className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-slate-300 bg-slate-50 text-zinc-500 hover:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-900">
                    {newMgAvatar ? (
                      <img src={newMgAvatar} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Camera className="h-4 w-4" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          setNewMgAvatar(await resizeImageToAvatar(f));
                        } catch {}
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={newMgName}
                    onChange={(e) => setNewMgName(e.target.value)}
                    placeholder="Nombre del mini-grupo..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none focus:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:focus:border-[#1374F6]"
                  />
                </div>
                <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  Elige los equipos participantes:
                </p>
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {allOtherPeers.map((peer) => {
                    const checked = newMgMembers.includes(peer.id);
                    return (
                      <label
                        key={peer.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 hover:bg-slate-100 dark:hover:bg-white/5"
                      >
                        <div className="flex items-center gap-2">
                          <UserAvatar
                            name={getDisplayName(peer)}
                            avatarUrl={peer.avatarUrl}
                            size="xs"
                          />
                          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                            {getDisplayName(peer)}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewMgMembers((prev) =>
                              checked ? prev.filter((id) => id !== peer.id) : [...prev, peer.id]
                            )
                          }
                        />
                      </label>
                    );
                  })}
                </div>
                <button
                  type="submit"
                  disabled={!newMgName.trim() || newMgMembers.length === 0}
                  className="w-full rounded-lg bg-[#EA7D00] py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] disabled:opacity-45 dark:bg-[#1374F6]"
                >
                  Crear Mini-Grupo
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Edit Mini-Group Name & Image (Requirement 22) */}
      {editMgModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setEditMgModal(null)}
        >
          <form
            onSubmit={handleEditMiniGroupSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
              Editar Mini-Grupo
            </h3>
            <div className="flex items-center gap-3">
              <label className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-slate-300 bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900">
                {editMgAvatar ? (
                  <img src={editMgAvatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-4 w-4 text-zinc-500" />
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setEditMgAvatar(await resizeImageToAvatar(f));
                    } catch {}
                  }}
                />
              </label>
              <input
                type="text"
                required
                value={editMgName}
                onChange={(e) => setEditMgName(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditMgModal(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#EA7D00] px-4 py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Create New Forum Server (Requirement 8) */}
      {newForumOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setNewForumOpen(false)}
        >
          <form
            onSubmit={handleCreateForumSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
              Crear nuevo servidor de foro
            </h3>
            <div className="flex items-center gap-3">
              <label className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-slate-300 bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900">
                {newForumIcon ? (
                  <img src={newForumIcon} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-4 w-4 text-zinc-500" />
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setNewForumIcon(await resizeImageToAvatar(f));
                    } catch {}
                  }}
                />
              </label>
              <input
                type="text"
                required
                value={newForumTitle}
                onChange={(e) => setNewForumTitle(e.target.value)}
                placeholder="Nombre del foro (ej. Impresoras 3D)"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
              />
            </div>
            <input
              type="text"
              value={newForumDesc}
              onChange={(e) => setNewForumDesc(e.target.value)}
              placeholder="Descripción breve..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <select
              value={newForumCat}
              onChange={(e) => setNewForumCat(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            >
              <option value="General">General</option>
              <option value="Soporte">Soporte</option>
              <option value="Proyectos">Proyectos</option>
              <option value="Avisos">Avisos</option>
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewForumOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#EA7D00] px-4 py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
              >
                Crear foro
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Rich User Profile Card (Requirement 24) */}
      {profilePeer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setProfilePeerId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <div
              className="relative z-0 h-20 bg-gradient-to-r from-[#EA7D00] to-[#F59E0B] dark:from-[#1374F6] dark:to-[#3B82F6]"
              style={
                sanitizeHexColor(profilePeer.bannerColor)
                  ? { background: sanitizeHexColor(profilePeer.bannerColor) }
                  : undefined
              }
            >
              <button
                type="button"
                onClick={() => setProfilePeerId(null)}
                className="absolute top-3 right-3 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/30 text-white hover:bg-black/50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative z-10 px-5 pb-5">
              <div className="relative z-10 -mt-9 mb-3 inline-block rounded-full border-4 border-white bg-white dark:border-[#111216] dark:bg-[#111216]">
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
              <h3
                className="text-lg font-extrabold text-zinc-950 dark:text-white"
                style={
                  sanitizeHexColor(profilePeer.nameColor)
                    ? { color: sanitizeHexColor(profilePeer.nameColor) }
                    : undefined
                }
              >
                {getDisplayName(profilePeer)}
              </h3>
              <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                @{profilePeer.username} · {profilePeer.hostname} ·{' '}
                {getPresenceMeta(profilePeer.status, profilePeer.dndEnabled).label}
              </p>

              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-zinc-800 dark:bg-[#0B0C10]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Sobre mí
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                  {profilePeer.bio || 'Sin descripción pública todavía.'}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    selectView(`dm:${profilePeer.id}`);
                    setProfilePeerId(null);
                  }}
                  className="flex-1 rounded-lg bg-[#EA7D00] py-2 text-xs font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6]"
                >
                  Enviar MD
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPingPeer(profilePeer.id);
                    setProfilePeerId(null);
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Hacer Ping
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoteModalPeerId(profilePeer.id);
                    setMoteDraft(nicknamesByPeerId[profilePeer.id] || '');
                    setProfilePeerId(null);
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Mote
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Local-only Mote / Nickname (Requirement 23) */}
      {moteModalPeerId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setMoteModalPeerId(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSetLocalNickname(moteModalPeerId, moteDraft);
              setMoteModalPeerId(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
              Cambiar mote local (solo visible para ti)
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Deja el campo vacío para volver a mostrar el nombre público elegido por ese usuario.
            </p>
            <input
              type="text"
              maxLength={32}
              autoFocus
              value={moteDraft}
              onChange={(e) => setMoteDraft(e.target.value)}
              placeholder="Ej. PC Diseño o Dani..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoteModalPeerId(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#EA7D00] px-4 py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
              >
                Guardar mote
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Create Pin Category (Requirement 16) */}
      {catModalPeerId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setCatModalPeerId(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!catNameDraft.trim()) return;
              onCreatePinCategory(catNameDraft.trim(), catColorDraft, catModalPeerId);
              setCatModalPeerId(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-[#111216]"
          >
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
              Nueva categoría para separar chats
            </h3>
            <input
              type="text"
              required
              maxLength={28}
              autoFocus
              value={catNameDraft}
              onChange={(e) => setCatNameDraft(e.target.value)}
              placeholder="Nombre (ej. Primary Friends, Oficina...)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-zinc-950 outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
            />
            <div className="flex items-center gap-2">
              {CATEGORY_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatColorDraft(c)}
                  className={`h-6 w-6 rounded-full ${
                    catColorDraft === c ? 'ring-2 ring-zinc-950 ring-offset-2 dark:ring-white' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCatModalPeerId(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#EA7D00] px-4 py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
              >
                Crear categoría
              </button>
            </div>
          </form>
        </div>
      )}

      <AccountSettingsModal
        open={settingsOpen}
        initialSection={settingsSection}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={onToggleTheme}
        username={username}
        bio={bio}
        hostname={hostname}
        avatarUrl={avatarUrl}
        bannerColor={bannerColor}
        nameColor={nameColor}
        presenceStatus={presenceStatus}
        dndEnabled={dndEnabled}
        selfIp={selfIp}
        profileError={profileError}
        connected={connected}
        hubUrl={hubUrl}
        hubError={hubError}
        systemInfo={systemInfo}
        hostSession={hostSession}
        onUpdateProfile={onUpdateProfile}
        onUpdatePresence={onUpdatePresence}
        onResetUsername={onResetUsername}
        onStartHosting={onStartHosting}
        onStopHosting={onStopHosting}
        onConnectIp={onConnectIp}
        onResetHub={onResetHub}
      />

      <ImageLightboxModal image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
