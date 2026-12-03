import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://kha-phan.github.io";
const ALLOWED_HOSTNAME = "kha-phan.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function rateLimitKey(req: Request, action: string, visitorId = "") {
  // Hash the network identifier before storage; never persist raw IP addresses.
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const networkId = forwarded || req.headers.get("cf-connecting-ip") || visitorId || "unknown";
  const bytes = new TextEncoder().encode(`${action}:${networkId}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function enforceRateLimit(
  supabase: ReturnType<typeof createClient>,
  req: Request,
  action: string,
  visitorId = "",
  maxRequests = 10,
  windowSeconds = 60,
) {
  const key = await rateLimitKey(req, action, visitorId);
  const { data, error } = await supabase.rpc("consume_portfolio_rate_limit", {
    p_rate_key: key,
    p_max_requests: maxRequests,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("Rate-limit check failed:", error.message);
    return false; // Fail closed if the abuse-control store is unavailable.
  }
  return data === true;
}

async function verifyTurnstile(token: string) {
  const secret = Deno.env.get("TURNSTILE_SECRET");
  if (!secret || !token || token.length > 2048) return false;

  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true &&
      result.hostname === ALLOWED_HOSTNAME &&
      result.action === "guestbook";
  } catch (error) {
    console.error("Turnstile verification unavailable.");
    return false;
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) {
    return new Response("Forbidden", { status: 403 });
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  const serviceKey = secretKeysRaw
    ? (JSON.parse(secretKeysRaw) as Record<string, string>).default
    : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceKey) {
    console.error("Supabase server credentials are not configured.");
    return json({ error: "The portfolio service is not configured." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  if (req.method === "GET") {
    if (!await enforceRateLimit(supabase, req, "read", "", 60, 60)) {
      return json({ error: "Too many requests. Please try again shortly." }, 429);
    }
    const [views, likes, comments] = await Promise.all([
      supabase.from("portfolio_page_views").select("*", { count: "exact", head: true }),
      supabase.from("portfolio_likes").select("*", { count: "exact", head: true }),
      supabase.from("portfolio_comments")
        .select("name,message,created_at")
        .eq("approved", true)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (views.error || likes.error || comments.error) {
      return json({ error: "Could not load portfolio activity." }, 500);
    }
    return json({
      views: views.count ?? 0,
      likes: likes.count ?? 0,
      comments: comments.data ?? [],
    });
  }

  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return json({ error: "Content-Type must be application/json." }, 415);
    }
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).length > 12_000) {
      return json({ error: "Request is too large." }, 413);
    }
    const body = JSON.parse(rawBody);
    // Honeypot field: bots that fill this invisible field receive a harmless success response.
    if (String(body.website || "").trim()) return json({ ok: true });
    const action = String(body.action || "");
    const visitorId = String(body.visitor_id || "").slice(0, 80);
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(visitorId)) {
      return json({ error: "Invalid visitor token." }, 400);
    }

    const limits: Record<string, [number, number]> = {
      view: [60, 60],
      like: [10, 3600],
      comment: [3, 3600],
    };
    const limit = limits[action];
    if (!limit) return json({ error: "Unknown action." }, 400);
    if (!await enforceRateLimit(supabase, req, action, visitorId, limit[0], limit[1])) {
      return json({ error: "Too many requests. Please try again later." }, 429);
    }

    if (action === "view") {
      const path = String(body.path || "/").slice(0, 200);
      const { error } = await supabase.from("portfolio_page_views")
        .insert({ visitor_id: visitorId, path });
      if (error) return json({ error: "Could not record this visit." }, 500);
      return json({ ok: true });
    }

    if (action === "like") {
      const { data, error } = await supabase.from("portfolio_likes")
        .upsert({ visitor_id: visitorId }, { onConflict: "visitor_id", ignoreDuplicates: true })
        .select("id");
      if (error) return json({ error: "Could not save your like." }, 500);
      const { count } = await supabase.from("portfolio_likes").select("*", { count: "exact", head: true });
      if (data?.length) {
        await sendNotification("Someone liked your portfolio", "A visitor left a like on your personal portfolio.");
      }
      return json({ likes: count ?? 0, alreadyLiked: !data?.length });
    }

    if (action === "comment") {
      const name = String(body.name || "").trim().slice(0, 60);
      const email = String(body.email || "").trim().slice(0, 120);
      const message = String(body.message || "").trim().slice(0, 1000);
      if (!name || message.length < 3) return json({ error: "Please add your name and a short message." }, 400);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "Please check the email address." }, 400);
      }

      // Guestbook writes require a valid, single-use Cloudflare Turnstile token.
      // If the secret is not configured, comments stay disabled (fail closed).
      if (!Deno.env.get("TURNSTILE_SECRET")) {
        return json({ error: "Guestbook verification is not configured yet." }, 503);
      }
      const turnstileToken = String(body.turnstile_token || "");
      if (!await verifyTurnstile(turnstileToken)) {
        return json({ error: "Verification failed. Please try again." }, 403);
      }

      // Basic per-visitor cooldown to reduce accidental spam.
      const since = new Date(Date.now() - 60_000).toISOString();
      const recent = await supabase.from("portfolio_comments")
        .select("id").eq("visitor_id", visitorId).gte("created_at", since).limit(1);
      if (recent.data?.length) return json({ error: "Please wait a minute before sending another note." }, 429);

      const { error } = await supabase.from("portfolio_comments").insert({
        visitor_id: visitorId, name, email: email || null, message, approved: false,
      });
      if (error) return json({ error: "Could not save your note." }, 500);
      await sendNotification(
        "New portfolio guestbook message",
        `From: ${name}\nReply email: ${email || "Not provided"}\n\n${message}\n\nReview and approve it in Supabase before it appears publicly.`,
      );
      return json({ ok: true, pendingReview: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Portfolio event request failed:", error);
    return json({ error: "Invalid request." }, 400);
  }
});

async function sendNotification(subject: string, text: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const to = Deno.env.get("NOTIFY_EMAIL");
  const from = Deno.env.get("FROM_EMAIL");
  if (!apiKey || !to || !from) {
    console.warn("Email notification is not configured; event was saved.");
    return;
  }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) console.error("Email notification failed:", response.status);
  } catch (error) {
    // Notification failures must not turn a successfully stored event into a failed request.
    console.error("Email notification request failed:", error);
  }
}
