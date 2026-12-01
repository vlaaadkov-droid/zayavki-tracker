import type { ProcurementRequest, RequestStatus } from '../types/procurement';
import { formatCurrency } from './formatters';
import { getDaysInStatus } from './sla';

export type EmailRecipient = 'anton' | 'director';

export interface EmailTemplateDef {
  id: string;
  recipient: EmailRecipient;
  title: string;
  description: string;
  buildSubject: (request: ProcurementRequest) => string;
  buildBody: (request: ProcurementRequest, now?: number) => string;
  getMissingFields: (request: ProcurementRequest) => string[];
}

export function buildAntonEmailText(title: string): string {
  const cleanTitle = title.trim() || 'Закупка';
  return `Здравствуй, Антон, сформировал заявку ${cleanTitle}, возьми в работу. Файл во вложении.`;
}

export function buildSmartNudgeText(request: ProcurementRequest, now: number = Date.now()): string {
  const days = getDaysInStatus(request.statusUpdatedAt, now);
  const invoiceInfo = request.invoiceNumber ? ` (счёт № ${request.invoiceNumber}` : '';
  const invoiceSumInfo =
    request.invoiceAmount !== undefined
      ? `${invoiceInfo ? ', ' : ' ('}сумма ${formatCurrency(request.invoiceAmount)}`
      : '';
  const invoiceTail = invoiceInfo || invoiceSumInfo ? `${invoiceInfo}${invoiceSumInfo})` : '';

  switch (request.status) {
    case 'waiting_invoice':
      return `Антон, привет! Напоминаю по заявке «${request.title}» (${request.id}) — ждём счёт в работу уже ${days} дн. Подскажи, пожалуйста, когда будет счёт?`;
    case 'waiting_approval':
      return `Добрый день! Прошу согласовать заявку «${request.title}» (${request.id})${invoiceTail}. На согласовании уже ${days} дн.`;
    case 'in_delivery':
    case 'partial':
      return `Привет! Подскажи актуальный статус доставки по заявке «${request.title}» (${request.id})${invoiceTail} — в пути уже ${days} дн.`;
    default:
      return buildAntonEmailText(request.title);
  }
}

function formatInvoiceClause(request: ProcurementRequest): string {
  const parts: string[] = [];
  if (request.invoiceNumber) {
    parts.push(`счёт № ${request.invoiceNumber}`);
  } else {
    parts.push('счёт');
  }
  if (request.invoiceAmount !== undefined) {
    parts.push(`на сумму ${formatCurrency(request.invoiceAmount)}`);
  }
  return parts.join(' ');
}

function getMissingInvoiceFields(request: ProcurementRequest): string[] {
  const missing: string[] = [];
  if (!request.invoiceNumber) missing.push('номер счёта');
  if (request.invoiceAmount === undefined) missing.push('сумма по счёту');
  return missing;
}

export const EMAIL_TEMPLATES: EmailTemplateDef[] = [
  {
    id: 'anton_new',
    recipient: 'anton',
    title: 'Новая заявка в работу',
    description: 'Первичная отправка сформированного Excel-файла',
    buildSubject: (req) => `Заявка в работу: ${req.title}`,
    buildBody: (req) => {
      const countPart = req.items.length > 0 ? `${req.items.length} поз.` : '';
      const sumPart = req.totalAmount > 0 ? `ориентировочно ${formatCurrency(req.totalAmount)}` : '';
      const details = [countPart, sumPart].filter(Boolean).join(', ');
      const suffix = details ? ` (${details})` : '';
      return `Антон, добрый день! Я сделал заявку «${req.title}»${suffix}, возьми, пожалуйста, в работу. Файл во вложении.`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'anton_invoice_ping',
    recipient: 'anton',
    title: 'Уточнить по счёту',
    description: 'Вежливое напоминание, если счёт задерживается',
    buildSubject: (req) => `Счёт по заявке: ${req.title}`,
    buildBody: (req, now = Date.now()) => {
      const days = getDaysInStatus(req.statusUpdatedAt, now);
      const waitPart = days > 0 ? ` Ждём уже ${days} дн., пора отдавать на согласование.` : '';
      return `Антон, добрый день! Подскажи, пожалуйста, как дела со счётом по заявке «${req.title}» (${req.id})?${waitPart}`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'anton_delivery',
    recipient: 'anton',
    title: 'Уточнить по доставке',
    description: 'Запрос сроков отгрузки и приезда товара',
    buildSubject: (req) =>
      req.invoiceNumber
        ? `Доставка по заявке: ${req.title} (счёт № ${req.invoiceNumber})`
        : `Доставка по заявке: ${req.title}`,
    buildBody: (req) => {
      const inv = req.invoiceNumber ? ` (счёт № ${req.invoiceNumber})` : '';
      return `Антон, добрый день! Подскажи, пожалуйста, по заявке «${req.title}»${inv} — есть понимание, когда ждать доставку?`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'anton_partial',
    recipient: 'anton',
    title: 'Остаток по частичному приходу',
    description: 'Когда часть позиций уже приняли, а остаток ещё ждём',
    buildSubject: (req) =>
      req.invoiceNumber
        ? `Остаток поставки: ${req.title} (счёт № ${req.invoiceNumber})`
        : `Остаток поставки: ${req.title}`,
    buildBody: (req) => {
      const received = req.items.filter((i) => i.received).length;
      const total = req.items.length;
      const remaining = Math.max(0, total - received);
      const inv = req.invoiceNumber ? ` (счёт № ${req.invoiceNumber})` : '';
      return `Антон, добрый день! По заявке «${req.title}»${inv} приняли ${received} из ${total} поз., осталось довезти ${remaining}. Подскажи, пожалуйста, когда примерно доедет остаток?`;
    },
    getMissingFields: () => [],
  },
  {
    id: 'director_approval',
    recipient: 'director',
    title: 'Счёт на согласование',
    description: 'Основное письмо руководителю после получения счёта',
    buildSubject: (req) =>
      req.invoiceNumber
        ? `На согласование: ${req.title} (счёт № ${req.invoiceNumber})`
        : `На согласование: ${req.title}`,
    buildBody: (req) => {
      const clause = formatInvoiceClause(req);
      return `Сергей Александрович, добрый день! Прошу согласовать ${clause} по заявке «${req.title}». Счёт во вложении.`;
    },
    getMissingFields: getMissingInvoiceFields,
  },
  {
    id: 'director_urgent',
    recipient: 'director',
    title: 'Срочное согласование',
    description: 'Когда позиции нужны в работу оперативно',
    buildSubject: (req) =>
      req.invoiceNumber
        ? `Срочное согласование: ${req.title} (счёт № ${req.invoiceNumber})`
        : `Срочное согласование: ${req.title}`,
    buildBody: (req) => {
      const clause = formatInvoiceClause(req);
      return `Сергей Александрович, добрый день! Направляю на согласование срочную заявку «${req.title}» — ${clause}. Позиции нужны в работу в ближайшее время, счёт во вложении.`;
    },
    getMissingFields: getMissingInvoiceFields,
  },
  {
    id: 'director_nudge',
    recipient: 'director',
    title: 'Мягкое напоминание',
    description: 'Если согласование затянулось дольше обычного',
    buildSubject: (req) =>
      req.invoiceNumber
        ? `Напоминание о согласовании: ${req.title} (счёт № ${req.invoiceNumber})`
        : `Напоминание о согласовании: ${req.title}`,
    buildBody: (req, now = Date.now()) => {
      const days = getDaysInStatus(req.statusUpdatedAt, now);
      const clause = formatInvoiceClause(req);
      const daysClause = days > 0 ? ` — направлял ${days} дн. назад` : '';
      return `Сергей Александрович, добрый день! Напоминаю про ${clause} по заявке «${req.title}»${daysClause}. Подскажите, пожалуйста, можем запускать в оплату?`;
    },
    getMissingFields: getMissingInvoiceFields,
  },
];

export function getDefaultRecipientForStatus(status: RequestStatus): EmailRecipient {
  return status === 'waiting_approval' ? 'director' : 'anton';
}

export function getDefaultTemplateIdForRequest(request: ProcurementRequest): string {
  switch (request.status) {
    case 'waiting_approval':
      return getDaysInStatus(request.statusUpdatedAt) > 1 ? 'director_nudge' : 'director_approval';
    case 'waiting_invoice':
      return getDaysInStatus(request.statusUpdatedAt) > 2 ? 'anton_invoice_ping' : 'anton_new';
    case 'in_delivery':
      return 'anton_delivery';
    case 'partial':
      return 'anton_partial';
    default:
      return 'anton_new';
  }
}
