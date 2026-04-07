BEGIN;

CREATE OR REPLACE FUNCTION public.can_access_location(p_location_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN public.current_user_role() IN ('admin', 'manager') THEN TRUE
    WHEN p_location_id IS NULL THEN FALSE
    ELSE p_location_id = public.current_user_location_id()
  END;
$$;

DROP POLICY IF EXISTS vendor_rules_select_scoped ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_insert_admin_only ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_update_admin_only ON public.vendor_rules;
DROP POLICY IF EXISTS vendor_rules_delete_admin_only ON public.vendor_rules;

CREATE POLICY vendor_rules_select_owner_manager
  ON public.vendor_rules FOR SELECT
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

CREATE POLICY vendor_rules_insert_owner_manager
  ON public.vendor_rules FOR INSERT
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

CREATE POLICY vendor_rules_update_owner_manager
  ON public.vendor_rules FOR UPDATE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  )
  WITH CHECK (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

CREATE POLICY vendor_rules_delete_owner_manager
  ON public.vendor_rules FOR DELETE
  USING (
    org_id = public.current_user_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

COMMIT;
