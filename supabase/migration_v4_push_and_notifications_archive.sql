-- Миграция v4 (Этап 1):
-- 1) Поле archived_at в app_notifications для вкладок «Актуальные» и «Архив»;
-- 2) Функция archive_my_notifications() для кнопки «Очистить список»;
-- 3) Автоматическая очистка уведомлений старше 30 дней (триггер + опционально pg_cron);
-- 4) Поле updated_at в push_subscriptions для диагностики устройств.

-- 1. Архивация уведомлений
ALTER TABLE public.app_notifications
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_app_notifications_user_archive_created
  ON public.app_notifications(user_id, archived_at, created_at DESC);

-- 2. Метаданные обновления подписок Web Push (несколько устройств на одного пользователя)
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 3. Очистка уведомлений старше 30 дней
CREATE OR REPLACE FUNCTION public.cleanup_old_app_notifications()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.app_notifications
  WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_cleanup_old_app_notifications_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.app_notifications
  WHERE created_at < now() - interval '30 days';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_old_app_notifications ON public.app_notifications;
CREATE TRIGGER trg_cleanup_old_app_notifications
  AFTER INSERT ON public.app_notifications
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_cleanup_old_app_notifications_fn();

-- 4. Перенос всех актуальных уведомлений пользователя в архив (кнопка «Очистить список»)
CREATE OR REPLACE FUNCTION public.archive_my_notifications()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_archived INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  DELETE FROM public.app_notifications
  WHERE user_id = v_uid
    AND created_at < now() - interval '30 days';

  UPDATE public.app_notifications
  SET
    archived_at = COALESCE(archived_at, now()),
    read_at = COALESCE(read_at, now())
  WHERE user_id = v_uid
    AND archived_at IS NULL;

  GET DIAGNOSTICS v_archived = ROW_COUNT;
  RETURN v_archived;
END;
$$;

REVOKE ALL ON FUNCTION public.archive_my_notifications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.archive_my_notifications() TO authenticated;

-- 5. Опциональное расписание pg_cron (ежедневная очистка старше 30 дней), если расширение доступно
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('cleanup_app_notifications_30d');
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
    BEGIN
      PERFORM cron.schedule(
        'cleanup_app_notifications_30d',
        '15 3 * * *',
        'SELECT public.cleanup_old_app_notifications();'
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
END
$$;
