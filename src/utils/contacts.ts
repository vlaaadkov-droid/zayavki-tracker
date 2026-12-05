import type {
  ContactRolePreset,
  EmailContact,
  WorkspacePreferences,
} from '../types/procurement';
import { normalizeLoginId } from './loginId';

export const DEFAULT_SUPPLY_CONTACT_ID = 'default-supply';
export const DEFAULT_DIRECTOR_CONTACT_ID = 'default-director';

export function createContactId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `contact-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `contact-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function splitGreetingToNameParts(rawGreeting: string): {
  lastName: string;
  firstName: string;
  middleName: string;
} {
  const parts = rawGreeting
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) {
    return { lastName: '', firstName: '', middleName: '' };
  }
  if (parts.length === 1) {
    return { lastName: '', firstName: parts[0], middleName: '' };
  }
  if (parts.length === 2) {
    return { lastName: '', firstName: parts[0], middleName: parts[1] };
  }
  return {
    lastName: parts[0],
    firstName: parts[1],
    middleName: parts.slice(2).join(' '),
  };
}

function normalizeRolePreset(value: unknown): ContactRolePreset {
  if (value === 'supply' || value === 'director' || value === 'other') {
    return value;
  }
  return 'other';
}

export function normalizeEmailContact(
  raw?: Partial<EmailContact> | null,
  fallbackId?: string
): EmailContact {
  const src = raw ?? {};
  const id = typeof src.id === 'string' && src.id.trim() ? src.id.trim() : fallbackId || createContactId();
  return {
    id,
    position: typeof src.position === 'string' ? src.position.trim() : '',
    lastName: typeof src.lastName === 'string' ? src.lastName.trim() : '',
    firstName: typeof src.firstName === 'string' ? src.firstName.trim() : '',
    middleName: typeof src.middleName === 'string' ? src.middleName.trim() : '',
    email: typeof src.email === 'string' && src.email.trim() ? src.email.trim().toLowerCase() : undefined,
    loginId: normalizeLoginId(src.loginId) || undefined,
    rolePreset: normalizeRolePreset(src.rolePreset),
  };
}

export function buildDefaultContactsFromLegacy(
  supplyName = 'Антон',
  supplyGreeting = 'Антон',
  directorName = 'Руководитель',
  directorGreeting = 'Сергей Александрович'
): EmailContact[] {
  const supplyParts = splitGreetingToNameParts(supplyGreeting || supplyName);
  const directorParts = splitGreetingToNameParts(directorGreeting || directorName);

  return [
    {
      id: DEFAULT_SUPPLY_CONTACT_ID,
      position: supplyName.trim() && supplyName.trim() !== supplyParts.firstName ? supplyName.trim() : 'Снабженец',
      lastName: supplyParts.lastName,
      firstName: supplyParts.firstName || supplyName.trim() || 'Антон',
      middleName: supplyParts.middleName,
      rolePreset: 'supply',
    },
    {
      id: DEFAULT_DIRECTOR_CONTACT_ID,
      position: directorName.trim() || 'Руководитель',
      lastName: directorParts.lastName,
      firstName: directorParts.firstName || 'Сергей',
      middleName: directorParts.middleName,
      rolePreset: 'director',
    },
  ];
}

export function formatContactGreeting(contact?: Partial<EmailContact> | null): string {
  if (!contact) return 'Коллега';
  const first = contact.firstName?.trim() ?? '';
  const middle = contact.middleName?.trim() ?? '';
  const last = contact.lastName?.trim() ?? '';
  const position = contact.position?.trim() ?? '';

  if (first && middle) return `${first} ${middle}`;
  if (first) return first;
  if (last) return last;
  if (position) return position;
  return 'Коллега';
}

export function formatContactFullName(contact?: Partial<EmailContact> | null): string {
  if (!contact) return 'Участник';
  const parts = [
    contact.lastName?.trim() ?? '',
    contact.firstName?.trim() ?? '',
    contact.middleName?.trim() ?? '',
  ].filter(Boolean);

  if (parts.length > 0) return parts.join(' ');
  const position = contact.position?.trim() ?? '';
  return position || 'Участник';
}

export function formatContactLineWithPosition(contact?: Partial<EmailContact> | null): string {
  if (!contact) return 'Участник';
  const position = contact.position?.trim() ?? '';
  const nameParts = [
    contact.lastName?.trim() ?? '',
    contact.firstName?.trim() ?? '',
    contact.middleName?.trim() ?? '',
  ].filter(Boolean);
  const fullName = nameParts.join(' ');

  if (position && fullName) {
    return `${position} — ${fullName}`;
  }
  return fullName || position || 'Участник';
}

export function formatContactOptionLabel(contact?: Partial<EmailContact> | null): string {
  if (!contact) return 'Участник';
  const position = contact.position?.trim() ?? '';
  const nameParts = [
    contact.lastName?.trim() ?? '',
    contact.firstName?.trim() ?? '',
    contact.middleName?.trim() ?? '',
  ].filter(Boolean);
  const fullName = nameParts.join(' ');

  if (fullName && position) {
    return `${fullName} · ${position}`;
  }
  return fullName || position || 'Участник';
}

export function formatContactStatusName(
  contact: Partial<EmailContact> | undefined | null,
  role: 'supply' | 'director',
  fallback = role === 'supply' ? 'Антон' : 'Руководитель'
): string {
  if (!contact) return fallback;
  const first = contact.firstName?.trim() ?? '';
  const middle = contact.middleName?.trim() ?? '';
  const last = contact.lastName?.trim() ?? '';
  const position = contact.position?.trim() ?? '';

  if (role === 'supply') {
    return first || position || last || fallback;
  }
  return position || (first && middle ? `${first} ${middle}` : first) || last || fallback;
}

export function getContactsList(prefs?: WorkspacePreferences | null): EmailContact[] {
  if (prefs?.emailContacts && prefs.emailContacts.length > 0) {
    return prefs.emailContacts.map((c, idx) => normalizeEmailContact(c, `contact-${idx + 1}`));
  }
  return buildDefaultContactsFromLegacy(
    prefs?.supplyName,
    prefs?.supplyGreeting,
    prefs?.directorName,
    prefs?.directorGreeting
  );
}

export function findContactById(
  contacts: readonly EmailContact[],
  id?: string | null
): EmailContact | undefined {
  if (!id) return undefined;
  return contacts.find((c) => c.id === id);
}
