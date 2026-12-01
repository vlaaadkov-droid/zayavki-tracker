import type { ProcurementRequest } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import type { EmailRecipient } from '../utils/templates';

const GEMINI_KEY_STORAGE = 'procurement_gemini_api_key';
const OPENROUTER_KEY_STORAGE = 'procurement_openrouter_api_key';
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';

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

export function getOpenRouterApiKey(): string {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(OPENROUTER_KEY_STORAGE)?.trim();
      if (saved) return saved;
    } catch {
      // ignore storage access issues
    }
  }
  return getEnv('VITE_OPENROUTER_API_KEY');
}

export function saveOpenRouterApiKey(apiKey: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = apiKey.trim();
  if (trimmed) {
    localStorage.setItem(OPENROUTER_KEY_STORAGE, trimmed);
  } else {
    localStorage.removeItem(OPENROUTER_KEY_STORAGE);
  }
}

export function hasAnyAiApiKey(): boolean {
  return Boolean(getGeminiApiKey() || getOpenRouterApiKey());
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
    return 'Модель Gemini 4 Hydrogen временно перегружена — попробуйте повторить запрос через пару секунд';
  }
  return rawMsg ? `Ошибка Gemini API: ${rawMsg}` : `Ошибка Gemini API (${status})`;
}

async function requestGeminiContent(
  apiKey: string,
  body: Record<string, unknown>,
  model = DEFAULT_GEMINI_MODEL
): Promise<GeminiResponsePayload> {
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

  if (!response.ok) {
    throw new Error(parseGeminiError(response.status, payload));
  }

  return payload;
}

interface OpenRouterResponsePayload {
  choices?: {
    message?: {
      content?: string | { type?: string; text?: string }[];
    };
  }[];
  error?: {
    code?: number;
    message?: string;
  };
}

function parseOpenRouterError(
  status: number,
  payload: OpenRouterResponsePayload
): string {
  const rawMsg = payload.error?.message ?? '';
  if (status === 401 || /invalid.*key|unauthorized|user not found/i.test(rawMsg)) {
    return 'Неверный OpenRouter API-ключ — проверьте ключ в Настройках';
  }
  if (status === 402 || /insufficient credits/i.test(rawMsg)) {
    return 'Недостаточно средств на балансе OpenRouter для этой модели';
  }
  if (status === 429) {
    return 'Превышен лимит бесплатных запросов OpenRouter, попробуйте чуть позже';
  }
  if (
    status === 503 ||
    /high demand|overloaded|no endpoints/i.test(rawMsg)
  ) {
    return 'Бесплатные модели OpenRouter временно перегружены — попробуйте повторить через пару секунд';
  }
  return rawMsg
    ? `Ошибка OpenRouter API: ${rawMsg}`
    : `Ошибка OpenRouter API (${status})`;
}

async function requestOpenRouterContent(
  apiKey: string,
  prompt: string,
  model = DEFAULT_OPENROUTER_MODEL
): Promise<string> {
  const referer =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://vlaaadkov-droid.github.io';

  let response: Response;
  try {
    response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': referer,
        'X-Title': 'Procurement Tracker PWA',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.35,
      }),
    });
  } catch {
    throw new Error(
      'Не удалось подключиться к OpenRouter API (проверьте интернет или VPN)'
    );
  }

  let payload: OpenRouterResponsePayload = {};
  try {
    payload = (await response.json()) as OpenRouterResponsePayload;
  } catch {
    // ignore non-json response body
  }

  if (!response.ok) {
    throw new Error(parseOpenRouterError(response.status, payload));
  }

  const rawContent = payload.choices?.[0]?.message?.content;
  const combined =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.map((part) => part.text ?? '').join('')
        : '';

  const cleaned = combined.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleaned) {
    throw new Error('OpenRouter не вернул текст — попробуйте повторить запрос');
  }
  return cleaned;
}

export async function testGeminiApiKey(
  apiKey: string,
  model = DEFAULT_GEMINI_MODEL
): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Введите Gemini API-ключ');
  }

  await requestGeminiContent(
    trimmed,
    {
      contents: [{ parts: [{ text: 'Ответь одним словом: ОК' }] }],
    },
    model
  );
}

export async function testOpenRouterApiKey(
  apiKey: string,
  model = DEFAULT_OPENROUTER_MODEL
): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Введите OpenRouter API-ключ');
  }

  await requestOpenRouterContent(trimmed, 'Ответь одним словом: ОК', model);
}

export async function improveEmailDraft(params: {
  draft: string;
  recipient: EmailRecipient;
  request: ProcurementRequest;
  apiKey?: string;
  model?: string;
  openRouterApiKey?: string;
  onProviderUsed?: (provider: 'gemini' | 'openrouter', usedBackup: boolean) => void;
}): Promise<string> {
  const geminiKey = (params.apiKey ?? getGeminiApiKey()).trim();
  const openRouterKey = (params.openRouterApiKey ?? getOpenRouterApiKey()).trim();

  if (!geminiKey && !openRouterKey) {
    throw new Error(
      'Сначала укажите ключ Gemini или OpenRouter в Настройках (шестерёнка в правом верхнем углу)'
    );
  }
  if (!params.draft.trim()) {
    throw new Error('Введите черновик текста письма для улучшения');
  }

  const prompt = buildEmailImprovePrompt(params);

  if (geminiKey) {
    try {
      const payload = await requestGeminiContent(
        geminiKey,
        {
          contents: [
            {
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: 0.35,
          },
        },
        params.model ?? DEFAULT_GEMINI_MODEL
      );

      const improved = payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim();

      if (!improved) {
        throw new Error(
          'Gemini не вернул текст — попробуйте переформулировать черновик'
        );
      }

      params.onProviderUsed?.('gemini', false);
      return improved;
    } catch (geminiErr) {
      if (!openRouterKey) {
        throw geminiErr;
      }
      const backupText = await requestOpenRouterContent(openRouterKey, prompt);
      params.onProviderUsed?.('openrouter', true);
      return backupText;
    }
  }

  const text = await requestOpenRouterContent(openRouterKey, prompt);
  params.onProviderUsed?.('openrouter', false);
  return text;
}
