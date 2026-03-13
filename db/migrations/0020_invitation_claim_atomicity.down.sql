BEGIN;

DROP FUNCTION IF EXISTS public.claim_organization_invitation(
  UUID,
  TEXT,
  TEXT,
  TEXT,
  TEXT
);

COMMIT;
