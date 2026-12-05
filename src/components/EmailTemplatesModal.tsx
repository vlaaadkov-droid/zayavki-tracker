import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  RotateCcw,
  Settings,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { CustomSelect } from './CustomSelect';
import {
  hasAliceConfig,
  improveEmailDraft,
} from '../services/aiEmailService';
import type {
  ContactRolePreset,
  EmailContact,
  ProcurementRequest,
  WorkspacePreferences,
} from '../types/procurement';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import {
  createContactId,
  findContactById,
  formatContactLineWithPosition,
  formatContactOptionLabel,
  getContactsList,
} from '../utils/contacts';
import { formatCurrency } from '../utils/formatters';
import {
  buildEmailBodyWithContacts,
  EMAIL_TEMPLATES,
  getDefaultRecipientForStatus,
  getDefaultTemplateIdForRequest,
  type EmailRecipient,
} from '../utils/templates';

interface EmailTemplatesModalProps {
  request: ProcurementRequest | null;
  isOpen: boolean;
  onClose: () => void;
  onCopyText: (text: string, label: string) => void;
  onOpenAiSettings: () => void;
  onSaveWorkspacePrefs?: (patch: Partial<WorkspacePreferences>) => void;
  aiKeyVersion?: number;
}

const CONTACT_ROLE_OPTIONS: { value: ContactRolePreset; label: string }[] = [
  { value: 'supply', label: 'Снабжение / доставка' },
  { value: 'director', label: 'Согласование' },
  { value: 'other', label: 'Общий участник' },
];

function rolePresetToRecipient(role: ContactRolePreset): EmailRecipient {
  if (role === 'director') return 'director';
  if (role === 'supply') return 'anton';
  return 'other';
}

export function EmailTemplatesModal({
  request,
  isOpen,
  onClose,
  onCopyText,
  onOpenAiSettings,
  onSaveWorkspacePrefs,
  aiKeyVersion = 0,
}: EmailTemplatesModalProps) {
  const prefs = useWorkspacePrefs();
  const contacts = getContactsList(prefs);

  const [primaryContactId, setPrimaryContactId] = useState<string>(contacts[0]?.id ?? '');
  const [additionalContactIds, setAdditionalContactIds] = useState<string[]>([]);
  const [recipient, setRecipient] = useState<EmailRecipient>('anton');
  const [selectedId, setSelectedId] = useState<string>('anton_new');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [customInstruction, setCustomInstruction] = useState('');
  const [previousBody, setPreviousBody] = useState<string | null>(null);

  const [isAddContactOpen, setIsAddContactOpen] = useState(false);
  const [newPosition, setNewPosition] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newFirstName, setNewFirstName] = useState('');
  const [newMiddleName, setNewMiddleName] = useState('');
  const [newRolePreset, setNewRolePreset] = useState<ContactRolePreset>('other');
  const [contactFormError, setContactFormError] = useState<string | null>(null);

  const [activeImproveMode, setActiveImproveMode] = useState<'auto' | 'custom' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const isImproving = activeImproveMode !== null;

  useEffect(() => {
    if (!isOpen || !request) return;
    const list = getContactsList(prefs);
    const defaultRec = getDefaultRecipientForStatus(request.status);
    const defaultTplId = getDefaultTemplateIdForRequest(request, prefs);
    const tpl =
      EMAIL_TEMPLATES.find((t) => t.id === defaultTplId) ??
      EMAIL_TEMPLATES.find((t) => t.recipient === defaultRec) ??
      EMAIL_TEMPLATES[0];

    const defaultPrimary =
      defaultRec === 'director'
        ? findContactById(list, prefs.directorContactId) ??
          list.find((c) => c.rolePreset === 'director') ??
          list[0]
        : findContactById(list, prefs.supplyContactId) ??
          list.find((c) => c.rolePreset === 'supply') ??
          list[0];

    setPrimaryContactId(defaultPrimary?.id ?? '');
    setAdditionalContactIds([]);
    setRecipient(tpl.recipient);
    setSelectedId(tpl.id);
    setSubject(tpl.buildSubject(request));
    setBody(
      buildEmailBodyWithContacts(tpl, request, {
        primaryContact: defaultPrimary,
        additionalContacts: [],
        prefs,
      })
    );
    setIsAddContactOpen(false);
    setContactFormError(null);
    setCustomInstruction('');
    setPreviousBody(null);
    setAiError(null);
  }, [isOpen, request]);

  useEffect(() => {
    if (aiKeyVersion > 0 && hasAliceConfig()) {
      setAiError(null);
    }
  }, [aiKeyVersion]);

  if (!isOpen || !request) return null;

  const primaryContact = findContactById(contacts, primaryContactId) ?? contacts[0];
  const additionalContacts = additionalContactIds
    .map((id) => findContactById(contacts, id))
    .filter((c): c is EmailContact => Boolean(c) && c?.id !== primaryContact?.id);
  const otherContacts = contacts.filter((c) => c.id !== primaryContact?.id);

  const recipientTemplates = EMAIL_TEMPLATES.filter((t) => t.recipient === recipient);
  const currentTemplate =
    EMAIL_TEMPLATES.find((t) => t.id === selectedId) ?? recipientTemplates[0];
  const missingFields = currentTemplate ? currentTemplate.getMissingFields(request) : [];
  const hasAliceReady = hasAliceConfig();

  const rebuildDraft = (
    tpl: (typeof EMAIL_TEMPLATES)[number],
    nextPrimary: EmailContact | undefined,
    nextAdditional: EmailContact[],
    nextPrefs = prefs
  ) => {
    setSubject(tpl.buildSubject(request));
    setBody(
      buildEmailBodyWithContacts(tpl, request, {
        primaryContact: nextPrimary,
        additionalContacts: nextAdditional,
        prefs: nextPrefs,
      })
    );
    setPreviousBody(null);
    setAiError(null);
  };

  const handleSelectRecipient = (nextRec: EmailRecipient) => {
    setRecipient(nextRec);
    const first = EMAIL_TEMPLATES.find((t) => t.recipient === nextRec);
    if (first) {
      setSelectedId(first.id);
      rebuildDraft(first, primaryContact, additionalContacts);
    }
  };

  const handleSelectTemplate = (tplId: string) => {
    const tpl = EMAIL_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setSelectedId(tpl.id);
    rebuildDraft(tpl, primaryContact, additionalContacts);
  };

  const handleSelectPrimaryContact = (nextId: string) => {
    const nextPrimary = findContactById(contacts, nextId);
    if (!nextPrimary) return;
    const nextAdditionalIds = additionalContactIds.filter((id) => id !== nextId);
    const nextAdditional = nextAdditionalIds
      .map((id) => findContactById(contacts, id))
      .filter((c): c is EmailContact => Boolean(c));

    setPrimaryContactId(nextId);
    setAdditionalContactIds(nextAdditionalIds);

    const nextRec = rolePresetToRecipient(nextPrimary.rolePreset);
    const matchedTpl =
      EMAIL_TEMPLATES.find((t) => t.recipient === nextRec) ?? currentTemplate ?? EMAIL_TEMPLATES[0];
    setRecipient(matchedTpl.recipient);
    setSelectedId(matchedTpl.id);
    rebuildDraft(matchedTpl, nextPrimary, nextAdditional);
  };

  const handleToggleAdditionalContact = (contactId: string) => {
    const exists = additionalContactIds.includes(contactId);
    const nextIds = exists
      ? additionalContactIds.filter((id) => id !== contactId)
      : [...additionalContactIds, contactId];
    const nextAdditional = nextIds
      .map((id) => findContactById(contacts, id))
      .filter((c): c is EmailContact => Boolean(c) && c?.id !== primaryContact?.id);

    setAdditionalContactIds(nextIds);
    if (currentTemplate) {
      rebuildDraft(currentTemplate, primaryContact, nextAdditional);
    }
  };

  const handleSaveInlineContact = (applyAs: 'copy' | 'primary') => {
    if (!newFirstName.trim() && !newLastName.trim() && !newPosition.trim()) {
      setContactFormError('Укажите хотя бы имя или должность участника');
      return;
    }

    const created: EmailContact = {
      id: createContactId(),
      position: newPosition.trim(),
      lastName: newLastName.trim(),
      firstName: newFirstName.trim(),
      middleName: newMiddleName.trim(),
      rolePreset: newRolePreset,
    };

    const nextContacts = [...contacts, created];
    const nextPrefs: WorkspacePreferences = {
      ...prefs,
      emailContacts: nextContacts,
    };
    onSaveWorkspacePrefs?.({ emailContacts: nextContacts });

    if (applyAs === 'primary') {
      const nextAdditionalIds = additionalContactIds.filter((id) => id !== created.id);
      const nextAdditional = nextAdditionalIds
        .map((id) => findContactById(nextContacts, id))
        .filter((c): c is EmailContact => Boolean(c));
      setPrimaryContactId(created.id);
      setAdditionalContactIds(nextAdditionalIds);
      const nextRec = rolePresetToRecipient(created.rolePreset);
      const nextTpl =
        EMAIL_TEMPLATES.find((t) => t.recipient === nextRec) ?? currentTemplate ?? EMAIL_TEMPLATES[0];
      setRecipient(nextTpl.recipient);
      setSelectedId(nextTpl.id);
      rebuildDraft(nextTpl, created, nextAdditional, nextPrefs);
    } else {
      const nextIds = [...additionalContactIds, created.id];
      const nextAdditional = nextIds
        .map((id) => findContactById(nextContacts, id))
        .filter((c): c is EmailContact => Boolean(c) && c?.id !== primaryContact?.id);
      setAdditionalContactIds(nextIds);
      if (currentTemplate) {
        rebuildDraft(currentTemplate, primaryContact, nextAdditional, nextPrefs);
      }
    }

    setNewPosition('');
    setNewLastName('');
    setNewFirstName('');
    setNewMiddleName('');
    setNewRolePreset('other');
    setContactFormError(null);
    setIsAddContactOpen(false);
  };

  const handleImproveWithAi = async (mode: 'auto' | 'custom') => {
    if (!hasAliceReady) {
      setAiError('Сначала укажите свой Folder ID и API-ключ Алисы AI в Настройках');
      onOpenAiSettings();
      return;
    }

    const trimmedTask = customInstruction.trim();
    if (mode === 'custom' && !trimmedTask) {
      setAiError('Опишите задачу для Алисы AI в поле ниже (например: «сделай короче и структурируй пунктами»)');
      return;
    }

    setActiveImproveMode(mode);
    setAiError(null);
    const snapshot = body;
    try {
      const realInvoiceNumber =
        (request.invoices ?? [])
          .map((inv) => inv.number.trim())
          .filter(Boolean)
          .join(', ') || request.invoiceNumber;

      const participants = [primaryContact, ...additionalContacts]
        .filter((c): c is EmailContact => Boolean(c))
        .map((c) => formatContactLineWithPosition(c));

      const improved = await improveEmailDraft({
        subject,
        body,
        recipientType:
          recipient === 'director' ? 'director' : recipient === 'anton' ? 'supply' : 'other',
        participants,
        customInstruction: mode === 'custom' ? trimmedTask : undefined,
        request: {
          title: request.title,
          ...(realInvoiceNumber ? { invoiceNumber: realInvoiceNumber } : {}),
          ...(request.invoiceAmount !== undefined
            ? { amountFormatted: formatCurrency(request.invoiceAmount) }
            : {}),
        },
      });
      setPreviousBody(snapshot);
      setBody(improved);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Не удалось улучшить текст');
    } finally {
      setActiveImproveMode(null);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ios-modal-top fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet flex max-h-full sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.07] px-5 py-3.5 dark:border-white/[0.09]">
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="truncate text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Шаблоны писем · {request.id}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть шаблоны писем"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {/* Основной получатель и быстрое добавление участника */}
          <div className="ios-card rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Кому пишем (основной получатель)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {request.emailUrl && (
                  <a
                    href={request.emailUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2.5 text-[11px] font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                  >
                    <span>Яндекс.Почта</span>
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsAddContactOpen((v) => !v);
                    setContactFormError(null);
                  }}
                  className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 text-[11px] font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                >
                  <UserPlus className="h-3 w-3" />
                  <span>{isAddContactOpen ? 'Скрыть форму' : '+ Участник'}</span>
                </button>
              </div>
            </div>

            <CustomSelect
              value={primaryContact?.id ?? ''}
              options={contacts.map((c) => ({
                value: c.id,
                label: formatContactOptionLabel(c),
              }))}
              variant="field"
              ariaLabel="Основной получатель письма"
              onChange={handleSelectPrimaryContact}
            />

            {/* Дополнительные участники в копию */}
            {otherContacts.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Добавить участников к письму (с должностью и ФИО):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {otherContacts.map((c) => {
                    const checked = additionalContactIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleToggleAdditionalContact(c.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                          checked
                            ? 'border-[#0062CC]/40 bg-[#0062CC]/12 text-[#0062CC] dark:border-[#0A84FF]/45 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]'
                            : 'border-slate-900/[0.12] bg-white/80 text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#E5E5EA] dark:hover:bg-white/[0.12]'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3 shrink-0" />}
                        <span>{formatContactOptionLabel(c)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Быстрое добавление нового участника */}
            {isAddContactOpen && (
              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-3 space-y-2.5 dark:border-white/[0.1] dark:bg-white/[0.04]">
                <div className="text-[11px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Новый участник (сохранится в Настройках)
                </div>

                {contactFormError && (
                  <div className="text-[11px] text-[#D70015] dark:text-[#FF6961]">
                    {contactFormError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newPosition}
                    onChange={(e) => setNewPosition(e.target.value)}
                    placeholder="Должность (напр. Главный энергетик)"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <CustomSelect
                    value={newRolePreset}
                    options={CONTACT_ROLE_OPTIONS}
                    variant="field"
                    ariaLabel="Сценарий нового участника"
                    onChange={setNewRolePreset}
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={newLastName}
                    onChange={(e) => setNewLastName(e.target.value)}
                    placeholder="Фамилия"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="text"
                    value={newFirstName}
                    onChange={(e) => setNewFirstName(e.target.value)}
                    placeholder="Имя"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="text"
                    value={newMiddleName}
                    onChange={(e) => setNewMiddleName(e.target.value)}
                    placeholder="Отчество"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveInlineContact('copy')}
                    className="ios-pill-btn inline-flex h-8 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-3 text-[11px] font-medium text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                  >
                    Добавить в письмо
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveInlineContact('primary')}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center rounded-full px-3.5 text-[11px]"
                  >
                    Сделать получателем
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Переключатель группы сценариев */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap rounded-full border border-black/[0.07] bg-black/[0.045] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
              <button
                type="button"
                onClick={() => handleSelectRecipient('anton')}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                  recipient === 'anton'
                    ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                    : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
                }`}
              >
                Снабжение / доставка
              </button>
              <button
                type="button"
                onClick={() => handleSelectRecipient('director')}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                  recipient === 'director'
                    ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                    : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
                }`}
              >
                Согласование
              </button>
              <button
                type="button"
                onClick={() => handleSelectRecipient('other')}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                  recipient === 'other'
                    ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                    : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
                }`}
              >
                Общие
              </button>
            </div>
          </div>

          {/* Выбор сценария */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {recipientTemplates.map((tpl) => {
              const active = tpl.id === selectedId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl.id)}
                  className={`rounded-2xl border px-3.5 py-2.5 text-left transition ${
                    active
                      ? 'border-[#0062CC] bg-[#0062CC]/[0.08] dark:border-[#0066D6] dark:bg-[#0066D6]/20'
                      : 'border-black/[0.08] bg-black/[0.02] hover:bg-black/[0.05] dark:border-white/[0.1] dark:bg-white/[0.03] dark:hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {tpl.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                    {tpl.description}
                  </div>
                </button>
              );
            })}
          </div>

          {missingFields.length > 0 && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#FF9500]/30 bg-[#FF9500]/10 px-3 py-2 text-xs text-[#B25000] dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/15 dark:text-[#FFB340]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                В заявке пока не заполнены: {missingFields.join(', ')}. Текст сформирован без них — при необходимости впишите вручную ниже.
              </span>
            </div>
          )}

          {/* Тема письма */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                Тема письма
              </label>
              <button
                type="button"
                onClick={() => onCopyText(subject, 'Тема письма')}
                className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
              >
                <Copy className="h-3 w-3" />
                <span>Скопировать тему</span>
              </button>
            </div>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-black/[0.08] bg-white/90 px-3 py-2 text-xs font-medium text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
            />
          </div>

          {/* Редактируемый текст письма + ИИ-редактор */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                Текст письма
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                {previousBody !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setBody(previousBody);
                      setPreviousBody(null);
                    }}
                    className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2.5 text-[11px] font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Вернуть исходник</span>
                  </button>
                )}

                <span
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium ${
                    hasAliceReady
                      ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                      : 'bg-slate-900/[0.06] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#98989D]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Алиса AI</span>
                </span>

                {!hasAliceReady && (
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="ios-pill-btn inline-flex h-7 items-center justify-center gap-1 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.04] px-2.5 text-[11px] font-medium text-[#1C1C1E] hover:bg-slate-900/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    <Settings className="h-3 w-3" />
                    <span>Настроить ключ</span>
                  </button>
                )}
              </div>
            </div>

            {aiError && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 py-2 text-xs text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{aiError}</span>
                </div>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="ios-pill-btn inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/30 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#D70015] hover:bg-white dark:border-[#FF453A]/40 dark:bg-black/25 dark:text-[#FF6961]"
                >
                  <Settings className="h-3 w-3" />
                  <span>Открыть Настройки</span>
                </button>
              </div>
            )}

            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Текст письма..."
              className="mt-1.5 w-full rounded-2xl border border-slate-900/[0.14] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#1C1C1E] placeholder:text-[#8E8E93] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
            />

            {/* Вторая строка: задача для ИИ + кнопки действий */}
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Задача для Алисы AI (необязательно)
                </label>
                <span className="hidden sm:inline text-[11px] text-[#8E8E93]">
                  Ctrl + Enter — применить задачу
                </span>
              </div>
              <textarea
                rows={2}
                value={customInstruction}
                onChange={(e) => {
                  setCustomInstruction(e.target.value);
                  if (aiError) setAiError(null);
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && body.trim() && customInstruction.trim()) {
                    e.preventDefault();
                    void handleImproveWithAi('custom');
                  }
                }}
                placeholder="Например: сделай короче и строже, добавь маркированный список позиций, попроси ответить сегодня до 16:00..."
                className="mt-1.5 w-full rounded-2xl border border-slate-900/[0.14] bg-white px-3.5 py-2 text-xs leading-relaxed text-[#1C1C1E] placeholder:text-[#8E8E93] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
              />

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isImproving || !body.trim() || !customInstruction.trim()}
                  onClick={() => void handleImproveWithAi('custom')}
                  className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  {activeImproveMode === 'custom' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>
                    {activeImproveMode === 'custom' ? 'Применяем...' : 'Применить задачу'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isImproving || !body.trim()}
                  onClick={() => void handleImproveWithAi('auto')}
                  className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs transition active:scale-[0.98] disabled:opacity-50"
                >
                  {activeImproveMode === 'auto' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {activeImproveMode === 'auto'
                      ? 'Улучшаем...'
                      : 'Улучшить с Алисой AI'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="safe-bottom flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-slate-900/[0.1] px-5 pt-3.5 dark:border-white/[0.09]">
          <button
            type="button"
            onClick={onClose}
            className="ios-pill-btn inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <span>Закрыть</span>
          </button>
          <button
            type="button"
            onClick={() => onCopyText(body, 'Текст письма')}
            className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs transition active:scale-[0.98]"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Скопировать текст</span>
          </button>
        </div>
      </div>
    </div>
  );
}
