import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildEmailImprovePrompt,
  classifyCatalogItemsWithAi,
  clearLocalAiSettings,
  DEFAULT_OPENROUTER_MODEL,
  getAliceConfig,
  getOpenRouterApiKey,
  getSelectedAiProvider,
  hasAliceConfig,
  hasAnyAiApiKey,
  improveEmailDraft,
  saveAliceConfig,
  saveOpenRouterApiKey,
  saveSelectedAiProvider,
  stripThinkingBlocks,
  testAliceApiKey,
  testOpenRouterApiKey,
} from '../services/aiEmailService';

vi.mock('../services/supabaseClient', () => ({
  getCurrentAccessToken: vi.fn().mockResolvedValue(null),
  getCurrentUserId: vi.fn().mockResolvedValue(null),
  supabaseClient: null,
  isSupabaseConfigured: false,
}));

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
      clear: () => store.clear(),
    },
    configurable: true,
  });
}

describe('aiEmailService', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('сохраняет и читает ключи OpenRouter и Алисы AI локально', () => {
    expect(hasAnyAiApiKey()).toBe(false);
    expect(getSelectedAiProvider()).toBe('alice');

    saveOpenRouterApiKey('  sk-or-v1-test123  ');
    expect(getOpenRouterApiKey()).toBe('sk-or-v1-test123');
    expect(hasAnyAiApiKey()).toBe(true);
    expect(getSelectedAiProvider()).toBe('openrouter');

    saveAliceConfig({ folderId: '  b1gFolder1  ', apiKey: '  AQVNkey1  ' });
    expect(hasAliceConfig()).toBe(true);
    expect(getAliceConfig()).toEqual({
      folderId: 'b1gFolder1',
      apiKey: 'AQVNkey1',
    });

    saveSelectedAiProvider('alice');
    expect(getSelectedAiProvider()).toBe('alice');

    clearLocalAiSettings();
    expect(getOpenRouterApiKey()).toBe('');
    expect(hasAliceConfig()).toBe(false);
    expect(getSelectedAiProvider()).toBe('alice');
  });

  it('автоматически мигрирует устаревшее значение gemini в localStorage', () => {
    globalThis.localStorage.setItem('procurement_ai_provider', 'gemini');
    expect(getSelectedAiProvider()).toBe('alice');

    saveOpenRouterApiKey('sk-or-v1-only');
    expect(getSelectedAiProvider()).toBe('openrouter');
  });

  it('формирует промпт с метаданными заявки и отдельной пользовательской задачей', () => {
    const promptAuto = buildEmailImprovePrompt({
      subject: 'Согласование счёта № 1415',
      body: 'Привет, согласуй счёт 1415 на 142 669 руб.',
      recipientType: 'director',
      request: {
        requestNumber: 'REQ-2026-003',
        title: 'Заявка теплогенераторы',
        invoiceNumber: 'УТ-1415',
        amountFormatted: '142 669 ₽',
      },
    });

    expect(promptAuto).toContain('REQ-2026-003');
    expect(promptAuto).toContain('УТ-1415');
    expect(promptAuto).toContain('142 669 ₽');
    expect(promptAuto).not.toContain('ЗАДАЧА ОТ ПОЛЬЗОВАТЕЛЯ');

    const promptCustom = buildEmailImprovePrompt({
      subject: 'Согласование счёта № 1415',
      body: 'Привет, согласуй счёт 1415.',
      recipientType: 'director',
      customInstruction: 'Сделай короче и оформи списком',
    });

    expect(promptCustom).toContain('ЗАДАЧА ОТ ПОЛЬЗОВАТЕЛЯ');
    expect(promptCustom).toContain('Сделай короче и оформи списком');
  });

  it('очищает служебные блоки рассуждений DeepSeek <think> и markdown-рамки', () => {
    const raw =
      '<think>\nРазмышления модели на английском...\n</think>\n```\nДобрый день! Прошу согласовать счёт № УТ-1415.\n```';
    expect(stripThinkingBlocks(raw)).toBe(
      'Добрый день! Прошу согласовать счёт № УТ-1415.'
    );
  });

  it('улучшает черновик через бесплатный OpenRouter (DeepSeek) и учитывает задачу пользователя', async () => {
    const openRouterFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '<think>checking rules</think>\nСергей Александрович, добрый день!\nПрошу согласовать оплату счёта № УТ-1415.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', openRouterFetch);

    const improved = await improveEmailDraft({
      provider: 'openrouter',
      apiKey: 'sk-or-v1-demo',
      recipientType: 'director',
      subject: 'Счёт № УТ-1415',
      body: 'Сергей Александрович, согласуйте счёт УТ-1415',
      customInstruction: 'Сделай в 2 предложения',
    });

    expect(improved).toBe(
      'Сергей Александрович, добрый день!\nПрошу согласовать оплату счёта № УТ-1415.'
    );
    expect(openRouterFetch).toHaveBeenCalledTimes(1);

    const [calledUrl, init] = openRouterFetch.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(body.messages[0]?.content).toContain('Сделай в 2 предложения');
  });

  it('улучшает черновик через прокси Алисы AI в Supabase', async () => {
    const aliceFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          text: 'Антон, добрый день! Прошу уточнить статус заявки № 003.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', aliceFetch);

    const improved = await improveEmailDraft({
      provider: 'alice',
      aliceConfig: { folderId: 'b1gFolder', apiKey: 'AQVNkey' },
      aliceProxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      recipientType: 'supply',
      subject: 'Статус заявки № 003',
      body: 'Антон привет как дела по заявке 003',
    });

    expect(improved).toBe('Антон, добрый день! Прошу уточнить статус заявки № 003.');
    expect(aliceFetch).toHaveBeenCalledTimes(1);

    const [calledUrl, init] = aliceFetch.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('https://demo.supabase.co/functions/v1/alice-ai-proxy');
    const payload = JSON.parse(String(init.body)) as {
      apiKey: string;
      folderId: string;
      prompt: string;
    };
    expect(payload.apiKey).toBe('AQVNkey');
    expect(payload.folderId).toBe('b1gFolder');
    expect(payload.prompt).toContain('Антон привет как дела по заявке 003');
  });

  it('проверяет ошибки и валидацию testAliceApiKey и testOpenRouterApiKey', async () => {
    await expect(
      testAliceApiKey({
        apiKey: '',
        folderId: 'b1gFolder',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/API-ключ Yandex Cloud/i);

    await expect(
      testAliceApiKey({
        apiKey: 'AQVNkey',
        folderId: '',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/Folder ID/i);

    await expect(testOpenRouterApiKey('')).rejects.toThrow(/OpenRouter/i);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'Invalid key' } }), {
          status: 401,
        })
      )
    );
    await expect(testOpenRouterApiKey('sk-or-bad')).rejects.toThrow(
      /Неверный API-ключ OpenRouter/i
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
      )
    );
    await expect(
      testAliceApiKey({
        apiKey: 'AQVNkey',
        folderId: 'b1gFolder',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/Прокси-функция alice-ai-proxy не найдена в Supabase/i);
  });

  it('классифицирует позиции каталога через ИИ и фильтрует некорректные значения', async () => {
    saveOpenRouterApiKey('sk-or-v1-catalog');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '<think>analyzing items...</think>\n```json\n{"id1":"Электрика и свет","id2":"НеизвестнаяКатегория","id3":"Датчики и автоматика"}\n```',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const result = await classifyCatalogItemsWithAi(
      [
        { id: 'id1', name: 'Конденсатор пусковой', model: 'CD60', manufacturer: 'VEBEX' },
        { id: 'id2', name: 'Что-то редкое' },
        { id: 'id3', name: 'Плата для клап. Узла', manufacturer: 'Ermaf' },
      ],
      ['Кабели', 'Электрика и свет', 'Датчики и автоматика', 'Оборудование', 'Прочее']
    );

    expect(result.provider).toBe('openrouter');
    expect(result.categoriesById).toEqual({
      id1: 'Электрика и свет',
      id3: 'Датчики и автоматика',
    });
  });
});
