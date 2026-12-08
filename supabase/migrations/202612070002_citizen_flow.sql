-- MISSION_03_CITIZEN. Additive extension; preserves all M2 tables and rows.

ALTER TABLE public.persons
  ADD COLUMN created_by_auth_subject uuid,
  ADD COLUMN contact_email text,
  ADD COLUMN contact_phone text,
  ADD COLUMN contact_address text;

ALTER TABLE public.property_snapshots
  ADD COLUMN other_identifier text;

ALTER TABLE public.applicant_relation_declarations
  ADD COLUMN truth_confirmed boolean NOT NULL DEFAULT false;

ALTER TABLE public.attachments
  ADD COLUMN file_name text,
  ADD COLUMN upload_state text NOT NULL DEFAULT 'VALIDATED';

ALTER TABLE public.attachments
  ADD CONSTRAINT attachments_upload_state_ck
    CHECK (upload_state IN ('PENDING_UPLOAD', 'VALIDATED', 'REJECTED', 'DELETE_PENDING', 'SIGN_FAILED'));

CREATE TABLE public.application_details (
  application_id uuid PRIMARY KEY REFERENCES public.applications(id),
  property_type text NOT NULL DEFAULT '',
  current_use text NOT NULL DEFAULT '',
  modification_type text NOT NULL DEFAULT 'remodeling'
    CHECK (modification_type IN ('remodeling', 'interior_layout', 'facade', 'structural', 'extension', 'other')),
  description text NOT NULL DEFAULT '',
  existing_area_m2 numeric CHECK (existing_area_m2 IS NULL OR existing_area_m2 >= 0),
  intervention_area_m2 numeric CHECK (intervention_area_m2 IS NULL OR intervention_area_m2 >= 0),
  affects_structure boolean NOT NULL DEFAULT false,
  changes_built_area boolean NOT NULL DEFAULT false,
  justification text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.applicant_snapshots (
  application_id uuid PRIMARY KEY REFERENCES public.applications(id),
  display_name text NOT NULL,
  document_type text NOT NULL,
  document_number text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.case_folio_counters (
  folio_year integer PRIMARY KEY CHECK (folio_year BETWEEN 2000 AND 9999),
  last_number integer NOT NULL CHECK (last_number BETWEEN 0 AND 999999)
);

CREATE TABLE public.submission_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  local_folio text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT submission_requests_application_key_uk UNIQUE (application_id, idempotency_key)
);

ALTER TABLE public.application_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_details FORCE ROW LEVEL SECURITY;
ALTER TABLE public.applicant_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applicant_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE public.case_folio_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_folio_counters FORCE ROW LEVEL SECURITY;
ALTER TABLE public.submission_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY auth_identities_insert_self ON public.auth_identities
  FOR INSERT TO authenticated WITH CHECK (
    auth_subject = (SELECT auth.uid()) AND identity_kind = 'HUMAN' AND status = 'ACTIVE'
  );

CREATE POLICY persons_select_created_or_authorized ON public.persons
  FOR SELECT TO authenticated USING (
    created_by_auth_subject = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.account_person_authorizations access_grant
      JOIN public.auth_identities identity ON identity.id = access_grant.auth_identity_id
      WHERE access_grant.person_id = persons.id AND access_grant.status = 'ACTIVE'
        AND identity.auth_subject = (SELECT auth.uid()) AND identity.status = 'ACTIVE'
    )
  );

CREATE POLICY persons_insert_self_created ON public.persons
  FOR INSERT TO authenticated WITH CHECK (created_by_auth_subject = (SELECT auth.uid()));

CREATE POLICY persons_update_self_created ON public.persons
  FOR UPDATE TO authenticated
  USING (created_by_auth_subject = (SELECT auth.uid()))
  WITH CHECK (created_by_auth_subject = (SELECT auth.uid()));

CREATE POLICY person_documents_insert_self_created ON public.person_documents
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.persons person
      WHERE person.id = person_documents.person_id
        AND person.created_by_auth_subject = (SELECT auth.uid())
    )
  );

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
            AND EXISTS (
              SELECT 1 FROM public.representations representation
              JOIN public.account_person_authorizations natural_grant
                ON natural_grant.person_id = representation.natural_person_id
              JOIN public.auth_identities natural_identity
                ON natural_identity.id = natural_grant.auth_identity_id
              WHERE representation.legal_person_id = person.id
                AND representation.status = 'ACTIVE'
                AND natural_grant.status = 'ACTIVE'
                AND natural_identity.auth_subject = (SELECT auth.uid())
                AND natural_identity.identity_kind = 'HUMAN'
            )))
    )
  );

CREATE POLICY representations_insert_synthetic_self ON public.representations
  FOR INSERT TO authenticated WITH CHECK (
    status = 'ACTIVE' AND evidence_ref = 'SYNTHETIC_REGISTRATION'
    AND EXISTS (
      SELECT 1 FROM public.persons natural_person
      WHERE natural_person.id = natural_person_id
        AND natural_person.person_kind = 'NATURAL'
        AND natural_person.created_by_auth_subject = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1 FROM public.account_person_authorizations access_grant
          JOIN public.auth_identities identity ON identity.id = access_grant.auth_identity_id
          WHERE access_grant.person_id = natural_person.id AND access_grant.basis = 'SELF'
            AND access_grant.status = 'ACTIVE' AND identity.auth_subject = (SELECT auth.uid())
        )
    )
    AND EXISTS (
      SELECT 1 FROM public.persons legal_person
      WHERE legal_person.id = legal_person_id
        AND legal_person.person_kind = 'LEGAL'
        AND legal_person.created_by_auth_subject = (SELECT auth.uid())
    )
  );

CREATE POLICY applications_insert_own_draft ON public.applications
  FOR INSERT TO authenticated WITH CHECK (
    administrative_state = 'DRAFT' AND local_folio IS NULL AND submitted_at IS NULL
    AND obligation_state = 'NOT_CREATED' AND reconciliation_state = 'NOT_STARTED'
    AND EXISTS (
      SELECT 1 FROM public.auth_identities identity
      WHERE identity.id = submitted_by_identity_id AND identity.auth_subject = (SELECT auth.uid())
        AND identity.identity_kind = 'HUMAN' AND identity.status = 'ACTIVE'
    )
    AND EXISTS (
      SELECT 1 FROM public.account_person_authorizations access_grant
      JOIN public.auth_identities identity ON identity.id = access_grant.auth_identity_id
      WHERE access_grant.person_id = applicant_person_id AND access_grant.status = 'ACTIVE'
        AND identity.auth_subject = (SELECT auth.uid()) AND identity.status = 'ACTIVE'
    )
  );

CREATE POLICY applications_update_own_draft ON public.applications
  FOR UPDATE TO authenticated
  USING (
    administrative_state = 'DRAFT'
    AND EXISTS (
      SELECT 1 FROM public.auth_identities identity
      JOIN public.account_person_authorizations access_grant ON access_grant.auth_identity_id = identity.id
      WHERE identity.id = submitted_by_identity_id AND identity.auth_subject = (SELECT auth.uid())
        AND identity.status = 'ACTIVE' AND access_grant.person_id = applicant_person_id
        AND access_grant.status = 'ACTIVE'
    )
  )
  WITH CHECK (
    administrative_state = 'DRAFT' AND local_folio IS NULL AND submitted_at IS NULL
    AND obligation_state = 'NOT_CREATED' AND reconciliation_state = 'NOT_STARTED'
    AND EXISTS (
      SELECT 1 FROM public.auth_identities identity
      JOIN public.account_person_authorizations access_grant ON access_grant.auth_identity_id = identity.id
      WHERE identity.id = submitted_by_identity_id AND identity.auth_subject = (SELECT auth.uid())
        AND identity.status = 'ACTIVE' AND access_grant.person_id = applicant_person_id
        AND access_grant.status = 'ACTIVE'
    )
  );

CREATE POLICY application_details_select_owner ON public.application_details
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );
CREATE POLICY application_details_insert_draft_owner ON public.application_details
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );
CREATE POLICY application_details_update_draft_owner ON public.application_details
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'));

CREATE POLICY applicant_snapshots_select_owner ON public.applicant_snapshots
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );
CREATE POLICY applicant_snapshots_insert_draft_owner ON public.applicant_snapshots
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );
CREATE POLICY applicant_snapshots_update_draft_owner ON public.applicant_snapshots
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'));

CREATE POLICY municipal_reference_select_owner ON public.municipal_case_references
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );

CREATE POLICY snapshots_insert_draft_owner ON public.property_snapshots
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );
CREATE POLICY snapshots_update_draft_owner ON public.property_snapshots
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'));

CREATE POLICY declarations_insert_draft_owner ON public.applicant_relation_declarations
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );
CREATE POLICY declarations_update_draft_owner ON public.applicant_relation_declarations
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT'));

CREATE POLICY attachments_insert_draft_owner ON public.attachments
  FOR INSERT TO authenticated WITH CHECK (
    lifecycle_state = 'DRAFT' AND upload_state IN ('PENDING_UPLOAD', 'SIGN_FAILED')
    AND EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );
CREATE POLICY attachments_update_draft_owner ON public.attachments
  FOR UPDATE TO authenticated
  USING (
    lifecycle_state = 'DRAFT'
    AND EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  )
  WITH CHECK (
    lifecycle_state IN ('DRAFT', 'QUARANTINED')
    AND upload_state IN ('PENDING_UPLOAD', 'VALIDATED', 'REJECTED', 'DELETE_PENDING', 'SIGN_FAILED')
    AND EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );
CREATE POLICY attachments_delete_draft_owner ON public.attachments
  FOR DELETE TO authenticated USING (
    lifecycle_state IN ('DRAFT', 'QUARANTINED')
    AND EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id AND app.administrative_state = 'DRAFT')
  );

CREATE POLICY case_attachments_delete_draft_linked ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'case-attachments'
    AND EXISTS (
      SELECT 1 FROM public.attachments attachment
      JOIN public.applications app ON app.id = attachment.application_id
      JOIN public.auth_identities identity ON identity.id = app.submitted_by_identity_id
      WHERE attachment.storage_key = storage.objects.name
        AND attachment.upload_state = 'DELETE_PENDING'
        AND app.administrative_state = 'DRAFT'
        AND identity.auth_subject = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS case_attachments_upload_own_folder ON storage.objects;
DROP POLICY IF EXISTS case_attachments_read_own_folder ON storage.objects;

CREATE POLICY case_attachments_upload_draft_linked ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'case-attachments'
    AND EXISTS (
      SELECT 1 FROM public.attachments attachment
      JOIN public.applications app ON app.id = attachment.application_id
      JOIN public.auth_identities identity ON identity.id = app.submitted_by_identity_id
      WHERE attachment.storage_key = storage.objects.name
        AND attachment.lifecycle_state = 'DRAFT'
        AND attachment.upload_state IN ('PENDING_UPLOAD', 'SIGN_FAILED')
        AND app.administrative_state = 'DRAFT'
        AND identity.auth_subject = (SELECT auth.uid())
    )
  );

CREATE POLICY case_attachments_read_linked_owner ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'case-attachments'
    AND EXISTS (
      SELECT 1 FROM public.attachments attachment
      JOIN public.applications app ON app.id = attachment.application_id
      JOIN public.auth_identities identity ON identity.id = app.submitted_by_identity_id
      WHERE attachment.storage_key = storage.objects.name
        AND app.administrative_state IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')
        AND identity.auth_subject = (SELECT auth.uid())
    )
  );

REVOKE ALL ON public.case_folio_counters, public.submission_requests FROM anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.auth_identities TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.persons TO authenticated;
GRANT SELECT, INSERT ON public.person_documents TO authenticated;
GRANT SELECT, INSERT ON public.account_person_authorizations TO authenticated;
GRANT SELECT, INSERT ON public.representations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.applications TO authenticated;
GRANT SELECT ON public.municipal_case_references TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.application_details TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.applicant_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.property_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.applicant_relation_declarations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attachments TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_citizen_application(
  p_application_id uuid,
  p_idempotency_key text
)
RETURNS TABLE (
  application_id uuid,
  local_folio text,
  administrative_state text,
  obligation_amount integer,
  currency text,
  obligation_state text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_app public.applications%ROWTYPE;
  v_identity_id uuid;
  v_folio_year integer;
  v_next_number integer;
  v_local_folio text;
  v_attachment_count integer;
BEGIN
  IF auth.uid() IS NULL OR p_idempotency_key IS NULL
    OR pg_catalog.length(p_idempotency_key) NOT BETWEEN 16 AND 128 THEN
    RAISE EXCEPTION 'invalid_submission_context' USING ERRCODE = '22023';
  END IF;

  SELECT identity.id INTO v_identity_id
  FROM public.auth_identities identity
  WHERE identity.auth_subject = auth.uid() AND identity.identity_kind = 'HUMAN'
    AND identity.status = 'ACTIVE';
  IF v_identity_id IS NULL THEN
    RAISE EXCEPTION 'identity_not_registered' USING ERRCODE = '42501';
  END IF;

  SELECT app.* INTO v_app
  FROM public.applications app
  WHERE app.id = p_application_id
  FOR UPDATE;
  IF NOT FOUND OR v_app.submitted_by_identity_id <> v_identity_id
    OR NOT EXISTS (
      SELECT 1 FROM public.account_person_authorizations access_grant
      WHERE access_grant.auth_identity_id = v_identity_id
        AND access_grant.person_id = v_app.applicant_person_id
        AND access_grant.status = 'ACTIVE'
    ) THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = '42501';
  END IF;

  IF v_app.administrative_state = 'SUBMITTED' AND v_app.local_folio IS NOT NULL THEN
    RETURN QUERY SELECT v_app.id, v_app.local_folio, v_app.administrative_state,
      50000, 'COP'::text, v_app.obligation_state;
    RETURN;
  END IF;
  IF v_app.administrative_state <> 'DRAFT' THEN
    RAISE EXCEPTION 'application_not_draft' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.application_details detail
    WHERE detail.application_id = v_app.id
      AND pg_catalog.length(pg_catalog.btrim(detail.property_type)) BETWEEN 1 AND 80
      AND pg_catalog.length(pg_catalog.btrim(detail.current_use)) BETWEEN 1 AND 80
      AND pg_catalog.length(detail.description) <= 4000
      AND pg_catalog.length(pg_catalog.btrim(detail.justification)) BETWEEN 1 AND 2000
  ) OR NOT EXISTS (
    SELECT 1 FROM public.applicant_snapshots applicant
    WHERE applicant.application_id = v_app.id
      AND pg_catalog.length(pg_catalog.btrim(applicant.display_name)) BETWEEN 1 AND 160
      AND pg_catalog.length(pg_catalog.btrim(applicant.document_type)) BETWEEN 1 AND 20
      AND pg_catalog.length(pg_catalog.btrim(applicant.document_number)) BETWEEN 1 AND 40
  ) OR NOT EXISTS (
    SELECT 1 FROM public.applicant_relation_declarations declaration
    WHERE declaration.application_id = v_app.id AND declaration.truth_confirmed
      AND (declaration.declared_relation <> 'OTHER'
        OR pg_catalog.length(pg_catalog.btrim(coalesce(declaration.other_detail, ''))) BETWEEN 1 AND 240)
  ) OR NOT EXISTS (
    SELECT 1 FROM public.property_snapshots snapshot
    WHERE snapshot.application_id = v_app.id
      AND ((snapshot.source = 'CATALOG' AND v_app.property_id IS NOT NULL)
        OR (snapshot.source = 'MANUAL' AND v_app.property_id IS NULL))
  ) THEN
    RAISE EXCEPTION 'application_incomplete' USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_attachment_count
  FROM public.attachments attachment
  WHERE attachment.application_id = v_app.id
    AND attachment.lifecycle_state = 'DRAFT'
    AND attachment.upload_state = 'VALIDATED';
  IF v_attachment_count NOT BETWEEN 1 AND 5 OR EXISTS (
    SELECT 1 FROM public.attachments attachment
    WHERE attachment.application_id = v_app.id
      AND (attachment.lifecycle_state <> 'DRAFT' OR attachment.upload_state <> 'VALIDATED')
  ) THEN
    RAISE EXCEPTION 'attachments_incomplete' USING ERRCODE = '22023';
  END IF;

  v_folio_year := pg_catalog.date_part('year', pg_catalog.timezone('America/Bogota', pg_catalog.statement_timestamp()))::integer;
  INSERT INTO public.case_folio_counters (folio_year, last_number)
  VALUES (v_folio_year, 1)
  ON CONFLICT (folio_year) DO UPDATE
    SET last_number = public.case_folio_counters.last_number + 1
  RETURNING last_number INTO v_next_number;
  IF v_next_number > 999999 THEN
    RAISE EXCEPTION 'folio_capacity_exceeded' USING ERRCODE = '22023';
  END IF;
  v_local_folio := 'MOS-' || v_folio_year::text || '-' || pg_catalog.lpad(v_next_number::text, 6, '0');

  UPDATE public.applications app SET
    local_folio = v_local_folio,
    administrative_state = 'SUBMITTED',
    obligation_state = 'OPEN',
    reconciliation_state = 'PENDING',
    submitted_at = pg_catalog.statement_timestamp(),
    updated_at = pg_catalog.statement_timestamp()
  WHERE app.id = v_app.id;

  UPDATE public.attachments attachment
  SET lifecycle_state = 'FROZEN'
  WHERE attachment.application_id = v_app.id AND attachment.lifecycle_state = 'DRAFT';

  INSERT INTO public.administrative_actions (
    application_id, actor_identity_id, action, from_state, to_state, occurred_at
  ) VALUES (
    v_app.id, v_identity_id, 'SUBMIT', 'DRAFT', 'SUBMITTED', pg_catalog.statement_timestamp()
  );

  INSERT INTO public.payment_obligations (
    application_id, amount_cop, currency, satisfaction_state
  ) VALUES (v_app.id, 50000, 'COP', 'OPEN');

  INSERT INTO public.notifications (
    application_id, recipient_identity_id, notification_type, delivery_state
  ) VALUES (v_app.id, v_identity_id, 'APPLICATION_SUBMITTED', 'PENDING');

  INSERT INTO public.outbox_events (
    application_id, event_type, dedupe_key, state
  ) VALUES (
    v_app.id, 'APPLICATION_SUBMITTED', v_local_folio || ':APPLICATION_SUBMITTED:v1', 'PENDING'
  );

  INSERT INTO public.municipal_case_references (application_id, sync_state)
  VALUES (v_app.id, 'PENDING');

  INSERT INTO public.submission_requests (application_id, idempotency_key, local_folio)
  VALUES (v_app.id, p_idempotency_key, v_local_folio)
  ON CONFLICT (application_id, idempotency_key) DO NOTHING;

  RETURN QUERY SELECT v_app.id, v_local_folio, 'SUBMITTED'::text, 50000, 'COP'::text, 'OPEN'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_citizen_application(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_citizen_application(uuid, text) TO authenticated;
