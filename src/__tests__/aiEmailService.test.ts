import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildEmailImprovePrompt,
  improveEmailDraft,
  testGeminiApiKey,
  testOpenRouterApiKey,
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

  it('возвращает улучшенный текст при успешном ответе Gemini API', async () => {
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
      apiKey: 'AIzaTestKey123',
    });

    expect(improved).toContain('Сергей Александрович, добрый день!');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl] = fetchMock.mock.calls[0] as [string];
    expect(calledUrl).toContain('models/gemini-4-hydrogen:generateContent');
    expect(calledUrl).toContain('AIzaTestKey123');
  });

  it('показывает понятную ошибку на русском при блокировке региона или неверном ключе', async () => {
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
        apiKey: 'bad-key',
      })
    ).rejects.toThrow(/Неверный Gemini API-ключ/i);
    expect(badKeyFetch).toHaveBeenCalledTimes(1);
  });

  it('показывает понятное сообщение при 503 high demand без переключения модели', async () => {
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
      /Gemini 4 Hydrogen временно перегружена/i
    );
    expect(busyFetch).toHaveBeenCalledTimes(1);
    const [calledUrl] = busyFetch.mock.calls[0] as [string];
    expect(calledUrl).toContain('models/gemini-4-hydrogen:generateContent');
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
    expect(calledUrl).toContain('models/gemini-4-hydrogen:generateContent');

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

  it('автоматически переключается на резервный OpenRouter при 503 high demand от Gemini', async () => {
    const fallbackFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({
          error: {
            message: 'This model is currently experiencing high demand.',
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  '<think>проверка тона</think>Антон, добрый день! Возьми, пожалуйста, заявку в работу.',
              },
            },
          ],
        }),
      });
    vi.stubGlobal('fetch', fallbackFetch);

    const onProviderUsed = vi.fn();
    const improved = await improveEmailDraft({
      draft: 'Антон возьми в работу',
      recipient: 'anton',
      request: SAMPLE_REQ,
      apiKey: 'AIzaTestKey123',
      openRouterApiKey: 'sk-or-v1-test123',
      onProviderUsed,
    });

    expect(improved).toBe('Антон, добрый день! Возьми, пожалуйста, заявку в работу.');
    expect(onProviderUsed).toHaveBeenCalledWith('openrouter', true);
    expect(fallbackFetch).toHaveBeenCalledTimes(2);
    const [firstUrl] = fallbackFetch.mock.calls[0] as [string];
    const [secondUrl] = fallbackFetch.mock.calls[1] as [string];
    expect(firstUrl).toContain('models/gemini-4-hydrogen:generateContent');
    expect(secondUrl).toBe('https://openrouter.ai/api/v1/chat/completions');
  });

  it('работает напрямую через OpenRouter, когда ключ Gemini пустой', async () => {
    const orFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: 'Сергей Александрович, добрый день! Прошу согласовать счёт № УТ-1415.',
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', orFetch);

    const onProviderUsed = vi.fn();
    const improved = await improveEmailDraft({
      draft: 'согласуй счет ут-1415',
      recipient: 'director',
      request: SAMPLE_REQ,
      apiKey: '',
      openRouterApiKey: 'sk-or-v1-test123',
      onProviderUsed,
    });

    expect(improved).toContain('Сергей Александрович, добрый день!');
    expect(onProviderUsed).toHaveBeenCalledWith('openrouter', false);
    expect(orFetch).toHaveBeenCalledTimes(1);
  });

  it('проверяет рабочий и невалидный OpenRouter API-ключ через testOpenRouterApiKey', async () => {
    await expect(testOpenRouterApiKey('   ')).rejects.toThrow(/Введите OpenRouter API-ключ/i);

    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: 'ОК' } }],
      }),
    });
    vi.stubGlobal('fetch', okFetch);
    await expect(testOpenRouterApiKey('sk-or-v1-valid')).resolves.toBeUndefined();
    expect(okFetch).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: { message: 'User not found.' },
        }),
      })
    );
    await expect(testOpenRouterApiKey('bad-or-key')).rejects.toThrow(
      /Неверный OpenRouter API-ключ/i
    );
  });
});
