import { describe, expect, it } from 'vitest';
import { buildStatusMetaMap } from '../constants/statuses';
import {
  applyToggleAllItemsReceived,
  changeRequestStatus,
} from '../services/storageService';
import type {
  OrganizationMember,
  ProcurementRequest,
  RequestStatus,
} from '../types/procurement';
import {
  canDeleteRequest,
  canManageRequestInvoices,
  canQuickAttachInvoiceInList,
  formatDeliveryEtaSummary,
  getBuyerAssignmentPermissions,
  getNextActionForRequest,
  getRoleOnboardingConfig,
  isRequestVisibleForOrgMember,
  resolveAutoStatusAfterEmailSend,
} from '../utils/roleGuides';
import { EMAIL_TEMPLATES } from '../utils/templates';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../utils/workspacePrefs';

function makeRequest(
  overrides: Partial<ProcurementRequest> = {}
): ProcurementRequest {
  return {
    id: 'REQ-2026-200',
    ownerId: 'user-initiator',
    orgId: 'org-1',
    title: 'Насос подпитки котла',
    status: 'waiting_invoice',
    statusUpdatedAt: '2026-12-05T10:00:00Z',
    createdAt: '2026-12-05T09:00:00Z',
    totalAmount: 25000,
    notes: '',
    statusHistory: [],
    items: [],
    invoices: [],
    ...overrides,
  };
}

describe('roleGuides onboarding, next actions, delete guard & status labels', () => {
  it('provides 3 role-specific onboarding steps for every role and null fallback', () => {
    const roles = ['initiator', 'buyer', 'director', 'admin', null] as const;
    for (const role of roles) {
      const cfg = getRoleOnboardingConfig(role);
      expect(cfg.steps).toHaveLength(3);
      expect(cfg.headline.length).toBeGreaterThan(5);
      expect(cfg.summary.length).toBeGreaterThan(10);
      expect(cfg.activeChainStepIndex).toBeGreaterThanOrEqual(0);
      expect(cfg.activeChainStepIndex).toBeLessThanOrEqual(4);
    }
    expect(getRoleOnboardingConfig('buyer').activeChainStepIndex).toBe(1);
    expect(getRoleOnboardingConfig('director').activeChainStepIndex).toBe(2);
  });

  it('guides buyer through take_in_work -> attach_invoice -> send_to_director', () => {
    const unassigned = makeRequest({
      status: 'waiting_invoice',
      assignedBuyerId: null,
      invoices: [],
    });
    const step1 = getNextActionForRequest(unassigned, {
      role: 'buyer',
      currentUserId: 'user-buyer',
      isInOrganization: true,
    });
    expect(step1.kind).toBe('take_in_work');
    expect(step1.isMyTurn).toBe(true);

    const assignedNoInvoice = makeRequest({
      status: 'waiting_invoice',
      assignedBuyerId: 'user-buyer',
      invoices: [],
    });
    const step2 = getNextActionForRequest(assignedNoInvoice, {
      role: 'buyer',
      currentUserId: 'user-buyer',
      isInOrganization: true,
    });
    expect(step2.kind).toBe('attach_invoice');
    expect(step2.isMyTurn).toBe(true);

    const assignedWithInvoice = makeRequest({
      status: 'waiting_invoice',
      assignedBuyerId: 'user-buyer',
      invoices: [
        {
          id: 'inv-1',
          number: '123',
          supplier: 'Агромакс',
          amount: 25000,
          paymentStatus: 'unpaid',
          createdAt: '2026-12-05T11:00:00Z',
        },
      ],
    });
    const step3 = getNextActionForRequest(assignedWithInvoice, {
      role: 'buyer',
      currentUserId: 'user-buyer',
      isInOrganization: true,
    });
    expect(step3.kind).toBe('send_to_director');
    expect(step3.isMyTurn).toBe(true);
    expect(step3.tone).toBe('green');
  });

  it('guides director only when status is waiting_approval and initiator for draft/delivery', () => {
    const waitingInvoice = makeRequest({ status: 'waiting_invoice' });
    expect(
      getNextActionForRequest(waitingInvoice, {
        role: 'director',
        currentUserId: 'user-dir',
        isInOrganization: true,
      }).isMyTurn
    ).toBe(false);

    const waitingApproval = makeRequest({ status: 'waiting_approval' });
    const dirAction = getNextActionForRequest(waitingApproval, {
      role: 'director',
      currentUserId: 'user-dir',
      isInOrganization: true,
    });
    expect(dirAction.kind).toBe('director_decide');
    expect(dirAction.isMyTurn).toBe(true);

    const buyerSeeingApproval = getNextActionForRequest(waitingApproval, {
      role: 'buyer',
      currentUserId: 'user-buyer',
      isInOrganization: true,
    });
    expect(buyerSeeingApproval.kind).toBe('waiting_other');
    expect(buyerSeeingApproval.isMyTurn).toBe(false);

    const draft = makeRequest({ status: 'draft' });
    expect(
      getNextActionForRequest(draft, {
        role: 'initiator',
        currentUserId: 'user-initiator',
        isInOrganization: true,
      }).kind
    ).toBe('send_to_supply');

    const inDelivery = makeRequest({ status: 'in_delivery' });
    expect(
      getNextActionForRequest(inDelivery, {
        role: 'initiator',
        currentUserId: 'user-initiator',
        isInOrganization: true,
      }).kind
    ).toBe('confirm_receipt');

    for (const terminal of ['completed', 'rejected'] as RequestStatus[]) {
      const action = getNextActionForRequest(makeRequest({ status: terminal }), {
        role: 'admin',
        currentUserId: 'user-admin',
        isInOrganization: true,
      });
      expect(action.isMyTurn).toBe(false);
    }
  });

  it('restricts deletion in org mode to admins or initiator own drafts', () => {
    const activeReq = makeRequest({ status: 'waiting_invoice', ownerId: 'user-initiator' });
    expect(canDeleteRequest(activeReq, 'admin', 'user-admin', true)).toBe(true);
    expect(canDeleteRequest(activeReq, 'buyer', 'user-buyer', true)).toBe(false);
    expect(canDeleteRequest(activeReq, 'director', 'user-dir', true)).toBe(false);
    expect(canDeleteRequest(activeReq, 'initiator', 'user-initiator', true)).toBe(false);

    const ownDraft = makeRequest({ status: 'draft', ownerId: 'user-initiator' });
    expect(canDeleteRequest(ownDraft, 'initiator', 'user-initiator', true)).toBe(true);
    expect(canDeleteRequest(ownDraft, 'buyer', 'user-buyer', true)).toBe(false);

    // Personal workspace allows deleting
    expect(canDeleteRequest(activeReq, null, 'user-1', false)).toBe(true);
  });

  it('uses neutral team labels in org mode and keeps personal contact names outside org mode', () => {
    const orgMap = buildStatusMetaMap(DEFAULT_WORKSPACE_PREFERENCES, true);
    expect(orgMap.waiting_invoice.label).toBe('В отделе закупок');
    expect(orgMap.waiting_invoice.shortLabel).toBe('Отдел закупок');
    expect(orgMap.waiting_approval.label).toBe('На согласовании');

    const personalMap = buildStatusMetaMap(DEFAULT_WORKSPACE_PREFERENCES, false);
    expect(personalMap.waiting_invoice.label).toBe('Жду счёт (Антон)');
  });

  it('marks all items received and transitions to completed atomically in one object', () => {
    const req = makeRequest({
      status: 'in_delivery',
      items: [
        {
          id: 'item-1',
          section: 'КИПиА',
          name: 'Датчик',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'шт',
          quantity: 2,
          receivedQuantity: 0,
          article: '',
          link: '',
          price: 4500,
          sum: 9000,
          priority: 'Обычный',
          received: false,
        },
        {
          id: 'item-2',
          section: 'КИПиА',
          name: 'Клапан',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'шт',
          quantity: 1,
          receivedQuantity: 0,
          article: '',
          link: '',
          price: 6000,
          sum: 6000,
          priority: 'Обычный',
          received: false,
        },
      ],
    });

    const completed = changeRequestStatus(
      applyToggleAllItemsReceived(req, true),
      'completed'
    );
    expect(completed.status).toBe('completed');
    expect(completed.items.every((i) => i.received && i.receivedQuantity === i.quantity)).toBe(true);
    expect(completed.statusHistory.some((h) => h.status === 'completed')).toBe(true);
  });

  it('prevents buyers from reassigning already assigned requests while keeping admin/director control', () => {
    expect(
      getBuyerAssignmentPermissions({
        isInOrganization: true,
        role: 'buyer',
        assignedBuyerId: 'user-buyer',
        currentUserId: 'user-buyer',
        hasAssignHandler: true,
      })
    ).toEqual({ canSelectAnyBuyer: false, canClaimUnassigned: false });

    expect(
      getBuyerAssignmentPermissions({
        isInOrganization: true,
        role: 'buyer',
        assignedBuyerId: 'user-other-buyer',
        currentUserId: 'user-buyer',
        hasAssignHandler: true,
      })
    ).toEqual({ canSelectAnyBuyer: false, canClaimUnassigned: false });

    expect(
      getBuyerAssignmentPermissions({
        isInOrganization: true,
        role: 'buyer',
        assignedBuyerId: null,
        currentUserId: 'user-buyer',
        hasAssignHandler: true,
      })
    ).toEqual({ canSelectAnyBuyer: false, canClaimUnassigned: true });

    expect(
      getBuyerAssignmentPermissions({
        isInOrganization: true,
        role: 'admin',
        assignedBuyerId: 'user-buyer',
        currentUserId: 'user-admin',
        hasAssignHandler: true,
      })
    ).toEqual({ canSelectAnyBuyer: true, canClaimUnassigned: false });

    expect(
      getBuyerAssignmentPermissions({
        isInOrganization: true,
        role: 'director',
        assignedBuyerId: 'user-buyer',
        currentUserId: 'user-dir',
        hasAssignHandler: true,
      })
    ).toEqual({ canSelectAnyBuyer: true, canClaimUnassigned: false });

    expect(
      getBuyerAssignmentPermissions({
        isInOrganization: true,
        role: 'initiator',
        assignedBuyerId: null,
        currentUserId: 'user-init',
        hasAssignHandler: true,
      })
    ).toEqual({ canSelectAnyBuyer: false, canClaimUnassigned: false });
  });

  it('automatically transitions request status after email sends across the whole workflow', () => {
    const members: OrganizationMember[] = [
      {
        orgId: 'org-1',
        userId: 'user-buyer',
        role: 'buyer',
        fullName: 'Петров Владимир',
        position: 'Снабженец',
        isActive: true,
        joinedAt: '2026-01-01T00:00:00Z',
        loginId: 'vladkv',
        email: 'buyer@agrolip.ru',
      },
      {
        orgId: 'org-1',
        userId: 'user-dir',
        role: 'director',
        fullName: 'Аничкин Сергей Александрович',
        position: 'Директор',
        isActive: true,
        joinedAt: '2026-01-01T00:00:00Z',
        loginId: 'director_s',
        email: 'director@agrolip.ru',
      },
    ];

    // 1. Черновик -> У снабженца + автоназначение снабженца по e-mail
    const draftToBuyer = resolveAutoStatusAfterEmailSend({
      request: makeRequest({ status: 'draft', assignedBuyerId: null }),
      templateId: 'anton_new',
      recipientGroup: 'anton',
      toEmails: ['buyer@agrolip.ru'],
      ccEmails: ['director@agrolip.ru'],
      orgMembers: members,
      currentUserRole: 'initiator',
    });
    expect(draftToBuyer.nextStatus).toBe('waiting_invoice');
    expect(draftToBuyer.autoAssignBuyerId).toBe('user-buyer');
    expect(draftToBuyer.notifyEvent).toBe('sent_to_supply');

    // 2. У снабженца + счёт -> На согласовании + создание согласования директору
    const buyerToDirector = resolveAutoStatusAfterEmailSend({
      request: makeRequest({
        status: 'waiting_invoice',
        assignedBuyerId: 'user-buyer',
        invoices: [
          {
            id: 'inv-1',
            number: 'T-55',
            supplier: 'Агромакс',
            amount: 18000,
            paymentStatus: 'unpaid',
            createdAt: '2026-12-06T10:00:00Z',
          },
        ],
      }),
      templateId: 'director_approval',
      recipientGroup: 'director',
      toEmails: ['director@agrolip.ru'],
      ccEmails: [],
      orgMembers: members,
      currentUserRole: 'buyer',
    });
    expect(buyerToDirector.nextStatus).toBe('waiting_approval');
    expect(buyerToDirector.createApprovalTarget).toEqual({
      target: 'director_s',
      targetType: 'login',
    });

    // 3. На согласовании + письмо руководителя «Согласовано — в закупку» -> Согласовано / В пути
    const directorApproved = resolveAutoStatusAfterEmailSend({
      request: makeRequest({ status: 'waiting_approval' }),
      templateId: 'director_approved',
      recipientGroup: 'director',
      toEmails: ['init@agrolip.ru', 'buyer@agrolip.ru'],
      ccEmails: [],
      orgMembers: members,
      currentUserRole: 'director',
    });
    expect(directorApproved.nextStatus).toBe('in_delivery');
    expect(directorApproved.directApprove).toBe(true);

    // 4. В пути и закрытые заявки не меняются от уточняющих писем
    const deliveryPing = resolveAutoStatusAfterEmailSend({
      request: makeRequest({ status: 'in_delivery' }),
      templateId: 'anton_delivery',
      recipientGroup: 'anton',
      toEmails: ['buyer@agrolip.ru'],
      ccEmails: [],
      orgMembers: members,
      currentUserRole: 'initiator',
    });
    expect(deliveryPing.nextStatus).toBeNull();
  });

  it('formats delivery ETA summary and builds director_approved email template', () => {
    const fixedNow = Date.parse('2026-12-06T10:00:00Z');
    expect(formatDeliveryEtaSummary('2026-12-11', fixedNow)).toBe('до 11.12.2026 (≈ 5 дн.)');
    expect(formatDeliveryEtaSummary('2026-12-06', fixedNow)).toBe('сегодня (06.12.2026)');
    expect(formatDeliveryEtaSummary('')).toBe('');

    const tpl = EMAIL_TEMPLATES.find((t) => t.id === 'director_approved');
    expect(tpl).toBeDefined();
    expect(tpl!.buildSubject(makeRequest({ invoiceNumber: 'Т-12' }))).toContain('Согласовано в работу');
    const body = tpl!.buildBody(
      makeRequest({ invoiceNumber: 'Т-12', invoiceAmount: 19500 }),
      fixedNow,
      DEFAULT_WORKSPACE_PREFERENCES,
      'Коллеги'
    );
    expect(body).toContain('Коллеги, добрый день!');
    expect(body).toContain('согласовал');
    expect(body).toContain('плановый срок поставки');
  });

  it('scopes list actions and invoice permissions strictly per org role', () => {
    const waitingInvoice = makeRequest({
      status: 'waiting_invoice',
      assignedBuyerId: null,
      invoices: [],
    });
    const waitingApproval = makeRequest({ status: 'waiting_approval' });
    const inDelivery = makeRequest({
      status: 'in_delivery',
      expectedDeliveryDate: undefined,
    });

    // Инженер ПТО (initiator) не видит действие «Прикрепить счёт»
    const ptoWaiting = getNextActionForRequest(waitingInvoice, {
      role: 'initiator',
      currentUserId: 'user-initiator',
      isInOrganization: true,
    });
    expect(ptoWaiting.isMyTurn).toBe(false);
    expect(ptoWaiting.kind).toBe('waiting_other');
    expect(
      canQuickAttachInvoiceInList({
        isInOrganization: true,
        role: 'initiator',
        currentUserId: 'user-initiator',
        assignedBuyerId: null,
      })
    ).toBe(false);
    expect(
      canManageRequestInvoices({ isInOrganization: true, role: 'initiator' })
    ).toBe(false);

    // Админ не видит «Прикрепить счёт» на чужой/общей заявке и не видит «Согласуйте», если есть активный руководитель
    const adminWaiting = getNextActionForRequest(waitingInvoice, {
      role: 'admin',
      currentUserId: 'user-admin',
      isInOrganization: true,
      hasActiveDirector: true,
    });
    expect(adminWaiting.isMyTurn).toBe(false);
    expect(
      canQuickAttachInvoiceInList({
        isInOrganization: true,
        role: 'admin',
        currentUserId: 'user-admin',
        assignedBuyerId: null,
      })
    ).toBe(false);

    const adminApprovalWithDirector = getNextActionForRequest(waitingApproval, {
      role: 'admin',
      currentUserId: 'user-admin',
      isInOrganization: true,
      hasActiveDirector: true,
    });
    expect(adminApprovalWithDirector.isMyTurn).toBe(false);

    // Если руководитель не задан, админ может согласовать сам
    const adminApprovalNoDirector = getNextActionForRequest(waitingApproval, {
      role: 'admin',
      currentUserId: 'user-admin',
      isInOrganization: true,
      hasActiveDirector: false,
    });
    expect(adminApprovalNoDirector.isMyTurn).toBe(true);
    expect(adminApprovalNoDirector.kind).toBe('director_decide');

    // Снабженец в поставке без плановой даты получает «Укажите срок поставки»
    const buyerEta = getNextActionForRequest(inDelivery, {
      role: 'buyer',
      currentUserId: 'user-buyer',
      isInOrganization: true,
    });
    expect(buyerEta.kind).toBe('set_delivery_eta');
    expect(buyerEta.isMyTurn).toBe(true);
    expect(buyerEta.shortTag).toBe('Укажите срок поставки');

    expect(
      canManageRequestInvoices({ isInOrganization: true, role: 'director' })
    ).toBe(false);
    expect(
      canManageRequestInvoices({ isInOrganization: true, role: 'buyer' })
    ).toBe(true);
  });
});

describe('isRequestVisibleForOrgMember', () => {
  const allStatuses: RequestStatus[] = [
    'draft',
    'waiting_invoice',
    'waiting_approval',
    'in_delivery',
    'partial',
    'completed',
    'rejected',
  ];

  it('always shows all requests outside organization mode or before role loads', () => {
    for (const status of allStatuses) {
      const req = makeRequest({ status, ownerId: 'other-user', siteId: 'site-2' });
      expect(
        isRequestVisibleForOrgMember(req, {
          isInOrganization: false,
          role: null,
          currentUserId: 'viewer-1',
        })
      ).toBe(true);
      expect(
        isRequestVisibleForOrgMember(req, {
          isInOrganization: true,
          role: null,
          currentUserId: 'viewer-1',
        })
      ).toBe(true);
    }
  });

  it('always shows own requests at every stage for any role', () => {
    const roles = ['initiator', 'buyer', 'director', 'admin'] as const;
    for (const role of roles) {
      for (const status of allStatuses) {
        const ownReq = makeRequest({
          status,
          ownerId: 'user-self',
          siteId: 'site-other',
        });
        expect(
          isRequestVisibleForOrgMember(ownReq, {
            isInOrganization: true,
            role,
            currentUserId: 'user-self',
            memberSiteId: 'site-1',
          })
        ).toBe(true);
      }
    }
  });

  it('hides someone else draft from buyer, director, initiator, and other admin', () => {
    const colleagueDraft = makeRequest({
      status: 'draft',
      ownerId: 'user-engineer',
      siteId: 'site-1',
    });
    const roles = ['buyer', 'director', 'initiator', 'admin'] as const;
    for (const role of roles) {
      expect(
        isRequestVisibleForOrgMember(colleagueDraft, {
          isInOrganization: true,
          role,
          currentUserId: `viewer-${role}`,
          memberSiteId: 'site-1',
        })
      ).toBe(false);
    }
  });

  it('shows waiting_invoice to buyer and admin, hides from director, and scopes initiator by site', () => {
    const sentToSupply = makeRequest({
      status: 'waiting_invoice',
      ownerId: 'user-engineer',
      siteId: 'site-1',
    });
    expect(
      isRequestVisibleForOrgMember(sentToSupply, {
        isInOrganization: true,
        role: 'buyer',
        currentUserId: 'user-buyer',
      })
    ).toBe(true);
    expect(
      isRequestVisibleForOrgMember(sentToSupply, {
        isInOrganization: true,
        role: 'admin',
        currentUserId: 'user-admin',
      })
    ).toBe(true);
    expect(
      isRequestVisibleForOrgMember(sentToSupply, {
        isInOrganization: true,
        role: 'director',
        currentUserId: 'user-director',
      })
    ).toBe(false);
    expect(
      isRequestVisibleForOrgMember(sentToSupply, {
        isInOrganization: true,
        role: 'initiator',
        currentUserId: 'user-colleague',
        memberSiteId: 'site-1',
      })
    ).toBe(true);
    expect(
      isRequestVisibleForOrgMember(sentToSupply, {
        isInOrganization: true,
        role: 'initiator',
        currentUserId: 'user-colleague-other-site',
        memberSiteId: 'site-2',
      })
    ).toBe(false);
  });

  it('shows waiting_approval and downstream stages to director, buyer, and admin', () => {
    const downstreamStatuses: RequestStatus[] = [
      'waiting_approval',
      'in_delivery',
      'partial',
      'completed',
      'rejected',
    ];
    for (const status of downstreamStatuses) {
      const req = makeRequest({
        status,
        ownerId: 'user-engineer',
        siteId: 'site-1',
      });
      for (const role of ['director', 'buyer', 'admin'] as const) {
        expect(
          isRequestVisibleForOrgMember(req, {
            isInOrganization: true,
            role,
            currentUserId: `viewer-${role}`,
          })
        ).toBe(true);
      }
    }
  });
});
