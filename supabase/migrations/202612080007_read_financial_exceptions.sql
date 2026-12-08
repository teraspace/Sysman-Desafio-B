-- Let the authenticated Officer API read only the scoped discrepancy rows
-- already filtered by financial_discrepancies_select_officer_scope.
GRANT SELECT ON public.financial_discrepancies TO authenticated;
