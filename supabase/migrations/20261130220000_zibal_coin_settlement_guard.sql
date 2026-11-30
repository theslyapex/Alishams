-- Separate automatic Zibal coin credit from manual receipt review.
-- This prevents an unpaid Zibal request from being approved through the card-transfer admin action.

create or replace function public.finalize_zibal_baladi_coin_request(
  p_request_id uuid,
  p_transaction_id uuid,
  p_reference text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  r public.baladi_coin_purchase_requests%rowtype;
  t public.zibal_payment_transactions%rowtype;
  v_balance integer;
  v_event_key text;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  select * into t
  from public.zibal_payment_transactions
  where id = p_transaction_id
  for update;

  if not found or t.source_type <> 'baladi_coin_order' or t.source_id <> p_request_id then
    raise exception 'zibal_coin_transaction_mismatch';
  end if;

  if t.status not in ('requested','verification_pending') then
    raise exception 'zibal_coin_transaction_not_verifiable';
  end if;

  select * into r
  from public.baladi_coin_purchase_requests
  where id = p_request_id
  for update;

  if not found then raise exception 'coin_request_not_found'; end if;
  if r.payment_provider <> 'zibal' or r.status not in ('pending','reviewing') then
    raise exception 'coin_request_not_payable';
  end if;
  if r.user_id is distinct from t.user_id or r.amount_toman <> t.amount_toman then
    raise exception 'coin_request_owner_or_amount_mismatch';
  end if;

  v_event_key := 'coin-order:' || r.request_code;

  if exists (
    select 1 from public.baladi_game_events
    where event_key = v_event_key
  ) then
    raise exception 'coin_credit_event_already_exists';
  end if;

  update public.baladi_game_profiles
  set coins = coins + r.coins,
      updated_at = now()
  where user_id = r.user_id
  returning coins into v_balance;

  if v_balance is null then
    raise exception 'coin_game_profile_not_found';
  end if;

  insert into public.baladi_game_events
    (user_id,event_type,event_key,coin_delta,metadata,created_at)
  values
    (r.user_id,'coin_purchase_approved',v_event_key,r.coins,
     jsonb_build_object(
       'request_code',r.request_code,
       'amount_toman',r.amount_toman,
       'payment_provider','zibal',
       'zibal_transaction_id',t.id
     ),now());

  update public.baladi_coin_purchase_requests
  set status = 'approved',
      transaction_reference = coalesce(nullif(p_reference,''), 'ZIBAL:' || t.order_id),
      reviewed_at = now(),
      admin_note = left(
        concat_ws(E'\n', nullif(admin_note,''), 'پرداخت اینترنتی زیبال تأیید و سکه‌ها شارژ شدند.'),
        1500
      )
  where id = r.id;

  return jsonb_build_object(
    'ok',true,
    'request_code',r.request_code,
    'coins_added',r.coins,
    'new_balance',v_balance
  );
end;
$$;

revoke all on function public.finalize_zibal_baladi_coin_request(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.finalize_zibal_baladi_coin_request(uuid,uuid,text) to service_role;

create or replace function public.baladi_admin_review_coin_request(
  p_request_id uuid,
  p_action text,
  p_admin_note text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_request public.baladi_coin_purchase_requests%rowtype;
  v_user_id uuid;
  v_balance bigint;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  if p_action not in ('approve','reject') then
    raise exception 'invalid action';
  end if;

  select * into v_request
  from public.baladi_coin_purchase_requests
  where id = p_request_id
  for update;

  if not found then raise exception 'درخواست پیدا نشد.'; end if;
  if v_request.status = 'approved' then
    raise exception 'این درخواست قبلاً تأیید و شارژ شده است.';
  end if;
  if v_request.status = 'rejected' then
    raise exception 'این درخواست قبلاً رد شده است.';
  end if;

  if p_action = 'approve' and v_request.payment_provider <> 'card_transfer' then
    raise exception 'درخواست پرداخت آنلاین باید فقط پس از تأیید خودکار درگاه شارژ شود.';
  end if;

  if p_action = 'reject' then
    update public.baladi_coin_purchase_requests
    set status = 'rejected', reviewed_at = now(), admin_note = left(coalesce(p_admin_note,''),1500)
    where id = p_request_id;
    return jsonb_build_object('ok',true,'status','rejected','request_code',v_request.request_code);
  end if;

  v_user_id := v_request.user_id;
  if v_user_id is null then
    select id into v_user_id
    from auth.users
    where lower(email)=lower(v_request.email)
    limit 1;
  end if;

  if v_user_id is null then raise exception 'برای ایمیل این درخواست حساب بازی پیدا نشد.'; end if;

  update public.baladi_game_profiles
  set coins = coins + v_request.coins, updated_at = now()
  where user_id = v_user_id
  returning coins into v_balance;

  if v_balance is null then raise exception 'پروفایل بازی این کاربر پیدا نشد.'; end if;

  insert into public.baladi_game_events(user_id,event_type,event_key,coin_delta,metadata,created_at)
  values (
    v_user_id,'coin_purchase_approved','coin-order:'||v_request.request_code,v_request.coins,
    jsonb_build_object('request_code',v_request.request_code,'amount_toman',v_request.amount_toman),now()
  )
  on conflict do nothing;

  update public.baladi_coin_purchase_requests
  set status = 'approved', user_id = v_user_id, reviewed_at = now(),
      admin_note = left(coalesce(p_admin_note,''),1500)
  where id = p_request_id;

  return jsonb_build_object(
    'ok',true,'status','approved','request_code',v_request.request_code,
    'coins_added',v_request.coins,'new_balance',v_balance
  );
end;
$function$;

revoke all on function public.finalize_zibal_baladi_coin_request(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.finalize_zibal_baladi_coin_request(uuid,uuid,text) to service_role;
