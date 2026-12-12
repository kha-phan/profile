(() => {
  "use strict";

  // Guestbook is enabled for the initial public end-to-end test.
  const GUESTBOOK_ENABLED = true;
  if (!GUESTBOOK_ENABLED) return;

  const API_URL = "https://vzzcwbjiqwfrnguzkgmj.supabase.co/functions/v1/portfolio-event";
  const SUPABASE_PUBLIC_KEY = "sb_publishable_ks_1rMqVNHIi-B49ooFMSQ_NQjpPkKz";
  const TURNSTILE_SITE_KEY = "0x4AAAAAAGeX9zie6khE8sIh";
  const form = document.getElementById("guestbook-form");
  const status = document.getElementById("guestbook-status");
  const submit = document.getElementById("guestbook-submit");
  const messages = document.getElementById("guestbook-messages");
  const widget = document.getElementById("guestbook-turnstile");
  if (!form || !status || !submit || !messages || !widget) return;

  const getVisitorId = () => {
    const key = "portfolio_visitor_v1";
    let id = localStorage.getItem(key);
    if (!/^[a-f0-9-]{36}$/i.test(id || "")) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  };

  const request = async (path, options = {}) => {
    const response = await fetch(API_URL + path, {
      ...options,
      headers: {
        apikey: SUPABASE_PUBLIC_KEY,
        ...(options.headers || {})
      },
      cache: "no-store"
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "The request could not be completed.");
    return payload;
  };

  const showComments = (items) => {
    messages.replaceChildren();
    items.forEach((item) => {
      const article = document.createElement("article");
      article.className = "glass-card rounded-xl p-5 section-hover-card";
      const author = document.createElement("p");
      author.className = "text-cyan-300 font-semibold";
      author.textContent = String(item.name || "Visitor").slice(0, 60);
      const body = document.createElement("p");
      body.className = "mt-2 text-gray-300 whitespace-pre-wrap break-words";
      body.textContent = String(item.message || "").slice(0, 1000);
      const date = document.createElement("p");
      date.className = "mt-3 text-xs text-gray-500";
      const parsed = new Date(item.created_at);
      date.textContent = Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleDateString();
      article.append(author, body, date);
      messages.append(article);
    });
  };

  let turnstileToken = "";
  let widgetId = null;
  const loadTurnstile = () => new Promise((resolve, reject) => {
    if (window.turnstile) return resolve();
    const existing = document.querySelector('script[data-turnstile-api="true"]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.turnstileApi = "true";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });

  const initialise = async () => {
    try {
      await loadTurnstile();
      widgetId = window.turnstile.render(widget, {
        sitekey: TURNSTILE_SITE_KEY,
        action: "guestbook",
        callback: (token) => { turnstileToken = token; },
        "expired-callback": () => { turnstileToken = ""; },
        "error-callback": () => { turnstileToken = ""; status.textContent = "Verification unavailable. Please refresh and try again."; }
      });
      const data = await request("");
      showComments(Array.isArray(data.comments) ? data.comments : []);
    } catch (error) {
      status.textContent = error.message || "Guestbook is temporarily unavailable.";
    }
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (!turnstileToken) {
      status.textContent = "Please complete the verification first.";
      return;
    }
    submit.disabled = true;
    status.textContent = "Sending…";
    try {
      const body = {
        action: "comment",
        visitor_id: getVisitorId(),
        name: document.getElementById("guestbook-name").value.trim(),
        email: document.getElementById("guestbook-email").value.trim(),
        message: document.getElementById("guestbook-message").value.trim(),
        website: document.getElementById("guestbook-website").value,
        turnstile_token: turnstileToken
      };
      const result = await request("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      status.textContent = result.pendingReview
        ? "Thanks! Your note was received and is waiting for moderation."
        : "Thanks!";
      form.reset();
      turnstileToken = "";
      if (widgetId !== null) window.turnstile.reset(widgetId);
    } catch (error) {
      status.textContent = error.message || "Could not send your note. Please try again.";
      turnstileToken = "";
      if (widgetId !== null) window.turnstile.reset(widgetId);
    } finally {
      submit.disabled = false;
    }
  });

  initialise();
})();
