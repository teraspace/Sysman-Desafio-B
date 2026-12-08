-- Keep Officer-scoped grants readable without cross-expanding the applications
-- and account_person_authorizations RLS policies into a recursive pair.
GRANT USAGE ON SCHEMA auth TO officer_workflow_owner;
GRANT CREATE ON SCHEMA public TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.current_subject_can_view_account_authorization(
  p_auth_identity_id uuid,
  p_person_id uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.applications app
    WHERE app.administrative_state <> 'DRAFT'
      AND public.current_subject_has_officer_scope(app.municipal_scope_code)
      AND (app.applicant_person_id = p_person_id
        OR app.submitted_by_identity_id = p_auth_identity_id)
  )
$$;
ALTER FUNCTION public.current_subject_can_view_account_authorization(uuid, uuid)
  OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.current_subject_can_view_account_authorization(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_subject_can_view_account_authorization(uuid, uuid)
  TO authenticated;

DROP POLICY account_authorizations_select_officer_scope
  ON public.account_person_authorizations;
CREATE POLICY account_authorizations_select_officer_scope
  ON public.account_person_authorizations
  FOR SELECT TO authenticated USING (
    public.current_subject_can_view_account_authorization(auth_identity_id, person_id)
  );

REVOKE CREATE ON SCHEMA public FROM officer_workflow_owner;
