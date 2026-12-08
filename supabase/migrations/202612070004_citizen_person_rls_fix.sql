-- MISSION_03 corrective migration: break indirect persons/account-authorization RLS recursion.

CREATE OR REPLACE FUNCTION public.citizen_can_read_person(
  p_person_id uuid,
  p_auth_subject uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p_auth_subject = auth.uid() AND EXISTS (
    SELECT 1 FROM public.persons person
    WHERE person.id = p_person_id
      AND (
        person.created_by_auth_subject = p_auth_subject
        OR EXISTS (
          SELECT 1
          FROM public.account_person_authorizations access_grant
          JOIN public.auth_identities identity ON identity.id = access_grant.auth_identity_id
          WHERE access_grant.person_id = person.id
            AND access_grant.status = 'ACTIVE'
            AND identity.auth_subject = p_auth_subject
            AND identity.status = 'ACTIVE'
        )
      )
  )
$function$;

REVOKE ALL ON FUNCTION public.citizen_can_read_person(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.citizen_can_read_person(uuid, uuid) TO authenticated;

DROP POLICY persons_select_authorized ON public.persons;
DROP POLICY persons_select_created_or_authorized ON public.persons;
CREATE POLICY persons_select_self_or_authorized ON public.persons
  FOR SELECT TO authenticated USING (
    public.citizen_can_read_person(id, (SELECT auth.uid()))
  );
