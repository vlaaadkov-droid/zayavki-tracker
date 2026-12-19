import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Mail,
  Plus,
  ReceiptText,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { STATUS_ORDER, getStatusMeta } from '../constants/statuses';
import { sanitizeExternalUrl } from '../utils/urlSecurity';
import { Clock as ApprovalClockIcon, Loader2, RotateCcw as ApprovalResetIcon } from 'lucide-react';
import { REQUEST_URGENCY_ORDER, URGENCY_META } from '../constants/organization';
import {
  calculateSiteBudgetSummary,
  formatBudgetMonthLabel,
  getCurrentBudgetMonth,
  resolveRequestBudgetMonth,
  shiftBudgetMonth,
} from '../utils/budget';
import { getContactsList } from '../utils/contacts';
import { formatDateTime as formatApprovalDateTime } from '../utils/formatters';
import { formatApprovalTargetLabel, normalizeLoginId } from '../utils/loginId';
import {
  canDeleteRequest,
  canManageRequestInvoices,
  formatDeliveryEtaSummary,
  getBuyerAssignmentPermissions,
  getDeliveryDaysCount,
  getNextActionForRequest,
} from '../utils/roleGuides';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import {
  applyToggleAllItemsReceived,
  changeRequestStatus,
  summarizeRequestInvoices,
} from '../services/storageService';
import type {
  ApprovalTargetType,
  InvoicePaymentStatus,
  Organization,
  OrganizationMember,
  OrganizationSite,
  OrganizationSupplier,
  OrganizationWorkshop,
  OrgRole,
  ProcurementRequest,
  RequestApproval,
  RequestInvoice,
  RequestItem,
  RequestStatus,
  RequestUrgency,
  SiteBudget,
} from '../types/procurement';
import {
  computeItemsTotal,
  formatCurrency,
  formatDate,
} from '../utils/formatters';
import { getSlaInfo } from '../utils/sla';
import { canDisplayApprovalDecision } from '../utils/approvalDisplay';
import { getRequestPriceComparison } from '../utils/priceComparison';
import { CustomSelect } from './CustomSelect';
import { ItemsDesktopTable } from './ItemsDesktopTable';
import { ItemsMobileList } from './ItemsMobileList';
import { RequestCommentsSection } from './RequestCommentsSection';
import { RequestStepper } from './RequestStepper';
import { StatusBadge } from './StatusBadge';
import {
  fetchRequestEmails,
  getEmailSignature,
  hasYandexMailAutoConfig,
  logRequestEmail,
  sendYandexSmtpEmail,
} from '../services/mailService';
import { buildApprovalNotificationEmail } from '../utils/templates';
import type { RequestEmailLog } from '../types/procurement';

interface RequestDetailDrawerProps {
  request: ProcurementRequest | null;
  isParsingInvoice: boolean;
  showApprovalPrompt: boolean;
  invoiceParseWarning: string | null;
  onDismissApprovalPrompt: () => void;
  onClose: () => void;
  onUpdateRequest: (updated: ProcurementRequest) => Promise<void>;
  onUpdateRequestMeta: (updated: ProcurementRequest) => Promise<void>;
  onChangeStatus: (request: ProcurementRequest, nextStatus: RequestStatus) => Promise<void>;
  onChangeReceivedQuantity: (
    request: ProcurementRequest,
    itemId: string,
    receivedQuantity: number
  ) => Promise<void>;
  onToggleItemReceived: (
    request: ProcurementRequest,
    itemId: string,
    received: boolean
  ) => Promise<void>;
  onToggleAllItemsReceived: (request: ProcurementRequest, received: boolean) => Promise<void>;
  onDeleteRequest: (id: string) => Promise<void>;
  onDeleteItem?: (request: ProcurementRequest, itemId: string) => Promise<void>;
  onAttachInvoiceFile: (
    request: ProcurementRequest,
    file: File,
    targetInvoiceId?: string
  ) => Promise<void>;
  onAddManualInvoice: (request: ProcurementRequest) => Promise<void>;
  onUpdateInvoice: (
    request: ProcurementRequest,
    invoiceId: string,
    patch: Partial<RequestInvoice>
  ) => Promise<void>;
  onDeleteInvoice: (request: ProcurementRequest, invoiceId: string) => Promise<void>;
  onOpenInvoiceFile: (
    requestId: string,
    invoiceId?: string,
    storagePath?: string,
    ownerId?: string
  ) => Promise<void>;
  onExportExcel: (request: ProcurementRequest) => void;
  onOpenEmailTemplates: (
    request: ProcurementRequest,
    preset?: { templateId?: string }
  ) => void;
  onOpenAddItem: () => void;
  onOpenEditItem: (item: RequestItem) => void;
  onCopyText: (text: string, label: string) => void;
  isCloudAccount?: boolean;
  latestApproval?: RequestApproval | null;
  onSendForApproval?: (
    requestId: string,
    target: string,
    comment: string,
    targetType: ApprovalTargetType,
    requestOwnerId?: string | null
  ) => Promise<boolean>;
  onDirectDecideApproval?: (
    requestOwnerId: string,
    requestId: string,
    decision: 'approved' | 'changes_requested',
    comment: string
  ) => Promise<boolean>;
  commentsRealtimeVersion?: number;
  emailLogVersion?: number;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
  organization?: Organization | null;
  orgSites?: OrganizationSite[];
  orgWorkshops?: OrganizationWorkshop[];
  orgMembers?: OrganizationMember[];
  currentUserId?: string | null;
  currentUserRole?: OrgRole | null;
  isPlatformAdmin?: boolean;
  onAssignBuyer?: (
    requestOwnerId: string,
    requestId: string,
    buyerId: string | null
  ) => Promise<boolean>;
  allOrgRequests?: ProcurementRequest[];
  siteBudgetsByMonth?: Record<string, SiteBudget[]>;
  canViewBudgets?: boolean;
  canManageBudgets?: boolean;
  onLoadBudgetsForMonth?: (orgId: string, month: string) => Promise<SiteBudget[]>;
  orgSuppliers?: OrganizationSupplier[];
}

const DEBOUNCE_DELAY_MS = 600;

const PAYMENT_STATUS_OPTIONS: Array<{ value: InvoicePaymentStatus; label: string }> = [
  { value: 'unpaid', label: 'Не оплачен' },
  { value: 'approved', label: 'Согласован' },
  { value: 'paid', label: 'Оплачен' },
];

const SECONDARY_PILL_BTN_CLASS =
  'ios-pill-btn inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.18] bg-white px-3.5 text-xs font-medium text-[#0F172A] shadow-xs whitespace-nowrap transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]';

const PRIMARY_BLUE_PILL_CLASS =
  'ios-btn-blue inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition active:scale-[0.98] disabled:opacity-50';

const FIELD_INPUT_CLASS =
  'w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] transition focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]';

function getQuickNextStatusAction(
  status: RequestStatus
): { next: RequestStatus; label: string; tone: 'blue' | 'amber' | 'green' } | null {
  switch (status) {
    case 'draft':
      return { next: 'waiting_invoice', label: 'Отправить в работу', tone: 'blue' };
    case 'waiting_invoice':
      return { next: 'waiting_approval', label: 'На согласование', tone: 'blue' };
    case 'waiting_approval':
      return { next: 'in_delivery', label: 'Согласовано · в поставку', tone: 'blue' };
    case 'in_delivery':
    case 'partial':
      return { next: 'completed', label: 'Получено полностью', tone: 'green' };
    case 'completed':
    case 'rejected':
      return null;
  }
}

interface InvoiceDraftValues {
  number: string;
  supplier: string;
  amount: string;
}

function toInvoiceDraftMap(invoices: RequestInvoice[]): Record<string, InvoiceDraftValues> {
  const map: Record<string, InvoiceDraftValues> = {};
  for (const inv of invoices) {
    map[inv.id] = {
      number: inv.number ?? '',
      supplier: inv.supplier ?? '',
      amount: inv.amount !== undefined && !Number.isNaN(inv.amount) ? String(inv.amount) : '',
    };
  }
  return map;
}

export function RequestDetailDrawer({
  request,
  isParsingInvoice,
  showApprovalPrompt: _showApprovalPrompt,
  invoiceParseWarning,
  onDismissApprovalPrompt,
  onClose,
  onUpdateRequest,
  onUpdateRequestMeta,
  onChangeStatus,
  onChangeReceivedQuantity,
  onToggleItemReceived,
  onToggleAllItemsReceived,
  onDeleteRequest,
  onDeleteItem,
  onAttachInvoiceFile,
  onAddManualInvoice,
  onUpdateInvoice,
  onDeleteInvoice,
  onOpenInvoiceFile,
  onExportExcel,
  onOpenEmailTemplates,
  onOpenAddItem,
  onOpenEditItem,
  onCopyText,
  isCloudAccount = false,
  latestApproval = null,
  onSendForApproval,
  onDirectDecideApproval,
  commentsRealtimeVersion = 0,
  emailLogVersion = 0,
  onNotify,
  organization = null,
  orgSites = [],
  orgWorkshops = [],
  orgMembers = [],
  currentUserId = null,
  currentUserRole = null,
  isPlatformAdmin = false,
  onAssignBuyer,
  allOrgRequests = [],
  siteBudgetsByMonth = {},
  canViewBudgets = false,
  canManageBudgets = false,
  onLoadBudgetsForMonth,
  orgSuppliers = [],
}: RequestDetailDrawerProps) {
  const workspacePrefs = useWorkspacePrefs();
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const perInvoiceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [isPdfDragging, setIsPdfDragging] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteInvoiceId, setConfirmDeleteInvoiceId] = useState<string | null>(null);
  const [isApprovalFormOpen, setIsApprovalFormOpen] = useState(false);
  const [approvalTargetType, setApprovalTargetType] = useState<ApprovalTargetType>('login');
  const [approverTargetInput, setApproverTargetInput] = useState('');
  const [approvalCommentInput, setApprovalCommentInput] = useState('');
  const [isSendingApproval, setIsSendingApproval] = useState(false);
  const [directApprovalComment, setDirectApprovalComment] = useState('');
  const [isSubmittingDirectDecision, setIsSubmittingDirectDecision] = useState(false);
  const [isAssigningBuyer, setIsAssigningBuyer] = useState(false);
  const [isQuickSendingApproval, setIsQuickSendingApproval] = useState(false);
  const [showExtraLink, setShowExtraLink] = useState(false);
  const [showOwnerStatusOverride, setShowOwnerStatusOverride] = useState(false);
  const [emailLogs, setEmailLogs] = useState<RequestEmailLog[]>([]);
  const [approvalEmailFallback, setApprovalEmailFallback] = useState<{
    requestId: string;
    reason: string;
    subject: string;
    body: string;
  } | null>(null);

  const allContacts = getContactsList(workspacePrefs);
  const orgDirectorLoginChips = orgMembers
    .filter((m) => m.isActive && m.role === 'director' && m.loginId)
    .map((m) => ({
      id: `org-login-${m.userId}`,
      label: `${m.fullName || m.position || m.loginId} · @${m.loginId}`,
      value: normalizeLoginId(m.loginId),
    }));
  const orgDirectorEmailChips = orgMembers
    .filter((m) => m.isActive && m.role === 'director' && m.email)
    .map((m) => ({
      id: `org-email-${m.userId}`,
      label: `${m.fullName || m.position || m.email} · ${m.email}`,
      value: m.email?.trim() ?? '',
    }));

  const contactsWithLogin = allContacts.filter((c) => Boolean(normalizeLoginId(c.loginId)));
  const contactsWithEmail = allContacts.filter((c) => Boolean(c.email?.trim()));

  const activeOrgSites = orgSites.filter((s) => !s.isArchived);
  const buyerMembers = orgMembers.filter(
    (m) => m.isActive && m.role === 'buyer' && m.userId !== currentUserId
  );
  const buyerPerms = getBuyerAssignmentPermissions({
    isInOrganization: Boolean(organization && request?.orgId),
    role: currentUserRole,
    assignedBuyerId: request?.assignedBuyerId,
    currentUserId,
    hasAssignHandler: Boolean(onAssignBuyer),
  });

  const getPreferredApproverTarget = (mode: ApprovalTargetType): string => {
    const list = getContactsList(workspacePrefs);
    const pool =
      mode === 'login'
        ? list.filter((c) => Boolean(normalizeLoginId(c.loginId)))
        : list.filter((c) => Boolean(c.email?.trim()));
    const preferred =
      pool.find((c) => c.id === workspacePrefs.directorContactId) ??
      pool.find((c) => c.rolePreset === 'director') ??
      pool[0];
    if (!preferred) return '';
    return mode === 'login'
      ? normalizeLoginId(preferred.loginId)
      : (preferred.email?.trim() ?? '');
  };

  useEffect(() => {
    setIsApprovalFormOpen(false);
    setShowOwnerStatusOverride(false);
    setApprovalCommentInput('');
    setDirectApprovalComment('');
    setIsSubmittingDirectDecision(false);
    setIsQuickSendingApproval(false);
    const list = getContactsList(workspacePrefs);
    const director =
      list.find((c) => c.id === workspacePrefs.directorContactId) ??
      list.find((c) => c.rolePreset === 'director') ??
      list[0];
    const hasPreferredLogin = Boolean(normalizeLoginId(director?.loginId));
    const hasAnyLogin = list.some((c) => Boolean(normalizeLoginId(c.loginId)));
    const hasPreferredEmail = Boolean(director?.email?.trim());
    const hasAnyEmail = list.some((c) => Boolean(c.email?.trim()));

    const defaultMode: ApprovalTargetType =
      hasPreferredLogin || (!hasPreferredEmail && (hasAnyLogin || !hasAnyEmail))
        ? 'login'
        : 'email';
    setApprovalTargetType(defaultMode);
    setApproverTargetInput(getPreferredApproverTarget(defaultMode));
  }, [request?.id, workspacePrefs.directorContactId, workspacePrefs.emailContacts]);

  // Локальные черновики для защиты от сетевого шторма при вводе текста
  const [titleDraft, setTitleDraft] = useState(request?.title ?? '');
  const [emailUrlDraft, setEmailUrlDraft] = useState(request?.emailUrl ?? '');
  const [notesDraft, setNotesDraft] = useState(request?.notes ?? '');
  const [expectedDeliveryDateDraft, setExpectedDeliveryDateDraft] = useState(
    request?.expectedDeliveryDate ?? ''
  );
  const [invoiceDrafts, setInvoiceDrafts] = useState<Record<string, InvoiceDraftValues>>(() =>
    toInvoiceDraftMap(request?.invoices ?? [])
  );

  const metaTimerRef = useRef<number | null>(null);
  const metaDirtyRef = useRef(false);
  const invoiceTimersRef = useRef<Map<string, number>>(new Map());
  const dirtyInvoicesRef = useRef<Set<string>>(new Set());

  const latestMetaRef = useRef({
    request,
    title: titleDraft,
    emailUrl: emailUrlDraft,
    notes: notesDraft,
    expectedDeliveryDate: expectedDeliveryDateDraft,
  });
  latestMetaRef.current = {
    request,
    title: titleDraft,
    emailUrl: emailUrlDraft,
    notes: notesDraft,
    expectedDeliveryDate: expectedDeliveryDateDraft,
  };

  const latestInvoicesRef = useRef({ request, invoiceDrafts });
  latestInvoicesRef.current = { request, invoiceDrafts };

  const flushMetaDraft = useCallback(() => {
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
      metaTimerRef.current = null;
    }
    if (!metaDirtyRef.current) return;
    const {
      request: currentReq,
      title,
      emailUrl,
      notes,
      expectedDeliveryDate,
    } = latestMetaRef.current;
    metaDirtyRef.current = false;
    if (!currentReq) return;

    const normalizedTitle = title.trim() ? title : currentReq.title;
    const normalizedEmail = emailUrl.trim() || undefined;
    const normalizedEta = expectedDeliveryDate.trim() || undefined;
    if (
      normalizedTitle === currentReq.title &&
      (normalizedEmail ?? '') === (currentReq.emailUrl ?? '') &&
      notes === (currentReq.notes ?? '') &&
      (normalizedEta ?? '') === (currentReq.expectedDeliveryDate ?? '')
    ) {
      return;
    }

    void onUpdateRequestMeta({
      ...currentReq,
      title: normalizedTitle,
      emailUrl: normalizedEmail,
      notes,
      expectedDeliveryDate: normalizedEta,
    });
  }, [onUpdateRequestMeta]);

  const flushInvoiceDraft = useCallback(
    (invoiceId: string) => {
      const timer = invoiceTimersRef.current.get(invoiceId);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        invoiceTimersRef.current.delete(invoiceId);
      }
      if (!dirtyInvoicesRef.current.has(invoiceId)) return;
      dirtyInvoicesRef.current.delete(invoiceId);

      const { request: currentReq, invoiceDrafts: drafts } = latestInvoicesRef.current;
      if (!currentReq) return;
      const existing = (currentReq.invoices ?? []).find((inv) => inv.id === invoiceId);
      const draft = drafts[invoiceId];
      if (!existing || !draft) return;

      const parsedAmount =
        draft.amount.trim() === ''
          ? undefined
          : Number(draft.amount.replace(',', '.'));
      const validAmount =
        parsedAmount !== undefined && Number.isFinite(parsedAmount) && parsedAmount >= 0
          ? parsedAmount
          : undefined;

      if (
        draft.number === (existing.number ?? '') &&
        draft.supplier === (existing.supplier ?? '') &&
        validAmount === existing.amount
      ) {
        return;
      }

      void onUpdateInvoice(currentReq, invoiceId, {
        number: draft.number,
        supplier: draft.supplier,
        amount: validAmount,
      });
    },
    [onUpdateInvoice]
  );

  const flushAllDrafts = useCallback(() => {
    flushMetaDraft();
    for (const invoiceId of Array.from(dirtyInvoicesRef.current)) {
      flushInvoiceDraft(invoiceId);
    }
  }, [flushInvoiceDraft, flushMetaDraft]);

  const currentRequestId = request?.id ?? null;
  useEffect(() => {
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
      metaTimerRef.current = null;
    }
    for (const timer of invoiceTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    invoiceTimersRef.current.clear();
    metaDirtyRef.current = false;
    dirtyInvoicesRef.current.clear();

    setTitleDraft(request?.title ?? '');
    setEmailUrlDraft(request?.emailUrl ?? '');
    setNotesDraft(request?.notes ?? '');
    setExpectedDeliveryDateDraft(request?.expectedDeliveryDate ?? '');
    setInvoiceDrafts(toInvoiceDraftMap(request?.invoices ?? []));
    setConfirmDeleteId(null);
    setConfirmDeleteInvoiceId(null);
    setShowExtraLink(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRequestId]);

  useEffect(() => {
    if (!request) return;
    if (!metaDirtyRef.current) {
      setTitleDraft(request.title ?? '');
      setEmailUrlDraft(request.emailUrl ?? '');
      setNotesDraft(request.notes ?? '');
      setExpectedDeliveryDateDraft(request.expectedDeliveryDate ?? '');
    }
    setInvoiceDrafts((prev) => {
      const next: Record<string, InvoiceDraftValues> = { ...prev };
      const existingIds = new Set<string>();
      for (const inv of request.invoices ?? []) {
        existingIds.add(inv.id);
        if (!dirtyInvoicesRef.current.has(inv.id)) {
          next[inv.id] = {
            number: inv.number ?? '',
            supplier: inv.supplier ?? '',
            amount:
              inv.amount !== undefined && !Number.isNaN(inv.amount) ? String(inv.amount) : '',
          };
        }
      }
      for (const key of Object.keys(next)) {
        if (!existingIds.has(key)) {
          delete next[key];
        }
      }
      return next;
    });
  }, [request]);

  useEffect(() => {
    return () => {
      if (metaTimerRef.current !== null) {
        window.clearTimeout(metaTimerRef.current);
      }
      for (const timer of invoiceTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    const owner = request?.ownerId || currentUserId;
    if (!isCloudAccount || !owner || !request?.id) {
      setEmailLogs([]);
      return;
    }
    let cancelled = false;
    void fetchRequestEmails(owner, request.id)
      .then((rows) => {
        if (!cancelled) setEmailLogs(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    currentUserId,
    emailLogVersion,
    isCloudAccount,
    request?.id,
    request?.ownerId,
    commentsRealtimeVersion,
  ]);

  const effectiveBudgetMonth = request ? resolveRequestBudgetMonth(request) : getCurrentBudgetMonth();

  useEffect(() => {
    if (!request?.orgId || !request.siteId || !canViewBudgets || !onLoadBudgetsForMonth) return;
    if (request.status !== 'waiting_approval') return;
    const cacheKey = `${request.orgId}:${effectiveBudgetMonth}`;
    if (!siteBudgetsByMonth[cacheKey]) {
      void onLoadBudgetsForMonth(request.orgId, effectiveBudgetMonth);
    }
  }, [
    canViewBudgets,
    effectiveBudgetMonth,
    onLoadBudgetsForMonth,
    request?.orgId,
    request?.siteId,
    request?.status,
    siteBudgetsByMonth,
  ]);

  if (!request) return null;

  const scheduleMetaSave = () => {
    metaDirtyRef.current = true;
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
    }
    metaTimerRef.current = window.setTimeout(() => {
      flushMetaDraft();
    }, DEBOUNCE_DELAY_MS);
  };

  const scheduleInvoiceSave = (invoiceId: string) => {
    dirtyInvoicesRef.current.add(invoiceId);
    const existingTimer = invoiceTimersRef.current.get(invoiceId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    const timer = window.setTimeout(() => {
      flushInvoiceDraft(invoiceId);
    }, DEBOUNCE_DELAY_MS);
    invoiceTimersRef.current.set(invoiceId, timer);
  };

  const handleCloseDrawer = () => {
    flushAllDrafts();
    onClose();
  };

  const isOrgMode = Boolean(organization && request.orgId);
  const invoices = request.invoices ?? [];
  const invoiceSummary = summarizeRequestInvoices(invoices);
  const invoiceTotalAmount = invoiceSummary.invoiceAmount ?? 0;
  const paidInvoicesCount = invoices.filter((inv) => inv.paymentStatus === 'paid').length;
  const itemsTotal = computeItemsTotal(request.items);
  const priceComparison = getRequestPriceComparison(request);
  const effectiveInvoiceTotal =
    invoiceTotalAmount > 0 ? invoiceTotalAmount : (priceComparison.invoiceTotal ?? 0);
  const invoiceDelta =
    effectiveInvoiceTotal > 0 && itemsTotal > 0
      ? effectiveInvoiceTotal - itemsTotal
      : null;
  const invoiceDeltaPercent =
    invoiceDelta !== null && itemsTotal > 0
      ? Math.round((invoiceDelta / itemsTotal) * 1000) / 10
      : null;

  const receivedCount = request.items.filter((i) => i.received).length;
  const allReceived = request.items.length > 0 && receivedCount === request.items.length;

  const canDirectApproveInCard =
    isCloudAccount &&
    Boolean(request.orgId && onDirectDecideApproval) &&
    (currentUserRole === 'director' || currentUserRole === 'admin') &&
    (request.status === 'waiting_approval' || latestApproval?.status === 'pending');

  const hasActiveDirector = orgMembers.some((m) => m.isActive && m.role === 'director');
  const nextAction = getNextActionForRequest(request, {
    role: currentUserRole,
    currentUserId,
    isInOrganization: isOrgMode,
    hasActiveDirector,
    latestApprovalStatus: latestApproval?.status ?? null,
  });
  const allowDelete = canDeleteRequest(request, currentUserRole, currentUserId, isOrgMode);
  const canEditInvoices = canManageRequestInvoices({
    isInOrganization: isOrgMode,
    role: currentUserRole,
  });
  const firstPdfInvoice = invoices.find((inv) => Boolean(inv.fileName || inv.storagePath));

  const quickNext = getQuickNextStatusAction(request.status);
  const slaInfo = getSlaInfo(
    request.status,
    request.statusUpdatedAt,
    Date.now(),
    request.expectedDeliveryDate,
    workspacePrefs
  );

  const handlePdfDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsPdfDragging(false);
    if (!canEditInvoices) return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      void onAttachInvoiceFile(request, files[0]);
    }
  };

  const statusOptions = STATUS_ORDER.map((s) => ({
    value: s,
    label: getStatusMeta(s, workspacePrefs, isOrgMode).label,
  }));

  const emailCtaLabel = 'Отправить';
  const emailCtaTooltip =
    request.status === 'draft'
      ? 'Отправить заявку поставщику по почте'
      : request.status === 'waiting_invoice' &&
          invoices.length > 0 &&
          (currentUserRole === 'buyer' || currentUserRole === 'admin')
        ? 'Отправить счёт на согласование руководителю'
        : request.status === 'waiting_approval' &&
            (currentUserRole === 'director' || currentUserRole === 'admin')
          ? 'Отправить письмо о согласовании'
          : 'Отправить письмо по заявке через Яндекс.Почту или веб-почту';

  const canSetDeliveryEta =
    !isOrgMode ||
    currentUserRole === 'buyer' ||
    currentUserRole === 'admin';

  const addDaysIso = (days: number): string => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const applyDeliveryDate = (nextIso: string) => {
    const clean = nextIso.trim();
    setExpectedDeliveryDateDraft(clean);
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
      metaTimerRef.current = null;
    }
    metaDirtyRef.current = false;
    void onUpdateRequestMeta({
      ...request,
      title: titleDraft.trim() || request.title,
      emailUrl: emailUrlDraft.trim() || undefined,
      notes: notesDraft,
      expectedDeliveryDate: clean || undefined,
    });
  };

  const deliveryDaysLeft = getDeliveryDaysCount(expectedDeliveryDateDraft);

  const handleDeleteItem = (itemId: string) => {
    if (onDeleteItem) {
      void onDeleteItem(request, itemId);
      return;
    }
    const nextItems = request.items.filter((i) => i.id !== itemId);
    void onUpdateRequest({
      ...request,
      items: nextItems,
      totalAmount: computeItemsTotal(nextItems),
    });
  };

  const preferredDirectorMember = orgMembers.find(
    (m) =>
      m.isActive &&
      m.userId !== currentUserId &&
      m.role === 'director' &&
      Boolean(m.loginId || m.email)
  );

  const budgetMonthOptions = (() => {
    const base = getCurrentBudgetMonth();
    const candidates = [base, shiftBudgetMonth(base, 1), shiftBudgetMonth(base, 2)];
    if (!candidates.includes(effectiveBudgetMonth)) {
      candidates.unshift(effectiveBudgetMonth);
    }
    return candidates.map((m) => ({
      value: m,
      label: formatBudgetMonthLabel(m),
    }));
  })();

  const budgetWidgetSummary = (() => {
    if (!request?.orgId || !request.siteId || !canViewBudgets) return null;
    const cacheKey = `${request.orgId}:${effectiveBudgetMonth}`;
    const list = siteBudgetsByMonth[cacheKey] ?? [];
    const budgetRow = list.find((b) => b.siteId === request.siteId);
    if (!budgetRow || budgetRow.limitAmount <= 0) {
      return { hasLimit: false as const, summary: null };
    }
    const pool = allOrgRequests.some((r) => r.id === request.id)
      ? allOrgRequests.map((r) => (r.id === request.id ? request : r))
      : [...allOrgRequests, request];
    return {
      hasLimit: true as const,
      summary: calculateSiteBudgetSummary({
        siteId: request.siteId,
        periodMonth: effectiveBudgetMonth,
        limitAmount: budgetRow.limitAmount,
        requests: pool,
      }),
    };
  })();

  const drawerNode = (
    <div
      className="ios-backdrop-anim fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md md:p-4 lg:p-6"
      onClick={handleCloseDrawer}
    >
      <aside
        className="ios-sheet ios-sheet-anim flex h-[100dvh] w-full flex-col overflow-hidden md:h-[calc(100dvh-2rem)] lg:h-[calc(100dvh-3rem)] md:max-w-[1520px] md:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Компактная верхняя панель на мобильных (iPhone / Android): ничего не сжимает и не залезает на Dynamic Island */}
        <header className="mobile-safe-top flex shrink-0 items-center justify-between gap-2 border-b border-black/[0.07] px-4 pb-3 md:hidden dark:border-white/[0.09]">
          <button
            type="button"
            onClick={handleCloseDrawer}
            className="ios-pill-btn inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-[13px] font-medium text-[#1C1C1E] whitespace-nowrap transition active:scale-[0.98] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Назад</span>
          </button>

          <span className="inline-flex items-center rounded-full bg-black/[0.05] px-3 py-1 font-mono text-xs font-semibold text-[#1C1C1E] whitespace-nowrap tabular-nums dark:bg-white/[0.08] dark:text-[#F5F5F7]">
            {request.id}
          </span>

          <button
            type="button"
            onClick={handleCloseDrawer}
            aria-label="Закрыть карточку"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] transition active:scale-[0.96] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Полная десктопная шапка карточки в стиле iOS 27 */}
        <header className="hidden shrink-0 border-b border-black/[0.07] px-6 pb-4 pt-5 md:block dark:border-white/[0.09]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-black/[0.05] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#1C1C1E] tabular-nums dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                  {request.id}
                </span>
                <StatusBadge status={request.status} isInOrganization={isOrgMode} />
                {(slaInfo.level === 'warning' || slaInfo.level === 'danger') && slaInfo.hint && (
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      slaInfo.level === 'danger'
                        ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                        : 'bg-[#FF9500]/12 text-[#B25000] dark:bg-[#FF9F0A]/20 dark:text-[#FFB340]'
                    }`}
                  >
                    {slaInfo.hint}
                  </span>
                )}
                {slaInfo.level === 'none' && request.expectedDeliveryDate && (
                  <span className="inline-flex items-center rounded-full bg-[#0062CC]/10 px-2.5 py-0.5 text-xs font-medium text-[#0062CC] dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]">
                    План поставки: {formatDate(request.expectedDeliveryDate)}
                  </span>
                )}
              </div>

              <input
                type="text"
                value={titleDraft}
                onChange={(e) => {
                  setTitleDraft(e.target.value);
                  scheduleMetaSave();
                }}
                onBlur={flushMetaDraft}
                placeholder="Название заявки"
                className="w-full rounded-xl border border-transparent bg-transparent px-2 py-1 text-lg font-bold text-[#1C1C1E] transition hover:border-slate-900/[0.1] focus:border-[#0062CC] focus:bg-white focus:outline-none dark:text-[#F5F5F7] dark:hover:border-white/[0.12] dark:focus:border-[#0066D6] dark:focus:bg-zinc-900"
              />
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!isOrgMode && onSendForApproval && (
                <button
                  type="button"
                  onClick={() => setIsApprovalFormOpen((prev) => !prev)}
                  className={`${SECONDARY_PILL_BTN_CLASS} h-9`}
                  title="Отправить заявку руководителю в приложение на согласование"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                  <span>Руководителю</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onExportExcel(request)}
                className={`${SECONDARY_PILL_BTN_CLASS} h-9`}
                title="Скачать заявку в Excel по шаблону"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#248A3D] dark:text-[#30D158]" />
                <span>Excel</span>
              </button>

              <button
                type="button"
                onClick={handleCloseDrawer}
                aria-label="Закрыть карточку"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Главная кнопка «Письмо» + автоматический статус (и скрытая правка только для владельца) */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenEmailTemplates(request)}
                className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold whitespace-nowrap transition active:scale-[0.98]"
                title={emailCtaTooltip}
              >
                <Send className="h-4 w-4" />
                <span>{emailCtaLabel}</span>
              </button>

              {!isOrgMode ? (
                <>
                  <div className="w-[240px]">
                    <CustomSelect
                      value={request.status}
                      onChange={(val) => {
                        flushAllDrafts();
                        void onChangeStatus(request, val as RequestStatus);
                      }}
                      options={statusOptions}
                    />
                  </div>

                  {quickNext && (
                    <button
                      type="button"
                      onClick={() => {
                        flushAllDrafts();
                        void onChangeStatus(request, quickNext.next);
                      }}
                      className={
                        quickNext.tone === 'green'
                          ? 'ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#248A3D] px-3.5 text-xs font-medium text-white whitespace-nowrap shadow-xs transition hover:bg-[#1E7A34] dark:bg-[#30D158] dark:text-[#0B1C0E] dark:hover:bg-[#3CE065]'
                          : `${SECONDARY_PILL_BTN_CLASS} h-9`
                      }
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{quickNext.label}</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                    Статус меняется автоматически при отправке писем и согласовании
                  </span>

                  {isPlatformAdmin && (
                    showOwnerStatusOverride ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="w-[220px]">
                          <CustomSelect
                            value={request.status}
                            ariaLabel="Ручная смена статуса (владелец)"
                            onChange={(val) => {
                              flushAllDrafts();
                              void onChangeStatus(request, val as RequestStatus);
                              setShowOwnerStatusOverride(false);
                            }}
                            options={statusOptions}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowOwnerStatusOverride(false)}
                          className="text-xs font-medium text-[#475569] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white"
                        >
                          Скрыть
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowOwnerStatusOverride(true)}
                        title="Резервное изменение статуса доступно только владельцу аккаунта"
                        className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-xs font-medium text-[#475569] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]"
                      >
                        <span>Сменить статус (владелец)</span>
                      </button>
                    )
                  )}
                </>
              )}
            </div>

            {allowDelete && (
              confirmDeleteId === request.id ? (
                <div className="flex items-center gap-2 rounded-full border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-3 py-1 dark:border-[#FF453A]/35 dark:bg-[#FF453A]/15">
                  <span className="text-xs font-medium text-[#D70015] dark:text-[#FF6961]">
                    Удалить заявку?
                  </span>
                  <button
                    type="button"
                    onClick={() => void onDeleteRequest(request.id)}
                    className="rounded-full bg-[#FF3B30] px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-[#D70015] dark:bg-[#FF453A]"
                  >
                    Да
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]"
                  >
                    Нет
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(request.id)}
                  className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3.5 text-xs font-medium text-[#D70015] whitespace-nowrap transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Удалить</span>
                </button>
              )
            )}
          </div>
        </header>

        {/* Прокручиваемое содержимое */}
        <div className="safe-bottom-lg min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-6">
          {/* Сквозная цепочка этапов заявки */}
          <RequestStepper status={request.status} currentOwnerHint={nextAction.title} />

          {/* Мобильный верхний блок: статус, переносимое название и действия внутри скролла */}
          <section className="ios-card space-y-3 rounded-2xl p-4 md:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={request.status} isInOrganization={isOrgMode} />
              {(slaInfo.level === 'warning' || slaInfo.level === 'danger') && slaInfo.hint && (
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    slaInfo.level === 'danger'
                      ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                      : 'bg-[#FF9500]/12 text-[#B25000] dark:bg-[#FF9F0A]/20 dark:text-[#FFB340]'
                  }`}
                >
                  {slaInfo.hint}
                </span>
              )}
              {slaInfo.level === 'none' && request.expectedDeliveryDate && (
                <span className="inline-flex items-center rounded-full bg-[#0062CC]/10 px-2.5 py-0.5 text-xs font-medium text-[#0062CC] dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]">
                  План поставки: {formatDate(request.expectedDeliveryDate)}
                </span>
              )}
            </div>

            <textarea
              rows={2}
              value={titleDraft}
              onChange={(e) => {
                setTitleDraft(e.target.value);
                scheduleMetaSave();
              }}
              onBlur={flushMetaDraft}
              placeholder="Название заявки"
              aria-label="Название заявки"
              className="w-full resize-none rounded-xl border border-slate-900/[0.12] bg-white px-3 py-2 text-base font-bold leading-snug text-[#1C1C1E] transition focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
            />

            {!isOrgMode && (
              <div className="w-full">
                <CustomSelect
                  variant="field"
                  value={request.status}
                  onChange={(val) => {
                    flushAllDrafts();
                    void onChangeStatus(request, val as RequestStatus);
                  }}
                  options={statusOptions}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenEmailTemplates(request)}
                title={emailCtaTooltip}
                className="ios-btn-blue inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold whitespace-nowrap transition active:scale-[0.98]"
              >
                <Send className="h-4 w-4" />
                <span>{emailCtaLabel}</span>
              </button>

              {!isOrgMode && quickNext && (
                <button
                  type="button"
                  onClick={() => {
                    flushAllDrafts();
                    void onChangeStatus(request, quickNext.next);
                  }}
                  className={
                    quickNext.tone === 'green'
                      ? 'ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#248A3D] px-3.5 text-xs font-medium text-white whitespace-nowrap shadow-xs transition hover:bg-[#1E7A34] dark:bg-[#30D158] dark:text-[#0B1C0E] dark:hover:bg-[#3CE065]'
                      : `${SECONDARY_PILL_BTN_CLASS} h-9`
                  }
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{quickNext.label}</span>
                </button>
              )}

              {isOrgMode && isPlatformAdmin && (
                showOwnerStatusOverride ? (
                  <div className="flex w-full items-center gap-2 pt-1">
                    <div className="min-w-0 flex-1">
                      <CustomSelect
                        variant="field"
                        value={request.status}
                        ariaLabel="Ручная смена статуса (владелец)"
                        onChange={(val) => {
                          flushAllDrafts();
                          void onChangeStatus(request, val as RequestStatus);
                          setShowOwnerStatusOverride(false);
                        }}
                        options={statusOptions}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOwnerStatusOverride(false)}
                      className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                    >
                      Скрыть
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowOwnerStatusOverride(true)}
                    className={`${SECONDARY_PILL_BTN_CLASS} h-9`}
                  >
                    <span>Сменить статус (владелец)</span>
                  </button>
                )
              )}

              {!isOrgMode && onSendForApproval && (
                <button
                  type="button"
                  onClick={() => setIsApprovalFormOpen((prev) => !prev)}
                  className={`${SECONDARY_PILL_BTN_CLASS} h-9`}
                  title="Отправить заявку руководителю в приложение на согласование"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                  <span>Руководителю</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onExportExcel(request)}
                className={`${SECONDARY_PILL_BTN_CLASS} h-9`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#248A3D] dark:text-[#30D158]" />
                <span>Excel</span>
              </button>

              {allowDelete && (
                confirmDeleteId === request.id ? (
                  <div className="flex items-center gap-2 rounded-full border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-3 py-1 dark:border-[#FF453A]/35 dark:bg-[#FF453A]/15">
                    <span className="text-xs font-medium text-[#D70015] dark:text-[#FF6961]">
                      Удалить?
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDeleteRequest(request.id)}
                      className="rounded-full bg-[#FF3B30] px-2.5 py-0.5 text-xs font-semibold text-white"
                    >
                      Да
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                    >
                      Нет
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(request.id)}
                    className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3.5 text-xs font-medium text-[#D70015] whitespace-nowrap dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Удалить</span>
                  </button>
                )
              )}
            </div>
          </section>
          {/* Срочность, объект (цех) и ответственный поставщик */}
          <section className="ios-card grid grid-cols-1 gap-3 rounded-2xl p-3.5 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                Срочность заявки
              </label>
              <CustomSelect<RequestUrgency>
                variant="field"
                value={request.urgency ?? 'normal'}
                ariaLabel="Срочность заявки"
                onChange={(nextUrgency) => {
                  flushAllDrafts();
                  void onUpdateRequestMeta({
                    ...request,
                    urgency: nextUrgency,
                  });
                }}
                options={REQUEST_URGENCY_ORDER.map((u) => ({
                  value: u,
                  label: URGENCY_META[u].label,
                }))}
              />
            </div>

            {organization && activeOrgSites.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  Площадка
                </label>
                {currentUserRole === 'admin' ? (
                  <CustomSelect<string>
                    variant="field"
                    value={request.siteId || 'none'}
                    ariaLabel="Площадка"
                    onChange={(nextSite) => {
                      flushAllDrafts();
                      void onUpdateRequestMeta({
                        ...request,
                        siteId: nextSite === 'none' ? null : nextSite,
                        workshopId: null,
                      });
                    }}
                    options={[
                      { value: 'none', label: 'Без привязки к площадке' },
                      ...activeOrgSites.map((s) => ({
                        value: s.id,
                        label: s.name,
                      })),
                    ]}
                  />
                ) : (
                  <div className="rounded-xl border border-slate-900/[0.14] bg-slate-100 px-3 py-2 text-xs font-medium text-[#0F172A] dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-[#F5F5F7]">
                    {activeOrgSites.find((s) => s.id === request.siteId)?.name ??
                      'Без привязки к площадке'}
                  </div>
                )}
              </div>
            )}

            {organization &&
              request.siteId &&
              orgWorkshops.filter((w) => w.siteId === request.siteId).length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    Цех
                  </label>
                  <CustomSelect<string>
                    variant="field"
                    value={request.workshopId || 'none'}
                    ariaLabel="Цех"
                    onChange={(nextWorkshop) => {
                      flushAllDrafts();
                      void onUpdateRequestMeta({
                        ...request,
                        workshopId: nextWorkshop === 'none' ? null : nextWorkshop,
                      });
                    }}
                    options={[
                      { value: 'none', label: 'Без привязки к цеху' },
                      ...orgWorkshops
                        .filter((w) => w.siteId === request.siteId)
                        .map((w) => ({
                          value: w.id,
                          label: w.name,
                        })),
                    ]}
                  />
                </div>
              )}

            {organization && request.orgId && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  Ответственный поставщик
                </label>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    {buyerPerms.canSelectAnyBuyer ? (
                      <CustomSelect<string>
                        variant="field"
                        value={request.assignedBuyerId || 'none'}
                        ariaLabel="Назначить поставщика"
                        onChange={async (val) => {
                          if (!onAssignBuyer || val === 'empty_hint') return;
                          const owner = request.ownerId || currentUserId;
                          if (!owner) return;
                          setIsAssigningBuyer(true);
                          try {
                            await onAssignBuyer(
                              owner,
                              request.id,
                              val === 'none' ? null : val
                            );
                          } finally {
                            setIsAssigningBuyer(false);
                          }
                        }}
                        options={
                          buyerMembers.length === 0
                            ? [
                                {
                                  value: request.assignedBuyerId ? 'none' : 'empty_hint',
                                  label: 'В компании пока не добавлены поставщики',
                                },
                              ]
                            : [
                                { value: 'none', label: 'Не назначен (очередь)' },
                                ...buyerMembers.map((m) => {
                                  const baseName =
                                    m.fullName ||
                                    (m.loginId ? `@${m.loginId}` : m.email) ||
                                    'Поставщик';
                                  return {
                                    value: m.userId,
                                    label: baseName,
                                  };
                                }),
                              ]
                        }
                      />
                    ) : (
                      <div className="rounded-xl border border-slate-900/[0.14] bg-slate-100 px-3 py-2 text-xs font-medium text-[#0F172A] dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-[#F5F5F7]">
                        {request.assignedBuyerName || 'Не назначен'}
                      </div>
                    )}
                  </div>

                  {buyerPerms.canClaimUnassigned && currentUserId && (
                    <button
                      type="button"
                      disabled={isAssigningBuyer}
                      onClick={async () => {
                        if (!onAssignBuyer) return;
                        const owner = request.ownerId || currentUserId;
                        setIsAssigningBuyer(true);
                        try {
                          await onAssignBuyer(owner, request.id, currentUserId);
                        } finally {
                          setIsAssigningBuyer(false);
                        }
                      }}
                      className={`${PRIMARY_BLUE_PILL_CLASS} h-[34px] shrink-0`}
                    >
                      Взять себе
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Запасной вариант копирования письма, если статус согласован, но автоотправка не сработала */}
          {approvalEmailFallback && approvalEmailFallback.requestId === request.id && (
            <section className="ios-card rounded-2xl border border-[#FF9500]/35 bg-[#FF9500]/[0.08] p-3.5 text-xs dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/[0.12]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 text-[#9A5200] dark:text-[#FFD60A]">
                  <strong>Заявка согласована</strong>, но письмо не отправлено:{' '}
                  {approvalEmailFallback.reason}.
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        `Тема: ${approvalEmailFallback.subject}\n\n${approvalEmailFallback.body}`,
                        'Текст письма о согласовании'
                      )
                    }
                    className="ios-pill-btn inline-flex h-7 items-center gap-1.5 rounded-full border border-[#FF9500]/40 bg-white px-3 text-xs font-semibold text-[#9A5200] transition hover:bg-amber-50 dark:border-[#FF9F0A]/40 dark:bg-white/[0.1] dark:text-[#FFD60A] dark:hover:bg-white/[0.16]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Скопировать текст письма</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setApprovalEmailFallback(null)}
                    aria-label="Скрыть уведомление о письме"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#9A5200] hover:bg-black/5 dark:text-[#FFD60A] dark:hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Единый блок «Следующий шаг» / прямое согласование руководителем */}
          {canDirectApproveInCard && onDirectDecideApproval ? (
            <section className="ios-card space-y-3 rounded-2xl border border-[#0062CC]/25 bg-[#0062CC]/[0.04] p-4 dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                  <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Требуется решение руководителя
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {firstPdfInvoice && (
                    <button
                      type="button"
                      onClick={() =>
                        void onOpenInvoiceFile(
                          request.id,
                          firstPdfInvoice.id,
                          firstPdfInvoice.storagePath,
                          request.ownerId
                        )
                      }
                      className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-white px-2.5 text-xs font-semibold text-[#0062CC] hover:bg-slate-50 dark:hover:bg-white/[0.14] dark:border-[#64D2FF]/30 dark:bg-white/[0.1] dark:text-[#64D2FF]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Открыть PDF-счёт</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                  <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-[#1C1C1E] tabular-nums dark:bg-white/[0.12] dark:text-[#F5F5F7]">
                    {effectiveInvoiceTotal > 0
                      ? `По счёту: ${formatCurrency(effectiveInvoiceTotal)}`
                      : `План: ${formatCurrency(itemsTotal)}`}
                  </span>
                </div>
              </div>

              {request.orgId && canViewBudgets && request.status === 'waiting_approval' && (
                !request.siteId ? (
                  <div className="flex items-start gap-2 rounded-2xl border border-[#FF9500]/30 bg-[#FF9500]/10 px-3 py-2 text-xs text-[#B25000] dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/15 dark:text-[#FFD60A]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Площадка не указана — сумма заявки не учитывается в бюджете площадок.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2 rounded-2xl border border-slate-900/[0.1] bg-white/75 p-3 text-xs dark:border-white/[0.1] dark:bg-white/[0.04]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                        <Wallet className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                        <span>
                          Бюджет площадки ({formatBudgetMonthLabel(effectiveBudgetMonth)})
                        </span>
                      </div>
                      {canManageBudgets && (
                        <div className="w-44">
                          <CustomSelect<string>
                            value={effectiveBudgetMonth}
                            onChange={(nextMonth) => {
                              void onUpdateRequestMeta({
                                ...request,
                                budgetMonth: nextMonth,
                              });
                            }}
                            variant="field"
                            ariaLabel="Месяц бюджета заявки"
                            options={budgetMonthOptions}
                          />
                        </div>
                      )}
                    </div>

                    {budgetWidgetSummary?.hasLimit && budgetWidgetSummary.summary ? (
                      <>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div>
                            <div className="text-[#64748B] dark:text-[#94A3B8]">Лимит</div>
                            <div className="font-mono font-semibold text-[#0F172A] tabular-nums dark:text-[#F5F5F7]">
                              {formatCurrency(budgetWidgetSummary.summary.limitAmount)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#64748B] dark:text-[#94A3B8]">Факт</div>
                            <div className="font-mono font-semibold text-[#0062CC] tabular-nums dark:text-[#64D2FF]">
                              {formatCurrency(budgetWidgetSummary.summary.factAmount)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#64748B] dark:text-[#94A3B8]">Резерв (с заявкой)</div>
                            <div className="font-mono font-semibold text-[#B25000] tabular-nums dark:text-[#FFD60A]">
                              {formatCurrency(budgetWidgetSummary.summary.reserveAmount)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#64748B] dark:text-[#94A3B8]">
                              {budgetWidgetSummary.summary.overrunAmount > 0 ? 'Перерасход' : 'Остаток'}
                            </div>
                            <div
                              className={`font-mono font-bold tabular-nums ${
                                budgetWidgetSummary.summary.overrunAmount > 0
                                  ? 'text-[#D70015] dark:text-[#FF6961]'
                                  : 'text-[#1B7A34] dark:text-[#30D158]'
                              }`}
                            >
                              {formatCurrency(
                                budgetWidgetSummary.summary.overrunAmount > 0
                                  ? budgetWidgetSummary.summary.overrunAmount
                                  : budgetWidgetSummary.summary.remainingAmount
                              )}
                            </div>
                          </div>
                        </div>

                        {budgetWidgetSummary.summary.overrunAmount > 0 && (
                          <div className="flex items-start gap-2 rounded-xl border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-2.5 py-2 text-xs font-medium text-[#D70015] dark:border-[#FF453A]/35 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              Согласование приведёт к превышению лимита на{' '}
                              <strong className="font-mono">
                                {formatCurrency(budgetWidgetSummary.summary.overrunAmount)}
                              </strong>
                              . При согласовании в историю добавится отметка о перерасходе.
                            </span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-[#64748B] dark:text-[#94A3B8]">
                        Лимит для этой площадки на {formatBudgetMonthLabel(effectiveBudgetMonth)} ещё не задан.
                      </div>
                    )}
                  </div>
                )
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto] sm:items-center">
                <input
                  type="text"
                  value={directApprovalComment}
                  onChange={(e) => setDirectApprovalComment(e.target.value)}
                  disabled={isSubmittingDirectDecision}
                  placeholder="Комментарий к решению (необязательно для согласования)"
                  className={FIELD_INPUT_CLASS}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingDirectDecision}
                    onClick={async () => {
                      const ownerId = request.ownerId || currentUserId;
                      if (!ownerId) return;
                      setIsSubmittingDirectDecision(true);
                      try {
                        const overrunAmount = budgetWidgetSummary?.summary?.overrunAmount ?? 0;
                        const siteNameForBudget =
                          orgSites.find((s) => s.id === request.siteId)?.name || 'площадки';
                        const overrunTag =
                          overrunAmount > 0
                            ? `Согласовано сверх бюджета «${siteNameForBudget}» (${formatBudgetMonthLabel(effectiveBudgetMonth)}, перерасход ${formatCurrency(overrunAmount)})`
                            : '';
                        const commentSnapshot = overrunTag
                          ? directApprovalComment.trim()
                            ? `${directApprovalComment.trim()} · ${overrunTag}`
                            : overrunTag
                          : directApprovalComment;
                        const ok = await onDirectDecideApproval(
                          ownerId,
                          request.id,
                          'approved',
                          commentSnapshot
                        );
                        if (ok) {
                          if (overrunTag) {
                            const nextNotes = request.notes?.includes(overrunTag)
                              ? request.notes
                              : [request.notes?.trim(), overrunTag].filter(Boolean).join('\n');
                            void onUpdateRequestMeta({
                              ...request,
                              budgetMonth: effectiveBudgetMonth,
                              notes: nextNotes,
                              statusHistory: [
                                ...(request.statusHistory ?? []),
                                {
                                  status: 'in_delivery',
                                  changedAt: new Date().toISOString(),
                                },
                              ],
                            });
                          }
                          setDirectApprovalComment('');
                          const siteName =
                            request.siteId
                              ? orgSites.find((s) => s.id === request.siteId)?.name
                              : undefined;
                          const workshopName =
                            request.workshopId
                              ? orgWorkshops.find((w) => w.id === request.workshopId)?.name
                              : undefined;
                          const emailDraft = buildApprovalNotificationEmail({
                            request,
                            siteName,
                            workshopName,
                            orgMembers,
                            currentUserId,
                            workspacePrefs,
                            decisionComment: commentSnapshot,
                            signature: getEmailSignature(),
                          });

                          if (emailDraft.toEmails.length === 0) {
                            setApprovalEmailFallback({
                              requestId: request.id,
                              reason: 'не найдены email поставщика или автора заявки в компании',
                              subject: emailDraft.subject,
                              body: emailDraft.body,
                            });
                            onNotify?.(
                              'Заявка согласована, но письмо не отправлено: не найдены email получателей',
                              'info'
                            );
                          } else if (!hasYandexMailAutoConfig()) {
                            setApprovalEmailFallback({
                              requestId: request.id,
                              reason: 'Яндекс.Почта не настроена в Настройках → Почта',
                              subject: emailDraft.subject,
                              body: emailDraft.body,
                            });
                            onNotify?.(
                              'Заявка согласована, но письмо не отправлено: Яндекс.Почта не настроена',
                              'info'
                            );
                          } else {
                            try {
                              const currentMember = orgMembers.find(
                                (m) => m.userId === currentUserId
                              );
                              await sendYandexSmtpEmail({
                                to: emailDraft.toEmails,
                                subject: emailDraft.subject,
                                text: emailDraft.body,
                                senderName: currentMember?.fullName || undefined,
                              });
                              await logRequestEmail({
                                requestOwnerId: ownerId,
                                requestId: request.id,
                                toEmails: emailDraft.toEmails,
                                ccEmails: [],
                                subject: emailDraft.subject,
                                body: emailDraft.body,
                                attachments: [],
                                deliveryMode: 'smtp_auto',
                              }).catch(() => null);
                              setApprovalEmailFallback(null);
                              onNotify?.(
                                'Заявка согласована и письмо отправлено по почте',
                                'success'
                              );
                            } catch (mailErr) {
                              const reason =
                                mailErr instanceof Error
                                  ? mailErr.message
                                  : 'ошибка отправки письма';
                              setApprovalEmailFallback({
                                requestId: request.id,
                                reason,
                                subject: emailDraft.subject,
                                body: emailDraft.body,
                              });
                              onNotify?.(
                                `Заявка согласована, но письмо не отправлено: ${reason}`,
                                'info'
                              );
                            }
                          }
                        }
                      } finally {
                        setIsSubmittingDirectDecision(false);
                      }
                    }}
                    className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#248A3D] px-4 text-xs font-semibold text-white transition hover:bg-[#1E7A34] disabled:opacity-50 dark:bg-[#30D158] dark:text-[#0B1C0E]"
                  >
                    {isSubmittingDirectDecision ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>Согласовать заявку</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSubmittingDirectDecision}
                    onClick={async () => {
                      const ownerId = request.ownerId || currentUserId;
                      if (!ownerId) return;
                      setIsSubmittingDirectDecision(true);
                      try {
                        const ok = await onDirectDecideApproval(
                          ownerId,
                          request.id,
                          'changes_requested',
                          directApprovalComment
                        );
                        if (ok) setDirectApprovalComment('');
                      } finally {
                        setIsSubmittingDirectDecision(false);
                      }
                    }}
                    className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-3.5 text-xs font-semibold text-[#C41E14] transition hover:bg-[#FF3B30]/16 disabled:opacity-50 dark:border-[#FF453A]/35 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                  >
                    <ApprovalResetIcon className="h-3.5 w-3.5" />
                    <span>На доработку</span>
                  </button>
                </div>
              </div>
            </section>
          ) : nextAction.isMyTurn && nextAction.buttonLabel ? (
            <section
              className={`ios-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 ${
                nextAction.tone === 'green'
                  ? 'border-[#34C759]/30 bg-[#34C759]/[0.06] dark:border-[#30D158]/35 dark:bg-[#30D158]/[0.08]'
                  : nextAction.tone === 'amber'
                    ? 'border-[#E5A400]/35 bg-[#FFCC00]/[0.08] dark:border-[#FFD60A]/35 dark:bg-[#FFD60A]/[0.08]'
                    : 'border-[#0062CC]/25 bg-[#0062CC]/[0.05] dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.09]'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-white/85 px-2 py-0.5 text-xs font-semibold text-[#0062CC] dark:bg-white/[0.12] dark:text-[#64D2FF]">
                    Действие
                  </span>
                  <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {nextAction.title}
                  </span>
                </div>
                <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                  {nextAction.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {nextAction.kind === 'send_to_supply' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenEmailTemplates(request)}
                      className={`${PRIMARY_BLUE_PILL_CLASS} h-9`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{nextAction.buttonLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onChangeStatus(request, 'waiting_invoice')}
                      className={`${SECONDARY_PILL_BTN_CLASS} h-9`}
                    >
                      <span>Просто в работу</span>
                    </button>
                  </>
                )}

                {nextAction.kind === 'take_in_work' && onAssignBuyer && currentUserId && (
                  <button
                    type="button"
                    disabled={isAssigningBuyer}
                    onClick={async () => {
                      const owner = request.ownerId || currentUserId;
                      setIsAssigningBuyer(true);
                      try {
                        await onAssignBuyer(owner, request.id, currentUserId);
                      } finally {
                        setIsAssigningBuyer(false);
                      }
                    }}
                    className={`${PRIMARY_BLUE_PILL_CLASS} h-9`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isAssigningBuyer ? 'Назначаем…' : nextAction.buttonLabel}</span>
                  </button>
                )}

                {nextAction.kind === 'attach_invoice' && (
                  <button
                    type="button"
                    disabled={isParsingInvoice}
                    onClick={() => pdfInputRef.current?.click()}
                    className={`${PRIMARY_BLUE_PILL_CLASS} h-9`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{isParsingInvoice ? 'Распознаём…' : nextAction.buttonLabel}</span>
                  </button>
                )}

                {nextAction.kind === 'send_to_director' && (
                  <>
                    <button
                      type="button"
                      disabled={isQuickSendingApproval}
                      onClick={async () => {
                        if (isOrgMode && onSendForApproval) {
                          if (!preferredDirectorMember) {
                            setIsQuickSendingApproval(true);
                            try {
                              await onChangeStatus(request, 'waiting_approval');
                              onDismissApprovalPrompt();
                              onNotify?.(
                                'В компании пока нет активного руководителя — заявка переведена в статус «На согласовании». Пригласите руководителя в разделе «Компания».',
                                'info'
                              );
                            } finally {
                              setIsQuickSendingApproval(false);
                            }
                            return;
                          }
                          const targetType = preferredDirectorMember.loginId ? 'login' : 'email';
                          const targetValue = preferredDirectorMember.loginId
                            ? normalizeLoginId(preferredDirectorMember.loginId)
                            : (preferredDirectorMember.email ?? '').trim();
                          if (!targetValue) {
                            setIsApprovalFormOpen(true);
                            return;
                          }
                          const hasAttachedInvoiceFile = invoices.some((inv) =>
                            Boolean(inv.fileName || inv.storagePath)
                          );
                          const hasInvoiceRequisites = invoices.some(
                            (inv) =>
                              Boolean(inv.number.trim()) ||
                              (inv.amount !== undefined && inv.amount > 0)
                          );
                          if (!hasAttachedInvoiceFile && !hasInvoiceRequisites) {
                            onNotify?.(
                              'Сначала прикрепите PDF-файл счёта или укажите номер и сумму счёта',
                              'error'
                            );
                            return;
                          }
                          const approvalComment = hasAttachedInvoiceFile
                            ? invoiceSummary.invoiceNumber
                              ? `Счёт № ${invoiceSummary.invoiceNumber} прикреплён и готов к согласованию`
                              : 'Счёт прикреплён и готов к согласованию'
                            : invoiceSummary.invoiceNumber
                              ? `Данные счёта № ${invoiceSummary.invoiceNumber} заполнены (без PDF-файла), заявка готова к согласованию`
                              : 'Данные счёта заполнены (без PDF-файла), заявка готова к согласованию';

                          setIsQuickSendingApproval(true);
                          try {
                            await onSendForApproval(
                              request.id,
                              targetValue,
                              approvalComment,
                              targetType,
                              request.ownerId ?? null
                            );
                            onDismissApprovalPrompt();
                          } finally {
                            setIsQuickSendingApproval(false);
                          }
                        } else {
                          void onChangeStatus(request, 'waiting_approval');
                          onDismissApprovalPrompt();
                        }
                      }}
                      className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#248A3D] px-4 text-xs font-semibold text-white transition hover:bg-[#1E7A34] disabled:opacity-50 dark:bg-[#30D158] dark:text-[#0B1C0E]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>
                        {isQuickSendingApproval ? 'Отправка…' : nextAction.buttonLabel}
                      </span>
                    </button>
                    {isOrgMode && onSendForApproval && (
                      <button
                        type="button"
                        onClick={() => setIsApprovalFormOpen((prev) => !prev)}
                        className="text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white"
                      >
                        Выбрать получателя
                      </button>
                    )}
                  </>
                )}

                {nextAction.kind === 'director_decide' && (
                  <button
                    type="button"
                    onClick={() => void onChangeStatus(request, 'in_delivery')}
                    className={`${PRIMARY_BLUE_PILL_CLASS} h-9`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Согласовать → В поставку</span>
                  </button>
                )}

                {nextAction.kind === 'set_delivery_eta' && canSetDeliveryEta && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                      Срок поставки:
                    </span>
                    {[3, 5, 7, 14].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => applyDeliveryDate(addDaysIso(d))}
                        className="ios-pill-btn inline-flex h-8 items-center rounded-full border border-[#0062CC]/25 bg-white px-2.5 text-xs font-semibold text-[#0062CC] transition hover:bg-slate-50 dark:border-[#64D2FF]/30 dark:bg-white/[0.1] dark:text-[#64D2FF] dark:hover:bg-white/[0.16]"
                      >
                        +{d} дн.
                      </button>
                    ))}
                  </div>
                )}

                {nextAction.kind === 'confirm_receipt' && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canSetDeliveryEta && !expectedDeliveryDateDraft && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                          Срок поставки:
                        </span>
                        {[3, 5, 7, 14].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => applyDeliveryDate(addDaysIso(d))}
                            className="ios-pill-btn inline-flex h-8 items-center rounded-full border border-[#0062CC]/25 bg-white px-2.5 text-xs font-semibold text-[#0062CC] transition hover:bg-slate-50 dark:border-[#64D2FF]/30 dark:bg-white/[0.1] dark:text-[#64D2FF] dark:hover:bg-white/[0.16]"
                          >
                            +{d} дн.
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        flushAllDrafts();
                        const completed = changeRequestStatus(
                          applyToggleAllItemsReceived(request, true),
                          'completed'
                        );
                        void onUpdateRequest(completed).then(() => {
                          onNotify?.('Все позиции отмечены, заявка закрыта и перенесена в архив', 'success');
                        });
                      }}
                      className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#248A3D] px-4 text-xs font-semibold text-white transition hover:bg-[#1E7A34] dark:bg-[#30D158] dark:text-[#0B1C0E]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{nextAction.buttonLabel}</span>
                    </button>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <section className="ios-card flex items-center justify-between gap-2.5 rounded-2xl px-4 py-2.5 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  {nextAction.title}
                </span>
                <span className="ml-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  · {nextAction.description}
                </span>
              </div>
            </section>
          )}

          {/* Панель отправки на согласование руководителю */}
          {isApprovalFormOpen && onSendForApproval && (
            <section className="ios-card space-y-3 rounded-2xl border border-[#0062CC]/20 p-4 dark:border-[#0A84FF]/30">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                  <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Отправить руководителю в приложение
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsApprovalFormOpen(false)}
                  className="text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white"
                >
                  Отмена
                </button>
              </div>

              {!isCloudAccount ? (
                <div className="rounded-xl bg-[#FF9500]/12 px-3 py-2.5 text-xs text-[#B25000] dark:bg-[#FF9F0A]/15 dark:text-[#FFD60A]">
                  Отправка на согласование и уведомления работают только при входе в
                  облачный аккаунт.
                </div>
              ) : (
                <>
                  {isOrgMode && !hasActiveDirector && (
                    <div className="rounded-xl bg-[#FF9500]/12 px-3 py-2.5 text-xs text-[#B25000] dark:bg-[#FF9F0A]/15 dark:text-[#FFD60A]">
                      В этой компании пока нет активного участника с ролью «Руководитель».
                      Пригласите руководителя в разделе «Компания», либо выберите получателя вручную.
                    </div>
                  )}
                  <div className="inline-flex rounded-full border border-slate-900/[0.1] bg-slate-900/[0.05] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => {
                        setApprovalTargetType('login');
                        setApproverTargetInput(getPreferredApproverTarget('login'));
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        approvalTargetType === 'login'
                          ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                          : 'text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white'
                      }`}
                    >
                      По логину
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setApprovalTargetType('email');
                        setApproverTargetInput(getPreferredApproverTarget('email'));
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        approvalTargetType === 'email'
                          ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                          : 'text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white'
                      }`}
                    >
                      По email
                    </button>
                  </div>

                  {approvalTargetType === 'login' &&
                    (contactsWithLogin.length > 0 || orgDirectorLoginChips.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Участники:
                        </span>
                        {orgDirectorLoginChips.map((chip) => {
                          const isSelected =
                            normalizeLoginId(approverTargetInput) === chip.value;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setApproverTargetInput(chip.value)}
                              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                                isSelected
                                  ? 'bg-[#0062CC] text-white dark:bg-[#0A84FF]'
                                  : 'bg-[#0062CC]/10 text-[#0058B8] hover:bg-[#0062CC]/18 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]'
                              }`}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                        {contactsWithLogin.map((contact) => {
                          const contactLogin = normalizeLoginId(contact.loginId);
                          if (orgDirectorLoginChips.some((c) => c.value === contactLogin)) {
                            return null;
                          }
                          const isSelected =
                            normalizeLoginId(approverTargetInput) === contactLogin;
                          return (
                            <button
                              key={contact.id}
                              type="button"
                              onClick={() => setApproverTargetInput(contactLogin)}
                              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                                isSelected
                                  ? 'bg-[#0062CC] text-white dark:bg-[#0A84FF]'
                                  : 'bg-slate-900/[0.06] text-[#1C1C1E] hover:bg-slate-900/[0.1] dark:bg-white/[0.1] dark:text-[#F5F5F7] dark:hover:bg-white/[0.16]'
                              }`}
                            >
                              {contact.firstName || contact.position || contactLogin} · @
                              {contactLogin}
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {approvalTargetType === 'email' &&
                    (contactsWithEmail.length > 0 || orgDirectorEmailChips.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Участники:
                        </span>
                        {orgDirectorEmailChips.map((chip) => {
                          const isSelected =
                            approverTargetInput.trim().toLowerCase() ===
                            chip.value.toLowerCase();
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setApproverTargetInput(chip.value)}
                              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                                isSelected
                                  ? 'bg-[#0062CC] text-white dark:bg-[#0A84FF]'
                                  : 'bg-[#0062CC]/10 text-[#0058B8] hover:bg-[#0062CC]/18 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]'
                              }`}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                        {contactsWithEmail.map((contact) => {
                          const contactEmail = contact.email?.trim() ?? '';
                          if (
                            orgDirectorEmailChips.some(
                              (c) => c.value.toLowerCase() === contactEmail.toLowerCase()
                            )
                          ) {
                            return null;
                          }
                          const isSelected =
                            approverTargetInput.trim().toLowerCase() ===
                            contactEmail.toLowerCase();
                          return (
                            <button
                              key={contact.id}
                              type="button"
                              onClick={() => setApproverTargetInput(contactEmail)}
                              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                                isSelected
                                  ? 'bg-[#0062CC] text-white dark:bg-[#0A84FF]'
                                  : 'bg-slate-900/[0.06] text-[#1C1C1E] hover:bg-slate-900/[0.1] dark:bg-white/[0.1] dark:text-[#F5F5F7] dark:hover:bg-white/[0.16]'
                              }`}
                            >
                              {contact.firstName || contact.position || contactEmail} ·{' '}
                              {contactEmail}
                            </button>
                          );
                        })}
                      </div>
                    )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {approvalTargetType === 'login' ? (
                      <div className="relative">
                        <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                          @
                        </span>
                        <input
                          type="text"
                          value={approverTargetInput}
                          onChange={(e) => setApproverTargetInput(e.target.value)}
                          spellCheck={false}
                          placeholder="Логин руководителя (напр. ivanov_s)"
                          className={`${FIELD_INPUT_CLASS} pl-7 font-mono`}
                        />
                      </div>
                    ) : (
                      <input
                        type="email"
                        value={approverTargetInput}
                        onChange={(e) => setApproverTargetInput(e.target.value)}
                        placeholder="Email аккаунта руководителя в приложении"
                        className={FIELD_INPUT_CLASS}
                      />
                    )}
                    <input
                      type="text"
                      value={approvalCommentInput}
                      onChange={(e) => setApprovalCommentInput(e.target.value)}
                      placeholder="Комментарий (необязательно)"
                      className={FIELD_INPUT_CLASS}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                      Руководитель увидит только эту заявку (позиции, суммы, счета и
                      Excel) во вкладке «Согласование».
                    </p>
                    <button
                      type="button"
                      disabled={isSendingApproval || !approverTargetInput.trim()}
                      onClick={async () => {
                        setIsSendingApproval(true);
                        try {
                          const targetValue =
                            approvalTargetType === 'login'
                              ? normalizeLoginId(approverTargetInput)
                              : approverTargetInput.trim();
                          const ok = await onSendForApproval(
                            request.id,
                            targetValue,
                            approvalCommentInput.trim(),
                            approvalTargetType,
                            request.ownerId ?? null
                          );
                          if (ok) {
                            setIsApprovalFormOpen(false);
                            setApprovalCommentInput('');
                          }
                        } finally {
                          setIsSendingApproval(false);
                        }
                      }}
                      className={`${PRIMARY_BLUE_PILL_CLASS} h-9 disabled:opacity-50`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>
                        {isSendingApproval ? 'Отправка…' : 'Отправить на согласование'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </section>
            )}

          {/* Текущий статус согласования в приложении */}
          {latestApproval &&
            canDisplayApprovalDecision(request, latestApproval, orgMembers) && (
            <section
              className={`ios-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-4 py-3 ${
                latestApproval.status === 'approved'
                  ? 'border-[#34C759]/30 bg-[#34C759]/[0.06] dark:border-[#30D158]/35 dark:bg-[#30D158]/[0.08]'
                  : latestApproval.status === 'changes_requested'
                    ? 'border-[#FF3B30]/30 bg-[#FF3B30]/[0.06] dark:border-[#FF453A]/35 dark:bg-[#FF453A]/[0.08]'
                    : 'border-[#FF9500]/30 bg-[#FF9500]/[0.06] dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/[0.08]'
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                {latestApproval.status === 'approved' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B7A34] dark:text-[#30D158]" />
                ) : latestApproval.status === 'changes_requested' ? (
                  <ApprovalResetIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#C41E14] dark:text-[#FF6961]" />
                ) : (
                  <ApprovalClockIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#B25000] dark:text-[#FFD60A]" />
                )}

                <div className="min-w-0 space-y-0.5 text-xs">
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {latestApproval.status === 'approved'
                      ? `Согласовано: ${formatApprovalTargetLabel(latestApproval)}`
                      : latestApproval.status === 'changes_requested'
                        ? `Возвращено на доработку: ${formatApprovalTargetLabel(latestApproval)}`
                        : `Ожидает согласования: ${formatApprovalTargetLabel(latestApproval)}`}
                  </div>
                  {latestApproval.decisionComment && (
                    <div className="text-[#3A3A3C] dark:text-[#E5E5EA]">
                      Комментарий руководителя: {latestApproval.decisionComment}
                    </div>
                  )}
                  <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                    {latestApproval.decidedAt
                      ? `Решение от ${formatApprovalDateTime(latestApproval.decidedAt)}`
                      : `Отправлено ${formatApprovalDateTime(latestApproval.createdAt)}`}
                  </div>
                </div>
              </div>

              {latestApproval.status === 'changes_requested' && onSendForApproval && (
                <button
                  type="button"
                  onClick={() => setIsApprovalFormOpen(true)}
                  className={`${SECONDARY_PILL_BTN_CLASS} h-8`}
                >
                  <Send className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                  <span>Отправить повторно</span>
                </button>
              )}
            </section>
            )}

          {isOrgMode &&
            request.status === 'waiting_approval' &&
            !hasActiveDirector &&
            (!latestApproval ||
              !canDisplayApprovalDecision(request, latestApproval, orgMembers)) && (
              <section className="ios-card flex items-start gap-2.5 rounded-2xl border border-[#FF9500]/30 bg-[#FF9500]/[0.06] px-4 py-3 text-xs dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/[0.08]">
                <ApprovalClockIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#B25000] dark:text-[#FFD60A]" />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Руководитель ещё не вступил в компанию
                  </div>
                  <div className="text-[#475569] dark:text-[#CBD5E1]">
                    В этой компании пока нет активного участника с ролью «Руководитель».
                    Пригласите руководителя в разделе «Компания», чтобы он мог согласовать заявку.
                  </div>
                </div>
              </section>
            )}

          {invoiceParseWarning && (
            <div className="rounded-2xl border border-[#FF9500]/30 bg-[#FF9500]/10 px-4 py-2.5 text-xs text-[#B25000] dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/15 dark:text-[#FFB340]">
              {invoiceParseWarning}
            </div>
          )}

          {/* Секция «Счета по заявке» */}
          <section
            onDragOver={(e) => {
              if (!canEditInvoices) return;
              e.preventDefault();
              setIsPdfDragging(true);
            }}
            onDragLeave={() => setIsPdfDragging(false)}
            onDrop={handlePdfDrop}
            className={`ios-card space-y-3.5 rounded-2xl p-4 transition ${
              isPdfDragging ? 'border-[#0062CC] ring-2 ring-[#0062CC]/25 dark:border-[#0A84FF]' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <ReceiptText className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Счета по заявке
                </h3>
                {invoices.length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-xs font-medium text-[#475569] tabular-nums dark:bg-white/[0.08] dark:text-[#CBD5E1]">
                    {invoices.length} шт. · {formatCurrency(invoiceTotalAmount)}
                  </span>
                )}
                {paidInvoicesCount > 0 && (
                  <span className="inline-flex items-center rounded-full bg-[#34C759]/15 px-2.5 py-0.5 text-xs font-medium text-[#1B7A34] tabular-nums dark:bg-[#30D158]/20 dark:text-[#30D158]">
                    Оплачено: {paidInvoicesCount} из {invoices.length}
                  </span>
                )}
              </div>

              {canEditInvoices && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept=".pdf,.xlsx,.xls,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void onAttachInvoiceFile(request, file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={isParsingInvoice}
                    onClick={() => pdfInputRef.current?.click()}
                    className={`${PRIMARY_BLUE_PILL_CLASS} h-8`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{isParsingInvoice ? 'Распознавание…' : 'Прикрепить PDF / скан'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onAddManualInvoice(request)}
                    className={`${SECONDARY_PILL_BTN_CLASS} h-8`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Добавить счёт</span>
                  </button>
                </div>
              )}
            </div>

            {invoices.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center text-xs font-medium text-[#475569] dark:border-white/[0.14] dark:bg-white/[0.03] dark:text-[#CBD5E1]">
                {canEditInvoices
                  ? 'Счета ещё не прикреплены. Перетащите PDF / скан счёта сюда или добавьте вручную.'
                  : 'Счета ещё не прикреплены поставщиком.'}
              </div>
            ) : (
              <div className="space-y-3">
                {invoices.map((inv, idx) => {
                  const draft = invoiceDrafts[inv.id] ?? {
                    number: inv.number ?? '',
                    supplier: inv.supplier ?? '',
                    amount:
                      inv.amount !== undefined && !Number.isNaN(inv.amount)
                        ? String(inv.amount)
                        : '',
                  };

                  return (
                    <div
                      key={inv.id}
                      className="space-y-3 rounded-2xl border border-slate-900/[0.14] bg-slate-50/90 p-3.5 dark:border-white/[0.1] dark:bg-white/[0.035]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-[#0F172A] dark:border-transparent dark:bg-white/[0.12] dark:text-[#F5F5F7]">
                            Счёт #{idx + 1}
                          </span>
                          {inv.fileName ? (
                            <button
                              type="button"
                              onClick={() =>
                                void onOpenInvoiceFile(
                                  request.id,
                                  inv.id,
                                  inv.storagePath,
                                  request.ownerId
                                )
                              }
                              className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{inv.fileName}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </button>
                          ) : (
                            <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                              Без PDF-файла
                            </span>
                          )}
                        </div>

                        {canEditInvoices && (
                          <div className="flex items-center gap-1.5">
                            <input
                              ref={(el) => {
                                perInvoiceInputRefs.current[inv.id] = el;
                              }}
                              type="file"
                              accept=".pdf,.xlsx,.xls,.png,.jpg,.jpeg"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void onAttachInvoiceFile(request, file, inv.id);
                                e.target.value = '';
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => perInvoiceInputRefs.current[inv.id]?.click()}
                              className={`${SECONDARY_PILL_BTN_CLASS} h-7 px-3 text-xs`}
                            >
                              <span>{inv.fileName ? 'Заменить PDF' : 'Прикрепить PDF'}</span>
                            </button>

                            {confirmDeleteInvoiceId === inv.id ? (
                              <div className="flex items-center gap-1.5 rounded-full bg-[#FF3B30]/12 px-2.5 py-0.5 text-xs dark:bg-[#FF453A]/18">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteInvoiceId(null);
                                    void onDeleteInvoice(request, inv.id);
                                  }}
                                  className="font-semibold text-[#D70015] hover:underline dark:text-[#FF6961]"
                                >
                                  Удалить
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteInvoiceId(null)}
                                  className="text-[#475569] dark:text-[#CBD5E1]"
                                >
                                  Отмена
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteInvoiceId(inv.id)}
                                title="Удалить счёт"
                                aria-label="Удалить счёт"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#475569] dark:text-[#CBD5E1] transition hover:bg-[#FF3B30]/12 hover:text-[#D70015] dark:hover:bg-[#FF453A]/18 dark:hover:text-[#FF6961]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        <label className="block space-y-1">
                          <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                            Номер счёта
                          </span>
                          <input
                            type="text"
                            disabled={!canEditInvoices}
                            value={draft.number}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvoiceDrafts((prev) => ({
                                ...prev,
                                [inv.id]: { ...draft, number: val },
                              }));
                              scheduleInvoiceSave(inv.id);
                            }}
                            onBlur={() => flushInvoiceDraft(inv.id)}
                            placeholder="Например, УТ-1415"
                            className={`${FIELD_INPUT_CLASS} disabled:opacity-80`}
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                            Поставщик
                          </span>
                          <input
                            type="text"
                            disabled={!canEditInvoices}
                            value={draft.supplier}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvoiceDrafts((prev) => ({
                                ...prev,
                                [inv.id]: { ...draft, supplier: val },
                              }));
                              scheduleInvoiceSave(inv.id);
                            }}
                            onBlur={() => flushInvoiceDraft(inv.id)}
                            placeholder="ЭТМ / Русский Свет"
                            className={`${FIELD_INPUT_CLASS} disabled:opacity-80`}
                          />
                          {canEditInvoices && orgSuppliers.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {orgSuppliers.slice(0, 6).map((sup) => (
                                <button
                                  key={sup.id}
                                  type="button"
                                  onClick={() => {
                                    const nextDraft = { ...draft, supplier: sup.name };
                                    setInvoiceDrafts((prev) => ({
                                      ...prev,
                                      [inv.id]: nextDraft,
                                    }));
                                    void onUpdateInvoice(request, inv.id, { supplier: sup.name });
                                  }}
                                  className={`rounded-full border px-2 py-0.5 text-xs transition ${
                                    draft.supplier.trim().toLowerCase() === sup.name.trim().toLowerCase()
                                      ? 'border-[#0062CC]/40 bg-[#0062CC]/15 font-semibold text-[#0062CC] dark:border-[#64D2FF]/40 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]'
                                      : 'border-slate-900/[0.12] bg-white/80 text-[#475569] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]'
                                  }`}
                                >
                                  {sup.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </label>

                        <label className="block space-y-1">
                          <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                            Сумма (₽)
                          </span>
                          <input
                            type="number"
                            disabled={!canEditInvoices}
                            min={0}
                            step="0.01"
                            value={draft.amount}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvoiceDrafts((prev) => ({
                                ...prev,
                                [inv.id]: { ...draft, amount: val },
                              }));
                              scheduleInvoiceSave(inv.id);
                            }}
                            onBlur={() => flushInvoiceDraft(inv.id)}
                            placeholder="0.00"
                            className={`${FIELD_INPUT_CLASS} font-mono tabular-nums disabled:opacity-80`}
                          />
                        </label>

                        <div className="space-y-1">
                          <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                            Статус оплаты
                          </span>
                          {canEditInvoices ? (
                            <CustomSelect
                              value={inv.paymentStatus}
                              onChange={(val) =>
                                void onUpdateInvoice(request, inv.id, {
                                  paymentStatus: val as InvoicePaymentStatus,
                                })
                              }
                              options={PAYMENT_STATUS_OPTIONS}
                            />
                          ) : (
                            <div className="flex h-9 items-center rounded-xl border border-slate-900/[0.12] bg-white px-3 text-xs font-medium text-[#0F172A] opacity-80 dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]">
                              {PAYMENT_STATUS_OPTIONS.find((opt) => opt.value === inv.paymentStatus)
                                ?.label ?? 'Не оплачен'}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Итоги по счетам и заявке */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5 text-xs text-[#475569] dark:border-white/[0.08] dark:text-[#CBD5E1]">
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span>
                  Сумма по заявке:{' '}
                  <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {formatCurrency(itemsTotal)}
                  </strong>
                </span>
                <span>
                  Сумма по счёту:{' '}
                  <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {effectiveInvoiceTotal > 0 ? formatCurrency(effectiveInvoiceTotal) : '—'}
                  </strong>
                </span>
                {invoiceDelta !== null && Math.abs(invoiceDelta) >= 1 && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      invoiceDelta > 0
                        ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                        : 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                    }`}
                  >
                    Разница: {invoiceDelta > 0 ? '+' : ''}
                    {formatCurrency(invoiceDelta)}
                    {invoiceDeltaPercent !== null && invoiceDeltaPercent !== 0
                      ? ` (${invoiceDeltaPercent > 0 ? '+' : ''}${invoiceDeltaPercent}%)`
                      : ''}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  onCopyText(
                    invoiceSummary.invoiceNumber || request.invoiceNumber || request.id,
                    'Номер счёта скопирован'
                  )
                }
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-[#0062CC] transition hover:bg-[#0062CC]/10 dark:text-[#64D2FF] dark:hover:bg-[#0A84FF]/15"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Копировать № счёта</span>
              </button>
            </div>
          </section>

          {/* Метаданные: Ожидаемая дата поставки, Письмо / Почта, Примечание */}
          <section className="ios-card grid grid-cols-1 gap-3.5 rounded-2xl p-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="req-expected-date"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                  <span>Плановая дата поставки</span>
                </label>
                <div className="flex items-center gap-2">
                  {expectedDeliveryDateDraft && deliveryDaysLeft !== null && (
                    <span className="rounded-full bg-[#0062CC]/10 px-2 py-0.5 text-xs font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
                      {deliveryDaysLeft === 0 ? 'Сегодня' : `≈ ${deliveryDaysLeft} дн.`}
                    </span>
                  )}
                  {expectedDeliveryDateDraft && (
                    <button
                      type="button"
                      onClick={() => applyDeliveryDate('')}
                      className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#D70015] dark:hover:text-[#FF6961]"
                    >
                      Сбросить
                    </button>
                  )}
                </div>
              </div>
              <input
                id="req-expected-date"
                type="date"
                value={expectedDeliveryDateDraft}
                onChange={(e) => applyDeliveryDate(e.target.value)}
                className={FIELD_INPUT_CLASS}
              />
              {canSetDeliveryEta && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">Быстро:</span>
                  {[3, 5, 7, 14].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => applyDeliveryDate(addDaysIso(d))}
                      className="ios-pill-btn inline-flex h-7 items-center rounded-full border border-slate-900/[0.14] bg-white px-2.5 text-xs font-medium text-[#0F172A] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                    >
                      +{d} дн.
                    </button>
                  ))}
                </div>
              )}
              <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                {expectedDeliveryDateDraft
                  ? `Срок поставки: ${formatDeliveryEtaSummary(expectedDeliveryDateDraft)}. После изменения даты автор и руководитель получат уведомление.`
                  : 'После указания даты автор заявки и руководитель сразу получат уведомление о сроке поставки.'}
              </div>
            </div>

            <div className="space-y-1.5">
              {emailUrlDraft.trim() || showExtraLink ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="req-email-url"
                      className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                    >
                      Ссылка на письмо / переписку (необязательно)
                    </label>
                    {sanitizeExternalUrl(emailUrlDraft) && (
                      <a
                        href={sanitizeExternalUrl(emailUrlDraft)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                      >
                        <span>Открыть</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    id="req-email-url"
                    type="url"
                    value={emailUrlDraft}
                    onChange={(e) => {
                      setEmailUrlDraft(e.target.value);
                      scheduleMetaSave();
                    }}
                    onBlur={flushMetaDraft}
                    placeholder="https://mail.yandex.ru/..."
                    className={FIELD_INPUT_CLASS}
                  />
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowExtraLink(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] transition hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Добавить ссылку на письмо вручную</span>
                </button>
              )}
              <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                Создано: {formatDate(request.createdAt)} · Статус от {formatDate(request.statusUpdatedAt)}
              </div>
            </div>
          </section>

          {/* Журнал отправленных писем */}
          {emailLogs.length > 0 && (
            <section className="ios-card space-y-2.5 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Журнал писем по заявке ({emailLogs.length})
                </h3>
              </div>
              <div className="space-y-2">
                {emailLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2 text-xs dark:border-white/[0.09] dark:bg-white/[0.035]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {log.subject}
                      </span>
                      <span className="text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                        {formatApprovalDateTime(log.createdAt)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[#475569] dark:text-[#CBD5E1]">
                      <span>От: {log.senderName}</span>
                      {log.toEmails.length > 0 && <span>Кому: {log.toEmails.join(', ')}</span>}
                      {log.ccEmails.length > 0 && <span>Копия: {log.ccEmails.join(', ')}</span>}
                      {log.attachments.length > 0 && (
                        <span>Вложения: {log.attachments.join(', ')}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Живая лента комментариев и событий */}
          <RequestCommentsSection
            requestId={request.id}
            requestOwnerId={request.ownerId}
            currentUserId={currentUserId}
            orgMembers={orgMembers}
            isCloudAccount={isCloudAccount}
            legacyNotes={notesDraft}
            onChangeLegacyNotes={(val) => {
              setNotesDraft(val);
              scheduleMetaSave();
            }}
            onBlurLegacyNotes={flushMetaDraft}
            realtimeVersion={commentsRealtimeVersion}
            onNotify={onNotify}
          />

          {/* Позиции заявки */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Позиции заявки ({request.items.length})
                </h3>
                {request.items.length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-xs font-medium text-[#475569] tabular-nums dark:bg-white/[0.08] dark:text-[#CBD5E1]">
                    Получено: {receivedCount} из {request.items.length}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {request.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void onToggleAllItemsReceived(request, !allReceived)}
                    className={`${SECONDARY_PILL_BTN_CLASS} h-8`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#248A3D] dark:text-[#30D158]" />
                    <span>{allReceived ? 'Снять все отметки' : 'Отметить все полученными'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenAddItem}
                  className={`${PRIMARY_BLUE_PILL_CLASS} h-8`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Добавить позицию</span>
                </button>
              </div>
            </div>

            <ItemsDesktopTable
              items={request.items}
              allItemsCount={request.items.length}
              receivedItemsCount={receivedCount}
              onToggleReceived={(itemId, received) =>
                void onToggleItemReceived(request, itemId, received)
              }
              onChangeReceivedQuantity={(itemId, receivedQuantity) =>
                void onChangeReceivedQuantity(request, itemId, receivedQuantity)
              }
              onToggleAllReceived={(received) =>
                void onToggleAllItemsReceived(request, received)
              }
              onEditItem={onOpenEditItem}
              onDeleteItem={handleDeleteItem}
              onCopyText={onCopyText}
            />

            <ItemsMobileList
              items={request.items}
              onToggleReceived={(itemId, received) =>
                void onToggleItemReceived(request, itemId, received)
              }
              onChangeReceivedQuantity={(itemId, receivedQuantity) =>
                void onChangeReceivedQuantity(request, itemId, receivedQuantity)
              }
              onEditItem={onOpenEditItem}
              onDeleteItem={handleDeleteItem}
              onCopyText={onCopyText}
            />
          </section>
        </div>

        {/* Нижняя панель навигации на мобильных (выход и письмо под большим пальцем, с отступом над Home Indicator) */}
        <footer className="safe-bottom flex shrink-0 items-center gap-2.5 border-t border-black/[0.07] bg-white/85 px-4 pt-2.5 backdrop-blur-md md:hidden dark:border-white/[0.09] dark:bg-zinc-900/85">
          <button
            type="button"
            onClick={handleCloseDrawer}
            className={`${SECONDARY_PILL_BTN_CLASS} h-11 flex-1 text-[13px]`}
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Закрыть</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenEmailTemplates(request)}
            className={`${PRIMARY_BLUE_PILL_CLASS} h-11 flex-1 text-[13px]`}
          >
            <Mail className="h-4 w-4" />
            <span>Письмо</span>
          </button>
        </footer>
      </aside>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode;
}
