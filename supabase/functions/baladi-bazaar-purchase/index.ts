import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BAZAAR_PISHKHAN_API_SECRET = Deno.env.get("CAFEBAZAAR_PISHKHAN_API_SECRET") || "";
const PACKAGE_NAME = "ir.alishams.baladi";
const BAZAAR_BASE = "https://pardakht.cafebazaar.ir/devapi/v2/api";
const BAZAAR_TOKEN_URL = "https://pardakht.cafebazaar.ir/devapi/v2/auth/token/";
const PRODUCT_REWARDS: Record<string, { coins: number; diamonds: number }> = {
  coins_1000: { coins: 1000, diamonds: 0 },
  coins_2500: { coins: 2500, diamonds: 0 },
  coins_6000: { coins: 6000, diamonds: 0 },
  coins_12000: { coins: 12000, diamonds: 0 },
  coins_25000: { coins: 25000, diamonds: 0 },
  coins_100000: { coins: 100000, diamonds: 0 },
  diamonds_10: { coins: 0, diamonds: 10 },
};
const ALLOWED_ORIGINS = new Set(["https://alishams.ir", "https://www.alishams.ir"]);

function responseHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://alishams.ir",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}

function out(body: unknown, status: number, origin: string) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}

function safeJson(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function validateBazaarPurchase(productId: string, purchaseToken: string) {
  if (!BAZAAR_PISHKHAN_API_SECRET) {
    throw new Error("Bazaar Pishkhan API secret is not configured.");
  }
  const url = BAZAAR_BASE + "/validate/" +
    encodeURIComponent(PACKAGE_NAME) + "/inapp/" +
    encodeURIComponent(productId) + "/purchases/" +
    encodeURIComponent(purchaseToken) + "/";

  const response = await fetch(url, {
    method: "GET",
    headers: {
      "CAFEBAZAAR-PISHKHAN-API-SECRET": BAZAAR_PISHKHAN_API_SECRET,
      "Accept": "application/json",
    },
  });
  const data = safeJson(await response.text());
  return { response, data };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: responseHeaders(origin) });
  if (req.method !== "POST") return out({ ok: false, error: "Method not allowed." }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return out({ ok: false, error: "Origin not allowed." }, 403, origin);

  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
      return out({ ok: false, error: "تنظیمات سرور بازی کامل نیست." }, 503, origin);
    }
    if (!BAZAAR_PISHKHAN_API_SECRET) {
      return out({ ok: false, error: "توکن API پیشخان بازار در تنظیمات امن Supabase ثبت نشده است." }, 503, origin);
    }

    const authorization = req.headers.get("Authorization") || "";
    const jwt = authorization.replace(/^Bearer\s+/i, "");
    if (!jwt) return out({ ok: false, error: "نشست کاربری معتبر نیست." }, 401, origin);

    const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(jwt);
    const user = authData?.user;
    if (authError || !user?.id) {
      return out({ ok: false, error: "برای خرید سکه وارد حساب کاربری شو." }, 401, origin);
    }

    const body = await req.json().catch(() => ({}));
    const productId = String(body?.product_id || "");
    const purchaseToken = String(body?.purchase_token || "").trim();
    const expectedPayload = "baladi:" + user.id;
    const clientPayload = String(body?.developer_payload || "");

    if (!Object.hasOwn(PRODUCT_REWARDS, productId)) {
      return out({ ok: false, error: "شناسه بسته سکه معتبر نیست." }, 400, origin);
    }
    if (purchaseToken.length < 8 || purchaseToken.length > 4096) {
      return out({ ok: false, error: "توکن خرید معتبر نیست." }, 400, origin);
    }
    if (clientPayload !== expectedPayload) {
      return out({ ok: false, error: "این خرید به حساب کاربری فعلی تعلق ندارد." }, 403, origin);
    }

    const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const reward = PRODUCT_REWARDS[productId];
    const { data: price, error: priceError } = await db
      .from("baladi_bazaar_product_prices")
      .select("amount_toman,currency_code")
      .eq("product_id", productId)
      .maybeSingle();
    if (priceError) throw priceError;
    if (!price || !(Number(price.amount_toman) > 0)) {
      return out({ ok: false, error: "قیمت معتبر این محصول در کاتالوگ بازار ثبت نشده است." }, 503, origin);
    }
    const coins = reward.coins;
    const diamonds = reward.diamonds;

    let { data: purchase, error: findError } = await db
      .from("baladi_bazaar_purchases")
      .select("*")
      .eq("purchase_token", purchaseToken)
      .maybeSingle();
    if (findError) throw findError;

    if (!purchase) {
      const inserted = await db.from("baladi_bazaar_purchases").insert({
        user_id: user.id,
        product_id: productId,
        coins,
        diamonds,
        amount_toman: Number(price.amount_toman),
        price_currency_code: String(price.currency_code || "IRR"),
        price_source: "bazaar_catalog",
        purchase_token: purchaseToken,
        order_id: String(body?.order_id || "").slice(0, 160),
        developer_payload: clientPayload,
        status: "pending",
      }).select("*").single();

      if (inserted.error) {
        if (inserted.error.code !== "23505") throw inserted.error;
        const retry = await db.from("baladi_bazaar_purchases").select("*")
          .eq("purchase_token", purchaseToken).maybeSingle();
        if (retry.error || !retry.data) throw retry.error || new Error("Purchase record could not be loaded.");
        purchase = retry.data;
      } else {
        purchase = inserted.data;
      }
    }

    if (purchase.user_id !== user.id || purchase.product_id !== productId || Number(purchase.coins) !== coins || Number(purchase.diamonds || 0) !== diamonds) {
      return out({ ok: false, error: "این توکن قبلاً به خرید دیگری اختصاص یافته است." }, 409, origin);
    }

    // A pending verification attempt can be safely enriched from the server-side Bazaar SKU catalog.
    if (purchase.status !== "credited" && !Number(purchase.amount_toman || 0)) {
      const priceUpdate = await db.from("baladi_bazaar_purchases")
        .update({ amount_toman: Number(price.amount_toman), price_currency_code: String(price.currency_code || "IRR"), price_source: "bazaar_catalog" })
        .eq("id", purchase.id);
      if (priceUpdate.error) throw priceUpdate.error;
      purchase.amount_toman = Number(price.amount_toman);
    }

    let validationResponse: Response;
    let verification: Record<string, unknown>;
    try {
      const validation = await validateBazaarPurchase(productId, purchaseToken);
      validationResponse = validation.response;
      verification = validation.data;
    } catch (error) {
      console.error("Bazaar purchase validation request failed:", error);
      return out({ ok: false, error: "ارتباط امن با API بازار برقرار نشد. کمی بعد دوباره تلاش کن." }, 503, origin);
    }

    if (!validationResponse.ok) {
      const errorCode = String(verification.error || "");
      if (errorCode === "not_found") {
        return out({ ok: false, error: "بازار این خرید را تأیید نکرد." }, 409, origin);
      }
      console.error("Bazaar validation returned an error:", validationResponse.status, errorCode);
      return out({ ok: false, error: "اعتبارسنجی خرید در بازار ناموفق بود. تنظیمات API بازار را بررسی کن." }, 503, origin);
    }

    if (Number(verification.purchaseState) !== 0) {
      return out({ ok: false, error: "این خرید در بازار لغو یا بازپرداخت شده است." }, 409, origin);
    }
    if (String(verification.developerPayload || "") !== expectedPayload) {
      return out({ ok: false, error: "اطلاعات مالکیت خرید با حساب کاربری مطابقت ندارد." }, 403, origin);
    }

    const consumptionState = Number(verification.consumptionState);
    if (consumptionState !== 0 && consumptionState !== 1) {
      return out({ ok: false, error: "وضعیت مصرف خرید در بازار معتبر نیست." }, 409, origin);
    }

    if (purchase.status === "credited") {
      const { data: profile, error: profileError } = await db.from("baladi_game_profiles")
        .select("coins,diamonds").eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      return out({
        ok: true,
        already_credited: true,
        coins_added: 0,
        diamonds_added: 0,
        coins: Number(profile?.coins || 0),
        diamonds: Number(profile?.diamonds || 0),
        consume_required: consumptionState === 0,
      }, 200, origin);
    }

    const hadVerifiedRecord = Boolean(purchase.verified_at) &&
      ["verified", "consuming", "consumed"].includes(String(purchase.status));
    if (consumptionState === 1 && !hadVerifiedRecord) {
      return out({ ok: false, error: "این توکن قبلاً مصرف شده و سابقه تأیید معتبری در سرور ندارد." }, 409, origin);
    }

    const now = new Date().toISOString();
    const saved = await db.from("baladi_bazaar_purchases").update({
      status: consumptionState === 1 ? "consumed" : "verified",
      validation_response: verification,
      verified_at: purchase.verified_at || now,
      last_error: "",
      updated_at: now,
    }).eq("id", purchase.id).select("*").single();
    if (saved.error) throw saved.error;

    const { data: creditResult, error: creditError } = await db.rpc(
      "baladi_credit_bazaar_purchase",
      { p_purchase_id: purchase.id },
    );
    if (creditError) {
      return out({ ok: false, error: "خرید تأیید شد، اما ثبت اعتبار کامل نشد. بازیابی خودکار را دوباره اجرا کن." }, 503, origin);
    }

    return out({
      ok: true,
      already_credited: Boolean(creditResult?.already_credited),
      coins_added: Number(creditResult?.coins_added || 0),
      diamonds_added: Number(creditResult?.diamonds_added || 0),
      coins: Number(creditResult?.coins || 0),
      diamonds: Number(creditResult?.diamonds || 0),
      consume_required: consumptionState === 0,
    }, 200, origin);
  } catch (error) {
    console.error("baladi-bazaar-purchase", error);
    return out({ ok: false, error: "پردازش خرید در سرور ناموفق بود." }, 500, origin);
  }
});
