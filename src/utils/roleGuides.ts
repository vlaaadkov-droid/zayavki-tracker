import type {
  ApprovalStatus,
  OrganizationMember,
  OrgRole,
  ProcurementRequest,
  RequestStatus,
} from '../types/procurement';
import { formatDate } from './formatters';
import { normalizeLoginId } from './loginId';
import type { EmailRecipient } from './templates';

export interface RoleOnboardingStep {
  title: string;
  description: string;
}

export interface RoleOnboardingConfig {
  roleLabel: string;
  headline: string;
  summary: string;
  activeChainStepIndex: number;
  steps: RoleOnboardingStep[];
  primaryCtaLabel: string;
}

export type NextActionKind =
  | 'send_to_supply'
  | 'take_in_work'
  | 'attach_invoice'
  | 'send_to_director'
  | 'director_decide'
  | 'set_delivery_eta'
  | 'confirm_receipt'
  | 'waiting_other'
  | 'completed'
  | 'rejected';

export interface RequestNextAction {
  kind: NextActionKind;
  isMyTurn: boolean;
  shortTag: string;
  title: string;
  description: string;
  buttonLabel?: string;
  tone: 'blue' | 'green' | 'amber' | 'neutral' | 'red';
}

export interface NextActionContext {
  role: OrgRole | null;
  currentUserId: string | null;
  isInOrganization: boolean;
  hasActiveDirector?: boolean;
  latestApprovalStatus?: ApprovalStatus | null;
}

export function canQuickAttachInvoiceInList(params: {
  isInOrganization: boolean;
  role: OrgRole | null;
  currentUserId: string | null;
  assignedBuyerId?: string | null;
}): boolean {
  if (!params.isInOrganization) return true;
  if (params.role === 'buyer') return true;
  if (
    params.role === 'admin' &&
    Boolean(params.currentUserId && params.assignedBuyerId === params.currentUserId)
  ) {
    return true;
  }
  return false;
}

export interface RequestVisibilityContext {
  isInOrganization: boolean;
  role: OrgRole | null;
  currentUserId: string | null;
  memberSiteId?: string | null;
}

export function isRequestVisibleForOrgMember(
  request: Pick<ProcurementRequest, 'status' | 'ownerId' | 'siteId' | 'orgId'>,
  ctx: RequestVisibilityContext
): boolean {
  if (!ctx.isInOrganization || !ctx.role) {
    return true;
  }

  const isOwner = Boolean(
    ctx.currentUserId && request.ownerId && request.ownerId === ctx.currentUserId
  );
  if (isOwner) {
    return true;
  }

  if (request.status === 'draft') {
    return false;
  }

  if (ctx.role === 'director' && request.status === 'waiting_invoice') {
    return false;
  }

  if (ctx.role === 'initiator') {
    if (ctx.memberSiteId && request.siteId && request.siteId !== ctx.memberSiteId) {
      return false;
    }
    return true;
  }

  return true;
}

export function canManageRequestInvoices(params: {
  isInOrganization: boolean;
  role: OrgRole | null;
}): boolean {
  if (!params.isInOrganization) return true;
  return params.role === 'buyer' || params.role === 'admin';
}

export const ROLE_CHAIN_STEPS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'created', label: '1. Инженер' },
  { id: 'supply', label: '2. Снабженец' },
  { id: 'director', label: '3. Руководитель' },
  { id: 'delivery', label: '4. Поставка' },
  { id: 'done', label: '5. Приёмка' },
];

export function getRoleOnboardingConfig(
  role: OrgRole | null | undefined
): RoleOnboardingConfig {
  switch (role) {
    case 'buyer':
      return {
        roleLabel: 'Снабженец',
        headline: 'Как работать снабженцу',
        summary:
          'Вы видите заявки всех площадок компании, берёте их в работу, прикрепляете счета и отправляете руководителю.',
        activeChainStepIndex: 1,
        steps: [
          {
            title: 'Возьмите свободную заявку в работу',
            description:
              'Нажмите «Свободные» или кнопку «Взять себе» прямо в списке, чтобы коллеги видели, кто занимается закупкой.',
          },
          {
            title: 'Прикрепите счёт от поставщика',
            description:
              'Откройте заявку и загрузите PDF или скан счёта — программа сама считает номер, поставщика и сумму.',
          },
          {
            title: 'Отправьте счёт руководителю',
            description:
              'Нажмите одну зелёную кнопку «Отправить счёт руководителю» — ему сразу придёт уведомление в приложении (и письмо при необходимости).',
          },
        ],
        primaryCtaLabel: 'Перейти к очереди заявок',
      };

    case 'director':
      return {
        roleLabel: 'Руководитель',
        headline: 'Как согласовывать заявки',
        summary:
          'Все заявки, готовые к оплате, собраны для вас во вкладке «Согласование». Остаётся проверить суммы и нажать одну кнопку.',
        activeChainStepIndex: 2,
        steps: [
          {
            title: 'Откройте вкладку «Согласование»',
            description:
              'Красная цифра на вкладке показывает, сколько заявок и счетов сейчас ждут вашего решения.',
          },
          {
            title: 'Проверьте счёт и позиции',
            description:
              'Внутри карточки открывается исходный PDF-счёт, таблица позиций и переписка. При необходимости можно поправить количество или убрать лишнее.',
          },
          {
            title: 'Нажмите «Согласовать оплату» или «На доработку»',
            description:
              'После согласования заявка перейдёт в жёлтый статус «Согласовано · В пути», и сотрудники увидят разрешение на оплату.',
          },
        ],
        primaryCtaLabel: 'Понятно, начать работу',
      };

    case 'initiator':
      return {
        roleLabel: 'Сотрудник площадки',
        headline: 'Как подавать заявки и принимать товар',
        summary:
          'Загружайте заявки из Excel за пару секунд, отслеживайте статус по шагам и отмечайте приход на площадке.',
        activeChainStepIndex: 0,
        steps: [
          {
            title: 'Загрузите файл Excel с заявкой',
            description:
              'Перетащите .xlsx файл на главный экран или нажмите «Новая заявка» — выберите площадку и срочность.',
          },
          {
            title: 'Отправьте заявку снабженцу',
            description:
              'Нажмите «Письмо» — адреса получателя и копии подставятся автоматически, а файл Excel приложится сам.',
          },
          {
            title: 'Отметьте получение товара',
            description:
              'Когда поставка согласована и приехала на площадку, отметьте полученные позиции и закройте заявку.',
          },
        ],
        primaryCtaLabel: 'Перейти к заявкам',
      };

    case 'admin':
    default:
      return {
        roleLabel: role === 'admin' ? 'Администратор' : 'Личный режим',
        headline: 'Как устроена работа в приложении',
        summary:
          'Весь путь закупки виден на одном экране: от заявки в Excel и прикреплённого счёта до согласования и отметки прихода.',
        activeChainStepIndex: 0,
        steps: [
          {
            title: 'Создайте заявку из Excel и отправьте по почте',
            description:
              'Загрузите спецификацию .xlsx и отправьте письмо снабженцу и руководителю в копию прямо из карточки.',
          },
          {
            title: 'Снабженец крепит счёт и передаёт на подпись',
            description:
              'После загрузки PDF-счёта карточка подскажет отправить его руководителю в одно нажатие.',
          },
          {
            title: 'Руководитель согласовывает, площадка принимает',
            description:
              'Согласованные заявки отмечаются жёлтым цветом «В пути» до полной приёмки позиций.',
          },
        ],
        primaryCtaLabel: 'Перейти к заявкам',
      };
  }
}

export function getNextActionForRequest(
  request: ProcurementRequest,
  ctx: NextActionContext
): RequestNextAction {
  const hasInvoices = (request.invoices?.length ?? 0) > 0;
  const {
    role,
    currentUserId,
    isInOrganization,
    hasActiveDirector = false,
    latestApprovalStatus,
  } = ctx;

  if (request.status === 'rejected') {
    return {
      kind: 'rejected',
      isMyTurn: false,
      shortTag: 'Отклонена',
      title: 'Заявка отклонена',
      description: 'Закупка по этой заявке остановлена.',
      tone: 'red',
    };
  }

  if (request.status === 'completed') {
    return {
      kind: 'completed',
      isMyTurn: false,
      shortTag: 'Закрыта',
      title: 'Заявка выполнена',
      description: 'Все позиции получены, заявка перенесена в архив.',
      tone: 'green',
    };
  }

  if (request.status === 'draft') {
    const canSend =
      !isInOrganization ||
      role === 'initiator' ||
      role === 'admin' ||
      Boolean(currentUserId && request.ownerId === currentUserId);

    if (canSend) {
      return {
        kind: 'send_to_supply',
        isMyTurn: true,
        shortTag: 'Отправьте заявку',
        title: 'Отправьте заявку снабженцу',
        description:
          'Нажмите кнопку ниже, чтобы отправить письмо с прикреплённым Excel снабженцу и перевести заявку в работу.',
        buttonLabel: 'Отправить снабженцу',
        tone: 'blue',
      };
    }

    return {
      kind: 'waiting_other',
      isMyTurn: false,
      shortTag: 'Черновик',
      title: 'Заявка ещё в черновике',
      description: 'Ожидаем, когда инициатор оформит и отправит заявку в работу.',
      tone: 'neutral',
    };
  }

  if (request.status === 'waiting_invoice') {
    if (isInOrganization) {
      const canActAsBuyer =
        role === 'buyer' ||
        (role === 'admin' &&
          Boolean(currentUserId && request.assignedBuyerId === currentUserId));

      if (canActAsBuyer) {
        if (role === 'buyer' && !request.assignedBuyerId) {
          return {
            kind: 'take_in_work',
            isMyTurn: true,
            shortTag: 'Возьмите в работу',
            title: 'Заявка свободна — возьмите её в работу',
            description:
              'Нажмите «Взять заявку себе», чтобы коллеги видели ответственного снабженца.',
            buttonLabel: 'Взять заявку себе',
            tone: 'blue',
          };
        }

        if (
          request.assignedBuyerId &&
          currentUserId &&
          request.assignedBuyerId !== currentUserId
        ) {
          return {
            kind: 'waiting_other',
            isMyTurn: false,
            shortTag: 'У другого снабженца',
            title: request.assignedBuyerName
              ? `В работе у специалиста: ${request.assignedBuyerName}`
              : 'Заявка закреплена за другим специалистом закупок',
            description: hasInvoices
              ? 'Счёт уже загружен — ожидается отправка на согласование.'
              : 'Снабженец подбирает поставщика и готовит счёт.',
            tone: 'neutral',
          };
        }

        if (!hasInvoices) {
          return {
            kind: 'attach_invoice',
            isMyTurn: true,
            shortTag: 'Прикрепите счёт',
            title:
              latestApprovalStatus === 'changes_requested'
                ? 'Руководитель вернул заявку на доработку'
                : 'Прикрепите счёт от поставщика',
            description:
              latestApprovalStatus === 'changes_requested'
                ? 'Скорректируйте позиции или загрузите обновлённый PDF-счёт, затем отправьте повторно.'
                : 'Загрузите PDF или скан счёта — номер, поставщик и сумма подставятся автоматически.',
            buttonLabel: 'Прикрепить счёт',
            tone: 'blue',
          };
        }

        return {
          kind: 'send_to_director',
          isMyTurn: true,
          shortTag: 'Отправьте на согласование',
          title: 'Счёт прикреплён — можно отправлять на согласование',
          description:
            'Руководитель сразу получит уведомление и увидит счёт во вкладке «Согласование».',
          buttonLabel: 'Отправить счёт руководителю',
          tone: 'green',
        };
      }

      return {
        kind: 'waiting_other',
        isMyTurn: false,
        shortTag: request.assignedBuyerName ? 'В отделе закупок' : 'Отдел закупок',
        title: request.assignedBuyerName
          ? `В отделе закупок: ${request.assignedBuyerName}`
          : 'Заявка в отделе закупок',
        description: hasInvoices
          ? 'Счёт уже загружен — ждём передачи на согласование руководителю.'
          : 'Сейчас снабженец запрашивает счёт у поставщика.',
        tone: 'neutral',
      };
    }

    if (!hasInvoices) {
      return {
        kind: 'attach_invoice',
        isMyTurn: true,
        shortTag: 'Прикрепите счёт',
        title: 'Прикрепите счёт от поставщика',
        description:
          'Загрузите PDF или скан счёта, чтобы сверить сумму и передать на согласование.',
        buttonLabel: 'Прикрепить PDF / скан счёта',
        tone: 'blue',
      };
    }

    return {
      kind: 'send_to_director',
      isMyTurn: true,
      shortTag: 'На согласование',
      title: 'Счёт прикреплён — переведите заявку на согласование',
      description: 'После подтверждения заявка перейдёт к руководителю.',
      buttonLabel: 'Перевести на согласование',
      tone: 'green',
    };
  }

  if (request.status === 'waiting_approval') {
    const canApprove =
      !isInOrganization ||
      role === 'director' ||
      (role === 'admin' && !hasActiveDirector);

    if (canApprove) {
      return {
        kind: 'director_decide',
        isMyTurn: true,
        shortTag: 'Согласуйте счёт',
        title: 'Требуется решение руководителя',
        description:
          'Проверьте прикреплённый счёт и позиции ниже, затем согласуйте оплату или верните на доработку.',
        buttonLabel: 'Согласовать оплату',
        tone: 'blue',
      };
    }

    return {
      kind: 'waiting_other',
      isMyTurn: false,
      shortTag: 'На согласовании',
      title: 'Заявка на согласовании',
      description:
        'Ждём решения по оплате. После согласования заявка перейдёт в поставку.',
      tone: 'neutral',
    };
  }

  // 'in_delivery' | 'partial'
  const isOwner = Boolean(currentUserId && request.ownerId === currentUserId);
  if (!isInOrganization || role === 'initiator' || role === 'admin' || isOwner) {
    return {
      kind: 'confirm_receipt',
      isMyTurn: true,
      shortTag: 'Отметьте приход',
      title:
        request.status === 'partial'
          ? 'Получена часть позиций — отметьте остаток при доставке'
          : 'Счёт согласован — ожидается поставка',
      description:
        'Когда товар приедет на площадку, отметьте позиции в таблице ниже или закройте заявку полностью.',
      buttonLabel: 'Всё получено — закрыть заявку',
      tone: 'amber',
    };
  }

  if (role === 'buyer') {
    if (!request.expectedDeliveryDate) {
      return {
        kind: 'set_delivery_eta',
        isMyTurn: true,
        shortTag: 'Укажите срок поставки',
        title: 'Укажите плановую дату поставки',
        description:
          'После закупки задайте ориентировочный срок доставки — инициатор и руководитель получат уведомление.',
        buttonLabel: 'Указать срок поставки',
        tone: 'amber',
      };
    }

    return {
      kind: 'waiting_other',
      isMyTurn: false,
      shortTag: 'Ждёт приёмки',
      title: 'Согласовано, ожидается приёмка на площадке',
      description: 'Срок поставки указан — инициатор отметит приход после получения товара.',
      tone: 'amber',
    };
  }

  return {
    kind: 'waiting_other',
    isMyTurn: false,
    shortTag: 'В поставке',
    title: 'Согласовано, ждём доставку на площадку',
    description: 'Ответственные отметят получение позиций после прихода груза.',
    tone: 'amber',
  };
}

export interface BuyerAssignmentPermissions {
  canSelectAnyBuyer: boolean;
  canClaimUnassigned: boolean;
}

export function getBuyerAssignmentPermissions(params: {
  isInOrganization: boolean;
  role: OrgRole | null;
  assignedBuyerId?: string | null;
  currentUserId?: string | null;
  hasAssignHandler: boolean;
}): BuyerAssignmentPermissions {
  if (!params.isInOrganization || !params.hasAssignHandler || !params.currentUserId) {
    return { canSelectAnyBuyer: false, canClaimUnassigned: false };
  }

  if (params.role === 'admin' || params.role === 'director') {
    return { canSelectAnyBuyer: true, canClaimUnassigned: false };
  }

  if (params.role === 'buyer') {
    return {
      canSelectAnyBuyer: false,
      canClaimUnassigned: !params.assignedBuyerId,
    };
  }

  return { canSelectAnyBuyer: false, canClaimUnassigned: false };
}

export function canDeleteRequest(
  request: ProcurementRequest,
  role: OrgRole | null,
  currentUserId: string | null,
  isInOrganization: boolean
): boolean {
  if (!isInOrganization) return true;
  if (role === 'admin') return true;
  if (
    request.status === 'draft' &&
    Boolean(currentUserId && request.ownerId === currentUserId)
  ) {
    return true;
  }
  return false;
}

export function getDeliveryDaysCount(
  isoDate?: string | null,
  now: number = Date.now()
): number | null {
  const clean = (isoDate ?? '').trim();
  if (!clean) return null;
  const targetMs = Date.parse(`${clean}T12:00:00`);
  if (!Number.isFinite(targetMs)) return null;
  const diffDays = Math.ceil((targetMs - now) / 86_400_000);
  return Math.max(0, diffDays);
}

export function formatDeliveryEtaSummary(
  isoDate?: string | null,
  now: number = Date.now()
): string {
  const clean = (isoDate ?? '').trim();
  if (!clean) return '';
  const dateLabel = formatDate(clean);
  const days = getDeliveryDaysCount(clean, now);
  if (days === null) return `до ${dateLabel}`;
  if (days === 0) return `сегодня (${dateLabel})`;
  return `до ${dateLabel} (≈ ${days} дн.)`;
}

export interface EmailSentWorkflowContext {
  request: ProcurementRequest;
  templateId: string;
  recipientGroup: EmailRecipient;
  toEmails: readonly string[];
  ccEmails: readonly string[];
  orgMembers: readonly OrganizationMember[];
  currentUserRole: OrgRole | null;
}

export interface EmailSentWorkflowDecision {
  nextStatus: RequestStatus | null;
  autoAssignBuyerId: string | null;
  createApprovalTarget: { target: string; targetType: 'login' | 'email' } | null;
  directApprove: boolean;
  notifyEvent: 'sent_to_supply' | null;
  toastMessage: string | null;
}

function normalizeMailAddr(raw?: string | null): string {
  return (raw ?? '').trim().toLowerCase();
}

function resolveDirectorTargetFromMembers(
  toEmails: readonly string[],
  orgMembers: readonly OrganizationMember[]
): { target: string; targetType: 'login' | 'email' } | null {
  const activeMembers = orgMembers.filter((m) => m.isActive);
  const normalizedTo = toEmails.map(normalizeMailAddr).filter(Boolean);

  const matchedMember = activeMembers.find(
    (m) =>
      (m.role === 'director' || m.role === 'admin') &&
      normalizedTo.includes(normalizeMailAddr(m.email))
  );
  const fallbackDirector =
    matchedMember ??
    activeMembers.find((m) => m.role === 'director') ??
    activeMembers.find((m) => m.role === 'admin');

  if (fallbackDirector) {
    const cleanLogin = normalizeLoginId(fallbackDirector.loginId ?? '');
    if (cleanLogin) {
      return { target: cleanLogin, targetType: 'login' };
    }
    const cleanEmail = normalizeMailAddr(fallbackDirector.email);
    if (cleanEmail) {
      return { target: cleanEmail, targetType: 'email' };
    }
  }

  const firstToEmail = normalizedTo.find((e) => e.includes('@'));
  if (firstToEmail) {
    return { target: firstToEmail, targetType: 'email' };
  }
  return null;
}

export function resolveAutoStatusAfterEmailSend(
  ctx: EmailSentWorkflowContext
): EmailSentWorkflowDecision {
  const { request, templateId, recipientGroup, toEmails, orgMembers, currentUserRole } = ctx;
  const isOrg = Boolean(request.orgId);
  const normalizedTo = toEmails.map(normalizeMailAddr).filter(Boolean);
  const activeBuyers = orgMembers.filter(
    (m) => m.isActive && m.role === 'buyer' && Boolean(m.email)
  );
  const matchedBuyer = activeBuyers.find((m) =>
    normalizedTo.includes(normalizeMailAddr(m.email))
  );
  const autoAssignBuyerId =
    isOrg && !request.assignedBuyerId && matchedBuyer ? matchedBuyer.userId : null;

  const hasDirectorRecipient = orgMembers.some(
    (m) =>
      m.isActive &&
      (m.role === 'director' || m.role === 'admin') &&
      normalizedTo.includes(normalizeMailAddr(m.email))
  );
  const hasInvoices = (request.invoices?.length ?? 0) > 0;
  const isSendingForApproval =
    templateId === 'director_approval' ||
    templateId === 'director_urgent' ||
    (recipientGroup === 'director' && templateId !== 'director_approved') ||
    (isOrg && currentUserRole === 'buyer' && hasInvoices && hasDirectorRecipient);

  if (request.status === 'draft') {
    if (isSendingForApproval) {
      return {
        nextStatus: 'waiting_approval',
        autoAssignBuyerId,
        createApprovalTarget: isOrg
          ? resolveDirectorTargetFromMembers(toEmails, orgMembers)
          : null,
        directApprove: false,
        notifyEvent: null,
        toastMessage: 'Счёт отправлен руководителю — статус «На согласовании»',
      };
    }

    return {
      nextStatus: 'waiting_invoice',
      autoAssignBuyerId,
      createApprovalTarget: null,
      directApprove: false,
      notifyEvent: isOrg ? 'sent_to_supply' : null,
      toastMessage: 'Заявка отправлена в отдел закупок — статус «В отделе закупок»',
    };
  }

  if (request.status === 'waiting_invoice') {
    if (isSendingForApproval) {
      return {
        nextStatus: 'waiting_approval',
        autoAssignBuyerId,
        createApprovalTarget: isOrg
          ? resolveDirectorTargetFromMembers(toEmails, orgMembers)
          : null,
        directApprove: false,
        notifyEvent: null,
        toastMessage: 'Счёт отправлен руководителю — статус «На согласовании»',
      };
    }
    return {
      nextStatus: null,
      autoAssignBuyerId,
      createApprovalTarget: null,
      directApprove: false,
      notifyEvent: null,
      toastMessage: null,
    };
  }

  if (request.status === 'waiting_approval') {
    const canApprove = !isOrg || currentUserRole === 'director' || currentUserRole === 'admin';
    if (templateId === 'director_approved' && canApprove) {
      return {
        nextStatus: 'in_delivery',
        autoAssignBuyerId: null,
        createApprovalTarget: null,
        directApprove: isOrg,
        notifyEvent: null,
        toastMessage: 'Заявка согласована — статус «Согласовано / В пути»',
      };
    }
    return {
      nextStatus: null,
      autoAssignBuyerId: null,
      createApprovalTarget: null,
      directApprove: false,
      notifyEvent: null,
      toastMessage: null,
    };
  }

  return {
    nextStatus: null,
    autoAssignBuyerId: null,
    createApprovalTarget: null,
    directApprove: false,
    notifyEvent: null,
    toastMessage: null,
  };
}
