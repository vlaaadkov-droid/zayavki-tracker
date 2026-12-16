import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: false,
  getCurrentUserId: vi.fn(async () => 'user-1'),
  isUsingYandexProxy: () => false,
}));

import { validateUploadedFile } from '../services/invoiceFileStore';
import { updateMyOrgProfile } from '../services/organizationService';
import {
  clearSecurityEventsForTests,
  getRecentSecurityEvents,
  logSecurityEvent,
  sanitizeSecurityMeta,
} from '../utils/securityLogger';

describe('Stage 5 structured security logging', () => {
  beforeEach(() => {
    clearSecurityEventsForTests();
  });

  it('sanitizeSecurityMeta strips passwords, tokens, keys, and authorization fields', () => {
    const clean = sanitizeSecurityMeta({
      emailDomain: 'yandex.ru',
      reason: 'bad_credentials',
      password: 'my-secret-password',
      appPassword: 'abcd-efgh-ijkl-mnop',
      token: 'eyJ.secret.jwt',
      apiKey: 'AQVN123456',
      secret: 'top-secret',
      authorization: 'Bearer abc',
      attempt: 2,
    });

    expect(clean).toEqual({
      emailDomain: 'yandex.ru',
      reason: 'bad_credentials',
      attempt: 2,
    });
  });

  it('logSecurityEvent caps ring buffer at 50 entries and records structured events', () => {
    for (let i = 0; i < 60; i += 1) {
      logSecurityEvent('access_denied', { index: i });
    }
    const events = getRecentSecurityEvents();
    expect(events).toHaveLength(50);
    expect(events[0].meta.index).toBe(10);
    expect(events[49].meta.index).toBe(59);
    expect(events[49].category).toBe('security');
  });

  it('validateUploadedFile logs file_upload_rejected without sensitive data when rejecting invalid file', async () => {
    const htmlFile = new File(['<html></html>'], 'evil.html', { type: 'text/html' });
    await expect(validateUploadedFile(htmlFile, htmlFile.name)).rejects.toThrow(
      /Недопустимый формат файла/
    );

    const events = getRecentSecurityEvents();
    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('file_upload_rejected');
    expect(events[0].meta).toMatchObject({
      reason: 'disallowed_ext',
      ext: 'html',
    });
  });

  it('updateMyOrgProfile strips base64 avatar_url from JWT user_metadata while saving it to org profile RPC', async () => {
    const updateUserSpy = vi.fn().mockResolvedValue({ error: null });
    const rpcSpy = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      auth: { updateUser: updateUserSpy },
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    const base64Avatar = 'data:image/jpeg;base64,' + 'A'.repeat(2000);
    await updateMyOrgProfile(
      {
        fullName: 'Ксенофонтов В.',
        position: 'Инженер',
        avatarUrl: base64Avatar,
      },
      mockClient
    );

    expect(updateUserSpy).toHaveBeenCalledWith({
      data: expect.objectContaining({
        full_name: 'Ксенофонтов В.',
        position: 'Инженер',
        avatar_url: '',
      }),
    });
    expect(rpcSpy).toHaveBeenCalledWith(
      'update_my_org_profile_extended',
      expect.objectContaining({
        p_avatar_url: base64Avatar,
      })
    );
  });
});
