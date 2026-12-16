import { useCallback, useEffect, useState } from 'react';
import { Loader2, MessageSquare, RefreshCw, Send } from 'lucide-react';
import { getPublicAdminRoleLabel, ORG_ROLE_META } from '../constants/organization';
import {
  addRequestComment,
  fetchRequestComments,
} from '../services/commentService';
import type { OrganizationMember, OrgRole, RequestComment } from '../types/procurement';
import { formatDateTime } from '../utils/formatters';

interface RequestCommentsSectionProps {
  requestId: string;
  requestOwnerId?: string;
  currentUserId?: string | null;
  orgMembers?: OrganizationMember[];
  isCloudAccount: boolean;
  legacyNotes: string;
  onChangeLegacyNotes: (val: string) => void;
  onBlurLegacyNotes: () => void;
  realtimeVersion?: number;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-[13px] text-[#1C1C1E] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] transition focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]';

function getRoleLabel(role?: string, authorPosition?: string | null): string | null {
  if (!role) return null;
  if (role === 'admin') {
    return getPublicAdminRoleLabel(authorPosition);
  }
  if (role in ORG_ROLE_META) {
    return ORG_ROLE_META[role as OrgRole].label;
  }
  return role;
}

export function RequestCommentsSection({
  requestId,
  requestOwnerId,
  currentUserId,
  orgMembers = [],
  isCloudAccount,
  legacyNotes,
  onChangeLegacyNotes,
  onBlurLegacyNotes,
  realtimeVersion = 0,
  onNotify,
}: RequestCommentsSectionProps) {
  const effectiveOwnerId = requestOwnerId || currentUserId || '';
  const [comments, setComments] = useState<RequestComment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [showLegacyEditor, setShowLegacyEditor] = useState(false);

  const loadComments = useCallback(async () => {
    if (!isCloudAccount || !effectiveOwnerId || !requestId) {
      setComments([]);
      return;
    }
    setIsLoading(true);
    try {
      const list = await fetchRequestComments(effectiveOwnerId, requestId);
      setComments(list);
    } catch {
      // Если миграция ещё не применена, не блокируем карточку заявки
    } finally {
      setIsLoading(false);
    }
  }, [effectiveOwnerId, isCloudAccount, requestId]);

  useEffect(() => {
    void loadComments();
  }, [loadComments, realtimeVersion]);

  useEffect(() => {
    setDraft('');
    setShowLegacyEditor(false);
  }, [requestId]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean || isSending || !isCloudAccount || !effectiveOwnerId) return;
    setIsSending(true);
    try {
      const created = await addRequestComment(effectiveOwnerId, requestId, clean, 'comment');
      setComments((prev) => [...prev, created]);
      setDraft('');
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Не удалось отправить комментарий',
        'error'
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="ios-card space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
          <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            Комментарии и лента событий
          </h3>
          {comments.length > 0 && (
            <span className="inline-flex items-center rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-medium text-[#475569] tabular-nums dark:bg-white/[0.08] dark:text-[#CBD5E1]">
              {comments.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {legacyNotes.trim() && (
            <button
              type="button"
              onClick={() => setShowLegacyEditor((prev) => !prev)}
              className="text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white"
            >
              {showLegacyEditor ? 'Скрыть примечание' : 'Изменить старую заметку'}
            </button>
          )}
          {isCloudAccount && (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void loadComments()}
              title="Обновить комментарии"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-900/[0.1] bg-white text-[#475569] hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {(legacyNotes.trim() || showLegacyEditor) && (
        <div className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]">
          <div className="mb-1 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Заметка к заявке:
          </div>
          {showLegacyEditor || !isCloudAccount ? (
            <textarea
              rows={2}
              value={legacyNotes}
              onChange={(e) => onChangeLegacyNotes(e.target.value)}
              onBlur={onBlurLegacyNotes}
              placeholder="Срочность, условия доставки, комментарии…"
              className={`${INPUT_CLASS} resize-y leading-relaxed`}
            />
          ) : (
            <p className="whitespace-pre-wrap leading-relaxed text-[#3A3A3C] dark:text-[#E5E5EA]">
              {legacyNotes}
            </p>
          )}
        </div>
      )}

      {!isCloudAccount ? (
        !legacyNotes.trim() && (
          <textarea
            rows={2}
            value={legacyNotes}
            onChange={(e) => onChangeLegacyNotes(e.target.value)}
            onBlur={onBlurLegacyNotes}
            placeholder="Комментарий к заявке (в облачном режиме здесь работает общий чат команды)…"
            className={`${INPUT_CLASS} resize-y leading-relaxed`}
          />
        )
      ) : (
        <>
          {isLoading && comments.length === 0 ? (
            <div className="flex items-center gap-2 py-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Загружаем ленту…</span>
            </div>
          ) : comments.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-900/[0.12] px-3 py-3 text-center text-[13px] text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
              Комментариев пока нет. Напишите сообщение поставщику или руководителю ниже — оно
              сохранится в истории и отправит уведомление коллегам.
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {comments.map((entry) => {
                if (entry.kind === 'system') {
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/[0.03] px-3 py-1.5 text-xs text-[#475569] dark:bg-white/[0.035] dark:text-[#CBD5E1]"
                    >
                      <span>
                        <strong className="font-medium text-[#3A3A3C] dark:text-[#D1D1D6]">
                          {entry.authorName}
                        </strong>{' '}
                        · {entry.body}
                      </span>
                      <span className="tabular-nums opacity-80">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                  );
                }

                const isOwn = Boolean(currentUserId && entry.authorId === currentUserId);
                const authorMember = orgMembers.find((m) => m.userId === entry.authorId);
                const roleLabel = getRoleLabel(entry.authorRole, authorMember?.position);
                return (
                  <div
                    key={entry.id}
                    className={`rounded-2xl border px-3 py-2 text-xs ${
                      isOwn
                        ? 'border-[#0062CC]/20 bg-[#0062CC]/[0.06] dark:border-[#0A84FF]/30 dark:bg-[#0A84FF]/[0.12]'
                        : 'border-slate-900/[0.08] bg-slate-900/[0.025] dark:border-white/[0.1] dark:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                          {entry.authorName}
                        </span>
                        {roleLabel && (
                          <span className="rounded-full bg-slate-900/[0.07] px-2 py-0.5 text-xs font-medium text-[#475569] dark:bg-white/[0.1] dark:text-[#D1D1D6]">
                            {roleLabel}
                          </span>
                        )}
                      </div>
                      <span className="text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {entry.body}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="flex items-end gap-2">
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && draft.trim()) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              disabled={isSending}
              placeholder="Написать комментарий коллегам (Ctrl + Enter — отправить)…"
              className={`${INPUT_CLASS} min-h-[42px] flex-1 resize-y leading-relaxed`}
            />
            <button
              type="submit"
              disabled={isSending || !draft.trim()}
              className="ios-btn-blue inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-50"
            >
              {isSending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Отправить</span>
            </button>
          </form>
        </>
      )}
    </section>
  );
}
