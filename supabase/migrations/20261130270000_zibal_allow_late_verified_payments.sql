-- Allow a verified late payment to enter the idempotent finalizer.
-- The finalizer still validates result, amount, orderId and source ownership/state.
-- If the source has already been failed, replaced or settled, it becomes paid_review
-- instead of granting service/coins a second time.

do $migration$
declare
  v_definition text;
  v_old text := 'if t.status not in (''requested'',''verification_pending'') then';
  v_new text := 'if t.status not in (''requested'',''verification_pending'',''failed'',''expired'') then';
begin
  select pg_get_functiondef('public.finalize_zibal_payment(uuid,jsonb)'::regprocedure)
    into v_definition;

  if position(v_new in v_definition) > 0 then
    return;
  end if;

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected finalizer status guard was not found; migration aborted safely.';
  end if;

  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end
$migration$;
