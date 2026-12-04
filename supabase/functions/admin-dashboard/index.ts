import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const ORIGINS = new Set(["https://alishams.ir", "https://www.alishams.ir"]);
const OWNER = "theslyapex@gmail.com";
const ADMIN_ID = "20e3df23-9f5a-4d88-8adc-093f75feb5df";
const headers = (origin: string) => ({
  "Access-Control-Allow-Origin": ORIGINS.has(origin) ? origin : "https://alishams.ir",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
});
const response = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), { status, headers: headers(origin) });
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405, origin);
  if (!ORIGINS.has(origin)) return response({ error: "Origin not allowed" }, 403, origin);
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!token || !url || !anon || !service) return response({ error: "نشست مدیر معتبر نیست؛ دوباره وارد شو." }, 401, origin);
    const auth = createClient(url, anon, { auth: { persistSession: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || authData.user?.id !== ADMIN_ID || authData.user?.email?.toLowerCase() !== OWNER)
      return response({ error: "دسترسی فقط برای حساب مدیر مجاز است." }, 403, origin);
    const { data: claimsData, error: claimsError } = await auth.auth.getClaims(token);
    if (claimsError || claimsData?.claims?.aal !== "aal2") return response({ error: "برای عملیات مدیریتی، تأیید دومرحله‌ای لازم است." }, 403, origin);
    const db = createClient(url, service, { auth: { persistSession: false } });
    const audit = async (actionKey: string, entityId: string, summary: string, beforeData: unknown = null, afterData: unknown = null) => {
      const { error } = await db.from("admin_audit_logs").insert({ actor_user_id: authData.user!.id, actor_email: authData.user!.email || OWNER, action_key: actionKey, entity_type: "user_account", entity_id: entityId, summary, before_data: beforeData, after_data: afterData, metadata: { source: "admin-dashboard", auth_level: "aal2" } });
      if (error) throw error;
    };
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    if (action === "accounting_get") {
      const [accountsR, trialR, incomeR, journalsR, jobsR, costsR, periodsR, ordersR, projectsR, openingR, paymentSourcesR] = await Promise.all([
        db.from("accounting_accounts").select("*").order("code"),
        db.from("accounting_trial_balance").select("*").order("code"),
        db.from("accounting_income_statement").select("*").order("code"),
        db.from("accounting_journal_entries").select("id,entry_number,entry_date,memo,status,source_type,source_id,created_at,posted_at,accounting_journal_lines(id,line_number,description,debit,credit,job_order_id,account:accounting_accounts(code,name))").order("entry_date",{ascending:false}).limit(300),
        db.from("accounting_job_cost_summary").select("*").order("opened_on",{ascending:false}).limit(300),
        db.from("accounting_job_cost_items").select("id,job_order_id,cost_date,cost_type,description,quantity,unit,unit_cost,amount,vendor_or_person,source_entry_line_id").order("cost_date",{ascending:false}).limit(300),
        db.from("accounting_fiscal_periods").select("*").order("starts_on",{ascending:false}),
        db.from("client_orders").select("id,tracking_code,title,client_name,client_email,service,quoted_price,payable_amount,status").order("created_at",{ascending:false}).limit(300),
        db.from("client_projects").select("id,tracking_code,title,client_name,client_email,service,total_price,status").order("created_at",{ascending:false}).limit(300),
        db.from("accounting_opening_balance_control").select("entry_id,effective_date,created_at").eq("singleton",true).maybeSingle(),
        db.from("accounting_payment_sources").select("*").order("source_date",{ascending:false}).limit(1000)
      ]);
      for (const result of [accountsR,trialR,incomeR,journalsR,jobsR,costsR,periodsR,ordersR,projectsR,openingR,paymentSourcesR]) if (result.error) throw result.error;
      const sum = (rows:any[], cls:string) => rows.filter((x:any)=>x.account_class===cls).reduce((n:number,x:any)=>n+(cls==="asset" ? Number(x.total_debit||0)-Number(x.total_credit||0) : Number(x.total_credit||0)-Number(x.total_debit||0)),0);
      const revenue = incomeR.data.filter((x:any)=>x.account_class==="revenue").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
      const cogs = incomeR.data.filter((x:any)=>x.account_class==="cogs").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
      const expenses = incomeR.data.filter((x:any)=>x.account_class==="expense").reduce((n:number,x:any)=>n+Number(x.amount||0),0);
      const assets = sum(trialR.data,"asset"), liabilities = sum(trialR.data,"liability"), equity = sum(trialR.data,"equity");
      return response({ok:true,accounts:accountsR.data||[],trial_balance:trialR.data||[],income_statement:incomeR.data||[],journals:journalsR.data||[],jobs:jobsR.data||[],cost_items:costsR.data||[],periods:periodsR.data||[],orders:ordersR.data||[],projects:projectsR.data||[],opening_balance:openingR.data||null,payment_sources:paymentSourcesR.data||[],statements:{assets,liabilities,equity,current_earnings:revenue-cogs-expenses,revenues:revenue,cogs,expenses,trial_debit:(trialR.data||[]).reduce((n:number,x:any)=>n+Number(x.total_debit||0),0),trial_credit:(trialR.data||[]).reduce((n:number,x:any)=>n+Number(x.total_credit||0),0)},generated_at:new Date().toISOString()},200,origin);
    }
    if (action === "accounting_create_opening_balance") {
      const entryDate=String(body.entry_date||"").slice(0,10);
      const lines=Array.isArray(body.lines)?body.lines:[];
      if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(entryDate)||!lines.length||lines.length>100) return response({error:"تاریخ و حداقل یک مانده افتتاحیه لازم است."},400,origin);
      const normalized=lines.map((x:any)=>({account_id:String(x.account_id||""),side:String(x.side||""),amount:Number(x.amount||0)}));
      if(normalized.some((x:any)=>!x.account_id||!["debit","credit"].includes(x.side)||!Number.isFinite(x.amount)||x.amount<=0)) return response({error:"مانده افتتاحیه شامل حساب، سمت و مبلغ معتبر نیست."},400,origin);
      const {data,error}=await db.rpc("accounting_create_opening_balance",{p_entry_date:entryDate,p_lines:normalized,p_created_by:authData.user!.id});
      if(error) return response({error:String(error.message||"ثبت افتتاحیه انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.opening_balance_created",entity_type:"accounting_journal_entry",entity_id:data.entry_id,summary:"ثبت مانده افتتاحیه حساب‌ها، سند "+data.entry_number,after_data:data,metadata:{auth_level:"aal2"}});
      return response({ok:true,result:data},200,origin);
    }
    if (action === "accounting_sync_payments") {
      const {data,error}=await db.rpc("accounting_sync_payment_sources");
      if(error) return response({error:String(error.message||"همگام‌سازی دریافت‌ها انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.payment_sources_synced",entity_type:"accounting_payment_source",summary:"همگام‌سازی اسناد دریافت تأییدشده با دفتر حسابداری",after_data:data,metadata:{auth_level:"aal2"}});
      return response({ok:true,result:data},200,origin);
    }
    if (action === "accounting_post_payment_source") {
      const sourceKey=String(body.source_key||"").slice(0,180);
      const cashCode=String(body.cash_account_code||"1020");
      const creditCode=String(body.credit_account_code||"");
      if(!sourceKey||!creditCode) return response({error:"منبع دریافت و حساب‌های ثبت لازم هستند."},400,origin);
      const {data,error}=await db.rpc("accounting_post_payment_source",{p_source_key:sourceKey,p_cash_account_code:cashCode,p_credit_account_code:creditCode,p_created_by:authData.user!.id});
      if(error) return response({error:String(error.message||"ثبت دریافت در دفتر کل انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.payment_source_posted",entity_type:"accounting_journal_entry",entity_id:data.entry_id,summary:"ثبت دریافت تأییدشده در سند حسابداری شماره "+data.entry_number,after_data:data,metadata:{auth_level:"aal2"}});
      return response({ok:true,result:data},200,origin);
    }
    if (action === "accounting_exclude_payment_source") {
      const sourceKey=String(body.source_key||"").slice(0,180);
      if(!sourceKey) return response({error:"شناسه منبع دریافت معتبر نیست."},400,origin);
      const {data,error}=await db.from("accounting_payment_sources").update({review_status:"excluded",created_by:authData.user!.id}).eq("source_key",sourceKey).eq("review_status","pending").select("source_key").single();
      if(error) return response({error:String(error.message||"تعیین تکلیف دریافت انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.payment_source_excluded",entity_type:"accounting_payment_source",entity_id:sourceKey,summary:"خارج‌کردن دریافت از چرخه ثبت حسابداری",metadata:{auth_level:"aal2"}});
      return response({ok:true,result:data},200,origin);
    }
    if (action === "accounting_create_entry") {
      const memo=String(body.memo||"").trim().slice(0,500), entryDate=String(body.entry_date||"").slice(0,10), lines=Array.isArray(body.lines)?body.lines:[];
      if (!memo || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(entryDate) || lines.length<2 || lines.length>100) return response({error:"تاریخ، شرح و حداقل دو قلم سند الزامی است."},400,origin);
      const normalized=lines.map((x:any)=>({account_id:String(x.account_id||""),description:String(x.description||"").slice(0,500),debit:Number(x.debit||0),credit:Number(x.credit||0),job_order_id:x.job_order_id||null}));
      if (normalized.some((x:any)=>!x.account_id || !Number.isFinite(x.debit)||!Number.isFinite(x.credit)||x.debit<0||x.credit<0||((x.debit>0)===(x.credit>0)))) return response({error:"هر قلم باید فقط یکی از ستون‌های بدهکار یا بستانکار را با مبلغ مثبت داشته باشد."},400,origin);
      const debit=normalized.reduce((n:number,x:any)=>n+x.debit,0),credit=normalized.reduce((n:number,x:any)=>n+x.credit,0);
      if (debit<=0 || Math.abs(debit-credit)>0.005) return response({error:"سند تراز نیست؛ جمع بدهکار و بستانکار باید برابر باشد."},400,origin);
      const {data:entry,error:entryError}=await db.from("accounting_journal_entries").insert({entry_date:entryDate,memo,status:"draft",source_type:"manual",created_by:authData.user!.id}).select("id,entry_number").single();
      if(entryError) return response({error:String(entryError.message||"ایجاد سند انجام نشد.")},422,origin);
      const {error:linesError}=await db.from("accounting_journal_lines").insert(normalized.map((x:any,i:number)=>({...x,entry_id:entry.id,line_number:i+1})));
      if(linesError){await db.from("accounting_journal_entries").delete().eq("id",entry.id);return response({error:String(linesError.message||"ثبت آرتیکل‌های سند انجام نشد.")},422,origin);}
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.entry_created",entity_type:"accounting_journal_entry",entity_id:entry.id,summary:"ایجاد سند حسابداری پیش‌نویس شماره "+entry.entry_number,after_data:{debit,credit,lines:normalized.length},metadata:{auth_level:"aal2"}});
      return response({ok:true,entry},200,origin);
    }
    if (action === "accounting_post_entry") {
      const entryId=String(body.entry_id||"");
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entryId)) return response({error:"شناسه سند معتبر نیست."},400,origin);
      const {data:entry,error}=await db.from("accounting_journal_entries").update({status:"posted",posted_by:authData.user!.id}).eq("id",entryId).eq("status","draft").select("id,entry_number,status,posted_at").single();
      if(error) return response({error:String(error.message||"قطعی‌کردن سند انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.entry_posted",entity_type:"accounting_journal_entry",entity_id:entryId,summary:"قطعی‌کردن سند حسابداری شماره "+entry.entry_number,metadata:{auth_level:"aal2"}});
      return response({ok:true,entry},200,origin);
    }
    if (action === "accounting_create_job") {
      const title=String(body.title||"").trim().slice(0,180);
      if(!title) return response({error:"عنوان سفارش کار الزامی است."},400,origin);
      const row={title,customer_name:String(body.customer_name||"").slice(0,120),customer_email:String(body.customer_email||"").slice(0,254),service_type:String(body.service_type||"").slice(0,180),source_order_id:body.source_order_id||null,source_project_id:body.source_project_id||null,contract_amount:Math.max(0,Number(body.contract_amount||0)),estimated_material:Math.max(0,Number(body.estimated_material||0)),estimated_labor:Math.max(0,Number(body.estimated_labor||0)),estimated_overhead:Math.max(0,Number(body.estimated_overhead||0)),status:"open",notes:String(body.notes||"").slice(0,4000),created_by:authData.user!.id};
      if(!Number.isFinite(row.contract_amount)||!Number.isFinite(row.estimated_material)||!Number.isFinite(row.estimated_labor)||!Number.isFinite(row.estimated_overhead)) return response({error:"مبالغ برآورد معتبر نیستند."},400,origin);
      if(row.source_order_id){const {data:existing}=await db.from("accounting_job_orders").select("id,job_number").eq("source_order_id",row.source_order_id).maybeSingle();if(existing)return response({error:"برای این سفارش قبلاً برگه بهایابی ایجاد شده است.",existing},409,origin);}
      if(row.source_project_id){const {data:existing}=await db.from("accounting_job_orders").select("id,job_number").eq("source_project_id",row.source_project_id).maybeSingle();if(existing)return response({error:"برای این پروژه قبلاً برگه بهایابی ایجاد شده است.",existing},409,origin);}
      const {data:job,error}=await db.from("accounting_job_orders").insert(row).select("*").single();
      if(error) return response({error:String(error.message||"ایجاد برگه بهایابی انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.job_created",entity_type:"accounting_job_order",entity_id:job.id,summary:"ایجاد برگه بهایابی سفارش کار "+job.job_number,metadata:{auth_level:"aal2"}});
      return response({ok:true,job},200,origin);
    }
    if (action === "accounting_complete_job") {
      const jobId=String(body.job_order_id||"");
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) return response({error:"شناسه سفارش کار معتبر نیست."},400,origin);
      const {data,error}=await db.rpc("accounting_complete_job",{p_job_order_id:jobId,p_created_by:authData.user!.id});
      if(error) return response({error:String(error.message||"تکمیل سفارش کار انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.job_completed",entity_type:"accounting_job_order",entity_id:jobId,summary:"تکمیل سفارش کار و انتقال بهای تمام‌شده به حساب بهای تمام‌شده",after_data:data,metadata:{auth_level:"aal2"}});
      return response({ok:true,result:data},200,origin);
    }
    if (action === "accounting_add_cost") {
      const {data,error}=await db.rpc("accounting_record_job_cost",{p_job_order_id:body.job_order_id,p_cost_type:body.cost_type,p_description:String(body.description||"").trim(),p_quantity:Number(body.quantity||1),p_unit:String(body.unit||"مورد"),p_unit_cost:Number(body.unit_cost||0),p_vendor_or_person:String(body.vendor_or_person||""),p_credit_account_code:String(body.credit_account_code||"1020"),p_cost_date:body.cost_date||new Date().toISOString().slice(0,10),p_created_by:authData.user!.id});
      if(error) return response({error:String(error.message||"ثبت بهای سفارش کار انجام نشد.")},422,origin);
      await db.from("admin_audit_logs").insert({actor_user_id:authData.user!.id,actor_email:authData.user!.email||OWNER,action_key:"accounting.job_cost_recorded",entity_type:"accounting_job_order",entity_id:String(body.job_order_id),summary:"ثبت هزینه واقعی سفارش کار",after_data:data,metadata:{auth_level:"aal2"}});
      return response({ok:true,result:data},200,origin);
    }
    if (action === "analytics") {
      const { data, error } = await db.rpc("admin_financial_summary");
      if (error) throw error;
      return response({ ok: true, analytics: data || {} }, 200, origin);
    }
    if (action === "health") {
      const startedAt = Date.now();
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const [databaseResult, storageResult, zibalResult, auditResult] = await Promise.all([
        db.from("admin_audit_logs").select("id", { count: "exact", head: true }),
        db.storage.listBuckets(),
        db.from("zibal_payment_transactions")
          .select("id,source_type,amount_toman,status,zibal_status,created_at,verified_at,updated_at")
          .order("created_at", { ascending: false }).limit(50),
        db.from("admin_audit_logs")
          .select("id,action_key,entity_type,summary,actor_email,created_at")
          .order("created_at", { ascending: false }).limit(12)
      ]);
      const dbLatency = Date.now() - startedAt;
      const zibalRows = zibalResult.data || [];
      const recentZibal = zibalRows.filter((item: any) => new Date(item.created_at).getTime() >= Date.parse(since));
      const countByStatus = (status: string) => recentZibal.filter((item: any) => String(item.status || "").toLowerCase() === status).length;
      const zibalFailed = countByStatus("failed") + countByStatus("expired");
      const zibalPaid = countByStatus("paid");
      const zibalPending = recentZibal.filter((item: any) => ["requested", "pending", "processing"].includes(String(item.status || "").toLowerCase())).length;
      const storageBuckets = storageResult.data || [];
      const checks = {
        api_gateway: { status: "ok", label: "درگاه API", detail: "درخواست مدیریتی با موفقیت به سرویس رسید." },
        edge_function: { status: "ok", label: "Edge Function مدیر", detail: "تابع مدیریتی پاسخ معتبر صادر کرد." },
        auth: { status: "ok", label: "احراز هویت و MFA", detail: "نشست مدیر و سطح AAL2 تأیید شد." },
        database: {
          status: databaseResult.error ? "error" : "ok",
          label: "پایگاه داده",
          detail: databaseResult.error ? String(databaseResult.error.message || "خطای اتصال پایگاه داده").slice(0, 180) : "اتصال و خواندن جدول ثبت رویدادهای مدیر موفق بود.",
          latency_ms: dbLatency,
          audit_rows: databaseResult.count ?? null
        },
        storage: {
          status: storageResult.error ? "error" : "ok",
          label: "فضای ذخیره‌سازی",
          detail: storageResult.error ? String(storageResult.error.message || "خطای Storage").slice(0, 180) : "سرویس Storage پاسخ داد.",
          bucket_count: storageBuckets.length
        },
        zibal: {
          status: zibalResult.error ? "unknown" : zibalFailed ? "warning" : zibalPaid ? "ok" : recentZibal.length ? "warning" : "unknown",
          label: "سوابق درگاه زیبال",
          detail: zibalResult.error ? String(zibalResult.error.message || "دریافت سوابق پرداخت ممکن نشد.").slice(0, 180) : "این شاخص از وضعیت تراکنش‌های ثبت‌شده در سامانه محاسبه شده و آزمون مستقیم درگاه نیست.",
          recent_7d: recentZibal.length,
          paid_7d: zibalPaid,
          pending_7d: zibalPending,
          failed_7d: zibalFailed,
          latest: zibalRows[0] ? {
            source_type: zibalRows[0].source_type,
            amount_toman: zibalRows[0].amount_toman,
            status: zibalRows[0].status,
            created_at: zibalRows[0].created_at,
            verified_at: zibalRows[0].verified_at
          } : null
        }
      };
      return response({
        ok: true,
        checks,
        recent_events: auditResult.data || [],
        event_error: auditResult.error ? String(auditResult.error.message || "دریافت رویدادها ممکن نشد.").slice(0, 180) : null,
        generated_at: new Date().toISOString(),
        duration_ms: Date.now() - startedAt
      }, 200, origin);
    }
    if (action === "ban" || action === "unban" || action === "delete_user") {
      const userId = String(body.user_id || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))
        return response({ error: "شناسه حساب معتبر نیست." }, 400, origin);
      const { data: targetData, error: targetError } = await db.auth.admin.getUserById(userId);
      if (targetError || !targetData.user) return response({ error: "حساب کاربر پیدا نشد." }, 404, origin);
      if (targetData.user.email?.toLowerCase() === OWNER) return response({ error: "حساب مدیر قابل حذف یا مسدودسازی نیست." }, 403, origin);
      if (action === "delete_user") {
        const { error } = await db.auth.admin.deleteUser(userId);
        if (error) throw error;
        await audit("account.deleted", userId, "حذف حساب کاربری", { exists: true }, { exists: false });
        return response({ ok: true, message: "حساب حذف شد." }, 200, origin);
      }
      const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: action === "ban" ? "876000h" : "none" });
      if (error) throw error;
      await audit(action === "ban" ? "account.banned" : "account.unbanned", userId, action === "ban" ? "مسدودسازی حساب کاربری" : "رفع مسدودیت حساب کاربری", { banned: !!targetData.user.banned_until }, { banned: action === "ban" });
      return response({ ok: true, message: action === "ban" ? "حساب مسدود شد." : "مسدودیت برداشته شد." }, 200, origin);
    }
    if (action === "send_email") {
      const userId = String(body.user_id || "");
      const subject = String(body.subject || "").trim().slice(0, 180);
      const message = String(body.message || "").trim().slice(0, 5000);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) || !subject || !message)
        return response({ error: "حساب، موضوع و متن ایمیل لازم است." }, 400, origin);
      const { data: targetData, error: targetError } = await db.auth.admin.getUserById(userId);
      if (targetError || !targetData.user?.email) return response({ error: "ایمیل کاربر پیدا نشد." }, 404, origin);
      const resendKey = Deno.env.get("RESEND_API_KEY");
      if (!resendKey) return response({ error: "ارسال ایمیل فعال نیست: Secret با نام RESEND_API_KEY در تنظیمات Supabase تعریف نشده است." }, 503, origin);
      const mail = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": "Bearer " + resendKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Alishams Studio <info@alishams.ir>",
          reply_to: "info@alishams.ir",
          to: [targetData.user.email],
          subject,
          text: message
        })
      });
      const mailData = await mail.json().catch(() => ({}));
      if (!mail.ok) {
        console.error("Resend send failed", mail.status, mailData);
        return response({ error: "Resend ایمیل را نپذیرفت؛ وضعیت کلید و دامنه فرستنده را بررسی کن.", detail: mailData.message || mailData.error || "" }, 502, origin);
      }
      await audit("account.email_sent", userId, "ارسال ایمیل به حساب کاربری", null, { sent: true });
      return response({ ok: true, message: "ایمیل ارسال شد.", email: targetData.user.email }, 200, origin);
    }
    if (action !== "list") return response({ error: "عملیات ناشناخته است." }, 400, origin);
    const [ordersR, projectsR, requestsR, messagesR, paymentsR, eventsR] = await Promise.all([
      db.from("client_orders").select("id,tracking_code,client_name,contact_info,client_email,service,title,details,budget,status,quoted_price,eta_date,public_message,internal_notes,project_id,created_at,updated_at").order("created_at", { ascending: false }).limit(1000),
      db.from("client_projects").select("id,tracking_code,client_name,client_email,title,description,status,progress,total_price,created_at,updated_at,target_date,internal_notes").order("created_at", { ascending: false }).limit(1000),
      db.from("communication_requests").select("id,tracking_code,sender_name,sender_email,subject,category,status,created_at,updated_at").order("created_at", { ascending: false }).limit(1000),
      db.from("communication_messages").select("*").order("created_at", { ascending: false }).limit(2000),
      db.from("project_payments").select("*").order("created_at", { ascending: false }).limit(2000),
      db.from("client_order_events").select("*").order("created_at", { ascending: false }).limit(2000)
    ]);
    for (const result of [ordersR, projectsR, requestsR, messagesR, paymentsR, eventsR]) {
      if (result.error) throw result.error;
    }
    const users: Record<string, unknown>[] = [];
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
      if (error) throw error;
      users.push(...(data.users || []).map((u: any) => ({
        id: u.id, email: u.email, phone: u.phone, created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at, email_confirmed_at: u.email_confirmed_at,
        phone_confirmed_at: u.phone_confirmed_at, banned_until: u.banned_until, role: u.role,
        app_metadata: u.app_metadata, user_metadata: u.user_metadata,
        identities: (u.identities || []).map((i: any) => ({ provider: i.provider }))
      })));
      if (!data.users || data.users.length < 100) break;
    }
    return response({ ok: true, users, orders: ordersR.data || [], projects: projectsR.data || [],
      requests: requestsR.data || [], messages: messagesR.data || [], payments: paymentsR.data || [],
      orderEvents: eventsR.data || [], generated_at: new Date().toISOString() }, 200, origin);
  } catch (error) {
    console.error("admin-dashboard error", error);
    return response({ error: "دریافت اطلاعات پنل مدیریت انجام نشد. تنظیمات و دسترسی‌های Supabase را بررسی کن." }, 500, origin);
  }
});