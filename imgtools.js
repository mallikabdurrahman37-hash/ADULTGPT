/* Image helpers: validation, local decoding / resizing, data-URL conversion, saving to the device. Everything runs in the browser. */
(function (AG) {
  const cfg = AG.config;

  class ImageError extends Error {
    constructor(kind, message) { super(message); this.kind = kind; }
  }

  /* User-facing text only. No provider names, model IDs or technical details. */
  const TEXT = {
    offline: "You're offline. Image features need an internet connection.",
    network: "Can't reach the image service right now. Check your connection and try again.",
    timeout: "This is taking longer than expected. Please try again.",
    verify: "The security check didn't complete. Please try again.",
    verifyLoad: "The security check couldn't load. Check your connection and try again.",
    verifyDomain: "The security check isn't available on this site address.",
    config: "Image features aren't set up on this site yet.",
    rate: "You're sending image requests quickly. Wait a moment and try again.",
    toolarge: "That image is too large to process. Try a smaller one.",
    invalid: "That request couldn't be processed. Try different wording or another image.",
    bad_response: "The image service sent back something unexpected. Please try again.",
    aborted: "Response stopped.",
    analyze: "Couldn't analyze this image right now. Please try again.",
    generate: "Couldn't create the image right now. Please try again.",
    edit: "Couldn't edit the image right now. Please try again.",
    missing: "That image is no longer stored on this device.",
    type: "That file type isn't supported. Choose a PNG, JPEG or WebP image.",
    size: "That image is too large. Choose one under " + Math.round(cfg.IMAGE_MAX_FILE_BYTES / 1048576) + " MB.",
    unreadable: "That file couldn't be read as an image.",
    quota: "This device is out of storage, so the image wasn't saved. Download it now to keep it.",
    unsaved: "This image couldn't be saved on your device. Download it now to keep it."
  };

  const ALLOWED = ["image/png", "image/jpeg", "image/webp"];
  const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

  /** Returns null when the file is acceptable, otherwise a TEXT key. */
  function validateFile(file) {
    if (!file || !file.size) return "unreadable";
    if (!ALLOWED.includes(file.type)) return "type";
    if (file.size > cfg.IMAGE_MAX_FILE_BYTES) return "size";
    return null;
  }

  /** Decodes a blob. Returns { source, width, height, close() }; always call close() when finished. */
  async function decode(blob) {
    if ("createImageBitmap" in window) {
      try {
        const bmp = await createImageBitmap(blob);
        return { source: bmp, width: bmp.width, height: bmp.height, close() { if (bmp.close) bmp.close(); } };
      } catch (e) { /* fall back to <img> below */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, close() { URL.revokeObjectURL(url); } });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new ImageError("unreadable", TEXT.unreadable)); };
      img.src = url;
    });
  }

  async function probe(blob) {
    const d = await decode(blob);
    const out = { width: d.width, height: d.height };
    d.close();
    if (!out.width || !out.height) throw new ImageError("unreadable", TEXT.unreadable);
    return out;
  }

  /** Fits the image inside maxSide x maxSide (aspect ratio kept, never enlarged) and re-encodes it.
      With opts.keepBelow (bytes) a PNG/JPEG that already fits is returned untouched. */
  async function scale(blob, maxSide, opts = {}) {
    const type = opts.type || "image/jpeg";
    const d = await decode(blob);
    try {
      const ratio = Math.min(1, maxSide / Math.max(d.width, d.height));
      const w = Math.max(1, Math.round(d.width * ratio)), h = Math.max(1, Math.round(d.height * ratio));
      if (ratio === 1 && opts.keepBelow && blob.size <= opts.keepBelow && (blob.type === "image/png" || blob.type === "image/jpeg")) {
        return { blob, width: w, height: h, scaled: false };
      }
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const g = canvas.getContext("2d");
      if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(d.source, 0, 0, w, h);
      const out = await new Promise((resolve) => canvas.toBlob(resolve, type, opts.quality || 0.9));
      canvas.width = canvas.height = 0; // release the pixel buffer on low-memory devices
      if (!out) throw new ImageError("unreadable", TEXT.unreadable);
      return { blob: out, width: w, height: h, scaled: ratio < 1 };
    } finally { d.close(); }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new ImageError("unreadable", TEXT.unreadable));
      r.readAsDataURL(blob);
    });
  }

  /** Converts a Base64 image data URL back into a Blob. Throws bad_response if it isn't a real image data URL. */
  function dataUrlToBlob(dataUrl) {
    const m = /^data:(image\/(?:png|jpeg|webp));base64,/i.exec(typeof dataUrl === "string" ? dataUrl : "");
    if (!m) throw new ImageError("bad_response", TEXT.bad_response);
    try {
      const bin = atob(dataUrl.slice(m[0].length));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: m[1].toLowerCase() });
    } catch (e) { throw new ImageError("bad_response", TEXT.bad_response); }
  }

  /** Picks the supported output size whose aspect ratio is closest to w:h. */
  function pickSize(w, h) {
    const r = w && h ? w / h : 1;
    return r > 1.15 ? "landscape" : r < 0.87 ? "portrait" : "square";
  }

  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }

  /** Standard browser download; on iOS the share sheet is used when it can take files. Returns "downloaded" | "shared" | "cancelled". */
  async function saveBlob(blob, filename) {
    if (isIOS() && navigator.canShare && navigator.share) {
      try {
        const file = new File([blob], filename, { type: blob.type });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return "shared"; }
      } catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.rel = "noopener";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return "downloaded";
  }

  AG.ImageError = ImageError;
  AG.imgText = TEXT;
  AG.imgtools = { validateFile, decode, probe, scale, blobToDataUrl, dataUrlToBlob, pickSize, saveBlob, EXT };
})(window.AG);
