insert into public.accounting_accounts(code,name,account_class,normal_balance,is_cash,is_system) values
 ('1400','کار در جریان ساخت / خدمات در جریان ارائه','asset','debit',false,true),
 ('2040','حقوق و دستمزد پرداختنی','liability','credit',false,true)
on conflict(code) do nothing;
create or replace view public.accounting_trial_balance with (security_invoker = true) as
select a.id account_id,a.code,a.name,a.account_class,a.normal_balance,
 coalesce(sum(l.debit) filter(where e.status='posted'),0)::numeric(20,2) total_debit,
 coalesce(sum(l.credit) filter(where e.status='posted'),0)::numeric(20,2) total_credit,
 case when a.normal_balance='debit' then coalesce(sum(l.debit-l.credit) filter(where e.status='posted'),0)
 else coalesce(sum(l.credit-l.debit) filter(where e.status='posted'),0) end::numeric(20,2) balance
from public.accounting_accounts a left join public.accounting_journal_lines l on l.account_id=a.id
left join public.accounting_journal_entries e on e.id=l.entry_id where a.is_active
group by a.id,a.code,a.name,a.account_class,a.normal_balance;
create or replace function public.accounting_record_job_cost(
 p_job_order_id uuid,p_cost_type text,p_description text,p_quantity numeric,p_unit text,p_unit_cost numeric,
 p_vendor_or_person text,p_credit_account_code text,p_cost_date date,p_created_by uuid
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_job public.accounting_job_orders%rowtype; v_credit public.accounting_accounts%rowtype; v_wip public.accounting_accounts%rowtype;
 v_entry_id uuid; v_debit_line_id uuid; v_cost_id uuid; v_amount numeric(20,2); v_entry_no bigint;
begin
 if p_cost_type not in ('direct_material','direct_labor','manufacturing_overhead') then raise exception 'نوع بهایابی معتبر نیست.'; end if;
 if p_quantity <= 0 or p_unit_cost < 0 then raise exception 'مقدار یا نرخ هزینه معتبر نیست.'; end if;
 if coalesce(trim(p_description),'')='' then raise exception 'شرح هزینه الزامی است.'; end if;
 if p_credit_account_code not in ('1010','1020','2010','2040') then raise exception 'حساب بستانکار باید صندوق، بانک، پرداختنی یا حقوق پرداختنی باشد.'; end if;
 select * into v_job from public.accounting_job_orders where id=p_job_order_id for update;
 if not found or v_job.status in ('cancelled','completed') then raise exception 'سفارش کار فعال پیدا نشد.'; end if;
 select * into v_wip from public.accounting_accounts where code='1400' and is_active;
 select * into v_credit from public.accounting_accounts where code=p_credit_account_code and is_active;
 if v_wip.id is null or v_credit.id is null then raise exception 'حساب‌های لازم در سرفصل‌ها موجود نیستند.'; end if;
 v_amount:=round(p_quantity*p_unit_cost,2); if v_amount<=0 then raise exception 'مبلغ هزینه باید بیشتر از صفر باشد.'; end if;
 insert into public.accounting_journal_entries(entry_date,memo,status,source_type,source_id,created_by)
 values(coalesce(p_cost_date,current_date),'ثبت بهای سفارش کار '||v_job.job_number||' - '||left(p_description,120),'draft','job_cost',p_job_order_id,p_created_by)
 returning id,entry_number into v_entry_id,v_entry_no;
 insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit,job_order_id)
 values(v_entry_id,1,v_wip.id,p_description,v_amount,0,p_job_order_id) returning id into v_debit_line_id;
 insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit,job_order_id)
 values(v_entry_id,2,v_credit.id,p_description,0,v_amount,p_job_order_id);
 update public.accounting_journal_entries set status='posted',posted_by=p_created_by where id=v_entry_id;
 insert into public.accounting_job_cost_items(job_order_id,cost_date,cost_type,description,quantity,unit,unit_cost,vendor_or_person,source_entry_line_id,created_by)
 values(p_job_order_id,coalesce(p_cost_date,current_date),p_cost_type,p_description,p_quantity,coalesce(nullif(p_unit,''),'مورد'),p_unit_cost,coalesce(p_vendor_or_person,''),v_debit_line_id,p_created_by)
 returning id into v_cost_id;
 update public.accounting_job_orders set updated_at=now(),status=case when status='open' then 'in_progress' else status end where id=p_job_order_id;
 return jsonb_build_object('ok',true,'entry_id',v_entry_id,'entry_number',v_entry_no,'cost_id',v_cost_id,'amount',v_amount);
end $$;
revoke all on function public.accounting_record_job_cost(uuid,text,text,numeric,text,numeric,text,text,date,uuid) from public,anon,authenticated;
grant execute on function public.accounting_record_job_cost(uuid,text,text,numeric,text,numeric,text,text,date,uuid) to service_role;
