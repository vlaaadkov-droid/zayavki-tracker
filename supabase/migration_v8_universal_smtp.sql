-- =============================================================================
-- Миграция v8: Универсальная отправка писем через любого провайдера SMTP
-- Мягкая миграция: уже настроенные аккаунты Яндекса автоматически переносятся
-- в mail_provider / mail_email / mail_app_password без потери данных.
-- =============================================================================

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS mail_provider TEXT NOT NULL DEFAULT 'yandex',
  ADD COLUMN IF NOT EXISTS mail_email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mail_smtp_host TEXT NOT NULL DEFAULT 'smtp.yandex.ru',
  ADD COLUMN IF NOT EXISTS mail_smtp_port INTEGER NOT NULL DEFAULT 465,
  ADD COLUMN IF NOT EXISTS mail_smtp_secure BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS mail_smtp_login TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mail_app_password TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mail_sender_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mail_bcc_self BOOLEAN NOT NULL DEFAULT false;

UPDATE public.user_settings
SET
  mail_provider = CASE WHEN COALESCE(mail_email, '') = '' THEN 'yandex' ELSE mail_provider END,
  mail_email = CASE WHEN COALESCE(mail_email, '') = '' THEN COALESCE(yandex_mail_address, '') ELSE mail_email END,
  mail_app_password = CASE WHEN COALESCE(mail_app_password, '') = '' THEN COALESCE(yandex_mail_app_password, '') ELSE mail_app_password END,
  mail_smtp_host = CASE WHEN COALESCE(mail_smtp_host, '') = '' THEN 'smtp.yandex.ru' ELSE mail_smtp_host END,
  mail_smtp_port = CASE WHEN mail_smtp_port NOT IN (465, 587, 2525) THEN 465 ELSE mail_smtp_port END
WHERE COALESCE(yandex_mail_address, '') <> '' OR COALESCE(yandex_mail_app_password, '') <> '';
