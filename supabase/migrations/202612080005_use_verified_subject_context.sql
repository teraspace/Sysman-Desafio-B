-- The dedicated Officer definer role cannot read Supabase's protected auth schema.
-- Reuse the verified subject installed by PostgresUnitOfWork / PostgREST in the
-- transaction-local JWT claim GUC, without granting the Officer role auth access.
CREATE OR REPLACE FUNCTION public.current_subject_has_officer_scope(p_scope_code text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.auth_identities identity
    JOIN public.account_person_authorizations assignment
      ON assignment.auth_identity_id = identity.id
     AND assignment.basis = 'OFFICER_ASSIGNMENT'
     AND assignment.status = 'ACTIVE'
    JOIN public.officer_scope_assignments scope
      ON scope.auth_identity_id = identity.id
     AND scope.status = 'ACTIVE'
     AND scope.municipal_scope_code = p_scope_code
    WHERE identity.auth_subject = NULLIF(
      current_setting('request.jwt.claim.sub', true), ''
    )::uuid
      AND identity.identity_kind = 'HUMAN'
      AND identity.status = 'ACTIVE'
  )
$$;
ALTER FUNCTION public.current_subject_has_officer_scope(text)
  OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.current_subject_has_officer_scope(text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_subject_has_officer_scope(text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.require_current_officer_identity(p_scope_code text)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_identity_id uuid;
BEGIN
  SELECT identity.id INTO v_identity_id
  FROM public.auth_identities identity
  JOIN public.account_person_authorizations assignment
    ON assignment.auth_identity_id = identity.id
   AND assignment.basis = 'OFFICER_ASSIGNMENT'
   AND assignment.status = 'ACTIVE'
  JOIN public.officer_scope_assignments scope
    ON scope.auth_identity_id = identity.id
   AND scope.status = 'ACTIVE'
   AND scope.municipal_scope_code = p_scope_code
  WHERE identity.auth_subject = NULLIF(
    current_setting('request.jwt.claim.sub', true), ''
  )::uuid
    AND identity.identity_kind = 'HUMAN'
    AND identity.status = 'ACTIVE'
  LIMIT 1;
  IF v_identity_id IS NULL THEN
    RAISE EXCEPTION 'officer_scope_required' USING ERRCODE = '42501';
  END IF;
  RETURN v_identity_id;
END
$$;
ALTER FUNCTION public.require_current_officer_identity(text)
  OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.require_current_officer_identity(text)
  FROM PUBLIC, anon, authenticated;
