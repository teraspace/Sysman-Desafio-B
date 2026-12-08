-- Add a role check before the private transition functions acquire row locks.
-- Keep direct execution of the internal mutators closed to API roles.
REVOKE EXECUTE ON FUNCTION public.officer_start_review(uuid, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.officer_record_review(uuid, text, jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.officer_approve_application(uuid, text, jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.officer_reject_application(uuid, text, text) FROM authenticated;

GRANT CREATE ON SCHEMA public TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.officer_start_review_command(
  p_application_id uuid, p_idempotency_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_current_officer_identity('MOSQUERA');
  RETURN public.officer_start_review(p_application_id, p_idempotency_key);
END $$;
ALTER FUNCTION public.officer_start_review_command(uuid, text) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.officer_start_review_command(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_start_review_command(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.officer_record_review_command(
  p_application_id uuid, p_idempotency_key text, p_request jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_current_officer_identity('MOSQUERA');
  RETURN public.officer_record_review(p_application_id, p_idempotency_key, p_request);
END $$;
ALTER FUNCTION public.officer_record_review_command(uuid, text, jsonb) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.officer_record_review_command(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_record_review_command(uuid, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.officer_approve_application_command(
  p_application_id uuid, p_idempotency_key text, p_request jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_current_officer_identity('MOSQUERA');
  RETURN public.officer_approve_application(p_application_id, p_idempotency_key, p_request);
END $$;
ALTER FUNCTION public.officer_approve_application_command(uuid, text, jsonb) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.officer_approve_application_command(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_approve_application_command(uuid, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.officer_reject_application_command(
  p_application_id uuid, p_idempotency_key text, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_current_officer_identity('MOSQUERA');
  RETURN public.officer_reject_application(p_application_id, p_idempotency_key, p_reason);
END $$;
ALTER FUNCTION public.officer_reject_application_command(uuid, text, text) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.officer_reject_application_command(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_reject_application_command(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.officer_identity_has_scope(
  p_auth_identity_id uuid, p_scope_code text
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.current_subject_has_officer_scope(p_scope_code) AND EXISTS (
    SELECT 1 FROM public.auth_identities identity
    JOIN public.account_person_authorizations assignment
      ON assignment.auth_identity_id = identity.id
     AND assignment.basis = 'OFFICER_ASSIGNMENT' AND assignment.status = 'ACTIVE'
    JOIN public.officer_scope_assignments scope
      ON scope.auth_identity_id = identity.id
     AND scope.municipal_scope_code = p_scope_code AND scope.status = 'ACTIVE'
    WHERE identity.id = p_auth_identity_id AND identity.identity_kind = 'HUMAN'
      AND identity.status = 'ACTIVE'
  )
$$;
ALTER FUNCTION public.officer_identity_has_scope(uuid, text) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.officer_identity_has_scope(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_identity_has_scope(uuid, text) TO authenticated;

CREATE POLICY account_authorizations_select_officer_staff ON public.account_person_authorizations
  FOR SELECT TO authenticated USING (
    basis = 'OFFICER_ASSIGNMENT'
    AND public.current_subject_has_officer_scope('MOSQUERA')
    AND public.officer_identity_has_scope(auth_identity_id, 'MOSQUERA')
  );

CREATE OR REPLACE FUNCTION public.current_subject_can_view_person(p_person_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_person_authorizations assignment
    JOIN public.officer_scope_assignments scope
      ON scope.auth_identity_id = assignment.auth_identity_id AND scope.status = 'ACTIVE'
    WHERE assignment.person_id = p_person_id
      AND assignment.basis = 'OFFICER_ASSIGNMENT' AND assignment.status = 'ACTIVE'
      AND public.current_subject_has_officer_scope(scope.municipal_scope_code)
  ) OR EXISTS (
    SELECT 1 FROM public.applications app
    WHERE app.administrative_state <> 'DRAFT'
      AND public.current_subject_has_officer_scope(app.municipal_scope_code)
      AND (
        app.applicant_person_id = p_person_id
        OR EXISTS (
          SELECT 1 FROM public.account_person_authorizations submitter_person
          JOIN public.representations representation
            ON representation.natural_person_id = submitter_person.person_id
           AND representation.legal_person_id = app.applicant_person_id
           AND representation.status = 'ACTIVE'
          WHERE submitter_person.auth_identity_id = app.submitted_by_identity_id
            AND submitter_person.person_id = p_person_id
            AND submitter_person.status = 'ACTIVE'
        )
      )
  )
$$;
REVOKE ALL ON FUNCTION public.current_subject_can_view_person(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_subject_can_view_person(uuid) TO authenticated;

REVOKE CREATE ON SCHEMA public FROM officer_workflow_owner;
