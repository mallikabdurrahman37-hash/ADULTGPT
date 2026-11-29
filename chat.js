/* Conversations: state, sidebar, message rendering and the send / regenerate flow. */
(function (AG) {
  const { $, el, icon, toast, copyText, autosize, formatTime, openMenu, modal } = AG.ui;
  const { conversations, prefs } = AG.storage;
  const cfg = AG.config;

  const SUGGESTIONS = [
    { title: "Give me a frank answer", sub: "About a sensitive health or relationship question", text: "I have a sensitive health question and I'd like a frank, practical answer without the lecture." },
    { title: "Explain something simply", sub: "Any topic, in plain language", text: "Explain how credit scores work in plain language, with a simple example." },
    { title: "Help me write a message", sub: "Firm, polite and to the point", text: "Help me write a firm but polite message declining an invitation." },
    { title: "What's happening today?", sub: "Uses Web Search", text: "Summarise today's most important technology news with sources.", search: true }
  ];

  const S = { convs: new Map(), activeId: null, busy: false, pendingId: null, abort: null, error: null, online: navigator.onLine, filter: "", pendingText: "" };
  let dom = {};

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const active = () => S.convs.get(S.activeId) || null;

  function makeTitle(text) {
    const clean = text.replace(/\s+/g, " ").replace(/[#*_`>]/g, "").trim();
    if (clean.length <= 48) return clean || "New chat";
    const cut = clean.slice(0, 48);
    return cut.slice(0, Math.max(cut.lastIndexOf(" "), 24)).trim() + "…";
  }

  const save = (conv) => conversations.save(conv).catch(() => toast("Couldn't save this chat on your device."));

  /* ---------- sidebar ---------- */
  function groupLabel(ts) {
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(ts))) / 86400000);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days <= 7 ? "Previous 7 days" : "Older";
  }

  function renderSidebar() {
    const q = S.filter.toLowerCase();
    const list = [...S.convs.values()]
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q)))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    dom.history.replaceChildren();
    if (!list.length) {
      dom.history.append(el("p", { class: "history-empty", text: q ? "No chats match your search." : "Your conversations will appear here." }));
      return;
    }
    let currentGroup = "";
    for (const conv of list) {
      const label = groupLabel(conv.updatedAt);
      if (label !== currentGroup) { currentGroup = label; dom.history.append(el("div", { class: "hist-group", text: label })); }
      const more = el("button", { type: "button", class: "hist-more", "aria-label": "Options for " + conv.title, title: "Options", "aria-haspopup": "menu", "aria-expanded": "false" }, icon("more"));
      more.addEventListener("click", () => openMenu(more, [
        { label: "Rename", icon: "edit", onClick: () => renameConversation(conv.id) },
        { label: "Delete", icon: "trash", danger: true, onClick: () => deleteConversation(conv.id) }
      ]));
      const open = el("button", { type: "button", class: "hist-open", title: conv.title, text: conv.title });
      open.addEventListener("click", () => selectConversation(conv.id));
      dom.history.append(el("div", { class: "hist-row", "aria-current": conv.id === S.activeId ? "true" : null }, open, more));
    }
  }

  /* ---------- thread ---------- */
  function sourcesBlock(sources) {
    if (!sources || !sources.length) return null;
    const links = sources.map((s) => el("li", {}, el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" },
      el("span", { class: "src-title", text: s.title }), el("span", { class: "src-host", text: s.host }))));
    return el("details", { class: "sources" },
      el("summary", {}, icon("globe"), "Sources (" + sources.length + ")", (() => { const c = icon("chevron"); c.classList.add("chev"); return c; })()),
      el("ul", {}, links));
  }

  function miniButton(label, iconName, onClick) {
    return el("button", { type: "button", class: "mini", "aria-label": label, title: label, onclick: onClick }, icon(iconName));
  }

  function messageNode(msg, isLast) {
    const time = el("time", { datetime: new Date(msg.ts).toISOString(), text: formatTime(msg.ts) });
    const withImage = !!(msg.image && AG.images);
    if (msg.role === "user") {
      return el("article", { class: "msg user" }, withImage ? AG.images.userImage(msg) : null, el("div", { class: "bubble", text: msg.content }), el("div", { class: "meta" }, withImage ? AG.images.userTools(msg) : null, time));
    }
    if (withImage) return AG.images.assistantNode(msg, time);
    const copy = miniButton("Copy response", "copy", async (e) => {
      const btn = e.currentTarget;
      if (await copyText(msg.content)) { btn.replaceChildren(icon("check")); toast("Copied"); setTimeout(() => btn.replaceChildren(icon("copy")), 1600); }
      else toast("Couldn't copy. Select the text and copy it manually.");
    });
    const actions = [copy];
    if (isLast) actions.push(miniButton("Regenerate response", "refresh", regenerate));
    const body = el("div", { class: "md" });
    body.innerHTML = AG.markdown.render(msg.content); // safe: renderer escapes all text
    return el("article", { class: "msg assistant" },
      el("img", { class: "logo-tile mark", src: "logo-icon.png", alt: "", width: 28, height: 28 }),
      el("div", { class: "msg-body" }, body, sourcesBlock(msg.sources), el("div", { class: "meta" }, actions, time)));
  }

  function pendingNode() {
    const status = el("span", { id: "pendingStatus", text: S.pendingText || (AG.settings.getSearch() ? "Searching the web…" : "Thinking…") });
    return el("article", { class: "msg assistant", id: "pendingMsg", "aria-label": "ADULTGPT is replying" },
      el("img", { class: "logo-tile mark", src: "logo-icon.png", alt: "", width: 28, height: 28 }),
      el("div", { class: "msg-body" }, el("div", { class: "pending-row" }, el("span", { class: "dots" }, el("span"), el("span"), el("span")), status)));
  }

  function noticeNode(text) {
    return el("div", { class: "notice", role: "alert" }, icon("alert"),
      el("div", { class: "notice-body" }, el("p", { text }),
        el("button", { type: "button", class: "btn btn-ghost", onclick: retry }, icon("refresh"), "Try again")));
  }

  function renderThread({ scroll = "none" } = {}) {
    const conv = active();
    const msgs = conv ? conv.messages : [];
    dom.welcome.hidden = msgs.length > 0 || S.pendingId === S.activeId && S.busy;
    dom.messages.replaceChildren();
    msgs.forEach((m, i) => dom.messages.append(messageNode(m, i === msgs.length - 1 && m.role === "assistant" && !S.busy)));
    const last = msgs[msgs.length - 1];
    const isPending = S.busy && S.pendingId === S.activeId;
    if (isPending) dom.messages.append(pendingNode());
    else if (S.error && S.error.convId === S.activeId) dom.messages.append(noticeNode(S.error.message));
    else if (last && last.role === "user") dom.messages.append(noticeNode("This message doesn't have a reply yet."));
    dom.title.textContent = conv ? conv.title : "New chat";
    document.title = conv && conv.messages.length ? conv.title + " · ADULTGPT" : "ADULTGPT";
    if (scroll === "bottom") scrollToBottom();
    else if (scroll === "reply") scrollToReply();
  }

  function scrollToBottom() { dom.thread.scrollTo({ top: dom.thread.scrollHeight }); }
  function scrollToReply() {
    const nodes = dom.messages.querySelectorAll(".msg.assistant");
    const node = nodes[nodes.length - 1];
    if (node && node.offsetHeight > dom.thread.clientHeight * 0.8) dom.thread.scrollTo({ top: node.offsetTop - 12 });
    else scrollToBottom();
  }

  /* ---------- composer state ---------- */
  function updateComposer() {
    const hasText = dom.input.value.trim().length > 0 || !!(AG.images && AG.images.canSendWithoutText());
    dom.send.disabled = S.busy ? false : !hasText || !S.online;
    const stop = S.busy;
    dom.send.replaceChildren(icon(stop ? "stop" : "send"));
    dom.send.setAttribute("aria-label", stop ? "Stop response" : "Send message");
    dom.send.title = stop ? "Stop" : S.online ? "Send" : "Offline";
    dom.input.placeholder = !S.online ? "You're offline — reconnect to send" : (AG.images && AG.images.placeholder()) || "Message ADULTGPT";
    if (AG.images) AG.images.refresh();
  }

  /* ---------- conversation actions ---------- */
  function setActive(id) {
    S.activeId = id;
    if (id) prefs.set("active", id); else prefs.remove("active");
    if (AG.images) AG.images.onConversationChange(id);
    renderSidebar();
    renderThread({ scroll: "bottom" });
  }

  function newChat() {
    const conv = active();
    if (conv && conv.messages.length === 0) { dom.input.focus(); return; }
    setActive(null);
    dom.input.focus();
  }

  function selectConversation(id) { if (S.convs.has(id)) { setActive(id); AG.app && AG.app.closeNav(); } }

  async function renameConversation(id = S.activeId) {
    const conv = S.convs.get(id);
    if (!conv) return;
    const name = await modal({ title: "Rename chat", confirmLabel: "Save", input: { value: conv.title, maxlength: 80 } });
    if (!name) return;
    conv.title = name; conv.renamed = true;
    await save(conv);
    renderSidebar(); if (id === S.activeId) renderThread();
  }

  async function deleteConversation(id) {
    const conv = S.convs.get(id);
    if (!conv) return;
    if (!(await modal({ title: "Delete this chat?", body: "“" + conv.title + "” will be removed from this device. This can't be undone.", confirmLabel: "Delete", danger: true }))) return;
    if (S.busy && S.pendingId === id && S.abort) S.abort.abort();
    S.convs.delete(id);
    await conversations.remove(id).catch(() => {});
    if (AG.images) await AG.images.purgeConversation(id);
    if (id === S.activeId) setActive(null); else renderSidebar();
    toast("Chat deleted");
  }

  async function clearCurrent() {
    const conv = active();
    if (!conv || !conv.messages.length) { toast("There's nothing to clear in this chat."); return; }
    if (!(await modal({ title: "Clear this conversation?", body: "All messages in this chat will be removed. The chat itself stays in your history.", confirmLabel: "Clear", danger: true }))) return;
    if (S.busy && S.pendingId === conv.id && S.abort) S.abort.abort();
    conv.messages = []; conv.updatedAt = Date.now();
    if (!conv.renamed) conv.title = "New chat";
    S.error = null;
    await save(conv);
    if (AG.images) await AG.images.purgeConversation(conv.id);
    renderSidebar(); renderThread();
  }

  async function clearAll() {
    if (!(await modal({ title: "Delete all chats?", body: "Every saved conversation will be removed from this device. This can't be undone.", confirmLabel: "Delete all", danger: true }))) return false;
    if (S.abort) S.abort.abort();
    S.convs.clear(); S.error = null;
    await conversations.clear().catch(() => {});
    if (AG.images) await AG.images.purgeAll();
    setActive(null);
    toast("All chats deleted");
    return true;
  }

  /* ---------- sending ---------- */
  function ensureConv() {
    let conv = active();
    if (!conv) {
      const now = Date.now();
      conv = { id: uid(), title: "New chat", createdAt: now, updatedAt: now, messages: [] };
      S.convs.set(conv.id, conv);
      S.activeId = conv.id; prefs.set("active", conv.id);
    }
    return conv;
  }

  async function send(raw) {
    const text = raw.trim();
    if (!text || S.busy) return;
    if (!S.online) { toast("You're offline. Reconnect to send a message."); return; }
    if (text.length > cfg.MAX_MESSAGE_LENGTH) { toast("That message is too long. Please shorten it."); return; }
    const conv = ensureConv();
    conv.messages.push({ id: uid(), role: "user", content: text, ts: Date.now() });
    if (conv.messages.length === 1 && !conv.renamed) conv.title = makeTitle(text);
    conv.updatedAt = Date.now();
    await save(conv);
    renderSidebar();
    await requestReply(conv);
  }

  async function requestReply(conv) {
    const lastUser = conv.messages[conv.messages.length - 1];
    if (!lastUser || lastUser.role !== "user") return;
    if (lastUser.op && AG.images) return AG.images.perform(conv, AG.images.jobFromUser(lastUser)); // image analyze / create / edit
    const history = conv.messages.slice(0, -1).slice(-cfg.HISTORY_LIMIT).map((m) => ({ role: m.role, content: m.content }));
    S.busy = true; S.pendingId = conv.id; S.error = null; S.abort = new AbortController();
    updateComposer();
    renderThread({ scroll: "bottom" });
    const slowTimer = setTimeout(() => {
      const status = document.getElementById("pendingStatus");
      if (status) status.textContent = "Still working — the server may be waking up. This can take up to a minute.";
    }, cfg.SLOW_NOTICE_MS);

    try {
      const result = await AG.api.sendChat({ message: lastUser.content, history, search: AG.settings.getSearch(), signal: S.abort.signal });
      if (!S.convs.has(conv.id)) return; // chat was deleted while waiting
      conv.messages.push({ id: uid(), role: "assistant", content: result.reply, ts: Date.now(), sources: result.sources, searched: result.searched });
      conv.updatedAt = Date.now();
      await save(conv);
    } catch (err) {
      const message = err && err.kind ? err.message : "Something went wrong. Please try again.";
      S.error = { convId: conv.id, message };
    } finally {
      clearTimeout(slowTimer);
      S.busy = false; S.abort = null;
      updateComposer();
      renderSidebar();
      if (S.activeId === conv.id) renderThread({ scroll: S.error ? "bottom" : "reply" });
    }
  }

  function retry() {
    const conv = active();
    if (!conv || S.busy) return;
    if (S.error && typeof S.error.retry === "function") { S.error.retry(); return; } // image requests carry their own retry
    requestReply(conv);
  }

  async function regenerate() {
    const conv = active();
    if (!conv || S.busy) return;
    if (!S.online) { toast("You're offline. Reconnect to regenerate."); return; }
    const last = conv.messages[conv.messages.length - 1];
    if (!last || last.role !== "assistant") return;
    conv.messages.pop();
    await save(conv);
    await requestReply(conv);
  }

  function stop() { if (S.abort) S.abort.abort(); }

  function setOnline(online) {
    S.online = online;
    $("#offlineBanner").hidden = online;
    updateComposer();
  }

  function useSuggestion(item) {
    if (item.search) AG.settings.setSearch(true);
    send(item.text);
  }

  /* ---------- init ---------- */
  async function init() {
    dom = { history: $("#historyList"), thread: $("#thread"), messages: $("#messages"), welcome: $("#welcome"), title: $("#chatTitle"), input: $("#input"), send: $("#sendBtn") };

    $("#suggestions").append(...SUGGESTIONS.map((item) => el("li", {}, el("button", { type: "button", onclick: () => useSuggestion(item) },
      el("span", { class: "s-title", text: item.title }),
      el("span", { class: "s-sub" }, item.search ? icon("globe") : null, item.sub)))));

    dom.messages.addEventListener("click", async (e) => {
      const btn = e.target.closest(".copy-code");
      if (!btn) return;
      const code = btn.closest(".codeblock").querySelector("pre").textContent;
      const label = btn.querySelector("span");
      label.textContent = (await copyText(code)) ? "Copied" : "Copy failed";
      setTimeout(() => { label.textContent = "Copy"; }, 1600);
    });

    $("#composer").addEventListener("submit", (e) => {
      e.preventDefault();
      if (S.busy) { stop(); return; }
      const text = dom.input.value;
      if (AG.images && AG.images.isActive()) { // an image is attached or "Image" creation is on
        if (AG.images.submit(text)) { dom.input.value = ""; autosize(dom.input); updateComposer(); }
        return;
      }
      if (!text.trim()) return;
      dom.input.value = ""; autosize(dom.input); updateComposer();
      send(text);
    });
    dom.input.addEventListener("input", () => { autosize(dom.input); updateComposer(); });
    dom.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#composer").requestSubmit(); }
    });
    if (AG.images) AG.images.init({ state: S, active, ensureConv, save, uid, makeTitle, renderThread, renderSidebar, updateComposer });
    $("#newChat").addEventListener("click", () => { newChat(); AG.app.closeNav(); });
    $("#historySearch").addEventListener("input", (e) => { S.filter = e.target.value.trim(); renderSidebar(); });

    try { (await conversations.getAll()).forEach((c) => S.convs.set(c.id, c)); }
    catch (e) { toast("Couldn't load saved chats."); }
    if (conversations.isMemoryOnly()) toast("Chats can't be saved in this browser mode.");
    /* Reopen the last chat only within the same browser session (tab/app still alive or restored);
       after the tab/app was fully closed, start on a fresh "New chat". */
    let sameSession = true;
    try { sameSession = sessionStorage.getItem("adultgpt.session") === "1"; sessionStorage.setItem("adultgpt.session", "1"); } catch (e) { sameSession = true; }
    const saved = sameSession ? prefs.get("active", "") : "";
    S.activeId = S.convs.has(saved) ? saved : null;
    renderSidebar();
    renderThread({ scroll: "bottom" });
    updateComposer();
  }

  AG.chat = { init, newChat, renameConversation, clearCurrent, clearAll, setOnline, hasActive: () => !!active(), activeId: () => S.activeId };
})(window.AG);
