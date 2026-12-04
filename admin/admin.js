import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://vzzcwbjiqwfrnguzkgmj.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_ks_1rMqVNHIi-B49ooFMSQ_NQjpPkKz";
const API_URL = SUPABASE_URL + "/functions/v1/portfolio-event";
const REDIRECT_URL = "https://kha-phan.github.io/profile/admin.html";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
  auth: {
    storage: window.localStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce"
  }
});

const $ = (id) => document.getElementById(id);
const panels = ["login-panel", "pending-panel", "dashboard-panel"];
const showPanel = (active) => panels.forEach((id) => $(id).classList.toggle("hidden", id !== active));
const setStatus = (id, message) => { $(id).textContent = message || ""; };
let currentSession = null;

async function api(action, extra = {}) {
  if (!currentSession?.access_token) throw new Error("Your session has expired. Please sign in again.");
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLIC_KEY,
      Authorization: "Bearer " + currentSession.access_token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ action, ...extra }),
    cache: "no-store",
    credentials: "omit"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Dashboard request failed.");
    error.status = response.status;
    error.userId = result.userId;
    throw error;
  }
  return result;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function renderChart(rows) {
  const root = $("activity-chart");
  root.replaceChildren();
  const max = Math.max(1, ...rows.flatMap((row) => [row.views, row.likes, row.comments]));
  rows.forEach((row) => {
    const day = document.createElement("div");
    day.className = "day";
    const bars = document.createElement("div");
    bars.className = "bars";
    ["views", "likes", "comments"].forEach((key) => {
      const bar = document.createElement("span");
      bar.className = "bar " + key;
      bar.style.height = Math.max(2, (Number(row[key]) / max) * 100) + "%";
      bar.title = key + ": " + row[key];
      bars.append(bar);
    });
    const label = document.createElement("small");
    label.textContent = String(row.date).slice(5);
    day.append(bars, label);
    root.append(day);
  });
}

async function moderate(id, approved) {
  setStatus("dashboard-status", approved ? "Approving message…" : "Updating moderation…");
  try {
    await api("admin_moderate_comment", { id, approved });
    await loadDashboard();
  } catch (error) {
    setStatus("dashboard-status", error.message);
  }
}

async function removeComment(id) {
  if (!window.confirm("Permanently delete this message?")) return;
  setStatus("dashboard-status", "Deleting message…");
  try {
    await api("admin_delete_comment", { id });
    await loadDashboard();
  } catch (error) {
    setStatus("dashboard-status", error.message);
  }
}

function renderComments(items) {
  const root = $("comments-list");
  root.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No guestbook messages yet.";
    root.append(empty);
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "comment";
    const head = document.createElement("div");
    head.className = "comment-head";
    const author = document.createElement("span");
    author.className = "comment-name";
    author.textContent = String(item.name || "Visitor");
    const meta = document.createElement("span");
    meta.className = "comment-meta";
    meta.textContent = (item.approved ? "Approved" : "Pending") + " · " + formatDate(item.created_at);
    head.append(author, meta);
    const email = document.createElement("p");
    email.className = "comment-meta";
    email.textContent = item.email ? "Reply email: " + item.email : "No reply email provided";
    const message = document.createElement("p");
    message.className = "comment-message";
    message.textContent = String(item.message || "");
    const actions = document.createElement("div");
    actions.className = "comment-actions";
    if (!item.approved) {
      const approve = document.createElement("button");
      approve.className = "approve";
      approve.textContent = "Approve";
      approve.addEventListener("click", () => moderate(item.id, true));
      actions.append(approve);
    } else {
      const unapprove = document.createElement("button");
      unapprove.className = "button-secondary";
      unapprove.textContent = "Unpublish";
      unapprove.addEventListener("click", () => moderate(item.id, false));
      actions.append(unapprove);
    }
    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => removeComment(item.id));
    actions.append(remove);
    card.append(head, email, message, actions);
    root.append(card);
  });
}

async function loadDashboard() {
  setStatus("dashboard-status", "Loading dashboard…");
  try {
    const data = await api("admin_summary");
    $("stat-views").textContent = Number(data.stats.views).toLocaleString();
    $("stat-likes").textContent = Number(data.stats.likes).toLocaleString();
    $("stat-comments").textContent = Number(data.stats.comments).toLocaleString();
    $("stat-pending").textContent = Number(data.stats.pending).toLocaleString();
    $("signed-in-as").textContent = "Signed in as " + (data.admin.email || "authorized admin");
    renderChart(data.daily || []);
    renderComments(data.recentComments || []);
    setStatus("dashboard-status", "");
    showPanel("dashboard-panel");
  } catch (error) {
    if (error.status === 403 && error.userId) {
      $("account-id").textContent = error.userId;
      setStatus("pending-status", "Your account is verified but not yet approved. Send this account ID to the portfolio owner for one-time activation.");
      showPanel("pending-panel");
    } else if (error.status === 401) {
      await supabase.auth.signOut();
      currentSession = null;
      showPanel("login-panel");
      setStatus("login-status", "Your sign-in has expired. Please request a new magic link.");
    } else {
      setStatus("dashboard-status", error.message);
    }
  }
}

async function syncSession(session) {
  currentSession = session;
  if (!session) {
    showPanel("login-panel");
    return;
  }
  await loadDashboard();
}

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("email").value.trim();
  if (!email) return;
  const button = $("send-link");
  button.disabled = true;
  setStatus("login-status", "Sending a secure sign-in link…");
  try {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: REDIRECT_URL,
        shouldCreateUser: true
      }
    });
    if (error) throw error;
    setStatus("login-status", "If this address can receive Supabase Auth email, check your inbox and open the magic link on this device.");
  } catch (error) {
    setStatus("login-status", error.message || "Could not send the sign-in link.");
  } finally {
    button.disabled = false;
  }
});

$("refresh").addEventListener("click", loadDashboard);
$("signout").addEventListener("click", async () => { await supabase.auth.signOut(); currentSession = null; showPanel("login-panel"); });
$("signout-pending").addEventListener("click", async () => { await supabase.auth.signOut(); currentSession = null; showPanel("login-panel"); });

supabase.auth.onAuthStateChange((_event, session) => {
  currentSession = session;
  if (session) window.setTimeout(() => loadDashboard(), 0);
  else showPanel("login-panel");
});

const callbackParams = new URLSearchParams(window.location.search);
const callbackHash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
const callbackError =
  callbackParams.get("error_description") ||
  callbackParams.get("error") ||
  callbackHash.get("error_description") ||
  callbackHash.get("error");

const { data: initial } = await supabase.auth.getSession();
await syncSession(initial.session);
if (!initial.session && callbackError) {
  setStatus("login-status", "Sign-in callback failed: " + callbackError.replace(/\+/g, " "));
}
