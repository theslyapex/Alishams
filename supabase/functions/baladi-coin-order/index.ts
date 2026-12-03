import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ALLOWED = new Set(["https://alishams.ir", "https://www.alishams.ir"]);
const COIN_PRICES: Record<number, number> = {
  1000: 20000,
  2500: 45000,
  6000: 162000,
  12000: 225000,
  25000: 455000,
  100000: 1500000,
  // Keep the historical package amounts valid for existing order records.
  3000: 26700,
  5000: 44500,
  10000: 89000
};
const headers = (origin: string) => ({
  "Access-Control-Allow-Origin": ALLOWED.has(origin) ? origin : "https://alishams.ir",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
});
const out = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), { status, headers: headers(origin) });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return out({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED.has(origin)) return out({ error: "Origin not allowed" }, 403, origin);

  try {
    if (!URL || !SERVICE) return out({ error: "سرویس ثبت درخواست در دسترس نیست." }, 503, origin);
    const body = await req.json();
    const fullName = String(body?.full_name || "").trim().normalize("NFC");
    let email = String(body?.email || "").trim().toLowerCase();
    const phone = String(body?.phone || "").trim();
    const productType = String(body?.product_type || "coins");
    const paymentProvider = String(body?.payment_method || "card_transfer");
    const coins = Number(body?.coins || 0);
    const diamonds = Number(body?.diamonds || 0);
    const transactionReference = String(body?.transaction_reference || "").trim();
    const description = String(body?.description || "").trim();
    const mime = String(body?.receipt_mime || "");
    const base64 = String(body?.receipt_base64 || "").replace(/^data:[^;]+;base64,/, "");

    if (fullName.length < 2 || fullName.length > 80) return out({ error: "نام و نام خانوادگی را درست وارد کن." }, 400, origin);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return out({ error: "ایمیل معتبر وارد کن." }, 400, origin);
    if (phone.length < 8 || phone.length > 20) return out({ error: "شماره تماس معتبر وارد کن." }, 400, origin);
    if (!["coins", "diamonds"].includes(productType)) return out({ error: "نوع بسته انتخاب‌شده معتبر نیست." }, 400, origin);
    if (!["card_transfer", "zibal"].includes(paymentProvider)) return out({ error: "روش پرداخت معتبر نیست." }, 400, origin);

    let amountToman = 0;
    if (productType === "coins") {
      if (!Number.isInteger(coins) || !Object.hasOwn(COIN_PRICES, coins) || diamonds !== 0)
        return out({ error: "بسته سکه انتخاب‌شده معتبر نیست." }, 400, origin);
      amountToman = COIN_PRICES[coins];
    } else {
      if (coins !== 0 || diamonds !== 10) return out({ error: "بسته الماس انتخاب‌شده معتبر نیست." }, 400, origin);
      amountToman = 99000;
    }

    if (description.length > 1500 || transactionReference.length > 120)
      return out({ error: "توضیحات یا شناسه تراکنش بیش از حد طولانی است." }, 400, origin);

    const authHeader = req.headers.get("Authorization") || "";
    let userId: string | null = null;
    let userEmail = "";
    let emailConfirmed = false;
    if (authHeader.startsWith("Bearer ") && ANON) {
      const auth = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data } = await auth.auth.getUser(authHeader.slice(7));
      userId = data?.user?.id || null;
      userEmail = String(data?.user?.email || "").trim().toLowerCase();
      emailConfirmed = !!data?.user?.email_confirmed_at;
    }
    if (paymentProvider === "zibal" && (!userId || !userEmail || !emailConfirmed || userEmail !== email)) {
      return out({ error: "برای پرداخت آنلاین باید وارد حساب کاربری شوی و ایمیل فرم با ایمیل حساب یکسان باشد." }, 401, origin);
    }

    let bytes = new Uint8Array();
    let path: string | null = null;
    if (paymentProvider === "card_transfer") {
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime))
        return out({ error: "رسید باید JPG، PNG، WEBP یا PDF باشد." }, 400, origin);
      if (!base64 || base64.length > 5600000)
        return out({ error: "فایل رسید خالی یا بزرگ‌تر از ۴ مگابایت است." }, 400, origin);
      bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      if (bytes.byteLength > 4 * 1024 * 1024)
        return out({ error: "حجم رسید نباید بیشتر از ۴ مگابایت باشد." }, 400, origin);
      const isPdf = mime === "application/pdf" && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
      const isPng = mime === "image/png" && [137,80,78,71,13,10,26,10].every((v, i) => bytes[i] === v);
      const isJpeg = mime === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const isWebp = mime === "image/webp" && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
      if (!(isPdf || isPng || isJpeg || isWebp))
        return out({ error: "محتوای فایل با نوع رسید انتخاب‌شده مطابقت ندارد." }, 400, origin);
    } else if (mime || base64) {
      return out({ error: "برای پرداخت آنلاین نیازی به بارگذاری رسید نیست." }, 400, origin);
    }

    const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const { count, error: rateError } = await db.from("baladi_coin_purchase_requests")
      .select("id", { count: "exact", head: true }).eq("email", email)
      .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
      .neq("payment_status", "failed");
    if (rateError) throw rateError;
    if ((count || 0) >= 3) return out({ error: "برای این ایمیل در یک ساعت اخیر سه درخواست ثبت شده است. کمی بعد دوباره تلاش کن." }, 429, origin);

    if (paymentProvider === "card_transfer") {
      const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const requestCode = "BAL-" + Date.now().toString(36).toUpperCase() + "-" + crypto.randomUUID().slice(0, 6).toUpperCase();
      path = new Date().toISOString().slice(0, 10) + "/" + requestCode + "." + ext;
      const { error: uploadError } = await db.storage.from("baladi-coin-receipts").upload(path, bytes, { contentType: mime, upsert: false });
      if (uploadError) throw uploadError;
    }

    const { data: inserted, error: insertError } = await db.from("baladi_coin_purchase_requests").insert({
      request_code: requestCode,
      user_id: userId,
      full_name: fullName,
      email,
      phone,
      product_type: productType,
      coins,
      diamonds,
      amount_toman: amountToman,
      payment_provider: paymentProvider,
      payment_status: "pending",
      transaction_reference: transactionReference,
      description,
      receipt_path: path,
      status: "pending"
    }).select("id").single();

    if (insertError) {
      if (path) await db.storage.from("baladi-coin-receipts").remove([path]);
      throw insertError;
    }

    return out({
      ok: true,
      id: inserted.id,
      request_code: requestCode,
      product_type: productType,
      coins,
      diamonds,
      amount_toman: amountToman
    }, 201, origin);
  } catch (error) {
    console.error("baladi coin/diamond order error", error);
    return out({ error: "ثبت درخواست انجام نشد. چند دقیقه دیگر دوباره تلاش کن." }, 500, origin);
  }
});
