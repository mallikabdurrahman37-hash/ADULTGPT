/* App bootstrap: navigation drawer, header menu, offline state, install prompt, service worker. */
(function (AG) {
  const { $, openMenu, initDialogs } = AG.ui;
  const app = $("#app"), sidebar = $("#sidebar");
  const mobileQuery = window.matchMedia("(max-width: 860px)");
  let installPrompt = null;

  function setNav(open) {
    app.classList.toggle("nav-open", open);
    $("#openNav").setAttribute("aria-expanded", String(open));
    sidebar.inert = mobileQuery.matches && !open;
  }
  const closeNav = () => setNav(false);

  function isStandalone() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }

  function refreshInstallUi() {
    $("#installRow").hidden = !installPrompt || isStandalone();
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    $("#iosHint").hidden = !ios || isStandalone();
  }

  function openHeaderMenu() {
    const items = [
      { label: "Settings", icon: "sliders", onClick: () => AG.settings.openSettings("secAppearance") },
      { label: "Chat preferences", icon: "globe", onClick: () => AG.settings.openSettings("secChat") }
    ];
    if (AG.chat.hasActive()) items.push({ label: "Rename conversation", icon: "edit", onClick: () => AG.chat.renameConversation() });
    items.push({ label: "Clear conversation", icon: "trash", danger: true, onClick: () => AG.chat.clearCurrent() },
      { divider: true },
      { label: "About ADULTGPT", icon: "info", onClick: () => $("#aboutDialog").showModal() });
    openMenu($("#moreBtn"), items);
  }

  /* Keep the layout above the on-screen keyboard (notably on iOS). */
  function trackViewport() {
    if (!window.visualViewport) return;
    const apply = () => { document.documentElement.style.setProperty("--app-h", visualViewport.height + "px"); if (visualViewport.offsetTop) window.scrollTo(0, 0); };
    visualViewport.addEventListener("resize", apply);
    apply();
  }

  async function init() {
    AG.settings.init();
    initDialogs();
    $("#aboutVersion").textContent = AG.config.VERSION;
    trackViewport();

    $("#openNav").addEventListener("click", () => setNav(true));
    $("#closeNav").addEventListener("click", closeNav);
    $("#scrim").addEventListener("click", closeNav);
    mobileQuery.addEventListener("change", () => setNav(false));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && app.classList.contains("nav-open") && !document.querySelector("dialog[open]")) closeNav(); });
    setNav(false);

    $("#moreBtn").addEventListener("click", openHeaderMenu);
    $("#sidebarSettings").addEventListener("click", () => { closeNav(); AG.settings.openSettings("secAppearance"); });
    $("#clearAllBtn").addEventListener("click", async () => { if (await AG.chat.clearAll()) $("#settingsDialog").close(); });

    window.addEventListener("online", () => { AG.chat.setOnline(true); AG.api.warmUp(); });
    window.addEventListener("offline", () => AG.chat.setOnline(false));

    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; refreshInstallUi(); });
    window.addEventListener("appinstalled", () => { installPrompt = null; refreshInstallUi(); });
    $("#installBtn").addEventListener("click", async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => {});
      installPrompt = null; refreshInstallUi();
    });
    refreshInstallUi();

    await AG.chat.init();
    AG.chat.setOnline(navigator.onLine);
    AG.storage.requestPersistence();
    AG.api.warmUp();

    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  AG.app = { closeNav };
  init();
})(window.AG);
