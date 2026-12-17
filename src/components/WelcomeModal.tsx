import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Mail, ShieldCheck, X } from 'lucide-react';
import {
  getPublicAdminRoleLabel,
  ORG_ROLE_META,
  PUBLIC_ADMIN_ROLE_BADGE_CLASS,
} from '../constants/organization';
import type { OrgRole } from '../types/procurement';
import { getRoleOnboardingConfig, ROLE_CHAIN_STEPS } from '../utils/roleGuides';
import { BrandLogoOrbit, BrandWordmark } from './BrandMark';

interface WelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeRequestsCount: number;
  catalogCount: number;
  userEmail?: string | null;
  orgRole?: OrgRole | null;
  orgPosition?: string | null;
  organizationName?: string | null;
  pendingApprovalsCount?: number;
  hasYandexMailConfigured?: boolean;
  onOpenMailSettings?: () => void;
  onOpenApprovals?: () => void;
}

export function WelcomeModal({
  isOpen,
  onClose,
  activeRequestsCount,
  catalogCount,
  userEmail,
  orgRole = null,
  orgPosition = null,
  organizationName = null,
  pendingApprovalsCount = 0,
  hasYandexMailConfigured = false,
  onOpenMailSettings,
  onOpenApprovals,
}: WelcomeModalProps) {
  const [isClosing, setIsClosing] = useState(false);

  const handleClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    window.setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 200);
  }, [isClosing, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setIsClosing(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, isOpen]);

  if (!isOpen) return null;

  const guide = getRoleOnboardingConfig(organizationName ? orgRole : null);
  const roleMeta = orgRole ? ORG_ROLE_META[orgRole] : null;
  const showDirectorApprovalsCta =
    orgRole === 'director' && pendingApprovalsCount > 0 && Boolean(onOpenApprovals);

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className={`ios-modal-top fixed inset-0 z-[80] flex items-end justify-center bg-black/50 backdrop-blur-md sm:items-center sm:p-4 ${
        isClosing ? 'welcome-backdrop-out' : 'welcome-backdrop-in'
      }`}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-modal-title"
        className={`ios-sheet relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:max-h-[90dvh] sm:rounded-3xl ${
          isClosing ? 'welcome-sheet-out' : 'welcome-sheet-in'
        }`}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Закрыть подсказку"
          className="absolute top-4 right-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white/90 text-[#1C1C1E] transition hover:bg-slate-100 active:scale-[0.96] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="safe-bottom min-h-0 flex-1 overflow-y-auto px-5 pt-6 pb-5 sm:px-7 sm:pt-7 sm:pb-6">
          <div className="flex flex-col items-center text-center">
            <BrandLogoOrbit size="lg" className="welcome-icon-pop" />

            <BrandWordmark
              size="lg"
              as="h2"
              id="welcome-modal-title"
              className="welcome-stagger mt-3.5"
              style={{ animationDelay: '100ms' }}
            />

            {(organizationName || roleMeta) && (
              <div
                className="welcome-stagger mt-2.5 flex flex-wrap items-center justify-center gap-1.5"
                style={{ animationDelay: '130ms' }}
              >
                {organizationName && (
                  <span className="rounded-full border border-slate-900/[0.1] bg-slate-900/[0.04] px-3 py-0.5 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                    {organizationName}
                  </span>
                )}
                {roleMeta && (
                  orgRole === 'admin' ? (
                    <>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PUBLIC_ADMIN_ROLE_BADGE_CLASS}`}
                      >
                        Ваша роль: {getPublicAdminRoleLabel(orgPosition)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${roleMeta.badgeClass}`}
                      >
                        {roleMeta.label}
                      </span>
                    </>
                  ) : (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${roleMeta.badgeClass}`}
                    >
                      Ваша роль: {roleMeta.label}
                    </span>
                  )
                )}
              </div>
            )}

            <h3
              className="welcome-stagger mt-3 text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]"
              style={{ animationDelay: '150ms' }}
            >
              {guide.headline}
            </h3>
            <p
              className="welcome-stagger mt-1 max-w-md text-[12.5px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]"
              style={{ animationDelay: '170ms' }}
            >
              {guide.summary}
            </p>

            {/* Наглядная цепочка из 5 шагов с подсветкой текущей роли */}
            <div
              className="welcome-stagger mt-3.5 flex w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-900/[0.14] bg-white px-2.5 py-2 shadow-xs dark:border-white/[0.09] dark:bg-white/[0.04]"
              style={{ animationDelay: '190ms' }}
            >
              {ROLE_CHAIN_STEPS.map((chainStep, idx) => {
                const isMine = idx === guide.activeChainStepIndex;
                return (
                  <span
                    key={chainStep.id}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      isMine
                        ? 'bg-[#0062CC] font-semibold text-white dark:bg-[#0A84FF]'
                        : 'text-[#475569] dark:text-[#CBD5E1]'
                    }`}
                  >
                    {chainStep.label}
                  </span>
                );
              })}
            </div>

            {(activeRequestsCount > 0 || catalogCount > 0 || userEmail) && (
              <div
                className="welcome-stagger mt-2.5 inline-flex flex-wrap items-center justify-center gap-2 text-xs text-[#475569] tabular-nums dark:text-[#CBD5E1]"
                style={{ animationDelay: '205ms' }}
              >
                {activeRequestsCount > 0 && (
                  <span>
                    Активных заявок:{' '}
                    <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {activeRequestsCount}
                    </strong>
                  </span>
                )}
                {activeRequestsCount > 0 && catalogCount > 0 && (
                  <span aria-hidden="true">·</span>
                )}
                {catalogCount > 0 && (
                  <span>
                    В каталоге:{' '}
                    <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {catalogCount}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 3 понятных шага конкретной роли */}
          <div className="mt-4 space-y-2.5">
            {guide.steps.map((step, index) => (
              <div
                key={step.title}
                className="welcome-stagger ios-card flex items-start gap-3 rounded-2xl p-3.5"
                style={{ animationDelay: `${220 + index * 60}ms` }}
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0062CC] text-xs font-bold text-white dark:bg-[#0A84FF]">
                  {index + 1}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {step.title}
                  </div>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                    {step.description}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Кнопки перехода к работе и настройки почты */}
          <div
            className="welcome-stagger mt-5 space-y-2"
            style={{ animationDelay: '410ms' }}
          >
            {showDirectorApprovalsCta ? (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenApprovals?.();
                }}
                className="ios-btn-blue inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition active:scale-[0.98]"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Перейти к согласованию ({pendingApprovalsCount})</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClose}
                className="ios-btn-blue inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition active:scale-[0.98]"
              >
                <span>{guide.primaryCtaLabel}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}

            {!hasYandexMailConfigured && onOpenMailSettings && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenMailSettings();
                }}
                className="ios-pill-btn inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                <Mail className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                <span>Подключить почту (1 мин)</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
