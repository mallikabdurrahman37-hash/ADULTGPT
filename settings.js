/* Theme, Web Search preference and the Settings dialog. */
(function (AG) {
  const { $, $$, toast } = AG.ui;
  const prefs = AG.storage.prefs;
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

  function getTheme() { const t = prefs.get("theme", "system"); return ["light", "dark", "system"].includes(t) ? t : "system"; }

  function applyTheme() {
    const pref = getTheme();
    const dark = pref === "dark" || (pref === "system" && darkQuery.matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    $('meta[name="theme-color"]').setAttribute("content", dark ? "#0c0809" : "#f6efe6");
    $$("[data-theme-value]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themeValue === pref)));
  }

  function setTheme(value) { prefs.set("theme", value); applyTheme(); }

  function getSearch() { return prefs.get("search", "false") === "true"; }
  function setSearch(on) {
    prefs.set("search", on);
    syncSearch();
    document.dispatchEvent(new CustomEvent("ag:search", { detail: on }));
  }
  function syncSearch() { $$("[data-search-toggle]").forEach((b) => b.setAttribute("aria-checked", String(getSearch()))); }

  function openSettings(section) {
    const dialog = $("#settingsDialog");
    if (!dialog.open) dialog.showModal();
    const target = section && $("#" + section);
    requestAnimationFrame(() => { if (target) target.scrollIntoView({ block: "start" }); else $(".dlg-scroll", dialog).scrollTop = 0; });
  }

  function init() {
    applyTheme();
    syncSearch();
    darkQuery.addEventListener("change", applyTheme);
    $$("[data-theme-value]").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeValue)));
    $$("[data-search-toggle]").forEach((b) => b.addEventListener("click", () => {
      setSearch(!getSearch());
      toast(getSearch() ? "Web Search is on" : "Web Search is off");
    }));
  }

  AG.settings = { init, getSearch, setSearch, openSettings };
})(window.AG);
