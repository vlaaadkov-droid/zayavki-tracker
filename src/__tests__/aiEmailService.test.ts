import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildEmailImprovePrompt,
  improveEmailDraft,
  testAliceApiKey,
  testGeminiApiKey,
} from '../services/aiEmailService';
import type { ProcurementRequest } from '../types/procurement';

const SAMPLE_REQ: ProcurementRequest = {
  id: 'REQ-2026-011',
  title: 'Цех №3 — Щит освещения',
  status: 'waiting_approval',
  statusUpdatedAt: '2026-12-01T10:00:00Z',
  createdAt: '2026-11-28T10:00:00Z',
  totalAmount: 42350,
  invoiceNumber: 'УТ-1415',
  invoiceAmount: 45900,
  notes: '',
  statusHistory: [],
  items: [],
};

describe('aiEmailService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('формирует промпт с учётом адресата и реквизитов заявки', () => {
    const promptDirector = buildEmailImprovePrompt({
      draft: 'привет согласуй пж счет по цеху 3',
      recipient: 'director',
      request: SAMPLE_REQ,
    });
    expect(promptDirector).toContain('Сергей Александрович Аничкин');
    expect(promptDirector).toContain('УТ-1415');
    expect(promptDirector).toContain('привет согласуй пж счет по цеху 3');

    const promptAnton = buildEmailImprovePrompt({
      draft: 'Антон возьми в работу',
      recipient: 'anton',
      request: SAMPLE_REQ,
    });
    expect(promptAnton).toContain('Антон');
    expect(promptAnton).toContain('на «ты»');
  });

  it('улучшает письмо через Gemini 3.8 Flash', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'Сергей Александрович, добрый день! Прошу согласовать счёт № УТ-1415 на сумму 45 900 ₽ по заявке «Цех №3 — Щит освещения».',
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const improved = await improveEmailDraft({
      draft: 'сергей александрович добрый день согласуй счет ут-1415',
      recipient: 'director',
      request: SAMPLE_REQ,
      provider: 'gemini',
      apiKey: 'AIzaTestKey123',
    });

    expect(improved).toContain('Сергей Александрович, добрый день!');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl] = fetchMock.mock.calls[0] as [string];
    expect(calledUrl).toContain('models/gemini-3.8-flash:generateContent');
    expect(calledUrl).toContain('AIzaTestKey123');
  });

  it('показывает понятную ошибку на русском при блокировке региона или неверном ключе Gemini', async () => {
    const vpnFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: { message: 'User location is not supported for the API use.' },
      }),
    });
    vi.stubGlobal('fetch', vpnFetch);

    await expect(
      improveEmailDraft({
        draft: 'тест',
        recipient: 'anton',
        request: SAMPLE_REQ,
        provider: 'gemini',
        apiKey: 'AIzaTestKey123',
      })
    ).rejects.toThrow(/VPN/i);
    expect(vpnFetch).toHaveBeenCalledTimes(1);

    const badKeyFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: { message: 'API key not valid. Please pass a valid API key.' },
      }),
    });
    vi.stubGlobal('fetch', badKeyFetch);

    await expect(
      improveEmailDraft({
        draft: 'тест',
        recipient: 'anton',
        request: SAMPLE_REQ,
        provider: 'gemini',
        apiKey: 'bad-key',
      })
    ).rejects.toThrow(/Неверный Gemini API-ключ/i);
    expect(badKeyFetch).toHaveBeenCalledTimes(1);
  });

  it('показывает понятное сообщение при 503 high demand у Gemini 3.8 Flash', async () => {
    const busyFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        error: {
          message:
            'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
        },
      }),
    });
    vi.stubGlobal('fetch', busyFetch);

    await expect(testGeminiApiKey('AIzaValidKey123')).rejects.toThrow(
      /Gemini 3\.8 Flash временно перегружена/i
    );
    expect(busyFetch).toHaveBeenCalledTimes(1);
    const [calledUrl] = busyFetch.mock.calls[0] as [string];
    expect(calledUrl).toContain('models/gemini-3.8-flash:generateContent');
  });

  it('проверяет рабочий и невалидный Gemini API-ключ через testGeminiApiKey', async () => {
    await expect(testGeminiApiKey('   ')).rejects.toThrow(/Введите Gemini API-ключ/i);

    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
    });
    vi.stubGlobal('fetch', okFetch);
    await expect(testGeminiApiKey('AIzaValidKey123')).resolves.toBeUndefined();
    expect(okFetch).toHaveBeenCalledTimes(1);
    const [calledUrl] = okFetch.mock.calls[0] as [string];
    expect(calledUrl).toContain('models/gemini-3.8-flash:generateContent');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          error: { message: 'User location is not supported for the API use.' },
        }),
      })
    );
    await expect(testGeminiApiKey('AIzaValidKey123')).rejects.toThrow(/VPN/i);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: { message: 'API key not valid.' },
        }),
      })
    );
    await expect(testGeminiApiKey('bad-key')).rejects.toThrow(/Неверный Gemini API-ключ/i);
  });

  it('улучшает письмо через Алису AI (прокси Supabase) и очищает теги размышлений', async () => {
    const aliceFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        text: '<think>проверяю вежливость</think>Антон, добрый день! Возьми, пожалуйста, заявку в работу.',
      }),
    });
    vi.stubGlobal('fetch', aliceFetch);

    const improved = await improveEmailDraft({
      draft: 'Антон возьми в работу',
      recipient: 'anton',
      request: SAMPLE_REQ,
      provider: 'alice',
      aliceConfig: { apiKey: 'AQVNtest123', folderId: 'b1gfolder999' },
      aliceProxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
    });

    expect(improved).toBe('Антон, добрый день! Возьми, пожалуйста, заявку в работу.');
    expect(aliceFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = aliceFetch.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('https://demo.supabase.co/functions/v1/alice-ai-proxy');
    const parsedBody = JSON.parse(String(init.body)) as {
      apiKey: string;
      folderId: string;
      prompt: string;
    };
    expect(parsedBody.apiKey).toBe('AQVNtest123');
    expect(parsedBody.folderId).toBe('b1gfolder999');
    expect(parsedBody.prompt).toContain('Антон');
  });

  it('проверяет конфигурацию и ошибки прокси Алисы AI через testAliceApiKey', async () => {
    await expect(
      testAliceApiKey({
        apiKey: 'AQVNtest',
        folderId: '  ',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/Введите Folder ID/i);

    await expect(
      testAliceApiKey({
        apiKey: '  ',
        folderId: 'b1gfolder',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/Введите API-ключ Yandex Cloud/i);

    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ text: 'ОК' }),
    });
    vi.stubGlobal('fetch', okFetch);
    await expect(
      testAliceApiKey({
        apiKey: 'AQVNvalid',
        folderId: 'b1gfolder',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).resolves.toBeUndefined();
    expect(okFetch).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ error: 'Function not found' }),
      })
    );
    await expect(
      testAliceApiKey({
        apiKey: 'AQVNvalid',
        folderId: 'b1gfolder',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/Прокси-функция alice-ai-proxy не найдена в Supabase/i);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Unauthorized' }),
      })
    );
    await expect(
      testAliceApiKey({
        apiKey: 'bad',
        folderId: 'b1gfolder',
        proxyUrl: 'https://demo.supabase.co/functions/v1/alice-ai-proxy',
      })
    ).rejects.toThrow(/Неверный API-ключ или Folder ID/i);
  });
});
