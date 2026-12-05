import {
  AlertCircle,
  ChevronDown,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Mail,
  Paperclip,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Store,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ORG_ROLE_META } from '../constants/organization';
import { CustomSelect } from './CustomSelect';
import {
  hasAliceConfig,
  improveEmailDraft,
} from '../services/aiEmailService';
import { downloadStorageFileAsBase64 } from '../services/invoiceFileStore';
import {
  buildYandexComposeUrl,
  ensureRequestTagInSubject,
  getYandexMailConfig,
  hasYandexMailAutoConfig,
  logRequestEmail,
  sendYandexSmtpEmail,
  type EmailAttachmentPayload,
} from '../services/mailService';
import type {
  ContactRolePreset,
  EmailContact,
  OrganizationMember,
  OrganizationSupplier,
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
  onOpenMailSettings?: () => void;
  onSaveWorkspacePrefs?: (patch: Partial<WorkspacePreferences>) => void;
  aiKeyVersion?: number;
  orgMembers?: OrganizationMember[];
  orgSuppliers?: OrganizationSupplier[];
  currentUserId?: string | null;
  currentUserEmail?: string | null;
  onAddSupplier?: (params: {
    name: string;
    email?: string;
    contactName?: string;
  }) => Promise<OrganizationSupplier | null>;
  onEmailLogged?: () => void;
  onExportExcel?: (request: ProcurementRequest) => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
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
  onOpenMailSettings,
  onSaveWorkspacePrefs,
  aiKeyVersion = 0,
  orgMembers = [],
  orgSuppliers = [],
  currentUserId = null,
  currentUserEmail = null,
  onAddSupplier,
  onEmailLogged,
  onExportExcel,
  onNotify,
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

  const [toEmailsInput, setToEmailsInput] = useState('');
  const [ccEmailsInput, setCcEmailsInput] = useState('');
  const [includeRequestTag, setIncludeRequestTag] = useState(true);
  const [attachExcel, setAttachExcel] = useState(true);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [isSendingSmtp, setIsSendingSmtp] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [isAddSupplierOpen, setIsAddSupplierOpen] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupEmail, setNewSupEmail] = useState('');
  const [newSupContact, setNewSupContact] = useState('');
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);

  const [isAddContactOpen, setIsAddContactOpen] = useState(false);
  const [newPosition, setNewPosition] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newFirstName, setNewFirstName] = useState('');
  const [newMiddleName, setNewMiddleName] = useState('');
  const [newRolePreset, setNewRolePreset] = useState<ContactRolePreset>('other');
  const [contactFormError, setContactFormError] = useState<string | null>(null);

  const [activeImproveMode, setActiveImproveMode] = useState<'auto' | 'custom' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showAiSection, setShowAiSection] = useState(false);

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
    setShowAiSection(false);
    setSendError(null);
    setIsAddSupplierOpen(false);
    setNewSupName('');
    setNewSupEmail('');
    setNewSupContact('');

    // Автозаполнение Кому (снабженец) и Копия (руководитель) при работе в компании
    if (request.orgId && orgMembers.length > 0) {
      const assignedBuyer = request.assignedBuyerId
        ? orgMembers.find((m) => m.userId === request.assignedBuyerId && m.email)
        : undefined;
      const defaultBuyer =
        assignedBuyer ??
        orgMembers.find((m) => m.isActive && m.role === 'buyer' && Boolean(m.email)) ??
        list.find((c) => c.rolePreset === 'supply' && Boolean(c.email));
      const directorMember =
        orgMembers.find(
          (m) =>
            m.isActive &&
            m.userId !== currentUserId &&
            m.role === 'director' &&
            Boolean(m.email)
        ) ?? list.find((c) => c.rolePreset === 'director' && Boolean(c.email));

      const toEmail =
        defaultRec === 'director'
          ? (directorMember?.email ?? '')
          : (defaultBuyer?.email ?? '');
      const ccEmail =
        defaultRec === 'director'
          ? ''
          : (directorMember?.email ?? '');

      setToEmailsInput(toEmail.trim().toLowerCase());
      setCcEmailsInput(ccEmail.trim().toLowerCase());
    } else {
      setToEmailsInput(defaultPrimary?.email?.trim().toLowerCase() ?? '');
      const directorFallback = list.find((c) => c.rolePreset === 'director' && Boolean(c.email));
      setCcEmailsInput(
        defaultRec === 'director' ? '' : (directorFallback?.email?.trim().toLowerCase() ?? '')
      );
    }

    setIncludeRequestTag(true);
    setAttachExcel(true);
    setSelectedInvoiceIds(
      request.status === 'waiting_approval' || defaultRec === 'director'
        ? (request.invoices ?? []).map((inv) => inv.id)
        : []
    );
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

  const recipientTemplates = EMAIL_TEMPLATES.filter((t) => t.recipient === recipient);
  const currentTemplate =
    EMAIL_TEMPLATES.find((t) => t.id === selectedId) ?? recipientTemplates[0];
  const missingFields = currentTemplate ? currentTemplate.getMissingFields(request) : [];
  const hasAliceReady = hasAliceConfig();
  const yandexMailConfig = getYandexMailConfig();
  const hasMailAutoReady = hasYandexMailAutoConfig(yandexMailConfig);
  const requestInvoices = request.invoices ?? [];

  const parseEmailList = (raw: string): string[] =>
    Array.from(
      new Set(
        raw
          .split(/[,;\s\n]+/)
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.includes('@'))
      )
    );

  const toggleEmailInField = (
    currentRaw: string,
    setter: (next: string) => void,
    targetEmail: string
  ) => {
    const clean = targetEmail.trim().toLowerCase();
    if (!clean) return;
    const list = parseEmailList(currentRaw);
    const next = list.includes(clean)
      ? list.filter((e) => e !== clean)
      : [...list, clean];
    setter(next.join(', '));
  };

  const finalSubject = includeRequestTag
    ? ensureRequestTagInSubject(subject, request.id)
    : subject.trim();

  const toEmailsList = parseEmailList(toEmailsInput);
  const ccEmailsList = parseEmailList(ccEmailsInput);

  const collectAttachmentNames = (): string[] => {
    const names: string[] = [];
    if (attachExcel) {
      names.push(request.excelFileName || `${request.id}.xlsx`);
    }
    for (const inv of requestInvoices) {
      if (selectedInvoiceIds.includes(inv.id)) {
        names.push(inv.fileName || `Счёт_${inv.number || inv.id}.pdf`);
      }
    }
    return names;
  };

  const handleSendViaYandexAuto = async () => {
    if (isSendingSmtp) return;
    setSendError(null);

    if (!hasMailAutoReady) {
      onOpenMailSettings?.();
      return;
    }
    if (toEmailsList.length === 0) {
      setSendError('Укажите хотя бы один e-mail получателя в поле «Кому»');
      return;
    }

    setIsSendingSmtp(true);
    try {
      const attachments: EmailAttachmentPayload[] = [];
      if (attachExcel) {
        let loadedFromStorage: EmailAttachmentPayload | null = null;
        if (request.excelStoragePath) {
          const downloaded = await downloadStorageFileAsBase64(request.excelStoragePath);
          if (downloaded) {
            loadedFromStorage = {
              filename: request.excelFileName || `${request.id}.xlsx`,
              contentBase64: downloaded.contentBase64,
              contentType: downloaded.contentType,
            };
          }
        }
        if (loadedFromStorage) {
          attachments.push(loadedFromStorage);
        } else {
          const { buildRequestExcelBase64 } = await import('../services/excelExporter');
          attachments.push(buildRequestExcelBase64(request));
        }
      }

      for (const inv of requestInvoices) {
        if (!selectedInvoiceIds.includes(inv.id) || !inv.storagePath) continue;
        const downloaded = await downloadStorageFileAsBase64(inv.storagePath);
        if (downloaded) {
          attachments.push({
            filename: inv.fileName || `invoice_${inv.number || inv.id}.pdf`,
            contentBase64: downloaded.contentBase64,
            contentType: downloaded.contentType,
          });
        }
      }

      const senderMember = orgMembers.find((m) => m.userId === currentUserId);
      await sendYandexSmtpEmail({
        to: toEmailsList,
        cc: ccEmailsList,
        subject: finalSubject,
        text: body,
        senderName: senderMember?.fullName || '',
        attachments,
        config: yandexMailConfig,
      });

      const ownerId = request.ownerId || currentUserId;
      if (ownerId) {
        await logRequestEmail({
          requestOwnerId: ownerId,
          requestId: request.id,
          toEmails: toEmailsList,
          ccEmails: ccEmailsList,
          subject: finalSubject,
          body,
          attachments: attachments.map((a) => a.filename),
          deliveryMode: 'smtp_auto',
          senderEmail: yandexMailConfig.address || currentUserEmail || '',
        }).catch(() => {});
        onEmailLogged?.();
      }

      onNotify?.(
        `Письмо отправлено через Яндекс.Почту (${toEmailsList.join(', ')})`,
        'success'
      );
      onClose();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Не удалось отправить письмо');
    } finally {
      setIsSendingSmtp(false);
    }
  };

  const handleOpenInYandexCompose = () => {
    const composeUrl = buildYandexComposeUrl({
      to: toEmailsList,
      cc: ccEmailsList,
      subject: finalSubject,
      body,
    });
    window.open(composeUrl, '_blank', 'noopener,noreferrer');

    const ownerId = request.ownerId || currentUserId;
    if (ownerId) {
      void logRequestEmail({
        requestOwnerId: ownerId,
        requestId: request.id,
        toEmails: toEmailsList,
        ccEmails: ccEmailsList,
        subject: finalSubject,
        body,
        attachments: collectAttachmentNames(),
        deliveryMode: 'yandex_compose',
        senderEmail: yandexMailConfig.address || currentUserEmail || '',
      })
        .then(() => onEmailLogged?.())
        .catch(() => {});
    }
    onNotify?.('Открыта форма письма в Яндекс.Почте (не забудьте приложить Excel)', 'info');
  };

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
              Отправить письмо · {request.id}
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
          {/* Поля Кому / Копия, коллеги из компании и поставщики (Агромакс, Топикс, Триол и др.) */}
          <div className="ios-card rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Адресаты и поставщики
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {onAddSupplier && (
                  <button
                    type="button"
                    onClick={() => setIsAddSupplierOpen((v) => !v)}
                    className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 text-[11px] font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                  >
                    <Store className="h-3 w-3" />
                    <span>{isAddSupplierOpen ? 'Скрыть форму' : '+ Поставщик'}</span>
                  </button>
                )}
                {!request.orgId && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddContactOpen((v) => !v);
                      setContactFormError(null);
                    }}
                    className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-[11px] font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                  >
                    <UserPlus className="h-3 w-3" />
                    <span>{isAddContactOpen ? 'Скрыть' : '+ Контакт'}</span>
                  </button>
                )}
              </div>
            </div>

            {isAddSupplierOpen && onAddSupplier && (
              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-3 space-y-2 dark:border-white/[0.1] dark:bg-white/[0.04]">
                <div className="text-[11px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Новый поставщик (сохранится в справочнике компании)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={newSupName}
                    onChange={(e) => setNewSupName(e.target.value)}
                    placeholder="Название (напр. Агромакс)"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="email"
                    value={newSupEmail}
                    onChange={(e) => setNewSupEmail(e.target.value)}
                    placeholder="E-mail дилера"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="text"
                    value={newSupContact}
                    onChange={(e) => setNewSupContact(e.target.value)}
                    placeholder="Контакт (необязательно)"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isSavingSupplier || !newSupName.trim()}
                    onClick={async () => {
                      setIsSavingSupplier(true);
                      try {
                        const created = await onAddSupplier({
                          name: newSupName,
                          email: newSupEmail,
                          contactName: newSupContact,
                        });
                        if (created) {
                          if (created.email) {
                            toggleEmailInField(toEmailsInput, setToEmailsInput, created.email);
                          }
                          setNewSupName('');
                          setNewSupEmail('');
                          setNewSupContact('');
                          setIsAddSupplierOpen(false);
                        }
                      } finally {
                        setIsSavingSupplier(false);
                      }
                    }}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center rounded-full px-3.5 text-[11px] disabled:opacity-50"
                  >
                    Сохранить и подставить
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Кому (E-mail снабженца / дилера)
                </label>
                <input
                  type="text"
                  value={toEmailsInput}
                  onChange={(e) => setToEmailsInput(e.target.value)}
                  placeholder="anton@yandex.ru, sales@agromax.ru"
                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Копия (руководителю)
                </label>
                <input
                  type="text"
                  value={ccEmailsInput}
                  onChange={(e) => setCcEmailsInput(e.target.value)}
                  placeholder="director@company.ru"
                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                />
              </div>
            </div>

            {(orgMembers.some((m) => m.isActive && m.email) || orgSuppliers.some((s) => s.email)) && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Быстрая подстановка (нажмите на получателя или «+ Копия»):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {orgMembers
                    .filter((m) => m.isActive && m.email && m.userId !== currentUserId)
                    .map((m) => {
                      const mail = (m.email ?? '').trim().toLowerCase();
                      const inTo = toEmailsList.includes(mail);
                      const inCc = ccEmailsList.includes(mail);
                      const label = m.fullName || (m.loginId ? `@${m.loginId}` : mail);
                      const roleShort = ORG_ROLE_META[m.role]?.shortLabel;
                      return (
                        <div
                          key={m.userId}
                          className="inline-flex items-center overflow-hidden rounded-full border border-slate-900/[0.12] bg-white/85 text-[11px] dark:border-white/[0.12] dark:bg-white/[0.06]"
                        >
                          <button
                            type="button"
                            onClick={() => toggleEmailInField(toEmailsInput, setToEmailsInput, mail)}
                            className={`px-2.5 py-1 font-medium transition ${
                              inTo
                                ? 'bg-[#0062CC] text-white dark:bg-[#0A84FF]'
                                : 'text-[#1C1C1E] hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]'
                            }`}
                          >
                            {label}
                            {roleShort ? ` · ${roleShort}` : ''}
                          </button>
                          <button
                            type="button"
                            title="Добавить или убрать из копии"
                            onClick={() => toggleEmailInField(ccEmailsInput, setCcEmailsInput, mail)}
                            className={`border-l border-slate-900/[0.1] px-2 py-1 text-[10px] font-semibold transition dark:border-white/[0.1] ${
                              inCc
                                ? 'bg-[#34C759]/20 text-[#1B7A34] dark:text-[#30D158]'
                                : 'text-[#6E6E73] hover:bg-slate-100 dark:text-[#98989D] dark:hover:bg-white/[0.1]'
                            }`}
                          >
                            + Копия
                          </button>
                        </div>
                      );
                    })}

                  {orgSuppliers
                    .filter((s) => Boolean(s.email))
                    .map((s) => {
                      const mail = s.email.trim().toLowerCase();
                      const inTo = toEmailsList.includes(mail);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleEmailInField(toEmailsInput, setToEmailsInput, mail)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            inTo
                              ? 'border-[#0062CC] bg-[#0062CC] text-white dark:border-[#0A84FF] dark:bg-[#0A84FF]'
                              : 'border-slate-900/[0.12] bg-white/85 text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#F5F5F7]'
                          }`}
                        >
                          <Store className="h-3 w-3 opacity-75" />
                          <span>{s.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Для личного режима сохраняем выбор контакта обращения */}
            {!request.orgId && (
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
            )}

            {/* Быстрое добавление контакта для личного режима */}
            {!request.orgId && isAddContactOpen && (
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

          {/* Тема письма + тег для обратной привязки счёта */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                Тема письма
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  <input
                    type="checkbox"
                    checked={includeRequestTag}
                    onChange={(e) => setIncludeRequestTag(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                  />
                  <span>Добавить [{request.id}] в тему</span>
                </label>
                <button
                  type="button"
                  onClick={() => onCopyText(finalSubject, 'Тема письма')}
                  className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                >
                  <Copy className="h-3 w-3" />
                  <span>Копировать тему</span>
                </button>
              </div>
            </div>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-xl border border-black/[0.08] bg-white/90 px-3 py-2 text-xs font-medium text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
            />
          </div>

          {/* Вложения к письму */}
          <div className="ios-card rounded-2xl p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                <Paperclip className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                <span>Вложения к письму</span>
              </div>
              {onExportExcel && (
                <button
                  type="button"
                  onClick={() => onExportExcel(request)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#248A3D] hover:underline dark:text-[#30D158]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Скачать Excel на компьютер</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-900/[0.1] bg-white px-3 py-1 text-[11px] font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                <input
                  type="checkbox"
                  checked={attachExcel}
                  onChange={(e) => setAttachExcel(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                />
                <span>Excel-файл ({request.excelFileName || `${request.id}.xlsx`})</span>
              </label>
              {requestInvoices.map((inv, idx) => (
                <label
                  key={inv.id}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-900/[0.1] bg-white px-3 py-1 text-[11px] font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                >
                  <input
                    type="checkbox"
                    checked={selectedInvoiceIds.includes(inv.id)}
                    onChange={(e) => {
                      setSelectedInvoiceIds((prev) =>
                        e.target.checked
                          ? [...prev, inv.id]
                          : prev.filter((id) => id !== inv.id)
                      );
                    }}
                    className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                  />
                  <span>
                    Счёт #{idx + 1}
                    {inv.number ? ` № ${inv.number}` : ''}
                  </span>
                </label>
              ))}
            </div>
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

            {/* Вторая строка: задача для ИИ (свёрнута, если Алиса не подключена) */}
            {!hasAliceReady && !showAiSection ? (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => setShowAiSection(true)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                  <span>Улучшить текст с Алисой AI (по желанию)</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="text-[11px] font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                >
                  Подключить ключ
                </button>
              </div>
            ) : (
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
            )}

            {sendError && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 py-2 text-xs text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
                <div className="flex min-w-0 items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{sendError}</span>
                </div>
                {onOpenMailSettings && (
                  <button
                    type="button"
                    onClick={onOpenMailSettings}
                    className="ios-pill-btn inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/30 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#D70015] hover:bg-white dark:border-[#FF453A]/40 dark:bg-black/25 dark:text-[#FF6961]"
                  >
                    <Settings className="h-3 w-3" />
                    <span>Настройки почты</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="safe-bottom flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.1] px-5 pt-3.5 dark:border-white/[0.09]">
          <button
            type="button"
            onClick={onClose}
            className="ios-pill-btn inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <span>Закрыть</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onCopyText(body, 'Текст письма')}
              className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Копировать</span>
            </button>

            <button
              type="button"
              onClick={handleOpenInYandexCompose}
              className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3.5 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Открыть в Яндекс.Почте</span>
            </button>

            <button
              type="button"
              disabled={isSendingSmtp}
              onClick={() => void handleSendViaYandexAuto()}
              title={
                hasMailAutoReady
                  ? 'Отправить письмо с вложениями прямо через Яндекс.Почту'
                  : 'Настроить автоотправку через Яндекс.Почту'
              }
              className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs transition active:scale-[0.98] disabled:opacity-50"
            >
              {isSendingSmtp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>
                {isSendingSmtp
                  ? 'Отправляем…'
                  : hasMailAutoReady
                    ? 'Отправить с вложением'
                    : 'Настроить автоотправку'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
