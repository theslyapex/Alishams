create or replace function public.accounting_complete_job(p_job_order_id uuid,p_created_by uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_job public.accounting_job_orders%rowtype; v_wip public.accounting_accounts%rowtype;
 v_entry_id uuid; v_entry_no bigint; v_material numeric(20,2); v_labor numeric(20,2); v_overhead numeric(20,2); v_total numeric(20,2); v_line smallint:=0;
begin
 select * into v_job from public.accounting_job_orders where id=p_job_order_id for update;
 if not found or v_job.status not in ('open','in_progress') then raise exception 'فقط سفارش کار باز یا در حال اجرا قابل تکمیل است.'; end if;
 select * into v_wip from public.accounting_accounts where code='1400' and is_active;
 select coalesce(sum(amount) filter(where cost_type='direct_material'),0),
 coalesce(sum(amount) filter(where cost_type='direct_labor'),0),
 coalesce(sum(amount) filter(where cost_type='manufacturing_overhead'),0)
 into v_material,v_labor,v_overhead from public.accounting_job_cost_items where job_order_id=p_job_order_id;
 v_total:=v_material+v_labor+v_overhead; if v_total<=0 then raise exception 'برای این سفارش هزینه واقعی ثبت نشده است.'; end if;
 insert into public.accounting_journal_entries(entry_date,memo,status,source_type,source_id,created_by)
 values(current_date,'انتقال بهای تمام‌شده سفارش کار '||v_job.job_number||' از کار در جریان به بهای تمام‌شده','draft','job_completion',p_job_order_id,p_created_by)
 returning id,entry_number into v_entry_id,v_entry_no;
 if v_material>0 then v_line:=v_line+1; insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit,job_order_id)
 select v_entry_id,v_line,id,'مواد و ملزومات مستقیم سفارش کار '||v_job.job_number,v_material,0,p_job_order_id from public.accounting_accounts where code='5020'; end if;
 if v_labor>0 then v_line:=v_line+1; insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit,job_order_id)
 select v_entry_id,v_line,id,'دستمزد مستقیم سفارش کار '||v_job.job_number,v_labor,0,p_job_order_id from public.accounting_accounts where code='5010'; end if;
 if v_overhead>0 then v_line:=v_line+1; insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit,job_order_id)
 select v_entry_id,v_line,id,'سربار سفارش کار '||v_job.job_number,v_overhead,0,p_job_order_id from public.accounting_accounts where code='5030'; end if;
 v_line:=v_line+1;
 insert into public.accounting_journal_lines(entry_id,line_number,account_id,description,debit,credit,job_order_id)
 values(v_entry_id,v_line,v_wip.id,'خروج از کار در جریان سفارش کار '||v_job.job_number,0,v_total,p_job_order_id);
 update public.accounting_journal_entries set status='posted',posted_by=p_created_by where id=v_entry_id;
 update public.accounting_job_orders set status='completed',completed_on=current_date,updated_at=now() where id=p_job_order_id;
 return jsonb_build_object('ok',true,'entry_id',v_entry_id,'entry_number',v_entry_no,'transferred_cost',v_total);
end $$;
revoke all on function public.accounting_complete_job(uuid,uuid) from public,anon,authenticated;
grant execute on function public.accounting_complete_job(uuid,uuid) to service_role;
