import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("BALE_WEBHOOK_SECRET") || "";
  const path = new URL(req.url).pathname.split("/").filter(Boolean);
  if (!secret || path[path.length - 1] !== secret) return json({ error: "Unauthorized" }, 401);
  try {
    const update = await req.json();
    const query = update?.pre_checkout_query;
    const token = Deno.env.get("BALE_BOT_TOKEN") || "";
    if (query?.id && token) {
      try {
        await fetch("https://tapi.bale.ai/bot" + token + "/answerPreCheckoutQuery", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pre_checkout_query_id: query.id,
            ok: false,
            error_message: "پرداخت از طریق کیف پول بله غیرفعال شده است. لطفاً از درگاه آنلاین زیبال استفاده کنید."
          }),
          signal: AbortSignal.timeout(10000)
        });
      } catch (error) {
        console.error("Could not reject legacy Bale pre-checkout", error);
      }
    }
    if (update?.message?.successful_payment) {
      console.error("Ignored a legacy Bale successful_payment update after payment shutdown.");
    }
    return json({ ok: true, payment_method_disabled: true });
  } catch (error) {
    console.error("Disabled Bale webhook handler", error);
    return json({ ok: true, payment_method_disabled: true });
  }
});
