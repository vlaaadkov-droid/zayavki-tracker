import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockVerify, mockSendMail } = vi.hoisted(() => ({
  mockVerify: vi.fn(async () => true),
  mockSendMail: vi.fn(async () => ({ messageId: 'msg-1' })),
}));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({
      verify: mockVerify,
      sendMail: mockSendMail,
    })),
  },
}));

import { handler as sendYandexMailHandler } from '../../yandex-cloud/send-yandex-mail/index.mjs';

describe('Cloud function & telegram-digest security audit fixes', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...prevEnv };
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    vi.unstubAllGlobals();
  });

  it('enforces Origin, required Supabase JWT config, and 2.5 MB attachment limit in send-yandex-mail', async () => {
    const resNoOrigin = await sendYandexMailHandler({
      httpMethod: 'POST',
      headers: {},
      body: '{}',
    });
    expect(resNoOrigin.statusCode).toBe(403);

    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    const resNoEnv = await sendYandexMailHandler({
      httpMethod: 'POST',
      headers: { origin: 'https://vlaaadkov-droid.github.io' },
      body: '{}',
    });
    expect(resNoEnv.statusCode).toBe(503);

    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401 }))
    );

    const resBadJwt = await sendYandexMailHandler({
      httpMethod: 'POST',
      headers: {
        origin: 'https://vlaaadkov-droid.github.io',
        'x-supabase-auth': 'bad-token',
      },
      body: JSON.stringify({
        fromEmail: 'me@yandex.ru',
        appPassword: 'abcdefghijklmnop',
      }),
    });
    expect(resBadJwt.statusCode).toBe(401);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 'u1' }), { status: 200 }))
    );
    const bigB64 = Buffer.alloc(2_500_500).toString('base64');
    const resBigAtt = await sendYandexMailHandler({
      httpMethod: 'POST',
      headers: {
        origin: 'https://vlaaadkov-droid.github.io',
        'x-supabase-auth': 'good-token',
      },
      body: JSON.stringify({
        action: 'send',
        fromEmail: 'me@yandex.ru',
        appPassword: 'abcdefghijklmnop',
        to: ['to@yandex.ru'],
        subject: 'Тест',
        attachments: [{ filename: 'scan.pdf', contentBase64: bigB64 }],
      }),
    });
    expect(resBigAtt.statusCode).toBe(400);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('telegram-digest.mjs avoids select=* secrets, filters SLA statuses, and paginates via Range', () => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/telegram-digest.mjs');
    const source = fs.readFileSync(scriptPath, 'utf8');

    expect(source).not.toContain('user_settings?select=*');
    expect(source).not.toContain('yandex_mail_app_password');
    expect(source).not.toContain('alice_api_key');
    expect(source).toContain('Range:');
    expect(source).toContain('status=in.(waiting_invoice,waiting_approval,in_delivery,partial)');
  });
});
