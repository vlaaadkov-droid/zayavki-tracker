import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildStatusMetaMap } from '../constants/statuses';
import { saveUserSettings, syncSettingsOnLogin } from '../services/userSettingsService';
import type { EmailContact, ProcurementRequest } from '../types/procurement';
import {
  formatContactFullName,
  formatContactGreeting,
  formatContactLineWithPosition,
  formatContactOptionLabel,
  getContactsList,
} from '../utils/contacts';
import { buildEmailBodyWithContacts, EMAIL_TEMPLATES } from '../utils/templates';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../utils/workspacePrefs';

const SAMPLE_REQ: ProcurementRequest = {
  id: 'REQ-2026-015',
  title: 'Насосная станция',
  status: 'waiting_invoice',
  statusUpdatedAt: '2026-12-01T10:00:00.000Z',
  createdAt: '2026-12-01T09:00:00.000Z',
  totalAmount: 55000,
  invoiceNumber: 'СЧ-778',
  invoiceAmount: 55000,
  notes: '',
  statusHistory: [],
  items: [],
};

describe('contacts, status labels & multi-participant emails', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
      configurable: true,
    });
  });

  it('uses "Жду счёт" wording for waiting_invoice status', () => {
    const map = buildStatusMetaMap(DEFAULT_WORKSPACE_PREFERENCES);
    expect(map.waiting_invoice.label).toBe('Жду счёт (Антон)');
    expect(map.waiting_invoice.shortLabel).toBe('Жду счёт');
  });

  it('formats greeting, full name, option label, and position line cleanly', () => {
    const contact: EmailContact = {
      id: 'c-1',
      position: 'Главный инженер',
      lastName: 'Петров',
      firstName: 'Алексей',
      middleName: 'Игоревич',
      rolePreset: 'director',
    };

    expect(formatContactGreeting(contact)).toBe('Алексей Игоревич');
    expect(formatContactFullName(contact)).toBe('Петров Алексей Игоревич');
    expect(formatContactLineWithPosition(contact)).toBe(
      'Главный инженер — Петров Алексей Игоревич'
    );
    expect(formatContactOptionLabel(contact)).toBe(
      'Петров Алексей Игоревич · Главный инженер'
    );
  });

  it('builds email with custom primary recipient and additional participants in copy', () => {
    const primary: EmailContact = {
      id: 'c-primary',
      position: 'Начальник ОМТС',
      lastName: 'Смирнов',
      firstName: 'Дмитрий',
      middleName: 'Олегович',
      rolePreset: 'supply',
    };
    const copy1: EmailContact = {
      id: 'c-copy-1',
      position: 'Главный энергетик',
      lastName: 'Кузнецов',
      firstName: 'Игорь',
      middleName: 'Сергеевич',
      rolePreset: 'other',
    };
    const copy2: EmailContact = {
      id: 'c-copy-2',
      position: 'Бухгалтер',
      lastName: 'Соколова',
      firstName: 'Мария',
      middleName: 'Павловна',
      rolePreset: 'other',
    };

    const tpl = EMAIL_TEMPLATES.find((t) => t.id === 'director_approval')!;
    const body = buildEmailBodyWithContacts(tpl, SAMPLE_REQ, {
      primaryContact: primary,
      additionalContacts: [primary, copy1, copy2],
    });

    expect(body).toContain('Дмитрий Олегович, добрый день!');
    expect(body).toContain('Участники в копии:');
    expect(body).toContain('• Главный энергетик — Кузнецов Игорь Сергеевич');
    expect(body).toContain('• Бухгалтер — Соколова Мария Павловна');
    expect(body).not.toContain('• Начальник ОМТС — Смирнов Дмитрий Олегович');
  });

  it('syncs email_contacts to and from Supabase userSettingsService', async () => {
    const customContacts: EmailContact[] = [
      {
        id: 'sup-1',
        position: 'Менеджер снабжения',
        lastName: 'Орлов',
        firstName: 'Кирилл',
        middleName: 'Андреевич',
        rolePreset: 'supply',
      },
      {
        id: 'dir-1',
        position: 'Технический директор',
        lastName: 'Аничкин',
        firstName: 'Сергей',
        middleName: 'Александрович',
        rolePreset: 'director',
      },
    ];

    const upsertSpy = vi.fn().mockResolvedValue({ error: null });
    const maybeSingleSpy = vi.fn().mockResolvedValue({
      data: {
        user_id: 'u-1',
        theme: 'dark',
        ai_provider: 'alice',
        alice_folder_id: '',
        alice_api_key: '',
        email_contacts: customContacts,
        supply_contact_id: 'sup-1',
        director_contact_id: 'dir-1',
      },
      error: null,
    });
    const eqSpy = vi.fn(() => ({ maybeSingle: maybeSingleSpy }));
    const selectSpy = vi.fn(() => ({ eq: eqSpy }));
    const client = {
      from: vi.fn(() => ({ select: selectSpy, upsert: upsertSpy })),
    } as unknown as SupabaseClient;

    const synced = await syncSettingsOnLogin('u-1', 'dark', client);
    expect(getContactsList(synced)).toHaveLength(2);
    expect(synced.supplyName).toBe('Кирилл');
    expect(synced.directorGreeting).toBe('Сергей Александрович');

    await saveUserSettings('u-1', { emailContacts: customContacts }, client);
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.email_contacts).toEqual(customContacts);
    expect(payload.supply_contact_id).toBe('sup-1');
    expect(payload.director_contact_id).toBe('dir-1');
  });
});
