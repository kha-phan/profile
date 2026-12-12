(() => {
  "use strict";

  const API_URL = "https://vzzcwbjiqwfrnguzkgmj.supabase.co/functions/v1/portfolio-event";
  const PUBLIC_KEY = "sb_publishable_ks_1rMqVNHIi-B49ooFMSQ_NQjpPkKz";
  const likeButton = document.getElementById("portfolio-like");
  if (!likeButton) return;
  const burstHearts = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = likeButton.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "appreciation-burst";
    layer.setAttribute("aria-hidden", "true");
    layer.style.left = (rect.left + rect.width / 2) + "px";
    layer.style.top = (rect.top + rect.height / 2) + "px";
    ["♥","❤","♡","♥","❤","♥","♡","❤"].forEach((symbol,index) => {
      const particle = document.createElement("span");
      particle.className = "appreciation-particle";
      particle.textContent = symbol;
      const angle = (Math.PI * 2 * index / 8) - Math.PI / 2;
      const distance = 48 + Math.random() * 54;
      particle.style.setProperty("--dx", (Math.cos(angle) * distance) + "px");
      particle.style.setProperty("--dy", (Math.sin(angle) * distance - 40) + "px");
      particle.style.setProperty("--spin", ((Math.random() * 50) - 25) + "deg");
      particle.style.animationDelay = (Math.random() * 90) + "ms";
      layer.appendChild(particle);
    });
    document.body.appendChild(layer);
    window.setTimeout(() => layer.remove(), 1100);
  };

  const getVisitorId = () => {
    const key = "portfolio_visitor_v1";
    let id = localStorage.getItem(key);
    if (!/^[a-f0-9-]{36}$/i.test(id || "")) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  };

  const request = async (body) => {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        apikey: PUBLIC_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit"
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "The appreciation could not be saved.");
    return payload;
  };

  // Count one visit per browser tab session and page path. No public counters are fetched.
  const recordVisit = async () => {
    const viewKey = "portfolio_viewed_v1:" + location.pathname;
    if (sessionStorage.getItem(viewKey)) return;
    try {
      await request({ action: "view", visitor_id: getVisitorId(), path: location.pathname });
      sessionStorage.setItem(viewKey, "1");
    } catch (error) {
      console.warn("Portfolio visit could not be recorded:", error.message);
    }
  };

  likeButton.addEventListener("click", async () => {
    if (likeButton.dataset.sending === "true") return;
    likeButton.dataset.sending = "true";
    likeButton.classList.add("is-sending");
    likeButton.disabled = true;
    try {
      await request({ action: "like", visitor_id: getVisitorId() });
      burstHearts();
      likeButton.classList.add("is-loved");
      likeButton.setAttribute("aria-label", "Appreciation sent. Click to send another.");
      likeButton.title = "Thank you — click again to send another appreciation";
      const hint = likeButton.querySelector(".floating-appreciation-hint");
      if (hint) {
        hint.textContent = "Thank you!";
        likeButton.dataset.thanks = "true";
        window.setTimeout(() => {
          if (hint.isConnected) hint.textContent = "Thank you!";
          delete likeButton.dataset.thanks;
        }, 1800);
      }
    } catch (error) {
      const hint = likeButton.querySelector(".floating-appreciation-hint");
      if (hint) hint.textContent = "Try again";
      console.warn("Portfolio appreciation could not be saved:", error.message);
    } finally {
      likeButton.dataset.sending = "false";
      likeButton.classList.remove("is-sending");
      likeButton.disabled = false;
    }
  });

  recordVisit();
})();
