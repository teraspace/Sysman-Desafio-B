-- Foundation: estructura/integridad; no implementa flujos de negocio.
DO $$ BEGIN
  CREATE ROLE app_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE ROLE integration_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

GRANT authenticated TO app_runtime;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO authenticated, app_runtime;

CREATE TABLE public.auth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_subject uuid NOT NULL UNIQUE,
  identity_kind text NOT NULL CHECK (identity_kind IN ('HUMAN', 'INTEGRATION')),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_kind text NOT NULL CHECK (person_kind IN ('NATURAL', 'LEGAL')),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.person_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  document_type text NOT NULL CHECK (document_type IN ('CC', 'NIT', 'PASSPORT', 'OTHER')),
  normalized_number text NOT NULL CHECK (length(normalized_number) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT person_documents_normalized_identity_uk UNIQUE (document_type, normalized_number)
);

CREATE TABLE public.account_person_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  basis text NOT NULL CHECK (basis IN ('SELF', 'SYNTHETIC_REPRESENTATION', 'OFFICER_ASSIGNMENT')),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_person_authorizations_identity_person_uk UNIQUE (auth_identity_id, person_id)
);

CREATE TABLE public.representations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  natural_person_id uuid NOT NULL REFERENCES public.persons(id),
  legal_person_id uuid NOT NULL REFERENCES public.persons(id),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  evidence_ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (natural_person_id <> legal_person_id),
  CONSTRAINT representations_pair_uk UNIQUE (natural_person_id, legal_person_id)
);

CREATE TABLE public.properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cadastral_code text UNIQUE CHECK (cadastral_code IS NULL OR cadastral_code ~ '^[0-9]{25}$'),
  registry_number text UNIQUE,
  address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cadastral_code IS NOT NULL OR registry_number IS NOT NULL)
);

CREATE TABLE public.property_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  relationship_type text NOT NULL CHECK (relationship_type IN ('OWNER', 'CO_OWNER', 'REPRESENTATIVE', 'OTHER')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT property_relationships_pair_uk UNIQUE (property_id, person_id, relationship_type)
);

CREATE TABLE public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_person_id uuid NOT NULL REFERENCES public.persons(id),
  submitted_by_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  property_id uuid REFERENCES public.properties(id),
  local_folio text UNIQUE,
  administrative_state text NOT NULL CHECK (administrative_state IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')),
  obligation_state text NOT NULL CHECK (obligation_state IN ('NOT_CREATED', 'OPEN', 'SATISFIED', 'EXCEPTION')),
  reconciliation_state text NOT NULL CHECK (reconciliation_state IN ('NOT_STARTED', 'PENDING', 'RECONCILED', 'EXCEPTION')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  review_started_at timestamptz,
  reviewed_at timestamptz,
  resolved_at timestamptz,
  CHECK ((administrative_state = 'DRAFT') = (local_folio IS NULL)),
  CHECK (reviewed_at IS NULL OR review_started_at IS NOT NULL),
  CHECK (resolved_at IS NULL OR reviewed_at IS NOT NULL)
);

CREATE TABLE public.property_snapshots (
  application_id uuid PRIMARY KEY REFERENCES public.applications(id),
  source text NOT NULL CHECK (source IN ('CATALOG', 'MANUAL')),
  address text NOT NULL,
  cadastral_code text CHECK (cadastral_code IS NULL OR cadastral_code ~ '^[0-9]{25}$'),
  registry_number text,
  source_state text NOT NULL CHECK (source_state IN ('VERIFIED', 'PENDING_VERIFICATION')),
  captured_at timestamptz NOT NULL
);

CREATE TABLE public.applicant_relation_declarations (
  application_id uuid PRIMARY KEY REFERENCES public.applications(id),
  declared_relation text NOT NULL CHECK (declared_relation IN ('OWNER', 'CO_OWNER', 'AUTHORIZED_REPRESENTATIVE', 'OTHER')),
  other_detail text,
  statement_version text NOT NULL,
  declared_at timestamptz NOT NULL,
  CHECK ((declared_relation = 'OTHER') = (other_detail IS NOT NULL))
);

CREATE TABLE public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  storage_key text NOT NULL UNIQUE,
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  media_type text NOT NULL CHECK (media_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  lifecycle_state text NOT NULL CHECK (lifecycle_state IN ('DRAFT', 'FROZEN', 'QUARANTINED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.property_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  officer_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  identity_checked boolean NOT NULL DEFAULT false,
  relation_checked boolean NOT NULL DEFAULT false,
  evidence_checked boolean NOT NULL DEFAULT false,
  manual_property_verified boolean NOT NULL DEFAULT false,
  conclusion text NOT NULL CHECK (conclusion IN ('PENDING', 'SUFFICIENT', 'INSUFFICIENT')),
  reviewed_at timestamptz NOT NULL,
  CHECK (conclusion <> 'SUFFICIENT' OR (identity_checked AND relation_checked AND evidence_checked))
);

CREATE TABLE public.administrative_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  actor_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  action text NOT NULL,
  from_state text,
  to_state text NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL,
  CHECK (action <> 'REJECT' OR length(trim(coalesce(reason, ''))) > 0)
);

CREATE TABLE public.payment_obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications(id),
  amount_cop integer NOT NULL CHECK (amount_cop = 50000),
  currency text NOT NULL CHECK (currency = 'COP'),
  satisfaction_state text NOT NULL CHECK (satisfaction_state IN ('OPEN', 'SATISFIED', 'EXCEPTION')),
  created_at timestamptz NOT NULL DEFAULT now(),
  satisfied_at timestamptz
);

CREATE TABLE public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  obligation_id uuid REFERENCES public.payment_obligations(id),
  provider text NOT NULL,
  external_transaction_id text NOT NULL,
  amount_cop integer NOT NULL CHECK (amount_cop > 0),
  currency text NOT NULL,
  provider_status text NOT NULL,
  classification text NOT NULL CHECK (classification IN ('EXACT_VALID', 'PARTIAL', 'OVERPAYMENT', 'DIFFERENT_TRANSACTION', 'INVALID')),
  applied_to_obligation boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL,
  CONSTRAINT payment_transactions_provider_tx_uk UNIQUE (provider, external_transaction_id),
  CHECK (NOT applied_to_obligation OR (amount_cop = 50000 AND currency = 'COP' AND provider_status = 'SUCCEEDED' AND classification = 'EXACT_VALID'))
);

CREATE TABLE public.provider_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_transaction_id uuid NOT NULL REFERENCES public.payment_transactions(id),
  provider text NOT NULL,
  external_event_id text NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  event_status text NOT NULL,
  received_at timestamptz NOT NULL,
  CONSTRAINT provider_events_provider_event_uk UNIQUE (provider, external_event_id)
);

CREATE TABLE public.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_event_id uuid NOT NULL REFERENCES public.provider_events(id),
  delivery_sha256 text NOT NULL CHECK (delivery_sha256 ~ '^[0-9a-f]{64}$'),
  signature_valid boolean NOT NULL,
  outcome text NOT NULL,
  received_at timestamptz NOT NULL
);

CREATE TABLE public.financial_discrepancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  obligation_id uuid REFERENCES public.payment_obligations(id),
  payment_transaction_id uuid NOT NULL UNIQUE REFERENCES public.payment_transactions(id),
  kind text NOT NULL CHECK (kind IN ('PARTIAL', 'OVERPAYMENT', 'SECOND_TRANSACTION', 'PAYLOAD_CONFLICT', 'UNMATCHED')),
  state text NOT NULL CHECK (state IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED')),
  resolution_ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.treasury_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  obligation_id uuid NOT NULL REFERENCES public.payment_obligations(id),
  state text NOT NULL CHECK (state IN ('PENDING', 'RECONCILED', 'EXCEPTION')),
  external_reference text,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.municipal_case_references (
  application_id uuid PRIMARY KEY REFERENCES public.applications(id),
  external_case_id text,
  sync_state text NOT NULL CHECK (sync_state IN ('PENDING', 'SYNCED', 'RETRYABLE', 'DEAD_LETTER')),
  last_synced_at timestamptz
);

CREATE TABLE public.outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  event_type text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  state text NOT NULL CHECK (state IN ('PENDING', 'PROCESSING', 'DELIVERED', 'RETRYABLE', 'DEAD_LETTER')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.integration_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outbox_event_id uuid NOT NULL REFERENCES public.outbox_events(id),
  adapter text NOT NULL,
  result text NOT NULL,
  error_code text,
  attempted_at timestamptz NOT NULL
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  recipient_identity_id uuid NOT NULL REFERENCES public.auth_identities(id),
  notification_type text NOT NULL,
  delivery_state text NOT NULL CHECK (delivery_state IN ('PENDING', 'SENT', 'FAILED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX person_documents_person_idx ON public.person_documents(person_id);
CREATE INDEX account_person_authorizations_person_idx ON public.account_person_authorizations(person_id, status);
CREATE INDEX representations_legal_person_idx ON public.representations(legal_person_id, status);
CREATE INDEX property_relationships_person_idx ON public.property_relationships(person_id, property_id);
CREATE INDEX applications_applicant_created_idx ON public.applications(applicant_person_id, created_at DESC);
CREATE INDEX attachments_application_idx ON public.attachments(application_id);
CREATE INDEX actions_application_time_idx ON public.administrative_actions(application_id, occurred_at);
CREATE INDEX payment_transactions_obligation_idx ON public.payment_transactions(obligation_id);
CREATE INDEX provider_events_transaction_idx ON public.provider_events(payment_transaction_id);
CREATE INDEX outbox_pending_idx ON public.outbox_events(state, next_attempt_at) WHERE state IN ('PENDING', 'RETRYABLE');
CREATE INDEX notifications_recipient_created_idx ON public.notifications(recipient_identity_id, created_at DESC);

ALTER TABLE public.auth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.persons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.person_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_person_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.representations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applicant_relation_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.administrative_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.treasury_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_case_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.auth_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE public.persons FORCE ROW LEVEL SECURITY;
ALTER TABLE public.person_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.account_person_authorizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.representations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.properties FORCE ROW LEVEL SECURITY;
ALTER TABLE public.property_relationships FORCE ROW LEVEL SECURITY;
ALTER TABLE public.applications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.property_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE public.applicant_relation_declarations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.property_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE public.administrative_actions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payment_obligations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.provider_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.financial_discrepancies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.treasury_reconciliations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_case_references FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.integration_deliveries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

CREATE POLICY auth_identities_select_self ON public.auth_identities
  FOR SELECT TO authenticated USING (auth_subject = (SELECT auth.uid()));
CREATE POLICY account_authorizations_select_self ON public.account_person_authorizations
  FOR SELECT TO authenticated USING (
    status = 'ACTIVE' AND EXISTS (
      SELECT 1 FROM public.auth_identities identity
      WHERE identity.id = auth_identity_id AND identity.auth_subject = (SELECT auth.uid())
    )
  );
CREATE POLICY persons_select_authorized ON public.persons
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.account_person_authorizations access_grant
      JOIN public.auth_identities auth_identity ON auth_identity.id = access_grant.auth_identity_id
      WHERE access_grant.person_id = persons.id AND access_grant.status = 'ACTIVE'
        AND auth_identity.auth_subject = (SELECT auth.uid()) AND auth_identity.status = 'ACTIVE'
    )
  );
CREATE POLICY person_documents_select_authorized ON public.person_documents
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.persons person WHERE person.id = person_documents.person_id)
  );
CREATE POLICY representations_select_related ON public.representations
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.persons person WHERE person.id = natural_person_id)
    OR EXISTS (SELECT 1 FROM public.persons person WHERE person.id = legal_person_id)
  );
CREATE POLICY property_relationships_select_authorized ON public.property_relationships
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.persons person WHERE person.id = property_relationships.person_id)
  );
CREATE POLICY properties_select_related ON public.properties
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.property_relationships relationship
      WHERE relationship.property_id = properties.id
    )
  );
CREATE POLICY applications_select_owner ON public.applications
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.auth_identities identity
      JOIN public.account_person_authorizations access_grant ON access_grant.auth_identity_id = identity.id
      WHERE identity.id = submitted_by_identity_id AND identity.auth_subject = (SELECT auth.uid())
        AND identity.status = 'ACTIVE' AND access_grant.person_id = applicant_person_id
        AND access_grant.status = 'ACTIVE'
    )
  );
CREATE POLICY snapshots_select_application_owner ON public.property_snapshots
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );
CREATE POLICY declarations_select_application_owner ON public.applicant_relation_declarations
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );
CREATE POLICY attachments_select_application_owner ON public.attachments
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );
CREATE POLICY obligations_select_application_owner ON public.payment_obligations
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.applications app WHERE app.id = application_id)
  );
CREATE POLICY notifications_select_recipient ON public.notifications
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.auth_identities identity
      WHERE identity.id = recipient_identity_id AND identity.auth_subject = (SELECT auth.uid())
    )
  );

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
GRANT SELECT ON public.auth_identities, public.persons, public.person_documents,
  public.account_person_authorizations, public.representations, public.properties,
  public.property_relationships, public.applications, public.property_snapshots,
  public.applicant_relation_declarations, public.attachments, public.payment_obligations,
  public.notifications TO authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('case-attachments', 'case-attachments', false, 5242880,
        ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY case_attachments_upload_own_folder ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'case-attachments' AND (storage.foldername(name))[1] = auth.uid()::text
  );
CREATE POLICY case_attachments_read_own_folder ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'case-attachments' AND (storage.foldername(name))[1] = auth.uid()::text
  );
