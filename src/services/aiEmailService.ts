import { getCurrentAccessToken } from './supabaseClient';

export interface EmailPromptRequestContext {
  requestNumber?: string;
  title?: string;
  invoiceNumber?: string;
  amountFormatted?: string;
}

export type AiProvider = 'alice' | 'openrouter';

const GEMINI_KEY_STORAGE = 'procurement_gemini_api_key';
const OPENROUTER_KEY_STORAGE = 'procurement_openrouter_api_key';
const ALICE_KEY_STORAGE = 'procurement_alice_api_key';
const ALICE_FOLDER_STORAGE = 'procurement_alice_folder_id';
const PROVIDER_STORAGE = 'procurement_ai_provider';

export const DEFAULT_ALICE_MODEL = 'aliceai-llm/latest';
export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

function getEnv(key: string): string {
  try {
    const val = (import.meta.env as Record<string, string | undefined> | undefined)?.[key];
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

export function getOpenRouterApiKey(): string {
  try {
    const saved = getStorage()?.getItem(OPENROUTER_KEY_STORAGE)?.trim();
    if (saved) return saved;
  } catch {
    // Игнорируем ошибку доступа к localStorage
  }
  return getEnv('VITE_OPENROUTER_API_KEY');
}

export function saveOpenRouterApiKey(apiKey: string): void {
  const storage = getStorage();
  if (!storage) return;
  const trimmed = apiKey.trim();
  if (trimmed) {
    storage.setItem(OPENROUTER_KEY_STORAGE, trimmed);
  } else {
    storage.removeItem(OPENROUTER_KEY_STORAGE);
  }
}

export function getAliceConfig(): { apiKey: string; folderId: string } {
  let savedKey = '';
  let savedFolder = '';
  try {
    const storage = getStorage();
    savedKey = storage?.getItem(ALICE_KEY_STORAGE)?.trim() ?? '';
    savedFolder = storage?.getItem(ALICE_FOLDER_STORAGE)?.trim() ?? '';
  } catch {
    // Игнорируем ошибку доступа к localStorage
  }
  return {
    apiKey: savedKey || getEnv('VITE_ALICE_API_KEY'),
    folderId: savedFolder || getEnv('VITE_ALICE_FOLDER_ID'),
  };
}

export function saveAliceConfig(config: { apiKey: string; folderId: string }): void {
  const storage = getStorage();
  if (!storage) return;
  const trimmedKey = config.apiKey.trim();
  const trimmedFolder = config.folderId.trim();

  if (trimmedKey) {
    storage.setItem(ALICE_KEY_STORAGE, trimmedKey);
  } else {
    storage.removeItem(ALICE_KEY_STORAGE);
  }

  if (trimmedFolder) {
    storage.setItem(ALICE_FOLDER_STORAGE, trimmedFolder);
  } else {
    storage.removeItem(ALICE_FOLDER_STORAGE);
  }
}

export function hasAliceConfig(): boolean {
  const { apiKey, folderId } = getAliceConfig();
  return Boolean(apiKey && folderId);
}

export function hasAnyAiApiKey(): boolean {
  return Boolean(hasAliceConfig() || getOpenRouterApiKey());
}

export function getSelectedAiProvider(): AiProvider {
  let saved: string | null = null;
  try {
    saved = getStorage()?.getItem(PROVIDER_STORAGE) ?? null;
  } catch {
    saved = null;
  }

  const hasAlice = hasAliceConfig();
  const hasOpenRouter = Boolean(getOpenRouterApiKey());

  if (saved === 'openrouter') {
    if (hasOpenRouter || !hasAlice) return 'openrouter';
    return 'alice';
  }
  if (saved === 'alice') {
    if (hasAlice || !hasOpenRouter) return 'alice';
    return 'openrouter';
  }

  if (!hasAlice && hasOpenRouter) return 'openrouter';
  return 'alice';
}

export function saveSelectedAiProvider(provider: AiProvider): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(PROVIDER_STORAGE, provider);
}

/** Очищает все локально кэшированные ключи и провайдер (например, при выходе из аккаунта). */
export function clearLocalAiSettings(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(GEMINI_KEY_STORAGE);
    storage.removeItem(OPENROUTER_KEY_STORAGE);
    storage.removeItem(ALICE_KEY_STORAGE);
    storage.removeItem(ALICE_FOLDER_STORAGE);
    storage.removeItem(PROVIDER_STORAGE);
  } catch {
    // Игнорируем ошибку доступа к localStorage
  }
}

export function getAliceProxyUrl(): string {
  const explicit = getEnv('VITE_ALICE_PROXY_URL');
  if (explicit) return explicit;
  const supabaseUrl = getEnv('VITE_SUPABASE_URL').replace(/\/$/, '');
  return supabaseUrl ? `${supabaseUrl}/functions/v1/alice-ai-proxy` : '';
}

export function stripThinkingBlocks(rawText: string): string {
  return rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```[\w-]*\r?\n?/i, '')
    .replace(/\r?\n?```$/i, '')
    .trim();
}

export function buildEmailImprovePrompt(params: {
  subject: string;
  body: string;
  recipientType: 'director' | 'supply';
  customInstruction?: string;
  request?: EmailPromptRequestContext;
}): string {
  const recipientLabel =
    params.recipientType === 'director'
      ? 'Руководитель / Директор (согласование оплаты или счёта)'
      : 'Отдел снабжения / Поставщик (запрос или уточнение по закупке)';

  const contextLines: string[] = [];
  if (params.request) {
    if (params.request.requestNumber) {
      contextLines.push(`Номер заявки: ${params.request.requestNumber}`);
    }
    if (params.request.title) {
      contextLines.push(`Тема заявки: ${params.request.title}`);
    }
    if (params.request.invoiceNumber) {
      contextLines.push(`Номер счёта: ${params.request.invoiceNumber}`);
    }
    if (params.request.amountFormatted) {
      contextLines.push(`Сумма: ${params.request.amountFormatted}`);
    }
  }

  const trimmedInstruction = params.customInstruction?.trim();

  return [
    'Ты — опытный специалист по закупкам и деловой переписке на русском языке.',
    trimmedInstruction
      ? 'Переработай черновик письма строго с учётом задачи пользователя ниже.'
      : 'Отредактируй и улучши черновик делового письма так, чтобы оно звучало чётко, вежливо, грамотно и лаконично.',
    '',
    'ОБЯЗАТЕЛЬНЫЕ ПРАВИЛА:',
    '1. Сохрани ВСЕ фактические данные без изменений и выдумок: номера заявок, номера счетов, суммы, даты, названия товаров, артикулы, ссылки и контакты.',
    '2. Пиши естественным деловым русским языком без канцеляризмов и лишней воды.',
    '3. Верни ТОЛЬКО готовый текст письма — без темы письма, без комментариев до или после, без кавычек и без Markdown-оформления.',
    '',
    ...(trimmedInstruction
      ? [
          'ЗАДАЧА ОТ ПОЛЬЗОВАТЕЛЯ (выполнить обязательно):',
          trimmedInstruction,
          '',
        ]
      : []),
    `Получатель: ${recipientLabel}`,
    ...(contextLines.length > 0 ? ['Контекст заявки:', ...contextLines] : []),
    `Тема письма: ${params.subject || '(не указана)'}`,
    '',
    'Исходный текст письма:',
    params.body,
  ].join('\n');
}

interface AliceProxyPayload {
  text?: string;
  error?: string;
}

function parseAliceError(status: number, rawMsg: string): string {
  if (status === 404) {
    return 'Прокси-функция alice-ai-proxy не найдена в Supabase — опубликуйте её в Supabase Edge Functions';
  }
  if (status === 401 || status === 403) {
    return (
      rawMsg ||
      'Неверный API-ключ Яндекса, Folder ID или у ключа нет роли ai.languageModels.user'
    );
  }
  if (status === 429) {
    return 'Превышен лимит запросов к Алисе AI, попробуйте чуть позже';
  }
  if (status >= 500) {
    return rawMsg || 'Временная ошибка прокси Алисы AI — попробуйте через пару секунд';
  }
  return rawMsg ? `Ошибка Алисы AI: ${rawMsg}` : `Ошибка Алисы AI (${status})`;
}

async function requestAliceContent(params: {
  apiKey: string;
  folderId: string;
  prompt: string;
  temperature?: number;
  proxyUrl?: string;
}): Promise<string> {
  const url = (params.proxyUrl ?? getAliceProxyUrl()).trim();
  if (!url) {
    throw new Error(
      'Не задан URL Supabase для прокси Алисы AI (VITE_SUPABASE_URL)'
    );
  }

  const anonKey = getEnv('VITE_SUPABASE_ANON_KEY');
  const accessToken = await getCurrentAccessToken();
  const authToken = accessToken || anonKey;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (anonKey) {
    headers.apikey = anonKey;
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
        temperature: params.temperature ?? 0.3,
      }),
    });
  } catch {
    throw new Error(
      'Не удалось подключиться к прокси Алисы AI в Supabase — проверьте интернет и публикацию функции alice-ai-proxy'
    );
  }

  let payload: AliceProxyPayload = {};
  try {
    payload = (await response.json()) as AliceProxyPayload;
  } catch {
    payload = {};
  }

  if (!response.ok) {
    throw new Error(parseAliceError(response.status, payload.error ?? ''));
  }

  const text = stripThinkingBlocks(payload.text ?? '');
  if (!text) {
    throw new Error('Алиса AI вернула пустой ответ — попробуйте ещё раз');
  }
  return text;
}

interface OpenRouterPayload {
  choices?: Array<{
    message?: {
      content?: string | Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    code?: number | string;
  };
}

function parseOpenRouterError(status: number, payload: OpenRouterPayload): string {
  const rawMsg = payload.error?.message?.trim() ?? '';
  if (status === 401 || status === 403) {
    return 'Неверный API-ключ OpenRouter — проверьте ключ в Настройках';
  }
  if (status === 402) {
    return 'Лимит аккаунта OpenRouter исчерпан — убедитесь, что используется бесплатный ключ';
  }
  if (status === 429) {
    return 'Бесплатная модель OpenRouter временно перегружена — попробуйте через минуту или переключитесь на Алису AI';
  }
  if (status >= 500) {
    return 'Бесплатные модели OpenRouter временно недоступны — повторите чуть позже или переключитесь на Алису AI';
  }
  return rawMsg ? `Ошибка OpenRouter: ${rawMsg}` : `Ошибка OpenRouter (${status})`;
}

async function requestOpenRouterContent(params: {
  apiKey: string;
  prompt: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://vlaaadkov-droid.github.io';

  let response: Response;
  try {
    response = await fetch(OPENROUTER_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
        'HTTP-Referer': origin,
        'X-Title': 'Zayavki Tracker',
      },
      body: JSON.stringify({
        model: params.model ?? DEFAULT_OPENROUTER_MODEL,
        messages: [{ role: 'user', content: params.prompt }],
        temperature: params.temperature ?? 0.3,
        ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
      }),
    });
  } catch {
    throw new Error(
      'Не удалось подключиться к OpenRouter (проверьте интернет-соединение)'
    );
  }

  let payload: OpenRouterPayload = {};
  try {
    payload = (await response.json()) as OpenRouterPayload;
  } catch {
    payload = {};
  }

  if (!response.ok) {
    throw new Error(parseOpenRouterError(response.status, payload));
  }

  const rawContent = payload.choices?.[0]?.message?.content;
  const joined = Array.isArray(rawContent)
    ? rawContent.map((part) => part.text ?? '').join('')
    : typeof rawContent === 'string'
      ? rawContent
      : '';

  const text = stripThinkingBlocks(joined);
  if (!text) {
    throw new Error(
      'Бесплатный ИИ не вернул текст — попробуйте переформулировать задачу или переключиться на Алису AI'
    );
  }
  return text;
}

export async function testAliceApiKey(config: {
  apiKey: string;
  folderId: string;
  proxyUrl?: string;
}): Promise<void> {
  const apiKey = config.apiKey.trim();
  const folderId = config.folderId.trim();
  if (!folderId) {
    throw new Error('Введите Идентификатор каталога (Folder ID)');
  }
  if (!apiKey) {
    throw new Error('Введите API-ключ Yandex Cloud');
  }
  await requestAliceContent({
    apiKey,
    folderId,
    prompt: 'Ответь одним словом: ОК',
    temperature: 0,
    proxyUrl: config.proxyUrl,
  });
}

export async function testOpenRouterApiKey(
  apiKey: string,
  model = DEFAULT_OPENROUTER_MODEL
): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Введите API-ключ OpenRouter');
  }
  await requestOpenRouterContent({
    apiKey: trimmed,
    prompt: 'Ответь одним словом: ОК',
    model,
    temperature: 0,
    maxTokens: 16,
  });
}

export async function improveEmailDraft(params: {
  provider?: AiProvider;
  apiKey?: string;
  aliceConfig?: { apiKey: string; folderId: string };
  aliceProxyUrl?: string;
  model?: string;
  recipientType: 'director' | 'supply';
  subject: string;
  body: string;
  customInstruction?: string;
  request?: EmailPromptRequestContext;
}): Promise<string> {
  const trimmedBody = params.body.trim();
  if (!trimmedBody) {
    throw new Error('Сначала введите текст письма');
  }

  const prompt = buildEmailImprovePrompt(params);
  const activeProvider = params.provider ?? getSelectedAiProvider();

  if (activeProvider === 'alice') {
    const resolvedAlice = params.aliceConfig ?? getAliceConfig();
    const apiKey = resolvedAlice.apiKey.trim();
    const folderId = resolvedAlice.folderId.trim();
    if (!apiKey || !folderId) {
      throw new Error(
        'Сначала заполните Folder ID и API-ключ Алисы AI в Настройках (шестерёнка в правом верхнем углу)'
      );
    }
    return requestAliceContent({
      apiKey,
      folderId,
      prompt,
      temperature: 0.3,
      proxyUrl: params.aliceProxyUrl,
    });
  }

  const openRouterKey = (params.apiKey ?? getOpenRouterApiKey()).trim();
  if (!openRouterKey) {
    throw new Error(
      'Сначала укажите бесплатный API-ключ OpenRouter (DeepSeek) в Настройках (шестерёнка в правом верхнем углу)'
    );
  }

  return requestOpenRouterContent({
    apiKey: openRouterKey,
    prompt,
    model: params.model ?? DEFAULT_OPENROUTER_MODEL,
    temperature: 0.3,
  });
}

async function requestConfiguredAiText(
  prompt: string,
  options?: {
    temperature?: number;
    maxTokens?: number;
    provider?: AiProvider;
    aliceProxyUrl?: string;
    model?: string;
  }
): Promise<{ text: string; provider: AiProvider }> {
  const preferred = options?.provider ?? getSelectedAiProvider();
  const candidates: AiProvider[] =
    preferred === 'alice' ? ['alice', 'openrouter'] : ['openrouter', 'alice'];

  const alice = getAliceConfig();
  const openRouterKey = getOpenRouterApiKey();

  const available = candidates.filter((p) =>
    p === 'alice' ? Boolean(alice.apiKey && alice.folderId) : Boolean(openRouterKey)
  );

  if (available.length === 0) {
    throw new Error('Не настроен ни один ИИ-ассистент в Настройках');
  }

  let lastError: unknown = null;
  for (const provider of available) {
    try {
      if (provider === 'alice') {
        const text = await requestAliceContent({
          apiKey: alice.apiKey,
          folderId: alice.folderId,
          prompt,
          temperature: options?.temperature ?? 0,
          proxyUrl: options?.aliceProxyUrl,
        });
        return { text, provider };
      }

      const text = await requestOpenRouterContent({
        apiKey: openRouterKey,
        prompt,
        model: options?.model ?? DEFAULT_OPENROUTER_MODEL,
        temperature: options?.temperature ?? 0,
        maxTokens: options?.maxTokens,
      });
      return { text, provider };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Не удалось выполнить запрос к ИИ');
}

export async function classifyCatalogItemsWithAi(
  items: Array<{
    id: string;
    name: string;
    specs?: string;
    model?: string;
    manufacturer?: string;
  }>,
  allowedCategories: readonly string[],
  options?: {
    provider?: AiProvider;
    aliceProxyUrl?: string;
    model?: string;
  }
): Promise<{ categoriesById: Record<string, string>; provider: AiProvider }> {
  if (items.length === 0) {
    return { categoriesById: {}, provider: options?.provider ?? getSelectedAiProvider() };
  }

  const compactItems = items.map((item) => ({
    id: item.id,
    name: item.name,
    ...(item.model?.trim() ? { model: item.model.trim() } : {}),
    ...(item.manufacturer?.trim() ? { mfg: item.manufacturer.trim() } : {}),
    ...(item.specs?.trim() ? { specs: item.specs.trim().slice(0, 120) } : {}),
  }));

  const prompt = [
    'Ты — эксперт по снабжению, электрике, КИПиА и промышленному оборудованию.',
    'Классифицируй каждую позицию каталога в ОДНУ наиболее точную категорию ТОЛЬКО из списка:',
    allowedCategories.map((c) => `- ${c}`).join('\n'),
    '',
    'Ориентиры для сложных случаев:',
    '- «Конденсатор пусковой» → Электрика и свет',
    '- «Плата для клапанного узла», «Блок управления», «Датчик», «Регулятор», «Контроллер» → Датчики и автоматика',
    '- «Газорегуляторный блок», «Флюгер», «ИБП», «Теплогенератор», «Вентилятор», «Насос» → Оборудование',
    '- «Розетка», «Выключатель», «Лампа», «Светильник» → Электрика и свет',
    '- «Автоматический выключатель», «УЗО», «Контактор», «Реле» → Автоматы и защита',
    '- «Кабель», «Провод», «ВВГ», «ПВС», «UTP» → Кабели',
    '- «Щит», «Шкаф», «Коробка», «Клемма», «Сальник» → Щиты и коробки',
    '- «Анкер», «Болт», «Хомут», «Стяжка», «Дюбель» → Крепёж',
    '- «Изолента», «Наконечник НШВИ», «Бур», «Диск», «Перчатки» → Расходники',
    '',
    'Верни СТРОГО валидный JSON-объект вида {"<id>": "<категория>"} без пояснений, заголовков и markdown.',
    '',
    'Позиции:',
    JSON.stringify(compactItems),
  ].join('\n');

  const { text, provider } = await requestConfiguredAiText(prompt, {
    temperature: 0,
    maxTokens: 1000,
    provider: options?.provider,
    aliceProxyUrl: options?.aliceProxyUrl,
    model: options?.model,
  });

  const cleaned = stripThinkingBlocks(text);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('ИИ вернул некорректный ответ при классификации каталога');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error('Не удалось разобрать JSON-ответ ИИ для каталога');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { categoriesById: {}, provider };
  }

  const allowedSet = new Set(allowedCategories);
  const categoriesById: Record<string, string> = {};
  for (const [id, rawCategory] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof rawCategory === 'string') {
      const trimmed = rawCategory.trim();
      if (allowedSet.has(trimmed)) {
        categoriesById[id] = trimmed;
      }
    }
  }

  return { categoriesById, provider };
}
