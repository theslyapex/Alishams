import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const OWNER = "theslyapex@gmail.com";
const ALLOWED = new Set(["https://alishams.ir", "https://www.alishams.ir"]);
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
    if (!URL || !ANON || !SERVICE) return out({ error: "سرویس مدیریت بازی در دسترس نیست." }, 503, origin);
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return out({ error: "ورود مدیر الزامی است." }, 401, origin);
    const auth = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(authHeader.slice(7));
    if (authError || authData.user?.email?.toLowerCase() !== OWNER) return out({ error: "دسترسی فقط برای مدیر اصلی مجاز است." }, 403, origin);
    const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json().catch(() => ({}));
    if (body.action === "list") {
      const { data, error } = await db.from("baladi_coin_purchase_requests")
        .select("id,request_code,user_id,full_name,email,phone,product_type,coins,diamonds,amount_toman,transaction_reference,description,payment_provider,payment_status,receipt_path,status,created_at,reviewed_at,admin_note")
        .order("created_at", { ascending: false }).limit(250);
      if (error) throw error;
      const requests = await Promise.all((data || []).map(async (row) => {
        const { data: signed } = row.receipt_path ? await db.storage.from("baladi-coin-receipts").createSignedUrl(row.receipt_path, 300) : { data: null };
        return { ...row, receipt_available: !!row.receipt_path, receipt_url: signed?.signedUrl || null };
      }));
      const counts = {
        pending: requests.filter(x => x.status === "pending" || x.status === "reviewing").length,
        approved: requests.filter(x => x.status === "approved").length,
        rejected: requests.filter(x => x.status === "rejected").length
      };
      return out({ ok: true, requests, counts }, 200, origin);
    }
    if (body.action === "review") {
      const requestId = String(body.request_id || "");
      const action = String(body.decision || "");
      const note = String(body.admin_note || "").trim().slice(0, 1500);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) || !["approve", "reject"].includes(action)) {
        return out({ error: "درخواست بررسی معتبر نیست." }, 400, origin);
      }
      const { data, error } = await db.rpc("baladi_admin_review_coin_request", {
        p_request_id: requestId, p_action: action, p_admin_note: note
      });
      if (error) return out({ error: error.message || "ثبت تصمیم مدیر انجام نشد." }, 400, origin);
      return out(data, 200, origin);
    }
    return out({ error: "عملیات ناشناخته است." }, 400, origin);
  } catch (error) {
    console.error("baladi coin admin error", error);
    return out({ error: "ارتباط با بخش مدیریت بازی ناموفق بود." }, 500, origin);
  }
});