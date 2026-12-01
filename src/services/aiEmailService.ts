import type { ProcurementRequest } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import type { EmailRecipient } from '../utils/templates';

const GEMINI_KEY_STORAGE = 'procurement_gemini_api_key';
const GEMINI_MODEL_STORAGE = 'procurement_gemini_model';

export const GEMINI_MODELS = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    hint: 'Новая основная · Free Tier',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    hint: 'Быстрая стабильная',
  },
] as const;

export type GeminiModelId = (typeof GEMINI_MODELS)[number]['id'];

const DEFAULT_GEMINI_MODEL: GeminiModelId = 'gemini-4-hydrogen';
const GEMINI_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-3.8-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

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

export function getGeminiModel(): GeminiModelId {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(GEMINI_MODEL_STORAGE)?.trim();
      if (saved && GEMINI_MODELS.some((m) => m.id === saved)) {
        return saved as GeminiModelId;
      }
    } catch {
      // ignore storage access issues
    }
  }
  return DEFAULT_GEMINI_MODEL;
}

export function saveGeminiModel(model: GeminiModelId): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(GEMINI_MODEL_STORAGE, model);
  } catch {
    // ignore storage access issues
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

function parseGeminiError(status: number, payload: GeminiResponsePayload): string {
  const rawMsg = payload.error?.message ?? '';
  if (/location is not supported/i.test(rawMsg)) {
    return 'Google Gemini API недоступен с текущего IP-адреса — включите VPN для работы ИИ';
  }
  if (/api key not valid|api_key_invalid|permission/i.test(rawMsg) || status === 401) {
    return 'Неверный Gemini API-ключ — проверьте ключ в Настройках';
  }
  if (status === 429) {
    return 'Превышен лимит запросов к Gemini API, попробуйте чуть позже';
  }
  if (status === 503 || /high demand|overloaded|temporarily unavailable/i.test(rawMsg)) {
    return 'Выбранная модель Google Gemini временно перегружена — попробуйте снова через пару секунд или переключитесь на другую модель';
  }
  return rawMsg ? `Ошибка Gemini API: ${rawMsg}` : `Ошибка Gemini API (${status})`;
}

function shouldFallbackModel(status: number, rawMsg: string): boolean {
  return (
    status === 404 ||
    status === 503 ||
    /no longer available|not found|not supported for generateContent|high demand|overloaded|temporarily unavailable/i.test(
      rawMsg
    )
  );
}

async function requestGeminiContent(
  apiKey: string,
  body: Record<string, unknown>,
  preferredModel?: string
): Promise<{ payload: GeminiResponsePayload; usedModel: string }> {
  const startModel = preferredModel ?? getGeminiModel();
  const models = Array.from(new Set([startModel, ...GEMINI_FALLBACK_MODELS]));

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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

    if (response.ok) {
      return { payload, usedModel: model };
    }

    const rawMsg = payload.error?.message ?? '';
    const hasNext = i < models.length - 1;
    if (hasNext && shouldFallbackModel(response.status, rawMsg)) {
      continue;
    }

    throw new Error(parseGeminiError(response.status, payload));
  }

  throw new Error('Не удалось подобрать доступную модель Google Gemini');
}

export async function testGeminiApiKey(
  apiKey: string,
  model?: string
): Promise<string> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Введите Gemini API-ключ');
  }

  const { usedModel } = await requestGeminiContent(
    trimmed,
    {
      contents: [{ parts: [{ text: 'Ответь одним словом: ОК' }] }],
    },
    model
  );
  return usedModel;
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
    throw new Error('Сначала укажите Gemini API-ключ в Настройках (шестерёнка в правом верхнем углу)');
  }
  if (!params.draft.trim()) {
    throw new Error('Введите черновик текста письма для улучшения');
  }

  const { payload } = await requestGeminiContent(
    apiKey,
    {
      contents: [
        {
          parts: [{ text: buildEmailImprovePrompt(params) }],
        },
      ],
      generationConfig: {
        temperature: 0.35,
      },
    },
    params.model ?? getGeminiModel()
  );

  const improved = payload.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? '')
    .join('')
    .trim();

  if (!improved) {
    throw new Error('Gemini не вернул текст — попробуйте переформулировать черновик');
  }

  return improved;
}
