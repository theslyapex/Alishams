import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const allowed = new Set(["https://alishams.ir", "https://www.alishams.ir"]);
const headers = (origin: string) => ({
  "Access-Control-Allow-Origin": allowed.has(origin) ? origin : "https://alishams.ir",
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
  if (origin && !allowed.has(origin)) return out({ error: "Origin not allowed" }, 403, origin);
  return out({ ok: false, code: "PAYMENT_METHOD_DISABLED", error: "پرداخت از طریق کیف پول بله غیرفعال شده است. تنها روش پرداخت، درگاه آنلاین زیبال است." }, 410, origin);
});
