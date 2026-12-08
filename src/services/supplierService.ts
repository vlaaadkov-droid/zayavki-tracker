import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrganizationSupplier } from '../types/procurement';
import { getCurrentUserId, supabaseClient } from './supabaseClient';

interface DbSupplierRow {
  id: string;
  org_id: string;
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  notes: string;
  created_at: string;
}

function mapSupplierRow(row: DbSupplierRow): OrganizationSupplier {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    contactName: row.contact_name ?? '',
    email: row.email ?? '',
    phone: row.phone ?? '',
    notes: row.notes ?? '',
    createdAt: row.created_at,
  };
}

export async function fetchOrgSuppliers(
  orgId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationSupplier[]> {
  if (!client || !orgId) return [];
  const { data, error } = await client
    .from('organization_suppliers')
    .select('*')
    .eq('org_id', orgId)
    .order('name', { ascending: true });

  if (error) {
    throw new Error(`Поставщики: ${error.message}`);
  }
  return ((data ?? []) as DbSupplierRow[]).map(mapSupplierRow);
}

export async function createOrgSupplier(
  params: {
    orgId: string;
    name: string;
    email?: string;
    contactName?: string;
    phone?: string;
    notes?: string;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationSupplier> {
  if (!client) {
    throw new Error('Справочник поставщиков доступен в облачном аккаунте');
  }
  const cleanName = params.name.trim();
  if (cleanName.length < 2) {
    throw new Error('Укажите название поставщика (минимум 2 символа)');
  }
  const cleanEmail = (params.email ?? '').trim().toLowerCase();
  if (cleanEmail && !cleanEmail.includes('@')) {
    throw new Error('Укажите корректный email поставщика');
  }

  const userId = await getCurrentUserId();
  const { data, error } = await client
    .from('organization_suppliers')
    .insert({
      org_id: params.orgId,
      name: cleanName,
      email: cleanEmail,
      contact_name: (params.contactName ?? '').trim(),
      phone: (params.phone ?? '').trim(),
      notes: (params.notes ?? '').trim(),
      created_by: userId,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Не удалось добавить поставщика');
  }
  return mapSupplierRow(data as DbSupplierRow);
}

export async function updateOrgSupplier(
  supplierId: string,
  params: {
    name: string;
    email?: string;
    contactName?: string;
    phone?: string;
    notes?: string;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationSupplier> {
  if (!client) {
    throw new Error('Справочник поставщиков доступен в облачном аккаунте');
  }
  const cleanName = params.name.trim();
  if (cleanName.length < 2) {
    throw new Error('Укажите название поставщика (минимум 2 символа)');
  }
  const cleanEmail = (params.email ?? '').trim().toLowerCase();
  if (cleanEmail && !cleanEmail.includes('@')) {
    throw new Error('Укажите корректный email поставщика');
  }

  const { data, error } = await client
    .from('organization_suppliers')
    .update({
      name: cleanName,
      email: cleanEmail,
      contact_name: (params.contactName ?? '').trim(),
      phone: (params.phone ?? '').trim(),
      notes: (params.notes ?? '').trim(),
    })
    .eq('id', supplierId)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Не удалось обновить поставщика');
  }
  return mapSupplierRow(data as DbSupplierRow);
}

export async function deleteOrgSupplier(
  supplierId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const { error } = await client
    .from('organization_suppliers')
    .delete()
    .eq('id', supplierId);

  if (error) {
    throw new Error(`Не удалось удалить поставщика: ${error.message}`);
  }
}
