-- MISSION_05: allow the isolated integration role to inspect deduplication
-- conflicts while inserting payment notifications.
BEGIN;

GRANT SELECT ON public.notifications TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_select ON public.notifications;
CREATE POLICY integration_runtime_select ON public.notifications
  FOR SELECT TO integration_runtime USING (true);

COMMIT;
