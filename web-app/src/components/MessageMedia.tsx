import React from 'react';
import { Download, Paperclip, Reply, X } from 'lucide-react';
import type { ChatAttachment, ReplyReference } from '../types/chat';
import { formatBytes, QUICK_EMOJIS, REACTION_CHOICES } from '../utils/attachments';

interface MessageExtrasProps {
  selfId: string;
  attachments?: ChatAttachment[];
  reactions?: Record<string, string[]>;
  onOpenImage: (src: string, caption: string) => void;
  onReact: (emoji: string) => void;
  compact?: boolean;
}

export function MessageExtras({
  selfId,
  attachments,
  reactions,
  onOpenImage,
  onReact,
  compact = false
}: MessageExtrasProps) {
  const reactionEntries = Object.entries(reactions || {}).filter(
    ([, users]) => Array.isArray(users) && users.length > 0
  );

  if ((!attachments || attachments.length === 0) && reactionEntries.length === 0) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      {attachments && attachments.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {attachments.map((att) =>
            att.kind === 'image' ? (
              <button
                key={att.id}
                type="button"
                onClick={() => onOpenImage(att.dataUrl, att.name)}
                title="Clic para ampliar imagen"
                className="group/img overflow-hidden rounded-lg border border-slate-200 bg-slate-100 transition-colors hover:border-[#EA7D00] dark:border-white/10 dark:bg-[#111216] dark:hover:border-[#1374F6]"
              >
                <img
                  src={att.dataUrl}
                  alt={att.name}
                  className={
                    compact
                      ? 'max-h-[160px] max-w-[220px] object-cover'
                      : 'max-h-[240px] max-w-[320px] object-cover'
                  }
                />
              </button>
            ) : (
              <a
                key={att.id}
                href={att.dataUrl}
                download={att.name || 'archivo'}
                className="inline-flex max-w-[260px] items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left transition-colors hover:border-[#EA7D00] dark:border-white/10 dark:bg-[#111216] dark:hover:border-[#1374F6]"
              >
                <Paperclip className="h-4 w-4 shrink-0 text-[#EA7D00] dark:text-[#3B82F6]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {att.name}
                  </span>
                  <span className="block font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                    {formatBytes(att.size)} · Descargar
                  </span>
                </span>
                <Download className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              </a>
            )
          )}
        </div>
      )}

      {reactionEntries.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          {reactionEntries.map(([emoji, users]) => {
            const mine = users.includes(selfId);
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => onReact(emoji)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold transition-colors ${
                  mine
                    ? 'border-[#EA7D00] bg-orange-50 text-[#EA7D00] dark:border-[#1374F6] dark:bg-[#1374F6]/20 dark:text-[#60A5FA]'
                    : 'border-slate-200 bg-slate-50 text-zinc-700 hover:border-slate-300 dark:border-white/10 dark:bg-[#1B1D24] dark:text-zinc-300'
                }`}
              >
                <span>{emoji}</span>
                <span className="tabular-nums">{users.length}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MessageReplyQuote({ replyTo }: { replyTo?: ReplyReference }) {
  if (!replyTo) return null;
  return (
    <div className="mb-1 flex items-center gap-1.5 truncate border-l-2 border-[#EA7D00] pl-2 text-[11px] text-zinc-500 dark:border-[#1374F6] dark:text-zinc-400">
      <Reply className="h-3 w-3 shrink-0" />
      <span className="font-semibold text-zinc-700 dark:text-zinc-200">
        @{replyTo.senderName}
      </span>
      <span className="truncate">{replyTo.text || '📎 Adjunto'}</span>
    </div>
  );
}

export function MessageHoverToolbar({
  onReact,
  onReply
}: {
  onReact: (emoji: string) => void;
  onReply?: () => void;
}) {
  return (
    <div className="pointer-events-none absolute -top-3 right-2 z-10 hidden items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1 py-0.5 shadow-md group-hover/msg:pointer-events-auto group-hover/msg:flex dark:border-white/10 dark:bg-[#1D1F27]">
      {REACTION_CHOICES.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onReact(emoji)}
          title={`Reaccionar con ${emoji}`}
          className="rounded px-1.5 py-0.5 text-xs hover:bg-slate-100 dark:hover:bg-white/10"
        >
          {emoji}
        </button>
      ))}
      {onReply && (
        <button
          type="button"
          onClick={onReply}
          title="Responder citando"
          className="rounded px-1.5 py-0.5 text-xs text-zinc-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-white/10"
        >
          <Reply className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function ComposerPendingBar({
  replyTarget,
  pendingAttachments,
  error,
  onClearReply,
  onRemoveAttachment
}: {
  replyTarget: ReplyReference | null;
  pendingAttachments: ChatAttachment[];
  error: string | null;
  onClearReply: () => void;
  onRemoveAttachment: (index: number) => void;
}) {
  if (!replyTarget && pendingAttachments.length === 0 && !error) return null;

  return (
    <div className="mb-2 space-y-1.5">
      {error && (
        <div className="rounded-lg bg-red-500/12 px-3 py-1.5 text-xs text-red-600 dark:text-red-400">
          {error}
        </div>
      )}
      {(replyTarget || pendingAttachments.length > 0) && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-[#1B1D24]">
          {replyTarget && (
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <div className="flex min-w-0 items-center gap-1.5">
                <Reply className="h-3.5 w-3.5 shrink-0 text-[#EA7D00] dark:text-[#3B82F6]" />
                <span className="truncate">
                  Respondiendo a <strong className="font-semibold">{replyTarget.senderName}</strong>:{' '}
                  {replyTarget.text}
                </span>
              </div>
              <button
                type="button"
                onClick={onClearReply}
                className="rounded p-0.5 text-zinc-500 hover:text-red-500"
                title="Cancelar respuesta"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pendingAttachments.map((att, idx) => (
                <div
                  key={att.id}
                  className="flex max-w-[200px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-white/10 dark:bg-[#111216]"
                >
                  {att.kind === 'image' ? (
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      className="h-7 w-7 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#EA7D00] dark:text-[#3B82F6]" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-zinc-800 dark:text-zinc-200">
                    {att.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(idx)}
                    className="text-zinc-400 hover:text-red-500"
                    title="Quitar adjunto"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function QuickEmojiPopover({
  onPick
}: {
  onPick: (emoji: string) => void;
}) {
  return (
    <div className="absolute bottom-full left-0 z-30 mb-2 grid w-60 grid-cols-8 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-white/10 dark:bg-[#1D1F27]">
      {QUICK_EMOJIS.map((em) => (
        <button
          key={em}
          type="button"
          onClick={() => onPick(em)}
          className="rounded-md py-1 text-base hover:bg-slate-100 dark:hover:bg-white/10"
        >
          {em}
        </button>
      ))}
    </div>
  );
}

export function ImageLightboxModal({
  image,
  onClose
}: {
  image: { src: string; caption: string } | null;
  onClose: () => void;
}) {
  if (!image) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vista ampliada de imagen"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full max-w-4xl flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-4 text-white">
          <span className="truncate text-sm font-semibold">{image.caption}</span>
          <div className="flex items-center gap-2">
            <a
              href={image.src}
              download={image.caption || 'imagen.jpg'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg bg-[#EA7D00] px-3 py-1.5 text-xs font-semibold text-white dark:bg-[#1374F6]"
            >
              <X className="h-3.5 w-3.5" />
              Cerrar
            </button>
          </div>
        </div>
        <img
          src={image.src}
          alt={image.caption}
          className="max-h-[82vh] max-w-full rounded-xl border border-white/15 object-contain"
        />
      </div>
    </div>
  );
}
