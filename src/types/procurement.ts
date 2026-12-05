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
  sum: number;
  priority: string;
  received: boolean;
}

export interface ProcurementRequest {
  id: string;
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
  statusHistory: StatusHistoryEntry[];
  items: RequestItem[];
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

export type AppView = 'requests' | 'approvals' | 'catalog';

export interface CatalogItem {
  id: string;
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
  createdAt: string;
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
