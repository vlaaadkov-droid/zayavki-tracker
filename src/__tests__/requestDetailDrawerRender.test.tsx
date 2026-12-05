import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RequestDetailDrawer } from '../components/RequestDetailDrawer';
import { WorkspacePrefsProvider } from '../contexts/WorkspacePrefsContext';
import type { ProcurementRequest } from '../types/procurement';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../utils/workspacePrefs';

const componentSources = import.meta.glob('../components/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const SAMPLE_REQUEST: ProcurementRequest = {
  id: 'REQ-2026-101',
  ownerId: 'user-1',
  orgId: 'org-1',
  siteId: 'site-1',
  urgency: 'urgent',
  title: 'Электрооборудование для цеха',
  status: 'waiting_approval',
  statusUpdatedAt: '2026-12-05T10:00:00Z',
  createdAt: '2026-12-05T09:00:00Z',
  totalAmount: 18500,
  notes: 'Просим согласовать в первую очередь',
  statusHistory: [
    {
      status: 'waiting_invoice',
      changedAt: '2026-12-05T09:00:00Z',
    },
    {
      status: 'waiting_approval',
      changedAt: '2026-12-05T10:00:00Z',
    },
  ],
  items: [
    {
      id: 'item-1',
      section: 'Электрика',
      name: 'Автоматический выключатель 16А',
      specs: 'C16, 3P',
      model: 'SH203',
      manufacturer: 'ABB',
      unit: 'шт',
      quantity: 5,
      article: 'ABB-16',
      link: '',
      price: 3700,
      sum: 18500,
      priority: 'Срочный',
      received: false,
      receivedQuantity: 0,
    },
  ],
  invoices: [
    {
      id: 'inv-1',
      number: 'СЧ-42',
      supplier: 'Агромакс',
      amount: 18500,
      fileName: 'schet-42.pdf',
      storagePath: 'org-1/REQ-2026-101/schet-42.pdf',
      paymentStatus: 'unpaid',
      createdAt: '2026-12-05T09:30:00Z',
    },
  ],
};

function makeDrawerProps(request: ProcurementRequest | null) {
  return {
    request,
    isParsingInvoice: false,
    showApprovalPrompt: false,
    invoiceParseWarning: null,
    onDismissApprovalPrompt: vi.fn(),
    onClose: vi.fn(),
    onUpdateRequest: vi.fn(async () => {}),
    onUpdateRequestMeta: vi.fn(async () => {}),
    onChangeStatus: vi.fn(async () => {}),
    onChangeReceivedQuantity: vi.fn(async () => {}),
    onToggleItemReceived: vi.fn(async () => {}),
    onToggleAllItemsReceived: vi.fn(async () => {}),
    onDeleteRequest: vi.fn(async () => {}),
    onDeleteItem: vi.fn(async () => {}),
    onAttachInvoiceFile: vi.fn(async () => {}),
    onAddManualInvoice: vi.fn(async () => {}),
    onUpdateInvoice: vi.fn(async () => {}),
    onDeleteInvoice: vi.fn(async () => {}),
    onOpenInvoiceFile: vi.fn(async () => {}),
    onExportExcel: vi.fn(),
    onOpenEmailTemplates: vi.fn(),
    onOpenAddItem: vi.fn(),
    onOpenEditItem: vi.fn(),
    onCopyText: vi.fn(),
    isCloudAccount: true,
    latestApproval: null,
    onSendForApproval: vi.fn(async () => true),
    onDirectDecideApproval: vi.fn(async () => true),
    onNotify: vi.fn(),
    organization: {
      id: 'org-1',
      name: 'ООО "Агрофирма Липецк"',
      createdAt: '2026-12-01T00:00:00Z',
    },
    orgSites: [
      {
        id: 'site-1',
        orgId: 'org-1',
        name: 'Птицефабрика Гнилуша',
        code: 'GN',
        isArchived: false,
        sortOrder: 0,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    orgMembers: [
      {
        orgId: 'org-1',
        userId: 'user-1',
        role: 'admin' as const,
        fullName: 'Владислав',
        position: 'Инженер',
        loginId: 'vladkov',
        email: 'vlaaadkov@gmail.com',
        isActive: true,
        joinedAt: '2026-12-01T00:00:00Z',
      },
    ],
    currentUserId: 'user-1',
    currentUserRole: 'admin' as const,
    onAssignBuyer: vi.fn(async () => true),
  };
}

describe('RequestDetailDrawer render & React Rules of Hooks guard', () => {
  it('renders cleanly both when request is null and when opened with full request details', () => {
    const closedHtml = renderToStaticMarkup(
      <WorkspacePrefsProvider value={DEFAULT_WORKSPACE_PREFERENCES}>
        <RequestDetailDrawer {...makeDrawerProps(null)} />
      </WorkspacePrefsProvider>
    );
    expect(closedHtml).toBe('');

    const openHtml = renderToStaticMarkup(
      <WorkspacePrefsProvider value={DEFAULT_WORKSPACE_PREFERENCES}>
        <RequestDetailDrawer {...makeDrawerProps(SAMPLE_REQUEST)} />
      </WorkspacePrefsProvider>
    );
    expect(openHtml).toContain('REQ-2026-101');
    expect(openHtml).toContain('Электрооборудование для цеха');
    expect(openHtml).toContain('1. Создана (Инженер)');
    expect(openHtml).toContain('Автоматический выключатель 16А');
  });

  it('never calls React hooks after an early return null inside exported components', () => {
    const entries = Object.entries(componentSources);
    expect(entries.length).toBeGreaterThan(10);
    const violations: string[] = [];

    for (const [filePath, content] of entries) {
      const lines = content.split(/\r?\n/);

      let inExportedComponent = false;
      let braceDepth = 0;
      let sawEarlyReturnNull = false;

      for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        if (!inExportedComponent && /^export function [A-Z]/.test(line)) {
          inExportedComponent = true;
          braceDepth = 0;
          sawEarlyReturnNull = false;
        }

        if (!inExportedComponent) continue;

        const openBraces = (line.match(/\{/g) || []).length;
        const closeBraces = (line.match(/\}/g) || []).length;
        braceDepth += openBraces - closeBraces;

        if (braceDepth <= 0) {
          inExportedComponent = false;
          sawEarlyReturnNull = false;
          continue;
        }

        if (braceDepth === 1 && /^\s*if\s*\([^)]+\)\s*return\s+null;/.test(line)) {
          sawEarlyReturnNull = true;
          continue;
        }

        if (sawEarlyReturnNull && /\buse[A-Z][A-Za-z0-9]*\s*\(/.test(line)) {
          violations.push(`${filePath}:${idx + 1} -> ${line.trim()}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
