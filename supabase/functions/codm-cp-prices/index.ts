import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const SOURCE_URL = "https://iranmojo.com/addons/cp-call-of-duty-mobile/";
const PRODUCT_IDS: Record<string, number> = {"80":97,"160":98,"240":99,"320":100,"420":101,"880":102,"2400":103,"5000":104,"10800":106};
const MARKUP = 0.07;
let cached: {at:number; prices:Record<string,{base:number;fee:number;total:number}>} | null = null;
const CACHE_MS = 90_000;
const ORIGINS = new Set(["https://alishams.ir","https://www.alishams.ir"]);
function headers(origin:string, cache=false) {
  return {"Access-Control-Allow-Origin":ORIGINS.has(origin)?origin:"https://alishams.ir","Access-Control-Allow-Headers":"content-type, apikey","Access-Control-Allow-Methods":"GET, OPTIONS","Vary":"Origin","Content-Type":"application/json; charset=utf-8","Cache-Control":cache?"public, max-age=30, s-maxage=60, stale-while-revalidate=120":"no-store"};
}
function digits(value:string) {
  return value.replace(/[۰-۹٠-٩]/g,c=>{const fa="۰۱۲۳۴۵۶۷۸۹",ar="٠١٢٣٤٥٦٧٨٩";const i=fa.indexOf(c);return String(i>=0?i:ar.indexOf(c));});
}
async function fetchPrices() {
  const response=await fetch(SOURCE_URL,{headers:{"User-Agent":"Mozilla/5.0 (compatible; AlishamsPriceSync/1.0)","Accept":"text/html,application/xhtml+xml"},redirect:"follow"});
  if(!response.ok) throw new Error("منبع قیمت در دسترس نیست.");
  const html=await response.text();
  const prices:Record<string,{base:number;fee:number;total:number}>={};
  for(const [cp,id] of Object.entries(PRODUCT_IDS)) {
    const link=new RegExp('href="[^"]*[?&]id='+id+'"[^>]*>(.*?)</a>',"s").exec(html);
    if(!link) throw new Error("بسته "+cp+" در صفحه منبع پیدا نشد.");
    const priceMatch=new RegExp('class="price".*?<span[^>]*>([^<]+)</span>',"s").exec(link[1]);
    if(!priceMatch) throw new Error("قیمت بسته "+cp+" قابل خواندن نیست.");
    const base=Number(digits(priceMatch[1]).replace(/[^0-9]/g,""));
    if(!Number.isSafeInteger(base)||base<1000) throw new Error("قیمت بسته "+cp+" معتبر نیست.");
    const fee=Math.round(base*MARKUP/1000)*1000;
    prices[cp]={base,fee,total:base+fee};
  }
  if(Object.keys(prices).length!==Object.keys(PRODUCT_IDS).length) throw new Error("فهرست قیمت‌ها ناقص است.");
  return prices;
}
async function currentPrices() {
  if(cached&&Date.now()-cached.at<CACHE_MS) return cached.prices;
  const prices=await fetchPrices();cached={at:Date.now(),prices};return prices;
}
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin")||"";
  if(req.method==="OPTIONS") return new Response("ok",{headers:headers(origin)});
  if(req.method!=="GET") return new Response(JSON.stringify({ok:false,error:"Method not allowed"}),{status:405,headers:headers(origin)});
  if(origin&&!ORIGINS.has(origin)) return new Response(JSON.stringify({ok:false,error:"Origin not allowed"}),{status:403,headers:headers(origin)});
  try {
    const prices=await currentPrices();
    return new Response(JSON.stringify({ok:true,source:SOURCE_URL,markup_percent:7,updated_at:new Date().toISOString(),prices}),{headers:headers(origin,true)});
  } catch(error) {
    console.error("codm-cp-prices",error);
    return new Response(JSON.stringify({ok:false,error:"دریافت قیمت‌های به‌روز ناموفق بود. لطفاً کمی بعد دوباره تلاش کن."}),{status:503,headers:headers(origin)});
  }
});
