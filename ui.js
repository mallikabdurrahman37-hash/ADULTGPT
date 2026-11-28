/* Shared UI helpers: DOM builder, icons, toast, dropdown menu, modal dialogs, clipboard. */
(function (AG) {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "i");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  }

  let toastTimer;
  function toast(message) {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove("show"), 2200);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      const ta = el("textarea", { "aria-hidden": "true", style: "position:fixed;opacity:0;top:0" });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  function autosize(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 200) + "px";
  }

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
  function formatTime(ts) {
    const d = new Date(ts);
    return new Date().toDateString() === d.toDateString() ? timeFmt.format(d) : dateFmt.format(d) + ", " + timeFmt.format(d);
  }

  /* ---- dropdown menu ---- */
  let menuNode = null, menuAnchor = null;

  function closeMenu(restoreFocus) {
    if (!menuNode) return;
    menuNode.remove();
    document.removeEventListener("pointerdown", onOutside, true);
    document.removeEventListener("keydown", onMenuKey, true);
    window.removeEventListener("resize", closeMenu);
    if (menuAnchor) { menuAnchor.setAttribute("aria-expanded", "false"); if (restoreFocus === true) menuAnchor.focus({ preventScroll: true }); }
    menuNode = menuAnchor = null;
  }
  function onOutside(e) { if (menuNode && !menuNode.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu(); }
  function onMenuKey(e) {
    if (e.key === "Escape") { e.preventDefault(); closeMenu(true); return; }
    if (e.key === "Tab") { closeMenu(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = $$(".menu-item", menuNode);
    const idx = items.indexOf(document.activeElement);
    items[(idx + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
  }

  function openMenu(anchor, items) {
    const same = menuAnchor === anchor;
    closeMenu();
    if (same) return;
    const node = el("div", { class: "menu", role: "menu" });
    for (const item of items) {
      if (item.divider) { node.append(el("div", { class: "menu-sep", role: "separator" })); continue; }
      node.append(el("button", { type: "button", role: "menuitem", class: "menu-item" + (item.danger ? " danger" : ""), onclick: () => { closeMenu(); item.onClick(); } }, icon(item.icon), el("span", { text: item.label })));
    }
    document.body.append(node);
    menuNode = node; menuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    const r = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - node.offsetWidth, innerWidth - node.offsetWidth - 8));
    let top = r.bottom + 6;
    if (top + node.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - node.offsetHeight - 6);
    node.style.left = left + "px"; node.style.top = top + "px";
    $(".menu-item", node).focus();
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onMenuKey, true);
    window.addEventListener("resize", closeMenu);
  }

  /* ---- confirm / text-input dialog ---- */
  function modal({ title, body, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, input = null }) {
    return new Promise((resolve) => {
      const dialog = $("#modal");
      const field = input ? el("input", { class: "field", type: "text", maxlength: input.maxlength || 80, "aria-label": title }) : null;
      if (field) field.value = input.value || "";
      const cancel = el("button", { class: "btn btn-ghost", type: "button", text: cancelLabel, onclick: () => dialog.close("cancel") });
      const form = el("form", { class: "dlg-body", method: "dialog" },
        el("h2", { class: "dlg-title", text: title }),
        body ? el("p", { class: "dlg-text", text: body }) : null,
        field,
        el("div", { class: "dlg-actions" }, cancel, el("button", { class: "btn " + (danger ? "btn-danger" : "btn-primary"), type: "submit", text: confirmLabel })));
      form.addEventListener("submit", (e) => { e.preventDefault(); dialog.close("ok"); });
      dialog.replaceChildren(form);
      dialog.addEventListener("close", () => {
        const ok = dialog.returnValue === "ok";
        resolve(field ? (ok ? field.value.trim() : null) : ok);
      }, { once: true });
      dialog.returnValue = "";
      dialog.showModal();
      (field || cancel).focus();
      if (field) field.select();
    });
  }

  function initDialogs() {
    $$("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close("cancel"); }));
    $$("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
  }

  AG.ui = { $, $$, el, icon, toast, copyText, autosize, formatTime, openMenu, closeMenu, modal, initDialogs };
})(window.AG);
