import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  ImagePlus,
  MessageSquare,
  Plus,
  Search,
  Send,
  Smile
} from 'lucide-react';
import type { ChatAttachment, ForumTopic, ReplyReference } from '../types/chat';
import { processSelectedFiles } from '../utils/attachments';
import { sanitizeHexColor } from '../utils/colors';
import {
  ComposerPendingBar,
  ImageLightboxModal,
  MessageExtras,
  MessageHoverToolbar,
  MessageReplyQuote,
  QuickEmojiPopover
} from './MessageMedia';
import { resizeImageToAvatar, UserAvatar } from './UserAvatar';

interface ForumsViewProps {
  selfId: string;
  forums: ForumTopic[];
  connected: boolean;
  onCreateForum: (
    title: string,
    description: string,
    category: string,
    initialPost?: string,
    iconUrl?: string
  ) => void;
  onPostReply: (
    forumId: string,
    text: string,
    attachments?: ChatAttachment[],
    replyTo?: ReplyReference
  ) => void;
  onToggleReaction: (
    channel: 'group' | 'dm' | 'minigroup' | 'forum',
    messageId: string,
    emoji: string,
    forumId?: string
  ) => void;
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function ForumsView({
  selfId,
  forums,
  connected,
  onCreateForum,
  onPostReply,
  onToggleReaction
}: ForumsViewProps) {
  const [selectedForumId, setSelectedForumId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('Todos');

  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('General');
  const [newDescription, setNewDescription] = useState('');
  const [newInitialPost, setNewInitialPost] = useState('');
  const [newIconUrl, setNewIconUrl] = useState<string | undefined>(undefined);
  const [replyDraft, setReplyDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [replyTarget, setReplyTarget] = useState<ReplyReference | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; caption: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(['Todos']);
    for (const f of forums) {
      if (f.category) set.add(f.category);
    }
    return Array.from(set);
  }, [forums]);

  const filteredForums = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return forums.filter((f) => {
      const catOk = categoryFilter === 'Todos' || f.category === categoryFilter;
      const qOk =
        !q ||
        f.title.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.creatorName.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [forums, searchQuery, categoryFilter]);

  const selectedForum = useMemo(
    () => forums.find((f) => f.id === selectedForumId) || null,
    [forums, selectedForumId]
  );

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !connected) return;
    onCreateForum(newTitle, newDescription, newCategory, newInitialPost, newIconUrl);
    setNewTitle('');
    setNewDescription('');
    setNewInitialPost('');
    setNewIconUrl(undefined);
    setShowCreateForm(false);
  };

  const attachFiles = async (files: FileList | File[]) => {
    const res = await processSelectedFiles(files, pendingAttachments.length);
    if (res.attachments.length > 0) {
      setPendingAttachments((prev) => [...prev, ...res.attachments].slice(0, 3));
    }
    setComposerError(res.error);
  };

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedForum || (!replyDraft.trim() && pendingAttachments.length === 0) || !connected) return;
    onPostReply(selectedForum.id, replyDraft, pendingAttachments, replyTarget || undefined);
    setReplyDraft('');
    setPendingAttachments([]);
    setReplyTarget(null);
    setComposerError(null);
  };

  if (selectedForum) {
    return (
      <div className="mx-auto max-w-[1040px] px-6 py-8">
        <button
          type="button"
          onClick={() => setSelectedForumId(null)}
          className="mb-5 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a todos los foros
        </button>

        {/* Thread Header */}
        <article className="flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <UserAvatar
            name={selectedForum.title}
            avatarUrl={selectedForum.iconUrl || selectedForum.creatorAvatar}
            size="lg"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span>{selectedForum.category}</span>
              <span aria-hidden="true">·</span>
              <span>Creado por {selectedForum.creatorName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{selectedForum.creatorHostname}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDateTime(selectedForum.createdAt)}</span>
            </div>
            <h1 className="mt-2 text-xl font-bold text-slate-900 dark:text-zinc-100 sm:text-2xl text-balance">
              {selectedForum.title}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
              {selectedForum.description}
            </p>
          </div>
        </article>

        {/* Thread Posts */}
        <div className="mt-6 space-y-3">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-zinc-300">
            Mensajes en el foro ({selectedForum.posts.length})
          </h2>

          {selectedForum.posts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              Todavía no hay respuestas en este foro. Escribe el primer aporte abajo.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {selectedForum.posts.map((post) => (
                <div key={post.id} className="group/msg relative flex items-start gap-3.5 p-5">
                  <MessageHoverToolbar
                    onReact={(emoji) =>
                      onToggleReaction('forum', post.id, emoji, selectedForum.id)
                    }
                    onReply={() => {
                      setReplyTarget({
                        id: post.id,
                        senderName: post.authorName,
                        text: post.text || '📎 Adjunto'
                      });
                      textareaRef.current?.focus();
                    }}
                  />
                  <UserAvatar name={post.authorName} avatarUrl={post.authorAvatar} size="sm" />
                  <div className="min-w-0 flex-1">
                    <MessageReplyQuote replyTo={post.replyTo} />
                    <div className="flex flex-wrap items-baseline gap-2 text-xs text-slate-500 dark:text-zinc-400">
                      <span
                        className="font-semibold text-slate-900 dark:text-zinc-100"
                        style={
                          sanitizeHexColor(post.authorNameColor)
                            ? { color: sanitizeHexColor(post.authorNameColor) }
                            : undefined
                        }
                      >
                        {post.authorName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">{post.authorHostname}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDateTime(post.timestamp)}</span>
                    </div>
                    {post.text && (
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-800 dark:text-zinc-200 whitespace-pre-wrap break-words">
                        {post.text}
                      </p>
                    )}
                    <MessageExtras
                      selfId={selfId}
                      attachments={post.attachments}
                      reactions={post.reactions}
                      onOpenImage={(src, caption) => setLightboxImage({ src, caption })}
                      onReact={(emoji) =>
                        onToggleReaction('forum', post.id, emoji, selectedForum.id)
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Reply Composer */}
        <form
          onSubmit={handleReplySubmit}
          className="relative mt-6 rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <label
            htmlFor="forum-reply-input"
            className="mb-2 block text-xs font-semibold text-slate-700 dark:text-zinc-300"
          >
            Escribir en el foro (puedes pegar imágenes con Ctrl+V o adjuntar archivos)
          </label>

          <ComposerPendingBar
            replyTarget={replyTarget}
            pendingAttachments={pendingAttachments}
            error={composerError}
            onClearReply={() => setReplyTarget(null)}
            onRemoveAttachment={(idx) =>
              setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
            }
          />

          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-end">
            {emojiOpen && (
              <QuickEmojiPopover
                onPick={(em) => {
                  setReplyDraft((prev) => `${prev}${em}`);
                  setEmojiOpen(false);
                  textareaRef.current?.focus();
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

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Adjuntar imagen o archivo"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-[#1374F6]"
              >
                <ImagePlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                title="Insertar emoji"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#EA7D00] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-[#1374F6]"
              >
                <Smile className="h-4 w-4" />
              </button>
            </div>

            <textarea
              ref={textareaRef}
              id="forum-reply-input"
              rows={2}
              value={replyDraft}
              onPaste={async (e) => {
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
              }}
              onChange={(e) => setReplyDraft(e.target.value)}
              placeholder="Comparte tu respuesta, imagen, archivo o solución con toda la red..."
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#EA7D00] dark:focus:border-[#1374F6] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={!connected || (!replyDraft.trim() && pendingAttachments.length === 0)}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#EA7D00] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1] disabled:opacity-45 whitespace-nowrap"
            >
              <Send className="h-4 w-4" />
              Publicar
            </button>
          </div>
        </form>

        <ImageLightboxModal image={lightboxImage} onClose={() => setLightboxImage(null)} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-6 py-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end dark:border-zinc-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
            Foros estilo servidor de red local
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Cada foro funciona como un servidor propio en la barra lateral de la extensión con imagen y mensajes en directo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#EA7D00] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          {showCreateForm ? 'Cerrar formulario' : 'Crear nuevo foro'}
        </button>
      </div>

      {/* Create Forum Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
            Nuevo servidor de foro en la red
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Título del foro
              </label>
              <input
                type="text"
                maxLength={90}
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ej. Configuración de impresora o Proyecto Linux"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#EA7D00] dark:focus:border-[#1374F6] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Categoría
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#EA7D00] dark:focus:border-[#1374F6] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                <option value="General">General</option>
                <option value="Soporte">Soporte</option>
                <option value="Proyectos">Proyectos</option>
                <option value="Avisos">Avisos</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Descripción breve
              </label>
              <input
                type="text"
                maxLength={300}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Resume de qué trata este foro..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#EA7D00] dark:focus:border-[#1374F6] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Icono del servidor (opcional)
              </label>
              <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200">
                <Camera className="h-3.5 w-3.5" />
                {newIconUrl ? 'Imagen lista' : 'Elegir icono'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const d = await resizeImageToAvatar(f);
                      setNewIconUrl(d);
                    } catch {}
                  }}
                />
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
              Primer mensaje (opcional)
            </label>
            <textarea
              rows={2}
              value={newInitialPost}
              onChange={(e) => setNewInitialPost(e.target.value)}
              placeholder="Empieza el debate con el primer mensaje..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#EA7D00] dark:focus:border-[#1374F6] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={!connected || !newTitle.trim()}
              className="rounded-lg bg-[#EA7D00] px-5 py-2 text-sm font-semibold text-white hover:bg-[#CF6D00] dark:bg-[#1374F6] dark:hover:bg-[#0D5FD1] disabled:opacity-45"
            >
              Publicar foro
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Search and Category Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                categoryFilter === cat
                  ? 'bg-[#EA7D00] text-white dark:bg-[#1374F6]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar foros o autores..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#EA7D00] dark:focus:border-[#1374F6] dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>
      </div>

      {/* Forums List */}
      {filteredForums.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
            No se encontraron foros con ese filtro.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {filteredForums.map((forum) => (
            <button
              key={forum.id}
              type="button"
              onClick={() => setSelectedForumId(forum.id)}
              className="flex w-full items-start justify-between gap-4 p-5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-zinc-800/60"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <UserAvatar
                  name={forum.title}
                  avatarUrl={forum.iconUrl || forum.creatorAvatar}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                    <span className="font-medium text-[#EA7D00] dark:text-[#3B82F6]">
                      {forum.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{forum.creatorName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{forum.creatorHostname}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDateTime(forum.createdAt)}</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-zinc-100">
                    {forum.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-zinc-400">
                    {forum.description}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium tabular-nums text-slate-500 dark:text-zinc-400">
                <MessageSquare className="h-4 w-4" />
                <span>{forum.posts.length}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
