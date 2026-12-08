-- MISSION_05: allow the isolated adapter to filter and order validated
-- attachment metadata without granting access to storage keys or signed URLs.
BEGIN;

GRANT SELECT (application_id, id)
  ON public.attachments TO integration_runtime;

COMMIT;
