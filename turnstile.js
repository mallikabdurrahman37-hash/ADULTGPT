/* Cloudflare Turnstile (explicit rendering). Every image request gets its own fresh single-use token. */
(function (AG) {
  const cfg = AG.config, T = AG.imgText;
  const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  let loading = null, overlay = null, slot = null, cancelNow = null;

  function load() {
    if (window.turnstile) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SRC; s.async = true; s.defer = true;
      s.onload = () => (window.turnstile ? resolve() : (loading = null, reject(new AG.ImageError("verifyLoad", T.verifyLoad))));
      s.onerror = () => { loading = null; s.remove(); reject(new AG.ImageError("verifyLoad", T.verifyLoad)); };
      document.head.append(s);
    });
    return loading;
  }

  /* The widget runs invisibly; the card only appears if Cloudflare needs the person to interact. */
  function ensureOverlay() {
    if (overlay) return;
    const { el } = AG.ui;
    slot = el("div", { class: "ts-slot" });
    overlay = el("div", { class: "ts-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Security check" },
      el("div", { class: "ts-card" },
        el("p", { text: "One quick security check, then we'll continue." }),
        slot,
        el("button", { type: "button", class: "btn btn-ghost", text: "Cancel", onclick: () => { if (cancelNow) cancelNow(); } })));
    document.body.append(overlay);
  }
  const showOverlay = (on) => { if (overlay) overlay.classList.toggle("show", on); };

  /** Resolves with a fresh token for `action`, or rejects with an ImageError carrying a user-safe message. */
  async function getToken(action, signal) {
    const siteKey = cfg.TURNSTILE_SITE_KEY;
    if (!siteKey || /^YOUR_/.test(siteKey)) throw new AG.ImageError("config", T.config);
    if (signal && signal.aborted) throw new AG.ImageError("aborted", T.aborted);
    await load();
    ensureOverlay();

    return new Promise((resolve, reject) => {
      let widgetId = null, done = false, timer = null;
      const finish = (err, token) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onAbort);
        cancelNow = null;
        showOverlay(false);
        try { if (widgetId !== null) window.turnstile.remove(widgetId); } catch (e) { /* already gone */ }
        slot.replaceChildren();
        if (err) reject(err); else resolve(token);
      };
      const fail = (kind) => finish(new AG.ImageError(kind, T[kind]));
      const onAbort = () => fail("aborted");
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
      cancelNow = onAbort;
      timer = setTimeout(() => fail("verify"), cfg.TURNSTILE_TIMEOUT_MS);
      slot.replaceChildren();
      try {
        widgetId = window.turnstile.render(slot, {
          sitekey: siteKey,
          action,
          appearance: "interaction-only",
          callback: (token) => finish(null, token),
          "error-callback": (code) => { fail(String(code).startsWith("110200") ? "verifyDomain" : "verify"); return true; },
          "expired-callback": () => fail("verify"),
          "timeout-callback": () => fail("verify"),
          "unsupported-callback": () => fail("verify"),
          "before-interactive-callback": () => showOverlay(true),
          "after-interactive-callback": () => showOverlay(false)
        });
        if (widgetId === undefined || widgetId === null) { widgetId = null; fail("verify"); }
      } catch (e) { widgetId = null; fail("verify"); }
    });
  }

  AG.turnstile = { getToken, preload: () => load().catch(() => {}) };
})(window.AG);
