import { describe, expect, it } from 'vitest';
import { NEW_USER_WINDOW_MS, shouldAutoOpenWelcome } from '../utils/welcome';

describe('shouldAutoOpenWelcome', () => {
  const now = Date.parse('2026-12-05T12:00:00.000Z');

  it('does not open for existing user older than 24h without pending signup', () => {
    expect(
      shouldAutoOpenWelcome({
        userId: 'user-old-1',
        userEmail: 'owner@yandex.ru',
        createdAt: '2026-11-20T10:00:00.000Z',
        pendingSignupEmail: null,
        alreadySeen: false,
        nowMs: now,
      })
    ).toBe(false);
  });

  it('opens once for newly registered user matching pendingSignupEmail', () => {
    expect(
      shouldAutoOpenWelcome({
        userId: 'user-new-1',
        userEmail: 'NewUser@Yandex.ru',
        createdAt: '2026-11-20T10:00:00.000Z',
        pendingSignupEmail: ' newuser@yandex.ru ',
        alreadySeen: false,
        nowMs: now,
      })
    ).toBe(true);
  });

  it('opens once for fresh account created within 24h even on another device', () => {
    const recentCreatedAt = new Date(now - NEW_USER_WINDOW_MS + 60_000).toISOString();
    expect(
      shouldAutoOpenWelcome({
        userId: 'user-new-2',
        userEmail: 'colleague@mail.ru',
        createdAt: recentCreatedAt,
        pendingSignupEmail: null,
        alreadySeen: false,
        nowMs: now,
      })
    ).toBe(true);
  });

  it('does not open again once alreadySeen is true', () => {
    expect(
      shouldAutoOpenWelcome({
        userId: 'user-new-1',
        userEmail: 'newuser@yandex.ru',
        createdAt: new Date(now - 5_000).toISOString(),
        pendingSignupEmail: 'newuser@yandex.ru',
        alreadySeen: true,
        nowMs: now,
      })
    ).toBe(false);
  });

  it('does not open if pendingSignupEmail belongs to another address', () => {
    expect(
      shouldAutoOpenWelcome({
        userId: 'user-old-1',
        userEmail: 'owner@yandex.ru',
        createdAt: '2026-10-01T10:00:00.000Z',
        pendingSignupEmail: 'other@yandex.ru',
        alreadySeen: false,
        nowMs: now,
      })
    ).toBe(false);
  });

  it('does not open when userId is missing', () => {
    expect(
      shouldAutoOpenWelcome({
        userId: null,
        userEmail: 'newuser@yandex.ru',
        createdAt: new Date(now - 1_000).toISOString(),
        pendingSignupEmail: 'newuser@yandex.ru',
        alreadySeen: false,
        nowMs: now,
      })
    ).toBe(false);
  });
});
