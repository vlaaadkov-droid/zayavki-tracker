import { describe, expect, it } from 'vitest';
import type { OrganizationMember, ProcurementRequest, RequestApproval } from '../types/procurement';
import { canDisplayApprovalDecision } from '../utils/approvalDisplay';

function makeMember(overrides: Partial<OrganizationMember> = {}): OrganizationMember {
  return {
    orgId: 'org-1',
    userId: 'user-1',
    email: 'user@example.com',
    loginId: 'vladkov',
    fullName: 'Влад',
    position: 'Инженер',
    role: 'initiator',
    siteId: null,
    isActive: true,
    joinedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeApproval(overrides: Partial<RequestApproval> = {}): RequestApproval {
  return {
    id: 'app-1',
    ownerId: 'user-1',
    requestId: 'REQ-2026-001',
    ownerEmail: 'owner@example.com',
    approverId: 'user-1',
    approverLogin: 'vladkov',
    approverEmail: 'user@example.com',
    status: 'approved',
    requestComment: '',
    decisionComment: 'Оплату согласую, запускаем в работу',
    decidedAt: '2026-12-06T11:41:00.000Z',
    createdAt: '2026-12-06T11:40:00.000Z',
    ...overrides,
  };
}

describe('canDisplayApprovalDecision', () => {
  it('скрывает согласование, если заявка не в согласованном статусе', () => {
    const req: Pick<ProcurementRequest, 'status'> = { status: 'waiting_invoice' };
    const approval = makeApproval({ status: 'approved' });
    const members = [makeMember({ role: 'director', loginId: 'director1' })];

    expect(
      canDisplayApprovalDecision(req, { ...approval, approverLogin: 'director1' }, members)
    ).toBe(false);
  });

  it('скрывает ошибочного согласующего с ролью initiator или buyer (например @vladkov)', () => {
    const req: Pick<ProcurementRequest, 'status'> = { status: 'in_delivery' };
    const approval = makeApproval({
      status: 'approved',
      approverId: 'user-vlad',
      approverLogin: '@vladkov',
    });
    const members = [makeMember({ userId: 'user-vlad', loginId: 'vladkov', role: 'initiator' })];

    expect(canDisplayApprovalDecision(req, approval, members)).toBe(false);
  });

  it('показывает решение, если заявка согласована и автор — руководитель (director)', () => {
    const req: Pick<ProcurementRequest, 'status'> = { status: 'in_delivery' };
    const approval = makeApproval({
      status: 'approved',
      approverId: 'user-dir',
      approverLogin: 'director_main',
    });
    const members = [
      makeMember({ userId: 'user-dir', loginId: 'director_main', role: 'director' }),
    ];

    expect(canDisplayApprovalDecision(req, approval, members)).toBe(true);
  });
});
