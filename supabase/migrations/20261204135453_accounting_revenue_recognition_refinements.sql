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
 select 'baladi_bazaar_purchases:'||p.id::text,'baladi_bazaar_purchases',p.id,coalesce(p.credited_at,p.consumed_at,p.verified_at,p.created_at)::date,'','فروش اعتبار بازی بلدی، محصول '||p.product_id,p.amount_toman,coalesce(p.price_source,'cafebazaar'),coalesce(p.order_id,''),p.status,'4010'
 from public.baladi_bazaar_purchases p where p.status in ('consumed','credited') and p.amount_toman>0
 union all
 select 'baladi_coin_purchase_requests:'||p.id::text,'baladi_coin_purchase_requests',p.id,coalesce(p.reviewed_at,p.created_at)::date,p.full_name,'فروش اعتبار بازی بلدی، درخواست '||p.request_code,p.amount_toman,p.payment_provider,coalesce(p.transaction_reference,''),'paid','4010'
 from public.baladi_coin_purchase_requests p where p.payment_status='paid' and p.status='approved' and p.amount_toman>0
 union all
 select 'website_care_subscriptions:'||p.id::text,'website_care_subscriptions',p.id,coalesce(p.starts_at,p.created_at)::date,p.full_name,'اشتراک نگهداری وب‌سایت، طرح '||p.plan_name,p.final_price,p.payment_provider,'','paid','2030'
 from public.website_care_subscriptions p where p.payment_status='paid' and p.final_price>0
 union all
 select 'codm_cp_orders:'||p.id::text,'codm_cp_orders',p.id,coalesce(p.payment_date,p.created_at)::date,p.customer_name,'سفارش CP کالاف دیوتی، بسته '||p.package_cp::text,p.total_price,p.payment_provider,coalesce(p.transaction_ref,''),'verified',case when p.status='completed' then '4010' else '2030' end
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