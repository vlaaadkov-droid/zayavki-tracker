import type {
  EmailContact,
  OrganizationMember,
  OrganizationSupplier,
  ProcurementRequest,
  RequestItem,
  RequestStatus,
  WorkspacePreferences,
} from '../types/procurement';
import {
  formatContactGreeting,
  formatContactLineWithPosition,
} from './contacts';
import { formatCurrency } from './formatters';
import { getDaysInStatus } from './sla';
import { DEFAULT_WORKSPACE_PREFERENCES, getWorkspacePreferences } from './workspacePrefs';

export type EmailRecipient = 'anton' | 'director' | 'other';

export interface EmailTemplateDef {
  id: string;
  recipient: EmailRecipient;
  title: string;
  description: string;
  buildSubject: (request: ProcurementRequest) => string;
  buildBody: (
    request: ProcurementRequest,
    now?: number,
    prefs?: WorkspacePreferences,
    greetingOverride?: string
  ) => string;
  getMissingFields: (request: ProcurementRequest) => string[];
}

function getSupplyGreeting(prefs?: WorkspacePreferences): string {
  return prefs?.supplyGreeting?.trim() || DEFAULT_WORKSPACE_PREFERENCES.supplyGreeting;
}

function getDirectorGreeting(prefs?: WorkspacePreferences): string {
  return prefs?.directorGreeting?.trim() || DEFAULT_WORKSPACE_PREFERENCES.directorGreeting;
}

const CYRILLIC_RE = /[а-яё]/i;
const PATRONYMIC_RE = /(ович|евич|ич|овна|евна|ична|инична)$/i;
const SURNAME_HINT_RE =
  /(ов|ев|ёв|ин|ын|ский|цкий|ова|ева|ёва|ина|ына|ская|цкая|енко|ук|юк|ик|ич)$/i;

export function formatRussianGreetingFromFullName(rawName?: string | null): string {
  const clean = (rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.startsWith('@') || clean.includes('@')) return '';

  const parts = clean.split(' ').filter(Boolean);
  if (parts.length === 0) return '';

  if (parts.length >= 3) {
    if (CYRILLIC_RE.test(parts[1]) && CYRILLIC_RE.test(parts[2])) {
      return `${parts[1]} ${parts[2]}`;
    }
    if (CYRILLIC_RE.test(parts[1])) {
      return parts[1];
    }
    return '';
  }

  if (parts.length === 2) {
    const [first, second] = parts;
    if (!CYRILLIC_RE.test(first) && !CYRILLIC_RE.test(second)) return '';
    if (PATRONYMIC_RE.test(second)) {
      return `${first} ${second}`;
    }
    if (SURNAME_HINT_RE.test(first) && CYRILLIC_RE.test(second)) {
      return second;
    }
    if (CYRILLIC_RE.test(first) && CYRILLIC_RE.test(second)) {
      return `${first} ${second}`;
    }
    return CYRILLIC_RE.test(first) ? first : second;
  }

  return CYRILLIC_RE.test(parts[0]) ? parts[0] : '';
}

export function resolveGreetingForOrgRecipients(params: {
  toEmails: readonly string[];
  orgMembers: readonly OrganizationMember[];
  orgSuppliers: readonly OrganizationSupplier[];
  recipientGroup: EmailRecipient;
  currentUserId?: string | null;
}): string {
  const normalized = Array.from(
    new Set(
      params.toEmails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'))
    )
  );

  if (normalized.length >= 2) {
    return 'Коллеги';
  }

  if (normalized.length === 1) {
    const target = normalized[0];
    const member = params.orgMembers.find(
      (m) => m.isActive && (m.email ?? '').trim().toLowerCase() === target
    );
    if (member) {
      return formatRussianGreetingFromFullName(member.fullName);
    }

    const supplier = params.orgSuppliers.find(
      (s) => s.email.trim().toLowerCase() === target
    );
    if (supplier) {
      return formatRussianGreetingFromFullName(supplier.contactName);
    }

    return '';
  }

  if (params.recipientGroup === 'director') {
    const director = params.orgMembers.find(
      (m) =>
        m.isActive &&
        m.userId !== params.currentUserId &&
        m.role === 'director' &&
        Boolean(m.email)
    );
    if (director) {
      return formatRussianGreetingFromFullName(director.fullName);
    }
  }

  return '';
}

export function formatSalutation(greetingName?: string): string {
  const clean = (greetingName ?? '').trim();
  return clean ? `${clean}, добрый день!` : 'Добрый день!';
}

export function replaceLeadingSalutation(body: string, nextGreeting: string): string {
  const target = formatSalutation(nextGreeting);
  const replaced = body.replace(
    /^(?:[^,\n]{1,60},\s*добрый день!|Добрый день!)/i,
    target
  );
  return replaced;
}

function resolveTemplateSalutation(
  greetingOverride: string | undefined,
  fallbackGreeting: string
): string {
  if (greetingOverride !== undefined) {
    return formatSalutation(greetingOverride);
  }
  return formatSalutation(fallbackGreeting);
}

function getItemReceivedQty(item: RequestItem): number {
  if (typeof item.receivedQuantity === 'number' && Number.isFinite(item.receivedQuantity)) {
    return Math.max(0, Math.min(item.quantity, item.receivedQuantity));
  }
  return item.received ? item.quantity : 0;
}

export function buildPendingItemsListText(request: ProcurementRequest): string {
  const pendingLines: string[] = [];
  for (const item of request.items) {
    const rec = getItemReceivedQty(item);
    const remaining = Math.max(0, Number((item.quantity - rec).toFixed(3)));
    if (remaining <= 0) continue;

    const metaParts: string[] = [];
    if (item.model?.trim()) metaParts.push(item.model.trim());
    if (item.article?.trim()) metaParts.push(`арт. ${item.article.trim()}`);
    const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(', ')})` : '';

    if (rec > 0) {
      pendingLines.push(
        `• ${item.name}${metaSuffix} — осталось ${remaining} из ${item.quantity} ${item.unit}`
      );
    } else {
      pendingLines.push(`• ${item.name}${metaSuffix} — ${item.quantity} ${item.unit}`);
    }
  }
  return pendingLines.join('\n');
}

function formatInvoiceNumbersShort(request: ProcurementRequest): string {
  const invoices = request.invoices ?? [];
  const numbers = invoices
    .map((inv) => inv.number.trim())
    .filter(Boolean);

  if (numbers.length > 1) {
    return `счета № ${numbers.join(', № ')}`;
  }
  if (numbers.length === 1) {
    return `счёт № ${numbers[0]}`;
  }
  if (request.invoiceNumber) {
    return `счёт № ${request.invoiceNumber}`;
  }
  return '';
}

export function buildAntonEmailText(
  title: string,
  prefs: WorkspacePreferences = getWorkspacePreferences()
): string {
  const cleanTitle = title.trim() || 'Закупка';
  const greeting = getSupplyGreeting(prefs);
  return `Здравствуй, ${greeting}, сформировал заявку ${cleanTitle}, возьми в работу. Файл во вложении.`;
}

export function buildSmartNudgeText(
  request: ProcurementRequest,
  now: number = Date.now(),
  prefs: WorkspacePreferences = getWorkspacePreferences()
): string {
  const days = getDaysInStatus(request.statusUpdatedAt, now);
  const supply = getSupplyGreeting(prefs);
  const director = getDirectorGreeting(prefs);

  const invLabel = formatInvoiceNumbersShort(request);
  const invoiceInfo = invLabel ? ` (${invLabel}` : '';
  const invoiceSumInfo =
    request.invoiceAmount !== undefined
      ? `${invoiceInfo ? ', ' : ' ('}сумма ${formatCurrency(request.invoiceAmount)}`
      : '';
  const invoiceTail = invoiceInfo || invoiceSumInfo ? `${invoiceInfo}${invoiceSumInfo})` : '';

  switch (request.status) {
    case 'waiting_invoice':
      return `${supply}, привет! Напоминаю по заявке «${request.title}» — ждём счёт в работу уже ${days} дн. Подскажи, пожалуйста, когда будет счёт?`;
    case 'waiting_approval':
      return `${director}, добрый день! Прошу согласовать заявку «${request.title}»${invoiceTail}. На согласовании уже ${days} дн.`;
    case 'in_delivery':
    case 'partial':
      return `${supply}, привет! Подскажи актуальный статус доставки по заявке «${request.title}»${invoiceTail} — в пути уже ${days} дн.`;
    default:
      return buildAntonEmailText(request.title, prefs);
  }
}

function formatInvoiceClause(request: ProcurementRequest): string {
  const numbersPart = formatInvoiceNumbersShort(request) || 'счёт';
  const parts: string[] = [numbersPart];
  if (request.invoiceAmount !== undefined) {
    const totalWord = (request.invoices?.length ?? 0) > 1 ? 'на общую сумму' : 'на сумму';
    parts.push(`${totalWord} ${formatCurrency(request.invoiceAmount)}`);
  }
  return parts.join(' ');
}

function getMissingInvoiceFields(request: ProcurementRequest): string[] {
  const missing: string[] = [];
  if (!request.invoiceNumber && !(request.invoices && request.invoices.some((i) => i.number.trim()))) {
    missing.push('номер счёта');
  }
  if (request.invoiceAmount === undefined) {
    missing.push('сумма по счёту');
  }
  return missing;
}

export const EMAIL_TEMPLATES: EmailTemplateDef[] = [
  {
    id: 'anton_new',
    recipient: 'anton',
    title: 'Новая заявка в работу',
    description: 'Первичная отправка сформированного Excel-файла',
    buildSubject: (req) => `Заявка в работу: ${req.title}`,
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getSupplyGreeting(prefs));
      const countPart = req.items.length > 0 ? `${req.items.length} поз.` : '';
      const sumPart = req.totalAmount > 0 ? `ориентировочно ${formatCurrency(req.totalAmount)}` : '';
      const details = [countPart, sumPart].filter(Boolean).join(', ');
      const suffix = details ? ` (${details})` : '';
      return `${salutation} Я сделал заявку «${req.title}»${suffix}, возьми, пожалуйста, в работу. Файл во вложении.`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'anton_invoice_ping',
    recipient: 'anton',
    title: 'Уточнить по счёту',
    description: 'Вежливое напоминание, если счёт задерживается',
    buildSubject: (req) => `Счёт по заявке: ${req.title}`,
    buildBody: (req, now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getSupplyGreeting(prefs));
      const days = getDaysInStatus(req.statusUpdatedAt, now);
      const waitPart = days > 0 ? ` Ждём уже ${days} дн., пора отдавать на согласование.` : '';
      return `${salutation} Подскажи, пожалуйста, как дела со счётом по заявке «${req.title}»?${waitPart}`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'anton_delivery',
    recipient: 'anton',
    title: 'Уточнить по доставке',
    description: 'Запрос сроков отгрузки и приезда товара',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `Доставка по заявке: ${req.title} (${invShort})`
        : `Доставка по заявке: ${req.title}`;
    },
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getSupplyGreeting(prefs));
      const invShort = formatInvoiceNumbersShort(req);
      const inv = invShort ? ` (${invShort})` : '';
      return `${salutation} Подскажи, пожалуйста, по заявке «${req.title}»${inv} — есть понимание, когда ждать доставку?`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'anton_partial',
    recipient: 'anton',
    title: 'Остаток по частичному приходу',
    description: 'Конкретный список недовезённых позиций с количеством и артикулами',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `Остаток поставки: ${req.title} (${invShort})`
        : `Остаток поставки: ${req.title}`;
    },
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getSupplyGreeting(prefs));
      const fullyReceived = req.items.filter((i) => getItemReceivedQty(i) >= i.quantity).length;
      const total = req.items.length;
      const invShort = formatInvoiceNumbersShort(req);
      const inv = invShort ? ` (${invShort})` : '';
      const pendingList = buildPendingItemsListText(req);

      if (pendingList) {
        return `${salutation} По заявке «${req.title}»${inv} закрыто ${fullyReceived} из ${total} поз. Осталось довезти:\n${pendingList}\n\nПодскажи, пожалуйста, когда ждать остаток?`;
      }

      const remaining = Math.max(0, total - fullyReceived);
      return `${salutation} По заявке «${req.title}»${inv} приняли ${fullyReceived} из ${total} поз., осталось довезти ${remaining}. Подскажи, пожалуйста, когда примерно доедет остаток?`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'director_approval',
    recipient: 'director',
    title: 'Счёт на согласование',
    description: 'Основное письмо руководителю после получения счёта',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `На согласование: ${req.title} (${invShort})`
        : `На согласование: ${req.title}`;
    },
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getDirectorGreeting(prefs));
      const clause = formatInvoiceClause(req);
      const isMultiple = (req.invoices?.length ?? 0) > 1;
      return `${salutation} Прошу согласовать ${clause} по заявке «${req.title}». ${isMultiple ? 'Счета во вложении.' : 'Счёт во вложении.'}`;
    },
    getMissingFields: getMissingInvoiceFields,
  },
  {
    id: 'director_urgent',
    recipient: 'director',
    title: 'Срочное согласование',
    description: 'Когда позиции нужны в работу оперативно',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `Срочное согласование: ${req.title} (${invShort})`
        : `Срочное согласование: ${req.title}`;
    },
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getDirectorGreeting(prefs));
      const clause = formatInvoiceClause(req);
      const isMultiple = (req.invoices?.length ?? 0) > 1;
      return `${salutation} Направляю на согласование срочную заявку «${req.title}» — ${clause}. Позиции нужны в работу в ближайшее время, ${isMultiple ? 'счета во вложении.' : 'счёт во вложении.'}`;
    },
    getMissingFields: getMissingInvoiceFields,
  },
  {
    id: 'director_nudge',
    recipient: 'director',
    title: 'Мягкое напоминание',
    description: 'Если согласование затянулось дольше обычного',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `Напоминание о согласовании: ${req.title} (${invShort})`
        : `Напоминание о согласовании: ${req.title}`;
    },
    buildBody: (req, now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, getDirectorGreeting(prefs));
      const days = getDaysInStatus(req.statusUpdatedAt, now);
      const clause = formatInvoiceClause(req);
      const daysClause = days > 0 ? ` — направлял ${days} дн. назад` : '';
      const isMultiple = (req.invoices?.length ?? 0) > 1;
      return `${salutation} Напоминаю про ${clause} по заявке «${req.title}»${daysClause}. Подскажите, пожалуйста, удалось ли согласовать ${isMultiple ? 'счета' : 'счёт'}?`;
    },
    getMissingFields: getMissingInvoiceFields,
  },
  {
    id: 'director_approved',
    recipient: 'director',
    title: 'Согласовано — в закупку',
    description: 'Подтверждение от руководителя создателю заявки и поставщику',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `Согласовано в работу: ${req.title} (${invShort})`
        : `Согласовано в работу: ${req.title}`;
    },
    buildBody: (req, _now = Date.now(), _prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, 'Коллеги');
      const hasInv =
        Boolean(formatInvoiceNumbersShort(req)) || req.invoiceAmount !== undefined;
      const clause = hasInv ? ` (${formatInvoiceClause(req)})` : '';
      return `${salutation} Заявку «${req.title}»${clause} согласовал. Можно запускать в закупку и указывать плановый срок поставки.`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'supplier_kp_request',
    recipient: 'other',
    title: 'Запрос КП и проверка позиций',
    description: 'Поставщику или дилеру: проверить позиции, наличие и прислать КП',
    buildSubject: (req) => `Запрос КП и проверка позиций: ${req.title}`,
    buildBody: (req, _now = Date.now(), _prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, 'Коллеги');
      const itemsList = buildPendingItemsListText(req);
      const listBlock = itemsList
        ? `\n\nПеречень позиций для проверки:\n${itemsList}`
        : '';
      return `${salutation} Просим рассмотреть нашу заявку «${req.title}», проверить указанные позиции, подтвердить наличие (либо предложить актуальные аналоги) и направить коммерческое предложение (КП) с ценами и сроками поставки.${listBlock}\n\nБудем признательны за ответ и КП в удобном для вас формате (PDF/Excel).`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'supplier_kp_urgent',
    recipient: 'other',
    title: 'Срочный запрос КП и наличия',
    description: 'Оперативная проверка наличия на складе и актуальной цены',
    buildSubject: (req) => `Срочный запрос КП и наличия: ${req.title}`,
    buildBody: (req, _now = Date.now(), _prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, 'Коллеги');
      const itemsList = buildPendingItemsListText(req);
      const listBlock = itemsList
        ? `\n\nПозиции по заявке:\n${itemsList}`
        : '';
      return `${salutation} По заявке «${req.title}» просим в приоритетном порядке проверить наличие позиций на складе, сообщить ближайший возможный срок отгрузки и прислать КП с актуальной стоимостью.${listBlock}`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'supplier_kp_invoice',
    recipient: 'other',
    title: 'Запрос счёта и сроков поставки',
    description: 'Подтверждение позиций из КП и запрос счёта на оплату',
    buildSubject: (req) => `Запрос счёта и сроков поставки: ${req.title}`,
    buildBody: (req, _now = Date.now(), _prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(greetingOverride, 'Коллеги');
      const itemsList = buildPendingItemsListText(req);
      const listBlock = itemsList
        ? `\n\nСогласуемые позиции:\n${itemsList}`
        : '';
      return `${salutation} Просим подтвердить итоговые цены, уточнить точный срок поставки и выставить счёт на оплату по заявке «${req.title}».${listBlock}\n\nПри необходимости корректировки артикулов или аналогов просим указать это в ответном письме.`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'other_info',
    recipient: 'other',
    title: 'Информационное письмо по заявке',
    description: 'Передача сведений по закупке или счетам участнику',
    buildSubject: (req) => {
      const invShort = formatInvoiceNumbersShort(req);
      return invShort
        ? `По заявке: ${req.title} (${invShort})`
        : `По заявке: ${req.title}`;
    },
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(
        greetingOverride,
        prefs?.supplyGreeting?.trim() || 'Коллега'
      );
      const invShort = formatInvoiceNumbersShort(req);
      const amountPart =
        req.invoiceAmount !== undefined
          ? ` на сумму ${formatCurrency(req.invoiceAmount)}`
          : req.totalAmount > 0
            ? ` (ориентировочно ${formatCurrency(req.totalAmount)})`
            : '';
      const invPart = invShort ? ` (${invShort}${amountPart})` : amountPart ? ` ${amountPart.trim()}` : '';
      return `${salutation} Направляю информацию по заявке «${req.title}»${invPart}.`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'other_action',
    recipient: 'other',
    title: 'Запрос / поручение коллеге',
    description: 'Подключение коллеги или смежного отдела к работе с заявкой',
    buildSubject: (req) => `Запрос по заявке: ${req.title}`,
    buildBody: (req, _now = Date.now(), prefs = getWorkspacePreferences(), greetingOverride) => {
      const salutation = resolveTemplateSalutation(
        greetingOverride,
        prefs?.supplyGreeting?.trim() || 'Коллега'
      );
      const invShort = formatInvoiceNumbersShort(req);
      const invPart = invShort ? ` (${invShort})` : '';
      const pendingList = buildPendingItemsListText(req);
      const listTail = pendingList ? `\n\nПозиции по заявке:\n${pendingList}` : '';
      return `${salutation} Прошу подключиться к работе по заявке «${req.title}»${invPart}.${listTail}`;
    },
    getMissingFields: () => [],
  },
];

export function buildEmailBodyWithContacts(
  template: EmailTemplateDef,
  request: ProcurementRequest,
  options: {
    primaryContact?: EmailContact | null;
    additionalContacts?: readonly EmailContact[];
    prefs?: WorkspacePreferences;
    now?: number;
    greetingOverride?: string;
  } = {}
): string {
  const basePrefs = options.prefs ?? getWorkspacePreferences();
  const now = options.now ?? Date.now();
  const greeting =
    options.greetingOverride !== undefined
      ? undefined
      : options.primaryContact
        ? formatContactGreeting(options.primaryContact)
        : undefined;

  const effectivePrefs: WorkspacePreferences = greeting
    ? {
        ...basePrefs,
        supplyGreeting: greeting,
        directorGreeting: greeting,
      }
    : basePrefs;

  const baseBody = template.buildBody(request, now, effectivePrefs, options.greetingOverride);
  const primaryId = options.primaryContact?.id;
  const extras = (options.additionalContacts ?? []).filter(
    (c) => !primaryId || c.id !== primaryId
  );

  if (extras.length === 0) {
    return baseBody;
  }
  if (extras.length === 1) {
    return `${baseBody}\n\nУчастник в копии: ${formatContactLineWithPosition(extras[0])}.`;
  }
  const lines = extras.map((c) => `• ${formatContactLineWithPosition(c)}`).join('\n');
  return `${baseBody}\n\nУчастники в копии:\n${lines}`;
}

export function getDefaultRecipientForStatus(status: RequestStatus): EmailRecipient {
  return status === 'waiting_approval' ? 'director' : 'anton';
}

export function getDefaultTemplateIdForRequest(
  request: ProcurementRequest,
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES
): string {
  switch (request.status) {
    case 'waiting_approval':
      return getDaysInStatus(request.statusUpdatedAt) > prefs.slaWaitingApprovalWarn
        ? 'director_nudge'
        : 'director_approval';
    case 'waiting_invoice':
      return getDaysInStatus(request.statusUpdatedAt) > prefs.slaWaitingInvoiceWarn
        ? 'anton_invoice_ping'
        : 'anton_new';
    case 'in_delivery':
      return 'anton_delivery';
    case 'partial':
      return 'anton_partial';
    default:
      return 'anton_new';
  }
}

export interface ApprovalNotificationEmailPayload {
  toEmails: string[];
  subject: string;
  body: string;
}

/**
 * Формирует получателей, тему и текст письма о согласовании заявки руководителем.
 */
export function buildApprovalNotificationEmail(params: {
  request: ProcurementRequest;
  siteName?: string;
  workshopName?: string;
  orgMembers?: OrganizationMember[];
  currentUserId?: string | null;
  workspacePrefs?: WorkspacePreferences;
  decisionComment?: string;
  signature?: string;
}): ApprovalNotificationEmailPayload {
  const {
    request,
    siteName,
    workshopName,
    orgMembers = [],
    currentUserId = null,
    workspacePrefs = getWorkspacePreferences(),
    decisionComment = '',
    signature = '',
  } = params;

  const recipientMembers: OrganizationMember[] = [];
  const emailSet = new Set<string>();
  const addEmail = (rawEmail?: string | null, member?: OrganizationMember) => {
    const clean = (rawEmail ?? '').trim().toLowerCase();
    if (!clean || !clean.includes('@') || emailSet.has(clean)) return;
    emailSet.add(clean);
    if (member) recipientMembers.push(member);
  };

  if (request.assignedBuyerId) {
    const assigned = orgMembers.find(
      (m) => m.isActive && m.userId === request.assignedBuyerId
    );
    if (assigned?.email) addEmail(assigned.email, assigned);
  } else {
    for (const m of orgMembers) {
      if (m.isActive && m.role === 'buyer' && m.email) {
        addEmail(m.email, m);
      }
    }
  }

  if (request.ownerId && request.ownerId !== currentUserId) {
    const owner = orgMembers.find((m) => m.isActive && m.userId === request.ownerId);
    if (owner?.email) addEmail(owner.email, owner);
  }

  if (emailSet.size === 0 && workspacePrefs.emailContacts?.length) {
    const supplyContact =
      workspacePrefs.emailContacts.find((c) => c.id === workspacePrefs.supplyContactId) ??
      workspacePrefs.emailContacts.find((c) => c.rolePreset === 'supply');
    if (supplyContact?.email) addEmail(supplyContact.email);
  }

  const toEmails = Array.from(emailSet);
  const greeting = resolveGreetingForOrgRecipients({
    toEmails,
    orgMembers,
    orgSuppliers: [],
    recipientGroup: 'anton',
    currentUserId,
  });
  const salutation = formatSalutation(
    greeting || workspacePrefs.supplyGreeting?.trim() || 'Коллеги'
  );

  const invShort = formatInvoiceNumbersShort(request);
  const subjectBase = invShort
    ? `Согласовано в работу: ${request.title} (${invShort})`
    : `Согласовано в работу: ${request.title}`;
  const subject = subjectBase.includes(`[${request.id}]`)
    ? subjectBase
    : `${subjectBase} [${request.id}]`;

  const lines: string[] = [
    `${salutation} Заявка ${request.id} «${request.title}» согласована и переведена в статус «Согласовано / В пути».`,
  ];

  const invoiceAmount =
    request.invoiceAmount !== undefined
      ? request.invoiceAmount
      : request.invoices?.reduce((acc, inv) => acc + (inv.amount ?? 0), 0);

  if (invShort || (invoiceAmount !== undefined && invoiceAmount > 0)) {
    const invText = [
      invShort ? `счёт ${invShort}` : 'счёт приложен',
      invoiceAmount !== undefined && invoiceAmount > 0
        ? `на сумму ${formatCurrency(invoiceAmount)}`
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    lines.push(`Данные по счёту: ${invText}.`);
  } else if (request.totalAmount > 0) {
    lines.push(`Расчётная сумма заявки: ${formatCurrency(request.totalAmount)}.`);
  }

  if (siteName?.trim() || workshopName?.trim()) {
    const location = [siteName?.trim(), workshopName?.trim()].filter(Boolean).join(' · ');
    lines.push(`Подразделение: ${location}.`);
  }

  if (decisionComment.trim()) {
    lines.push(`Комментарий руководителя: ${decisionComment.trim()}`);
  }

  lines.push('Можно запускать в оплату и указывать плановый срок поставки.');

  const cleanSig = signature.replace(/\r\n/g, '\n').trim();
  const body = cleanSig ? `${lines.join('\n')}\n\n${cleanSig}` : lines.join('\n');

  return {
    toEmails: Array.from(emailSet),
    subject,
    body,
  };
}
