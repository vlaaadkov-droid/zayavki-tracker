export type RequestStatus =
  | 'draft'
  | 'waiting_invoice'
  | 'waiting_approval'
  | 'in_delivery'
  | 'partial'
  | 'completed'
  | 'rejected';

export type InvoicePaymentStatus = 'unpaid' | 'approved' | 'paid';

export interface RequestInvoice {
  id: string;
  number: string;
  supplier: string;
  amount?: number;
  fileName?: string;
  storagePath?: string;
  paymentStatus: InvoicePaymentStatus;
  createdAt: string;
}

export interface StatusHistoryEntry {
  status: RequestStatus;
  changedAt: string;
}

export interface RequestItem {
  id: string;
  section: string;
  name: string;
  specs: string;
  model: string;
  manufacturer: string;
  unit: string;
  quantity: number;
  receivedQuantity?: number;
  article: string;
  link: string;
  price: number;
  invoicePrice?: number;
  sum: number;
  priority: string;
  received: boolean;
}

export type RequestUrgency = 'emergency' | 'urgent' | 'normal';

export type OrgRole = 'admin' | 'director' | 'buyer' | 'initiator';

export interface Organization {
  id: string;
  name: string;
  settings?: Record<string, unknown>;
  createdBy?: string | null;
  canDelete?: boolean;
  createdAt: string;
}

export interface OrganizationSite {
  id: string;
  orgId: string;
  name: string;
  code: string;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface OrganizationWorkshop {
  id: string;
  orgId: string;
  siteId: string;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export interface MemberProfileDetails {
  fullName: string;
  position: string;
  avatarUrl?: string;
  phone?: string;
  telegram?: string;
  birthday?: string;
  workSchedule?: string;
  bio?: string;
}

export interface OrganizationMember {
  orgId: string;
  userId: string;
  role: OrgRole;
  fullName: string;
  position: string;
  siteId?: string | null;
  isActive: boolean;
  joinedAt: string;
  loginId?: string;
  email?: string;
  avatarUrl?: string;
  phone?: string;
  telegram?: string;
  birthday?: string;
  workSchedule?: string;
  bio?: string;
}

export interface OrganizationInvite {
  id: string;
  orgId: string;
  code: string;
  role: OrgRole;
  siteId?: string | null;
  label: string;
  maxUses: number;
  usesCount: number;
  expiresAt: string;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  role: OrgRole;
  siteId?: string | null;
  createdAt: string;
}

export interface OrganizationContextData {
  isPlatformAdmin: boolean;
  canCreateOrganization?: boolean;
  ownedOrganizationsCount?: number;
  organizations: OrganizationSummary[];
  organization: Organization | null;
  membership: OrganizationMember | null;
  members: OrganizationMember[];
  sites: OrganizationSite[];
  workshops?: OrganizationWorkshop[];
  invites: OrganizationInvite[];
  personalRequestsCount: number;
}

export interface InvitePreview {
  valid: boolean;
  orgId?: string;
  orgName?: string;
  role?: OrgRole;
  siteName?: string | null;
  label?: string;
  expiresAt?: string;
  alreadyMember?: boolean;
  error?: string;
}

export interface ProcurementRequest {
  id: string;
  ownerId?: string;
  orgId?: string | null;
  siteId?: string | null;
  workshopId?: string | null;
  urgency?: RequestUrgency;
  assignedBuyerId?: string | null;
  assignedBuyerName?: string;
  createdByName?: string;
  title: string;
  status: RequestStatus;
  statusUpdatedAt: string;
  createdAt: string;
  expectedDeliveryDate?: string;
  totalAmount: number;
  invoiceNumber?: string;
  invoiceAmount?: number;
  invoiceFileName?: string;
  excelFileName?: string;
  excelStoragePath?: string;
  invoices?: RequestInvoice[];
  emailUrl?: string;
  notes: string;
  budgetMonth?: string | null;
  statusHistory: StatusHistoryEntry[];
  items: RequestItem[];
}

export interface SiteBudget {
  id: string;
  orgId: string;
  siteId: string;
  periodMonth: string; // YYYY-MM
  limitAmount: number;
  updatedBy?: string | null;
  updatedAt?: string;
}

export type SlaLevel = 'none' | 'warning' | 'danger';

export interface SlaInfo {
  days: number;
  level: SlaLevel;
  hint?: string;
}

export type DashboardFilter =
  | 'all'
  | 'waiting_invoice'
  | 'waiting_approval'
  | 'in_delivery_or_partial'
  | 'overdue';

export type ListTab = 'active' | 'archive' | 'all';

export type StorageMode = 'local' | 'supabase';

export type AppView = 'home' | 'requests' | 'approvals' | 'budgets' | 'catalog' | 'company';

export interface CatalogItem {
  id: string;
  orgId?: string | null;
  dedupeKey: string;
  category: string;
  name: string;
  specs: string;
  model: string;
  manufacturer: string;
  unit: string;
  article: string;
  link: string;
  lastPrice: number;
  previousPrice?: number;
  priority: string;
  usageCount: number;
  totalQuantityOrdered: number;
  lastOrderedAt: string;
  favorite: boolean;
}

export type ContactRolePreset = 'supply' | 'director' | 'other';

export interface EmailContact {
  id: string;
  position: string;
  lastName: string;
  firstName: string;
  middleName: string;
  email?: string;
  loginId?: string;
  rolePreset: ContactRolePreset;
}

export type ApprovalTargetType = 'login' | 'email';

export type ApprovalStatus = 'pending' | 'approved' | 'changes_requested';

export interface RequestApproval {
  id: string;
  ownerId: string;
  requestId: string;
  ownerEmail: string;
  ownerLogin?: string;
  approverId?: string | null;
  approverEmail: string;
  approverLogin?: string;
  status: ApprovalStatus;
  requestComment: string;
  decisionComment: string;
  createdAt: string;
  decidedAt?: string | null;
}

export interface IncomingApprovalItem {
  approval: RequestApproval;
  request: ProcurementRequest | null;
}

export interface AppNotification {
  id: string;
  userId: string;
  actorEmail: string;
  type: 'approval_requested' | 'approval_approved' | 'approval_changes_requested' | string;
  requestId: string;
  requestOwnerId?: string | null;
  title: string;
  body: string;
  readAt?: string | null;
  archivedAt?: string | null;
  createdAt: string;
}

export interface RequestComment {
  id: string;
  requestOwnerId: string;
  requestId: string;
  orgId?: string | null;
  authorId: string;
  authorName: string;
  authorRole?: string;
  kind: 'comment' | 'system';
  body: string;
  createdAt: string;
}

export interface OrganizationSupplier {
  id: string;
  orgId: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  notes: string;
  createdAt: string;
}

export type EmailDeliveryMode = 'smtp_auto' | 'yandex_compose' | 'manual_copy';

export interface RequestEmailLog {
  id: string;
  requestOwnerId: string;
  requestId: string;
  orgId?: string | null;
  senderId: string;
  senderName: string;
  senderEmail: string;
  toEmails: string[];
  ccEmails: string[];
  subject: string;
  body: string;
  attachments: string[];
  deliveryMode: EmailDeliveryMode;
  createdAt: string;
}

export type MailProvider = 'yandex' | 'mailru' | 'gmail' | 'rambler' | 'custom';
export type SmtpPort = 465 | 587 | 2525;

export interface YandexMailConfig {
  address: string;
  appPassword: string;
  functionUrl: string;
  provider?: MailProvider;
  smtpHost?: string;
  smtpPort?: SmtpPort;
  smtpSecure?: boolean;
  smtpLogin?: string;
  senderName?: string;
  bccSelf?: boolean;
}

export interface WorkspacePreferences {
  supplyName: string;
  supplyGreeting: string;
  directorName: string;
  directorGreeting: string;
  emailContacts?: EmailContact[];
  supplyContactId?: string;
  directorContactId?: string;
  slaWaitingInvoiceWarn: number;
  slaWaitingInvoiceDanger: number;
  slaWaitingApprovalWarn: number;
  slaWaitingApprovalDanger: number;
  slaInDeliveryWarn: number;
  slaInDeliveryDanger: number;
  telegramChatId: string;
  telegramDigestEnabled: boolean;
}
