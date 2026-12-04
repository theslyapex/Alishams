import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const ADMIN_ID = "20e3df23-9f5a-4d88-8adc-093f75feb5df";
const ADMIN_EMAIL = "theslyapex@gmail.com";
const ORIGINS = new Set(["https://alishams.ir","https://www.alishams.ir"]);
const PLANS = {
 basic: {name:"پایه",price:490000},
 pro: {name:"حرفه‌ای",price:990000},
 premium: {name:"ویژه",price:1990000}
} as const;
const headers = (origin:string) => ({
 "Access-Control-Allow-Origin": ORIGINS.has(origin) ? origin : "https://alishams.ir",
 "Access-Control-Allow-Headers":"authorization, apikey, content-type",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Vary":"Origin",
 "Content-Type":"application/json; charset=utf-8"
});
const reply = (data:unknown,status:number,origin:string) => new Response(JSON.stringify(data),{status,headers:headers(origin)});
const clean = (v:unknown,n:number) => String(v??"").trim().slice(0,n);
const safe = (v:unknown,n:number) => clean(v,n).replace(/[<>&]/g,c=>({"<":"‹",">":"›","&":"＆"}[c]||c));
function claims(token:string){try{return JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));}catch{return {};}}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")||"";
 if(req.method==="OPTIONS")return new Response("ok",{headers:headers(origin)});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405,origin);
 if(!ORIGINS.has(origin))return reply({error:"Origin not allowed"},403,origin);
 try{
  if(!URL||!SERVICE||!ANON)return reply({error:"سرویس فعلاً در دسترس نیست."},503,origin);
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return reply({error:"ابتدا وارد حساب کاربری شو."},401,origin);
  const auth=createClient(URL,ANON,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData,error:authError}=await auth.auth.getUser(token);
  const user=authData?.user;
  if(authError||!user?.id)return reply({error:"نشست کاربری معتبر نیست. دوباره وارد شو."},401,origin);
  const jwt=claims(token);
  const isAdmin=user.id===ADMIN_ID && String(user.email||"").toLowerCase()===ADMIN_EMAIL && jwt.aal==="aal2";
  const db=createClient(URL,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json();
  const action=clean(body.action,30);
  if(action==="submit"){
   if(!user.email_confirmed_at)return reply({error:"برای ثبت درخواست، ابتدا ایمیل حساب کاربری را تأیید کن."},403,origin);
   const fullName=clean(body.full_name,120),phone=clean(body.phone,40),website=clean(body.website_url,300),note=clean(body.customer_note,1800),planKey=clean(body.plan_key,20) as keyof typeof PLANS;
   if(!PLANS[planKey])return reply({error:"پلن انتخاب‌شده معتبر نیست."},400,origin);
   if(fullName.length<2||phone.length<7||!/^https?:\/\//i.test(website))return reply({error:"نام، شماره تماس و نشانی کامل وب‌سایت را بررسی کن."},400,origin);
   const plan=PLANS[planKey],{data:membership,error:membershipError}=await db.from("plus_memberships").select("status,starts_at,ends_at,discount_percent").eq("user_id",user.id).maybeSingle();
   if(membershipError)throw membershipError;
   const plusActive=membership?.status==="active"&&membership.starts_at&&membership.ends_at&&new Date(membership.starts_at).getTime()<=Date.now()&&new Date(membership.ends_at).getTime()>Date.now();
   const discount=plusActive?Math.min(30,Math.max(0,Number(membership.discount_percent)||10)):0;
   const discountAmount=Math.round(plan.price*discount/100),finalPrice=plan.price-discountAmount;
   const {data:row,error}=await db.from("website_care_subscriptions").insert({
    user_id:user.id,full_name:fullName,email:user.email,phone,website_url:website,plan_key:planKey,plan_name:plan.name,
    base_price:plan.price,discount_percent:discount,discount_amount:discountAmount,final_price:finalPrice,payment_provider:"zibal",customer_note:note
   }).select("id,plan_name,base_price,discount_percent,discount_amount,final_price,status,payment_status,created_at").single();
   if(error)throw error;
   let telegramSent=false;
   const bot=Deno.env.get("TELEGRAM_BOT_TOKEN"),chat=Deno.env.get("TELEGRAM_CHAT_ID");
   if(bot&&chat){
    try{
     const message="🛠 درخواست جدید اشتراک نگهداری سایت | Alishams\n\n👤 نام: "+safe(fullName,120)+"\n📧 ایمیل: "+safe(user.email,254)+"\n📱 تماس: "+safe(phone,40)+"\n🌐 وب‌سایت: "+safe(website,300)+"\n📦 پلن: "+safe(plan.name,40)+"\n💳 مبلغ پایه: "+plan.price.toLocaleString("fa-IR")+" تومان\n✦ تخفیف پلاس+: "+discount.toLocaleString("fa-IR")+"٪\n💰 مبلغ نهایی: "+finalPrice.toLocaleString("fa-IR")+" تومان\n📝 توضیحات: "+safe(note||"—",1200)+"\n🕒 زمان: "+new Date(row.created_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})+"\n\n🔗 مدیریت: https://alishams.ir/admin-panel.html#maintenance";
     const response=await fetch("https://api.telegram.org/bot"+bot+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:message,disable_web_page_preview:true})});
     const result=await response.json();telegramSent=response.ok&&result.ok===true;
    }catch(e){console.error("Telegram notification failed",e);}
   }
   await db.from("website_care_subscriptions").update({telegram_sent:telegramSent}).eq("id",row.id);
   return reply({ok:true,subscription:{...row,telegram_sent:telegramSent}},201,origin);
  }
  if(action==="mine"){
   const {data,error}=await db.from("website_care_subscriptions").select("id,plan_name,base_price,discount_percent,discount_amount,final_price,status,payment_status,starts_at,ends_at,created_at,website_url,admin_note").eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
   if(error)throw error;
   return reply({ok:true,subscriptions:data||[]},200,origin);
  }
  if(action==="admin_list"||action==="admin_update"){
   if(!isAdmin)return reply({error:"دسترسی مدیر با احراز هویت چندمرحله‌ای لازم است."},403,origin);
   if(action==="admin_list"){
    const {data,error}=await db.from("website_care_subscriptions").select("*").order("created_at",{ascending:false}).limit(300);
    if(error)throw error;
    return reply({ok:true,subscriptions:data||[]},200,origin);
   }
   const id=clean(body.id,60),status=clean(body.status,20),payment=clean(body.payment_status,20),adminNote=clean(body.admin_note,1500);
   if(!/^[0-9a-f-]{36}$/i.test(id)||!["pending","contacted","active","expired","cancelled"].includes(status))return reply({error:"اطلاعات و وضعیت انتخاب‌شده معتبر نیست."},400,origin);
   const {data:existing,error:existingError}=await db.from("website_care_subscriptions").select("payment_status,payment_provider").eq("id",id).maybeSingle();if(existingError)throw existingError;if(!existing)return reply({error:"درخواست اشتراک پیدا نشد."},404,origin);
   if(payment&&payment!==existing.payment_status)return reply({error:"وضعیت پرداخت فقط پس از تأیید خودکار تراکنش زیبال تغییر می‌کند."},410,origin);
   const paymentStatus=existing.payment_status;
   const starts=body.starts_at?new Date(body.starts_at).toISOString():null,ends=body.ends_at?new Date(body.ends_at).toISOString():null;
   if(status==="active"&&(!starts||!ends||new Date(ends)<=new Date(starts)||paymentStatus!=="paid"||existing.payment_provider!=="zibal"))return reply({error:"برای فعال‌سازی، ابتدا باید پرداخت آنلاین زیبال تأیید شده و تاریخ شروع و پایان معتبر باشد."},400,origin);
   const {data,error}=await db.from("website_care_subscriptions").update({status,payment_status:paymentStatus,payment_provider:"zibal",starts_at:starts,ends_at:ends,admin_note:adminNote,updated_at:new Date().toISOString()}).eq("id",id).select("*").single();if(error)throw error;
   return reply({ok:true,subscription:data},200,origin);
  }
  return reply({error:"عملیات ناشناخته است."},400,origin);
 }catch(e){console.error("website-care-subscriptions",e);return reply({error:"انجام عملیات ناموفق بود. دوباره تلاش کن."},500,origin);}
});