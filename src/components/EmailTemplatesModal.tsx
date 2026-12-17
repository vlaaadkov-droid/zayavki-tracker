import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Store,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getPublicMemberRoleShortLabel } from '../constants/organization';
import { CustomSelect } from './CustomSelect';
import {
  hasAliceConfig,
  improveEmailDraft,
} from '../services/aiEmailService';
import { downloadStorageFileAsBase64 } from '../services/invoiceFileStore';
import { extractInvoiceNumber } from '../services/invoiceParser';
import {
  appendEmailSignature,
  buildEmailDraftKey,
  buildYandexComposeUrl,
  clearEmailDraft,
  ensureRequestTagInSubject,
  getEmailDraft,
  getEmailSignature,
  getYandexMailConfig,
  hasYandexMailAutoConfig,
  logRequestEmail,
  saveEmailDraft,
  saveYandexMailConfig,
  searchEmailSuggestions,
  sendYandexSmtpEmail,
  type EmailAttachmentPayload,
  type EmailSuggestionItem,
  type KnownEmailEntry,
} from '../services/mailService';
import type {
  ContactRolePreset,
  EmailContact,
  OrganizationMember,
  OrganizationSupplier,
  OrgRole,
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
  replaceLeadingSalutation,
  resolveGreetingForOrgRecipients,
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
  primarySupplierId?: string | null;
  orgSupplyEmail?: string | null;
  knownEmails?: KnownEmailEntry[];
  onRememberEmails?: (items: Array<string | { email: string; label?: string }>) => void;
  currentUserId?: string | null;
  currentUserEmail?: string | null;
  currentUserRole?: OrgRole | null;
  emailSignature?: string;
  initialTemplateId?: string | null;
  onSaveEmailSignature?: (signature: string) => Promise<void>;
  onEmailSentSuccess?: (payload: {
    request: ProcurementRequest;
    templateId: string;
    recipientGroup: EmailRecipient;
    toEmails: string[];
    ccEmails: string[];
    deliveryMode: 'smtp_auto' | 'yandex_compose';
  }) => Promise<void> | void;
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
  { value: 'supply', label: 'Поставщикам / доставка' },
  { value: 'director', label: 'Согласование' },
  { value: 'other', label: 'Общий участник' },
];

function rolePresetToRecipient(role: ContactRolePreset): EmailRecipient {
  if (role === 'director') return 'director';
  if (role === 'supply') return 'anton';
  return 'other';
}

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmailToken(raw: string): string {
  return raw.trim().toLowerCase();
}

function splitEmailTokens(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\s\n]+/)
        .map(normalizeEmailToken)
        .filter((e) => VALID_EMAIL_RE.test(e))
    )
  );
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
  primarySupplierId = null,
  orgSupplyEmail = null,
  knownEmails = [],
  onRememberEmails,
  currentUserId = null,
  currentUserEmail = null,
  currentUserRole = null,
  emailSignature,
  initialTemplateId = null,
  onSaveEmailSignature,
  onEmailSentSuccess,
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

  const [toEmails, setToEmails] = useState<string[]>([]);
  const [ccEmails, setCcEmails] = useState<string[]>([]);
  const [toDraftInput, setToDraftInput] = useState('');
  const [ccDraftInput, setCcDraftInput] = useState('');
  const [activeSuggestField, setActiveSuggestField] = useState<'to' | 'cc' | null>(null);
  const [activeSuggestIndex, setActiveSuggestIndex] = useState(0);
  const [recipientInputError, setRecipientInputError] = useState<string | null>(null);

  const [includeRequestTag, setIncludeRequestTag] = useState(true);
  const [attachExcel, setAttachExcel] = useState(true);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [isSendingSmtp, setIsSendingSmtp] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [includeSignature, setIncludeSignature] = useState(() =>
    Boolean((emailSignature ?? getEmailSignature()).trim())
  );
  const [isEditingSignature, setIsEditingSignature] = useState(false);
  const [signatureDraft, setSignatureDraft] = useState(() => emailSignature ?? getEmailSignature());
  const [isSavingSignature, setIsSavingSignature] = useState(false);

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
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [isManualToOpen, setIsManualToOpen] = useState(false);
  const [bccSelf, setBccSelf] = useState(() => Boolean(getYandexMailConfig().bccSelf));

  const isBodyManuallyEditedRef = useRef(false);
  const hydratedDraftKeyRef = useRef<string | null>(null);
  const isDraftDirtyRef = useRef(false);
  const isImproving = activeImproveMode !== null;

  const resolveOrgDefaultsForScenario = (
    targetReq: ProcurementRequest,
    rec: EmailRecipient,
    templateIdOverride?: string
  ): { to: string[]; cc: string[] } => {
    const activeMembers = orgMembers.filter((m) => m.isActive && Boolean(m.email));

    if (templateIdOverride === 'director_approved') {
      const creatorMember = targetReq.ownerId
        ? activeMembers.find(
            (m) => m.userId === targetReq.ownerId && m.userId !== currentUserId
          )
        : undefined;
      const buyerMemberForApproved =
        (targetReq.assignedBuyerId
          ? activeMembers.find(
              (m) => m.userId === targetReq.assignedBuyerId && m.userId !== currentUserId
            )
          : undefined) ??
        activeMembers.find((m) => m.userId !== currentUserId && m.role === 'buyer') ??
        orgMembers.find((m) => m.isActive && m.role === 'buyer' && Boolean(m.email));

      const toList = Array.from(
        new Set(
          [
            normalizeEmailToken(creatorMember?.email ?? ''),
            normalizeEmailToken(buyerMemberForApproved?.email ?? ''),
          ].filter(Boolean)
        )
      );
      return { to: toList, cc: [] };
    }

    const directorMember =
      activeMembers.find((m) => m.userId !== currentUserId && m.role === 'director') ??
      activeMembers.find((m) => m.userId !== currentUserId && m.role === 'admin') ??
      orgMembers.find((m) => m.isActive && m.role === 'director' && Boolean(m.email));

    const assignedBuyer = targetReq.assignedBuyerId
      ? activeMembers.find(
          (m) => m.userId === targetReq.assignedBuyerId && m.userId !== currentUserId
        )
      : undefined;
    const buyerMember =
      assignedBuyer ??
      activeMembers.find((m) => m.userId !== currentUserId && m.role === 'buyer') ??
      orgMembers.find((m) => m.isActive && m.role === 'buyer' && Boolean(m.email));

    const dirEmail = normalizeEmailToken(directorMember?.email ?? '');
    const buyerEmail = normalizeEmailToken(buyerMember?.email ?? '');

    if (rec === 'director') {
      return {
        to: dirEmail ? [dirEmail] : [],
        cc: [],
      };
    }
    if (rec === 'anton') {
      const primarySupplier = primarySupplierId
        ? orgSuppliers.find((s) => s.id === primarySupplierId && Boolean(s.email))
        : undefined;
      const fallbackSupplyEmail =
        buyerEmail ||
        normalizeEmailToken(primarySupplier?.email ?? '') ||
        normalizeEmailToken(orgSupplyEmail ?? '');
      return {
        to: fallbackSupplyEmail ? [fallbackSupplyEmail] : [],
        cc: dirEmail && dirEmail !== fallbackSupplyEmail ? [dirEmail] : [],
      };
    }
    return { to: [], cc: [] };
  };

  const applyDefaultDraft = (
    targetReq: ProcurementRequest,
    templateIdOverride?: string | null
  ) => {
    const list = getContactsList(prefs);
    const hasInvoices = (targetReq.invoices?.length ?? 0) > 0;
    const shouldBuyerSendForApproval =
      Boolean(targetReq.orgId) &&
      currentUserRole === 'buyer' &&
      hasInvoices &&
      targetReq.status !== 'completed' &&
      targetReq.status !== 'rejected';

    const overrideTpl = templateIdOverride
      ? EMAIL_TEMPLATES.find((t) => t.id === templateIdOverride)
      : undefined;

    const defaultRec: EmailRecipient = overrideTpl
      ? overrideTpl.recipient
      : shouldBuyerSendForApproval
        ? 'director'
        : getDefaultRecipientForStatus(targetReq.status);
    const defaultTplId = overrideTpl
      ? overrideTpl.id
      : shouldBuyerSendForApproval && targetReq.status !== 'waiting_approval'
        ? 'director_approval'
        : currentUserRole === 'director' && targetReq.status === 'waiting_approval'
          ? 'director_approved'
          : getDefaultTemplateIdForRequest(targetReq, prefs);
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

    isBodyManuallyEditedRef.current = false;
    setPrimaryContactId(defaultPrimary?.id ?? '');
    setAdditionalContactIds([]);
    setRecipient(tpl.recipient);
    setSelectedId(tpl.id);
    setSubject(tpl.buildSubject(targetReq));

    let nextTo: string[] = [];
    let nextCc: string[] = [];
    let orgGreeting: string | undefined;

    if (targetReq.orgId) {
      const defaults = resolveOrgDefaultsForScenario(targetReq, tpl.recipient, tpl.id);
      nextTo = defaults.to;
      nextCc = defaults.cc;
      orgGreeting = resolveGreetingForOrgRecipients({
        toEmails: nextTo,
        orgMembers,
        orgSuppliers,
        recipientGroup: tpl.recipient,
        currentUserId,
      });
    } else {
      const toSingle = normalizeEmailToken(defaultPrimary?.email ?? '');
      nextTo = toSingle ? [toSingle] : [];
      const directorFallback = list.find((c) => c.rolePreset === 'director' && Boolean(c.email));
      const ccSingle = normalizeEmailToken(directorFallback?.email ?? '');
      nextCc = defaultRec === 'director' || !ccSingle || ccSingle === toSingle ? [] : [ccSingle];
    }

    setToEmails(nextTo);
    setCcEmails(nextCc);
    setToDraftInput('');
    setCcDraftInput('');
    setActiveSuggestField(null);
    setActiveSuggestIndex(0);
    setRecipientInputError(null);

    setBody(
      buildEmailBodyWithContacts(tpl, targetReq, {
        primaryContact: defaultPrimary,
        additionalContacts: [],
        prefs,
        ...(targetReq.orgId ? { greetingOverride: orgGreeting ?? '' } : {}),
      })
    );

    const activeSig = (emailSignature ?? getEmailSignature()).trim();
    setSignatureDraft(activeSig);
    setIncludeSignature(Boolean(activeSig));
    setIncludeRequestTag(true);
    setAttachExcel(true);
    setSelectedInvoiceIds(
      targetReq.status === 'waiting_approval' || tpl.recipient === 'director'
        ? (targetReq.invoices ?? []).map((inv) => inv.id)
        : []
    );
    setPreviousBody(null);
  };

  useEffect(() => {
    if (!isOpen || !request) {
      hydratedDraftKeyRef.current = null;
      isDraftDirtyRef.current = false;
      return;
    }

    const draftKey = buildEmailDraftKey(request);
    const saved = getEmailDraft(draftKey);
    const activeSig = (emailSignature ?? getEmailSignature()).trim();

    if (saved && (!initialTemplateId || saved.selectedId === initialTemplateId)) {
      const validInvoiceIds = new Set((request.invoices ?? []).map((inv) => inv.id));
      const list = getContactsList(prefs);
      setPrimaryContactId(saved.primaryContactId || list[0]?.id || '');
      setAdditionalContactIds(saved.additionalContactIds);
      setRecipient(saved.recipient);
      setSelectedId(saved.selectedId);
      setSubject(saved.subject);
      setBody(saved.body);
      isBodyManuallyEditedRef.current = Boolean(saved.isBodyManuallyEdited);
      setToEmails(saved.toEmails);
      setCcEmails(saved.ccEmails);
      setToDraftInput(saved.toDraftInput);
      setCcDraftInput(saved.ccDraftInput);
      setRecipientInputError(null);
      setIncludeRequestTag(saved.includeRequestTag);
      setAttachExcel(saved.attachExcel);
      setSelectedInvoiceIds(saved.selectedInvoiceIds.filter((id) => validInvoiceIds.has(id)));
      setSignatureDraft(activeSig);
      setIncludeSignature(Boolean(activeSig) && saved.includeSignature);
      setPreviousBody(null);
      isDraftDirtyRef.current = true;
      setHasSavedDraft(true);
    } else {
      applyDefaultDraft(request, initialTemplateId);
      isDraftDirtyRef.current = false;
      setHasSavedDraft(false);
    }

    hydratedDraftKeyRef.current = draftKey;
    setActiveSuggestField(null);
    setActiveSuggestIndex(0);
    setIsEditingSignature(false);
    setIsAddContactOpen(false);
    setContactFormError(null);
    setCustomInstruction('');
    setAiError(null);
    setShowAiSection(false);
    setSendError(null);
    setIsAddSupplierOpen(false);
    setNewSupName('');
    setNewSupEmail('');
    setNewSupContact('');
  }, [isOpen, request, initialTemplateId]);

  useEffect(() => {
    if (!isOpen || !request) return;
    const draftKey = buildEmailDraftKey(request);
    if (hydratedDraftKeyRef.current !== draftKey || !isDraftDirtyRef.current) return;

    saveEmailDraft(draftKey, {
      toEmails,
      ccEmails,
      toDraftInput,
      ccDraftInput,
      recipient,
      selectedId,
      subject,
      body,
      isBodyManuallyEdited: isBodyManuallyEditedRef.current,
      includeRequestTag,
      attachExcel,
      selectedInvoiceIds,
      includeSignature,
      primaryContactId,
      additionalContactIds,
      updatedAt: new Date().toISOString(),
    });
    setHasSavedDraft(true);
  }, [
    isOpen,
    request,
    toEmails,
    ccEmails,
    toDraftInput,
    ccDraftInput,
    recipient,
    selectedId,
    subject,
    body,
    includeRequestTag,
    attachExcel,
    selectedInvoiceIds,
    includeSignature,
    primaryContactId,
    additionalContactIds,
  ]);

  useEffect(() => {
    if (aiKeyVersion > 0 && hasAliceConfig()) {
      setAiError(null);
    }
  }, [aiKeyVersion]);

  useEffect(() => {
    if (!isOpen) return;
    setBccSelf(Boolean(getYandexMailConfig().bccSelf));
    setIsManualToOpen(false);
  }, [isOpen, request?.id]);

  const toSelectOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    const seen = new Set<string>();

    const buyerMembers = orgMembers.filter(
      (m) => m.isActive && m.role === 'buyer' && m.userId !== currentUserId && Boolean(m.email)
    );
    for (const m of buyerMembers) {
      const mail = normalizeEmailToken(m.email ?? '');
      if (!mail || seen.has(mail)) continue;
      seen.add(mail);
      const name = m.fullName || (m.loginId ? `@${m.loginId}` : mail);
      opts.push({ value: mail, label: `${name} · Поставщик` });
    }

    const sortedSuppliers = [...orgSuppliers]
      .filter((s) => Boolean(normalizeEmailToken(s.email)))
      .sort((a, b) => {
        if (a.id === primarySupplierId) return -1;
        if (b.id === primarySupplierId) return 1;
        return a.name.localeCompare(b.name, 'ru');
      });
    for (const s of sortedSuppliers) {
      const mail = normalizeEmailToken(s.email);
      if (!mail || seen.has(mail)) continue;
      seen.add(mail);
      opts.push({
        value: mail,
        label: s.id === primarySupplierId ? `★ ${s.name} (${mail})` : `${s.name} (${mail})`,
      });
    }

    const otherMembers = orgMembers.filter(
      (m) => m.isActive && m.role !== 'buyer' && m.userId !== currentUserId && Boolean(m.email)
    );
    for (const m of otherMembers) {
      const mail = normalizeEmailToken(m.email ?? '');
      if (!mail || seen.has(mail)) continue;
      seen.add(mail);
      const name = m.fullName || (m.loginId ? `@${m.loginId}` : mail);
      const roleShort = getPublicMemberRoleShortLabel(m.role, m.position);
      opts.push({ value: mail, label: roleShort ? `${name} · ${roleShort}` : name });
    }

    for (const mail of toEmails) {
      if (mail && !seen.has(mail)) {
        seen.add(mail);
        opts.push({ value: mail, label: mail });
      }
    }

    opts.push({ value: '__manual__', label: 'Ввести email вручную…' });
    return opts;
  }, [currentUserId, orgMembers, orgSuppliers, primarySupplierId, toEmails]);

  useEffect(() => {
    if (!isOpen || !request) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeSuggestField !== null) {
          e.stopPropagation();
          setActiveSuggestField(null);
          return;
        }
        e.stopPropagation();
        handleCloseWithDraftSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [activeSuggestField, isOpen, request]);

  if (!isOpen || !request) return null;

  const isBankAccountNum = (val?: string) => Boolean(val && /^\d{16,24}$/.test(val.trim()));
  const sanitizedInvoices = (request.invoices ?? []).map((inv) => {
    if (!isBankAccountNum(inv.number)) return inv;
    const fromFile = inv.fileName ? extractInvoiceNumber('', inv.fileName) : undefined;
    return { ...inv, number: fromFile || '' };
  });
  const sanitizedInvoiceNumber = isBankAccountNum(request.invoiceNumber)
    ? sanitizedInvoices.map((i) => i.number.trim()).find(Boolean) ||
      (request.excelFileName ? extractInvoiceNumber('', request.excelFileName) : undefined) ||
      undefined
    : request.invoiceNumber;
  const sanitizedRequest: ProcurementRequest = {
    ...request,
    invoices: sanitizedInvoices,
    invoiceNumber: sanitizedInvoiceNumber,
  };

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
  const effectiveSignature = (emailSignature ?? getEmailSignature()).trim();
  const finalSubject = includeRequestTag
    ? ensureRequestTagInSubject(subject, request.id)
    : subject.trim();

  const buildDraftFor = (
    tpl: (typeof EMAIL_TEMPLATES)[number],
    nextPrimary: EmailContact | undefined,
    nextAdditional: EmailContact[],
    nextPrefs: WorkspacePreferences,
    nextToEmails: string[],
    nextRecipientGroup: EmailRecipient
  ) => {
    const orgGreeting = request.orgId
      ? resolveGreetingForOrgRecipients({
          toEmails: nextToEmails,
          orgMembers,
          orgSuppliers,
          recipientGroup: nextRecipientGroup,
          currentUserId,
        })
      : undefined;

    return buildEmailBodyWithContacts(tpl, request, {
      primaryContact: nextPrimary,
      additionalContacts: nextAdditional,
      prefs: nextPrefs,
      ...(request.orgId ? { greetingOverride: orgGreeting ?? '' } : {}),
    });
  };

  const syncGreetingOnToChange = (nextTo: string[]) => {
    if (!request.orgId) return;
    const nextGreeting = resolveGreetingForOrgRecipients({
      toEmails: nextTo,
      orgMembers,
      orgSuppliers,
      recipientGroup: recipient,
      currentUserId,
    });
    if (!isBodyManuallyEditedRef.current && currentTemplate) {
      setBody(
        buildEmailBodyWithContacts(currentTemplate, request, {
          primaryContact,
          additionalContacts,
          prefs,
          greetingOverride: nextGreeting,
        })
      );
      setPreviousBody(null);
    } else {
      setBody((prev) => replaceLeadingSalutation(prev, nextGreeting));
    }
  };

  const updateToEmails = (updater: (prev: string[]) => string[]) => {
    isDraftDirtyRef.current = true;
    const next = Array.from(new Set(updater(toEmails).map(normalizeEmailToken).filter(Boolean)));
    setToEmails(next);
    setRecipientInputError(null);
    syncGreetingOnToChange(next);
  };

  const updateCcEmails = (updater: (prev: string[]) => string[]) => {
    isDraftDirtyRef.current = true;
    const next = Array.from(new Set(updater(ccEmails).map(normalizeEmailToken).filter(Boolean)));
    setCcEmails(next);
    setRecipientInputError(null);
  };

  const commitEmailDraft = (
    target: 'to' | 'cc',
    rawDraft: string,
    clearDraft: () => void
  ): boolean => {
    const trimmed = rawDraft.trim();
    if (!trimmed) return true;
    const valid = splitEmailTokens(trimmed);
    if (valid.length === 0) {
      setRecipientInputError('Введите корректный e-mail (например: name@company.ru)');
      return false;
    }
    if (target === 'to') {
      updateToEmails((prev) => [...prev, ...valid]);
    } else {
      updateCcEmails((prev) => [...prev, ...valid]);
    }
    onRememberEmails?.(valid);
    clearDraft();
    setRecipientInputError(null);
    return true;
  };

  const toSuggestions = searchEmailSuggestions({
    query: toDraftInput,
    excludeEmails: [
      ...toEmails,
      'vlaaadkov@gmail.com',
      'redveks@yandex.ru',
      'koveshnikovaelena95@yandex.ru',
    ],
    orgMembers,
    orgSuppliers,
    personalContacts: contacts,
    knownEmails,
    limit: 7,
  });

  const ccSuggestions = searchEmailSuggestions({
    query: ccDraftInput,
    excludeEmails: [
      ...ccEmails,
      'vlaaadkov@gmail.com',
      'redveks@yandex.ru',
      'koveshnikovaelena95@yandex.ru',
    ],
    orgMembers,
    orgSuppliers,
    personalContacts: contacts,
    knownEmails,
    limit: 7,
  });

  const handleSelectEmailSuggestion = (
    target: 'to' | 'cc',
    item: EmailSuggestionItem
  ) => {
    if (target === 'to') {
      updateToEmails((prev) => [...prev, item.email]);
      setToDraftInput('');
    } else {
      updateCcEmails((prev) => [...prev, item.email]);
      setCcDraftInput('');
    }
    onRememberEmails?.([{ email: item.email, label: item.label }]);
    setActiveSuggestField(null);
    setActiveSuggestIndex(0);
    setRecipientInputError(null);
  };

  const getSuggestionSourceBadge = (source: EmailSuggestionItem['source']): string => {
    if (source === 'member') return 'Коллега';
    if (source === 'supplier') return 'Поставщик';
    if (source === 'contact') return 'Контакт';
    return 'База';
  };

  const resolveRecipientChipLabel = (email: string): string => {
    const member = orgMembers.find(
      (m) => m.isActive && normalizeEmailToken(m.email ?? '') === email
    );
    if (member) {
      const name = member.fullName || (member.loginId ? `@${member.loginId}` : '');
      return name ? `${name} · ${email}` : email;
    }
    const supplier = orgSuppliers.find((s) => normalizeEmailToken(s.email) === email);
    if (supplier) {
      return `${supplier.name} · ${email}`;
    }
    return email;
  };

  const collectFinalBody = () =>
    includeSignature && effectiveSignature
      ? appendEmailSignature(body, effectiveSignature)
      : body;

  const collectMergedSendLists = (): { finalTo: string[]; finalCc: string[] } => {
    const extraTo = splitEmailTokens(toDraftInput);
    const extraCc = splitEmailTokens(ccDraftInput);
    const finalTo = Array.from(new Set([...toEmails, ...extraTo]));
    const finalCc = Array.from(new Set([...ccEmails, ...extraCc]));
    return { finalTo, finalCc };
  };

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
    const { finalTo, finalCc } = collectMergedSendLists();
    if (toDraftInput.trim() && splitEmailTokens(toDraftInput).length === 0) {
      setRecipientInputError('Проверьте адрес в поле «Кому» перед отправкой');
      return;
    }
    if (ccDraftInput.trim() && splitEmailTokens(ccDraftInput).length === 0) {
      setRecipientInputError('Проверьте адрес в поле «Копия» перед отправкой');
      return;
    }
    if (finalTo.length === 0) {
      setSendError('Укажите хотя бы один e-mail получателя в поле «Кому»');
      return;
    }

    setToEmails(finalTo);
    setCcEmails(finalCc);
    setToDraftInput('');
    setCcDraftInput('');
    const composedBody = collectFinalBody();

    setIsSendingSmtp(true);
    try {
      const attachments: EmailAttachmentPayload[] = [];
      if (attachExcel) {
        const { buildRequestExcelBase64 } = await import('../services/excelExporter');
        attachments.push(buildRequestExcelBase64(request));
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
      const sendResult = await sendYandexSmtpEmail({
        to: finalTo,
        cc: finalCc,
        subject: finalSubject,
        text: composedBody,
        senderName: senderMember?.fullName || '',
        attachments,
        config: {
          ...yandexMailConfig,
          bccSelf,
        },
      });

      const ownerId = request.ownerId || currentUserId;
      if (ownerId) {
        await logRequestEmail({
          requestOwnerId: ownerId,
          requestId: request.id,
          toEmails: finalTo,
          ccEmails: finalCc,
          subject: finalSubject,
          body: composedBody,
          attachments: attachments.map((a) => a.filename),
          deliveryMode: 'smtp_auto',
          senderEmail: yandexMailConfig.address || currentUserEmail || '',
        }).catch(() => {});
        onEmailLogged?.();
      }

      onNotify?.(
        sendResult.savedToSent
          ? `Письмо отправлено (${finalTo.join(', ')}) и сохранено в «Отправленные»`
          : sendResult.sentFolderError
            ? `Письмо отправлено (${finalTo.join(', ')}), но не сохранено в «Отправленные»: ${sendResult.sentFolderError}`
            : `Письмо отправлено (${finalTo.join(', ')})`,
        'success'
      );
      onRememberEmails?.([...finalTo, ...finalCc]);
      await onEmailSentSuccess?.({
        request,
        templateId: selectedId,
        recipientGroup: recipient,
        toEmails: finalTo,
        ccEmails: finalCc,
        deliveryMode: 'smtp_auto',
      });
      clearEmailDraft(buildEmailDraftKey(request));
      isDraftDirtyRef.current = false;
      setHasSavedDraft(false);
      onClose();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Не удалось отправить письмо');
    } finally {
      setIsSendingSmtp(false);
    }
  };

  const handleOpenInYandexCompose = () => {
    const { finalTo, finalCc } = collectMergedSendLists();
    const composedBody = collectFinalBody();
    const composeUrl = buildYandexComposeUrl({
      to: finalTo,
      cc: finalCc,
      subject: finalSubject,
      body: composedBody,
    });
    window.open(composeUrl, '_blank', 'noopener,noreferrer');
    onRememberEmails?.([...finalTo, ...finalCc]);

    const ownerId = request.ownerId || currentUserId;
    if (ownerId) {
      void logRequestEmail({
        requestOwnerId: ownerId,
        requestId: request.id,
        toEmails: finalTo,
        ccEmails: finalCc,
        subject: finalSubject,
        body: composedBody,
        attachments: collectAttachmentNames(),
        deliveryMode: 'yandex_compose',
        senderEmail: yandexMailConfig.address || currentUserEmail || '',
      })
        .then(() => onEmailLogged?.())
        .catch(() => {});
    }
    onNotify?.('Открыта форма письма в Яндекс.Почте (не забудьте приложить Excel)', 'info');
    void onEmailSentSuccess?.({
      request,
      templateId: selectedId,
      recipientGroup: recipient,
      toEmails: finalTo,
      ccEmails: finalCc,
      deliveryMode: 'yandex_compose',
    });
  };

  const rebuildDraft = (
    tpl: (typeof EMAIL_TEMPLATES)[number],
    nextPrimary: EmailContact | undefined,
    nextAdditional: EmailContact[],
    nextPrefs = prefs,
    nextToEmails = toEmails,
    nextRec = recipient
  ) => {
    isBodyManuallyEditedRef.current = false;
    setSubject(tpl.buildSubject(sanitizedRequest));
    setBody(buildDraftFor(tpl, nextPrimary, nextAdditional, nextPrefs, nextToEmails, nextRec));
    setPreviousBody(null);
    setAiError(null);
  };

  const handleSelectTemplate = (tplId: string) => {
    const tpl = EMAIL_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    isDraftDirtyRef.current = true;
    setSelectedId(tpl.id);
    if (tpl.recipient === 'director' && selectedInvoiceIds.length === 0 && requestInvoices.length > 0) {
      setSelectedInvoiceIds(requestInvoices.map((inv) => inv.id));
    }
    let nextTo = toEmails;
    if (request.orgId && tpl.id === 'director_approved') {
      const def = resolveOrgDefaultsForScenario(request, 'director', 'director_approved');
      if (def.to.length > 0) {
        nextTo = def.to;
        setToEmails(def.to);
        setCcEmails([]);
      }
    }
    rebuildDraft(tpl, primaryContact, additionalContacts, prefs, nextTo, tpl.recipient);
  };

  const handleSelectPrimaryContact = (nextId: string) => {
    const nextPrimary = findContactById(contacts, nextId);
    if (!nextPrimary) return;
    isDraftDirtyRef.current = true;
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
    isDraftDirtyRef.current = true;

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
        (sanitizedRequest.invoices ?? [])
          .map((inv) => inv.number.trim())
          .filter(Boolean)
          .join(', ') || sanitizedRequest.invoiceNumber;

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
      isDraftDirtyRef.current = true;
      isBodyManuallyEditedRef.current = true;
      setBody(improved);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Не удалось улучшить текст');
    } finally {
      setActiveImproveMode(null);
    }
  };

  const handleCloseWithDraftSave = () => {
    const extraTo = splitEmailTokens(toDraftInput);
    const extraCc = splitEmailTokens(ccDraftInput);
    const mergedTo = extraTo.length > 0 ? Array.from(new Set([...toEmails, ...extraTo])) : toEmails;
    const mergedCc = extraCc.length > 0 ? Array.from(new Set([...ccEmails, ...extraCc])) : ccEmails;
    const cleanToDraft = extraTo.length > 0 ? '' : toDraftInput;
    const cleanCcDraft = extraCc.length > 0 ? '' : ccDraftInput;

    if (isDraftDirtyRef.current || extraTo.length > 0 || extraCc.length > 0) {
      saveEmailDraft(buildEmailDraftKey(request), {
        toEmails: mergedTo,
        ccEmails: mergedCc,
        toDraftInput: cleanToDraft,
        ccDraftInput: cleanCcDraft,
        recipient,
        selectedId,
        subject,
        body,
        isBodyManuallyEdited: isBodyManuallyEditedRef.current,
        includeRequestTag,
        attachExcel,
        selectedInvoiceIds,
        includeSignature,
        primaryContactId,
        additionalContactIds,
        updatedAt: new Date().toISOString(),
      });
    }
    onClose();
  };

  const handleResetSavedDraft = () => {
    clearEmailDraft(buildEmailDraftKey(request));
    applyDefaultDraft(request);
    isDraftDirtyRef.current = false;
    setHasSavedDraft(false);
    onNotify?.('Черновик письма сброшен к шаблону', 'info');
  };

  const toggleBccSelf = (nextChecked: boolean) => {
    setBccSelf(nextChecked);
    saveYandexMailConfig({ bccSelf: nextChecked });
  };

  const selectedToValue =
    isManualToOpen || toEmails.length === 0
      ? toEmails.length === 1 && !isManualToOpen
        ? toEmails[0]
        : '__manual__'
      : toEmails[0];

  const handleSelectToPreset = (val: string) => {
    if (val === '__manual__') {
      setIsManualToOpen(true);
      return;
    }
    setIsManualToOpen(false);
    updateToEmails(() => [val]);
    const supplier = orgSuppliers.find((s) => normalizeEmailToken(s.email) === val);
    if (supplier && supplier.id !== primarySupplierId && !isBodyManuallyEditedRef.current) {
      const kpTpl = EMAIL_TEMPLATES.find((t) => t.id === 'supplier_kp_request');
      if (kpTpl) {
        setRecipient(kpTpl.recipient);
        setSelectedId(kpTpl.id);
        rebuildDraft(kpTpl, primaryContact, additionalContacts, prefs, [val], kpTpl.recipient);
      }
    }
  };

  const templateSelectOptions = recipientTemplates.map((tpl) => ({
    value: tpl.id,
    label: tpl.title,
  }));

  const handleSelectRecipientGroup = (nextRec: EmailRecipient) => {
    isDraftDirtyRef.current = true;
    setRecipient(nextRec);
    const first = EMAIL_TEMPLATES.find((t) => t.recipient === nextRec);
    if (first) {
      handleSelectTemplate(first.id);
    }
  };

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseWithDraftSave();
      }}
      className="ios-modal-top fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet flex max-h-[100dvh] sm:max-h-[92dvh] w-full sm:max-w-[1040px] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-900/[0.12] px-5 py-3.5 sm:px-6 dark:border-white/[0.09]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Send className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Отправить письмо · {request.id}
            </h2>
            {hasSavedDraft && (
              <div className="inline-flex items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2 py-0.5 text-xs font-medium text-[#0062CC] dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]">
                <span>Черновик сохранён</span>
                <button
                  type="button"
                  onClick={handleResetSavedDraft}
                  title="Сбросить сохранённый черновик к шаблону по умолчанию"
                  className="ml-0.5 inline-flex items-center gap-0.5 rounded-full bg-white/80 px-1.5 py-0.5 text-xs font-semibold text-[#334155] hover:bg-white dark:hover:bg-black/45 dark:bg-black/25 dark:text-[#F5F5F7]"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>Сбросить</span>
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleCloseWithDraftSave}
            aria-label="Закрыть окно отправки письма"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.16] bg-white text-[#0F172A] shadow-xs hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Левая колонка (42%): Параметры отправки */}
            <div className="space-y-4 lg:col-span-5">
              <div className="text-xs font-bold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Параметры отправки
              </div>

              {/* Кому (Поставщик) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                    Кому (Поставщик)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {onAddSupplier && (
                      <button
                        type="button"
                        onClick={() => setIsAddSupplierOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 py-0.5 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                      >
                        <Store className="h-3 w-3" />
                        <span>{isAddSupplierOpen ? 'Скрыть' : '+ Поставщик'}</span>
                      </button>
                    )}
                    {!request.orgId && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddContactOpen((v) => !v);
                          setContactFormError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-0.5 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                      >
                        <UserPlus className="h-3 w-3" />
                        <span>{isAddContactOpen ? 'Скрыть' : '+ Контакт'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {request.orgId ? (
                  <CustomSelect<string>
                    variant="field"
                    value={selectedToValue}
                    ariaLabel="Кому (Поставщик)"
                    onChange={handleSelectToPreset}
                    options={toSelectOptions}
                  />
                ) : (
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

                {(isManualToOpen || !request.orgId || toEmails.length > 1 || toEmails.length === 0) && (
                  <div className="space-y-1.5 pt-0.5">
                    {toEmails.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {toEmails.map((mail) => (
                          <span
                            key={mail}
                            title={mail}
                            className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 py-0.5 text-xs font-medium text-[#0062CC] dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                          >
                            <span className="truncate">{resolveRecipientChipLabel(mail)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateToEmails((prev) => prev.filter((item) => item !== mail))
                              }
                              aria-label={`Убрать ${mail} из Кому`}
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="relative">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="email"
                          autoComplete="off"
                          spellCheck={false}
                          value={toDraftInput}
                          onFocus={() => {
                            setActiveSuggestField('to');
                            setActiveSuggestIndex(0);
                          }}
                          onChange={(e) => {
                            isDraftDirtyRef.current = true;
                            setToDraftInput(e.target.value);
                            setActiveSuggestField('to');
                            setActiveSuggestIndex(0);
                            if (recipientInputError) setRecipientInputError(null);
                          }}
                          onBlur={() => {
                            setActiveSuggestField((prev) => (prev === 'to' ? null : prev));
                            if (splitEmailTokens(toDraftInput).length > 0) {
                              commitEmailDraft('to', toDraftInput, () => setToDraftInput(''));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown' && toSuggestions.length > 0) {
                              e.preventDefault();
                              setActiveSuggestField('to');
                              setActiveSuggestIndex((prev) => (prev + 1) % toSuggestions.length);
                              return;
                            }
                            if (e.key === 'ArrowUp' && toSuggestions.length > 0) {
                              e.preventDefault();
                              setActiveSuggestField('to');
                              setActiveSuggestIndex(
                                (prev) => (prev - 1 + toSuggestions.length) % toSuggestions.length
                              );
                              return;
                            }
                            if (e.key === 'Escape' && activeSuggestField === 'to') {
                              e.preventDefault();
                              setActiveSuggestField(null);
                              return;
                            }
                            if (e.key === 'Enter' || e.key === ',') {
                              e.preventDefault();
                              const trimmed = toDraftInput.trim();
                              const highlighted =
                                activeSuggestField === 'to'
                                  ? toSuggestions[activeSuggestIndex] ?? toSuggestions[0]
                                  : undefined;
                              if (highlighted && trimmed && splitEmailTokens(trimmed).length === 0) {
                                handleSelectEmailSuggestion('to', highlighted);
                                return;
                              }
                              commitEmailDraft('to', toDraftInput, () => setToDraftInput(''));
                            }
                          }}
                          placeholder="Введите e-mail получателя..."
                          className="min-w-0 flex-1 rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            commitEmailDraft('to', toDraftInput, () => setToDraftInput(''))
                          }
                          aria-label="Добавить в Кому"
                          title="Добавить получателя"
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#0062CC]/30 bg-[#0062CC]/12 text-[#0062CC] transition hover:bg-[#0062CC]/20 dark:border-[#64D2FF]/30 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>

                      {activeSuggestField === 'to' && toSuggestions.length > 0 && (
                        <div
                          role="listbox"
                          aria-label="Подсказки адресов для поля Кому"
                          className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-slate-900/[0.18] bg-white p-1 shadow-xl dark:border-white/[0.14] dark:bg-[#1C1C1E]"
                        >
                          {toSuggestions.map((item, idx) => {
                            const isHighlighted = idx === activeSuggestIndex;
                            return (
                              <button
                                key={item.email}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectEmailSuggestion('to', item);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                                  isHighlighted
                                    ? 'bg-[#0062CC]/12 text-[#0062CC] dark:bg-[#0A84FF]/22 dark:text-[#64D2FF]'
                                    : 'text-[#0F172A] hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.08]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-semibold">
                                    {item.label !== item.email ? item.label : item.email}
                                  </div>
                                  <div className="truncate font-mono text-xs text-[#475569] dark:text-[#CBD5E1]">
                                    {item.email}
                                    {item.subtitle ? ` · ${item.subtitle}` : ''}
                                  </div>
                                </div>
                                <span className="shrink-0 rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-medium text-[#475569] dark:bg-white/[0.1] dark:text-[#D1D1D6]">
                                  {getSuggestionSourceBadge(item.source)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {isAddSupplierOpen && onAddSupplier && (
                  <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-3 space-y-2 dark:border-white/[0.1] dark:bg-white/[0.04]">
                    <div className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      Новый поставщик (сохранится в справочнике)
                    </div>
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={newSupName}
                        onChange={(e) => setNewSupName(e.target.value)}
                        placeholder="Название (напр. Агромакс)"
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                      <input
                        type="email"
                        value={newSupEmail}
                        onChange={(e) => setNewSupEmail(e.target.value)}
                        placeholder="E-mail"
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                      <input
                        type="text"
                        value={newSupContact}
                        onChange={(e) => setNewSupContact(e.target.value)}
                        placeholder="Контакт (необязательно)"
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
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
                                updateToEmails(() => [normalizeEmailToken(created.email)]);
                                setIsManualToOpen(false);
                                onRememberEmails?.([{ email: created.email, label: created.name }]);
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
                        className="ios-btn-blue inline-flex h-8 items-center justify-center rounded-full px-3.5 text-xs disabled:opacity-50"
                      >
                        Сохранить и подставить
                      </button>
                    </div>
                  </div>
                )}

                {!request.orgId && isAddContactOpen && (
                  <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-3 space-y-2.5 dark:border-white/[0.1] dark:bg-white/[0.04]">
                    <div className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      Новый участник
                    </div>

                    {contactFormError && (
                      <div className="text-xs text-[#D70015] dark:text-[#FF6961]">
                        {contactFormError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={newPosition}
                        onChange={(e) => setNewPosition(e.target.value)}
                        placeholder="Должность"
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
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
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                      <input
                        type="text"
                        value={newFirstName}
                        onChange={(e) => setNewFirstName(e.target.value)}
                        placeholder="Имя"
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                      <input
                        type="text"
                        value={newMiddleName}
                        onChange={(e) => setNewMiddleName(e.target.value)}
                        placeholder="Отчество"
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveInlineContact('copy')}
                        className="ios-pill-btn inline-flex h-8 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-3 text-xs font-medium text-[#1C1C1E] hover:bg-slate-100 dark:hover:bg-white/[0.14] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                      >
                        Добавить в письмо
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveInlineContact('primary')}
                        className="ios-btn-blue inline-flex h-8 items-center justify-center rounded-full px-3.5 text-xs"
                      >
                        Сделать получателем
                      </button>
                    </div>
                  </div>
                )}

                {recipientInputError && (
                  <div className="text-xs font-medium text-[#D70015] dark:text-[#FF6961]">
                    {recipientInputError}
                  </div>
                )}
              </div>

              {/* Копия (CC) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                  Копия (необязательно)
                </label>
                {ccEmails.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {ccEmails.map((mail) => (
                      <span
                        key={mail}
                        title={mail}
                        className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#34C759]/30 bg-[#34C759]/12 px-2.5 py-0.5 text-xs font-medium text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/18 dark:text-[#30D158]"
                      >
                        <span className="truncate">{resolveRecipientChipLabel(mail)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCcEmails((prev) => prev.filter((item) => item !== mail))
                          }
                          aria-label={`Убрать ${mail} из Копии`}
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="relative">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      inputMode="email"
                      autoComplete="off"
                      spellCheck={false}
                      value={ccDraftInput}
                      onFocus={() => {
                        setActiveSuggestField('cc');
                        setActiveSuggestIndex(0);
                      }}
                      onChange={(e) => {
                        isDraftDirtyRef.current = true;
                        setCcDraftInput(e.target.value);
                        setActiveSuggestField('cc');
                        setActiveSuggestIndex(0);
                        if (recipientInputError) setRecipientInputError(null);
                      }}
                      onBlur={() => {
                        setActiveSuggestField((prev) => (prev === 'cc' ? null : prev));
                        if (splitEmailTokens(ccDraftInput).length > 0) {
                          commitEmailDraft('cc', ccDraftInput, () => setCcDraftInput(''));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown' && ccSuggestions.length > 0) {
                          e.preventDefault();
                          setActiveSuggestField('cc');
                          setActiveSuggestIndex((prev) => (prev + 1) % ccSuggestions.length);
                          return;
                        }
                        if (e.key === 'ArrowUp' && ccSuggestions.length > 0) {
                          e.preventDefault();
                          setActiveSuggestField('cc');
                          setActiveSuggestIndex(
                            (prev) => (prev - 1 + ccSuggestions.length) % ccSuggestions.length
                          );
                          return;
                        }
                        if (e.key === 'Escape' && activeSuggestField === 'cc') {
                          e.preventDefault();
                          setActiveSuggestField(null);
                          return;
                        }
                        if (e.key === 'Enter' || e.key === ',') {
                          e.preventDefault();
                          const trimmed = ccDraftInput.trim();
                          const highlighted =
                            activeSuggestField === 'cc'
                              ? ccSuggestions[activeSuggestIndex] ?? ccSuggestions[0]
                              : undefined;
                          if (highlighted && trimmed && splitEmailTokens(trimmed).length === 0) {
                            handleSelectEmailSuggestion('cc', highlighted);
                            return;
                          }
                          commitEmailDraft('cc', ccDraftInput, () => setCcDraftInput(''));
                        }
                      }}
                      placeholder="Введите e-mail или имя в копию..."
                      className="min-w-0 flex-1 rounded-xl border border-slate-900/[0.2] bg-white px-3 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        commitEmailDraft('cc', ccDraftInput, () => setCcDraftInput(''))
                      }
                      aria-label="Добавить в Копия"
                      title="Добавить в копию"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#34C759]/35 bg-[#34C759]/12 text-[#1B7A34] transition hover:bg-[#34C759]/20 dark:border-[#30D158]/35 dark:bg-[#30D158]/18 dark:text-[#30D158]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {activeSuggestField === 'cc' && ccSuggestions.length > 0 && (
                    <div
                      role="listbox"
                      aria-label="Подсказки адресов для поля Копия"
                      className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-slate-900/[0.18] bg-white p-1 shadow-xl dark:border-white/[0.14] dark:bg-[#1C1C1E]"
                    >
                      {ccSuggestions.map((item, idx) => {
                        const isHighlighted = idx === activeSuggestIndex;
                        return (
                          <button
                            key={item.email}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectEmailSuggestion('cc', item);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                              isHighlighted
                                ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                                : 'text-[#0F172A] hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.08]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {item.label !== item.email ? item.label : item.email}
                              </div>
                              <div className="truncate font-mono text-xs text-[#475569] dark:text-[#CBD5E1]">
                                {item.email}
                                {item.subtitle ? ` · ${item.subtitle}` : ''}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-medium text-[#475569] dark:bg-white/[0.1] dark:text-[#D1D1D6]">
                              {getSuggestionSourceBadge(item.source)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Вкладки сценариев + Шаблон письма */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                  Шаблон письма
                </label>
                <div className="inline-flex flex-wrap rounded-full border border-slate-900/[0.12] bg-[#CBD5E1]/55 p-0.5 dark:border-white/[0.1] dark:bg-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => handleSelectRecipientGroup('anton')}
                    className={`rounded-full px-3 py-1 text-[11.5px] transition ${
                      recipient === 'anton'
                        ? 'bg-white font-semibold text-[#0F172A] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                        : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    Поставщикам
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectRecipientGroup('director')}
                    className={`rounded-full px-3 py-1 text-[11.5px] transition ${
                      recipient === 'director'
                        ? 'bg-white font-semibold text-[#0F172A] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                        : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    Согласование
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectRecipientGroup('other')}
                    className={`rounded-full px-3 py-1 text-[11.5px] transition ${
                      recipient === 'other'
                        ? 'bg-white font-semibold text-[#0F172A] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                        : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    Общие
                  </button>
                </div>
                <CustomSelect<string>
                  variant="field"
                  value={selectedId}
                  ariaLabel="Шаблон письма"
                  onChange={(nextTplId) => handleSelectTemplate(nextTplId)}
                  options={templateSelectOptions}
                />
              </div>

              {/* Вложения */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                  Вложения ({(attachExcel ? 1 : 0) + selectedInvoiceIds.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-slate-50 px-3 py-1 text-xs font-medium text-[#0F172A] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                    <input
                      type="checkbox"
                      checked={attachExcel}
                      onChange={(e) => {
                        isDraftDirtyRef.current = true;
                        setAttachExcel(e.target.checked);
                      }}
                      className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                    />
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#248A3D] dark:text-[#30D158]" />
                    <span className="max-w-[180px] truncate">
                      {request.excelFileName || `${request.id}.xlsx`}
                    </span>
                  </label>
                  {requestInvoices.map((inv, idx) => (
                    <label
                      key={inv.id}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-slate-50 px-3 py-1 text-xs font-medium text-[#0F172A] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                    >
                      <input
                        type="checkbox"
                        checked={selectedInvoiceIds.includes(inv.id)}
                        onChange={(e) => {
                          isDraftDirtyRef.current = true;
                          setSelectedInvoiceIds((prev) =>
                            e.target.checked
                              ? [...prev, inv.id]
                              : prev.filter((id) => id !== inv.id)
                          );
                        }}
                        className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                      />
                      <Paperclip className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                      <span>
                        Счёт #{idx + 1}
                        {inv.number ? ` №${inv.number}` : ''}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Дублировать письмо мне на почту */}
              <div className="flex flex-col gap-2 rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={bccSelf}
                    onChange={(e) => toggleBccSelf(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#007AFF]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Дублировать письмо мне на почту
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-[#475569] dark:text-[#CBD5E1]">
                      Отправит копию на ваш email, чтобы письмо сохранилось у вас в почте
                    </span>
                  </span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.06] pt-2 text-[11px] dark:border-white/[0.06]">
                  {hasMailAutoReady ? (
                    <span className="inline-flex items-center gap-1.5 text-[#1B7A34] dark:text-[#30D158]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#34C759] dark:bg-[#30D158]" />
                      <span>Отправка с: {yandexMailConfig.address}</span>
                    </span>
                  ) : (
                    <span className="text-[#475569] dark:text-[#CBD5E1]">
                      Автоотправка по SMTP не настроена
                    </span>
                  )}
                  {onOpenMailSettings && (
                    <button
                      type="button"
                      onClick={onOpenMailSettings}
                      className="font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                    >
                      {hasMailAutoReady ? 'Настройки почты' : 'Настроить почту →'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Правая колонка (58%): Письмо и предпросмотр */}
            <div className="space-y-3 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                  Предпросмотр и текст письма
                </div>
                <div className="flex items-center gap-1.5">
                  {previousBody !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        isDraftDirtyRef.current = true;
                        setBody(previousBody);
                        setPreviousBody(null);
                      }}
                      className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-slate-900/[0.16] bg-white px-2.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50 dark:hover:bg-white/[0.14] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Вернуть исходник</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAiSection((prev) => !prev)}
                    className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
                      hasAliceReady
                        ? 'bg-[#34C759]/15 text-[#1B7A34] hover:bg-[#34C759]/25 dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'border border-slate-900/[0.14] bg-white text-[#475569] hover:bg-slate-50 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Алиса AI</span>
                  </button>
                </div>
              </div>

              {missingFields.length > 0 && (
                <div className="flex items-center gap-2 rounded-2xl border border-[#FF9500]/30 bg-[#FF9500]/10 px-3 py-2 text-xs text-[#B25000] dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/15 dark:text-[#FFB340]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Не заполнены поля: {missingFields.join(', ')}. При необходимости впишите вручную.
                  </span>
                </div>
              )}

              <div className="ios-card rounded-2xl p-4 space-y-3">
                {/* Заголовок письма: От / Кому / Тема */}
                <div className="space-y-2 border-b border-slate-900/[0.08] pb-3 text-xs dark:border-white/[0.08]">
                  <div className="flex items-center gap-2">
                    <span className="w-12 shrink-0 text-[#475569] dark:text-[#94A3B8]">От:</span>
                    <span className="truncate font-mono text-[#0F172A] dark:text-[#E5E5EA]">
                      {yandexMailConfig.address || currentUserEmail || 'Не настроено'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-12 shrink-0 text-[#475569] dark:text-[#94A3B8]">Кому:</span>
                    <span className="truncate font-mono text-[#0F172A] dark:text-[#E5E5EA]">
                      {toEmails.length > 0 ? toEmails.join(', ') : 'Выберите получателя слева'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="w-12 shrink-0 text-[#475569] dark:text-[#94A3B8]">Тема:</span>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => {
                        isDraftDirtyRef.current = true;
                        setSubject(e.target.value);
                      }}
                      className="min-w-0 flex-1 rounded-xl border border-slate-900/[0.16] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={includeRequestTag}
                        onChange={(e) => {
                          isDraftDirtyRef.current = true;
                          setIncludeRequestTag(e.target.checked);
                        }}
                        className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                      />
                      <span>[{request.id}]</span>
                    </label>
                  </div>
                </div>

                {aiError && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 py-2 text-xs text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{aiError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenAiSettings}
                      className="ios-pill-btn inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/30 bg-white/80 px-2.5 py-1 text-xs font-medium text-[#D70015] hover:bg-white dark:hover:bg-black/45 dark:border-[#FF453A]/40 dark:bg-black/25 dark:text-[#FF6961]"
                    >
                      <Settings className="h-3 w-3" />
                      <span>Настройки</span>
                    </button>
                  </div>
                )}

                <textarea
                  rows={10}
                  value={body}
                  onChange={(e) => {
                    isDraftDirtyRef.current = true;
                    isBodyManuallyEditedRef.current = true;
                    setBody(e.target.value);
                  }}
                  placeholder="Текст письма..."
                  className="w-full rounded-2xl border border-slate-900/[0.16] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                />

                {showAiSection && (
                  <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.025] p-3 space-y-2 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    {!hasAliceReady ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[#475569] dark:text-[#CBD5E1]">
                          Подключите API-ключ Алисы AI в Настройках для редактирования текста.
                        </span>
                        <button
                          type="button"
                          onClick={onOpenAiSettings}
                          className="ios-btn-blue inline-flex h-7 items-center rounded-full px-3 text-xs"
                        >
                          Настроить ключ
                        </button>
                      </div>
                    ) : (
                      <>
                        <textarea
                          rows={2}
                          value={customInstruction}
                          onChange={(e) => {
                            setCustomInstruction(e.target.value);
                            if (aiError) setAiError(null);
                          }}
                          onKeyDown={(e) => {
                            if (
                              (e.ctrlKey || e.metaKey) &&
                              e.key === 'Enter' &&
                              body.trim() &&
                              customInstruction.trim()
                            ) {
                              e.preventDefault();
                              void handleImproveWithAi('custom');
                            }
                          }}
                          placeholder="Задача для Алисы AI (например: сделай короче и строже)..."
                          className="w-full rounded-xl border border-slate-900/[0.16] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isImproving || !body.trim() || !customInstruction.trim()}
                            onClick={() => void handleImproveWithAi('custom')}
                            className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.18] bg-white px-3 text-xs font-medium text-[#0F172A] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                          >
                            {activeImproveMode === 'custom' && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            <span>Применить задачу</span>
                          </button>
                          <button
                            type="button"
                            disabled={isImproving || !body.trim()}
                            onClick={() => void handleImproveWithAi('auto')}
                            className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs disabled:opacity-50"
                          >
                            {activeImproveMode === 'auto' ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            <span>Улучшить текст</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Личная подпись */}
                <div className="border-t border-slate-900/[0.08] pt-2.5 space-y-2 dark:border-white/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {effectiveSignature ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F5F5F7]">
                        <input
                          type="checkbox"
                          checked={includeSignature}
                          onChange={(e) => {
                            isDraftDirtyRef.current = true;
                            setIncludeSignature(e.target.checked);
                          }}
                          className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                        />
                        <span>Добавлять личную подпись</span>
                      </label>
                    ) : (
                      <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Личная подпись не задана
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSignatureDraft(effectiveSignature);
                        setIsEditingSignature((v) => !v);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>
                        {isEditingSignature
                          ? 'Скрыть'
                          : effectiveSignature
                            ? 'Изменить подпись'
                            : '+ Добавить подпись'}
                      </span>
                    </button>
                  </div>

                  {!isEditingSignature && effectiveSignature && includeSignature && (
                    <div className="whitespace-pre-wrap rounded-xl border border-slate-900/[0.08] bg-slate-50 px-3 py-2 text-xs leading-relaxed text-[#334155] dark:border-white/[0.08] dark:bg-zinc-900/70 dark:text-[#CBD5E1]">
                      {effectiveSignature}
                    </div>
                  )}

                  {isEditingSignature && (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={signatureDraft}
                        onChange={(e) => setSignatureDraft(e.target.value)}
                        placeholder={`--\nС уважением,\nДолжность\nООО «Название»`}
                        className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] leading-relaxed text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setIsEditingSignature(false)}
                          className="ios-pill-btn inline-flex h-7 items-center rounded-full border border-slate-900/[0.16] bg-white px-3 text-xs font-medium text-[#0F172A] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          disabled={isSavingSignature || !onSaveEmailSignature}
                          onClick={async () => {
                            if (!onSaveEmailSignature) return;
                            setIsSavingSignature(true);
                            try {
                              await onSaveEmailSignature(signatureDraft);
                              isDraftDirtyRef.current = true;
                              setIncludeSignature(Boolean(signatureDraft.trim()));
                              setIsEditingSignature(false);
                            } finally {
                              setIsSavingSignature(false);
                            }
                          }}
                          className="ios-btn-blue inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs disabled:opacity-50"
                        >
                          {isSavingSignature ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          <span>Сохранить</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {sendError && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 py-2 text-xs text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{sendError}</span>
              </div>
              {onOpenMailSettings && (
                <button
                  type="button"
                  onClick={onOpenMailSettings}
                  className="ios-pill-btn inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/30 bg-white/80 px-2.5 py-1 text-xs font-medium text-[#D70015] hover:bg-white dark:hover:bg-black/45 dark:border-[#FF453A]/40 dark:bg-black/25 dark:text-[#FF6961]"
                >
                  <Settings className="h-3 w-3" />
                  <span>Настройки почты</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Нижняя панель действий */}
        <div className="safe-bottom flex shrink-0 flex-col gap-2.5 border-t border-slate-900/[0.12] px-5 pt-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-white/[0.09]">
          <div className="flex flex-wrap items-center gap-2">
            {onExportExcel && (
              <button
                type="button"
                onClick={() => onExportExcel(request)}
                className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 text-xs font-medium text-[#248A3D] transition hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#30D158] dark:hover:bg-white/[0.14]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Скачать Excel</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onCopyText(collectFinalBody(), 'Текст письма')}
              className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Скопировать текст</span>
            </button>
            <button
              type="button"
              onClick={handleOpenInYandexCompose}
              className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Яндекс.Почта</span>
            </button>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCloseWithDraftSave}
              className="ios-pill-btn inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.18] bg-white px-4 text-xs font-medium text-[#0F172A] shadow-xs transition hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={isSendingSmtp}
              onClick={() => void handleSendViaYandexAuto()}
              title={
                hasMailAutoReady
                  ? 'Отправить письмо с вложениями через настроенную почту'
                  : 'Настроить почту для отправки'
              }
              className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold transition active:scale-[0.98] disabled:opacity-50"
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
                    ? 'Отправить письмо'
                    : 'Настроить почту'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
