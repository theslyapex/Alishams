-- Keep sandbox transactions distinct from live payments.
alter table public.zibal_payment_transactions
  drop constraint if exists zibal_payment_transactions_status_check;
alter table public.zibal_payment_transactions
  add constraint zibal_payment_transactions_status_check
  check (status in ('created','requested','paid','failed','expired','verification_pending','sandbox_paid'));

create or replace function public.finalize_zibal_payment(
  p_transaction_id uuid,
  p_verify_response jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.zibal_payment_transactions%rowtype;
  v_amount bigint;
  v_result integer;
  v_status integer;
  v_order_id text;
  v_ref text;
  v_card text;
begin
  select * into t from public.zibal_payment_transactions where id = p_transaction_id for update;
  if not found then raise exception 'zibal_transaction_not_found'; end if;
  if t.status = 'paid' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'transaction_id', t.id);
  end if;
  if t.status not in ('requested','verification_pending') then raise exception 'zibal_transaction_not_verifiable'; end if;

  v_result := nullif(p_verify_response->>'result','')::integer;
  v_status := nullif(p_verify_response->>'status','')::integer;
  v_amount := nullif(p_verify_response->>'amount','')::bigint;
  v_order_id := nullif(p_verify_response->>'orderId','');
  v_ref := nullif(p_verify_response->>'refNumber','');
  v_card := nullif(p_verify_response->>'cardNumber','');

  if v_result is distinct from 100 then raise exception 'zibal_verify_result_not_success'; end if;
  if v_amount is null or v_amount <> t.amount_rial then raise exception 'zibal_verified_amount_mismatch'; end if;
  if v_status is not null and v_status <> 1 then raise exception 'zibal_payment_status_not_confirmed'; end if;
  if v_order_id is not null and v_order_id <> t.order_id then raise exception 'zibal_order_id_mismatch'; end if;
  if t.source_type <> 'client_project' or t.source_id is null then raise exception 'zibal_source_type_not_enabled_yet'; end if;

  insert into public.project_payments (
    project_id, amount, paid_at, method, note, confirmed, payment_intent_id
  ) values (
    t.source_id, t.amount_toman, now(), 'zibal',
    'پرداخت اینترنتی زیبال، شناسه پیگیری ' || coalesce(t.zibal_track_id::text,''),
    true, t.id
  );

  update public.zibal_payment_transactions
  set status = 'paid', zibal_status = coalesce(v_status,1),
      zibal_ref_number = v_ref, zibal_card_number = v_card,
      zibal_message = p_verify_response->>'message',
      verify_response = coalesce(p_verify_response,'{}'::jsonb),
      callback_received_at = now(), verified_at = now(), updated_at = now()
  where id = t.id;

  return jsonb_build_object('ok', true, 'duplicate', false, 'transaction_id', t.id, 'project_id', t.source_id);
end;
$$;
revoke all on function public.finalize_zibal_payment(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_zibal_payment(uuid,jsonb) to service_role;
