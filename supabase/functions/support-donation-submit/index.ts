import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BUCKET = "support-donation-receipts";
const ALLOWED = new Set(["https://alishams.ir", "https://www.alishams.ir"]);
const headers = (origin: string) => ({
  "Access-Control-Allow-Origin": ALLOWED.has(origin) ? origin : "https://alishams.ir",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
});
const out = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), { status, headers: headers(origin) });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return out({ ok: false, error: "Method not allowed." }, 405, origin);
  if (!ALLOWED.has(origin)) return out({ ok: false, error: "Origin not allowed." }, 403, origin);

  try {
    if (!URL || !ANON || !SERVICE) return out({ ok: false, error: "تنظیمات سرور کامل نیست." }, 503, origin);
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return out({ ok: false, error: "برای ثبت رسید ابتدا وارد حساب کاربری شو." }, 401, origin);

    const auth = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user?.id) return out({ ok: false, error: "نشست کاربری معتبر نیست. دوباره وارد شو." }, 401, origin);

    const form = await req.formData();
    const amount = Number(form.get("amount_toman"));
    const senderName = String(form.get("sender_name") || "").trim().slice(0, 120);
    const reference = String(form.get("transaction_reference") || "").trim().slice(0, 120);
    const transferDate = String(form.get("transfer_date") || "").trim();
    const file = form.get("receipt");
    if (!Number.isSafeInteger(amount) || amount <= 0) return out({ ok: false, error: "مبلغ حمایت باید عددی معتبر و بیشتر از صفر باشد." }, 400, origin);
    if (senderName.length < 2) return out({ ok: false, error: "نام و نام خانوادگی واریزکننده را وارد کن." }, 400, origin);
    if (reference.length < 3) return out({ ok: false, error: "شماره پیگیری یا شناسه تراکنش را وارد کن." }, 400, origin);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(transferDate) || Number.isNaN(Date.parse(transferDate))) {
      return out({ ok: false, error: "تاریخ واریز معتبر نیست." }, 400, origin);
    }
    if (!(file instanceof File) || file.size < 1 || file.size > 8 * 1024 * 1024) {
      return out({ ok: false, error: "تصویر یا فایل رسید را انتخاب کن. حداکثر حجم فایل ۸ مگابایت است." }, 400, origin);
    }
    const mime = file.type.toLowerCase();
    const extByMime: Record<string, string> = {
      "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
    };
    const ext = extByMime[mime];
    if (!ext) return out({ ok: false, error: "فرمت رسید باید JPG، PNG، WEBP یا PDF باشد." }, 400, origin);

    const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const id = crypto.randomUUID();
    const path = user.id + "/" + id + "." + ext;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { error: uploadError } = await db.storage.from(BUCKET).upload(path, bytes, {
      contentType: mime, upsert: false, cacheControl: "3600",
    });
    if (uploadError) throw uploadError;

    const { data: row, error: insertError } = await db.from("support_donations").insert({
      id, user_id: user.id, amount_toman: amount, sender_name: senderName,
      transaction_reference: reference, transfer_date: transferDate, receipt_path: path,
      status: "pending",
    }).select("id,amount_toman,sender_name,transaction_reference,transfer_date,status,created_at").single();
    if (insertError) {
      await db.storage.from(BUCKET).remove([path]);
      throw insertError;
    }

    return out({ ok: true, donation: row, message: "رسید حمایت مالی ثبت شد و پس از بررسی مدیریت، وضعیت آن در سوابق مالی به‌روزرسانی می‌شود." }, 200, origin);
  } catch (error) {
    console.error("support-donation-submit", error);
    return out({ ok: false, error: "ثبت رسید انجام نشد. کمی بعد دوباره تلاش کن." }, 500, origin);
  }
});
