import type { ProcurementRequest } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import type { EmailRecipient } from '../utils/templates';

const GEMINI_KEY_STORAGE = 'procurement_gemini_api_key';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

function getEnv(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return metaEnv?.[key]?.trim() ?? '';
  } catch {
    return '';
  }
}

export function getGeminiApiKey(): string {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(GEMINI_KEY_STORAGE)?.trim();
      if (saved) return saved;
    } catch {
      // ignore storage access issues
    }
  }
  return getEnv('VITE_GEMINI_API_KEY');
}

export function saveGeminiApiKey(apiKey: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = apiKey.trim();
  if (trimmed) {
    localStorage.setItem(GEMINI_KEY_STORAGE, trimmed);
  } else {
    localStorage.removeItem(GEMINI_KEY_STORAGE);
  }
}

export function buildEmailImprovePrompt(params: {
  draft: string;
  recipient: EmailRecipient;
  request: ProcurementRequest;
}): string {
  const { draft, recipient, request } = params;
  const recipientDesc =
    recipient === 'director'
      ? 'Сергей Александрович Аничкин (руководитель, строго уважительное обращение на «Вы», но живой человеческий язык без тяжёлого канцелярита и шаблонных штампов)'
      : 'Антон (коллега по закупкам/счетам, доброжелательно и по делу, обращение на «ты»)';

  const contextParts: string[] = [
    `Заявка: ${request.id} — «${request.title}»`,
    `Позиций: ${request.items.length}`,
  ];
  if (request.invoiceNumber) {
    contextParts.push(`Номер счёта: ${request.invoiceNumber}`);
  }
  if (request.invoiceAmount !== undefined) {
    contextParts.push(`Сумма по счёту: ${formatCurrency(request.invoiceAmount)}`);
  } else if (request.totalAmount > 0) {
    contextParts.push(`Ориентировочная сумма: ${formatCurrency(request.totalAmount)}`);
  }

  return [
    'Ты опытный корпоративный редактор деловых писем на русском языке.',
    `Адресат письма: ${recipientDesc}.`,
    `Контекст заявки: ${contextParts.join('; ')}.`,
    '',
    'Задача: аккуратно отредактировать черновик письма ниже.',
    'Требования:',
    '1. Исправь все орфографические, грамматические и пунктуационные ошибки (расставь недостающие запятые и убери лишние).',
    '2. Сделай структуру логичной и лаконичной, чтобы письмо читалось легко.',
    '3. Сохраняй баланс между деловой этикой и живым человеческим языком (без канцеляризмов вроде «настоящим направляю», «прошу оказать содействие», «заранее благодарен за понимание»).',
    '4. Не выдумывай факты, суммы, номера счетов или сроки, которых нет в черновике и контексте.',
    '5. Верни ТОЛЬКО готовый текст письма без пояснений, заголовков, кавычек и markdown-разметки.',
    '',
    'Черновик пользователя:',
    draft.trim(),
  ].join('\n');
}

interface GeminiResponsePayload {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

export async function improveEmailDraft(params: {
  draft: string;
  recipient: EmailRecipient;
  request: ProcurementRequest;
  apiKey?: string;
  model?: string;
}): Promise<string> {
  const apiKey = (params.apiKey ?? getGeminiApiKey()).trim();
  if (!apiKey) {
    throw new Error('Сначала укажите Gemini API-ключ в настройках шаблонов писем');
  }
  if (!params.draft.trim()) {
    throw new Error('Введите черновик текста письма для улучшения');
  }

  const model = params.model ?? DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: buildEmailImprovePrompt(params) }],
          },
        ],
        generationConfig: {
          temperature: 0.35,
        },
      }),
    });
  } catch {
    throw new Error(
      'Не удалось подключиться к Google Gemini API (проверьте интернет или VPN)'
    );
  }

  let payload: GeminiResponsePayload = {};
  try {
    payload = (await response.json()) as GeminiResponsePayload;
  } catch {
    // ignore non-json response body
  }

  if (!response.ok) {
    const rawMsg = payload.error?.message ?? '';
    if (/location is not supported/i.test(rawMsg)) {
      throw new Error(
        'Google Gemini API недоступен с текущего IP-адреса — включите VPN для работы ИИ'
      );
    }
    if (/api key not valid|api_key_invalid|permission/i.test(rawMsg) || response.status === 401) {
      throw new Error('Неверный Gemini API-ключ — проверьте ключ в настройках');
    }
    if (response.status === 429) {
      throw new Error('Превышен лимит запросов к Gemini API, попробуйте чуть позже');
    }
    throw new Error(rawMsg ? `Ошибка Gemini API: ${rawMsg}` : `Ошибка Gemini API (${response.status})`);
  }

  const improved = payload.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? '')
    .join('')
    .trim();

  if (!improved) {
    throw new Error('Gemini не вернул текст — попробуйте переформулировать черновик');
  }

  return improved;
}
