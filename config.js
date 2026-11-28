/* ADULTGPT — configuration. Change the backend URL here and nowhere else. */
window.AG = window.AG || {};
AG.config = {
  API_BASE_URL: "https://personal-ai-chatbot-backend-775m.onrender.com",
  HISTORY_LIMIT: 12,          // backend accepts at most 12 history items
  MAX_MESSAGE_LENGTH: 10000,  // backend rejects longer messages
  REQUEST_TIMEOUT_MS: 100000, // backend itself times out at 90s
  SLOW_NOTICE_MS: 8000,       // show "waking up" note after this long
  VERSION: "1.0.0"
};
