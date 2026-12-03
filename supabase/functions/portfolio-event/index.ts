import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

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
    const body = await req.json();
    const action = String(body.action || "");
    const visitorId = String(body.visitor_id || "").slice(0, 80);
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(visitorId)) {
      return json({ error: "Invalid visitor token." }, 400);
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
  } catch {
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
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });
  if (!response.ok) console.error("Email notification failed:", await response.text());
}
