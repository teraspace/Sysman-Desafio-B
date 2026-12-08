-- Scope applicant/person and representative reads to a filed application handled
-- by the current Officer; keep drafts invisible even to direct PostgREST queries.

DROP POLICY applications_select_officer_scope ON public.applications;
CREATE POLICY applications_select_officer_scope ON public.applications
  FOR SELECT TO authenticated USING (
    administrative_state <> 'DRAFT'
    AND public.current_subject_has_officer_scope(municipal_scope_code)
  );

GRANT SELECT ON public.representations TO officer_workflow_owner, authenticated;
CREATE POLICY officer_executor_representation_access ON public.representations
  TO officer_workflow_owner USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.current_subject_can_view_person(p_person_id uuid)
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
      ON scope.auth_identity_id = identity.id AND scope.status = 'ACTIVE'
    WHERE identity.auth_subject = (SELECT auth.uid())
      AND identity.identity_kind = 'HUMAN' AND identity.status = 'ACTIVE'
      AND assignment.person_id = p_person_id
  ) OR EXISTS (
    SELECT 1 FROM public.applications app
    WHERE app.administrative_state <> 'DRAFT'
      AND public.current_subject_has_officer_scope(app.municipal_scope_code)
      AND (
        app.applicant_person_id = p_person_id
        OR EXISTS (
          SELECT 1
          FROM public.account_person_authorizations submitter_person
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
GRANT USAGE ON SCHEMA public TO officer_workflow_owner;
GRANT CREATE ON SCHEMA public TO officer_workflow_owner;
ALTER FUNCTION public.current_subject_can_view_person(uuid) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.current_subject_can_view_person(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_subject_can_view_person(uuid) TO authenticated;

CREATE POLICY persons_select_officer_scope ON public.persons
  FOR SELECT TO authenticated USING (public.current_subject_can_view_person(id));

CREATE POLICY account_authorizations_select_officer_scope ON public.account_person_authorizations
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.applications app
      WHERE app.administrative_state <> 'DRAFT'
        AND public.current_subject_has_officer_scope(app.municipal_scope_code)
        AND (app.applicant_person_id = person_id OR app.submitted_by_identity_id = auth_identity_id)
    )
  );

CREATE OR REPLACE FUNCTION public.current_subject_can_view_representation(
  p_natural_person_id uuid, p_legal_person_id uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.applications app
    JOIN public.account_person_authorizations submitter_person
      ON submitter_person.auth_identity_id = app.submitted_by_identity_id
     AND submitter_person.person_id = p_natural_person_id
     AND submitter_person.status = 'ACTIVE'
    JOIN public.representations representation
      ON representation.natural_person_id = p_natural_person_id
     AND representation.legal_person_id = p_legal_person_id
     AND representation.status = 'ACTIVE'
    WHERE app.administrative_state <> 'DRAFT'
      AND app.applicant_person_id = p_legal_person_id
      AND public.current_subject_has_officer_scope(app.municipal_scope_code)
  )
$$;
GRANT CREATE ON SCHEMA public TO officer_workflow_owner;
ALTER FUNCTION public.current_subject_can_view_representation(uuid, uuid) OWNER TO officer_workflow_owner;
REVOKE ALL ON FUNCTION public.current_subject_can_view_representation(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_subject_can_view_representation(uuid, uuid) TO authenticated;

CREATE POLICY representations_select_officer_scope ON public.representations
  FOR SELECT TO authenticated USING (
    public.current_subject_can_view_representation(natural_person_id, legal_person_id)
  );

REVOKE CREATE ON SCHEMA public FROM officer_workflow_owner;
