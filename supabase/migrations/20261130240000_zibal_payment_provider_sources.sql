-- Record the selected payment channel for care and CODM orders.
alter table public.website_care_subscriptions
  add column if not exists payment_provider text not null default 'card_transfer';

alter table public.website_care_subscriptions
  add constraint website_care_subscriptions_payment_provider_check
  check (payment_provider in ('card_transfer','zibal'));

alter table public.codm_cp_orders
  add column if not exists payment_provider text not null default 'card_transfer';

alter table public.codm_cp_orders
  add constraint codm_cp_orders_payment_provider_check
  check (payment_provider in ('card_transfer','zibal'));

-- Zibal v2 finalization: strict gateway verification and source-specific settlement.
-- A verified charge that cannot safely be attached to its source is retained as paid_review.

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
    'coin_purchase_approved'
  ]::text[]));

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
          payment_reference = coalesce(payment_reference,'ZIBAL:' || t.order_id)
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
    elsif v_coin.payment_provider <> 'zibal' or v_coin.status not in ('pending','reviewing') then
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

