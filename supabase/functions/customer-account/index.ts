import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

async function notifyTelegram(text: string, photoUrl?: string) {
  const bot = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
  const chat = Deno.env.get("TELEGRAM_CHAT_ID") || "";
  if (!bot || !chat) { console.error("Telegram notification secrets missing"); return false; }
  try {
    const method = photoUrl ? "sendPhoto" : "sendMessage";
    const payload = photoUrl
      ? { chat_id: chat, photo: photoUrl, caption: text.slice(0, 1000) }
      : { chat_id: chat, text, disable_web_page_preview: true };
    const response = await fetch("https://api.telegram.org/bot" + bot + "/" + method, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(12000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true) {
      console.error("Telegram notification failed", result?.description || response.status);
      return false;
    }
    return true;
  } catch (error) { console.error("Telegram notification error", error); return false; }
}


Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return out({ error: "Method not allowed" }, 405, origin);
  if (!ALLOWED.has(origin)) return out({ error: "Origin not allowed" }, 403, origin);

  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!token || !url || !anon || !service) return out({ error: "نشست کاربری معتبر نیست." }, 401, origin);

    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user?.id || !user.email) return out({ error: "برای ادامه وارد حساب کاربری شو." }, 401, origin);
    if (!user.email_confirmed_at) return out({ error: "برای دسترسی به مکاتبات، ابتدا ایمیل حساب کاربری را تأیید کن." }, 403, origin);

    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const email = user.email.trim().toLowerCase();
    const emailPattern = email.replace(/[\\%_]/g, "\\$&");
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "dashboard");

    // Create a short-lived, authenticated download URL for a file belonging to this customer.
    if (action === "download_project_file") {
      const fileId = String(body?.file_id || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(fileId))
        return out({ error: "شناسه رسید معتبر نیست." }, 400, origin);
      const { data: file, error: fileError } = await db.from("project_files")
        .select("id,project_id,file_path,file_name,file_type")
        .eq("id", fileId).maybeSingle();
      if (fileError) throw fileError;
      if (!file || (file.file_type && file.file_type !== "upload"))
        return out({ error: "فایل موردنظر پیدا نشد یا قابل دریافت نیست." }, 404, origin);
      const { data: ownedProject, error: ownerError } = await db.from("client_projects")
        .select("id").eq("id", file.project_id).ilike("client_email", emailPattern).maybeSingle();
      if (ownerError) throw ownerError;
      if (!ownedProject) return out({ error: "اجازه دسترسی به این فایل را نداری." }, 403, origin);
      if (!file.file_path) return out({ error: "مسیر فایل ثبت نشده است." }, 404, origin);
      const { data: signed, error: signedError } = await db.storage
        .from("project-deliverables").createSignedUrl(file.file_path, 300, { download: false });
      if (signedError || !signed?.signedUrl) throw signedError || new Error("ساخت لینک امن فایل انجام نشد.");
      return out({ ok: true, signed_url: signed.signedUrl, file_name: file.file_name || "receipt" }, 200, origin);
    }

    if (action === "apply_project_discount") {
      const projectId = String(body?.project_id || "").trim();
      const code = String(body?.code || "").trim().toUpperCase().slice(0,32);
      if (!/^[0-9a-f-]{36}$/i.test(projectId) || (code && !/^[A-Z0-9_-]{3,32}$/.test(code)))
        return out({ error: "شناسه پروژه یا کد تخفیف معتبر نیست." }, 400, origin);
      const { data: discount, error: discountError } = await db.rpc("apply_project_discount", {
        p_project_id: projectId, p_customer_email: email, p_code: code || null
      });
      if (discountError) {
        const message = String(discountError.message || "");
        return out({ error: message.includes("این پروژه") || message.includes("تخفیف") || message.includes("کد") || message.includes("پرداخت") || message.includes("دامنه") || message.includes("مرحله") ? message : "بررسی و اعمال تخفیف انجام نشد. دوباره تلاش کن." }, 400, origin);
      }
      if (!discount?.ok) return out({ error: "تخفیفی برای این پروژه قابل اعمال نیست." }, 400, origin);
      return out({ ok: true, discount }, 200, origin);
    }

    if (action === "accept_order_offer") {
      const orderId = String(body?.order_id || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || body?.accept_offer !== true)
        return out({ error: "برای پذیرش پیشنهاد، تأیید صریح و سفارش معتبر لازم است." }, 400, origin);
      const { data: order, error: orderError } = await db.from("client_orders")
        .select("id,tracking_code,status,quoted_price,offer_accepted_at,project_id")
        .eq("id", orderId).ilike("client_email", emailPattern).maybeSingle();
      if (orderError) throw orderError;
      if (!order) return out({ error: "این سفارش به حساب کاربری شما تعلق ندارد." }, 404, origin);
      if (order.project_id) return out({ error: "این سفارش قبلاً به پروژه تبدیل شده است." }, 409, origin);
      if (!["awaiting_customer","ready_to_convert","approved"].includes(order.status))
        return out({ error: "این سفارش هنوز در مرحله پذیرش پیشنهاد نیست." }, 409, origin);
      if (order.offer_accepted_at) return out({ error: "پیشنهاد این سفارش قبلاً پذیرفته شده است." }, 409, origin);
      if (!(Number(order.quoted_price) > 0)) return out({ error: "مبلغ نهایی هنوز از سوی استودیو اعلام نشده است." }, 409, origin);
      const now = new Date().toISOString(), early = body?.early_start_consent === true;
      const { data: updated, error: updateError } = await db.from("client_orders").update({
        status: "approved", offer_accepted_at: now, offer_terms_version: "2026-11-09-account-v1",
        early_start_consent: early, early_start_consent_at: early ? now : null, updated_at: now
      }).eq("id", orderId).ilike("client_email", emailPattern)
        .in("status", ["awaiting_customer","ready_to_convert","approved"])
        .is("offer_accepted_at", null).is("project_id", null)
        .select("id,status,offer_accepted_at,offer_terms_version,early_start_consent").maybeSingle();
      if (updateError) throw updateError;
      if (!updated) return out({ error: "وضعیت سفارش تغییر کرده است؛ صفحه را تازه‌سازی کن." }, 409, origin);
      const eventText = early
        ? "مشتری از حساب کاربری، پیشنهاد نهایی را پذیرفت و جداگانه با شروع زودهنگام خدمت موافقت کرد."
        : "مشتری از حساب کاربری، پیشنهاد نهایی را پذیرفت. شروع اجرا تا پایان مهلت قانونی انصراف، در موارد قابل اعمال، متوقف می‌ماند.";
      const { error: eventError } = await db.from("client_order_events").insert({
        order_id: orderId, status: "approved", public_message: eventText
      });
      if (eventError) throw eventError;
      return out({ ok: true, order: updated }, 200, origin);
    }

    if (action === "create_web_order") {
      const fullName = String(body?.client_name || user.user_metadata?.full_name || "").trim().slice(0,120);
      const phone = String(body?.phone || user.user_metadata?.phone || "").trim().slice(0,40);
      const category = String(body?.category || "").trim().slice(0,100);
      const siteType = String(body?.site_type || "").trim().slice(0,80);
      const pageCount = String(body?.page_count || "").trim().slice(0,40);
      const timeline = String(body?.timeline || "").trim().slice(0,40);
      const budget = String(body?.budget || "").trim().slice(0,80);
      const description = String(body?.description || "").trim();
      const websiteAddress = String(body?.website_address || "").trim().slice(0,500);
      const websiteName = String(body?.website_name || "").trim().slice(0,180);
      const domain = String(body?.domain || "").trim().slice(0,40);
      const wheelDiscountCode = String(body?.discount_code || "").trim().toUpperCase().slice(0,32);
      const references = Array.isArray(body?.references) ? body.references.map((x:any)=>String(x||"").trim().slice(0,180)).filter(Boolean).slice(0,30) : [];
      const options = body?.options && typeof body.options === "object" ? body.options : {};
      const accepted = body?.terms_accepted === true;
      if (fullName.length < 2 || phone.length < 7 || !category || !siteType || !pageCount || !timeline || !budget || description.length < 30 || description.length > 8000 || !websiteName || !accepted)
        return out({ error: "اطلاعات ضروری کامل نیست. توضیحات باید بین ۳۰ تا ۸۰۰۰ نویسه باشد و تأیید شرایط نیز لازم است." }, 400, origin);
      if (websiteAddress && !/^https?:\/\//i.test(websiteAddress))
        return out({ error: "آدرس وب‌سایت باید با https:// یا http:// شروع شود." }, 400, origin);
      for (const link of references) {
        if (!/^https?:\/\//i.test(link)) return out({ error: "هر لینک نمونه باید با https:// یا http:// شروع شود." }, 400, origin);
      }
      const domainOptions = [".ir",".com",".co",".ae",".beauty",".blog",".digital",".homes",".info",".io",".kids",".lol",".mom",".net",".pics",".pro",".shop",".world",".xyz"];
      if (domain && !domainOptions.includes(domain)) return out({ error: "پسوند دامنه انتخاب‌شده معتبر نیست." }, 400, origin);
      const optionKeys = ["admin_panel","blog","multilingual","seo","ssl","google_maps"];
      const safeOptions:any = {};
      for (const key of optionKeys) safeOptions[key] = options[key] === true;
      const metadata = "اطلاعات تکمیلی فرم سفارش وب‌سایت:\\n" + JSON.stringify({category,site_type:siteType,page_count:pageCount,timeline,budget,website_address:websiteAddress,website_name:websiteName,domain,references,options:safeOptions});
      if (metadata.length > 8000) return out({ error: "مجموع اطلاعات تکمیلی بیش از حد مجاز است؛ تعداد لینک‌ها یا طول آدرس‌ها را کمتر کن." }, 400, origin);
      let wheelDiscount:any = null;
      if (wheelDiscountCode) {
        const { data: redeemed, error: redeemError } = await db.rpc("redeem_discount_code", {
          p_code: wheelDiscountCode, p_service: "طراحی وب‌سایت", p_user_id: user.id
        });
        const row = Array.isArray(redeemed) ? redeemed[0] : redeemed;
        if (redeemError || !row) return out({ error: "این کد تخفیف برای حساب شما یا سفارش طراحی وب‌سایت معتبر نیست، یا قبلاً استفاده شده است." }, 400, origin);
        wheelDiscount = row;
      }
      const privateKey = Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,"0")).join("");
      const keyHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(privateKey)))).map(x=>x.toString(16).padStart(2,"0")).join("");
      const makeCode = () => "ORD-" + Array.from(crypto.getRandomValues(new Uint8Array(6))).map(x=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x%32]).join("");
      let trackingCode = makeCode();
      let inserted:any = null;
      let insertError:any = null;
      for (let attempt=0; attempt<5; attempt++) {
        const result = await db.from("client_orders").insert({
          tracking_code: trackingCode, user_id: user.id, access_token_hash: keyHash,
          client_name: fullName, contact_info: phone, client_email: email,
          service: "طراحی وب‌سایت — " + category,
          title: ("درخواست طراحی وب‌سایت: " + websiteName).slice(0,180),
          details: description, budget,
          internal_notes: metadata,
          status: "new", services: ["طراحی وب‌سایت", category],
          terms_accepted: true, terms_version: "web-design-order-v1",
          terms_accepted_at: new Date().toISOString(),
          discount_code: wheelDiscount?.discount_code || "", discount_percent: Number(wheelDiscount?.discount_percent || 0), discount_source: wheelDiscount ? "lucky_wheel" : ""
        }).select("id,tracking_code,title,created_at").single();
        inserted = result.data; insertError = result.error;
        if (!insertError) break;
        if (insertError.code !== "23505") break;
        trackingCode = makeCode();
      }
      if (insertError || !inserted) {
        if (wheelDiscount) await db.rpc("release_discount_code", { p_code: wheelDiscount.discount_code });
        console.error("web order insert", insertError);
        return out({ error: "ثبت سفارش انجام نشد. کمی بعد دوباره تلاش کن." }, 500, origin);
      }
      const { error: credentialError } = await db.rpc("store_customer_tracking_credential", {
        p_owner_email: email, p_item_type: "order", p_tracking_code: trackingCode,
        p_source_id: inserted.id, p_private_key: privateKey
      });
      if (credentialError) {
        await db.from("client_orders").delete().eq("id", inserted.id);
        if (wheelDiscount) await db.rpc("release_discount_code", { p_code: wheelDiscount.discount_code });
        console.error("web order credential vault", credentialError);
        return out({ error: "ساخت امن اطلاعات پیگیری انجام نشد؛ سفارش ثبت نشد. دوباره تلاش کن." }, 500, origin);
      }
      const { error: eventError } = await db.from("client_order_events").insert({
        order_id: inserted.id, status: "new",
        public_message: "درخواست طراحی وب‌سایت شما با موفقیت ثبت شد و برای بررسی به مدیریت ارسال شد."
      });
      if (eventError) {
        await db.from("client_orders").delete().eq("id", inserted.id);
        await db.from("customer_tracking_credentials").delete().eq("item_type","order").eq("tracking_code",trackingCode);
        if (wheelDiscount) await db.rpc("release_discount_code", { p_code: wheelDiscount.discount_code });
        console.error("web order event insert", eventError);
        return out({ error: "ثبت تاریخچه سفارش انجام نشد؛ سفارش ثبت نشد. دوباره تلاش کن." }, 500, origin);
      }
      await notifyTelegram("🖥 درخواست طراحی وب‌سایت جدید | Alishams Studio\\n\\n👤 مشتری: " + fullName + "\\n📧 ایمیل: " + email + "\\n📞 تماس: " + phone + "\\n🔎 کد پیگیری: " + trackingCode + "\\n🌐 وب‌سایت: " + websiteName + "\\n🧩 موضوع: " + category + "\\n💰 بودجه: " + budget + "\\n\\n🔗 پنل سفارش‌ها: https://alishams.ir/admin-panel.html");
      return out({ ok: true, order: { ...inserted, discount_code: wheelDiscount?.discount_code || null, discount_percent: Number(wheelDiscount?.discount_percent || 0) }, credential: { item_type: "order", tracking_code: trackingCode, private_key: privateKey } }, 201, origin);
    }




    if (action === "rate_communication_request") {
      const requestId = String(body?.request_id || "").trim();
      const rating = Number(body?.rating);
      if (!/^[0-9a-f-]{36}$/i.test(requestId) || !Number.isInteger(rating) || rating < 1 || rating > 4)
        return out({ error: "درخواست یا امتیاز معتبر نیست." }, 400, origin);
      const { data: request, error: requestError } = await db.from("communication_requests")
        .select("id,tracking_code,subject,status,sender_email")
        .eq("id", requestId).eq("account_user_id", user.id).maybeSingle();
      if (requestError) throw requestError;
      if (!request)
        return out({ error: "این درخواست به حساب شما تعلق ندارد." }, 404, origin);
      const { data: ownerReply, error: replyError } = await db.from("communication_messages")
        .select("id").eq("request_id", request.id).eq("sender_type", "owner").limit(1);
      if (replyError) throw replyError;
      if (!ownerReply?.length) return out({ error: "پس از دریافت پاسخ پشتیبانی می‌توانی امتیاز ثبت کنی." }, 409, origin);
      const ratedAt = new Date().toISOString();
      const { error: saveError } = await db.from("communication_requests")
        .update({ customer_rating: rating, customer_rating_at: ratedAt }).eq("id", request.id);
      if (saveError) throw saveError;
      await notifyTelegram("⭐ ارزیابی پاسخ پشتیبانی | Alishams Studio\\n\\n🔎 کد پیگیری: " + String(request.tracking_code || request.id) + "\\n📌 موضوع: " + String(request.subject || "درخواست پشتیبانی") + "\\n👤 ایمیل مشتری: " + email + "\\n⭐ امتیاز: " + rating + " از ۴");
      return out({ ok: true, rating, rated_at: ratedAt }, 200, origin);
    }

    if (["project_message","request_revision","submit_review"].includes(action)) {
      const projectId = String(body?.project_id || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) return out({ error: "شناسه پروژه معتبر نیست." }, 400, origin);
      const { data: project, error: projectError } = await db.from("client_projects").select("id,title,status,client_name,client_email").eq("id", projectId).ilike("client_email", emailPattern).maybeSingle();
      if (projectError || !project || String(project.client_email || "").trim().toLowerCase() !== email) return out({ error: "این پروژه به حساب شما تعلق ندارد." }, 404, origin);
      if (action === "project_message") {
        const message = String(body?.message || "").trim();
        if (!message || message.length > 5000) return out({ error: "پیام باید بین ۱ تا ۵۰۰۰ نویسه باشد." }, 400, origin);
        const { error } = await db.from("project_messages").insert({ project_id: project.id, sender_type: "customer", message_body: message });
        if (error) throw error;
        const { error: ne } = await db.from("project_notifications").insert({ project_id: project.id, recipient_type: "admin", notification_type: "customer_message", title: "پیام جدید مشتری", body: project.title + " — " + message.slice(0,180) });
        if (ne) throw ne;
        await notifyTelegram("💬 پیام جدید مشتری | Alishams Studio\\n\\n👤 مشتری: " + String(project.client_name || "نامشخص") + "\\n📁 پروژه: " + project.title + "\\n📧 ایمیل: " + email + "\\n\\n📝 پیام:\\n" + message.slice(0,3000) + "\\n\\n🔗 پنل مدیریت پروژه‌ها: https://alishams.ir/admin-projects.html");
        return out({ ok: true }, 201, origin);
      }
      if (action === "request_revision") {
        const request = String(body?.request || "").trim();
        if (request.length < 5 || request.length > 5000) return out({ error: "توضیح اصلاح باید بین ۵ تا ۵۰۰۰ نویسه باشد." }, 400, origin);
        if (project.status !== "completed") return out({ error: "ثبت درخواست اصلاح پس از تکمیل پروژه امکان‌پذیر است." }, 409, origin);
        const { data: existing } = await db.from("project_revision_requests").select("id").eq("project_id", project.id).in("status", ["pending","in_review"]).limit(1);
        if (existing?.length) return out({ error: "برای این پروژه یک درخواست اصلاح در حال بررسی دارید." }, 409, origin);
        const { data, error } = await db.from("project_revision_requests").insert({ project_id: project.id, customer_email: email, request_body: request }).select("id").single();
        if (error) throw error;
        const { error: ne } = await db.from("project_notifications").insert({ project_id: project.id, recipient_type: "admin", notification_type: "revision_request", title: "درخواست اصلاح جدید", body: project.title + " — " + request.slice(0,180) });
        if (ne) throw ne;
        return out({ ok: true, request_id: data.id }, 201, origin);
      }
      if (action === "submit_review") {
        const rating = Number(body?.rating), review = String(body?.review || "").trim();
        if (project.status !== "completed") return out({ error: "امتیازدهی پس از تکمیل پروژه فعال می‌شود." }, 409, origin);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5 || review.length > 2000) return out({ error: "امتیاز یا متن دیدگاه معتبر نیست." }, 400, origin);
        const displayName = String(user.user_metadata?.full_name || project.client_name || "مشتری").trim().slice(0,120);
        const { error } = await db.from("project_reviews").upsert({ project_id: project.id, customer_email: email, display_name: displayName, rating, review_text: review, is_approved: false, is_featured: false, updated_at: new Date().toISOString() }, { onConflict: "project_id" });
        if (error) throw error;
        const { error: ne } = await db.from("project_notifications").insert({ project_id: project.id, recipient_type: "admin", notification_type: "project_review", title: "امتیاز جدید پروژه", body: project.title + " — " + rating + " از ۵" });
        if (ne) throw ne;
        return out({ ok: true, pending_approval: true }, 201, origin);
      }
    }
    if (action === "upload_payment_receipt") {
      const projectId = String(body?.project_id || "").trim();
      const mime = String(body?.mime_type || "").toLowerCase();
      const base64 = String(body?.image_base64 || "");
      const allowed = new Set(["image/jpeg","image/png","image/webp"]);
      if (!/^[0-9a-f-]{36}$/i.test(projectId) || !allowed.has(mime) || !base64 || base64.length > 7_000_000)
        return out({ error: "تصویر معتبر نیست. فقط JPG، PNG یا WebP تا حجم ۵ مگابایت پذیرفته می‌شود." }, 400, origin);
      const { data: project, error: projectError } = await db.from("client_projects").select("id,title,client_name,client_email").eq("id", projectId).ilike("client_email", emailPattern).maybeSingle();
      if (projectError || !project || String(project.client_email || "").trim().toLowerCase() !== email)
        return out({ error: "این پروژه به حساب شما تعلق ندارد." }, 404, origin);
      const raw = base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
      let bytes: Uint8Array;
      try { const binary = atob(raw); bytes = new Uint8Array(binary.length); for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i); }
      catch { return out({ error: "خواندن تصویر انجام نشد." }, 400, origin); }
      if (!bytes.length || bytes.length > 5*1024*1024) return out({ error: "حجم تصویر باید حداکثر ۵ مگابایت باشد." }, 400, origin);
      const ext = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
      const path = projectId + "/receipts/" + crypto.randomUUID() + "." + ext;
      const { error: uploadError } = await db.storage.from("project-deliverables").upload(path, bytes, { contentType: mime, upsert: false });
      if (uploadError) throw uploadError;
      const { data: file, error: insertError } = await db.from("project_files").insert({
        project_id: projectId, file_path: path, file_name: "رسید کارت‌به‌کارت." + ext,
        description: "رسید پرداخت کارت‌به‌کارت — در انتظار اعتبارسنجی مدیر",
        mime_type: mime, file_size: bytes.length, is_invoice: false, file_type: "upload"
      }).select("id,project_id,file_path,file_name,description,mime_type,file_size,is_invoice,created_at,file_type").single();
      if (insertError) { await db.storage.from("project-deliverables").remove([path]); throw insertError; }
      const { error: notifyError } = await db.from("project_notifications").insert({
        project_id: projectId, recipient_type: "admin", notification_type: "payment_receipt",
        title: "رسید کارت‌به‌کارت جدید", body: project.title + " — " + project.client_name + " یک تصویر رسید پرداخت ارسال کرده است."
      });
      if (notifyError) console.error("receipt notification", notifyError);
      const { data: signedReceipt, error: signedReceiptError } = await db.storage.from("project-deliverables").createSignedUrl(path, 86400);
      const receiptLink = !signedReceiptError && signedReceipt?.signedUrl ? "\\n🖼 مشاهده رسید (اعتبار ۲۴ ساعت): " + signedReceipt.signedUrl : "";
      await notifyTelegram("💳 رسید کارت‌به‌کارت جدید | Alishams Studio\\n\\n👤 مشتری: " + String(project.client_name || "نامشخص") + "\\n📁 پروژه: " + project.title + "\\n📧 ایمیل: " + email + "\\n🕒 وضعیت: در انتظار اعتبارسنجی مدیر" + receiptLink + "\\n\\n🔗 پنل مدیریت پروژه‌ها: https://alishams.ir/admin-projects.html");
      return out({ ok: true, file_id: file.id, created_at: file.created_at }, 201, origin);
    }

    if (action === "push_config") {
      const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
      return out({ ok: true, enabled: !!publicKey, public_key: publicKey }, 200, origin);
    }
    if (action === "save_push_subscription") {
      const sub = body?.subscription;
      const endpoint = String(sub?.endpoint || "");
      const p256dh = String(sub?.keys?.p256dh || "");
      const authSecret = String(sub?.keys?.auth || "");
      if (!endpoint.startsWith("https://") || endpoint.length > 2048 || !p256dh || !authSecret || p256dh.length > 256 || authSecret.length > 256)
        return out({ error: "اطلاعات اشتراک اعلان معتبر نیست." }, 400, origin);
      const { error } = await db.from("customer_push_subscriptions").upsert({
        user_id: user.id, email, endpoint, p256dh, auth_secret: authSecret,
        user_agent: String(req.headers.get("user-agent") || "").slice(0,500),
        updated_at: new Date().toISOString()
      }, { onConflict: "endpoint" });
      if (error) throw error;
      return out({ ok: true }, 201, origin);
    }
    if (action === "remove_push_subscription") {
      const endpoint = String(body?.endpoint || "");
      if (!endpoint.startsWith("https://")) return out({ error: "نشانی اشتراک معتبر نیست." }, 400, origin);
      const { error } = await db.from("customer_push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", endpoint);
      if (error) throw error;
      return out({ ok: true }, 200, origin);
    }
    if (action === "mark_notification_read") {
      const ids = Array.isArray(body?.notification_ids) ? body.notification_ids.filter((x: any) => /^[0-9a-f-]{36}$/i.test(String(x))) : [];
      if (!ids.length || ids.length > 500) return out({ error: "اعلان معتبری انتخاب نشده است." }, 400, origin);
      const { data: ownedProjects, error: ownedError } = await db.from("client_projects").select("id").ilike("client_email", emailPattern);
      if (ownedError) throw ownedError;
      const ownedIds = (ownedProjects || []).map((p: any) => p.id);
      const now = new Date().toISOString();
      const { error: projectReadError } = ownedIds.length
        ? await db.from("project_notifications").update({ read_at: now }).in("id", ids).in("project_id", ownedIds).eq("recipient_type", "customer")
        : { error: null };
      if (projectReadError) throw projectReadError;
      const { error: accountReadError } = await db.from("account_notifications").update({ read_at: now }).in("id", ids).eq("user_id", user.id);
      if (accountReadError) throw accountReadError;
      return out({ ok: true }, 200, origin);
    }

    if (action === "download_project_file") {
      const fileId = String(body?.file_id || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(fileId)) return out({ error: "شناسه فایل معتبر نیست." }, 400, origin);
      const { data: file, error: fileError } = await db.from("project_files").select("id,project_id,file_path,file_name,file_type").eq("id", fileId).maybeSingle();
      if (fileError || !file) return out({ error: "فایل پیدا نشد." }, 404, origin);
      if ((file.file_type || "upload") !== "upload") return out({ error: "این مورد فایل دانلودی نیست." }, 400, origin);
      const { data: project, error: projectError } = await db.from("client_projects").select("id").eq("id", file.project_id).ilike("client_email", emailPattern).maybeSingle();
      if (projectError || !project) return out({ error: "دسترسی به این فایل مجاز نیست." }, 403, origin);
      const { data: signed, error: signedError } = await db.storage.from("project-deliverables").createSignedUrl(file.file_path, 120, { download: file.file_name });
      if (signedError || !signed?.signedUrl) return out({ error: "ساخت لینک دانلود انجام نشد." }, 500, origin);
      return out({ ok: true, signed_url: signed.signedUrl, file_name: file.file_name }, 200, origin);
    }

    if (action === "rotate_credential") {
      const itemType = String(body?.item_type || "");
      const trackingCode = String(body?.tracking_code || "").trim();
      if (!["order", "project", "conversation"].includes(itemType) || !trackingCode || trackingCode.length > 80)
        return out({ error: "نوع یا کد پیگیری معتبر نیست." }, 400, origin);

      const table = itemType === "order" ? "client_orders" : itemType === "project" ? "client_projects" : "communication_requests";
      const emailColumn = itemType === "conversation" ? "sender_email" : "client_email";
      const hashColumn = itemType === "project" ? "access_key_hash" : "access_token_hash";
      const { data: record, error: recordError } = await db.from(table)
        .select("id,tracking_code," + emailColumn).eq("tracking_code", trackingCode)
        .ilike(emailColumn, emailPattern).maybeSingle();
      if (recordError) {
        console.error("credential rotation lookup", recordError);
        return out({ error: "بررسی مورد پیگیری انجام نشد." }, 500, origin);
      }
      if (!record || String((record as any)[emailColumn] || "").trim().toLowerCase() !== email)
        return out({ error: "این مورد پیگیری به حساب شما تعلق ندارد." }, 404, origin);

      const privateKey = Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x => x.toString(16).padStart(2, "0")).join("");
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(privateKey)))).map(x => x.toString(16).padStart(2, "0")).join("");
      const { error: vaultError } = await db.rpc("store_customer_tracking_credential", {
        p_owner_email: email, p_item_type: itemType, p_tracking_code: trackingCode,
        p_source_id: (record as any).id, p_private_key: privateKey
      });
      if (vaultError) {
        console.error("credential vault save", vaultError);
        return out({ error: "ذخیره کلید جدید انجام نشد؛ کلید قبلی همچنان معتبر است." }, 500, origin);
      }
      const { error: updateError } = await db.from(table).update({ [hashColumn]: hash }).eq("id", (record as any).id);
      if (updateError) {
        await db.from("customer_tracking_credentials").delete().eq("item_type", itemType).eq("tracking_code", trackingCode);
        console.error("credential rotation update", updateError);
        return out({ error: "صدور کلید جدید انجام نشد؛ کلید قبلی همچنان معتبر است." }, 500, origin);
      }
      return out({ ok: true, credential: { item_type: itemType, tracking_code: trackingCode, private_key: privateKey } }, 200, origin);
    }

    if (action === "reply") {
      const requestId = String(body?.request_id || "");
      const message = String(body?.message || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(requestId) || message.length < 1 || message.length > 5000)
        return out({ error: "متن پیام یا شناسه گفت‌وگو معتبر نیست." }, 400, origin);

      const { data: request, error: requestError } = await db.from("communication_requests")
        .select("id,sender_email,status").eq("id", requestId).eq("account_user_id", user.id).maybeSingle();
      if (requestError) {
        console.error("customer-account reply lookup", requestError);
        return out({ error: "بررسی گفت‌وگو انجام نشد." }, 500, origin);
      }
      if (!request)
        return out({ error: "این گفت‌وگو به حساب شما تعلق ندارد." }, 404, origin);

      const { error: insertError } = await db.from("communication_messages")
        .insert({ request_id: request.id, sender_type: "visitor", message_body: message });
      if (insertError) {
        console.error("customer-account reply insert", insertError);
        return out({ error: "ارسال پیام انجام نشد. دوباره تلاش کن." }, 500, origin);
      }
      const { error: updateError } = await db.from("communication_requests")
        .update({ updated_at: new Date().toISOString(), status: request.status === "answered" ? "in_progress" : request.status })
        .eq("id", request.id);
      if (updateError) console.error("customer-account reply status update", updateError);
      await notifyTelegram("📨 پاسخ جدید در مرکز گفت‌وگو | Alishams Studio\\n\\n👤 ایمیل: " + email + "\\n🔎 کد پیگیری: " + String(requestId) + "\\n\\n💬 پیام:\\n" + message.slice(0,3000) + "\\n\\n🔗 مرکز مکاتبات: https://alishams.ir/contact-center.html");
      return out({ ok: true }, 201, origin);
    }

    if (action !== "dashboard") return out({ error: "عملیات ناشناخته است." }, 400, origin);

    const [ordersR, projectsR, requestsR] = await Promise.all([
      db.from("client_orders")
        .select("id,tracking_code,client_name,service,title,budget,status,quoted_price,discount_code,discount_percent,discount_amount,payable_amount,eta_date,public_message,project_id,created_at,updated_at,offer_accepted_at,offer_terms_version,early_start_consent")
        .ilike("client_email", emailPattern).order("created_at", { ascending: false }).limit(100),
      db.from("client_projects")
        .select("id,tracking_code,client_name,title,description,status,progress,total_price,service,services,discount_code,discount_percent,discount_amount,plus_discount_applied,discount_redeemed,created_at,updated_at,target_date")
        .ilike("client_email", emailPattern).order("updated_at", { ascending: false }).limit(100),
      db.from("communication_requests")
        .select("id,tracking_code,sender_name,sender_email,subject,category,status,customer_rating,customer_rating_at,created_at,updated_at,account_user_id")
        .eq("account_user_id", user.id).order("created_at", { ascending: false }).limit(100)
    ]);
    if (ordersR.error || projectsR.error || requestsR.error) {
      console.error("customer-account query", ordersR.error, projectsR.error, requestsR.error);
      return out({ error: "دریافت اطلاعات حساب انجام نشد. کمی بعد دوباره تلاش کن." }, 500, origin);
    }

    const orders = ordersR.data || [];
    const projects = projectsR.data || [];
    const requests = requestsR.data || [];
    const { data: credentialRows, error: credentialsError } = await db.rpc("list_customer_tracking_credentials", { p_owner_email: email });
    if (credentialsError) {
      console.error("customer-account credentials query", credentialsError);
      return out({ error: "دریافت کدها و کلیدهای پیگیری انجام نشد. کمی بعد دوباره تلاش کن." }, 500, origin);
    }
    const credentials = (credentialRows || []).map((c: any) => {
      const type = String(c.item_type || "");
      const code = String(c.tracking_code || "");
      const record = type === "order" ? orders.find((x: any) => x.tracking_code === code)
        : type === "project" ? projects.find((x: any) => x.tracking_code === code)
        : requests.find((x: any) => x.tracking_code === code);
      return { item_type: type, tracking_code: code, private_key: c.private_key || null,
        updated_at: c.updated_at || null,
        title: record ? (type === "conversation" ? record.subject : record.title) : (type === "order" ? "سفارش" : type === "project" ? "پروژه" : "گفت‌وگو") };
    });
    // Keep legacy records visible even when their private key was never stored.
    const known = new Set(credentials.map((c: any) => c.item_type + ":" + c.tracking_code));
    for (const [type, rows] of [["order", orders], ["project", projects], ["conversation", requests]] as any) {
      for (const row of rows) {
        const key = type + ":" + String(row.tracking_code || "");
        if (row.tracking_code && !known.has(key)) credentials.push({
          item_type: type, tracking_code: row.tracking_code, private_key: null,
          updated_at: row.updated_at || row.created_at || null,
          title: type === "conversation" ? row.subject : row.title
        });
      }
    }
    const requestIds = requests.map((r: any) => r.id);
    const orderIds = orders.map((r: any) => r.id);
    const projectIds = projects.map((r: any) => r.id);
    const [messagesR, eventsR, paymentsR, historyR, projectFilesR, projectMessagesR, notificationsR, accountNotificationsR, revisionsR, reviewsR] = await Promise.all([
      requestIds.length ? db.from("communication_messages").select("id,request_id,sender_type,message_body,message_kind,caption,created_at").in("request_id", requestIds).order("created_at", { ascending: true }).limit(500) : Promise.resolve({ data: [], error: null }),
      orderIds.length ? db.from("client_order_events").select("id,order_id,status,public_message,created_at").in("order_id", orderIds).order("created_at", { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
      projectIds.length ? db.from("project_payments").select("id,project_id,amount,paid_at,method,note,confirmed,payment_intent_id,zibal_transaction_id").in("project_id", projectIds).order("paid_at", { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
      projectIds.length ? db.from("project_status_history").select("id,project_id,status,progress,note,created_at").in("project_id", projectIds).order("created_at", { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
      projectIds.length ? db.from("project_files").select("id,project_id,file_name,description,mime_type,file_size,is_invoice,created_at,file_type,content,external_url").in("project_id", projectIds).order("created_at", { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
      projectIds.length ? db.from("project_messages").select("id,project_id,sender_type,message_body,created_at").in("project_id", projectIds).order("created_at", { ascending: true }).limit(1000) : Promise.resolve({ data: [], error: null }),
      projectIds.length ? db.from("project_notifications").select("id,project_id,notification_type,title,body,read_at,created_at").in("project_id", projectIds).eq("recipient_type","customer").order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
      db.from("account_notifications").select("id,source,title,body,read_at,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(300),
      projectIds.length ? db.from("project_revision_requests").select("id,project_id,request_body,status,admin_response,created_at,updated_at").in("project_id", projectIds).order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
      projectIds.length ? db.from("project_reviews").select("id,project_id,rating,review_text,is_approved,created_at,updated_at").in("project_id", projectIds).limit(300) : Promise.resolve({ data: [], error: null })
    ]);
    if (messagesR.error || eventsR.error || paymentsR.error || historyR.error || projectFilesR.error || projectMessagesR.error || notificationsR.error || accountNotificationsR.error || revisionsR.error || reviewsR.error) {
      console.error("customer-account detail query", messagesR.error, eventsR.error, paymentsR.error, historyR.error, projectFilesR.error, projectMessagesR.error, notificationsR.error, accountNotificationsR.error, revisionsR.error, reviewsR.error);
      return out({ error: "دریافت تاریخچه جزئیات انجام نشد. کمی بعد دوباره تلاش کن." }, 500, origin);
    }

    const paymentRows = paymentsR.data || [];
    for (const project of projects) {
      const linkedOrder = orders.find((order: any) => order.project_id === project.id && order.status === "converted" && !!order.offer_accepted_at && !!order.offer_terms_version);
      const serviceText = [project.service, ...(Array.isArray(project.services) ? project.services : []), linkedOrder?.service, ...(Array.isArray(linkedOrder?.services) ? linkedOrder.services : [])].filter(Boolean).join(" ").toLowerCase();
      project.discount_eligible = !!linkedOrder && !serviceText.includes("دامنه");
      const projectPaid = paymentRows.filter((payment: any) => payment.project_id === project.id && payment.confirmed).reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0);
      project.discount_locked = projectPaid > 0 || project.discount_redeemed === true;
      if (project.discount_eligible && project.status === "awaiting_payment" && projectPaid === 0 && !project.discount_redeemed
          && !project.discount_code && !project.plus_discount_applied && Number(project.discount_amount || 0) === 0) {
        const { data: automaticDiscount, error: automaticDiscountError } = await db.rpc("apply_project_discount", {
          p_project_id: project.id, p_customer_email: email, p_code: null
        });
        if (automaticDiscountError) {
          console.error("automatic project Plus discount", automaticDiscountError.code || "unknown");
        } else if (automaticDiscount?.ok) {
          project.discount_percent = Number(automaticDiscount.discount_percent || 0);
          project.discount_amount = Number(automaticDiscount.discount_amount || 0);
          project.discount_code = automaticDiscount.discount_code || "";
          project.plus_discount_applied = automaticDiscount.plus_discount_applied === true;
        }
      }
    }

    const messageIds = (messagesR.data || []).map((m: any) => m.id);
    const { data: messageAttachments, error: messageAttachmentsError } = messageIds.length
      ? await db.from("communication_message_attachments").select("id,message_id,request_id,original_name,mime_type,size_bytes,caption,created_at").in("message_id", messageIds).order("created_at", { ascending: true })
      : { data: [], error: null };
    if (messageAttachmentsError) {
      console.error("customer-account message attachments", messageAttachmentsError);
      return out({ error: "دریافت پیوست‌های مکاتبه انجام نشد." }, 500, origin);
    }

    const [refCodeR, refInvitesR, refRewardR] = await Promise.all([
      db.from("referral_codes").select("code").eq("user_id", user.id).maybeSingle(),
      db.from("referral_attributions").select("id,status,created_at,qualified_at").eq("referrer_user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("referral_rewards").select("discount_code,discount_percent,status,created_at,redeemed_at").eq("user_id", user.id).maybeSingle()
    ]);
    if (refCodeR.error || refInvitesR.error || refRewardR.error) {
      console.error("customer-account referral query", refCodeR.error, refInvitesR.error, refRewardR.error);
      return out({ error: "دریافت اطلاعات دعوت دوستان انجام نشد." }, 500, origin);
    }
    const referral = {
      code: refCodeR.data?.code || null,
      invitations: refInvitesR.data || [],
      reward: refRewardR.data || null
    };

    // Financial records are queried server-side and strictly scoped to the authenticated user.
    const [coinByUserR, coinByEmailR, bazaarR, careByUserR, careByEmailR, zibalTransactionsR, codmOrdersR, plusPaymentIntentsR, balePaymentIntentsR, supportDonationsR] = await Promise.all([
      db.from("baladi_coin_purchase_requests").select("id,request_code,coins,diamonds,product_type,amount_toman,transaction_reference,description,status,payment_provider,payment_status,receipt_path,created_at,reviewed_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("baladi_coin_purchase_requests").select("id,request_code,coins,diamonds,product_type,amount_toman,transaction_reference,description,status,payment_provider,payment_status,receipt_path,created_at,reviewed_at").ilike("email", emailPattern).order("created_at", { ascending: false }).limit(100),
      db.from("baladi_bazaar_purchases").select("id,product_id,coins,diamonds,amount_toman,price_currency_code,price_source,order_id,status,verified_at,consumed_at,credited_at,created_at,updated_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("website_care_subscriptions").select("id,plan_key,plan_name,base_price,discount_percent,discount_amount,final_price,status,payment_status,payment_provider,starts_at,ends_at,created_at,updated_at,website_url").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("website_care_subscriptions").select("id,plan_key,plan_name,base_price,discount_percent,discount_amount,final_price,status,payment_status,payment_provider,starts_at,ends_at,created_at,updated_at,website_url").ilike("email", emailPattern).order("created_at", { ascending: false }).limit(100),
      db.from("zibal_payment_transactions").select("id,source_type,source_id,order_id,amount_toman,status,zibal_track_id,zibal_ref_number,zibal_message,verified_at,expires_at,created_at,updated_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(300),
      db.from("codm_cp_orders").select("id,package_cp,total_price,status,payment_status,payment_provider,transaction_ref,payment_date,receipt_path,created_at,updated_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("plus_payment_intents").select("id,amount_toman,status,payment_mode,provider_charge_id,bale_charge_id,paid_at,expires_at,created_at,updated_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("bale_payment_intents").select("id,project_id,amount_toman,status,payment_mode,provider_charge_id,bale_charge_id,invoice_url,paid_at,expires_at,created_at,updated_at").eq("customer_user_id", user.id).order("created_at", { ascending: false }).limit(100),
      db.from("support_donations").select("id,amount_toman,sender_name,transaction_reference,transfer_date,status,admin_note,reviewed_at,created_at,receipt_path").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100)
    ]);
    const financialErrors = [coinByUserR.error,coinByEmailR.error,bazaarR.error,careByUserR.error,careByEmailR.error,zibalTransactionsR.error,codmOrdersR.error,plusPaymentIntentsR.error,balePaymentIntentsR.error,supportDonationsR.error].filter(Boolean);
    if (financialErrors.length) {
      console.error("customer-account finance query", financialErrors);
      return out({ error: "دریافت سوابق مالی انجام نشد. کمی بعد دوباره تلاش کن." }, 500, origin);
    }
    const uniqueRows = (a: any[], b: any[]) => Array.from(new Map([...(a || []), ...(b || [])].map((row: any) => [row.id, row])).values());
    const baladiCoinRequests = await Promise.all(uniqueRows(coinByUserR.data || [], coinByEmailR.data || []).map(async (row: any) => {
      let receiptUrl: string | null = null;
      if (row.receipt_path) {
        const { data: signed } = await db.storage.from("baladi-coin-receipts").createSignedUrl(row.receipt_path, 300);
        receiptUrl = signed?.signedUrl || null;
      }
      return { ...row, receipt_available: !!row.receipt_path, receipt_url: receiptUrl, receipt_path: undefined };
    }));
    const bazaarPurchases = bazaarR.data || [];
    const websiteCareSubscriptions = uniqueRows(careByUserR.data || [], careByEmailR.data || []);
    const codmOrders = await Promise.all((codmOrdersR.data || []).map(async (row: any) => {
      let receiptUrl: string | null = null;
      if (row.receipt_path) { const { data: signed } = await db.storage.from("codm-cp-receipts").createSignedUrl(row.receipt_path, 300); receiptUrl = signed?.signedUrl || null; }
      return { ...row, receipt_available: !!row.receipt_path, receipt_url: receiptUrl, receipt_path: undefined };
    }));
    const supportDonations = await Promise.all((supportDonationsR.data || []).map(async (row: any) => {
      let receiptUrl: string | null = null;
      if (row.receipt_path) { const { data: signed } = await db.storage.from("support-donation-receipts").createSignedUrl(row.receipt_path, 300); receiptUrl = signed?.signedUrl || null; }
      return { ...row, receipt_available: !!row.receipt_path, receipt_url: receiptUrl, receipt_path: undefined };
    }));

    return out({
      ok: true,
      profile: { id: user.id, email: user.email, full_name: String(user.user_metadata?.full_name || ""), phone: String(user.user_metadata?.phone || "") },
      referral,
      orders, projects, requests, credentials,
      messages: (messagesR.data || []).map((m: any) => ({ ...m, attachments: (messageAttachments || []).filter((a: any) => a.message_id === m.id) })),
      orderEvents: eventsR.data || [],
      payments: paymentsR.data || [],
      baladiCoinRequests,
      bazaarPurchases,
      websiteCareSubscriptions,
      codmOrders,
      plusPaymentIntents: plusPaymentIntentsR.data || [],
      balePaymentIntents: balePaymentIntentsR.data || [],
      zibalTransactions: zibalTransactionsR.data || [],
      supportDonations,
      projectHistory: historyR.data || [],
      projectFiles: projectFilesR.data || [],
      projectMessages: projectMessagesR.data || [],
      notifications: [...(notificationsR.data || []).map(n => ({ ...n, source: "project" })), ...(accountNotificationsR.data || [])].sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0,500),
      revisionRequests: revisionsR.data || [],
      projectReviews: reviewsR.data || []
    }, 200, origin);
  } catch (error) {
    console.error("customer-account", error);
    return out({ error: "خطای غیرمنتظره رخ داد. دوباره تلاش کن." }, 500, origin);
  }
});