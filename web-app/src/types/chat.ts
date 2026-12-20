export type PeerStatus = 'online' | 'idle' | 'dnd' | 'offline';

export interface Peer {
  id: string;
  username: string;
  hostname: string;
  ip?: string; // Never populated for remote peers — only optional on self settings
  avatarUrl?: string;
  bio?: string;
  bannerColor?: string;
  nameColor?: string;
  connectedAt: number;
  lastSeen?: number;
  status?: PeerStatus;
  dndEnabled?: boolean;
  browser?: string;
  osName?: string;
  isUnnamed?: boolean;
  isAccessPoint?: boolean;
}

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
}

export interface ReplyReference {
  id: string;
  senderName: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  channel: 'group' | 'dm' | 'minigroup';
  groupId?: string;
  senderId: string;
  senderName: string;
  senderHostname: string;
  senderAvatar?: string;
  senderNameColor?: string;
  recipientId?: string;
  recipientName?: string;
  text: string;
  attachments?: ChatAttachment[];
  replyTo?: ReplyReference;
  reactions?: Record<string, string[]>;
  timestamp: number;
  kind: 'message' | 'system';
  transport?: 'p2p' | 'relay';
}

export interface MiniGroup {
  id: string;
  name: string;
  avatarUrl?: string;
  memberIds: string[];
  creatorId: string;
  createdAt: number;
  messages: ChatMessage[];
}

export interface FriendRequest {
  id: string;
  fromId: string;
  fromUsername: string;
  fromAvatar?: string;
  toId: string;
  toUsername: string;
  note?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
}

export interface PinCategory {
  id: string;
  name: string;
  color: string;
  peerIds: string[];
}

export interface ForumPost {
  id: string;
  forumId: string;
  authorId: string;
  authorName: string;
  authorHostname: string;
  authorAvatar?: string;
  authorNameColor?: string;
  text: string;
  attachments?: ChatAttachment[];
  replyTo?: ReplyReference;
  reactions?: Record<string, string[]>;
  timestamp: number;
}

export interface ForumTopic {
  id: string;
  title: string;
  description: string;
  category: string;
  iconUrl?: string;
  creatorId: string;
  creatorName: string;
  creatorHostname: string;
  creatorAvatar?: string;
  createdAt: number;
  posts: ForumPost[];
}

export interface SystemInfo {
  hostname: string;
  platform: string;
  lanIps: string[];
  wsPort: number;
}

export interface HostSessionInfo {
  code: string;
  lanCode?: string;
  hubUrl: string;
  hostName: string;
  hostname: string;
  lanIp?: string;
  wsPort: number;
  createdAt: number;
}

export interface ExtensionFileEntry {
  path: string;
  language: string;
  description: string;
  content: string;
}

export type P2PStatus = 'idle' | 'connecting' | 'connected' | 'relay';
