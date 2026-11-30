-- Zibal payment ledger for Alishams.
-- All writes are server-side. The public website must never write payment status directly.

create table if not exists public.zibal_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  user_email text not null,
  source_type text not null check (source_type in ('client_project','client_order','plus_purchase','website_care','codm_cp_order','baladi_coin_order','generic')),
  source_id uuid,
  order_id text not null unique,
  amount_toman bigint not null check (amount_toman > 0),
  amount_rial bigint not null check (amount_rial = amount_toman * 10),
  status text not null default 'created' check (status in ('created','requested','paid','failed','expired','verification_pending')),
  zibal_track_id bigint unique,
  zibal_status integer,
  zibal_ref_number text,
  zibal_card_number text,
  zibal_message text,
  request_response jsonb not null default '{}'::jsonb,
  verify_response jsonb not null default '{}'::jsonb,
  callback_payload jsonb not null default '{}'::jsonb,
  callback_received_at timestamptz,
  verified_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists zibal_payment_transactions_user_created_idx
  on public.zibal_payment_transactions (user_id, created_at desc);
create index if not exists zibal_payment_transactions_source_idx
  on public.zibal_payment_transactions (source_type, source_id, created_at desc);
create index if not exists zibal_payment_transactions_status_expiry_idx
  on public.zibal_payment_transactions (status, expires_at);

alter table public.zibal_payment_transactions enable row level security;
revoke all on table public.zibal_payment_transactions from anon, authenticated;
grant all on table public.zibal_payment_transactions to service_role;

create unique index if not exists project_payments_payment_intent_uidx
  on public.project_payments (payment_intent_id)
  where payment_intent_id is not null;

create unique index if not exists zibal_payment_one_open_per_source_uidx
  on public.zibal_payment_transactions (source_type, source_id)
  where source_id is not null and status in ('created','requested','verification_pending');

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
      verified_at = now(), updated_at = now()
  where id = t.id;

  return jsonb_build_object('ok', true, 'duplicate', false, 'transaction_id', t.id, 'project_id', t.source_id);
end;
$$;

revoke all on function public.finalize_zibal_payment(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_zibal_payment(uuid,jsonb) to service_role;
