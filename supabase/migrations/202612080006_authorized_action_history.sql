-- Expose only the Citizen-safe action history; Officer scope can see the full
-- administrative log. RECORD_REVIEW notes stay private to the backoffice.
GRANT SELECT ON public.administrative_actions TO authenticated;
DROP POLICY administrative_actions_select_application_access
  ON public.administrative_actions;
CREATE POLICY administrative_actions_select_authorized_history
  ON public.administrative_actions
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.applications app
      WHERE app.id = administrative_actions.application_id
        AND (
          (
            administrative_actions.action IN ('SUBMIT', 'START_REVIEW', 'APPROVE', 'REJECT')
            AND app.submitted_by_identity_id = (
              SELECT identity.id FROM public.auth_identities identity
              WHERE identity.auth_subject = (SELECT auth.uid())
            )
          )
          OR public.current_subject_has_officer_scope(app.municipal_scope_code)
        )
    )
  );
