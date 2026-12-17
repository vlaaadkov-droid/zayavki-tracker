import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Camera,
  Check,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { OrgRole } from '../types/procurement';
import { getPublicMemberRoleLabel } from '../constants/organization';
import { compressAvatarFile, getInitials } from '../utils/avatar';
import { sanitizeAvatarUrl } from '../utils/urlSecurity';

export interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail?: string | null;
  userFullName: string;
  userPosition: string;
  userAvatarUrl?: string;
  userPhone?: string;
  userTelegram?: string;
  userBirthday?: string;
  userWorkSchedule?: string;
  userBio?: string;
  emailSignature: string;
  orgRole?: OrgRole | null;
  siteName?: string | null;
  onSaveProfile?: (params: {
    fullName: string;
    position: string;
    avatarUrl: string;
    phone: string;
    telegram: string;
    birthday: string;
    workSchedule: string;
    bio: string;
  }) => Promise<boolean>;
  onSaveEmailSignature?: (signature: string) => Promise<void>;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-slate-900/[0.16] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:placeholder:text-[#94A3B8] dark:focus:border-[#0A84FF]';

export function ProfileModal({
  isOpen,
  onClose,
  userEmail,
  userFullName,
  userPosition,
  userAvatarUrl = '',
  userPhone = '',
  userTelegram = '',
  userBirthday = '',
  userWorkSchedule = '',
  userBio = '',
  emailSignature,
  orgRole,
  siteName,
  onSaveProfile,
  onSaveEmailSignature,
  onNotify,
}: ProfileModalProps) {
  const [fullName, setFullName] = useState(userFullName);
  const [position, setPosition] = useState(userPosition);
  const [avatarUrl, setAvatarUrl] = useState(userAvatarUrl);
  const [phone, setPhone] = useState(userPhone);
  const [telegram, setTelegram] = useState(userTelegram);
  const [birthday, setBirthday] = useState(userBirthday);
  const [workSchedule, setWorkSchedule] = useState(userWorkSchedule);
  const [bio, setBio] = useState(userBio);
  const [signature, setSignature] = useState(emailSignature);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFullName(userFullName);
    setPosition(userPosition);
    setAvatarUrl(userAvatarUrl);
    setPhone(userPhone);
    setTelegram(userTelegram);
    setBirthday(userBirthday);
    setWorkSchedule(userWorkSchedule);
    setBio(userBio);
    setSignature(emailSignature);
    setIsSaving(false);
  }, [
    isOpen,
    userFullName,
    userPosition,
    userAvatarUrl,
    userPhone,
    userTelegram,
    userBirthday,
    userWorkSchedule,
    userBio,
    emailSignature,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const initials = getInitials(fullName || userFullName, userEmail);
  const roleLabel = orgRole ? getPublicMemberRoleLabel(orgRole, position) : null;

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setIsCompressing(true);
    try {
      const compressed = await compressAvatarFile(file, 256);
      setAvatarUrl(compressed);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Не удалось обработать фотографию',
        'error'
      );
    } finally {
      setIsCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    if (isSaving) return;
    if (fullName.trim().length < 2) {
      onNotify?.('Укажите ФИО (минимум 2 символа)', 'error');
      return;
    }
    setIsSaving(true);
    try {
      if (onSaveProfile) {
        const ok = await onSaveProfile({
          fullName: fullName.trim(),
          position: position.trim(),
          avatarUrl,
          phone: phone.trim(),
          telegram: telegram.trim(),
          birthday: birthday.trim(),
          workSchedule: workSchedule.trim(),
          bio: bio.trim(),
        });
        if (!ok) return;
      }
      if (onSaveEmailSignature && signature !== emailSignature) {
        await onSaveEmailSignature(signature);
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
      className="ios-backdrop-anim fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet ios-sheet-anim flex max-h-[100dvh] sm:max-h-[90dvh] w-full sm:max-w-[640px] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-900/[0.12] px-5 py-4 sm:px-6 dark:border-white/[0.09]">
          <div className="flex items-center gap-2 min-w-0">
            <User className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Мой профиль и мини-анкета
            </h2>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Закрыть профиль"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.16] bg-white text-[#0F172A] shadow-xs hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {/* Блок аватарки */}
          <div className="ios-card flex flex-wrap items-center gap-4 rounded-2xl p-4">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-white/40 bg-gradient-to-br from-[#0A84FF] to-[#0058B8] shadow-md">
              {sanitizeAvatarUrl(avatarUrl) ? (
                <img
                  src={sanitizeAvatarUrl(avatarUrl)}
                  alt={fullName || 'Аватар'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-xl font-bold text-white">
                  {initials}
                </span>
              )}
              {isCompressing && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <div className="truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  {fullName || 'Новый сотрудник'}
                </div>
                <div className="truncate text-xs text-[#475569] dark:text-[#CBD5E1]">
                  {userEmail || 'Локальный профиль'}
                </div>
                {(roleLabel || siteName) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {roleLabel && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0062CC]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#0058B8] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
                        <ShieldCheck className="h-3 w-3" />
                        <span>{roleLabel}</span>
                      </span>
                    )}
                    {siteName && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-[#334155] dark:bg-white/[0.1] dark:text-[#E5E5EA]">
                        <MapPin className="h-3 w-3" />
                        <span>{siteName}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{avatarUrl ? 'Сменить фото' : 'Загрузить фото'}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Удалить</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Основные поля */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                ФИО
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ковешников Владислав Викторович"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Должность
              </label>
              <input
                type="text"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Напр.: Инженер КИПиА"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                <Phone className="h-3 w-3 opacity-75" />
                <span>Телефон</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+7 (999) 000-00-00"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                <MessageCircle className="h-3 w-3 opacity-75" />
                <span>Telegram / мессенджер</span>
              </label>
              <input
                type="text"
                value={telegram}
                onChange={(e) => setTelegram(e.target.value)}
                placeholder="@username или ссылка"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                <Calendar className="h-3 w-3 opacity-75" />
                <span>Дата рождения (необязательно)</span>
              </label>
              <input
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                <Clock className="h-3 w-3 opacity-75" />
                <span>Смена / график работы</span>
              </label>
              <input
                type="text"
                value={workSchedule}
                onChange={(e) => setWorkSchedule(e.target.value)}
                placeholder="Напр.: Пн–Пт, 08:00–17:00"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
              О себе / зона ответственности
            </label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Напр.: Автоматика и КИПиА на площадках Гнилуша и Новое-Дубовое, срочные закупки датчиков и шкафов..."
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
              Личная подпись для писем
            </label>
            <textarea
              rows={3}
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              placeholder={`--\nС уважением,\nИнженер КИПиА\nООО Липецк «Агрофирма»`}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="safe-bottom flex shrink-0 items-center justify-end gap-2 border-t border-slate-900/[0.12] px-5 pt-3.5 sm:px-6 dark:border-white/[0.09]">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="ios-pill-btn inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.18] bg-white px-4 text-xs font-medium text-[#0F172A] shadow-xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={isSaving || isCompressing}
            onClick={() => void handleSubmit()}
            className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>Сохранить профиль</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
