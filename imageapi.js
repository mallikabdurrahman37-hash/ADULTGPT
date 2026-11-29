/* Talks to the image Worker only (analyze / generate / edit). Normal text chat never goes through here. */
(function (AG) {
  const cfg = AG.config, T = AG.imgText, ImageError = AG.ImageError;
  const BASE = cfg.IMAGE_API_BASE_URL.replace(/\/+$/, "");
  const ACTION = { analyze: "image_analyze", generate: "image_generate", edit: "image_edit" };
  const PATH = { analyze: "/api/image/analyze", generate: "/api/image/generate", edit: "/api/image/edit" };

  /** onStage("verify" | "work") lets the UI show what is happening. Throws ImageError with a user-safe message. */
  async function call(op, payload, { signal, onStage } = {}) {
    if (!navigator.onLine) throw new ImageError("offline", T.offline);
    if (onStage) onStage("verify");
    const token = await AG.turnstile.getToken(ACTION[op], signal); // fresh, single-use, never stored or logged
    if (signal && signal.aborted) throw new ImageError("aborted", T.aborted);
    if (onStage) onStage("work");

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, op === "analyze" ? cfg.IMAGE_ANALYZE_TIMEOUT_MS : cfg.IMAGE_GENERATE_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });

    try {
      let response;
      try {
        response = await fetch(BASE + PATH[op], {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.assign({}, payload, { turnstileToken: token })),
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal
        });
      } catch (err) {
        if (timedOut) throw new ImageError("timeout", T.timeout);
        if (err && err.name === "AbortError") throw new ImageError("aborted", T.aborted);
        throw new ImageError("network", T.network);
      }

      let data = null;
      try { data = await response.json(); } catch (e) { /* non-JSON body */ }

      if (!response.ok || !data || data.success !== true) {
        const s = response.status;
        if (s === 401 || s === 403) throw new ImageError("verify", T.verify);
        if (s === 413) throw new ImageError("toolarge", T.toolarge);
        if (s === 429) throw new ImageError("rate", T.rate);
        if (s === 408 || s === 504) throw new ImageError("timeout", T.timeout);
        if (s === 400 || s === 422) throw new ImageError("invalid", T.invalid);
        throw new ImageError("server", T[op]);
      }
      return data;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }

  const bad = () => new ImageError("bad_response", T.bad_response);

  async function analyze({ prompt, image, signal, onStage }) {
    const data = await call("analyze", { prompt, image }, { signal, onStage });
    if (typeof data.reply !== "string" || !data.reply.trim()) throw bad();
    return { reply: data.reply.trim() };
  }
  async function generate({ prompt, width, height, signal, onStage }) {
    const data = await call("generate", { prompt, width, height }, { signal, onStage });
    if (typeof data.image !== "string" || !/^data:image\//i.test(data.image)) throw bad();
    return { image: data.image };
  }
  async function edit({ prompt, image, width, height, signal, onStage }) {
    const data = await call("edit", { prompt, image, width, height }, { signal, onStage });
    if (typeof data.image !== "string" || !/^data:image\//i.test(data.image)) throw bad();
    return { image: data.image };
  }

  AG.imageApi = { analyze, generate, edit };
})(window.AG);
