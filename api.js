/* Talks to the existing backend. Only POST /api/chat (and the GET / health ping) are used. */
(function (AG) {
  const { API_BASE_URL, REQUEST_TIMEOUT_MS } = AG.config;

  class ChatError extends Error {
    constructor(kind, message) { super(message); this.kind = kind; }
  }

  const MESSAGES = {
    offline: "You're offline. Reconnect to the internet and try again.",
    network: "Can't reach ADULTGPT right now. Check your connection and try again.",
    timeout: "This is taking longer than expected. Try again in a moment.",
    rate: "You're sending messages quickly. Wait a few seconds and try again.",
    search: "Web Search isn't available right now. Try again shortly, or turn Web Search off to continue.",
    invalid: "That message couldn't be sent. Try shortening it or starting a new chat.",
    server: "ADULTGPT is temporarily unavailable. Please try again in a moment.",
    bad_response: "ADULTGPT sent back something unexpected. Please try again.",
    aborted: "Response stopped."
  };

  function cleanSources(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set(), out = [];
    for (const item of list) {
      try {
        const url = new URL(item && item.url);
        if (!/^https?:$/.test(url.protocol) || seen.has(url.href)) continue;
        seen.add(url.href);
        const host = url.hostname.replace(/^www\./, "");
        out.push({ title: String(item.title || host).slice(0, 200), url: url.href, host });
      } catch (e) { /* skip invalid source */ }
    }
    return out;
  }

  /** Sends one chat turn. Returns { reply, sources, searched }. Throws ChatError with a user-safe message. */
  async function sendChat({ message, history, search, signal }) {
    if (!navigator.onLine) throw new ChatError("offline", MESSAGES.offline);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });

    try {
      let response;
      try {
        response = await fetch(API_BASE_URL + "/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, history, search: search === true }),
          signal: controller.signal
        });
      } catch (err) {
        if (timedOut) throw new ChatError("timeout", MESSAGES.timeout);
        if (err && err.name === "AbortError") throw new ChatError("aborted", MESSAGES.aborted);
        throw new ChatError("network", MESSAGES.network);
      }

      let data = null;
      try { data = await response.json(); } catch (e) { /* non-JSON body */ }

      if (!response.ok || !data || data.success !== true) {
        if (response.status === 429) throw new ChatError("rate", MESSAGES.rate);
        if (data && data.error === "Web search failed.") throw new ChatError("search", MESSAGES.search);
        if (response.status === 400) throw new ChatError("invalid", MESSAGES.invalid);
        throw new ChatError("server", MESSAGES.server);
      }
      if (typeof data.reply !== "string" || !data.reply.trim()) throw new ChatError("bad_response", MESSAGES.bad_response);

      // `data.model` is intentionally ignored — it is never stored or displayed.
      return { reply: data.reply.trim(), sources: cleanSources(data.sources), searched: data.searched === true };
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }

  /** Fire-and-forget ping so a sleeping free-tier server starts waking up. */
  function warmUp() {
    if (!navigator.onLine) return;
    fetch(API_BASE_URL + "/", { method: "GET", cache: "no-store" }).catch(() => {});
  }

  AG.api = { sendChat, warmUp, ChatError };
})(window.AG);
