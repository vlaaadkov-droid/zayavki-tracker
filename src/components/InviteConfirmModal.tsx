import { Building2, CheckCircle2, Loader2, MapPin, Shield, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ORG_ROLE_META } from '../constants/organization';
import type { InvitePreview } from '../types/procurement';
import { formatDate } from '../utils/formatters';

export interface PendingInviteModalState {
  code: string;
  loading: boolean;
  preview: InvitePreview | null;
}

interface InviteConfirmModalProps {
  modal: PendingInviteModalState | null;
  defaultFullName?: string;
  defaultPosition?: string;
  onConfirm: (fullName: string, position: string) => Promise<void>;
  onDismiss: () => void;
}

export function InviteConfirmModal({
  modal,
  defaultFullName = '',
  defaultPosition = '',
  onConfirm,
  onDismiss,
}: InviteConfirmModalProps) {
  const [fullName, setFullName] = useState(defaultFullName);
  const [position, setPosition] = useState(defaultPosition);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!modal) return;
    setFullName(defaultFullName);
    setPosition(defaultPosition);
    setSubmitting(false);
  }, [modal?.code, defaultFullName, defaultPosition, modal]);

  useEffect(() => {
    if (!modal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [modal, submitting, onDismiss]);

  if (!modal) return null;

  const preview = modal.preview;
  const isValid = Boolean(preview?.valid);
  const alreadyMember = Boolean(preview?.alreadyMember);
  const roleLabel = preview?.role ? ORG_ROLE_META[preview.role].label : 'Участник';

  const modalNode = (
    <div
      className="ios-modal-top fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-3 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Подтверждение вступления в компанию"
    >
      <div className="ios-sheet safe-bottom w-full max-w-md overflow-hidden rounded-3xl p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#007AFF]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
              <Building2 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Вступление в компанию
              </h2>
              <p className="font-mono text-xs text-[#6E6E73] dark:text-[#98989D]">
                Ключ: {modal.code}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            disabled={submitting}
            aria-label="Закрыть"
            className="ios-pill-btn inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white/80 text-[#334155] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {modal.loading ? (
            <div className="ios-card flex items-center justify-center gap-2.5 rounded-2xl p-5 text-sm text-[#475569] dark:text-[#CBD5E1]">
              <Loader2 className="h-4 w-4 animate-spin text-[#007AFF] dark:text-[#0A84FF]" />
              <span>Проверяем ключ доступа...</span>
            </div>
          ) : !isValid ? (
            <div className="rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 p-4 text-sm text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
              {preview?.error || 'Не удалось проверить ключ доступа.'}
            </div>
          ) : (
            <>
              <div className="ios-card space-y-2.5 rounded-2xl p-4">
                <div>
                  <div className="text-xs text-[#6E6E73] dark:text-[#98989D]">Компания</div>
                  <div className="text-base font-bold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {preview?.orgName || 'Компания'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#007AFF]/12 px-2.5 py-1 text-xs font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
                    <Shield className="h-3.5 w-3.5" />
                    {roleLabel}
                  </span>
                  {preview?.siteName && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/[0.06] px-2.5 py-1 text-xs font-medium text-[#334155] dark:bg-white/[0.08] dark:text-[#E5E5EA]">
                      <MapPin className="h-3.5 w-3.5" />
                      {preview.siteName}
                    </span>
                  )}
                </div>

                {preview?.expiresAt && (
                  <div className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                    Действует до: {formatDate(preview.expiresAt)}
                  </div>
                )}

                {alreadyMember && (
                  <div className="flex items-center gap-1.5 rounded-xl bg-[#34C759]/12 px-3 py-2 text-xs font-medium text-[#1B7A34] dark:bg-[#30D158]/15 dark:text-[#30D158]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Вы уже состоите в этой компании — переключим рабочее пространство.</span>
                  </div>
                )}
              </div>

              {!alreadyMember && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                      Ваше имя (ФИО)
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Петров Антон"
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#007AFF] dark:border-white/[0.14] dark:bg-white/[0.06] dark:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                      Должность
                    </label>
                    <input
                      type="text"
                      value={position}
                      onChange={(e) => setPosition(e.target.value)}
                      placeholder="Поставщик"
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#007AFF] dark:border-white/[0.14] dark:bg-white/[0.06] dark:text-[#F5F5F7]"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onDismiss}
            disabled={submitting}
            className="ios-pill-btn inline-flex h-10 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white/85 px-4 text-xs font-semibold text-[#334155] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#E5E5EA]"
          >
            {isValid ? 'Отклонить / Позже' : 'Закрыть'}
          </button>

          {!modal.loading && isValid && (
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  await onConfirm(fullName, position);
                } finally {
                  setSubmitting(false);
                }
              }}
              className="ios-btn-blue inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold text-white disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{alreadyMember ? 'Перейти в компанию' : 'Вступить в компанию'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
