-- Add diamond packs and replace the old proportional coin pricing with the Bazaar package catalog.
alter table public.baladi_coin_purchase_requests
  add column if not exists product_type text not null default 'coins',
  add column if not exists diamonds integer not null default 0;

alter table public.baladi_coin_purchase_requests
  alter column receipt_path drop not null;

alter table public.baladi_coin_purchase_requests
  drop constraint if exists baladi_coin_purchase_requests_coins_check,
  drop constraint if exists baladi_coin_purchase_requests_amount_toman_check,
  drop constraint if exists baladi_coin_purchase_requests_check,
  drop constraint if exists baladi_coin_purchase_requests_product_type_check,
  drop constraint if exists baladi_coin_purchase_requests_diamonds_check,
  drop constraint if exists baladi_coin_purchase_requests_package_amount_check;

alter table public.baladi_coin_purchase_requests
  add constraint baladi_coin_purchase_requests_product_type_check
    check (product_type in ('coins','diamonds')),
  add constraint baladi_coin_purchase_requests_diamonds_check
    check (diamonds >= 0),
  add constraint baladi_coin_purchase_requests_package_amount_check
    check (
      (
        product_type = 'coins'
        and diamonds = 0
        and coins between 1000 and 100000
        and coins % 1000 = 0
        and (
          amount_toman = (coins / 1000) * 8900
          or (coins = 1000 and amount_toman = 20000)
          or (coins = 2500 and amount_toman = 45000)
          or (coins = 6000 and amount_toman = 162000)
          or (coins = 12000 and amount_toman = 225000)
          or (coins = 25000 and amount_toman = 455000)
          or (coins = 100000 and amount_toman = 1500000)
        )
      )
      or (
        product_type = 'diamonds'
        and coins = 0
        and diamonds = 10
        and amount_toman = 99000
      )
    );

create index if not exists baladi_coin_purchase_requests_product_type_created_idx
  on public.baladi_coin_purchase_requests(product_type, created_at desc);

-- A separate event type makes diamond purchases auditable without changing coin totals.
alter table public.baladi_game_events
  add column if not exists diamond_delta integer not null default 0;

alter table public.baladi_game_events
  drop constraint if exists baladi_game_events_event_type_check;

alter table public.baladi_game_events
  add constraint baladi_game_events_event_type_check
  check (event_type = any (array[
    'level_completed',
    'hint_used',
    'word_found',
    'bonus_word_found',
    'daily_streak_reward',
    'hint_clue_used',
    'monthly_leaderboard_reward',
    'group_contribution',
    'group_daily_reward',
    'chapter_diamond_reward',
    'admin_coin_adjustment',
    'bazaar_coin_purchase',
    'coin_purchase_approved',
    'group_ad_purchase',
    'daily_wheel_reward',
    'bazaar_diamond_purchase',
    'diamond_purchase_approved'
  ]::text[]));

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
  v_event_type text;
  v_coins_added integer := 0;
  v_diamonds_added integer := 0;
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
  if r.payment_provider <> 'zibal' or r.status not in ('pending','reviewing') or r.payment_status <> 'pending' then
    raise exception 'coin_request_not_payable';
  end if;
  if r.user_id is distinct from t.user_id or r.amount_toman <> t.amount_toman then
    raise exception 'coin_request_owner_or_amount_mismatch';
  end if;

  if r.product_type = 'diamonds' then
    v_event_key := 'diamond-order:' || r.request_code;
    v_event_type := 'diamond_purchase_approved';
    v_diamonds_added := r.diamonds;
    update public.baladi_game_profiles
      set diamonds = diamonds + r.diamonds, updated_at = now()
      where user_id = r.user_id
      returning diamonds into v_balance;
  else
    v_event_key := 'coin-order:' || r.request_code;
    v_event_type := 'coin_purchase_approved';
    v_coins_added := r.coins;
    update public.baladi_game_profiles
      set coins = coins + r.coins, updated_at = now()
      where user_id = r.user_id
      returning coins into v_balance;
  end if;

  if v_balance is null then raise exception 'coin_game_profile_not_found'; end if;
  if exists (select 1 from public.baladi_game_events where event_key = v_event_key) then
    raise exception 'baladi_purchase_credit_event_already_exists';
  end if;

  insert into public.baladi_game_events
    (user_id,event_type,event_key,coin_delta,diamond_delta,metadata,created_at)
  values
    (r.user_id,v_event_type,v_event_key,v_coins_added,v_diamonds_added,
     jsonb_build_object(
       'request_code',r.request_code,
       'product_type',r.product_type,
       'coins',r.coins,
       'diamonds',r.diamonds,
       'amount_toman',r.amount_toman,
       'payment_provider','zibal',
       'zibal_transaction_id',t.id
     ),now());

  update public.baladi_coin_purchase_requests
  set status = 'approved',
      payment_status = 'paid',
      transaction_reference = coalesce(nullif(p_reference,''), 'ZIBAL:' || t.order_id),
      reviewed_at = now(),
      admin_note = left(
        concat_ws(E'\n', nullif(admin_note,''), 'پرداخت اینترنتی زیبال تأیید و بسته بازی شارژ شد.'),
        1500
      )
  where id = r.id;

  return jsonb_build_object(
    'ok',true,
    'request_code',r.request_code,
    'product_type',r.product_type,
    'coins_added',v_coins_added,
    'diamonds_added',v_diamonds_added,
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
  v_event_key text;
  v_event_type text;
  v_coins_added integer := 0;
  v_diamonds_added integer := 0;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if p_action not in ('approve','reject') then raise exception 'invalid action'; end if;

  select * into v_request
  from public.baladi_coin_purchase_requests
  where id = p_request_id
  for update;

  if not found then raise exception 'درخواست پیدا نشد.'; end if;
  if v_request.status = 'approved' then raise exception 'این درخواست قبلاً تأیید و شارژ شده است.'; end if;
  if v_request.status = 'rejected' then raise exception 'این درخواست قبلاً رد شده است.'; end if;

  if p_action = 'approve' and v_request.payment_provider <> 'card_transfer' then
    raise exception 'درخواست پرداخت آنلاین باید فقط پس از تأیید خودکار درگاه شارژ شود.';
  end if;

  if p_action = 'reject' then
    update public.baladi_coin_purchase_requests
    set status = 'rejected', payment_status = 'failed', reviewed_at = now(),
        admin_note = left(coalesce(p_admin_note,''),1500)
    where id = p_request_id;
    return jsonb_build_object('ok',true,'status','rejected','request_code',v_request.request_code);
  end if;

  v_user_id := v_request.user_id;
  if v_user_id is null then
    select id into v_user_id from auth.users
    where lower(email)=lower(v_request.email) limit 1;
  end if;
  if v_user_id is null then raise exception 'برای ایمیل این درخواست حساب بازی پیدا نشد.'; end if;

  if v_request.product_type = 'diamonds' then
    v_event_key := 'diamond-order:' || v_request.request_code;
    v_event_type := 'diamond_purchase_approved';
    v_diamonds_added := v_request.diamonds;
    update public.baladi_game_profiles
      set diamonds = diamonds + v_request.diamonds, updated_at = now()
      where user_id = v_user_id returning diamonds into v_balance;
  else
    v_event_key := 'coin-order:' || v_request.request_code;
    v_event_type := 'coin_purchase_approved';
    v_coins_added := v_request.coins;
    update public.baladi_game_profiles
      set coins = coins + v_request.coins, updated_at = now()
      where user_id = v_user_id returning coins into v_balance;
  end if;

  if v_balance is null then raise exception 'پروفایل بازی این کاربر پیدا نشد.'; end if;
  if exists (select 1 from public.baladi_game_events where event_key = v_event_key) then
    raise exception 'این بسته قبلاً به حساب بازیکن شارژ شده است.';
  end if;

  insert into public.baladi_game_events(user_id,event_type,event_key,coin_delta,diamond_delta,metadata,created_at)
  values (
    v_user_id,v_event_type,v_event_key,v_coins_added,v_diamonds_added,
    jsonb_build_object(
      'request_code',v_request.request_code,
      'product_type',v_request.product_type,
      'coins',v_request.coins,
      'diamonds',v_request.diamonds,
      'amount_toman',v_request.amount_toman,
      'payment_provider','card_transfer'
    ),now()
  );

  update public.baladi_coin_purchase_requests
  set status = 'approved', payment_status = 'paid', user_id = v_user_id,
      reviewed_at = now(), admin_note = left(coalesce(p_admin_note,''),1500)
  where id = p_request_id;

  return jsonb_build_object(
    'ok',true,'status','approved','request_code',v_request.request_code,
    'product_type',v_request.product_type,
    'coins_added',v_coins_added,
    'diamonds_added',v_diamonds_added,
    'new_balance',v_balance
  );
end;
$function$;

revoke all on function public.baladi_admin_review_coin_request(uuid,text,text) from public, anon, authenticated;
grant execute on function public.baladi_admin_review_coin_request(uuid,text,text) to service_role;
