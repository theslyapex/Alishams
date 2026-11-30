-- Prevent concurrent duplicate pending Zibal Plus purchases per user.
-- Existing data was checked before applying this migration; no duplicates were found.
CREATE UNIQUE INDEX IF NOT EXISTS plus_purchase_one_pending_zibal_per_user_uidx
ON public.plus_purchase_records (user_id)
WHERE payment_provider = 'zibal' AND payment_status = 'pending';

COMMENT ON INDEX public.plus_purchase_one_pending_zibal_per_user_uidx IS
'Prevents concurrent duplicate pending Zibal Plus purchases for the same user.';
