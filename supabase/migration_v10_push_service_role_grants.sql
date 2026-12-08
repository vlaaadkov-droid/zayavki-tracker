-- Миграция v10: выдача прав service_role для Edge Function send-push-notification
GRANT SELECT ON public.app_notifications TO service_role;
GRANT SELECT, DELETE ON public.push_subscriptions TO service_role;
GRANT SELECT ON public.request_approvals TO service_role;
GRANT SELECT ON public.requests TO service_role;
GRANT SELECT ON public.organization_members TO service_role;
