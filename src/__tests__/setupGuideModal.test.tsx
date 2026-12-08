import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALICE_STEPS,
  CUSTOM_SMTP_STEPS,
  GMAIL_STEPS,
  MAILRU_STEPS,
  RAMBLER_STEPS,
  SetupGuideModal,
  YANDEX_MAIL_STEPS,
} from '../components/SetupGuideModal';

describe('SetupGuideModal visual step-by-step instructions', () => {
  it('renders nothing when closed', () => {
    const html = renderToStaticMarkup(
      <SetupGuideModal isOpen={false} mode="yandex_mail" onClose={() => {}} />
    );
    expect(html).toBe('');
  });

  it('renders all 7 visual Yandex Mail steps, mini-card images, checklist and quick links', () => {
    const html = renderToStaticMarkup(
      <SetupGuideModal isOpen mode="yandex_mail" onClose={() => {}} />
    );

    expect(html).toContain('Пошаговая инструкция: подключение Яндекс.Почты');
    expect(html).toContain('Выполнено 0 из 7');
    expect(YANDEX_MAIL_STEPS).toHaveLength(7);

    for (const step of YANDEX_MAIL_STEPS) {
      expect(html).toContain(step.title);
      expect(step.imageSrc).toBeTruthy();
      expect(html).toContain(step.imageSrc!);
    }

    expect(html).toContain('./guides/yandex-mail/step-1-yandex-settings.png');
    expect(html).toContain('./guides/yandex-mail/step-2-yandex-all-settings.png');
    expect(html).toContain('./guides/yandex-mail/step-3-yandex-imap.png');
    expect(html).toContain('./guides/yandex-mail/step-4-yandex-id-security.png');
    expect(html).toContain('./guides/yandex-mail/step-5-yandex-id-mail-plus.png');
    expect(html).toContain('./guides/yandex-mail/step-6-yandex-id-modal.png');
    expect(html).toContain('./guides/yandex-mail/step-7-app-settings.png');
    expect(html).toContain('Увеличить');
    expect(html).toContain('https://mail.yandex.ru/#setup/client');
    expect(html).toContain('https://id.yandex.ru/security/app-passwords');
  });

  it('renders all 5 Alice AI setup steps without Yandex Mail checklist', () => {
    const html = renderToStaticMarkup(
      <SetupGuideModal isOpen mode="alice" onClose={() => {}} />
    );

    expect(html).toContain('Пошаговая инструкция: как подключить Алису AI');
    expect(html).not.toContain('Выполнено 0 из');
    expect(ALICE_STEPS).toHaveLength(5);

    for (const step of ALICE_STEPS) {
      expect(html).toContain(step.title);
    }
  });

  it('renders Mail.ru, Gmail, Rambler and Custom SMTP guides with direct links and illustrations', () => {
    const mailruHtml = renderToStaticMarkup(
      <SetupGuideModal isOpen mode="mailru" onClose={() => {}} />
    );
    expect(mailruHtml).toContain('Пошаговая инструкция: подключение Mail.ru / VK WorkMail');
    expect(mailruHtml).toContain('https://e.mail.ru/settings/security');
    expect(mailruHtml).toContain('https://account.mail.ru/user/2-step-auth/passwords/');
    expect(MAILRU_STEPS).toHaveLength(3);

    const gmailHtml = renderToStaticMarkup(
      <SetupGuideModal isOpen mode="gmail" onClose={() => {}} />
    );
    expect(gmailHtml).toContain('Пошаговая инструкция: подключение Gmail / Google Workspace');
    expect(gmailHtml).toContain('https://myaccount.google.com/security');
    expect(gmailHtml).toContain('https://myaccount.google.com/apppasswords');
    expect(GMAIL_STEPS).toHaveLength(2);

    const ramblerHtml = renderToStaticMarkup(
      <SetupGuideModal isOpen mode="rambler" onClose={() => {}} />
    );
    expect(ramblerHtml).toContain('Пошаговая инструкция: подключение Рамблер/почты');
    expect(ramblerHtml).toContain('https://mail.rambler.ru/settings/mailapps');
    expect(ramblerHtml).toContain('https://id.rambler.ru/account/security');
    expect(RAMBLER_STEPS).toHaveLength(2);

    const customHtml = renderToStaticMarkup(
      <SetupGuideModal isOpen mode="custom" onClose={() => {}} />
    );
    expect(customHtml).toContain('Пошаговая инструкция: свой корпоративный SMTP');
    expect(customHtml).toContain('./guides/custom/step-1-smtp.svg');
    expect(CUSTOM_SMTP_STEPS).toHaveLength(1);
  });
});
