-- Track payment outcome independently from admin review status for Baladi coin orders.
alter table public.baladi_coin_purchase_requests
  add column if not exists payment_status text not null default 'pending';

update public.baladi_coin_purchase_requests
set payment_status = case
  when status = 'approved' then 'paid'
  when status = 'rejected' then 'failed'
  else 'pending'
end;

alter table public.baladi_coin_purchase_requests
  drop constraint if exists baladi_coin_purchase_requests_payment_status_check;

alter table public.baladi_coin_purchase_requests
  add constraint baladi_coin_purchase_requests_payment_status_check
  check (payment_status in ('pending','paid','failed'));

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
  if r.payment_provider <> 'zibal' or r.status not in ('pending','reviewing') or r.payment_status <> 'pending' then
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
      payment_status = 'paid',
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
    set status = 'rejected', payment_status = 'failed', reviewed_at = now(), admin_note = left(coalesce(p_admin_note,''),1500)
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
  set status = 'approved', payment_status = 'paid', user_id = v_user_id, reviewed_at = now(),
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


create or replace function public.finalize_zibal_payment(
  p_transaction_id uuid,
  p_verify_response jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  t public.zibal_payment_transactions%rowtype;
  v_result integer;
  v_status integer;
  v_amount bigint;
  v_order_id text;
  v_ref text;
  v_card text;
  v_reason text;
  v_paid numeric(18,2);
  v_due numeric(18,2);
  v_project public.client_projects%rowtype;
  v_plus public.plus_purchase_records%rowtype;
  v_membership public.plus_memberships%rowtype;
  v_care public.website_care_subscriptions%rowtype;
  v_codm public.codm_cp_orders%rowtype;
  v_coin public.baladi_coin_purchase_requests%rowtype;
  v_count integer;
  v_discount integer;
  v_start timestamptz;
  v_end timestamptz;
  v_current_active boolean;
  v_coin_result jsonb;
begin
  select * into t
  from public.zibal_payment_transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception 'zibal_transaction_not_found';
  end if;

  if t.status = 'paid' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'transaction_id', t.id);
  end if;

  if t.status = 'paid_review' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'review_required', true, 'transaction_id', t.id);
  end if;

  if t.status not in ('requested','verification_pending') then
    raise exception 'zibal_transaction_not_verifiable';
  end if;

  v_result := nullif(p_verify_response->>'result','')::integer;
  v_status := nullif(p_verify_response->>'status','')::integer;
  v_amount := nullif(p_verify_response->>'amount','')::bigint;
  v_order_id := nullif(p_verify_response->>'orderId','');
  v_ref := nullif(p_verify_response->>'refNumber','');
  v_card := nullif(p_verify_response->>'cardNumber','');

  if v_result is distinct from 100 then
    raise exception 'zibal_verify_result_not_success';
  end if;

  if v_amount is null or v_amount <> t.amount_rial then
    v_reason := 'مبلغ پاسخ تأیید زیبال با مبلغ تراکنش ثبت‌شده مطابقت ندارد.';
  elsif v_order_id is distinct from t.order_id then
    v_reason := 'شناسه سفارش در پاسخ تأیید زیبال موجود نیست یا مطابقت ندارد.';
  elsif v_status is not null and v_status <> 1 then
    v_reason := 'وضعیت پرداخت در پاسخ تأیید زیبال قطعی نیست.';
  end if;

  if v_reason is not null then
    update public.zibal_payment_transactions
    set status = 'paid_review',
        zibal_status = v_status,
        zibal_ref_number = v_ref,
        zibal_card_number = v_card,
        zibal_message = v_reason,
        verify_response = coalesce(p_verify_response,'{}'::jsonb),
        callback_received_at = now(),
        verified_at = now(),
        updated_at = now()
    where id = t.id;

    return jsonb_build_object('ok', true, 'review_required', true, 'transaction_id', t.id);
  end if;

  if t.source_type = 'client_project' and t.source_id is not null then
    select * into v_project
    from public.client_projects
    where id = t.source_id
    for update;

    if not found then
      v_reason := 'پروژه مرتبط با پرداخت پیدا نشد.';
    elsif lower(v_project.client_email) <> lower(t.user_email) then
      v_reason := 'مالک پروژه با حساب پرداخت‌کننده مطابقت ندارد.';
    elsif v_project.status <> 'awaiting_payment' then
      v_reason := 'وضعیت پروژه هنگام بازگشت از درگاه تغییر کرده است.';
    else
      select coalesce(sum(amount),0)
      into v_paid
      from public.project_payments
      where project_id = t.source_id and confirmed = true;

      v_due := round(coalesce(v_project.total_price,0) - v_paid,0);

      if v_due <= 0 or v_due <> t.amount_toman then
        v_reason := 'مانده پروژه در زمان تأیید با مبلغ تراکنش مطابقت ندارد.';
      else
        insert into public.project_payments
          (project_id, amount, paid_at, method, note, confirmed, zibal_transaction_id)
        values
          (t.source_id, t.amount_toman, now(), 'online',
           'پرداخت اینترنتی زیبال، شناسه پیگیری ' || coalesce(t.zibal_track_id::text,''),
           true, t.id);

        select coalesce(sum(amount),0)
        into v_paid
        from public.project_payments
        where project_id = t.source_id and confirmed = true;

        if v_paid >= coalesce(v_project.total_price,0) then
          perform public.redeem_project_discount(t.source_id);

          update public.client_projects
          set status = 'not_started', updated_at = now()
          where id = t.source_id and status = 'awaiting_payment';

          if found then
            insert into public.project_status_history(project_id,status,progress,note)
            values (t.source_id,'not_started',coalesce(v_project.progress,0),
                    'پرداخت پروژه با زیبال تکمیل شد؛ پروژه آماده شروع است.');
          end if;
        end if;
      end if;
    end if;

  elsif t.source_type = 'plus_purchase' and t.source_id is not null then
    select * into v_plus
    from public.plus_purchase_records
    where id = t.source_id
    for update;

    if not found then
      v_reason := 'رکورد خرید پلاس+ پیدا نشد.';
    elsif v_plus.user_id <> t.user_id then
      v_reason := 'مالک خرید پلاس+ با حساب پرداخت‌کننده مطابقت ندارد.';
    elsif v_plus.payment_provider <> 'zibal' or v_plus.payment_status <> 'pending' then
      v_reason := 'وضعیت یا روش پرداخت خرید پلاس+ تغییر کرده است.';
    elsif v_plus.amount_toman <> t.amount_toman then
      v_reason := 'مبلغ خرید پلاس+ با مبلغ تراکنش مطابقت ندارد.';
    else
      insert into public.plus_memberships
        (user_id,email,status,starts_at,ends_at,purchase_count,discount_percent,last_purchase_at,updated_at)
      values
        (v_plus.user_id,v_plus.email,'inactive',null,null,0,10,null,now())
      on conflict (user_id) do nothing;

      select * into v_membership
      from public.plus_memberships
      where user_id = v_plus.user_id
      for update;

      v_count := v_membership.purchase_count + 1;
      v_discount := case when v_count >= 3 then 18 else 10 end;
      v_current_active := v_membership.status = 'active'
        and v_membership.starts_at is not null
        and v_membership.starts_at <= now()
        and v_membership.ends_at > now();

      if v_current_active then
        v_start := v_membership.ends_at;
      else
        v_start := now();
      end if;

      v_end := v_start + interval '30 days';

      update public.plus_memberships
      set email = v_plus.email,
          status = 'active',
          starts_at = v_start,
          ends_at = v_end,
          purchase_count = v_count,
          discount_percent = v_discount,
          last_purchase_at = now(),
          updated_at = now()
      where user_id = v_plus.user_id;

      update public.plus_purchase_records
      set payment_status = 'paid',
          paid_at = now(),
          reviewed_at = now(),
          discount_percent = v_discount,
          payment_reference = 'ZIBAL:' || t.order_id
      where id = v_plus.id;
    end if;

  elsif t.source_type = 'website_care' and t.source_id is not null then
    select * into v_care
    from public.website_care_subscriptions
    where id = t.source_id
    for update;

    if not found then
      v_reason := 'درخواست مراقبت وب‌سایت پیدا نشد.';
    elsif v_care.user_id <> t.user_id then
      v_reason := 'مالک درخواست مراقبت با حساب پرداخت‌کننده مطابقت ندارد.';
    elsif v_care.payment_provider <> 'zibal' or v_care.status <> 'contacted' or v_care.payment_status <> 'unpaid' then
      v_reason := 'درخواست مراقبت هنوز برای پرداخت تأیید نشده یا قبلاً تسویه شده است.';
    elsif v_care.final_price <> t.amount_toman then
      v_reason := 'مبلغ نهایی مراقبت وب‌سایت با مبلغ تراکنش مطابقت ندارد.';
    else
      update public.website_care_subscriptions
      set payment_status = 'paid', payment_provider = 'zibal', updated_at = now()
      where id = v_care.id;
    end if;

  elsif t.source_type = 'codm_cp_order' and t.source_id is not null then
    select * into v_codm
    from public.codm_cp_orders
    where id = t.source_id
    for update;

    if not found then
      v_reason := 'سفارش CP پیدا نشد.';
    elsif v_codm.user_id <> t.user_id then
      v_reason := 'مالک سفارش CP با حساب پرداخت‌کننده مطابقت ندارد.';
    elsif v_codm.payment_provider <> 'zibal' or v_codm.payment_status <> 'pending' or v_codm.status not in ('pending','reviewing') then
      v_reason := 'وضعیت سفارش CP برای پرداخت تغییر کرده است.';
    elsif v_codm.total_price <> t.amount_toman then
      v_reason := 'مبلغ سفارش CP با مبلغ تراکنش مطابقت ندارد.';
    else
      update public.codm_cp_orders
      set payment_provider = 'zibal',
          payment_status = 'verified',
          status = 'paid',
          payment_date = now(),
          transaction_ref = coalesce(v_ref,'Zibal track ' || coalesce(t.zibal_track_id::text,'')),
          updated_at = now()
      where id = v_codm.id;
    end if;

  elsif t.source_type = 'baladi_coin_order' and t.source_id is not null then
    select * into v_coin
    from public.baladi_coin_purchase_requests
    where id = t.source_id
    for update;

    if not found then
      v_reason := 'درخواست خرید سکه بلدی پیدا نشد.';
    elsif v_coin.user_id is distinct from t.user_id then
      v_reason := 'مالک درخواست سکه با حساب پرداخت‌کننده مطابقت ندارد.';
    elsif v_coin.payment_provider <> 'zibal' or v_coin.status not in ('pending','reviewing') or v_coin.payment_status <> 'pending' then
      v_reason := 'وضعیت یا روش پرداخت درخواست سکه تغییر کرده است.';
    elsif v_coin.amount_toman <> t.amount_toman then
      v_reason := 'مبلغ خرید سکه با مبلغ تراکنش مطابقت ندارد.';
    else
      begin
        v_coin_result := public.finalize_zibal_baladi_coin_request(
          v_coin.id,
          t.id,
          coalesce(v_ref, t.zibal_track_id::text)
        );
        if coalesce((v_coin_result->>'ok')::boolean,false) is not true then
          v_reason := 'شارژ خودکار سکه‌ها تأیید نشد و نیازمند بررسی مدیریت است.';
        end if;
      exception when others then
        v_reason := 'پرداخت زیبال تأیید شد، اما شارژ سکه‌ها نیازمند بررسی مدیریت است.';
      end;
    end if;

  else
    v_reason := 'این نوع سفارش هنوز به تسویه خودکار زیبال متصل نشده است.';
  end if;

  if v_reason is not null then
    update public.zibal_payment_transactions
    set status = 'paid_review',
        zibal_status = coalesce(v_status,1),
        zibal_ref_number = v_ref,
        zibal_card_number = v_card,
        zibal_message = v_reason,
        verify_response = coalesce(p_verify_response,'{}'::jsonb),
        callback_received_at = now(),
        verified_at = now(),
        updated_at = now()
    where id = t.id;

    return jsonb_build_object('ok', true, 'review_required', true, 'transaction_id', t.id);
  end if;

  update public.zibal_payment_transactions
  set status = 'paid',
      zibal_status = coalesce(v_status,1),
      zibal_ref_number = v_ref,
      zibal_card_number = v_card,
      zibal_message = p_verify_response->>'message',
      verify_response = coalesce(p_verify_response,'{}'::jsonb),
      callback_received_at = now(),
      verified_at = now(),
      updated_at = now()
  where id = t.id;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'review_required', false,
    'transaction_id', t.id,
    'source_type', t.source_type,
    'source_id', t.source_id
  );
end;
$$;

revoke all on function public.finalize_zibal_payment(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_zibal_payment(uuid,jsonb) to service_role;


