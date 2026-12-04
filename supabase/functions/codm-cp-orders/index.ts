import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const URL=Deno.env.get("SUPABASE_URL")||"";
const SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
const ADMIN_ID="20e3df23-9f5a-4d88-8adc-093f75feb5df";
const ADMIN_EMAIL="theslyapex@gmail.com";
const ORIGINS=new Set(["https://alishams.ir","https://www.alishams.ir"]);
const BUCKET="codm-cp-receipts";
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b));
const unb64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function cryptoKey(){const material=new TextEncoder().encode(SERVICE+"|alishams-codm-account-credentials-v1");const raw=await crypto.subtle.digest("SHA-256",material);return await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);}
async function encryptSecret(value:string){const key=await cryptoKey();if(!key)throw new Error("سرویس امن اطلاعات اکانت هنوز پیکربندی نشده است.");const iv=crypto.getRandomValues(new Uint8Array(12));const data=new TextEncoder().encode(value);const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,data);return {ciphertext:b64(new Uint8Array(cipher)),iv:b64(iv)};}
async function decryptSecret(ciphertext:string,iv:string){const key=await cryptoKey();if(!key)return "";const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(iv)},key,unb64(ciphertext));return new TextDecoder().decode(plain);}

const CP_SOURCE_URL="https://iranmojo.com/addons/cp-call-of-duty-mobile/";
const CP_PRODUCT_IDS:Record<number,number>={80:97,160:98,240:99,320:100,420:101,880:102,2400:103,5000:104,10800:106};
let cpSourceCache:{at:number;prices:Record<string,number>}|null=null;
async function getCpSourcePrices(){
 if(cpSourceCache&&Date.now()-cpSourceCache.at<90000)return cpSourceCache.prices;
 const response=await fetch(CP_SOURCE_URL,{headers:{"User-Agent":"Mozilla/5.0 (compatible; AlishamsPriceSync/1.0)","Accept":"text/html,application/xhtml+xml"},redirect:"follow"});
 if(!response.ok)throw new Error("منبع قیمت CP در دسترس نیست.");
 const html=await response.text(),prices:Record<string,number>={};
 const normalize=(v:string)=>v.replace(/[۰-۹٠-٩]/g,c=>{const fa="۰۱۲۳۴۵۶۷۸۹",ar="٠١٢٣٤٥٦٧٨٩",i=fa.indexOf(c);return String(i>=0?i:ar.indexOf(c));});
 for(const [cp,id] of Object.entries(CP_PRODUCT_IDS)){
  const link=new RegExp('href="[^"]*[?&]id='+id+'"[^>]*>(.*?)</a>',"s").exec(html);
  if(!link)throw new Error("بسته "+cp+" در منبع قیمت پیدا نشد.");
  const match=new RegExp('class="price".*?<span[^>]*>([^<]+)</span>',"s").exec(link[1]);
  if(!match)throw new Error("قیمت بسته "+cp+" قابل خواندن نیست.");
  const base=Number(normalize(match[1]).replace(/[^0-9]/g,""));
  if(!Number.isSafeInteger(base)||base<1000)throw new Error("قیمت بسته "+cp+" معتبر نیست.");
  prices[cp]=base;
 }
 if(Object.keys(prices).length!==Object.keys(CP_PRODUCT_IDS).length)throw new Error("دریافت قیمت‌ها ناقص است.");
 cpSourceCache={at:Date.now(),prices};return prices;
}
const price=async(cp:number)=>{
 const packages=await getCpSourcePrices(),base=packages[String(cp)];
 if(!base)return null;
 const fee=Math.round(base*.07/1000)*1000;
 return {base,fee,total:base+fee};
};
const headers=(origin:string)=>({"Access-Control-Allow-Origin":ORIGINS.has(origin)?origin:"https://alishams.ir","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Content-Type":"application/json; charset=utf-8"});
const reply=(data:unknown,status:number,origin:string)=>new Response(JSON.stringify(data),{status,headers:headers(origin)});
const clean=(v:unknown,n:number)=>String(v??"").trim().slice(0,n);
const safe=(v:unknown,n:number)=>clean(v,n).replace(/[<>&]/g,c=>({"<":"‹",">":"›","&":"＆"}[c]||c));
function claims(token:string){try{return JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));}catch{return {};}}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")||"";
 if(req.method==="OPTIONS")return new Response("ok",{headers:headers(origin)});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405,origin);
 if(!ORIGINS.has(origin))return reply({error:"Origin not allowed"},403,origin);
 try{
  if(!URL||!SERVICE||!ANON)return reply({error:"سرویس فعلاً در دسترس نیست."},503,origin);
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return reply({error:"برای ادامه وارد حساب کاربری شو."},401,origin);
  const auth=createClient(URL,ANON,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData,error:authError}=await auth.auth.getUser(token);
  const user=authData?.user;
  if(authError||!user?.id)return reply({error:"نشست معتبر نیست؛ دوباره وارد حساب شو."},401,origin);
  const jwt=claims(token);
  const isAdmin=user.id===ADMIN_ID&&String(user.email||"").toLowerCase()===ADMIN_EMAIL&&jwt.aal==="aal2";
  const db=createClient(URL,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}});
  const contentType=req.headers.get("content-type")||"";
  let body:any={};
  if(contentType.includes("multipart/form-data")){
   const form=await req.formData();
   body=Object.fromEntries([...form.entries()].filter(([k,v])=>typeof v==="string"));
   body.receipt=form.get("receipt");
   body.action="submit";
  }else body=await req.json();
  const action=clean(body.action,30);
  if(action==="submit"){
   if(!user.email_confirmed_at)return reply({error:"برای ثبت سفارش، ابتدا ایمیل حساب کاربری را تأیید کن."},403,origin);
   const fullName=clean(body.full_name,120),phone=clean(body.phone,40),uid=clean(body.player_uid,40),region=clean(body.region,30),transaction=clean(body.transaction_ref,100);
   const accountEmail=clean(body.game_account_email,254).toLowerCase(),accountName=clean(body.game_account_name,100),accountLevel=Number(body.game_account_level),accountPassword=String(body.game_account_password??"").slice(0,256),twoFactor=String(body.two_factor_enabled)==="true",otpReady=String(body.customer_online_for_otp)==="true",accountConsent=String(body.account_access_consent)==="true";
   const cp=Number(body.package_cp),p=await price(cp),file=body.receipt as File|null,paymentMethod=clean(body.payment_method,20)||"card_transfer";
   if(!["card_transfer","zibal"].includes(paymentMethod))return reply({error:"روش پرداخت انتخاب‌شده معتبر نیست."},400,origin);
   const isZibal=paymentMethod==="zibal";
   if(!p)return reply({error:"بسته انتخاب‌شده معتبر نیست."},400,origin);
   if(fullName.length<2||phone.length<7||!/^\S+@\S+\.\S+$/.test(accountEmail)||accountName.length<2||!Number.isInteger(accountLevel)||accountLevel<1||accountLevel>5000||accountPassword.length<4||(!isZibal&&transaction.length<5))return reply({error:"نام، تماس، ایمیل، اسم و لول اکانت و رمز را کامل وارد کن؛ برای کارت‌به‌کارت شماره پیگیری هم لازم است."},400,origin);
   if(twoFactor&&!otpReady)return reply({error:"برای اکانت دومرحله‌ای باید در دسترس بودن مشتری هنگام دریافت کد تأیید ثبت شود."},400,origin);
   if(!accountConsent)return reply({error:"تأیید اجازه دسترسی موقت به اکانت برای انجام سفارش الزامی است."},400,origin);
   const encryptedPassword=await encryptSecret(accountPassword);
   let path="",receiptMime="",receiptSize=0,paymentDate:string|null=null;
   const orderId=crypto.randomUUID();
   if(!isZibal){
    if(!(file instanceof File)||file.size<1||file.size>5242880)return reply({error:"فایل رسید باید حداکثر ۵ مگابایت باشد."},400,origin);
    const allowed=["image/jpeg","image/png","image/webp","application/pdf"];
    if(!allowed.includes(file.type))return reply({error:"فرمت رسید باید JPG، PNG، WEBP یا PDF باشد."},400,origin);
    receiptMime=file.type;receiptSize=file.size;
    paymentDate=body.payment_date?new Date(String(body.payment_date)).toISOString():null;
    const ext=({ "image/jpeg":"jpg","image/png":"png","image/webp":"webp","application/pdf":"pdf"} as Record<string,string>)[file.type];
    path=user.id+"/"+orderId+"."+ext;
    const bytes=new Uint8Array(await file.arrayBuffer());
    const {error:uploadError}=await db.storage.from(BUCKET).upload(path,bytes,{contentType:file.type,upsert:false});
    if(uploadError)throw uploadError;
   }
   const {data:row,error}=await db.from("codm_cp_orders").insert({
    id:orderId,user_id:user.id,customer_name:fullName,customer_email:user.email,phone,player_uid:uid,player_name:accountName,region,game_account_email:accountEmail,game_account_name:accountName,game_account_level:accountLevel,game_account_password_ciphertext:encryptedPassword.ciphertext,game_account_password_iv:encryptedPassword.iv,two_factor_enabled:twoFactor,customer_online_for_otp:otpReady,account_access_consent:accountConsent,
    package_cp:cp,base_price:p.base,supply_fee:p.fee,total_price:p.total,payment_provider:paymentMethod,transaction_ref:isZibal?"ZIBAL_PENDING":transaction,payment_date:paymentDate,
    receipt_path:path,receipt_mime:receiptMime,receipt_size:receiptSize
   }).select("id,package_cp,base_price,supply_fee,total_price,status,payment_status,payment_provider,created_at").single();
   if(error){if(path)await db.storage.from(BUCKET).remove([path]);throw error;}
   let telegramSent=false;
   const bot=Deno.env.get("TELEGRAM_BOT_TOKEN"),chat=Deno.env.get("TELEGRAM_CHAT_ID");
   if(bot&&chat){
    try{
     const message="🎮 سفارش جدید CP کالاف دیوتی موبایل | Alishams\n\n👤 نام: "+safe(fullName,120)+"\n📧 ایمیل: "+safe(user.email,254)+"\n📱 تماس: "+safe(phone,40)+"\n🆔 UID: "+safe(uid,40)+"\n🎯 نام بازیکن: "+safe(accountName||"ثبت نشده",80)+"\n🌍 منطقه: "+safe(region,30)+"\n📦 بسته: "+cp.toLocaleString("fa-IR")+" CP\n💳 روش پرداخت: "+(isZibal?"درگاه زیبال، در انتظار پرداخت":"کارت‌به‌کارت")+"\n💰 مبلغ پرداختی: "+p.total.toLocaleString("fa-IR")+" تومان\n🔎 شناسه تراکنش: "+safe(isZibal?"در انتظار پرداخت":transaction,100)+"\n🕒 زمان: "+new Date(row.created_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})+"\n\nمدیریت: https://alishams.ir/admin-panel.html#codmcp";
     const response=await fetch("https://api.telegram.org/bot"+bot+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:message,disable_web_page_preview:true})});
     const result=await response.json();telegramSent=response.ok&&result.ok===true;
    }catch(e){console.error("Telegram notification failed",e);}
   }
   await db.from("codm_cp_orders").update({telegram_sent:telegramSent}).eq("id",row.id);
   return reply({ok:true,order:{...row,telegram_sent:telegramSent}},201,origin);
  }
  if(action==="mine"){
   const {data,error}=await db.from("codm_cp_orders").select("id,package_cp,total_price,status,payment_status,payment_provider,transaction_ref,created_at,updated_at,admin_note").eq("user_id",user.id).order("created_at",{ascending:false}).limit(50);
   if(error)throw error;
   return reply({ok:true,orders:data||[]},200,origin);
  }
  if(action==="admin_list"||action==="admin_update"){
   if(!isAdmin)return reply({error:"دسترسی مدیر با احراز هویت چندمرحله‌ای لازم است."},403,origin);
   if(action==="admin_list"){
    const {data,error}=await db.from("codm_cp_orders").select("*").order("created_at",{ascending:false}).limit(300);
    if(error)throw error;
    const orders=await Promise.all((data||[]).map(async row=>{
     const {data:signed}=row.receipt_path?await db.storage.from(BUCKET).createSignedUrl(row.receipt_path,300):{data:null};
     let accountPassword="";
     if(row.game_account_password_ciphertext&&row.game_account_password_iv){accountPassword=await decryptSecret(row.game_account_password_ciphertext,row.game_account_password_iv);}
     const {game_account_password_ciphertext,game_account_password_iv,...safeRow}=row;
     return {...safeRow,game_account_password:accountPassword,receipt_available:!!row.receipt_path,receipt_url:signed?.signedUrl||null};
    }));
    return reply({ok:true,orders},200,origin);
   }
   const id=clean(body.id,60),status=clean(body.status,20),payment=clean(body.payment_status,20),note=clean(body.admin_note,1500);
   if(!/^[0-9a-f-]{36}$/i.test(id)||!["pending","reviewing","paid","processing","completed","rejected"].includes(status)||!["pending","verified","failed"].includes(payment))return reply({error:"وضعیت یا شناسه سفارش معتبر نیست."},400,origin);
   const {data:existing,error:existingError}=await db.from("codm_cp_orders").select("payment_provider,payment_status").eq("id",id).maybeSingle();
   if(existingError)throw existingError;
   if(existing?.payment_provider==="zibal"&&payment!==existing.payment_status)return reply({error:"وضعیت پرداخت سفارش زیبال فقط پس از تأیید خودکار درگاه تغییر می‌کند."},409,origin);
   const update:any={status,payment_status:payment,admin_note:note,updated_at:new Date().toISOString()};
   if(status==="completed"||status==="rejected"){update.game_account_password_ciphertext=null;update.game_account_password_iv=null;}
   const {data,error}=await db.from("codm_cp_orders").update(update).eq("id",id).select("*").single();
   if(error)throw error;
   return reply({ok:true,order:data},200,origin);
  }
  return reply({error:"عملیات ناشناخته است."},400,origin);
 }catch(e){console.error("codm-cp-orders",e);return reply({error:"انجام عملیات ناموفق بود. دوباره تلاش کن."},500,origin);}
});