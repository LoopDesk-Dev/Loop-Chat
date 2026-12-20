import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChatAttachment,
  ChatMessage,
  ForumPost,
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
import {
  decodeLanCodeToUrl,
  encodeLanIpToCode,
  readPersistedValue,
  removePersistedValue,
  writePersistedValue
} from '../utils/cookies';
import { generateAnonUsername } from '../utils/presence';
import { sanitizeHexColor } from '../utils/colors';

interface UseLoopChatOptions {
  storagePrefix: string;
  defaultBrowserLabel: string;
  hostnameSuffix?: string;
  requireOnboarding?: boolean;
}

interface RtcChannelEntry {
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  ready: boolean;
}

export interface PingAlert {
  fromId: string;
  fromUsername: string;
  fromAvatar?: string;
  timestamp: number;
}

function getOrCreateClientId(storageKey: string): string {
  const existing = readPersistedValue(storageKey);
  if (existing) return existing;
  const created =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `lc-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  writePersistedValue(storageKey, created);
  return created;
}

function getOrCreatePersistentUsername(storagePrefix: string): string {
  const key = `${storagePrefix}_username`;
  const existing = (readPersistedValue(key) || '').trim();
  if (existing) {
    writePersistedValue(`${storagePrefix}_onboarded`, '1');
    return existing;
  }
  const generated = generateAnonUsername();
  writePersistedValue(key, generated);
  writePersistedValue(`${storagePrefix}_onboarded`, '1');
  return generated;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = readPersistedValue(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function sanitizeHubHttpUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/github\.com/i.test(clean)) return '';
  return clean.replace(/^https:\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/i, 'http://$1');
}

export function normalizeHubHttpUrl(rawInput: string): string {
  const raw = sanitizeHubHttpUrl(rawInput);
  if (!raw) return window.location.origin;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.includes(':')) return `http://${raw}`;
  return `http://${raw}:3980`;
}

function toWsUrl(httpBase: string): string {
  if (!httpBase || httpBase === window.location.origin) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  if (httpBase.startsWith('https://')) return `${httpBase.replace(/^https:\/\//, 'wss://')}/ws`;
  if (httpBase.startsWith('http://')) return `${httpBase.replace(/^http:\/\//, 'ws://')}/ws`;
  return `ws://${httpBase}/ws`;
}

export function useLoopChat({
  storagePrefix,
  defaultBrowserLabel,
  hostnameSuffix = '',
  requireOnboarding = false
}: UseLoopChatOptions) {
  const clientIdRef = useRef<string>(getOrCreateClientId(`${storagePrefix}_client_id`));
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const rtcMapRef = useRef<Map<string, RtcChannelEntry>>(new Map());

  const [hubUrl, setHubUrl] = useState<string>(() => {
    const persisted = readPersistedValue(`${storagePrefix}_hub_url`) || '';
    const sanitized = sanitizeHubHttpUrl(persisted);
    if (persisted && sanitized && sanitized !== persisted) {
      writePersistedValue(`${storagePrefix}_hub_url`, sanitized);
    }
    return sanitized || window.location.origin;
  });
  const [onboarded, setOnboarded] = useState<boolean>(() => {
    void requireOnboarding;
    return true;
  });
  const [connected, setConnected] = useState(false);
  const [hubError, setHubError] = useState<string | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [selfIp, setSelfIp] = useState<string>('');
  const [hostname, setHostname] = useState<string>('Ordenador-Local');
  const [username, setUsername] = useState<string>(() =>
    getOrCreatePersistentUsername(storagePrefix)
  );
  const [bio, setBio] = useState<string>(() => {
    return readPersistedValue(`${storagePrefix}_bio`) || '';
  });
  const [avatarUrl, setAvatarUrl] = useState<string>(() => {
    return readPersistedValue(`${storagePrefix}_avatar`) || '';
  });
  const [bannerColor, setBannerColor] = useState<string>(() => {
    return sanitizeHexColor(readPersistedValue(`${storagePrefix}_banner_color`)) || '';
  });
  const [nameColor, setNameColor] = useState<string>(() => {
    return sanitizeHexColor(readPersistedValue(`${storagePrefix}_name_color`)) || '';
  });
  const [presenceStatus, setPresenceStatus] = useState<PeerStatus>(() => {
    const saved = readPersistedValue(`${storagePrefix}_presence_status`);
    if (saved === 'idle' || saved === 'dnd' || saved === 'offline' || saved === 'online') {
      return saved;
    }
    return 'online';
  });
  const [dndEnabled, setDndEnabled] = useState<boolean>(() => {
    return readPersistedValue(`${storagePrefix}_dnd`) === '1';
  });
  const [hostSession, setHostSession] = useState<HostSessionInfo | null>(() =>
    readJsonStorage<HostSessionInfo | null>(`${storagePrefix}_host_session`, null)
  );

  const [peers, setPeers] = useState<Peer[]>([]);
  const [groupMessages, setGroupMessages] = useState<ChatMessage[]>([]);
  const [dmMessages, setDmMessages] = useState<ChatMessage[]>([]);
  const [miniGroups, setMiniGroups] = useState<MiniGroup[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [forums, setForums] = useState<ForumTopic[]>([]);
  const [typingByTarget, setTypingByTarget] = useState<Record<string, string[]>>({});
  const [p2pStatusByPeer, setP2pStatusByPeer] = useState<Record<string, P2PStatus>>({});

  // Client-only UI states (local motes, pin categories, closed DMs, activity sort, unread pins)
  const [nicknamesByPeerId, setNicknamesByPeerId] = useState<Record<string, string>>(() =>
    readJsonStorage<Record<string, string>>(`${storagePrefix}_nicknames`, {})
  );
  const [pinCategories, setPinCategories] = useState<PinCategory[]>(() =>
    readJsonStorage<PinCategory[]>(`${storagePrefix}_categories`, [])
  );
  const [closedDmIds, setClosedDmIds] = useState<string[]>(() =>
    readJsonStorage<string[]>(`${storagePrefix}_closed_dms`, [])
  );
  const [lastActivityByDm, setLastActivityByDm] = useState<Record<string, number>>({});
  const [unreadByChannel, setUnreadByChannel] = useState<Record<string, number>>({});
  const [unreadSenders, setUnreadSenders] = useState<
    Record<string, { count: number; channelKey: string }>
  >({});
  const [pingAlert, setPingAlert] = useState<PingAlert | null>(null);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const usernameRef = useRef(username);
  usernameRef.current = username;
  const hostnameRef = useRef(hostname);
  hostnameRef.current = hostname;
  const avatarRef = useRef(avatarUrl);
  avatarRef.current = avatarUrl;
  const bioRef = useRef(bio);
  bioRef.current = bio;
  const bannerColorRef = useRef(bannerColor);
  bannerColorRef.current = bannerColor;
  const nameColorRef = useRef(nameColor);
  nameColorRef.current = nameColor;
  const presenceStatusRef = useRef<PeerStatus>(presenceStatus);
  presenceStatusRef.current = presenceStatus;
  const dndEnabledRef = useRef<boolean>(dndEnabled);
  dndEnabledRef.current = dndEnabled;
  const activeChannelRef = useRef<string>('group');

  const sendRawWs = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const bumpUnread = useCallback((channelKey: string, senderId?: string) => {
    if (activeChannelRef.current === channelKey) return;
    setUnreadByChannel((prev) => ({ ...prev, [channelKey]: (prev[channelKey] || 0) + 1 }));
    if (senderId && senderId !== clientIdRef.current) {
      setUnreadSenders((prev) => ({
        ...prev,
        [senderId]: { count: (prev[senderId]?.count || 0) + 1, channelKey }
      }));
    }
  }, []);

  const markChannelRead = useCallback((channelKey: string) => {
    activeChannelRef.current = channelKey;
    setUnreadByChannel((prev) => ({ ...prev, [channelKey]: 0 }));
    if (channelKey.startsWith('dm:')) {
      const pid = channelKey.slice(3);
      setUnreadSenders((prev) => {
        const next = { ...prev };
        delete next[pid];
        return next;
      });
    } else if (channelKey === 'group') {
      setUnreadSenders((prev) => {
        const next = { ...prev };
        for (const [pid, meta] of Object.entries(next)) {
          if (meta.channelKey === 'group') delete next[pid];
        }
        return next;
      });
    }
  }, []);

  const ensureRtcConnection = useCallback(
    (peerId: string, initiate: boolean): RtcChannelEntry | null => {
      if (typeof RTCPeerConnection === 'undefined') return null;
      const existing = rtcMapRef.current.get(peerId);
      if (existing && existing.pc.connectionState !== 'failed' && existing.pc.connectionState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      });
      const entry: RtcChannelEntry = { pc, dc: null, ready: false };
      rtcMapRef.current.set(peerId, entry);

      setP2pStatusByPeer((prev) => ({ ...prev, [peerId]: 'connecting' }));

      const attachDc = (dc: RTCDataChannel) => {
        entry.dc = dc;
        dc.addEventListener('open', () => {
          entry.ready = true;
          setP2pStatusByPeer((prev) => ({ ...prev, [peerId]: 'connected' }));
        });
        dc.addEventListener('close', () => {
          entry.ready = false;
          setP2pStatusByPeer((prev) => ({ ...prev, [peerId]: 'relay' }));
        });
        dc.addEventListener('message', (ev) => {
          try {
            const parsed = JSON.parse(String(ev.data)) as {
              type?: string;
              message?: ChatMessage;
              messageId?: string;
              reactions?: Record<string, string[]>;
            };
            if (parsed?.type === 'p2p:dm' && parsed.message) {
              const incoming = parsed.message;
              const otherId =
                incoming.senderId === clientIdRef.current ? incoming.recipientId : incoming.senderId;
              if (otherId) {
                setLastActivityByDm((prev) => ({
                  ...prev,
                  [otherId]: Math.max(prev[otherId] || 0, incoming.timestamp)
                }));
                setClosedDmIds((prev) => {
                  if (!prev.includes(otherId)) return prev;
                  const next = prev.filter((id) => id !== otherId);
                  writePersistedValue(`${storagePrefix}_closed_dms`, JSON.stringify(next));
                  return next;
                });
                if (incoming.senderId !== clientIdRef.current) {
                  bumpUnread(`dm:${otherId}`, incoming.senderId);
                }
              }
              setDmMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
            } else if (parsed?.type === 'p2p:react' && parsed.messageId && parsed.reactions) {
              setDmMessages((prev) =>
                prev.map((m) =>
                  m.id === parsed.messageId ? { ...m, reactions: parsed.reactions } : m
                )
              );
            }
          } catch {
            // ignore
          }
        });
      };

      pc.addEventListener('datachannel', (ev) => {
        attachDc(ev.channel);
      });

      pc.addEventListener('icecandidate', (ev) => {
        if (ev.candidate) {
          sendRawWs({ type: 'webrtc:ice', toPeerId: peerId, candidate: ev.candidate });
        }
      });

      pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          entry.ready = false;
          setP2pStatusByPeer((prev) => ({ ...prev, [peerId]: 'relay' }));
        }
      });

      if (initiate) {
        const dc = pc.createDataChannel('loop-chat-p2p');
        attachDc(dc);
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendRawWs({ type: 'webrtc:offer', toPeerId: peerId, sdp: offer });
          })
          .catch(() => {
            setP2pStatusByPeer((prev) => ({ ...prev, [peerId]: 'relay' }));
          });
      }

      return entry;
    },
    [bumpUnread, sendRawWs, storagePrefix]
  );

  useEffect(() => {
    let cancelled = false;
    async function fetchInfo() {
      let detectedHost = 'Ordenador-Local';
      try {
        const infoUrl =
          hubUrl === window.location.origin
            ? '/api/system-info'
            : `${hubUrl.replace(/\/+$/, '')}/api/system-info`;
        const res = await fetch(infoUrl, { cache: 'no-store' });
        if (res.ok) {
          const info = (await res.json()) as SystemInfo;
          if (!cancelled) {
            setSystemInfo(info);
            setHubError(null);
            detectedHost = hostnameSuffix ? `${info.hostname}${hostnameSuffix}` : info.hostname;
          }
        }
      } catch {
        const platform = navigator.platform ? navigator.platform.split(' ')[0] : 'PC';
        detectedHost = `${platform}-Local${hostnameSuffix}`;
      }

      if (cancelled) return;
      setHostname(detectedHost);
      hostnameRef.current = detectedHost;

      const savedName = (readPersistedValue(`${storagePrefix}_username`) || '').trim();
      if (!savedName) {
        const persistedAnon = getOrCreatePersistentUsername(storagePrefix);
        setUsername(persistedAnon);
        usernameRef.current = persistedAnon;
      }
    }

    fetchInfo();
    return () => {
      cancelled = true;
    };
  }, [hubUrl, storagePrefix, hostnameSuffix, requireOnboarding]);

  useEffect(() => {
    if (!onboarded) return;
    let cancelled = false;

    const closeRtcAll = () => {
      for (const entry of rtcMapRef.current.values()) {
        try {
          entry.dc?.close();
          entry.pc.close();
        } catch {
          // ignore
        }
      }
      rtcMapRef.current.clear();
      setP2pStatusByPeer({});
    };

    const connect = () => {
      if (cancelled) return;
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(toWsUrl(hubUrl));
      } catch {
        setConnected(false);
        setHubError(`No se pudo conectar con ${hubUrl}`);
        reconnectTimerRef.current = window.setTimeout(connect, 3000);
        return;
      }

      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (cancelled) return;
        setConnected(true);
        setHubError(null);
        const currentName = (usernameRef.current || getOrCreatePersistentUsername(storagePrefix)).trim();
        ws.send(
          JSON.stringify({
            type: 'peer:hello',
            clientId: clientIdRef.current,
            username: currentName,
            isUnnamed: /^Anonimo_[A-Z0-9]{5}$/i.test(currentName),
            hostname: hostnameRef.current,
            avatarUrl: avatarRef.current || undefined,
            bio: bioRef.current || '',
            bannerColor: bannerColorRef.current || '',
            nameColor: nameColorRef.current || '',
            browser: defaultBrowserLabel,
            status: presenceStatusRef.current,
            dndEnabled: dndEnabledRef.current
          })
        );
      });

      ws.addEventListener('message', async (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        switch (data.type) {
          case 'session:init': {
            const selfPeer = data.self as Peer | undefined;
            if (selfPeer?.username) {
              setUsername(selfPeer.username);
              usernameRef.current = selfPeer.username;
            }
            if (selfPeer) {
              const bCol = sanitizeHexColor(selfPeer.bannerColor) || '';
              const nCol = sanitizeHexColor(selfPeer.nameColor) || '';
              if (bCol !== bannerColorRef.current && bCol) {
                setBannerColor(bCol);
                bannerColorRef.current = bCol;
              }
              if (nCol !== nameColorRef.current && nCol) {
                setNameColor(nCol);
                nameColorRef.current = nCol;
              }
            }
            if (typeof data.selfIp === 'string') {
              setSelfIp(data.selfIp);
            }
            setPeers(Array.isArray(data.peers) ? (data.peers as Peer[]) : []);
            setGroupMessages(
              Array.isArray(data.groupMessages) ? (data.groupMessages as ChatMessage[]) : []
            );
            const dms = Array.isArray(data.directMessages) ? (data.directMessages as ChatMessage[]) : [];
            setDmMessages(dms);
            const actMap: Record<string, number> = {};
            for (const m of dms) {
              const otherId = m.senderId === clientIdRef.current ? m.recipientId : m.senderId;
              if (otherId) actMap[otherId] = Math.max(actMap[otherId] || 0, m.timestamp);
            }
            setLastActivityByDm(actMap);
            setForums(Array.isArray(data.forums) ? (data.forums as ForumTopic[]) : []);
            setMiniGroups(Array.isArray(data.miniGroups) ? (data.miniGroups as MiniGroup[]) : []);
            setFriendRequests(
              Array.isArray(data.friendRequests) ? (data.friendRequests as FriendRequest[]) : []
            );
            break;
          }
          case 'peer:joined':
          case 'peer:updated': {
            const incoming = data.peer as Peer | undefined;
            if (!incoming) break;
            if (incoming.id === clientIdRef.current) {
              setUsername(incoming.username);
              usernameRef.current = incoming.username;
              if (incoming.bio !== undefined) {
                setBio(incoming.bio);
                bioRef.current = incoming.bio;
              }
              const nextB = sanitizeHexColor(incoming.bannerColor) || '';
              const nextN = sanitizeHexColor(incoming.nameColor) || '';
              setBannerColor(nextB);
              bannerColorRef.current = nextB;
              setNameColor(nextN);
              nameColorRef.current = nextN;
            }
            setPeers((prev) => {
              const idx = prev.findIndex((p) => p.id === incoming.id);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = incoming;
                return copy;
              }
              return [...prev, incoming];
            });
            break;
          }
          case 'peer:left': {
            const leftId = data.peerId as string | undefined;
            if (!leftId) break;
            const nextStatus =
              data.status === 'idle' || data.status === 'offline' ? data.status : 'offline';
            setPeers((prev) =>
              prev.map((p) => (p.id === leftId ? { ...p, status: nextStatus, lastSeen: Date.now() } : p))
            );
            break;
          }
          case 'peer:profile_error': {
            setProfileError(typeof data.error === 'string' ? data.error : 'Error de perfil');
            break;
          }
          case 'chat:group': {
            const msg = data.message as ChatMessage | undefined;
            if (!msg) break;
            if (msg.kind === 'message' && msg.senderId !== clientIdRef.current) {
              bumpUnread('group', msg.senderId);
            }
            setGroupMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            break;
          }
          case 'chat:dm': {
            const msg = data.message as ChatMessage | undefined;
            if (!msg) break;
            const otherId = msg.senderId === clientIdRef.current ? msg.recipientId : msg.senderId;
            if (otherId) {
              setLastActivityByDm((prev) => ({
                ...prev,
                [otherId]: Math.max(prev[otherId] || 0, msg.timestamp)
              }));
              setClosedDmIds((prev) => {
                if (!prev.includes(otherId)) return prev;
                const next = prev.filter((id) => id !== otherId);
                writePersistedValue(`${storagePrefix}_closed_dms`, JSON.stringify(next));
                return next;
              });
              if (msg.senderId !== clientIdRef.current) {
                bumpUnread(`dm:${otherId}`, msg.senderId);
              }
            }
            setDmMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            break;
          }
          case 'group:created': {
            const mg = data.group as MiniGroup | undefined;
            if (!mg) break;
            setMiniGroups((prev) => (prev.some((g) => g.id === mg.id) ? prev : [mg, ...prev]));
            break;
          }
          case 'group:updated': {
            const mg = data.group as MiniGroup | undefined;
            if (!mg) break;
            setMiniGroups((prev) => prev.map((g) => (g.id === mg.id ? mg : g)));
            break;
          }
          case 'chat:minigroup': {
            const groupId = data.groupId as string | undefined;
            const msg = data.message as ChatMessage | undefined;
            if (!groupId || !msg) break;
            if (msg.senderId !== clientIdRef.current) {
              bumpUnread(`mg:${groupId}`, msg.senderId);
            }
            setMiniGroups((prev) =>
              prev.map((g) => {
                if (g.id !== groupId) return g;
                if (g.messages.some((m) => m.id === msg.id)) return g;
                return { ...g, messages: [...g.messages, msg] };
              })
            );
            break;
          }
          case 'friend:sync': {
            setFriendError(null);
            setFriendRequests(
              Array.isArray(data.friendRequests) ? (data.friendRequests as FriendRequest[]) : []
            );
            break;
          }
          case 'friend:error': {
            setFriendError(typeof data.error === 'string' ? data.error : 'Error con solicitud');
            break;
          }
          case 'chat:pinged': {
            if (dndEnabledRef.current || presenceStatusRef.current === 'dnd') {
              break;
            }
            setPingAlert({
              fromId: String(data.fromId || ''),
              fromUsername: String(data.fromUsername || 'Usuario'),
              fromAvatar: typeof data.fromAvatar === 'string' ? data.fromAvatar : undefined,
              timestamp: Number(data.timestamp || Date.now())
            });
            break;
          }
          case 'forum:created': {
            const forum = data.forum as ForumTopic | undefined;
            if (!forum) break;
            setForums((prev) => (prev.some((f) => f.id === forum.id) ? prev : [forum, ...prev]));
            break;
          }
          case 'forum:updated': {
            const forum = data.forum as ForumTopic | undefined;
            if (!forum) break;
            setForums((prev) => prev.map((f) => (f.id === forum.id ? forum : f)));
            break;
          }
          case 'forum:posted': {
            const forumId = data.forumId as string | undefined;
            const post = data.post as ForumPost | undefined;
            if (!forumId || !post) break;
            if (post.authorId !== clientIdRef.current) {
              bumpUnread(`forum:${forumId}`, post.authorId);
            }
            setForums((prev) =>
              prev.map((f) => {
                if (f.id !== forumId) return f;
                if (f.posts.some((p) => p.id === post.id)) return f;
                return { ...f, posts: [...f.posts, post] };
              })
            );
            break;
          }
          case 'chat:reacted': {
            const channel = data.channel as 'group' | 'dm' | 'minigroup' | 'forum' | undefined;
            const messageId = data.messageId as string | undefined;
            const forumId = data.forumId as string | undefined;
            const groupId = data.groupId as string | undefined;
            const reactions = (data.reactions || {}) as Record<string, string[]>;
            if (!messageId || !channel) break;
            if (channel === 'group') {
              setGroupMessages((prev) =>
                prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
              );
            } else if (channel === 'dm') {
              setDmMessages((prev) =>
                prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
              );
            } else if (channel === 'minigroup' && groupId) {
              setMiniGroups((prev) =>
                prev.map((g) =>
                  g.id !== groupId
                    ? g
                    : {
                        ...g,
                        messages: g.messages.map((m) =>
                          m.id === messageId ? { ...m, reactions } : m
                        )
                      }
                )
              );
            } else if (channel === 'forum' && forumId) {
              setForums((prev) =>
                prev.map((f) =>
                  f.id !== forumId
                    ? f
                    : {
                        ...f,
                        posts: f.posts.map((p) =>
                          p.id === messageId ? { ...p, reactions } : p
                        )
                      }
                )
              );
            }
            break;
          }
          case 'webrtc:offer': {
            const fromPeerId = data.fromPeerId as string | undefined;
            const sdp = data.sdp as RTCSessionDescriptionInit | undefined;
            if (!fromPeerId || !sdp) break;
            const entry = ensureRtcConnection(fromPeerId, false);
            if (entry) {
              try {
                await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
                const answer = await entry.pc.createAnswer();
                await entry.pc.setLocalDescription(answer);
                sendRawWs({ type: 'webrtc:answer', toPeerId: fromPeerId, sdp: answer });
              } catch {
                setP2pStatusByPeer((prev) => ({ ...prev, [fromPeerId]: 'relay' }));
              }
            }
            break;
          }
          case 'webrtc:answer': {
            const fromPeerId = data.fromPeerId as string | undefined;
            const sdp = data.sdp as RTCSessionDescriptionInit | undefined;
            if (!fromPeerId || !sdp) break;
            const entry = rtcMapRef.current.get(fromPeerId);
            if (entry) {
              try {
                await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
              } catch {
                // ignore
              }
            }
            break;
          }
          case 'webrtc:ice': {
            const fromPeerId = data.fromPeerId as string | undefined;
            const candidate = data.candidate as RTCIceCandidateInit | undefined;
            if (!fromPeerId || !candidate) break;
            const entry = rtcMapRef.current.get(fromPeerId);
            if (entry) {
              try {
                await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
              } catch {
                // ignore
              }
            }
            break;
          }
          case 'chat:typing': {
            const fromId = data.fromPeerId as string;
            const fromUser = data.username as string;
            const target = (data.target as string) || 'group';
            const isTyping = Boolean(data.isTyping);
            if (fromId === clientIdRef.current) break;
            const key = target === 'group' ? 'group' : fromId;
            setTypingByTarget((prev) => {
              const current = prev[key] || [];
              const next = isTyping
                ? current.includes(fromUser)
                  ? current
                  : [...current, fromUser]
                : current.filter((u) => u !== fromUser);
              return { ...prev, [key]: next };
            });
            break;
          }
          default:
            break;
        }
      });

      ws.addEventListener('close', () => {
        if (cancelled) return;
        setConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 2500);
      });

      ws.addEventListener('error', () => {
        if (cancelled) return;
        setConnected(false);
        setHubError(`No se pudo alcanzar ${hubUrl}`);
      });
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      closeRtcAll();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, [onboarded, hubUrl, defaultBrowserLabel, ensureRtcConnection, sendRawWs, bumpUnread, storagePrefix]);

  const completeOnboarding = useCallback(
    (chosenName: string, chosenAvatar?: string) => {
      const cleanName = chosenName.trim().slice(0, 32);
      if (!cleanName) return;
      const cleanAvatar = chosenAvatar || '';
      setUsername(cleanName);
      usernameRef.current = cleanName;
      setAvatarUrl(cleanAvatar);
      avatarRef.current = cleanAvatar;
      writePersistedValue(`${storagePrefix}_username`, cleanName);
      writePersistedValue(`${storagePrefix}_avatar`, cleanAvatar);
      writePersistedValue(`${storagePrefix}_onboarded`, '1');
      setOnboarded(true);
    },
    [storagePrefix]
  );

  const updateProfile = useCallback(
    (
      nextName: string,
      nextAvatar?: string,
      nextBio?: string,
      nextBannerColor?: string,
      nextNameColor?: string
    ) => {
      const cleanName = nextName.trim().slice(0, 32);
      if (!cleanName) return;
      setProfileError(null);
      const finalAvatar = nextAvatar !== undefined ? nextAvatar : avatarRef.current;
      const finalBio = nextBio !== undefined ? nextBio.trim().slice(0, 160) : bioRef.current;
      const finalBannerColor =
        nextBannerColor !== undefined
          ? sanitizeHexColor(nextBannerColor) || ''
          : bannerColorRef.current;
      const finalNameColor =
        nextNameColor !== undefined
          ? sanitizeHexColor(nextNameColor) || ''
          : nameColorRef.current;
      setUsername(cleanName);
      usernameRef.current = cleanName;
      setAvatarUrl(finalAvatar);
      avatarRef.current = finalAvatar;
      setBio(finalBio);
      bioRef.current = finalBio;
      setBannerColor(finalBannerColor);
      bannerColorRef.current = finalBannerColor;
      setNameColor(finalNameColor);
      nameColorRef.current = finalNameColor;
      writePersistedValue(`${storagePrefix}_username`, cleanName);
      writePersistedValue(`${storagePrefix}_avatar`, finalAvatar);
      writePersistedValue(`${storagePrefix}_bio`, finalBio);
      writePersistedValue(`${storagePrefix}_banner_color`, finalBannerColor);
      writePersistedValue(`${storagePrefix}_name_color`, finalNameColor);
      sendRawWs({
        type: 'peer:update_profile',
        username: cleanName,
        avatarUrl: finalAvatar || '',
        bio: finalBio,
        bannerColor: finalBannerColor,
        nameColor: finalNameColor
      });
    },
    [storagePrefix, sendRawWs]
  );

  const resetToHostname = useCallback(() => {
    const anonName = generateAnonUsername();
    setUsername(anonName);
    usernameRef.current = anonName;
    writePersistedValue(`${storagePrefix}_username`, anonName);
    sendRawWs({
      type: 'peer:update_profile',
      username: anonName,
      avatarUrl: avatarRef.current || undefined,
      bio: bioRef.current
    });
  }, [storagePrefix, sendRawWs]);

  const updatePresenceStatus = useCallback(
    (nextStatus: PeerStatus, nextDnd?: boolean) => {
      const resolvedDnd =
        nextDnd !== undefined
          ? nextDnd
          : nextStatus === 'dnd'
            ? true
            : nextStatus === 'online'
              ? false
              : dndEnabledRef.current;
      setPresenceStatus(nextStatus);
      presenceStatusRef.current = nextStatus;
      setDndEnabled(resolvedDnd);
      dndEnabledRef.current = resolvedDnd;
      writePersistedValue(`${storagePrefix}_presence_status`, nextStatus);
      writePersistedValue(`${storagePrefix}_dnd`, resolvedDnd ? '1' : '0');
      sendRawWs({
        type: 'peer:status',
        status: nextStatus,
        dndEnabled: resolvedDnd
      });
    },
    [storagePrefix, sendRawWs]
  );

  const startHosting = useCallback(async (): Promise<HostSessionInfo | null> => {
    const base = hubUrl === window.location.origin ? '' : hubUrl.replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/host-codes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hubUrl: hubUrl || window.location.origin,
          hostName: usernameRef.current || hostnameRef.current,
          hostname: hostnameRef.current
        })
      });
      if (res.ok) {
        const info = (await res.json()) as HostSessionInfo;
        setHostSession(info);
        writePersistedValue(`${storagePrefix}_host_session`, JSON.stringify(info));
        return info;
      }
    } catch {
      // fallback offline code from systemInfo
    }

    const lanIp = systemInfo?.lanIps?.[0];
    const wsPort = systemInfo?.wsPort || 3980;
    const lanCode = lanIp ? encodeLanIpToCode(lanIp, wsPort) : '';
    const fallbackCode = lanCode || `HOST-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const localSession: HostSessionInfo = {
      code: fallbackCode,
      lanCode: lanCode || undefined,
      hubUrl: lanIp ? `http://${lanIp}:${wsPort}` : hubUrl || window.location.origin,
      hostName: usernameRef.current || hostnameRef.current,
      hostname: hostnameRef.current,
      lanIp,
      wsPort,
      createdAt: Date.now()
    };
    setHostSession(localSession);
    writePersistedValue(`${storagePrefix}_host_session`, JSON.stringify(localSession));
    return localSession;
  }, [hubUrl, storagePrefix, systemInfo]);

  const stopHosting = useCallback(() => {
    setHostSession(null);
    removePersistedValue(`${storagePrefix}_host_session`);
  }, [storagePrefix]);

  const connectToHubAddress = useCallback(
    async (addressInput: string) => {
      const trimmed = addressInput.trim();
      if (!trimmed) return;

      const decodedLan = decodeLanCodeToUrl(trimmed);
      if (decodedLan) {
        writePersistedValue(`${storagePrefix}_hub_url`, decodedLan);
        setHubError(null);
        setHubUrl(decodedLan);
        return;
      }

      if (/^HOST-[A-Z0-9]{4,10}$/i.test(trimmed)) {
        const codeUpper = trimmed.toUpperCase();
        const apiBase = hubUrl === window.location.origin ? '' : hubUrl.replace(/\/+$/, '');
        try {
          const res = await fetch(`${apiBase}/api/host-codes/${encodeURIComponent(codeUpper)}`, {
            cache: 'no-store'
          });
          if (res.ok) {
            const payload = (await res.json()) as { found?: boolean; hubUrl?: string };
            if (payload.found && payload.hubUrl) {
              writePersistedValue(`${storagePrefix}_hub_url`, payload.hubUrl);
              setHubError(null);
              setHubUrl(payload.hubUrl);
              return;
            }
          }
        } catch {
          // ignore
        }
        setHubError(`No se encontró ningún host activo con el código ${codeUpper}`);
        return;
      }

      const normalized = normalizeHubHttpUrl(trimmed);
      writePersistedValue(`${storagePrefix}_hub_url`, normalized);
      setHubError(null);
      setHubUrl(normalized);
    },
    [hubUrl, storagePrefix]
  );

  const resetHubAddress = useCallback(() => {
    removePersistedValue(`${storagePrefix}_hub_url`);
    setHubError(null);
    setHubUrl(window.location.origin);
  }, [storagePrefix]);

  const startP2PSession = useCallback(
    (peerId: string) => {
      ensureRtcConnection(peerId, true);
    },
    [ensureRtcConnection]
  );

  const sendGroupMessage = useCallback(
    (text: string, attachments?: ChatAttachment[], replyTo?: ReplyReference) => {
      const clean = text.trim();
      if (!clean && (!attachments || attachments.length === 0)) return;
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      sendRawWs({
        type: 'chat:group',
        id,
        text: clean,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
        replyTo
      });
      sendRawWs({ type: 'chat:typing', target: 'group', isTyping: false });
    },
    [sendRawWs]
  );

  const sendDirectMessage = useCallback(
    (toPeerId: string, text: string, attachments?: ChatAttachment[], replyTo?: ReplyReference) => {
      const clean = text.trim();
      if ((!clean && (!attachments || attachments.length === 0)) || !toPeerId) return;
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `dm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      setLastActivityByDm((prev) => ({ ...prev, [toPeerId]: Date.now() }));
      setClosedDmIds((prev) => {
        if (!prev.includes(toPeerId)) return prev;
        const next = prev.filter((item) => item !== toPeerId);
        writePersistedValue(`${storagePrefix}_closed_dms`, JSON.stringify(next));
        return next;
      });

      const rtc = rtcMapRef.current.get(toPeerId);
      if (rtc?.ready && rtc.dc?.readyState === 'open') {
        const directMsg: ChatMessage = {
          id,
          channel: 'dm',
          senderId: clientIdRef.current,
          senderName: usernameRef.current || hostnameRef.current,
          senderHostname: hostnameRef.current,
          senderAvatar: avatarRef.current || undefined,
          senderNameColor: nameColorRef.current || undefined,
          recipientId: toPeerId,
          text: clean,
          attachments: attachments && attachments.length > 0 ? attachments : undefined,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'p2p'
        };
        try {
          rtc.dc.send(JSON.stringify({ type: 'p2p:dm', message: directMsg }));
          setDmMessages((prev) => (prev.some((m) => m.id === id) ? prev : [...prev, directMsg]));
        } catch {
          sendRawWs({
            type: 'chat:dm',
            id,
            toPeerId,
            text: clean,
            attachments: attachments && attachments.length > 0 ? attachments : undefined,
            replyTo
          });
        }
      } else {
        sendRawWs({
          type: 'chat:dm',
          id,
          toPeerId,
          text: clean,
          attachments: attachments && attachments.length > 0 ? attachments : undefined,
          replyTo
        });
      }
      sendRawWs({ type: 'chat:typing', target: toPeerId, isTyping: false });
    },
    [sendRawWs, storagePrefix]
  );

  const createMiniGroup = useCallback(
    (name: string, memberIds: string[], avatarUrlArg?: string) => {
      if (!name.trim() || memberIds.length === 0) return;
      sendRawWs({
        type: 'group:create',
        name: name.trim(),
        memberIds,
        avatarUrl: avatarUrlArg || undefined
      });
    },
    [sendRawWs]
  );

  const updateMiniGroup = useCallback(
    (groupId: string, name: string, avatarUrlArg?: string) => {
      if (!groupId || !name.trim()) return;
      sendRawWs({
        type: 'group:update',
        groupId,
        name: name.trim(),
        avatarUrl: avatarUrlArg
      });
    },
    [sendRawWs]
  );

  const sendMiniGroupMessage = useCallback(
    (groupId: string, text: string, attachments?: ChatAttachment[], replyTo?: ReplyReference) => {
      const clean = text.trim();
      if (!groupId || (!clean && (!attachments || attachments.length === 0))) return;
      sendRawWs({
        type: 'chat:minigroup',
        groupId,
        text: clean,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
        replyTo
      });
    },
    [sendRawWs]
  );

  const sendFriendRequest = useCallback(
    (toUsername: string, note?: string) => {
      setFriendError(null);
      if (!toUsername.trim()) return;
      sendRawWs({
        type: 'friend:request',
        toUsername: toUsername.trim(),
        note: note?.trim() || undefined
      });
    },
    [sendRawWs]
  );

  const respondFriendRequest = useCallback(
    (requestId: string, action: 'accept' | 'reject') => {
      sendRawWs({ type: 'friend:respond', requestId, action });
    },
    [sendRawWs]
  );

  const removeFriend = useCallback(
    (friendId: string) => {
      sendRawWs({ type: 'friend:remove', friendId });
    },
    [sendRawWs]
  );

  const pingPeer = useCallback(
    (toPeerId: string) => {
      if (!toPeerId) return;
      sendRawWs({ type: 'chat:ping', toPeerId });
    },
    [sendRawWs]
  );

  const createForum = useCallback(
    (
      title: string,
      description: string,
      category: string,
      initialPost?: string,
      iconUrl?: string
    ) => {
      if (!title.trim()) return;
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `forum-${crypto.randomUUID()}`
          : `forum-${Date.now()}`;
      sendRawWs({
        type: 'forum:create',
        id,
        title: title.trim(),
        description: description.trim(),
        category: category.trim() || 'General',
        initialPost: initialPost?.trim() || '',
        iconUrl
      });
    },
    [sendRawWs]
  );

  const updateForum = useCallback(
    (forumId: string, title: string, description: string, iconUrl?: string) => {
      if (!forumId || !title.trim()) return;
      sendRawWs({
        type: 'forum:update',
        forumId,
        title: title.trim(),
        description: description.trim(),
        iconUrl
      });
    },
    [sendRawWs]
  );

  const postInForum = useCallback(
    (
      forumId: string,
      text: string,
      attachments?: ChatAttachment[],
      replyTo?: ReplyReference
    ) => {
      if (!forumId || (!text.trim() && (!attachments || attachments.length === 0))) return;
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `post-${crypto.randomUUID()}`
          : `post-${Date.now()}`;
      sendRawWs({
        type: 'forum:post',
        id,
        forumId,
        text: text.trim(),
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
        replyTo
      });
    },
    [sendRawWs]
  );

  const toggleReaction = useCallback(
    (
      channel: 'group' | 'dm' | 'minigroup' | 'forum',
      messageId: string,
      emoji: string,
      forumId?: string,
      peerId?: string,
      groupId?: string
    ) => {
      if (!messageId || !emoji) return;
      const foundDm = channel === 'dm' ? dmMessages.find((m) => m.id === messageId) : undefined;
      if (channel === 'dm' && foundDm?.transport === 'p2p' && peerId) {
        const currentMap: Record<string, string[]> = { ...(foundDm.reactions || {}) };
        const arr = Array.isArray(currentMap[emoji]) ? [...currentMap[emoji]] : [];
        const idx = arr.indexOf(clientIdRef.current);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(clientIdRef.current);
        if (arr.length === 0) delete currentMap[emoji];
        else currentMap[emoji] = arr;
        setDmMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: currentMap } : m))
        );
        const rtc = rtcMapRef.current.get(peerId);
        if (rtc?.ready && rtc.dc?.readyState === 'open') {
          try {
            rtc.dc.send(JSON.stringify({ type: 'p2p:react', messageId, reactions: currentMap }));
            return;
          } catch {
            // fallback to WS
          }
        }
      }
      sendRawWs({ type: 'chat:react', channel, messageId, emoji, forumId, groupId });
    },
    [dmMessages, sendRawWs]
  );

  const notifyTyping = useCallback(
    (target: 'group' | string) => {
      sendRawWs({ type: 'chat:typing', target, isTyping: true });
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        sendRawWs({ type: 'chat:typing', target, isTyping: false });
      }, 1800);
    },
    [sendRawWs]
  );

  const setLocalNickname = useCallback(
    (peerId: string, nickname: string) => {
      setNicknamesByPeerId((prev) => {
        const next = { ...prev };
        if (nickname.trim()) next[peerId] = nickname.trim().slice(0, 32);
        else delete next[peerId];
        writePersistedValue(`${storagePrefix}_nicknames`, JSON.stringify(next));
        return next;
      });
    },
    [storagePrefix]
  );

  const createPinCategory = useCallback(
    (name: string, color: string, initialPeerId?: string) => {
      if (!name.trim()) return;
      const cat: PinCategory = {
        id: `cat-${Date.now()}`,
        name: name.trim().slice(0, 28),
        color,
        peerIds: initialPeerId ? [initialPeerId] : []
      };
      setPinCategories((prev) => {
        const cleaned = initialPeerId
          ? prev.map((c) => ({ ...c, peerIds: c.peerIds.filter((id) => id !== initialPeerId) }))
          : prev;
        const next = [...cleaned, cat];
        writePersistedValue(`${storagePrefix}_categories`, JSON.stringify(next));
        return next;
      });
    },
    [storagePrefix]
  );

  const togglePeerInCategory = useCallback(
    (peerId: string, categoryId: string) => {
      setPinCategories((prev) => {
        const next = prev.map((c) => {
          if (c.id === categoryId) {
            const exists = c.peerIds.includes(peerId);
            return {
              ...c,
              peerIds: exists ? c.peerIds.filter((id) => id !== peerId) : [...c.peerIds, peerId]
            };
          }
          return { ...c, peerIds: c.peerIds.filter((id) => id !== peerId) };
        });
        writePersistedValue(`${storagePrefix}_categories`, JSON.stringify(next));
        return next;
      });
    },
    [storagePrefix]
  );

  const closeDm = useCallback(
    (peerId: string) => {
      setClosedDmIds((prev) => {
        if (prev.includes(peerId)) return prev;
        const next = [...prev, peerId];
        writePersistedValue(`${storagePrefix}_closed_dms`, JSON.stringify(next));
        return next;
      });
    },
    [storagePrefix]
  );

  const reopenDm = useCallback(
    (peerId: string) => {
      setClosedDmIds((prev) => {
        if (!prev.includes(peerId)) return prev;
        const next = prev.filter((id) => id !== peerId);
        writePersistedValue(`${storagePrefix}_closed_dms`, JSON.stringify(next));
        return next;
      });
    },
    [storagePrefix]
  );

  return {
    selfId: clientIdRef.current,
    selfIp,
    onboarded,
    connected,
    hubUrl,
    hubError,
    systemInfo,
    hostname,
    username,
    bio,
    avatarUrl,
    bannerColor,
    nameColor,
    presenceStatus,
    dndEnabled,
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
    dismissPingAlert: () => setPingAlert(null),
    friendError,
    profileError,
    completeOnboarding,
    updateProfile,
    updatePresenceStatus,
    resetToHostname,
    startHosting,
    stopHosting,
    connectToHubAddress,
    resetHubAddress,
    startP2PSession,
    sendGroupMessage,
    sendDirectMessage,
    createMiniGroup,
    updateMiniGroup,
    sendMiniGroupMessage,
    sendFriendRequest,
    respondFriendRequest,
    removeFriend,
    pingPeer,
    createForum,
    updateForum,
    postInForum,
    toggleReaction,
    notifyTyping,
    markChannelRead,
    setLocalNickname,
    createPinCategory,
    togglePeerInCategory,
    closeDm,
    reopenDm
  };
}
