-- MISSION_04: local one-municipality scope, Officer authorization and atomic cases.
-- The demonstration jurisdiction is fixed to Mosquera; production jurisdiction is a BA decision.

DO $$ BEGIN
  CREATE ROLE officer_workflow_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
GRANT officer_workflow_owner TO postgres;
GRANT USAGE ON SCHEMA public, auth TO officer_workflow_owner;
GRANT CREATE ON SCHEMA public TO officer_workflow_owner;

ALTER TABLE public.applications
  ADD COLUMN municipal_scope_code text NOT NULL DEFAULT 'MOSQUERA'
  CHECK (municipal_scope_code = 'MOSQUERA'),
  ADD COLUMN review_assigned_identity_id uuid REFERENCES public.auth_identities(id);

CREATE TABLE public.officer_scope_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  municipal_scope_code text NOT NULL CHECK (municipal_scope_code = 'MOSQUERA'),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  provisioned_by text NOT NULL DEFAULT 'LOCAL_ADMIN',
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT officer_scope_assignments_identity_scope_uk UNIQUE (auth_identity_id, municipal_scope_code),
  CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL))
);
CREATE INDEX officer_scope_assignments_identity_idx
  ON public.officer_scope_assignments(auth_identity_id, status);
ALTER TABLE public.officer_scope_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.officer_scope_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY officer_scope_select_self ON public.officer_scope_assignments
  FOR SELECT TO authenticated USING (
    status = 'ACTIVE' AND EXISTS (
      SELECT 1 FROM public.auth_identities identity
      WHERE identity.id = auth_identity_id
        AND identity.auth_subject = (SELECT auth.uid())
        AND identity.identity_kind = 'HUMAN'
        AND identity.status = 'ACTIVE'
    )
  );
GRANT SELECT ON public.officer_scope_assignments TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.officer_scope_assignments FROM anon, authenticated;

-- The authenticated runtime may edit only Citizen draft fields. State and audit fields
-- are written only by the reviewed SECURITY DEFINER commands below.
REVOKE UPDATE ON public.applications FROM authenticated;
GRANT UPDATE (applicant_person_id, property_id, updated_at) ON public.applications TO authenticated;

ALTER TABLE public.property_reviews
  ADD COLUMN identity_result text
    CHECK (identity_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY')),
  ADD COLUMN relation_result text
    CHECK (relation_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY')),
  ADD COLUMN representation_result text
    CHECK (representation_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY', 'NOT_APPLICABLE')),
  ADD COLUMN property_result text
    CHECK (property_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY')),
  ADD COLUMN intervention_result text
    CHECK (intervention_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY')),
  ADD COLUMN evidence_result text
    CHECK (evidence_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY')),
  ADD COLUMN manual_property_result text
    CHECK (manual_property_result IN ('PENDING', 'SATISFACTORY', 'NOT_SATISFACTORY', 'NOT_APPLICABLE')),
  ADD COLUMN observations text CHECK (observations IS NULL OR length(observations) <= 2000);

-- Preserve old review rows by deriving the newly explicit checklist statuses from
-- their existing booleans. New property/intervention checks start pending.
UPDATE public.property_reviews review SET
  identity_result = CASE WHEN review.identity_checked THEN 'SATISFACTORY' ELSE 'PENDING' END,
  relation_result = CASE WHEN review.relation_checked THEN 'SATISFACTORY' ELSE 'PENDING' END,
  representation_result = CASE WHEN person.person_kind = 'LEGAL' THEN 'PENDING' ELSE 'NOT_APPLICABLE' END,
  property_result = 'PENDING',
  intervention_result = 'PENDING',
  evidence_result = CASE WHEN review.evidence_checked THEN 'SATISFACTORY' ELSE 'PENDING' END,
  manual_property_result = CASE
    WHEN snapshot.source = 'MANUAL' AND review.manual_property_verified THEN 'SATISFACTORY'
    WHEN snapshot.source = 'MANUAL' THEN 'PENDING'
    ELSE 'NOT_APPLICABLE'
  END
FROM public.applications app
LEFT JOIN public.persons person ON person.id = app.applicant_person_id
LEFT JOIN public.property_snapshots snapshot ON snapshot.application_id = app.id
WHERE app.id = review.application_id;

ALTER TABLE public.property_reviews
  ALTER COLUMN identity_result SET DEFAULT 'PENDING',
  ALTER COLUMN identity_result SET NOT NULL,
  ALTER COLUMN relation_result SET DEFAULT 'PENDING',
  ALTER COLUMN relation_result SET NOT NULL,
  ALTER COLUMN representation_result SET DEFAULT 'NOT_APPLICABLE',
  ALTER COLUMN representation_result SET NOT NULL,
  ALTER COLUMN property_result SET DEFAULT 'PENDING',
  ALTER COLUMN property_result SET NOT NULL,
  ALTER COLUMN intervention_result SET DEFAULT 'PENDING',
  ALTER COLUMN intervention_result SET NOT NULL,
  ALTER COLUMN evidence_result SET DEFAULT 'PENDING',
  ALTER COLUMN evidence_result SET NOT NULL,
  ALTER COLUMN manual_property_result SET DEFAULT 'NOT_APPLICABLE',
  ALTER COLUMN manual_property_result SET NOT NULL,
  ADD CONSTRAINT property_reviews_results_legacy_sync_ck CHECK (
    identity_checked = (identity_result = 'SATISFACTORY')
    AND relation_checked = (relation_result = 'SATISFACTORY')
    AND evidence_checked = (evidence_result = 'SATISFACTORY')
    AND manual_property_verified = (manual_property_result = 'SATISFACTORY')
  );

CREATE TABLE public.officer_command_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  actor_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  command text NOT NULL CHECK (command IN ('START_REVIEW', 'RECORD_REVIEW', 'APPROVE', 'REJECT')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  request_payload jsonb NOT NULL,
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT officer_command_actor_key_uk UNIQUE (actor_identity_id, idempotency_key)
);
ALTER TABLE public.officer_command_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.officer_command_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.officer_command_requests FROM PUBLIC, anon, authenticated;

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
    WHERE identity.auth_subject = (SELECT auth.uid())
      AND identity.identity_kind = 'HUMAN'
      AND identity.status = 'ACTIVE'
  )
$$;
REVOKE ALL ON FUNCTION public.current_subject_has_officer_scope(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_subject_has_officer_scope(text) TO authenticated;
ALTER FUNCTION public.current_subject_has_officer_scope(text) OWNER TO officer_workflow_owner;

-- The definer owner is isolated from app_runtime and still subject to forced RLS.
GRANT SELECT ON public.auth_identities, public.account_person_authorizations,
  public.officer_scope_assignments, public.persons, public.property_snapshots,
  public.payment_obligations, public.payment_transactions, public.financial_discrepancies
  TO officer_workflow_owner;
GRANT SELECT, UPDATE ON public.applications TO officer_workflow_owner;
GRANT SELECT, INSERT ON public.property_reviews, public.administrative_actions TO officer_workflow_owner;
GRANT INSERT ON public.notifications, public.outbox_events TO officer_workflow_owner;
GRANT SELECT, INSERT, UPDATE ON public.officer_command_requests TO officer_workflow_owner;
CREATE POLICY officer_executor_identity_access ON public.auth_identities TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_assignment_access ON public.account_person_authorizations TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_scope_access ON public.officer_scope_assignments TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_person_access ON public.persons TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_application_access ON public.applications TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_snapshot_access ON public.property_snapshots TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_obligation_access ON public.payment_obligations TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_transaction_access ON public.payment_transactions TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_discrepancy_access ON public.financial_discrepancies TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_review_access ON public.property_reviews TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_action_access ON public.administrative_actions TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_notification_access ON public.notifications TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_outbox_access ON public.outbox_events TO officer_workflow_owner USING (true) WITH CHECK (true);
CREATE POLICY officer_executor_command_access ON public.officer_command_requests TO officer_workflow_owner USING (true) WITH CHECK (true);

CREATE POLICY applications_select_officer_scope ON public.applications
  FOR SELECT TO authenticated USING (
    public.current_subject_has_officer_scope(municipal_scope_code)
  );

CREATE POLICY property_reviews_select_officer_scope ON public.property_reviews
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.applications app
      WHERE app.id = property_reviews.application_id
        AND public.current_subject_has_officer_scope(app.municipal_scope_code)
    )
  );
GRANT SELECT (
  id, application_id, identity_result, relation_result, representation_result,
  property_result, intervention_result, evidence_result, manual_property_result,
  conclusion, reviewed_at, observations
) ON public.property_reviews TO authenticated;

CREATE POLICY administrative_actions_select_application_access ON public.administrative_actions
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = administrative_actions.application_id)
  );
GRANT SELECT (application_id, action, from_state, to_state, reason, occurred_at)
  ON public.administrative_actions TO authenticated;

CREATE POLICY financial_discrepancies_select_officer_scope ON public.financial_discrepancies
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.payment_obligations obligation
      JOIN public.applications app ON app.id = obligation.application_id
      WHERE obligation.id = financial_discrepancies.obligation_id
        AND public.current_subject_has_officer_scope(app.municipal_scope_code)
    )
  );
GRANT SELECT (obligation_id, kind, state, created_at)
  ON public.financial_discrepancies TO authenticated;

CREATE POLICY case_attachments_read_officer_scope ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'case-attachments'
    AND EXISTS (
      SELECT 1 FROM public.attachments attachment
      JOIN public.applications app ON app.id = attachment.application_id
      WHERE attachment.storage_key = storage.objects.name
        AND attachment.upload_state = 'VALIDATED'
        AND public.current_subject_has_officer_scope(app.municipal_scope_code)
    )
  );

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
  WHERE identity.auth_subject = (SELECT auth.uid())
    AND identity.identity_kind = 'HUMAN'
    AND identity.status = 'ACTIVE'
  LIMIT 1;
  IF v_identity_id IS NULL THEN
    RAISE EXCEPTION 'officer_scope_required' USING ERRCODE = '42501';
  END IF;
  RETURN v_identity_id;
END
$$;
REVOKE ALL ON FUNCTION public.require_current_officer_identity(text) FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.require_current_officer_identity(text) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.claim_officer_command(
  p_application_id uuid,
  p_actor_identity_id uuid,
  p_command text,
  p_idempotency_key text,
  p_request_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.officer_command_requests%ROWTYPE;
BEGIN
  IF length(p_idempotency_key) NOT BETWEEN 16 AND 128 OR p_request_payload IS NULL THEN
    RAISE EXCEPTION 'invalid_idempotency_request' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.officer_command_requests (
    application_id, actor_identity_id, command, idempotency_key, request_payload
  ) VALUES (
    p_application_id, p_actor_identity_id, p_command, p_idempotency_key, p_request_payload
  ) ON CONFLICT (actor_identity_id, idempotency_key) DO NOTHING;
  IF FOUND THEN RETURN NULL; END IF;

  SELECT * INTO v_existing
  FROM public.officer_command_requests request
  WHERE request.actor_identity_id = p_actor_identity_id
    AND request.idempotency_key = p_idempotency_key;
  IF NOT FOUND OR v_existing.application_id <> p_application_id
     OR v_existing.command <> p_command OR v_existing.request_payload <> p_request_payload
     OR v_existing.response_payload IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_conflict' USING ERRCODE = '40001';
  END IF;
  RETURN v_existing.response_payload;
END
$$;
REVOKE ALL ON FUNCTION public.claim_officer_command(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.claim_officer_command(uuid, uuid, text, text, jsonb) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.complete_officer_command(
  p_actor_identity_id uuid,
  p_idempotency_key text,
  p_response_payload jsonb
) RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.officer_command_requests
  SET response_payload = p_response_payload
  WHERE actor_identity_id = p_actor_identity_id AND idempotency_key = p_idempotency_key
$$;
REVOKE ALL ON FUNCTION public.complete_officer_command(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.complete_officer_command(uuid, text, jsonb) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.application_has_valid_applied_payment(p_application_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.payment_obligations obligation
    WHERE obligation.application_id = p_application_id
      AND obligation.amount_cop = 50000
      AND obligation.currency = 'COP'
      AND obligation.satisfaction_state = 'SATISFIED'
      AND EXISTS (
        SELECT 1 FROM public.payment_transactions transaction
        WHERE transaction.obligation_id = obligation.id
          AND transaction.applied_to_obligation
          AND transaction.amount_cop = 50000
          AND transaction.currency = 'COP'
          AND transaction.provider_status = 'SUCCEEDED'
          AND transaction.classification = 'EXACT_VALID'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.financial_discrepancies discrepancy
        WHERE discrepancy.obligation_id = obligation.id
          AND discrepancy.kind <> 'SECOND_TRANSACTION'
          AND discrepancy.state IN ('OPEN', 'UNDER_REVIEW')
      )
  )
$$;
REVOKE ALL ON FUNCTION public.application_has_valid_applied_payment(uuid) FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.application_has_valid_applied_payment(uuid) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.officer_start_review(
  p_application_id uuid, p_idempotency_key text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_actor uuid;
  v_now timestamptz := pg_catalog.statement_timestamp();
  v_response jsonb;
  v_replay jsonb;
BEGIN
  SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  v_actor := public.require_current_officer_identity(v_app.municipal_scope_code);
  v_replay := public.claim_officer_command(p_application_id, v_actor, 'START_REVIEW', p_idempotency_key, '{}'::jsonb);
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF v_app.administrative_state <> 'SUBMITTED' THEN
    RAISE EXCEPTION 'invalid_application_state' USING ERRCODE = '40001';
  END IF;
  IF NOT public.application_has_valid_applied_payment(p_application_id) THEN
    RAISE EXCEPTION 'payment_not_eligible' USING ERRCODE = '23514';
  END IF;

  UPDATE public.applications SET administrative_state = 'UNDER_REVIEW',
    review_started_at = v_now, review_assigned_identity_id = v_actor, updated_at = v_now
  WHERE id = p_application_id;
  INSERT INTO public.administrative_actions (
    application_id, actor_identity_id, action, from_state, to_state, occurred_at
  ) VALUES (p_application_id, v_actor, 'START_REVIEW', 'SUBMITTED', 'UNDER_REVIEW', v_now);
  INSERT INTO public.notifications (application_id, recipient_identity_id, notification_type, delivery_state)
  VALUES (p_application_id, v_app.submitted_by_identity_id, 'APPLICATION_REVIEW_STARTED', 'PENDING');
  INSERT INTO public.outbox_events (application_id, event_type, dedupe_key, state)
  VALUES (p_application_id, 'APPLICATION_REVIEW_STARTED', p_application_id::text || ':APPLICATION_REVIEW_STARTED:v1', 'PENDING');
  v_response := pg_catalog.jsonb_build_object(
    'application_id', p_application_id, 'administrative_state', 'UNDER_REVIEW',
    'review_started_at', v_now, 'review_assigned_identity_id', v_actor
  );
  PERFORM public.complete_officer_command(v_actor, p_idempotency_key, v_response);
  RETURN v_response;
END
$$;
REVOKE ALL ON FUNCTION public.officer_start_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_start_review(uuid, text) TO authenticated;
ALTER FUNCTION public.officer_start_review(uuid, text) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.officer_record_review(
  p_application_id uuid, p_idempotency_key text, p_request jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_actor uuid;
  v_person_kind text;
  v_property_source text;
  v_now timestamptz := pg_catalog.statement_timestamp();
  v_identity text := p_request ->> 'identity_result';
  v_relation text := p_request ->> 'relation_result';
  v_representation text := p_request ->> 'representation_result';
  v_property text := p_request ->> 'property_result';
  v_intervention text := p_request ->> 'intervention_result';
  v_evidence text := p_request ->> 'evidence_result';
  v_manual text := p_request ->> 'manual_property_result';
  v_observations text := nullif(pg_catalog.btrim(p_request ->> 'observations'), '');
  v_conclusion text;
  v_review_id uuid;
  v_replay jsonb;
  v_response jsonb;
BEGIN
  SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  v_actor := public.require_current_officer_identity(v_app.municipal_scope_code);
  v_replay := public.claim_officer_command(p_application_id, v_actor, 'RECORD_REVIEW', p_idempotency_key, p_request);
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF v_app.administrative_state <> 'UNDER_REVIEW' THEN
    RAISE EXCEPTION 'invalid_application_state' USING ERRCODE = '40001';
  END IF;
  SELECT person.person_kind INTO v_person_kind
  FROM public.persons person WHERE person.id = v_app.applicant_person_id;
  SELECT snapshot.source INTO v_property_source
  FROM public.property_snapshots snapshot WHERE snapshot.application_id = p_application_id;
  IF v_person_kind IS NULL OR v_property_source IS NULL THEN
    RAISE EXCEPTION 'application_snapshot_missing' USING ERRCODE = '23514';
  END IF;
  IF (v_person_kind = 'LEGAL' AND v_representation = 'NOT_APPLICABLE')
     OR (v_person_kind = 'NATURAL' AND v_representation <> 'NOT_APPLICABLE')
     OR (v_property_source = 'MANUAL' AND v_manual = 'NOT_APPLICABLE')
     OR (v_property_source = 'CATALOG' AND v_manual <> 'NOT_APPLICABLE') THEN
    RAISE EXCEPTION 'invalid_checklist_applicability' USING ERRCODE = '23514';
  END IF;
  v_conclusion := CASE WHEN v_identity = 'SATISFACTORY'
    AND v_relation = 'SATISFACTORY'
    AND (v_representation = 'SATISFACTORY' OR v_representation = 'NOT_APPLICABLE')
    AND v_property = 'SATISFACTORY'
    AND v_intervention = 'SATISFACTORY'
    AND v_evidence = 'SATISFACTORY'
    AND (v_manual = 'SATISFACTORY' OR v_manual = 'NOT_APPLICABLE')
    THEN 'SUFFICIENT' ELSE 'PENDING' END;

  INSERT INTO public.property_reviews (
    application_id, officer_identity_id, identity_checked, relation_checked,
    evidence_checked, manual_property_verified, conclusion, reviewed_at,
    identity_result, relation_result, representation_result, property_result,
    intervention_result, evidence_result, manual_property_result, observations
  ) VALUES (
    p_application_id, v_actor, v_identity = 'SATISFACTORY', v_relation = 'SATISFACTORY',
    v_evidence = 'SATISFACTORY', v_manual = 'SATISFACTORY', v_conclusion, v_now,
    v_identity, v_relation, v_representation, v_property, v_intervention,
    v_evidence, v_manual, v_observations
  ) RETURNING id INTO v_review_id;
  INSERT INTO public.administrative_actions (
    application_id, actor_identity_id, action, from_state, to_state, occurred_at, reason
  ) VALUES (p_application_id, v_actor, 'RECORD_REVIEW', 'UNDER_REVIEW', 'UNDER_REVIEW', v_now, v_observations);
  v_response := pg_catalog.jsonb_build_object(
    'review_id', v_review_id, 'conclusion', v_conclusion, 'reviewed_at', v_now
  );
  PERFORM public.complete_officer_command(v_actor, p_idempotency_key, v_response);
  RETURN v_response;
END
$$;
REVOKE ALL ON FUNCTION public.officer_record_review(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_record_review(uuid, text, jsonb) TO authenticated;
ALTER FUNCTION public.officer_record_review(uuid, text, jsonb) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.officer_approve_application(
  p_application_id uuid, p_idempotency_key text, p_request jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_actor uuid;
  v_review public.property_reviews%ROWTYPE;
  v_now timestamptz := pg_catalog.statement_timestamp();
  v_replay jsonb;
  v_response jsonb;
  v_observations text := nullif(pg_catalog.btrim(p_request ->> 'observations'), '');
BEGIN
  SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  v_actor := public.require_current_officer_identity(v_app.municipal_scope_code);
  v_replay := public.claim_officer_command(p_application_id, v_actor, 'APPROVE', p_idempotency_key, p_request);
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF v_app.administrative_state <> 'UNDER_REVIEW' THEN
    RAISE EXCEPTION 'invalid_application_state' USING ERRCODE = '40001';
  END IF;
  IF NOT public.application_has_valid_applied_payment(p_application_id) THEN
    RAISE EXCEPTION 'payment_not_eligible' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_review FROM public.property_reviews review
  WHERE review.application_id = p_application_id
  ORDER BY review.reviewed_at DESC, review.id DESC LIMIT 1;
  IF NOT FOUND OR v_review.conclusion <> 'SUFFICIENT'
     OR v_review.identity_result <> 'SATISFACTORY'
     OR v_review.relation_result <> 'SATISFACTORY'
     OR v_review.property_result <> 'SATISFACTORY'
     OR v_review.intervention_result <> 'SATISFACTORY'
     OR v_review.evidence_result <> 'SATISFACTORY' THEN
    RAISE EXCEPTION 'checklist_incomplete' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.persons person
    WHERE person.id = v_app.applicant_person_id AND person.person_kind = 'LEGAL'
  ) AND v_review.representation_result <> 'SATISFACTORY' THEN
    RAISE EXCEPTION 'representation_check_required' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.persons person
    WHERE person.id = v_app.applicant_person_id AND person.person_kind = 'LEGAL'
  ) AND v_review.representation_result <> 'NOT_APPLICABLE' THEN
    RAISE EXCEPTION 'representation_check_not_applicable' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.property_snapshots snapshot
    WHERE snapshot.application_id = p_application_id AND snapshot.source = 'MANUAL'
  ) AND v_review.manual_property_result <> 'SATISFACTORY' THEN
    RAISE EXCEPTION 'manual_property_verification_required' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.property_snapshots snapshot
    WHERE snapshot.application_id = p_application_id AND snapshot.source = 'MANUAL'
  ) AND v_review.manual_property_result <> 'NOT_APPLICABLE' THEN
    RAISE EXCEPTION 'manual_property_check_not_applicable' USING ERRCODE = '23514';
  END IF;

  UPDATE public.applications SET administrative_state = 'APPROVED',
    reviewed_at = v_now, resolved_at = v_now, updated_at = v_now
  WHERE id = p_application_id;
  INSERT INTO public.administrative_actions (
    application_id, actor_identity_id, action, from_state, to_state, reason, occurred_at
  ) VALUES (p_application_id, v_actor, 'APPROVE', 'UNDER_REVIEW', 'APPROVED', v_observations, v_now);
  INSERT INTO public.notifications (application_id, recipient_identity_id, notification_type, delivery_state)
  VALUES (p_application_id, v_app.submitted_by_identity_id, 'APPLICATION_APPROVED', 'PENDING');
  INSERT INTO public.outbox_events (application_id, event_type, dedupe_key, state)
  VALUES (p_application_id, 'APPLICATION_APPROVED', p_application_id::text || ':APPLICATION_APPROVED:v1', 'PENDING');
  v_response := pg_catalog.jsonb_build_object(
    'application_id', p_application_id, 'administrative_state', 'APPROVED',
    'reviewed_at', v_now, 'resolved_at', v_now
  );
  PERFORM public.complete_officer_command(v_actor, p_idempotency_key, v_response);
  RETURN v_response;
END
$$;
REVOKE ALL ON FUNCTION public.officer_approve_application(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_approve_application(uuid, text, jsonb) TO authenticated;
ALTER FUNCTION public.officer_approve_application(uuid, text, jsonb) OWNER TO officer_workflow_owner;

CREATE OR REPLACE FUNCTION public.officer_reject_application(
  p_application_id uuid, p_idempotency_key text, p_reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_actor uuid;
  v_now timestamptz := pg_catalog.statement_timestamp();
  v_request jsonb := pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason));
  v_replay jsonb;
  v_response jsonb;
BEGIN
  SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  v_actor := public.require_current_officer_identity(v_app.municipal_scope_code);
  v_replay := public.claim_officer_command(p_application_id, v_actor, 'REJECT', p_idempotency_key, v_request);
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF v_app.administrative_state <> 'UNDER_REVIEW' THEN
    RAISE EXCEPTION 'invalid_application_state' USING ERRCODE = '40001';
  END IF;
  IF p_reason IS NULL OR length(pg_catalog.btrim(p_reason)) = 0 OR length(p_reason) > 2000 THEN
    RAISE EXCEPTION 'rejection_reason_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.applications SET administrative_state = 'REJECTED',
    reviewed_at = v_now, resolved_at = v_now, updated_at = v_now
  WHERE id = p_application_id;
  INSERT INTO public.administrative_actions (
    application_id, actor_identity_id, action, from_state, to_state, reason, occurred_at
  ) VALUES (p_application_id, v_actor, 'REJECT', 'UNDER_REVIEW', 'REJECTED', pg_catalog.btrim(p_reason), v_now);
  INSERT INTO public.notifications (application_id, recipient_identity_id, notification_type, delivery_state)
  VALUES (p_application_id, v_app.submitted_by_identity_id, 'APPLICATION_REJECTED', 'PENDING');
  INSERT INTO public.outbox_events (application_id, event_type, dedupe_key, state)
  VALUES (p_application_id, 'APPLICATION_REJECTED', p_application_id::text || ':APPLICATION_REJECTED:v1', 'PENDING');
  v_response := pg_catalog.jsonb_build_object(
    'application_id', p_application_id, 'administrative_state', 'REJECTED',
    'reviewed_at', v_now, 'resolved_at', v_now, 'reason', pg_catalog.btrim(p_reason)
  );
  PERFORM public.complete_officer_command(v_actor, p_idempotency_key, v_response);
  RETURN v_response;
END
$$;
REVOKE ALL ON FUNCTION public.officer_reject_application(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.officer_reject_application(uuid, text, text) TO authenticated;
ALTER FUNCTION public.officer_reject_application(uuid, text, text) OWNER TO officer_workflow_owner;
REVOKE CREATE ON SCHEMA public FROM officer_workflow_owner;
