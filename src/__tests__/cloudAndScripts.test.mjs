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

import {
  ALLOWED_SMTP_PORTS,
  formatSmtpError,
  handler as sendYandexMailHandler,
  isBlockedIp,
  parseImapSentFolder,
  resolveImapHost,
  validateAndResolveSmtpHost,
  validateSmtpHost,
} from '../../yandex-cloud/send-yandex-mail/index.mjs';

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

  it('blocks SSRF targets, private/metadata IPs, disallowed ports & translates SMTP errors', async () => {
    expect(ALLOWED_SMTP_PORTS.has(465)).toBe(true);
    expect(ALLOWED_SMTP_PORTS.has(587)).toBe(true);
    expect(ALLOWED_SMTP_PORTS.has(2525)).toBe(true);
    expect(ALLOWED_SMTP_PORTS.has(25)).toBe(false);
    expect(ALLOWED_SMTP_PORTS.has(8080)).toBe(false);

    expect(validateSmtpHost('127.0.0.1').ok).toBe(false);
    expect(validateSmtpHost('localhost').ok).toBe(false);
    expect(validateSmtpHost('mail.internal').ok).toBe(false);
    expect(validateSmtpHost('printer.local').ok).toBe(false);
    expect(validateSmtpHost('smtp.mail.ru').ok).toBe(true);

    expect(isBlockedIp('127.0.0.1')).toBe(true);
    expect(isBlockedIp('10.0.0.5')).toBe(true);
    expect(isBlockedIp('172.16.10.2')).toBe(true);
    expect(isBlockedIp('192.168.1.1')).toBe(true);
    expect(isBlockedIp('169.254.169.254')).toBe(true);
    expect(isBlockedIp('0.0.0.0')).toBe(true);
    expect(isBlockedIp('::1')).toBe(true);
    expect(isBlockedIp('fc00::1')).toBe(true);
    expect(isBlockedIp('fe80::1')).toBe(true);
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('77.88.21.158')).toBe(false);
    expect(isBlockedIp('2a02:6b8::1')).toBe(false);

    const dnsSsrf = await validateAndResolveSmtpHost('evil-rebind.example.com', async () => [
      { address: '169.254.169.254', family: 4 },
    ]);
    expect(dnsSsrf.ok).toBe(false);

    const dnsPublic = await validateAndResolveSmtpHost('smtp.mail.ru', async () => [
      { address: '94.100.180.160', family: 4 },
    ]);
    expect(dnsPublic).toEqual({ ok: true, host: 'smtp.mail.ru' });

    expect(formatSmtpError({ code: 'EAUTH', message: '535 5.7.8' })).toContain('пароль приложения');
    expect(formatSmtpError({ code: 'ENOTFOUND', message: 'getaddrinfo' })).toContain('не удалось найти');
    expect(formatSmtpError({ code: 'ETIMEDOUT', message: 'timeout' })).toContain('сменить порт');
    expect(formatSmtpError({ message: '553 5.7.1 sender rejected' })).toContain('отклонил адрес');

    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 'u1' }), { status: 200 }))
    );

    const resBadPort = await sendYandexMailHandler({
      httpMethod: 'POST',
      headers: {
        origin: 'https://vlaaadkov-droid.github.io',
        'x-supabase-auth': 'good-token',
      },
      body: JSON.stringify({
        action: 'test',
        host: 'smtp.mail.ru',
        port: 25,
        fromEmail: 'user@mail.ru',
        password: 'app-password',
      }),
    });
    expect(resBadPort.statusCode).toBe(400);

    const resSsrfHost = await sendYandexMailHandler({
      httpMethod: 'POST',
      headers: {
        origin: 'https://vlaaadkov-droid.github.io',
        'x-supabase-auth': 'good-token',
      },
      body: JSON.stringify({
        action: 'test',
        host: '127.0.0.1',
        port: 465,
        fromEmail: 'user@mail.ru',
        password: 'app-password',
      }),
    });
    expect(resSsrfHost.statusCode).toBe(400);
  });

  it('resolves IMAP hosts and parses Sent folder from IMAP LIST', () => {
    expect(resolveImapHost('smtp.yandex.ru')).toBe('imap.yandex.ru');
    expect(resolveImapHost('smtp.mail.ru')).toBe('imap.mail.ru');
    expect(resolveImapHost('smtp.rambler.ru')).toBe('imap.rambler.ru');
    expect(resolveImapHost('smtp.gmail.com')).toBeNull();

    const yandexList = [
      '* LIST (\\HasNoChildren) "|" "INBOX"',
      '* LIST (\\HasNoChildren \\Sent) "|" "&BB4EQgQ,BEAEMAQyBDsENQQ9BD0ESwQ1-"',
    ].join('\r\n');
    expect(parseImapSentFolder(yandexList)).toBe('&BB4EQgQ,BEAEMAQyBDsENQQ9BD0ESwQ1-');

    const fallbackList = '* LIST (\\HasNoChildren) "/" "Sent Items"';
    expect(parseImapSentFolder(fallbackList)).toBe('Sent Items');
    expect(parseImapSentFolder('')).toBe('Sent');
  });
});
