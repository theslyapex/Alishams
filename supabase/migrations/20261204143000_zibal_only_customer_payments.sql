-- Customer-facing payments are now Zibal-only.
-- Existing card-transfer and Bale rows remain intact as historical accounting records.
-- New manual-provider records and new Bale wallet invoices are rejected at database level.

create or replace function public.enforce_zibal_only_payment_provider()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' and new.payment_provider is not distinct from old.payment_provider then
    return new;
  end if;

  if lower(btrim(coalesce(new.payment_provider, ''))) <> 'zibal' then
    raise exception 'Only Zibal is accepted as a customer payment provider.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_zibal_only_plus_purchase_records on public.plus_purchase_records;
create trigger enforce_zibal_only_plus_purchase_records
before insert or update of payment_provider on public.plus_purchase_records
for each row execute function public.enforce_zibal_only_payment_provider();

drop trigger if exists enforce_zibal_only_website_care_subscriptions on public.website_care_subscriptions;
create trigger enforce_zibal_only_website_care_subscriptions
before insert or update of payment_provider on public.website_care_subscriptions
for each row execute function public.enforce_zibal_only_payment_provider();

drop trigger if exists enforce_zibal_only_codm_cp_orders on public.codm_cp_orders;
create trigger enforce_zibal_only_codm_cp_orders
before insert or update of payment_provider on public.codm_cp_orders
for each row execute function public.enforce_zibal_only_payment_provider();

drop trigger if exists enforce_zibal_only_baladi_coin_requests on public.baladi_coin_purchase_requests;
create trigger enforce_zibal_only_baladi_coin_requests
before insert or update of payment_provider on public.baladi_coin_purchase_requests
for each row execute function public.enforce_zibal_only_payment_provider();

create or replace function public.disable_bale_wallet_payment_mutations()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    raise exception 'Bale wallet payments have been disabled. Use Zibal.'
      using errcode = 'feature_not_supported';
  end if;

  if new.status is distinct from old.status
     and lower(coalesce(new.status, '')) in ('precheckout', 'paid', 'test_paid') then
    raise exception 'Bale wallet payment settlement has been disabled. Use Zibal.'
      using errcode = 'feature_not_supported';
  end if;

  return new;
end;
$$;

drop trigger if exists disable_bale_payment_intents on public.bale_payment_intents;
create trigger disable_bale_payment_intents
before insert or update of status on public.bale_payment_intents
for each row execute function public.disable_bale_wallet_payment_mutations();

drop trigger if exists disable_bale_plus_payment_intents on public.plus_payment_intents;
create trigger disable_bale_plus_payment_intents
before insert or update of status on public.plus_payment_intents
for each row execute function public.disable_bale_wallet_payment_mutations();

comment on function public.enforce_zibal_only_payment_provider() is
  'Rejects non-Zibal customer payment providers while preserving unchanged legacy records.';
comment on function public.disable_bale_wallet_payment_mutations() is
  'Prevents new Bale wallet invoices and any new Bale pre-checkout or settlement.';
