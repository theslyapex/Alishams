create sequence if not exists public.accounting_entry_number_seq start 1001;
create sequence if not exists public.accounting_job_number_seq start 1001;
create table if not exists public.accounting_accounts (
 id uuid primary key default gen_random_uuid(), code text not null unique, name text not null,
 account_class text not null check (account_class in ('asset','liability','equity','revenue','cogs','expense')),
 normal_balance text not null check (normal_balance in ('debit','credit')),
 parent_id uuid references public.accounting_accounts(id), is_cash boolean not null default false,
 is_active boolean not null default true, is_system boolean not null default false, created_at timestamptz not null default now(),
 check (code ~ '^[0-9]{4,8}$')
);
create table if not exists public.accounting_fiscal_periods (
 id uuid primary key default gen_random_uuid(), name text not null, starts_on date not null, ends_on date not null,
 status text not null default 'open' check (status in ('open','closed')), created_at timestamptz not null default now(),
 closed_at timestamptz, check (ends_on >= starts_on), unique(starts_on, ends_on)
);
create table if not exists public.accounting_journal_entries (
 id uuid primary key default gen_random_uuid(), entry_number bigint not null unique default nextval('public.accounting_entry_number_seq'),
 entry_date date not null default current_date, memo text not null, status text not null default 'draft' check (status in ('draft','posted','reversed')),
 source_type text, source_id uuid, reversal_of uuid references public.accounting_journal_entries(id), created_by uuid,
 created_at timestamptz not null default now(), posted_at timestamptz, posted_by uuid,
 constraint accounting_journal_reversal_unique unique(reversal_of)
);
create table if not exists public.accounting_journal_lines (
 id uuid primary key default gen_random_uuid(), entry_id uuid not null references public.accounting_journal_entries(id) on delete restrict,
 line_number smallint not null, account_id uuid not null references public.accounting_accounts(id) on delete restrict,
 description text not null default '', debit numeric(20,2) not null default 0 check (debit >= 0),
 credit numeric(20,2) not null default 0 check (credit >= 0), job_order_id uuid, created_at timestamptz not null default now(),
 unique(entry_id,line_number), check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);
create table if not exists public.accounting_job_orders (
 id uuid primary key default gen_random_uuid(), job_number bigint not null unique default nextval('public.accounting_job_number_seq'),
 title text not null, customer_name text not null default '', customer_email text not null default '', service_type text not null default '',
 source_order_id uuid references public.client_orders(id) on delete set null,
 source_project_id uuid references public.client_projects(id) on delete set null,
 contract_amount numeric(20,2) not null default 0 check (contract_amount >= 0),
 estimated_material numeric(20,2) not null default 0 check (estimated_material >= 0),
 estimated_labor numeric(20,2) not null default 0 check (estimated_labor >= 0),
 estimated_overhead numeric(20,2) not null default 0 check (estimated_overhead >= 0),
 status text not null default 'open' check (status in ('open','in_progress','completed','cancelled')),
 opened_on date not null default current_date, completed_on date, notes text not null default '', created_by uuid,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (source_order_id is not null or source_project_id is not null or title <> '')
);
create unique index if not exists accounting_job_source_order_uidx on public.accounting_job_orders(source_order_id) where source_order_id is not null;
create unique index if not exists accounting_job_source_project_uidx on public.accounting_job_orders(source_project_id) where source_project_id is not null;
alter table public.accounting_journal_lines add constraint accounting_journal_lines_job_order_fk foreign key (job_order_id) references public.accounting_job_orders(id) on delete set null;
create table if not exists public.accounting_job_cost_items (
 id uuid primary key default gen_random_uuid(), job_order_id uuid not null references public.accounting_job_orders(id) on delete restrict,
 cost_date date not null default current_date, cost_type text not null check (cost_type in ('direct_material','direct_labor','manufacturing_overhead')),
 description text not null, quantity numeric(18,4) not null default 1 check (quantity > 0), unit text not null default 'مورد',
 unit_cost numeric(20,2) not null default 0 check (unit_cost >= 0),
 amount numeric(20,2) generated always as (round(quantity * unit_cost,2)) stored,
 vendor_or_person text not null default '', source_entry_line_id uuid references public.accounting_journal_lines(id) on delete set null,
 notes text not null default '', created_by uuid, created_at timestamptz not null default now()
);
create index if not exists accounting_journal_entries_date_idx on public.accounting_journal_entries(entry_date desc);
create index if not exists accounting_journal_lines_account_idx on public.accounting_journal_lines(account_id);
create index if not exists accounting_journal_lines_job_idx on public.accounting_journal_lines(job_order_id);
create index if not exists accounting_job_cost_items_job_idx on public.accounting_job_cost_items(job_order_id,cost_date desc);
create or replace function public.accounting_guard_posted_entry()
returns trigger language plpgsql set search_path = pg_catalog, public
as $$
declare v_debit numeric(20,2); v_credit numeric(20,2); v_period_closed boolean;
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
   if exists(select 1 from public.accounting_journal_entries e where e.id = coalesce(new.entry_id,old.entry_id) and e.status='posted') then
     raise exception 'اقلام سند قطعی قابل تغییر نیستند.';
   end if;
   return coalesce(new,old);
 end if;
end $$;
drop trigger if exists accounting_entry_guard on public.accounting_journal_entries;
create trigger accounting_entry_guard before update or delete on public.accounting_journal_entries for each row execute function public.accounting_guard_posted_entry();
drop trigger if exists accounting_line_guard on public.accounting_journal_lines;
create trigger accounting_line_guard before insert or update or delete on public.accounting_journal_lines for each row execute function public.accounting_guard_posted_entry();
create or replace view public.accounting_trial_balance with (security_invoker = true) as
select a.id account_id,a.code,a.name,a.account_class,a.normal_balance,
 coalesce(sum(l.debit),0)::numeric(20,2) total_debit,coalesce(sum(l.credit),0)::numeric(20,2) total_credit,
 case when a.normal_balance='debit' then coalesce(sum(l.debit-l.credit),0) else coalesce(sum(l.credit-l.debit),0) end::numeric(20,2) balance
from public.accounting_accounts a left join public.accounting_journal_lines l on l.account_id=a.id
left join public.accounting_journal_entries e on e.id=l.entry_id and e.status='posted'
where a.is_active group by a.id,a.code,a.name,a.account_class,a.normal_balance;
create or replace view public.accounting_job_cost_summary with (security_invoker = true) as
select j.id,j.job_number,j.title,j.customer_name,j.customer_email,j.service_type,j.source_order_id,j.source_project_id,j.contract_amount,j.status,j.opened_on,j.completed_on,
 j.estimated_material,j.estimated_labor,j.estimated_overhead,
 coalesce(sum(c.amount) filter(where c.cost_type='direct_material'),0)::numeric(20,2) actual_material,
 coalesce(sum(c.amount) filter(where c.cost_type='direct_labor'),0)::numeric(20,2) actual_labor,
 coalesce(sum(c.amount) filter(where c.cost_type='manufacturing_overhead'),0)::numeric(20,2) actual_overhead,
 coalesce(sum(c.amount),0)::numeric(20,2) actual_total,(j.contract_amount-coalesce(sum(c.amount),0))::numeric(20,2) gross_margin
from public.accounting_job_orders j left join public.accounting_job_cost_items c on c.job_order_id=j.id group by j.id;
create or replace view public.accounting_income_statement with (security_invoker = true) as
select a.account_class,a.code,a.name,
 case when a.account_class='revenue' then sum(l.credit-l.debit) else sum(l.debit-l.credit) end::numeric(20,2) amount
from public.accounting_accounts a join public.accounting_journal_lines l on l.account_id=a.id
join public.accounting_journal_entries e on e.id=l.entry_id and e.status='posted'
where a.account_class in ('revenue','cogs','expense') group by a.account_class,a.code,a.name;
alter table public.accounting_accounts enable row level security;
alter table public.accounting_fiscal_periods enable row level security;
alter table public.accounting_journal_entries enable row level security;
alter table public.accounting_journal_lines enable row level security;
alter table public.accounting_job_orders enable row level security;
alter table public.accounting_job_cost_items enable row level security;
revoke all on public.accounting_accounts,public.accounting_fiscal_periods,public.accounting_journal_entries,public.accounting_journal_lines,public.accounting_job_orders,public.accounting_job_cost_items from anon,authenticated;
revoke all on public.accounting_trial_balance,public.accounting_job_cost_summary,public.accounting_income_statement from anon,authenticated;
grant all on public.accounting_accounts,public.accounting_fiscal_periods,public.accounting_journal_entries,public.accounting_journal_lines,public.accounting_job_orders,public.accounting_job_cost_items to service_role;
grant select on public.accounting_trial_balance,public.accounting_job_cost_summary,public.accounting_income_statement to service_role;
grant usage,select on sequence public.accounting_entry_number_seq,public.accounting_job_number_seq to service_role;
insert into public.accounting_accounts(code,name,account_class,normal_balance,is_cash,is_system) values
 ('1000','دارایی‌ها','asset','debit',false,true),('1010','صندوق','asset','debit',true,true),('1020','بانک','asset','debit',true,true),
 ('1100','حساب‌های دریافتنی تجاری','asset','debit',false,true),('1200','پیش‌پرداخت‌ها','asset','debit',false,true),('1300','دارایی ثابت مشهود','asset','debit',false,true),('1390','استهلاک انباشته','asset','credit',false,true),
 ('2000','بدهی‌ها','liability','credit',false,true),('2010','حساب‌های پرداختنی تجاری','liability','credit',false,true),('2020','مالیات و عوارض پرداختنی','liability','credit',false,true),('2030','پیش‌دریافت از مشتریان','liability','credit',false,true),
 ('3000','حقوق مالکانه','equity','credit',false,true),('3010','سرمایه مالک','equity','credit',false,true),('3020','سود و زیان انباشته','equity','credit',false,true),
 ('4000','درآمدها','revenue','credit',false,true),('4010','درآمد ارائه خدمات','revenue','credit',false,true),('4020','سایر درآمدها','revenue','credit',false,true),
 ('5000','بهای تمام‌شده خدمات ارائه‌شده','cogs','debit',false,true),('5010','دستمزد مستقیم','cogs','debit',false,true),('5020','مواد و ملزومات مستقیم','cogs','debit',false,true),('5030','سربار ساخت/ارائه خدمات','cogs','debit',false,true),
 ('6000','هزینه‌های عملیاتی','expense','debit',false,true),('6010','حقوق و دستمزد اداری','expense','debit',false,true),('6020','تبلیغات و بازاریابی','expense','debit',false,true),('6030','اجاره و خدمات','expense','debit',false,true),('6040','هزینه استهلاک','expense','debit',false,true),('6050','نرم‌افزار و اشتراک‌ها','expense','debit',false,true),('6060','کارمزد بانکی و درگاه','expense','debit',false,true),('6090','سایر هزینه‌ها','expense','debit',false,true)
on conflict(code) do nothing;
