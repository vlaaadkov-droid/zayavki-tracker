-- Миграция: расширяемый список участников (должность, ФИО) для статусов и писем.
-- Безопасно добавляет колонки в public.user_settings, не затрагивая существующие данные.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS email_contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS supply_contact_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS director_contact_id TEXT NOT NULL DEFAULT '';

NOTIFY pgrst, 'reload schema';
