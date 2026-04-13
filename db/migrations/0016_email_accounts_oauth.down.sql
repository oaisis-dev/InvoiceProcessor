BEGIN;

DROP POLICY IF EXISTS email_accounts_delete_admin_only ON public.email_accounts;
DROP POLICY IF EXISTS email_accounts_update_admin_only ON public.email_accounts;
DROP POLICY IF EXISTS email_accounts_insert_admin_only ON public.email_accounts;
DROP POLICY IF EXISTS email_accounts_select_scoped ON public.email_accounts;

DROP TABLE IF EXISTS public.email_accounts;

COMMIT;
