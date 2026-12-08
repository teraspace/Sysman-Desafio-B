-- Keep the new local folio counter ahead of applications already present in M2.
-- This is additive and leaves every existing application and folio unchanged.
INSERT INTO public.case_folio_counters (folio_year, last_number)
SELECT
  substring(application.local_folio FROM 5 FOR 4)::integer,
  max(substring(application.local_folio FROM 10 FOR 6)::integer)
FROM public.applications application
WHERE application.local_folio ~ '^MOS-[0-9]{4}-[0-9]{6}$'
GROUP BY substring(application.local_folio FROM 5 FOR 4)
ON CONFLICT (folio_year) DO UPDATE
  SET last_number = greatest(public.case_folio_counters.last_number, EXCLUDED.last_number);
