import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: false,
  getCurrentUserId: vi.fn(async () => 'user-1'),
  getCurrentAccessToken: vi.fn(async () => 'jwt-token'),
  setRememberMePreference: vi.fn(),
  setRememberedEmail: vi.fn(),
}));

vi.mock('../services/userSettingsService', () => ({
  clearCrossUserBrowserState: vi.fn(async () => {}),
}));

import {
  MIN_NEW_PASSWORD_LENGTH,
  completePasswordReset,
  requestPasswordReset,
} from '../services/authService';

describe('Stage 3 auth & password reset security', () => {
  it('requestPasswordReset validates email and calls resetPasswordForEmail with normalized address', async () => {
    const resetSpy = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      auth: {
        resetPasswordForEmail: resetSpy,
      },
    } as unknown as SupabaseClient;

    await expect(requestPasswordReset('invalid-email', mockClient)).rejects.toThrow(
      /корректный адрес/i
    );
    expect(resetSpy).not.toHaveBeenCalled();

    await requestPasswordReset('  User@Example.RU  ', mockClient);
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(resetSpy.mock.calls[0][0]).toBe('user@example.ru');
  });

  it('requestPasswordReset translates expired/rate-limit errors cleanly', async () => {
    const resetSpy = vi.fn().mockResolvedValue({
      error: { message: 'For security purposes, rate limit exceeded' },
    });
    const mockClient = {
      auth: {
        resetPasswordForEmail: resetSpy,
      },
    } as unknown as SupabaseClient;

    await expect(requestPasswordReset('user@example.ru', mockClient)).rejects.toThrow(
      /Слишком много попыток/i
    );
  });

  it('completePasswordReset enforces minimum password length, updates password, and signs out', async () => {
    const updateUserSpy = vi.fn().mockResolvedValue({ error: null });
    const signOutSpy = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      auth: {
        updateUser: updateUserSpy,
        signOut: signOutSpy,
      },
    } as unknown as SupabaseClient;

    await expect(completePasswordReset('1234567', mockClient)).rejects.toThrow(
      new RegExp(`минимум ${MIN_NEW_PASSWORD_LENGTH}`, 'i')
    );
    expect(updateUserSpy).not.toHaveBeenCalled();

    await completePasswordReset('StrongPass123!', mockClient);
    expect(updateUserSpy).toHaveBeenCalledWith({ password: 'StrongPass123!' });
    expect(signOutSpy).toHaveBeenCalledWith({ scope: 'global' });
  });

  it('completePasswordReset translates otp_expired and same_password errors in Russian', async () => {
    const updateUserSpy = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: 'otp_expired' } })
      .mockResolvedValueOnce({
        error: { message: 'New password should be different from the old password.' },
      });
    const signOutSpy = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      auth: {
        updateUser: updateUserSpy,
        signOut: signOutSpy,
      },
    } as unknown as SupabaseClient;

    await expect(completePasswordReset('StrongPass123!', mockClient)).rejects.toThrow(
      /Ссылка для сброса пароля истекла/i
    );
    await expect(completePasswordReset('StrongPass123!', mockClient)).rejects.toThrow(
      /отличаться от старого/i
    );
    expect(signOutSpy).not.toHaveBeenCalled();
  });
});
