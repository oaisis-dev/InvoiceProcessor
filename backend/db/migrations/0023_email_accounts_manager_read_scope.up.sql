BEGIN;

DROP POLICY IF EXISTS email_accounts_select_scoped ON public.email_accounts;

CREATE POLICY email_accounts_select_scoped
  ON public.email_accounts FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

COMMIT;
