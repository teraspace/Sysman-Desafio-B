-- The RETURNS TABLE output name application_id conflicts with the same
-- identifier in ON CONFLICT (application_id, idempotency_key). Target the
-- already-defined unique constraint explicitly to remove that ambiguity.
DO $migration$
DECLARE
  function_definition text;
  ambiguous_target constant text := 'ON CONFLICT (application_id, idempotency_key) DO NOTHING';
BEGIN
  function_definition := pg_catalog.pg_get_functiondef(
    'public.submit_citizen_application(uuid,text)'::pg_catalog.regprocedure
  );
  IF pg_catalog.strpos(function_definition, ambiguous_target) = 0 THEN
    RAISE EXCEPTION 'Expected ambiguous submission conflict target was not found';
  END IF;
  function_definition := pg_catalog.replace(
    function_definition,
    ambiguous_target,
    'ON CONFLICT ON CONSTRAINT submission_requests_application_key_uk DO NOTHING'
  );
  EXECUTE function_definition;
END;
$migration$;
