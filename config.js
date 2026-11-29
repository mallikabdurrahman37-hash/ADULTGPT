/* ADULTGPT — configuration. Change the backend URL here and nowhere else. */
window.AG = window.AG || {};
AG.config = {
  API_BASE_URL: "https://personal-ai-chatbot-backend-775m.onrender.com",
  HISTORY_LIMIT: 12,          // backend accepts at most 12 history items
  MAX_MESSAGE_LENGTH: 10000,  // backend rejects longer messages
  REQUEST_TIMEOUT_MS: 100000, // backend itself times out at 90s
  SLOW_NOTICE_MS: 8000,       // show "waking up" note after this long
  VERSION: "1.1.0",

  /* ---- Image features (separate Cloudflare Worker; the text backend above is untouched) ---- */
  IMAGE_API_BASE_URL: "https://adultgpt-image-api.mallikabdurrahman37.workers.dev",
  /* Public Cloudflare Turnstile Site Key (safe to be in frontend code). The Secret Key lives only in the Worker. */
  TURNSTILE_SITE_KEY: "0x4AAAAAAGX5njDdfaZuhYZm",
  TURNSTILE_TIMEOUT_MS: 60000,
  IMAGE_ANALYZE_TIMEOUT_MS: 90000,
  IMAGE_GENERATE_TIMEOUT_MS: 120000, // also used for editing
  IMAGE_SLOW_NOTICE_MS: 12000,
  IMAGE_MAX_FILE_BYTES: 15 * 1024 * 1024, // reject picks larger than this
  IMAGE_STORE_MAX_SIDE: 2048,             // uploads bigger than this are downscaled before saving locally
  IMAGE_ANALYZE_MAX_SIDE: 1568,           // longest side sent for analysis
  IMAGE_EDIT_REF_MAX_SIDE: 512,           // the editing model accepts reference images up to 512 x 512
  IMAGE_DEFAULT_ASK_PROMPT: "Describe this image in detail.",
  /* Output sizes for generation / editing. Edit these if your Worker supports other values. */
  IMAGE_SIZES: {
    square:    { w: 1024, h: 1024, label: "Square" },
    portrait:  { w: 768,  h: 1024, label: "Portrait" },
    landscape: { w: 1024, h: 768,  label: "Landscape" }
  }
};
