import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALICE_STEPS,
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
});
