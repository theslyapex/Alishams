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
create or replace function public.accounting_create_opening_balance(p_entry_date date,p_lines jsonb,p_created_by uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_entry_id uuid; v_entry_no bigint; v_account_id uuid; v_side text; v_amount numeric(20,2);
 v_debit numeric(20,2):=0; v_credit numeric(20,2):=0; v_count integer:=0; v_line smallint:=0;
 v_opening_account uuid; v_item jsonb;
begin
 if p_entry_date is null or p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>100 then raise exception 'تاریخ و حداقل یک مانده افتتاحیه معتبر لازم است.'; end if;
 if exists(select 1 from public.accounting_opening_balance_control where singleton=true) then raise exception 'سند افتتاحیه قبلاً ثبت شده است. اصلاح آن فقط از مسیر سند اصلاحی مجاز است.'; end if;
 select id into v_opening_account from public.accounting_accounts where code='3090' and is_active and is_postable;
 if v_opening_account is null then raise exception 'حساب موازنه افتتاحیه در سرفصل‌ها موجود نیست.'; end if;
 insert into public.accounting_journal_entries(entry_date,memo,status,source_type,created_by) values(p_entry_date,'ثبت مانده‌های افتتاحیه حساب‌ها','draft','opening_balance',p_created_by) returning id,entry_number into v_entry_id,v_entry_no;
 for v_item in select value from jsonb_array_elements(p_lines) loop
  v_account_id:=(v_item->>'account_id')::uuid; v_side:=v_item->>'side'; v_amount:=round((v_item->>'amount')::numeric,2);
  if v_side is null or v_side not in ('debit','credit') or v_amount is null or v_amount<=0 then raise exception 'سمت یا مبلغ مانده افتتاحیه معتبر نیست.'; end if;
  if not exists(select 1 from public.accounting_accounts where id=v_account_id and is_active and is_postable and code<>'3090' and account_class in ('asset','liability','equity')) then raise exception 'حساب انتخاب‌شده برای افتتاحیه قابل ثبت نیست.'; end if;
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