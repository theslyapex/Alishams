create or replace function public.admin_financial_summary()
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
with revenue as (
  select amount::numeric as amount_toman, coalesce(paid_at, created_at) as paid_at,
    case when zibal_transaction_id is not null then 'زیبال' when method = 'bank_transfer' then 'کارت‌به‌کارت' when method = 'cash' then 'نقدی' when method = 'online' then 'پرداخت آنلاین' else 'سایر' end as channel,
    'پرداخت پروژه'::text as source
  from public.project_payments where confirmed is true and amount > 0
  union all
  select z.amount_toman::numeric, coalesce(z.verified_at, z.created_at), 'زیبال',
    case z.source_type when 'client_project' then 'پرداخت پروژه با زیبال' when 'client_order' then 'پرداخت سفارش با زیبال' else 'پرداخت عمومی با زیبال' end
  from public.zibal_payment_transactions z
  where z.status = 'paid' and z.source_type in ('client_project','client_order','generic')
    and not exists (select 1 from public.project_payments p where p.zibal_transaction_id = z.id)
  union all
  select amount_toman::numeric, coalesce(paid_at, created_at),
    case payment_provider when 'zibal' then 'زیبال' when 'card_transfer' then 'کارت‌به‌کارت' else coalesce(payment_provider,'سایر') end,
    'اشتراک PLUS+'
  from public.plus_purchase_records where payment_status='paid' and amount_toman>0
  union all
  select amount_toman::numeric, coalesce(credited_at,verified_at,created_at), 'بازار', 'خرید بازار بلدی'
  from public.baladi_bazaar_purchases where status='credited' and coalesce(amount_toman,0)>0
  union all
  select amount_toman::numeric, coalesce(reviewed_at,created_at),
    case payment_provider when 'zibal' then 'زیبال' when 'card_transfer' then 'کارت‌به‌کارت' else coalesce(payment_provider,'سایر') end,
    case product_type when 'diamonds' then 'خرید الماس بلدی' else 'خرید سکه بلدی' end
  from public.baladi_coin_purchase_requests where payment_status='paid' and amount_toman>0
  union all
  select amount_toman::numeric, coalesce(reviewed_at,updated_at,created_at), 'کارت‌به‌کارت / دستی', 'حمایت مالی'
  from public.support_donations where status='approved' and amount_toman>0
  union all
  select final_price::numeric, coalesce(updated_at,created_at),
    case payment_provider when 'zibal' then 'زیبال' when 'card_transfer' then 'کارت‌به‌کارت' else coalesce(payment_provider,'سایر') end,
    'اشتراک پشتیبانی وب‌سایت'
  from public.website_care_subscriptions where payment_status='paid' and final_price>0
  union all
  select total_price::numeric, coalesce(payment_date,updated_at,created_at),
    case payment_provider when 'zibal' then 'زیبال' when 'cafebazaar' then 'کافه‌بازار' when 'card_transfer' then 'کارت‌به‌کارت' else coalesce(payment_provider,'سایر') end,
    'سفارش CP کالاف دیوتی'
  from public.codm_cp_orders where payment_status='verified' and total_price>0
),
month_bins as (
  select (date_trunc('month',now())-(n||' months')::interval)::date as month_start
  from generate_series(5,0,-1) as g(n)
),
monthly as (
  select b.month_start, coalesce(sum(r.amount_toman),0)::numeric as amount_toman, count(r.amount_toman)::integer as payment_count
  from month_bins b left join revenue r on date_trunc('month',r.paid_at)::date=b.month_start group by b.month_start
),
channels as (select channel,sum(amount_toman)::numeric as amount_toman,count(*)::integer as payment_count from revenue group by channel),
sources as (select source,sum(amount_toman)::numeric as amount_toman,count(*)::integer as payment_count from revenue group by source),
zibal_statuses as (select status,count(*)::integer as record_count from public.zibal_payment_transactions group by status),
pending_totals as (
  select
    (select count(*) from public.zibal_payment_transactions where status in ('created','requested','verification_pending'))
    +(select count(*) from public.plus_purchase_records where payment_status='pending' and payment_provider<>'zibal')
    +(select count(*) from public.baladi_coin_purchase_requests where payment_status='pending' and payment_provider<>'zibal')
    +(select count(*) from public.support_donations where status='pending')
    +(select count(*) from public.website_care_subscriptions where payment_status='unpaid' and payment_provider<>'zibal')
    +(select count(*) from public.baladi_bazaar_purchases where status in ('pending','verified','consuming'))
    +(select count(*) from public.codm_cp_orders where payment_status='pending' and payment_provider<>'zibal') as pending_count,
    (select count(*) from public.zibal_payment_transactions where status='paid_review')
    +(select count(*) from public.plus_purchase_records where payment_status='pending' and payment_provider='card_transfer')
    +(select count(*) from public.baladi_coin_purchase_requests where payment_status='pending' and payment_provider='card_transfer')
    +(select count(*) from public.support_donations where status='pending')
    +(select count(*) from public.website_care_subscriptions where payment_status='unpaid' and payment_provider='card_transfer') as review_count,
    (select count(*) from public.zibal_payment_transactions where status in ('failed','expired'))
    +(select count(*) from public.plus_purchase_records where payment_status='failed')
    +(select count(*) from public.baladi_coin_purchase_requests where payment_status='failed')
    +(select count(*) from public.website_care_subscriptions where payment_status='failed')
    +(select count(*) from public.baladi_bazaar_purchases where status='failed')
    +(select count(*) from public.codm_cp_orders where payment_status='failed') as failed_count
)
select jsonb_build_object(
 'summary',jsonb_build_object(
  'total_revenue',coalesce((select sum(amount_toman) from revenue),0),
  'payment_count',(select count(*) from revenue),
  'current_month',coalesce((select sum(amount_toman) from revenue where paid_at>=date_trunc('month',now())),0),
  'last_30_days',coalesce((select sum(amount_toman) from revenue where paid_at>=now()-interval '30 days'),0),
  'pending_count',pending_totals.pending_count,'review_count',pending_totals.review_count,'failed_count',pending_totals.failed_count
 ),
 'monthly',coalesce((select jsonb_agg(jsonb_build_object('month',to_char(month_start,'YYYY-MM'),'amount_toman',amount_toman,'payment_count',payment_count) order by month_start) from monthly),'[]'::jsonb),
 'channels',coalesce((select jsonb_agg(jsonb_build_object('channel',channel,'amount_toman',amount_toman,'payment_count',payment_count) order by amount_toman desc) from channels),'[]'::jsonb),
 'sources',coalesce((select jsonb_agg(jsonb_build_object('source',source,'amount_toman',amount_toman,'payment_count',payment_count) order by amount_toman desc) from sources),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(recent_rows) order by paid_at desc) from (select amount_toman,paid_at,channel,source from revenue order by paid_at desc limit 50) recent_rows),'[]'::jsonb),
 'zibal_statuses',coalesce((select jsonb_object_agg(status,record_count) from zibal_statuses),'{}'::jsonb),
 'generated_at',now()
)
from pending_totals;
$$;
revoke all on function public.admin_financial_summary() from public,anon,authenticated;
grant execute on function public.admin_financial_summary() to service_role;
