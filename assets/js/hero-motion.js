(() => {
  "use strict";
  const hero = document.getElementById("home");
  if (!hero || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!window.matchMedia("(pointer:fine)").matches) return;
  let frame = 0;
  hero.addEventListener("pointermove", (event) => {
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const rect = hero.getBoundingClientRect();
      hero.style.setProperty("--pointer-x", ((event.clientX - rect.left) / rect.width * 100) + "%");
      hero.style.setProperty("--pointer-y", ((event.clientY - rect.top) / rect.height * 100) + "%");
      frame = 0;
    });
  }, { passive: true });
  hero.addEventListener("pointerleave", () => {
    hero.style.setProperty("--pointer-x", "72%");
    hero.style.setProperty("--pointer-y", "38%");
  }, { passive: true });
})();
