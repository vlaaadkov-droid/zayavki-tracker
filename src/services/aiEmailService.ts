import { getCurrentAccessToken, getEffectiveSupabaseUrl } from './supabaseClient';

export interface EmailPromptRequestContext {
  title?: string;
  invoiceNumber?: string;
  amountFormatted?: string;
}

export type AiProvider = 'alice';

const GEMINI_KEY_STORAGE = 'procurement_gemini_api_key';
const OPENROUTER_KEY_STORAGE = 'procurement_openrouter_api_key';
const ALICE_KEY_STORAGE = 'procurement_alice_api_key';
const ALICE_FOLDER_STORAGE = 'procurement_alice_folder_id';
const PROVIDER_STORAGE = 'procurement_ai_provider';

export const DEFAULT_ALICE_MODEL = 'aliceai-llm/latest';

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

/**
 * Читает Folder ID и API-ключ Алисы AI строго из локального профиля текущего пользователя
 * (без fallback на переменные сборки VITE_*, чтобы чужие запросы никогда не списывали чужой баланс).
 */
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
    apiKey: savedKey,
    folderId: savedFolder,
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

/** Единственный активный ИИ-ассистент — Алиса AI (Яндекс). */
export function getSelectedAiProvider(): AiProvider {
  return 'alice';
}

/** Очищает все локально кэшированные ключи и устаревшие записи ИИ (например, при выходе из аккаунта). */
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
  const effectiveUrl =
    typeof getEffectiveSupabaseUrl === 'function' ? getEffectiveSupabaseUrl() : '';
  const supabaseUrl = (effectiveUrl || getEnv('VITE_SUPABASE_URL')).replace(/\/$/, '');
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
  recipientType: 'director' | 'supply' | 'other';
  customInstruction?: string;
  participants?: string[];
  request?: EmailPromptRequestContext;
}): string {
  const recipientLabel =
    params.recipientType === 'director'
      ? 'Руководитель / Директор (именно он согласует и подписывает счёт и подтверждает закупку снабженцу; автор письма сам оплату не запускает)'
      : params.recipientType === 'supply'
        ? 'Отдел снабжения / Поставщик (запрос или уточнение по закупке)'
        : 'Коллега / Участник процесса закупки';

  const contextLines: string[] = [];
  if (params.participants && params.participants.length > 0) {
    contextLines.push(
      `Участники письма (сохраняй их должности и ФИО точно): ${params.participants.join('; ')}`
    );
  }
  if (params.request) {
    if (params.request.title) {
      contextLines.push(`Название заявки / файла: ${params.request.title}`);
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
    '1. Сохрани ВСЕ фактические данные без изменений и выдумок: номера счетов, суммы, даты, названия заявки/файла и товаров, артикулы, ссылки и контакты. НЕ добавляй внутренние технические коды вида REQ-...',
    '2. Пиши естественным деловым русским языком без канцеляризмов и лишней воды.',
    '3. Верни ТОЛЬКО готовый текст письма — без темы письма, без комментариев до или после, без кавычек и без Markdown-оформления.',
    ...(params.recipientType === 'director'
      ? [
          '4. НЕ пиши от лица автора «можем ли запускать в оплату» — счёт подписывает и передаёт в работу сам руководитель, поэтому уточняй именно статус согласования/подписания (например: «удалось ли согласовать счёт?»).',
        ]
      : []),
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
      'Неверный API-ключ Яндекса, Folder ID, либо требуется повторный вход в аккаунт'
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
  if (!accessToken) {
    throw new Error(
      'Для работы с Алисой AI войдите в облачный аккаунт — в локальном режиме запросы в облако не отправляются'
    );
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };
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

export async function improveEmailDraft(params: {
  aliceConfig?: { apiKey: string; folderId: string };
  aliceProxyUrl?: string;
  recipientType: 'director' | 'supply' | 'other';
  subject: string;
  body: string;
  customInstruction?: string;
  participants?: string[];
  request?: EmailPromptRequestContext;
}): Promise<string> {
  const trimmedBody = params.body.trim();
  if (!trimmedBody) {
    throw new Error('Сначала введите текст письма');
  }

  const resolvedAlice = params.aliceConfig ?? getAliceConfig();
  const apiKey = resolvedAlice.apiKey.trim();
  const folderId = resolvedAlice.folderId.trim();
  if (!apiKey || !folderId) {
    throw new Error(
      'Сначала укажите собственные Folder ID и API-ключ Алисы AI в Настройках (шестерёнка в правом верхнем углу)'
    );
  }

  const prompt = buildEmailImprovePrompt(params);
  return requestAliceContent({
    apiKey,
    folderId,
    prompt,
    temperature: 0.3,
    proxyUrl: params.aliceProxyUrl,
  });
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
    aliceConfig?: { apiKey: string; folderId: string };
    aliceProxyUrl?: string;
  }
): Promise<{ categoriesById: Record<string, string>; provider: AiProvider }> {
  if (items.length === 0) {
    return { categoriesById: {}, provider: 'alice' };
  }

  const resolvedAlice = options?.aliceConfig ?? getAliceConfig();
  const apiKey = resolvedAlice.apiKey.trim();
  const folderId = resolvedAlice.folderId.trim();
  if (!apiKey || !folderId) {
    throw new Error('Алиса AI не настроена в профиле пользователя');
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
    '- «Конденсатор пусковой», «Розетка», «Выключатель клавишный», «Лампа», «Светильник» → Розетки и освещение',
    '- «Плата для клапанного узла», «Блок управления», «Датчик», «Частотный преобразователь», «Манометр», «Клапан соленоидный» → КИПиА и автоматика',
    '- «Газорегуляторный блок», «Флюгер», «Теплогенератор», «Вентилятор», «Горелка» → Вентиляция и отопление',
    '- «Насос», «Электродвигатель», «Мотор-редуктор», «Компрессор», «Сервопривод» → Насосы и приводы',
    '- «ИБП», «Аккумулятор», «Блок питания Mean Well», «Стабилизатор» → ИБП и питание',
    '- «Автоматический выключатель», «УЗО», «Контактор», «Реле контроля фаз», «УЗИП» → Автоматы и защита',
    '- «Кабель», «Провод», «ВВГ», «КВВГ», «ПВС», «UTP» → Кабель и провод',
    '- «Щит», «Шкаф», «Коробка», «Клемма», «Сальник», «Кабель-канал», «Гофра» → Щиты, лотки и монтаж',
    '- «Анкер», «Болт», «Хомут», «Стяжка», «Дюбель» → Крепёж и метизы',
    '- «Перфоратор», «Отвёртка», «Мультиметр», «Кримпер» → Инструмент',
    '- «Изолента», «Наконечник НШВИ», «Бур», «Диск», «Перчатки», «Фильтр» → Расходники',
    '',
    'Верни СТРОГО валидный JSON-объект вида {"<id>": "<категория>"} без пояснений, заголовков и markdown.',
    '',
    'Позиции:',
    JSON.stringify(compactItems),
  ].join('\n');

  const rawText = await requestAliceContent({
    apiKey,
    folderId,
    prompt,
    temperature: 0,
    proxyUrl: options?.aliceProxyUrl,
  });

  const cleaned = stripThinkingBlocks(rawText);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Алиса AI вернула некорректный ответ при классификации каталога');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error('Не удалось разобрать JSON-ответ Алисы AI для каталога');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { categoriesById: {}, provider: 'alice' };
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

  return { categoriesById, provider: 'alice' };
}
