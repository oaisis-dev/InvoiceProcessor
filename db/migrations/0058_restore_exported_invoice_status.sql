-- Fix: invoices were incorrectly set to status='exported' by the old
-- mark-exported endpoint. Restore them to 'ready_for_review' so they
-- appear in the review sidebar again. The exported_at timestamp is
-- preserved so they still show on the Excel Files page.
UPDATE invoices
SET status = 'ready_for_review'
WHERE status = 'exported'
  AND exported_at IS NOT NULL;
