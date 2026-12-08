-- MISSION_03 corrective migration: avoid recursive RLS evaluation during legal-person linking.

CREATE OR REPLACE FUNCTION public.citizen_can_link_legal_person(
  p_legal_person_id uuid,
  p_auth_subject uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p_auth_subject = auth.uid() AND EXISTS (
    SELECT 1
    FROM public.persons legal_person
    JOIN public.representations representation
      ON representation.legal_person_id = legal_person.id
    JOIN public.persons natural_person
      ON natural_person.id = representation.natural_person_id
    JOIN public.account_person_authorizations natural_grant
      ON natural_grant.person_id = natural_person.id
    JOIN public.auth_identities identity
      ON identity.id = natural_grant.auth_identity_id
    WHERE legal_person.id = p_legal_person_id
      AND legal_person.person_kind = 'LEGAL'
      AND legal_person.created_by_auth_subject = p_auth_subject
      AND natural_person.person_kind = 'NATURAL'
      AND natural_person.created_by_auth_subject = p_auth_subject
      AND representation.status = 'ACTIVE'
      AND representation.evidence_ref = 'SYNTHETIC_REGISTRATION'
      AND natural_grant.basis = 'SELF'
      AND natural_grant.status = 'ACTIVE'
      AND identity.auth_subject = p_auth_subject
      AND identity.identity_kind = 'HUMAN'
      AND identity.status = 'ACTIVE'
  )
$function$;

REVOKE ALL ON FUNCTION public.citizen_can_link_legal_person(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.citizen_can_link_legal_person(uuid, uuid) TO authenticated;

DROP POLICY account_authorizations_insert_self_created ON public.account_person_authorizations;
CREATE POLICY account_authorizations_insert_self_created ON public.account_person_authorizations
  FOR INSERT TO authenticated WITH CHECK (
    status = 'ACTIVE'
    AND basis IN ('SELF', 'SYNTHETIC_REPRESENTATION')
    AND EXISTS (
      SELECT 1 FROM public.auth_identities identity
      WHERE identity.id = auth_identity_id
        AND identity.auth_subject = (SELECT auth.uid())
        AND identity.identity_kind = 'HUMAN' AND identity.status = 'ACTIVE'
    )
    AND EXISTS (
      SELECT 1 FROM public.persons person
      WHERE person.id = account_person_authorizations.person_id
        AND person.created_by_auth_subject = (SELECT auth.uid())
        AND ((basis = 'SELF' AND person.person_kind = 'NATURAL')
          OR (basis = 'SYNTHETIC_REPRESENTATION' AND person.person_kind = 'LEGAL'
            AND public.citizen_can_link_legal_person(person.id, (SELECT auth.uid()))))
    )
  );
