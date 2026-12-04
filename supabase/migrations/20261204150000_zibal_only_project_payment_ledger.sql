-- Extend the Zibal-only policy to website-care subscriptions and project payment ledger entries.
-- Zibal callbacks create project_payments rows with a verified zibal_transaction_id.
-- Existing historical rows remain untouched.

drop trigger if exists enforce_zibal_only_website_care_subscriptions on public.website_care_subscriptions;
create trigger enforce_zibal_only_website_care_subscriptions
before insert or update of payment_provider on public.website_care_subscriptions
for each row execute function public.enforce_zibal_only_payment_provider();

create or replace function public.enforce_zibal_only_project_payment()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE'
     and new.zibal_transaction_id is not distinct from old.zibal_transaction_id
     and new.method is not distinct from old.method then
    return new;
  end if;

  if new.zibal_transaction_id is null
     or lower(btrim(coalesce(new.method, ''))) not in ('online', 'zibal') then
    raise exception 'Project payments must be settled by a verified Zibal transaction.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_zibal_only_project_payment on public.project_payments;
create trigger enforce_zibal_only_project_payment
before insert or update of method, zibal_transaction_id on public.project_payments
for each row execute function public.enforce_zibal_only_project_payment();

comment on function public.enforce_zibal_only_project_payment() is
  'Requires project payment ledger entries to reference a verified Zibal transaction.';
