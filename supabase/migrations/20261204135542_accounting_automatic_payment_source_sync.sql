create or replace function public.accounting_payment_source_auto_sync()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v jsonb:=to_jsonb(new); v_id uuid; v_status text; v_payment_status text; v_qualifies boolean:=false; v_reversed boolean:=false;
begin
 v_id:=(v->>'id')::uuid; v_status:=coalesce(v->>'status',''); v_payment_status:=coalesce(v->>'payment_status','');
 if tg_table_name='project_payments' then v_qualifies:=coalesce((v->>'confirmed')::boolean,false); v_reversed:=not v_qualifies;
 elsif tg_table_name='plus_purchase_records' then v_qualifies:=v_payment_status='paid'; v_reversed:=v_payment_status in ('failed','cancelled');
 elsif tg_table_name='baladi_bazaar_purchases' then v_qualifies:=v_status in ('consumed','credited'); v_reversed:=v_status='failed';
 elsif tg_table_name='baladi_coin_purchase_requests' then v_qualifies:=v_payment_status='paid' and v_status='approved'; v_reversed:=v_payment_status='failed' or v_status='rejected';
 elsif tg_table_name='website_care_subscriptions' then v_qualifies:=v_payment_status='paid'; v_reversed:=v_payment_status in ('failed','refunded');
 elsif tg_table_name='codm_cp_orders' then v_qualifies:=v_payment_status='verified'; v_reversed:=v_payment_status='failed';
 elsif tg_table_name='support_donations' then v_qualifies:=v_status='approved'; v_reversed:=v_status in ('rejected','refunded');
 end if;
 if v_qualifies then perform public.accounting_sync_payment_sources();
 elsif v_reversed then update public.accounting_payment_sources set review_status='excluded',source_status='source_reversed' where source_table=tg_table_name and source_id=v_id and review_status='pending'; end if;
 return new;
end $$;
revoke all on function public.accounting_payment_source_auto_sync() from public,anon,authenticated;
drop trigger if exists accounting_sync_project_payments on public.project_payments;
create trigger accounting_sync_project_payments after insert or update of confirmed,amount,paid_at,method,project_id on public.project_payments for each row execute function public.accounting_payment_source_auto_sync();
drop trigger if exists accounting_sync_plus_purchases on public.plus_purchase_records;
create trigger accounting_sync_plus_purchases after insert or update of payment_status,amount_toman,paid_at,payment_provider on public.plus_purchase_records for each row execute function public.accounting_payment_source_auto_sync();
drop trigger if exists accounting_sync_baladi_bazaar_purchases on public.baladi_bazaar_purchases;
create trigger accounting_sync_baladi_bazaar_purchases after insert or update of status,amount_toman,credited_at,consumed_at,verified_at on public.baladi_bazaar_purchases for each row execute function public.accounting_payment_source_auto_sync();
drop trigger if exists accounting_sync_baladi_coin_requests on public.baladi_coin_purchase_requests;
create trigger accounting_sync_baladi_coin_requests after insert or update of payment_status,status,amount_toman,reviewed_at on public.baladi_coin_purchase_requests for each row execute function public.accounting_payment_source_auto_sync();
drop trigger if exists accounting_sync_website_care on public.website_care_subscriptions;
create trigger accounting_sync_website_care after insert or update of payment_status,final_price,starts_at,payment_provider on public.website_care_subscriptions for each row execute function public.accounting_payment_source_auto_sync();
drop trigger if exists accounting_sync_codm_orders on public.codm_cp_orders;
create trigger accounting_sync_codm_orders after insert or update of payment_status,status,total_price,payment_date,payment_provider on public.codm_cp_orders for each row execute function public.accounting_payment_source_auto_sync();
drop trigger if exists accounting_sync_support_donations on public.support_donations;
create trigger accounting_sync_support_donations after insert or update of status,amount_toman,transfer_date on public.support_donations for each row execute function public.accounting_payment_source_auto_sync();