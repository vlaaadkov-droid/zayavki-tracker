import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isYandexGatewayHost,
  resolveSupabaseUrl,
} from '../services/supabaseClient';
import { MAX_YANDEX_PROXY_FILE_BYTES } from '../services/invoiceFileStore';

describe('Yandex API Gateway proxy resolution', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('recognizes apigw.yandexcloud.net hostnames strictly', () => {
    expect(isYandexGatewayHost('d5d123abc.apigw.yandexcloud.net')).toBe(true);
    expect(isYandexGatewayHost('D5D123ABC.APIGW.YANDEXCLOUD.NET')).toBe(true);
    expect(isYandexGatewayHost('apigw.yandexcloud.net')).toBe(true);
    expect(isYandexGatewayHost('evilapigw.yandexcloud.net')).toBe(false);
    expect(isYandexGatewayHost('vlaaadkov-droid.github.io')).toBe(false);
    expect(isYandexGatewayHost('fqzobhgfpyaiwgdskoxy.supabase.co')).toBe(false);
  });

  it('prefers same-origin when opened on Yandex API Gateway host', () => {
    expect(
      resolveSupabaseUrl({
        hostname: 'd5d123abc.apigw.yandexcloud.net',
        origin: 'https://d5d123abc.apigw.yandexcloud.net/',
        proxyEnvUrl: 'https://other.apigw.yandexcloud.net',
        directEnvUrl: 'https://fqzobhgfpyaiwgdskoxy.supabase.co',
      })
    ).toBe('https://d5d123abc.apigw.yandexcloud.net');
  });

  it('uses VITE_SUPABASE_PROXY_URL fallback when opened on another host', () => {
    expect(
      resolveSupabaseUrl({
        hostname: 'vlaaadkov-droid.github.io',
        origin: 'https://vlaaadkov-droid.github.io',
        proxyEnvUrl: 'https://d5d123abc.apigw.yandexcloud.net/',
        directEnvUrl: 'https://fqzobhgfpyaiwgdskoxy.supabase.co',
      })
    ).toBe('https://d5d123abc.apigw.yandexcloud.net');
  });

  it('uses direct Supabase URL when neither Yandex host nor proxy env is set', () => {
    expect(
      resolveSupabaseUrl({
        hostname: 'localhost',
        origin: 'http://localhost:5173',
        proxyEnvUrl: '',
        directEnvUrl: 'https://fqzobhgfpyaiwgdskoxy.supabase.co/',
      })
    ).toBe('https://fqzobhgfpyaiwgdskoxy.supabase.co');
  });

  it('routes Alice AI proxy URL through effective Supabase URL', async () => {
    vi.doMock('../services/supabaseClient', () => ({
      getCurrentAccessToken: vi.fn().mockResolvedValue(null),
      getEffectiveSupabaseUrl: () => 'https://d5dtest.apigw.yandexcloud.net',
    }));
    vi.resetModules();

    const { getAliceProxyUrl } = await import('../services/aiEmailService');
    expect(getAliceProxyUrl()).toBe('https://d5dtest.apigw.yandexcloud.net/functions/v1/alice-ai-proxy');
  });

  it('rejects invoice upload larger than 2.4 MB when using Yandex proxy', async () => {
    vi.doMock('../services/supabaseClient', () => ({
      supabaseClient: { storage: { from: vi.fn() } },
      getCurrentUserId: vi.fn().mockResolvedValue('user-1'),
      isUsingYandexProxy: () => true,
    }));
    vi.resetModules();

    const { saveInvoiceFile } = await import('../services/invoiceFileStore');
    const largeBlob = new File([new Uint8Array(MAX_YANDEX_PROXY_FILE_BYTES + 1)], 'big.pdf', {
      type: 'application/pdf',
    });

    await expect(saveInvoiceFile('req-1', largeBlob, 'inv-1')).rejects.toThrow(
      /Через прокси без VPN можно загружать файлы до 2,3 МБ/
    );
  });
});
