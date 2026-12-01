-- Миграция настроек ИИ: добавление OpenRouter (DeepSeek и др. бесплатные модели)
-- и перенос значений по умолчанию с Gemini на Алиса AI

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS openrouter_api_key TEXT NOT NULL DEFAULT '';

ALTER TABLE public.user_settings
  ALTER COLUMN ai_provider SET DEFAULT 'alice';

ALTER TABLE public.user_settings
  DROP CONSTRAINT IF EXISTS user_settings_ai_provider_check;

ALTER TABLE public.user_settings
  ADD CONSTRAINT user_settings_ai_provider_check
  CHECK (ai_provider IN ('alice', 'openrouter', 'gemini'));

UPDATE public.user_settings
  SET ai_provider = 'alice'
  WHERE ai_provider = 'gemini' OR ai_provider IS NULL;

NOTIFY pgrst, 'reload schema';
