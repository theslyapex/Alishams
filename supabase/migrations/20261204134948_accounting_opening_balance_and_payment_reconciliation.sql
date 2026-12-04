alter table public.accounting_accounts add column if not exists is_postable boolean not null default true;
insert into public.accounting_accounts(code,name,account_class,normal_balance,parent_id,is_system,is_postable)
select '3090','حساب موازنه افتتاحیه','equity','credit',p.id,true,true from public.accounting_accounts p where p.code='3000'
on conflict(code) do nothing;
create table if not exists public.accounting_opening_balance_control(
 singleton boolean primary key default true check(singleton),
 entry_id uuid not null unique references public.accounting_journal_entries(id) on delete restrict,
 effective_date date not null, created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.accounting_payment_sources(
 source_key text primary key, source_table text not null, source_id uuid not null, source_date date not null,
 customer_label text not null default '', description text not null, amount_toman numeric(20,2) not null check(amount_toman>0),
 payment_method text not null default '', reference text not null default '', source_status text not null,
 review_status text not null default 'pending' check(review_status in ('pending','posted','excluded')),
 proposed_credit_account_code text not null default '', journal_entry_id uuid references public.accounting_journal_entries(id) on delete restrict,
 imported_at timestamptz not null default now(), posted_at timestamptz, created_by uuid, unique(source_table,source_id)
);
alter table public.accounting_opening_balance_control enable row level security;
alter table public.accounting_payment_sources enable row level security;
revoke all on public.accounting_opening_balance_control,public.accounting_payment_sources from anon,authenticated;
grant all on public.accounting_opening_balance_control,public.accounting_payment_sources to service_role;
create or replace function public.accounting_create_opening_balance(p_entry_date date,p_lines jsonb,p_created_by uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_entry_id uuid; v_entry_no bigint; v_account_id uuid; v_side text; v_amount numeric(20,2);
 v_debit numeric(20,2):=0; v_credit numeric(20,2):=0; v_count integer:=0; v_line smallint:=0;
 v_opening_account uuid; v_item jsonb;
begin
 if p_entry_date is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>100 then raise exception 'تاریخ و حداقل یک مانده افتتاحیه معتبر لازم است.'; end if;
 if exists(select 1 from public.accounting_opening_balance_control where singleton=true) then raise exception 'سند افتتاحیه قبلاً ثبت شده است. اصلاح آن فقط از مسیر سند اصلاحی مجاز است.'; end if;
 select id into v_opening_account from public.accounting_accounts where code='3090' and is_active and is_postable;
 if v_opening_account is null then raise exception 'حساب موازنه افتتاحیه در سرفصل‌ها موجود نیست.'; end if;
 insert into public.accounting_journal_entries(entry_date,memo,status,source_type,created_by) values(p_entry_date,'ثبت مانده‌های افتتاحیه حساب‌ها','draft','opening_balance',p_created_by) returning id,entry_number into v_entry_id,v_entry_no;
 for v_item in select value from jsonb_array_elements(p_lines) loop
  v_account_id:=(v_item->>'account_id')::uuid; v_side:=v_item->>'side'; v_amount:=round((v_item->>'amount')::numeric,2);
  if v_side not in ('debit','credit') or v_amount<=0 then raise exception 'سمت یا مبلغ مانده افتتاحیه معتبر نیست.'; end if;
  if not exists(select 1 from public.accounting_accounts where id=v_account_id and is_active and is_postable and code<>'3090') then raise exception 'حساب انتخاب‌شده قابل ثبت نیست.'; end if;
  v_line:=v_line+1;
  if v_side='debit' then v_debit:=v_debit+v_amount; insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit) values(v_entry_id,v_line,v_account_id,'مانده افتتاحیه',v_amount,0);
  else v_credit:=v_credit+v_amount; insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit) values(v_entry_id,v_line,v_account_id,'مانده افتتاحیه',0,v_amount); end if;
  v_count:=v_count+1;
 end loop;
 if v_count=0 or (v_debit=0 and v_credit=0) then raise exception 'مانده افتتاحیه نمی‌تواند صفر باشد.'; end if;
 if v_debit>v_credit then insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit) values(v_entry_id,v_line+1,v_opening_account,'موازنه مانده افتتاحیه',0,v_debit-v_credit);
 elsif v_credit>v_debit then insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit) values(v_entry_id,v_line+1,v_opening_account,'موازنه مانده افتتاحیه',v_credit-v_debit,0); end if;
 update public.accounting_journal_entries set status='posted',posted_by=p_created_by where id=v_entry_id;
 insert into public.accounting_opening_balance_control(singleton,entry_id,effective_date,created_by) values(true,v_entry_id,p_entry_date,p_created_by);
 return jsonb_build_object('ok',true,'entry_id',v_entry_id,'entry_number',v_entry_no,'debit',v_debit,'credit',v_credit,'opening_equity_adjustment',abs(v_debit-v_credit));
end $$;
revoke all on function public.accounting_create_opening_balance(date,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.accounting_create_opening_balance(date,jsonb,uuid) to service_role;
create or replace function public.accounting_sync_payment_sources()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_inserted integer;
begin
 insert into public.accounting_payment_sources(source_key,source_table,source_id,source_date,customer_label,description,amount_toman,payment_method,reference,source_status,proposed_credit_account_code)
 select 'project_payments:'||p.id::text,'project_payments',p.id,p.paid_at::date,coalesce(cp.client_name,''),'دریافت بابت پروژه: '||coalesce(cp.title,'پروژه')||case when p.note<>'' then ' - '||left(p.note,180) else '' end,p.amount,p.method,coalesce(p.zibal_transaction_id::text,p.payment_intent_id::text,''),'confirmed',case when cp.status='completed' then '4010' else '2030' end
 from public.project_payments p join public.client_projects cp on cp.id=p.project_id where p.confirmed=true and p.amount>0
 union all
 select 'plus_purchase_records:'||p.id::text,'plus_purchase_records',p.id,coalesce(p.paid_at,p.created_at)::date,p.email,'دریافت بابت اشتراک Alishams PLUS+',p.amount_toman,p.payment_provider,coalesce(p.payment_reference,''),'paid','2030'
 from public.plus_purchase_records p where p.payment_status='paid' and p.amount_toman>0
 union all
 select 'baladi_bazaar_purchases:'||p.id::text,'baladi_bazaar_purchases',p.id,coalesce(p.verified_at,p.credited_at,p.created_at)::date,'','فروش اعتبار بازی بلدی، محصول '||p.product_id,p.amount_toman,coalesce(p.price_source,'cafebazaar'),coalesce(p.order_id,''),p.status,'4010'
 from public.baladi_bazaar_purchases p where p.status in ('verified','consuming','consumed','credited') and p.amount_toman>0
 union all
 select 'baladi_coin_purchase_requests:'||p.id::text,'baladi_coin_purchase_requests',p.id,coalesce(p.reviewed_at,p.created_at)::date,p.full_name,'فروش اعتبار بازی بلدی، درخواست '||p.request_code,p.amount_toman,p.payment_provider,coalesce(p.transaction_reference,''),'paid','4010'
 from public.baladi_coin_purchase_requests p where p.payment_status='paid' and p.status='approved' and p.amount_toman>0
 union all
 select 'website_care_subscriptions:'||p.id::text,'website_care_subscriptions',p.id,coalesce(p.starts_at,p.created_at)::date,p.full_name,'اشتراک نگهداری وب‌سایت، طرح '||p.plan_name,p.final_price,p.payment_provider,'','paid','2030'
 from public.website_care_subscriptions p where p.payment_status='paid' and p.final_price>0
 union all
 select 'codm_cp_orders:'||p.id::text,'codm_cp_orders',p.id,coalesce(p.payment_date,p.created_at)::date,p.customer_name,'سفارش CP کالاف دیوتی، بسته '||p.package_cp::text,p.total_price,p.payment_provider,coalesce(p.transaction_ref,''),'verified','4010'
 from public.codm_cp_orders p where p.payment_status='verified' and p.total_price>0
 union all
 select 'support_donations:'||p.id::text,'support_donations',p.id,coalesce(p.transfer_date,p.created_at::date),coalesce(p.sender_name,''),'حمایت مالی از استودیو',p.amount_toman,'card_transfer',coalesce(p.transaction_reference,''),'approved','4020'
 from public.support_donations p where p.status='approved' and p.amount_toman>0
 on conflict(source_key) do nothing;
 get diagnostics v_inserted=row_count;
 return jsonb_build_object('ok',true,'imported',v_inserted);
end $$;
revoke all on function public.accounting_sync_payment_sources() from public,anon,authenticated;
grant execute on function public.accounting_sync_payment_sources() to service_role;
create or replace function public.accounting_post_payment_source(p_source_key text,p_cash_account_code text,p_credit_account_code text,p_created_by uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_source public.accounting_payment_sources%rowtype; v_cash public.accounting_accounts%rowtype; v_credit public.accounting_accounts%rowtype; v_entry_id uuid; v_entry_no bigint;
begin
 select * into v_source from public.accounting_payment_sources where source_key=p_source_key for update;
 if not found or v_source.review_status<>'pending' then raise exception 'دریافت برای ثبت وجود ندارد یا قبلاً تعیین تکلیف شده است.'; end if;
 select * into v_cash from public.accounting_accounts where code=p_cash_account_code and is_active and is_postable and is_cash;
 select * into v_credit from public.accounting_accounts where code=p_credit_account_code and is_active and is_postable;
 if v_cash.id is null then raise exception 'حساب وجه نقد/بانک معتبر انتخاب نشده است.'; end if;
 if v_credit.id is null or v_credit.account_class not in ('revenue','liability','equity') then raise exception 'حساب طرف بستانکار باید درآمد، بدهی یا حقوق مالکانه باشد.'; end if;
 insert into public.accounting_journal_entries(entry_date,memo,status,source_type,source_id,created_by) values(v_source.source_date,'ثبت دریافت '||v_source.description,'draft',v_source.source_table,v_source.source_id,p_created_by) returning id,entry_number into v_entry_id,v_entry_no;
 insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit) values(v_entry_id,1,v_cash.id,'وصول وجه بابت '||v_source.description,v_source.amount_toman,0);
 insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit) values(v_entry_id,2,v_credit.id,'طرف بستانکار دریافت '||v_source.description,0,v_source.amount_toman);
 update public.accounting_journal_entries set status='posted',posted_by=p_created_by where id=v_entry_id;
 update public.accounting_payment_sources set review_status='posted',journal_entry_id=v_entry_id,posted_at=now(),created_by=p_created_by where source_key=p_source_key;
 return jsonb_build_object('ok',true,'entry_id',v_entry_id,'entry_number',v_entry_no,'amount_toman',v_source.amount_toman);
end $$;
revoke all on function public.accounting_post_payment_source(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.accounting_post_payment_source(text,text,text,uuid) to service_role;