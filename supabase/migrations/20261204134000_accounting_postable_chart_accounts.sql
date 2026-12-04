alter table public.accounting_accounts add column if not exists is_postable boolean not null default true;
update public.accounting_accounts set is_postable=false where code in ('1000','2000','3000','4000','5000','6000');
update public.accounting_accounts child set parent_id=parent.id from public.accounting_accounts parent
where parent.code=case when child.code between '1000' and '1999' then '1000'
 when child.code between '2000' and '2999' then '2000'
 when child.code between '3000' and '3999' then '3000'
 when child.code between '4000' and '4999' then '4000'
 when child.code between '5000' and '5999' then '5000'
 when child.code between '6000' and '6999' then '6000' else null end
and child.code not in ('1000','2000','3000','4000','5000','6000');
create or replace function public.accounting_guard_posted_entry()
returns trigger language plpgsql set search_path = pg_catalog, public
as $$
declare v_debit numeric(20,2); v_credit numeric(20,2); v_period_closed boolean; v_postable boolean;
begin
 if tg_table_name = 'accounting_journal_entries' then
   if tg_op = 'DELETE' and old.status = 'posted' then raise exception 'سند قطعی قابل حذف نیست؛ سند اصلاحی یا معکوس ثبت کنید.'; end if;
   if tg_op = 'UPDATE' and old.status = 'posted' then raise exception 'سند قطعی غیرقابل ویرایش است؛ سند اصلاحی یا معکوس ثبت کنید.'; end if;
   if tg_op = 'UPDATE' and new.status = 'posted' and old.status <> 'posted' then
     select coalesce(sum(debit),0),coalesce(sum(credit),0) into v_debit,v_credit from public.accounting_journal_lines where entry_id = new.id;
     if v_debit <= 0 or v_debit <> v_credit then raise exception 'سند تراز نیست؛ جمع بدهکار و بستانکار باید برابر و بیشتر از صفر باشد.'; end if;
     select exists(select 1 from public.accounting_fiscal_periods p where p.status='closed' and new.entry_date between p.starts_on and p.ends_on) into v_period_closed;
     if v_period_closed then raise exception 'دوره مالی بسته شده است و ثبت سند در آن مجاز نیست.'; end if;
     new.posted_at := now();
   end if;
   return new;
 else
   if tg_op <> 'DELETE' then
     select is_postable into v_postable from public.accounting_accounts where id=new.account_id;
     if coalesce(v_postable,false)=false then raise exception 'ثبت مستقیم روی حساب گروهی مجاز نیست؛ حساب معین یا تفصیلی انتخاب کنید.'; end if;
   end if;
   if exists(select 1 from public.accounting_journal_entries e where e.id = coalesce(new.entry_id,old.entry_id) and e.status='posted') then
     raise exception 'اقلام سند قطعی قابل تغییر نیستند.';
   end if;
   if tg_op='DELETE' then return old; else return new; end if;
 end if;
end $$;