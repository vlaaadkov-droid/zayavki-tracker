import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildEmailImprovePrompt,
  classifyCatalogItemsWithAi,
  clearLocalAiSettings,
  getAliceConfig,
  getSelectedAiProvider,
  hasAliceConfig,
  improveEmailDraft,
  saveAliceConfig,
  stripThinkingBlocks,
  testAliceApiKey,
} from '../services/aiEmailService';

const { mockGetCurrentAccessToken } = vi.hoisted(() => ({
  mockGetCurrentAccessToken: vi.fn<() => Promise<string | null>>().mockResolvedValue('mock-jwt-token'),
}));

vi.mock('../services/supabaseClient', () => ({
  getCurrentAccessToken: mockGetCurrentAccessToken,
  getCurrentUserId: vi.fn().mockResolvedValue('mock-user-id'),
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

describe('aiEmailService (Alice AI only)', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
    mockGetCurrentAccessToken.mockResolvedValue('mock-jwt-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('сохраняет и читает ключи только Алисы AI локально и очищает устаревшие ключи других моделей', () => {
    expect(hasAliceConfig()).toBe(false);
    expect(getSelectedAiProvider()).toBe('alice');

    globalThis.localStorage.setItem('procurement_openrouter_api_key', 'sk-or-legacy');
    globalThis.localStorage.setItem('procurement_gemini_api_key', 'AIza-legacy');
    globalThis.localStorage.setItem('procurement_ai_provider', 'openrouter');

    expect(getSelectedAiProvider()).toBe('alice');

    saveAliceConfig({ folderId: '  b1gFolder1  ', apiKey: '  AQVNkey1  ' });
    expect(hasAliceConfig()).toBe(true);
    expect(getAliceConfig()).toEqual({
      folderId: 'b1gFolder1',
      apiKey: 'AQVNkey1',
    });

    clearLocalAiSettings();
    expect(hasAliceConfig()).toBe(false);
    expect(globalThis.localStorage.getItem('procurement_openrouter_api_key')).toBeNull();
    expect(globalThis.localStorage.getItem('procurement_gemini_api_key')).toBeNull();
    expect(globalThis.localStorage.getItem('procurement_ai_provider')).toBeNull();
  });

  it('запрещает вызов improveEmailDraft без собственных ключей пользователя', async () => {
    await expect(
      improveEmailDraft({
        recipientType: 'director',
        subject: 'Счёт № 1415',
        body: 'Прошу согласовать счёт',
      })
    ).rejects.toThrow(/Folder ID и API-ключ Алисы AI/i);
  });

  it('формирует промпт с названием заявки, счётом и суммой без внутреннего кода REQ-...', () => {
    const promptAuto = buildEmailImprovePrompt({
      subject: 'Согласование счёта № УТ-1415',
      body: 'Привет, согласуй счёт 1415 на 142 669 руб.',
      recipientType: 'director',
      request: {
        title: 'Заявка теплогенераторы',
        invoiceNumber: 'УТ-1415',
        amountFormatted: '142 669 ₽',
      },
    });

    expect(promptAuto).toContain('Заявка теплогенераторы');
    expect(promptAuto).toContain('УТ-1415');
    expect(promptAuto).toContain('142 669 ₽');
    expect(promptAuto).not.toContain('REQ-2026-003');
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

  it('очищает блоки <think> и markdown-рамки', () => {
    const raw =
      '<think>\nРазмышления модели...\n</think>\n```\nДобрый день! Прошу согласовать счёт № УТ-1415.\n```';
    expect(stripThinkingBlocks(raw)).toBe(
      'Добрый день! Прошу согласовать счёт № УТ-1415.'
    );
  });

  it('улучшает черновик через прокси Алисы AI в Supabase строго с ключом пользователя', async () => {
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
      aliceConfig: { folderId: 'b1gUserFolder', apiKey: 'AQVNUserKey' },
      aliceProxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      recipientType: 'supply',
      subject: 'Статус заявки № 003',
      body: 'Антон привет как дела по заявке 003',
      customInstruction: 'Сделай в 2 предложения',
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
    expect(payload.apiKey).toBe('AQVNUserKey');
    expect(payload.folderId).toBe('b1gUserFolder');
    expect(payload.prompt).toContain('Сделай в 2 предложения');
  });

  it('проверяет ошибки и валидацию testAliceApiKey', async () => {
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

  it('классифицирует позиции каталога через Алису AI и фильтрует некорректные значения', async () => {
    saveAliceConfig({ folderId: 'b1gCatalog', apiKey: 'AQVNCatalog' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            text: '<think>analyzing items...</think>\n```json\n{"id1":"Розетки и освещение","id2":"НеизвестнаяКатегория","id3":"КИПиА и автоматика"}\n```',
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
      ['Кабель и провод', 'Розетки и освещение', 'КИПиА и автоматика', 'Вентиляция и отопление', 'Прочее'],
      { aliceProxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy' }
    );

    expect(result.provider).toBe('alice');
    expect(result.categoriesById).toEqual({
      id1: 'Розетки и освещение',
      id3: 'КИПиА и автоматика',
    });
  });

  it('инструктирует Алису AI не спрашивать руководителя про запуск в оплату', () => {
    const prompt = buildEmailImprovePrompt({
      subject: 'Напоминание о согласовании: Теплогенераторы',
      body: 'Сергей Александрович, добрый день!',
      recipientType: 'director',
    });

    expect(prompt).toContain('НЕ пиши от лица автора «можем ли запускать в оплату»');
    expect(prompt).toContain('удалось ли согласовать счёт?');
  });

  it('не отправляет запрос в облачный прокси Алисы AI в локальном режиме без сессии', async () => {
    mockGetCurrentAccessToken.mockResolvedValueOnce(null);
    const aliceFetch = vi.fn();
    vi.stubGlobal('fetch', aliceFetch);

    await expect(
      improveEmailDraft({
        aliceConfig: { folderId: 'b1gLocal', apiKey: 'AQVNLocal' },
        aliceProxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
        recipientType: 'director',
        subject: 'Тест',
        body: 'Текст',
      })
    ).rejects.toThrow(/войдите в облачный аккаунт/i);

    expect(aliceFetch).not.toHaveBeenCalled();
  });
});
