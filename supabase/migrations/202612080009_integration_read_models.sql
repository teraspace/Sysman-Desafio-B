-- MISSION_05 read models for the local municipal adapter and Officer UI.
BEGIN;

GRANT SELECT (application_id, display_name, document_type, document_number, captured_at)
  ON public.applicant_snapshots TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.applicant_snapshots;
CREATE POLICY integration_runtime_access ON public.applicant_snapshots
  FOR SELECT TO integration_runtime USING (true);

GRANT SELECT (application_id, source, address, cadastral_code, registry_number,
              other_identifier, source_state, captured_at)
  ON public.property_snapshots TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.property_snapshots;
CREATE POLICY integration_runtime_access ON public.property_snapshots
  FOR SELECT TO integration_runtime USING (true);

GRANT SELECT (application_id, declared_relation, other_detail, statement_version,
              declared_at, truth_confirmed)
  ON public.applicant_relation_declarations TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.applicant_relation_declarations;
CREATE POLICY integration_runtime_access ON public.applicant_relation_declarations
  FOR SELECT TO integration_runtime USING (true);

GRANT SELECT (application_id, property_type, current_use, modification_type,
              description, existing_area_m2, intervention_area_m2, affects_structure,
              changes_built_area, justification, updated_at)
  ON public.application_details TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.application_details;
CREATE POLICY integration_runtime_access ON public.application_details
  FOR SELECT TO integration_runtime USING (true);

GRANT SELECT (application_id, file_name, size_bytes, media_type, lifecycle_state,
              upload_state, content_sha256, created_at)
  ON public.attachments TO integration_runtime;
DROP POLICY IF EXISTS integration_runtime_access ON public.attachments;
CREATE POLICY integration_runtime_access ON public.attachments
  FOR SELECT TO integration_runtime USING (true);

-- Only a scoped Officer may see Treasury's simulated receipt reference.
GRANT SELECT (obligation_id, state, external_reference, reconciled_at, created_at)
  ON public.treasury_reconciliations TO authenticated;
DROP POLICY IF EXISTS treasury_reconciliations_select_officer_scope
  ON public.treasury_reconciliations;
CREATE POLICY treasury_reconciliations_select_officer_scope
  ON public.treasury_reconciliations FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.payment_obligations obligation
      JOIN public.applications application ON application.id = obligation.application_id
      WHERE obligation.id = treasury_reconciliations.obligation_id
        AND public.current_subject_has_officer_scope(application.municipal_scope_code)
    )
  );

COMMIT;
