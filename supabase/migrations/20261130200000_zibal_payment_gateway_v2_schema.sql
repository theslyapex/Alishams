-- Zibal gateway v2: additive schema support for independent payment references.
-- Existing Bale and card-transfer records remain intact.

alter table public.project_payments
  add column if not exists zibal_transaction_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'project_payments_zibal_transaction_id_fkey'
      and conrelid = 'public.project_payments'::regclass
  ) then
    alter table public.project_payments
      add constraint project_payments_zibal_transaction_id_fkey
      foreign key (zibal_transaction_id)
      references public.zibal_payment_transactions(id)
      on delete restrict;
  end if;
end
$$;

create unique index if not exists project_payments_zibal_transaction_uidx
  on public.project_payments (zibal_transaction_id)
  where zibal_transaction_id is not null;

alter table public.baladi_coin_purchase_requests
  add column if not exists payment_provider text not null default 'card_transfer';

alter table public.baladi_coin_purchase_requests
  alter column receipt_path drop not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'baladi_coin_purchase_requests_payment_provider_check'
      and conrelid = 'public.baladi_coin_purchase_requests'::regclass
  ) then
    alter table public.baladi_coin_purchase_requests
      add constraint baladi_coin_purchase_requests_payment_provider_check
      check (payment_provider in ('card_transfer','zibal'));
  end if;
end
$$;

alter table public.zibal_payment_transactions
  drop constraint if exists zibal_payment_transactions_status_check;

alter table public.zibal_payment_transactions
  add constraint zibal_payment_transactions_status_check
  check (status in (
    'created',
    'requested',
    'paid',
    'paid_review',
    'failed',
    'expired',
    'verification_pending',
    'sandbox_paid'
  ));

create index if not exists zibal_payment_transactions_review_idx
  on public.zibal_payment_transactions (status, updated_at desc)
  where status = 'paid_review';

comment on column public.project_payments.zibal_transaction_id is
  'Independent reference to a verified Zibal transaction. Bale payment_intent_id remains reserved for Bale.';

comment on column public.baladi_coin_purchase_requests.payment_provider is
  'Payment channel for the coin purchase request: card_transfer or zibal.';
