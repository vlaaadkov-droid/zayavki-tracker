import type { ProcurementRequest } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import type { EmailRecipient } from '../utils/templates';
import { getCurrentAccessToken } from './supabaseClient';

export type AiProvider = 'gemini' | 'alice';

const GEMINI_KEY_STORAGE = 'procurement_gemini_api_key';
const ALICE_KEY_STORAGE = 'procurement_alice_api_key';
const ALICE_FOLDER_STORAGE = 'procurement_alice_folder_id';
const AI_PROVIDER_STORAGE = 'procurement_ai_provider';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_ALICE_MODEL = 'aliceai-llm/latest';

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

export function getAliceConfig(): { apiKey: string; folderId: string } {
  let savedKey = '';
  let savedFolder = '';
  if (typeof localStorage !== 'undefined') {
    try {
      savedKey = localStorage.getItem(ALICE_KEY_STORAGE)?.trim() ?? '';
      savedFolder = localStorage.getItem(ALICE_FOLDER_STORAGE)?.trim() ?? '';
    } catch {
      // ignore storage access issues
    }
  }
  return {
    apiKey: savedKey || getEnv('VITE_YANDEX_API_KEY'),
    folderId: savedFolder || getEnv('VITE_YANDEX_FOLDER_ID'),
  };
}

export function saveAliceConfig(config: { apiKey: string; folderId: string }): void {
  if (typeof localStorage === 'undefined') return;
  const trimmedKey = config.apiKey.trim();
  const trimmedFolder = config.folderId.trim();
  if (trimmedKey) {
    localStorage.setItem(ALICE_KEY_STORAGE, trimmedKey);
  } else {
    localStorage.removeItem(ALICE_KEY_STORAGE);
  }
  if (trimmedFolder) {
    localStorage.setItem(ALICE_FOLDER_STORAGE, trimmedFolder);
  } else {
    localStorage.removeItem(ALICE_FOLDER_STORAGE);
  }
}

export function hasAliceConfig(): boolean {
  const { apiKey, folderId } = getAliceConfig();
  return Boolean(apiKey && folderId);
}

export function hasAnyAiApiKey(): boolean {
  return Boolean(getGeminiApiKey() || hasAliceConfig());
}

export function getSelectedAiProvider(): AiProvider {
  let saved: string | undefined;
  if (typeof localStorage !== 'undefined') {
    try {
      saved = localStorage.getItem(AI_PROVIDER_STORAGE)?.trim();
    } catch {
      // ignore storage access issues
    }
  }

  const hasGemini = Boolean(getGeminiApiKey());
  const hasAlice = hasAliceConfig();

  if (saved === 'alice') {
    if (hasAlice || !hasGemini) return 'alice';
    return 'gemini';
  }
  if (saved === 'gemini') {
    if (hasGemini || !hasAlice) return 'gemini';
    return 'alice';
  }

  if (!hasGemini && hasAlice) return 'alice';
  return 'gemini';
}

export function saveSelectedAiProvider(provider: AiProvider): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(AI_PROVIDER_STORAGE, provider);
  } catch {
    // ignore storage access issues
  }
}

export function clearLocalAiSettings(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(GEMINI_KEY_STORAGE);
    localStorage.removeItem(ALICE_KEY_STORAGE);
    localStorage.removeItem(ALICE_FOLDER_STORAGE);
    localStorage.removeItem(AI_PROVIDER_STORAGE);
  } catch {
    // ignore storage access issues
  }
}

export function getAliceProxyUrl(): string {
  const explicit = getEnv('VITE_ALICE_PROXY_URL');
  if (explicit) return explicit;
  const supabaseUrl = getEnv('VITE_SUPABASE_URL').replace(/\/+$/, '');
  return supabaseUrl ? `${supabaseUrl}/functions/v1/alice-ai-proxy` : '';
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
    return 'Google Gemini API недоступен с текущего IP-адреса — включите VPN или переключитесь на Алису AI';
  }
  if (/api key not valid|api_key_invalid|permission/i.test(rawMsg) || status === 401) {
    return 'Неверный Gemini API-ключ — проверьте ключ в Настройках';
  }
  if (status === 429) {
    return 'Превышен лимит запросов к Gemini API, попробуйте чуть позже';
  }
  if (status === 503 || /high demand|overloaded|temporarily unavailable/i.test(rawMsg)) {
    return 'Модель Gemini 3.8 Flash временно перегружена — попробуйте через пару секунд или переключитесь на Алису AI';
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

function parseAliceError(status: number, rawMsg: string): string {
  if (status === 404) {
    return 'Прокси-функция alice-ai-proxy не найдена в Supabase — опубликуйте её в Supabase Edge Functions';
  }
  if (
    status === 401 ||
    status === 403 ||
    /unauthenticated|permission|invalid.*key|forbidden/i.test(rawMsg)
  ) {
    return 'Неверный API-ключ или Folder ID Яндекс Облака (проверьте роль ai.languageModels.user)';
  }
  if (status === 429) {
    return 'Превышен лимит запросов к Алисе AI, попробуйте чуть позже';
  }
  if (status === 402 || /billing|payment|funds/i.test(rawMsg)) {
    return 'Проверьте платёжный аккаунт / грант в Yandex Cloud';
  }
  return rawMsg ? `Ошибка Алисы AI: ${rawMsg}` : `Ошибка Алисы AI (${status})`;
}

async function requestAliceContent(params: {
  apiKey: string;
  folderId: string;
  prompt: string;
  proxyUrl?: string;
}): Promise<string> {
  const url = (params.proxyUrl ?? getAliceProxyUrl()).trim();
  if (!url) {
    throw new Error('Не настроен адрес Supabase (VITE_SUPABASE_URL) для прокси Алисы AI');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const anonKey = getEnv('VITE_SUPABASE_ANON_KEY');
  if (anonKey) {
    headers.apikey = anonKey;
  }
  const token = await getCurrentAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        apiKey: params.apiKey,
        folderId: params.folderId,
        prompt: params.prompt,
        temperature: 0.35,
      }),
    });
  } catch {
    throw new Error(
      'Не удалось подключиться к прокси Алисы AI в Supabase — проверьте интернет и публикацию функции alice-ai-proxy'
    );
  }

  let payload: { text?: string; error?: string } = {};
  try {
    payload = (await response.json()) as { text?: string; error?: string };
  } catch {
    // ignore non-json response body
  }

  if (!response.ok) {
    throw new Error(parseAliceError(response.status, payload.error ?? ''));
  }

  const cleaned = (payload.text ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleaned) {
    throw new Error('Алиса AI не вернула текст — попробуйте повторить запрос');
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

export async function testAliceApiKey(config: {
  apiKey: string;
  folderId: string;
  proxyUrl?: string;
}): Promise<void> {
  const apiKey = config.apiKey.trim();
  const folderId = config.folderId.trim();
  if (!folderId) {
    throw new Error('Введите Folder ID (идентификатор каталога) Yandex Cloud');
  }
  if (!apiKey) {
    throw new Error('Введите API-ключ Yandex Cloud');
  }

  await requestAliceContent({
    apiKey,
    folderId,
    prompt: 'Ответь одним словом: ОК',
    proxyUrl: config.proxyUrl,
  });
}

export async function improveEmailDraft(params: {
  draft: string;
  recipient: EmailRecipient;
  request: ProcurementRequest;
  provider?: AiProvider;
  apiKey?: string;
  model?: string;
  aliceConfig?: { apiKey: string; folderId: string };
  aliceProxyUrl?: string;
}): Promise<string> {
  if (!params.draft.trim()) {
    throw new Error('Введите черновик текста письма для улучшения');
  }

  const activeProvider = params.provider ?? getSelectedAiProvider();
  const prompt = buildEmailImprovePrompt(params);

  if (activeProvider === 'alice') {
    const resolvedAlice = params.aliceConfig ?? getAliceConfig();
    const apiKey = resolvedAlice.apiKey.trim();
    const folderId = resolvedAlice.folderId.trim();
    if (!apiKey || !folderId) {
      throw new Error(
        'Сначала укажите Folder ID и API-ключ Алисы AI в Настройках (шестерёнка в правом верхнем углу)'
      );
    }
    return requestAliceContent({
      apiKey,
      folderId,
      prompt,
      proxyUrl: params.aliceProxyUrl,
    });
  }

  const geminiKey = (params.apiKey ?? getGeminiApiKey()).trim();
  if (!geminiKey) {
    throw new Error(
      'Сначала укажите Gemini API-ключ в Настройках (шестерёнка в правом верхнем углу)'
    );
  }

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
    throw new Error('Gemini не вернул текст — попробуйте переформулировать черновик');
  }

  return improved;
}
