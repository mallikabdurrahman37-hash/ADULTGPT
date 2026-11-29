/* Image features inside the existing chat: attach + ask, create, edit. chat.js hands over a small context (see init). */
(function (AG) {
  const { $, el, icon, toast, modal } = AG.ui;
  const cfg = AG.config, T = AG.imgText, tools = AG.imgtools, store = AG.storage.images, ImageError = AG.ImageError;

  const STATUS = { analyze: "Analyzing image…", generate: "Creating your image…", edit: "Editing your image…" };
  const MB = 1048576;

  /* A = composer state. attach: { blob?, imageId, kind, previewUrl, own, name, width, height } */
  const A = { ctx: null, attach: null, mode: "ask", gen: false, size: "square", locked: false };
  const urls = new Map(); // imageId -> { url, convId }  (object URLs for images shown in the thread)
  let dom = {};

  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
  const busy = () => A.ctx.state.busy || A.locked;

  /* ---------- object URLs ---------- */
  async function getUrl(id, convId) {
    const hit = urls.get(id);
    if (hit) return hit.url;
    const rec = await store.get(id);
    if (!rec || !rec.blob) return null;
    const again = urls.get(id);
    if (again) return again.url;
    const url = URL.createObjectURL(rec.blob);
    urls.set(id, { url, convId: rec.convId || convId });
    return url;
  }
  function revoke(id) { const h = urls.get(id); if (h) { URL.revokeObjectURL(h.url); urls.delete(id); } }

  /* ---------- composer UI ---------- */
  function segmented(label, options, value, onPick) {
    const box = el("div", { class: "segmented seg-sm", role: "radiogroup", "aria-label": label });
    for (const [val, text] of options) {
      box.append(el("button", { type: "button", role: "radio", "aria-checked": String(val === value), text, onclick: () => onPick(val) }));
    }
    return box;
  }

  function renderStrip() {
    const strip = dom.strip;
    strip.replaceChildren();
    if (A.attach) {
      const a = A.attach;
      strip.append(
        el("img", { class: "attach-thumb", src: a.previewUrl, alt: "Selected image" }),
        el("div", { class: "attach-main" },
          el("span", { class: "attach-name", text: a.name }),
          segmented("What to do with this image", [["ask", "Ask about it"], ["edit", "Edit it"]], A.mode, (v) => { A.mode = v; sync(); dom.input.focus(); })),
        el("button", { type: "button", class: "strip-remove", "aria-label": "Remove image", title: "Remove image", onclick: clearAttachment }, icon("close")));
      strip.hidden = false;
    } else if (A.gen) {
      strip.append(
        el("div", { class: "attach-main" },
          el("span", { class: "attach-name", text: "Create an image" }),
          segmented("Image shape", Object.entries(cfg.IMAGE_SIZES).map(([k, v]) => [k, v.label]), A.size, (v) => { A.size = v; renderStrip(); })),
        el("button", { type: "button", class: "strip-remove", "aria-label": "Turn off image creation", title: "Turn off", onclick: () => { A.gen = false; sync(); } }, icon("close")));
      strip.hidden = false;
    } else strip.hidden = true;
  }

  /* Cheap state refresh, called from chat.updateComposer(). */
  function refresh() {
    if (!dom.gen) return;
    dom.gen.setAttribute("aria-checked", String(A.gen));
    dom.gen.disabled = busy() || !!A.attach;
    dom.attach.disabled = busy();
  }
  function sync() { refresh(); renderStrip(); A.ctx.updateComposer(); }

  function clearAttachment() {
    if (A.attach && A.attach.own && A.attach.previewUrl) URL.revokeObjectURL(A.attach.previewUrl);
    A.attach = null; A.mode = "ask";
    sync();
  }

  async function handleFile(file) {
    const bad = tools.validateFile(file);
    if (bad) { toast(T[bad]); return; }
    try {
      let blob = file;
      const info = await tools.probe(file); // also proves the file really is an image
      if (Math.max(info.width, info.height) > cfg.IMAGE_STORE_MAX_SIDE || file.size > 2.5 * MB) {
        blob = (await tools.scale(file, cfg.IMAGE_STORE_MAX_SIDE, { type: "image/jpeg", quality: 0.9, keepBelow: 2.5 * MB })).blob;
      }
      const dims = blob === file ? info : await tools.probe(blob);
      if (A.attach && A.attach.own) URL.revokeObjectURL(A.attach.previewUrl);
      A.attach = { blob, imageId: null, kind: "upload", own: true, previewUrl: URL.createObjectURL(blob), name: clip(file.name || "Image", 30), width: dims.width, height: dims.height };
      A.mode = "ask"; A.gen = false;
      sync();
      dom.input.focus();
    } catch (e) { toast(T.unreadable); }
  }

  /** Edit button on any image: pre-fills the composer with that image as the reference. */
  async function startEdit(info) {
    const S = A.ctx.state;
    if (busy()) { toast("Please wait for the current request to finish."); return; }
    const rec = await store.get(info.id);
    if (!rec) { toast(T.missing); return; }
    const url = await getUrl(info.id, S.activeId);
    if (!url) { toast(T.missing); return; }
    if (A.attach && A.attach.own) URL.revokeObjectURL(A.attach.previewUrl);
    A.attach = { blob: null, imageId: info.id, kind: info.kind, own: false, previewUrl: url, width: info.w, height: info.h,
      name: info.kind === "generated" ? "Generated image" : info.kind === "edited" ? "Edited image" : "Uploaded image" };
    A.mode = "edit"; A.gen = false;
    sync();
    dom.input.focus();
  }

  /* ---------- submit (called from chat.js) ---------- */
  const isActive = () => !!A.attach || A.gen;
  const canSendWithoutText = () => !!A.attach && A.mode === "ask";
  function placeholder() {
    if (A.attach) return A.mode === "edit" ? "Describe how to change this image" : "Ask about this image (optional)";
    if (A.gen) return "Describe the image you want";
    return "";
  }

  /** Returns true when the request was accepted (the composer may then clear its text). */
  function submit(raw) {
    const S = A.ctx.state;
    if (busy()) return false;
    if (!navigator.onLine) { toast(T.offline); return false; }
    const text = raw.trim();
    if (text.length > cfg.MAX_MESSAGE_LENGTH) { toast("That message is too long. Please shorten it."); return false; }
    let op;
    if (A.attach) {
      if (A.mode === "ask") op = "analyze";
      else if (!text) { toast("Describe how you'd like the image changed."); return false; }
      else op = "edit";
    } else if (A.gen) {
      if (!text) { toast("Describe the image you want to create."); return false; }
      op = "generate";
    } else return false;

    const snapshot = { att: A.attach, size: A.size };
    A.attach = null; A.mode = "ask"; A.gen = false; // the strip empties as soon as the message is sent
    A.locked = true;
    sync();
    run(op, text, snapshot).finally(() => { A.locked = false; A.ctx.updateComposer(); });
    return true;
  }

  /** Stores the message (+ uploaded image) and starts the request. */
  async function run(op, text, snap) {
    const ctx = A.ctx, S = ctx.state;
    S.busy = true; ctx.updateComposer();
    let conv, userMsg;
    try {
      conv = ctx.ensureConv();
      userMsg = { id: ctx.uid(), role: "user", content: text || cfg.IMAGE_DEFAULT_ASK_PROMPT, ts: Date.now(), op };
      const att = snap.att;
      if (att) {
        if (att.imageId) {
          userMsg.image = { id: att.imageId, kind: att.kind, w: att.width, h: att.height, shared: true }; // reference to an image already in this chat
        } else {
          const id = ctx.uid();
          const res = await store.put({ id, convId: conv.id, kind: "upload", mime: att.blob.type, blob: att.blob, width: att.width, height: att.height, size: att.blob.size, createdAt: Date.now() });
          if (!res.saved) toast(res.reason === "quota" ? T.quota : T.unsaved);
          urls.set(id, { url: att.previewUrl, convId: conv.id }); // the preview URL now belongs to the thread
          userMsg.image = { id, kind: "upload", w: att.width, h: att.height };
        }
        if (op === "edit") userMsg.size = tools.pickSize(att.width, att.height);
      } else userMsg.size = snap.size;
      conv.messages.push(userMsg);
      if (conv.messages.length === 1 && !conv.renamed) conv.title = ctx.makeTitle(userMsg.content);
      conv.updatedAt = Date.now();
      await ctx.save(conv);
      ctx.renderSidebar();
    } catch (e) {
      S.busy = false; ctx.updateComposer();
      toast("Something went wrong. Please try again.");
      return;
    }
    await perform(conv, jobFromUser(userMsg), true);
  }

  function jobFromUser(msg) {
    if (msg.op === "analyze") return { op: "analyze", prompt: msg.content, imageId: msg.image && msg.image.id };
    if (msg.op === "edit") return { op: "edit", prompt: msg.content, srcId: msg.image && msg.image.id, size: msg.size };
    return { op: "generate", prompt: msg.content, size: msg.size };
  }

  /* ---------- the request itself ---------- */
  function setStatus(text) {
    const S = A.ctx.state;
    S.pendingText = text;
    const node = document.getElementById("pendingStatus");
    if (node) node.textContent = text;
  }

  async function needBlob(id) {
    const rec = id ? await store.get(id) : null;
    if (!rec || !rec.blob) throw new ImageError("missing", T.missing);
    return rec.blob;
  }

  async function perform(conv, job, alreadyBusy) {
    const ctx = A.ctx, S = ctx.state;
    if (S.busy && !alreadyBusy) return;
    const retry = () => perform(conv, job);
    if (!navigator.onLine) { S.busy = false; S.error = { convId: conv.id, message: T.offline, retry }; ctx.updateComposer(); ctx.renderThread({ scroll: "bottom" }); return; }

    S.busy = true; S.pendingId = conv.id; S.error = null; S.abort = new AbortController();
    S.pendingText = STATUS[job.op];
    ctx.updateComposer();
    ctx.renderThread({ scroll: "bottom" });
    const signal = S.abort.signal;
    const slow = setTimeout(() => setStatus("Still working — this can take a little while."), cfg.IMAGE_SLOW_NOTICE_MS);
    const onStage = (stage) => setStatus(stage === "verify" ? "Running a quick security check…" : STATUS[job.op]);

    try {
      if (job.op === "analyze") {
        const blob = await needBlob(job.imageId);
        const prep = await tools.scale(blob, cfg.IMAGE_ANALYZE_MAX_SIDE, { type: "image/jpeg", quality: 0.9, keepBelow: 1.5 * MB });
        const image = await tools.blobToDataUrl(prep.blob);
        const out = await AG.imageApi.analyze({ prompt: job.prompt, image, signal, onStage });
        if (!S.convs.has(conv.id)) return;
        conv.messages.push({ id: ctx.uid(), role: "assistant", content: out.reply, ts: Date.now(), sources: [], searched: false });
        conv.updatedAt = Date.now();
        await ctx.save(conv);
      } else {
        const size = cfg.IMAGE_SIZES[job.size] || cfg.IMAGE_SIZES.square;
        let out;
        if (job.op === "generate") {
          out = await AG.imageApi.generate({ prompt: job.prompt, width: size.w, height: size.h, signal, onStage });
        } else {
          const blob = await needBlob(job.srcId);
          // The editing model takes reference images up to 512 x 512: shrink the copy we send, keep aspect ratio.
          const prep = await tools.scale(blob, cfg.IMAGE_EDIT_REF_MAX_SIDE, { type: "image/png", keepBelow: MB });
          const image = await tools.blobToDataUrl(prep.blob);
          out = await AG.imageApi.edit({ prompt: job.prompt, image, width: size.w, height: size.h, signal, onStage });
        }
        await saveResult(conv, out.image, job);
      }
    } catch (err) {
      S.error = { convId: conv.id, message: err && err.kind ? err.message : "Something went wrong. Please try again.", retry };
    } finally {
      clearTimeout(slow);
      S.busy = false; S.abort = null; S.pendingText = "";
      ctx.updateComposer();
      ctx.renderSidebar();
      if (S.activeId === conv.id) ctx.renderThread({ scroll: S.error ? "bottom" : "reply" });
    }
  }

  /** Stores a generated / edited image as a new assistant message. Originals are never overwritten. */
  async function saveResult(conv, dataUrl, job) {
    const ctx = A.ctx;
    const blob = tools.dataUrlToBlob(dataUrl);
    let dims;
    try { dims = await tools.probe(blob); } catch (e) { throw new ImageError("bad_response", T.bad_response); }
    if (!ctx.state.convs.has(conv.id)) return; // chat was deleted while waiting
    const kind = job.op === "edit" ? "edited" : "generated";
    const id = ctx.uid();
    const res = await store.put({ id, convId: conv.id, kind, mime: blob.type, blob, width: dims.width, height: dims.height, size: blob.size, createdAt: Date.now() });
    if (!res.saved) toast(res.reason === "quota" ? T.quota : T.unsaved);
    conv.messages.push({
      id: ctx.uid(), role: "assistant", ts: Date.now(),
      content: (kind === "edited" ? "Edited image: " : "Generated image: ") + clip(job.prompt, 160),
      image: { id, kind, w: dims.width, h: dims.height, prompt: job.prompt, size: job.size, srcId: job.srcId || null }
    });
    conv.updatedAt = Date.now();
    await ctx.save(conv);
  }

  /* ---------- thread rendering ---------- */
  function figure(info, extra) {
    const S = A.ctx.state;
    const fig = el("figure", { class: "ag-img " + (extra || "") });
    if (info.w && info.h) { fig.style.setProperty("--ar", String(info.w / info.h)); fig.classList.add("has-ar"); }
    const gone = (text) => { fig.classList.add("is-gone"); fig.replaceChildren(el("span", { class: "ag-img-note" }, icon("image"), text)); };
    if (info.deleted) { gone("Image removed from this device"); return fig; }
    const img = el("img", { alt: info.prompt ? "Image: " + clip(info.prompt, 100) : "Image", decoding: "async", draggable: "false" });
    img.addEventListener("load", () => fig.classList.add("is-loaded"));
    img.addEventListener("error", () => gone("This image isn't available"));
    fig.append(img);
    getUrl(info.id, S.activeId).then((url) => { if (url) img.src = url; else gone("This image isn't available on this device"); }).catch(() => gone("This image isn't available"));
    return fig;
  }

  const mini = (label, name, onClick) => el("button", { type: "button", class: "mini", "aria-label": label, title: label, onclick: onClick }, icon(name));

  function userImage(msg) { return figure(msg.image, "ag-user-img"); }

  function userTools(msg) {
    const info = msg.image;
    if (!info || info.deleted || info.shared) return null;
    return [mini("Edit this image", "edit", () => startEdit(info)), mini("Remove image from this device", "trash", () => deleteImage(msg))];
  }

  function assistantNode(msg, time) {
    const info = msg.image, gone = !!info.deleted;
    const actions = [];
    if (!gone) actions.push(mini("Download image", "download", () => downloadImage(msg)));
    actions.push(mini("Regenerate", "refresh", () => regenerateImage(msg)));
    if (!gone) actions.push(mini("Edit image", "edit", () => startEdit(info)), mini("Remove image from this device", "trash", () => deleteImage(msg)));
    return el("article", { class: "msg assistant" },
      el("img", { class: "logo-tile mark", src: "logo-icon.png", alt: "", width: 28, height: 28 }),
      el("div", { class: "msg-body" }, figure(info, "ag-result"), el("div", { class: "meta" }, actions, time)));
  }

  /* ---------- actions ---------- */
  async function downloadImage(msg) {
    const info = msg.image;
    const rec = await store.get(info.id);
    if (!rec || !rec.blob) { toast(T.missing); return; }
    const base = info.kind === "edited" ? "adultgpt-edited-image" : info.kind === "generated" ? "adultgpt-generated-image" : "adultgpt-image";
    try {
      const how = await tools.saveBlob(rec.blob, base + "." + (tools.EXT[rec.blob.type] || "png"));
      if (how === "downloaded") toast("Download started");
    } catch (e) { toast("Couldn't download this image. Try again."); }
  }

  function regenerateImage(msg) {
    const ctx = A.ctx, S = ctx.state, conv = ctx.active();
    if (!conv || busy()) { toast("Please wait for the current request to finish."); return; }
    if (!navigator.onLine) { toast(T.offline); return; }
    const i = msg.image;
    // Same prompt, same shape. The earlier image stays in the chat.
    const job = i.kind === "edited" ? { op: "edit", prompt: i.prompt, srcId: i.srcId, size: i.size } : { op: "generate", prompt: i.prompt, size: i.size };
    perform(conv, job);
  }

  async function deleteImage(msg) {
    const ctx = A.ctx, conv = ctx.active();
    if (!conv) return;
    const ok = await modal({ title: "Remove this image?", body: "It will be removed from this device. The conversation stays, and this can't be undone.", confirmLabel: "Remove", danger: true });
    if (!ok) return;
    const id = msg.image.id;
    revoke(id);
    await store.remove(id);
    for (const m of conv.messages) if (m.image && m.image.id === id) m.image.deleted = true;
    if (A.attach && A.attach.imageId === id) clearAttachment();
    await ctx.save(conv);
    ctx.renderThread();
    toast("Image removed");
  }

  /* ---------- hooks used by chat.js ---------- */
  function onConversationChange(id) {
    for (const [imgId, v] of [...urls]) if (v.convId !== id) revoke(imgId);
    if (A.attach && !A.attach.own) clearAttachment(); // a reference to an image in another chat no longer applies
  }
  async function purgeConversation(convId) {
    for (const [imgId, v] of [...urls]) if (v.convId === convId) revoke(imgId);
    await store.removeByConv(convId);
  }
  async function purgeAll() {
    for (const imgId of [...urls.keys()]) revoke(imgId);
    await store.clear();
  }

  /* ---------- init ---------- */
  function init(ctx) {
    A.ctx = ctx;
    dom = { strip: $("#composerStrip"), file: $("#imageInput"), attach: $("#attachBtn"), gen: $("#genChip"), input: $("#input") };
    dom.attach.addEventListener("click", () => { AG.turnstile.preload(); dom.file.click(); });
    dom.file.addEventListener("change", () => { const f = dom.file.files && dom.file.files[0]; dom.file.value = ""; if (f) handleFile(f); });
    dom.gen.addEventListener("click", () => {
      if (dom.gen.disabled) return;
      A.gen = !A.gen;
      if (A.gen) AG.turnstile.preload();
      sync();
      if (A.gen) dom.input.focus();
    });
    dom.input.addEventListener("paste", (e) => {
      const f = e.clipboardData && [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
      if (f && !busy()) { e.preventDefault(); handleFile(f); }
    });
    sync();
  }

  AG.images = { init, refresh, isActive, canSendWithoutText, placeholder, submit, perform, jobFromUser, userImage, userTools, assistantNode, onConversationChange, purgeConversation, purgeAll };
})(window.AG);
