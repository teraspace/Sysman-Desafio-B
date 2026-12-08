-- MISSION_05: payment webhook, reconciliation and local idempotent integrations.
-- Additive migration only. Never reset or recreate the existing local stack here.
BEGIN;

-- Stable persisted receipt reference. The browser cannot choose its value.
ALTER TABLE public.payment_obligations
  ADD COLUMN IF NOT EXISTS payment_reference text;
UPDATE public.payment_obligations
SET payment_reference = 'PAY-' || upper(replace(id::text, '-', ''))
WHERE payment_reference IS NULL;
ALTER TABLE public.payment_obligations
  ALTER COLUMN payment_reference SET DEFAULT ('PAY-' || upper(replace(gen_random_uuid()::text, '-', ''))),
  ALTER COLUMN payment_reference SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payment_obligations_reference_uk
  ON public.payment_obligations (payment_reference);

ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS payment_reference text,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
UPDATE public.payment_transactions transaction
SET payment_reference = coalesce(
      obligation.payment_reference,
      'PAY-UNMATCHED-' || upper(replace(transaction.id::text, '-', ''))
    ),
    confirmed_at = coalesce(transaction.confirmed_at, transaction.received_at)
FROM public.payment_obligations obligation
WHERE obligation.id = transaction.obligation_id
  AND (transaction.payment_reference IS NULL OR transaction.confirmed_at IS NULL);
UPDATE public.payment_transactions
SET payment_reference = 'PAY-UNMATCHED-' || upper(replace(id::text, '-', '')),
    confirmed_at = coalesce(confirmed_at, received_at)
WHERE payment_reference IS NULL OR confirmed_at IS NULL;
ALTER TABLE public.payment_transactions
  ALTER COLUMN payment_reference SET NOT NULL,
  ALTER COLUMN confirmed_at SET DEFAULT now(),
  ALTER COLUMN confirmed_at SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_one_applied_per_obligation_uk
  ON public.payment_transactions (obligation_id)
  WHERE obligation_id IS NOT NULL AND applied_to_obligation;

ALTER TABLE public.provider_events
  ADD COLUMN IF NOT EXISTS event_payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.webhook_deliveries
  ADD COLUMN IF NOT EXISTS event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS signed_timestamp timestamptz;

ALTER TABLE public.financial_discrepancies
  DROP CONSTRAINT IF EXISTS financial_discrepancies_payment_transaction_id_key,
  DROP CONSTRAINT IF EXISTS financial_discrepancies_kind_check,
  ADD COLUMN IF NOT EXISTS evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT financial_discrepancies_kind_check CHECK (kind IN (
    'PARTIAL', 'OVERPAYMENT', 'SECOND_TRANSACTION', 'PAYLOAD_CONFLICT',
    'UNMATCHED', 'CURRENCY_MISMATCH', 'STATUS_UNSUCCESSFUL',
    'REFERENCE_MISMATCH', 'TRANSACTION_DATA_CONFLICT'
  ));
CREATE INDEX IF NOT EXISTS financial_discrepancies_transaction_idx
  ON public.financial_discrepancies (payment_transaction_id);

ALTER TABLE public.treasury_reconciliations
  ADD COLUMN IF NOT EXISTS payment_transaction_id uuid REFERENCES public.payment_transactions(id),
  ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS treasury_reconciliations_transaction_uk
  ON public.treasury_reconciliations (payment_transaction_id)
  WHERE payment_transaction_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS treasury_reconciliations_idempotency_uk
  ON public.treasury_reconciliations (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.outbox_events
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS locked_by text,
  ADD COLUMN IF NOT EXISTS lock_token uuid,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error_code text,
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
UPDATE public.outbox_events
SET payload = jsonb_build_object(
  'application_id', application_id,
  'event_type', event_type,
  'occurred_at', created_at
)
WHERE payload = '{}'::jsonb;
CREATE INDEX IF NOT EXISTS outbox_due_idx
  ON public.outbox_events (next_attempt_at, created_at)
  WHERE state IN ('PENDING', 'RETRYABLE', 'PROCESSING');

CREATE OR REPLACE FUNCTION public.enrich_outbox_payload()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.payload := coalesce(NEW.payload, '{}'::jsonb) || pg_catalog.jsonb_build_object(
    'application_id', NEW.application_id,
    'event_type', NEW.event_type,
    'occurred_at', NEW.created_at
  );
  RETURN NEW;
END
$function$;
DROP TRIGGER IF EXISTS outbox_payload_enrichment ON public.outbox_events;
CREATE TRIGGER outbox_payload_enrichment
BEFORE INSERT ON public.outbox_events
FOR EACH ROW EXECUTE FUNCTION public.enrich_outbox_payload();
REVOKE ALL ON FUNCTION public.enrich_outbox_payload() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.integration_deliveries
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS external_effect_id text,
  ADD COLUMN IF NOT EXISTS payload_sha256 text;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS dedupe_key text;
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_uk
  ON public.notifications (dedupe_key) WHERE dedupe_key IS NOT NULL;

-- This schema is a local stand-in for systems that do not exist in this lab.
CREATE SCHEMA IF NOT EXISTS integration_sim;
REVOKE ALL ON SCHEMA integration_sim FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA integration_sim TO integration_runtime;

CREATE TABLE IF NOT EXISTS integration_sim.municipal_cases (
  id text PRIMARY KEY,
  application_id uuid NOT NULL UNIQUE,
  local_folio text NOT NULL UNIQUE,
  current_state text NOT NULL CHECK (current_state IN (
    'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'
  )),
  current_version integer NOT NULL CHECK (current_version BETWEEN 1 AND 3),
  applicant_snapshot jsonb NOT NULL,
  property_snapshot jsonb NOT NULL,
  procedure_snapshot jsonb NOT NULL,
  attachment_metadata jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_sim.municipal_case_actions (
  outbox_event_id uuid PRIMARY KEY REFERENCES public.outbox_events(id),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  action text NOT NULL CHECK (action IN (
    'APPLICATION_SUBMITTED', 'APPLICATION_REVIEW_STARTED',
    'APPLICATION_APPROVED', 'APPLICATION_REJECTED'
  )),
  state_after text NOT NULL CHECK (state_after IN (
    'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'
  )),
  state_version integer NOT NULL CHECK (state_version BETWEEN 1 AND 3),
  applied_to_current_state boolean NOT NULL,
  occurred_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_sim.treasury_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_transaction_id uuid NOT NULL UNIQUE REFERENCES public.payment_transactions(id),
  obligation_id uuid NOT NULL REFERENCES public.payment_obligations(id),
  idempotency_key text NOT NULL UNIQUE,
  external_reference text NOT NULL UNIQUE,
  amount_cop integer NOT NULL CHECK (amount_cop > 0),
  currency text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE integration_sim.municipal_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_sim.municipal_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE integration_sim.municipal_case_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_sim.municipal_case_actions FORCE ROW LEVEL SECURITY;
ALTER TABLE integration_sim.treasury_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_sim.treasury_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS integration_runtime_access ON integration_sim.municipal_cases;
CREATE POLICY integration_runtime_access ON integration_sim.municipal_cases
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS integration_runtime_access ON integration_sim.municipal_case_actions;
CREATE POLICY integration_runtime_access ON integration_sim.municipal_case_actions
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS integration_runtime_access ON integration_sim.treasury_receipts;
CREATE POLICY integration_runtime_access ON integration_sim.treasury_receipts
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON integration_sim.municipal_cases TO integration_runtime;
GRANT SELECT, INSERT ON integration_sim.municipal_case_actions TO integration_runtime;
GRANT SELECT, INSERT ON integration_sim.treasury_receipts TO integration_runtime;

-- app_runtime can assume this non-login role only from the backend connection.
GRANT integration_runtime TO app_runtime;
GRANT USAGE ON SCHEMA public TO integration_runtime;

GRANT SELECT (id, application_id, amount_cop, currency, satisfaction_state,
              payment_reference, created_at, satisfied_at),
      UPDATE (satisfaction_state, satisfied_at)
  ON public.payment_obligations TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.payment_obligations;
CREATE POLICY integration_runtime_access ON public.payment_obligations
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);

GRANT SELECT (id, applicant_person_id, submitted_by_identity_id, local_folio,
              administrative_state, obligation_state, reconciliation_state,
              submitted_at, updated_at),
      UPDATE (obligation_state, reconciliation_state, updated_at)
  ON public.applications TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.applications;
CREATE POLICY integration_runtime_access ON public.applications
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);

GRANT SELECT (id, obligation_id, provider, external_transaction_id, amount_cop,
              currency, provider_status, classification, applied_to_obligation,
              received_at, payment_reference, confirmed_at),
      INSERT (id, obligation_id, provider, external_transaction_id, amount_cop,
              currency, provider_status, classification, applied_to_obligation,
              received_at, payment_reference, confirmed_at)
  ON public.payment_transactions TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.payment_transactions;
CREATE POLICY integration_runtime_access ON public.payment_transactions
  FOR SELECT TO integration_runtime USING (true);
DROP POLICY IF EXISTS integration_runtime_insert ON public.payment_transactions;
CREATE POLICY integration_runtime_insert ON public.payment_transactions
  FOR INSERT TO integration_runtime WITH CHECK (true);

GRANT SELECT, INSERT ON public.provider_events TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.provider_events;
CREATE POLICY integration_runtime_access ON public.provider_events
  FOR SELECT TO integration_runtime USING (true);
DROP POLICY IF EXISTS integration_runtime_insert ON public.provider_events;
CREATE POLICY integration_runtime_insert ON public.provider_events
  FOR INSERT TO integration_runtime WITH CHECK (true);

GRANT INSERT ON public.webhook_deliveries TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_insert ON public.webhook_deliveries;
CREATE POLICY integration_runtime_insert ON public.webhook_deliveries
  FOR INSERT TO integration_runtime WITH CHECK (true);

GRANT SELECT, INSERT ON public.financial_discrepancies TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.financial_discrepancies;
CREATE POLICY integration_runtime_access ON public.financial_discrepancies
  FOR SELECT TO integration_runtime USING (true);
DROP POLICY IF EXISTS integration_runtime_insert ON public.financial_discrepancies;
CREATE POLICY integration_runtime_insert ON public.financial_discrepancies
  FOR INSERT TO integration_runtime WITH CHECK (true);

GRANT INSERT ON public.administrative_actions TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_insert ON public.administrative_actions;
CREATE POLICY integration_runtime_insert ON public.administrative_actions
  FOR INSERT TO integration_runtime WITH CHECK (true);

GRANT INSERT ON public.notifications TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_insert ON public.notifications;
CREATE POLICY integration_runtime_insert ON public.notifications
  FOR INSERT TO integration_runtime WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.treasury_reconciliations TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.treasury_reconciliations;
CREATE POLICY integration_runtime_access ON public.treasury_reconciliations
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);

GRANT SELECT, UPDATE ON public.municipal_case_references TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.municipal_case_references;
CREATE POLICY integration_runtime_access ON public.municipal_case_references
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.outbox_events TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.outbox_events;
CREATE POLICY integration_runtime_access ON public.outbox_events
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);

GRANT SELECT, INSERT ON public.integration_deliveries TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.integration_deliveries;
CREATE POLICY integration_runtime_access ON public.integration_deliveries
  FOR ALL TO integration_runtime USING (true) WITH CHECK (true);

-- A synthetic technical actor is distinct from every Citizen or Officer.
INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
VALUES (
  '00000000-0000-4000-8000-000000000055',
  '00000000-0000-4000-8000-000000000056',
  'INTEGRATION',
  'ACTIVE'
)
ON CONFLICT (id) DO NOTHING;

-- A citizen can see their own persisted receipt, never update it directly.
GRANT SELECT (id, application_id, amount_cop, currency, satisfaction_state,
              payment_reference, created_at, satisfied_at)
  ON public.payment_obligations TO authenticated;
DROP POLICY IF EXISTS payment_obligations_select_owner ON public.payment_obligations;
CREATE POLICY payment_obligations_select_owner ON public.payment_obligations
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.applications application
      WHERE application.id = payment_obligations.application_id
        AND application.submitted_by_identity_id = (
          SELECT identity.id FROM public.auth_identities identity
          WHERE identity.auth_subject = (SELECT auth.uid())
            AND identity.identity_kind = 'HUMAN'
            AND identity.status = 'ACTIVE'
        )
    )
  );

COMMIT;
