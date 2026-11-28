# ADULTGPT — Frontend

No Limits. Just Answers. A vanilla HTML / CSS / JavaScript chat app (no framework, no build step) that talks to your existing backend. The backend is not modified.

## Run locally
Service workers and installation need `http://localhost` or HTTPS, so don't just double-click `index.html`. From this folder:

    python3 -m http.server 8080      # then open http://localhost:8080

## Deploy
Upload the whole folder to any static host (Netlify, Vercel static, Cloudflare Pages, GitHub Pages, Render Static Site). No build command, publish directory is the project root.
When you change files, bump `CACHE_VERSION` in `sw.js` so installed apps pick up the update.

**CORS:** if you set `FRONTEND_ORIGIN` on the Render backend, add your deployed site URL to it (comma-separated). If it is empty, any origin is allowed.

## Backend URL
`config.js` → `API_BASE_URL`. Only `POST /api/chat` and a `GET /` wake-up ping are used.

## Install as an app
- Android / desktop Chrome and Edge: Settings → App → Install (or the browser's install icon).
- iPhone / iPad: Safari → Share → Add to Home Screen.

## Local storage
- Conversations: IndexedDB (`adultgpt` → `conversations`), saved automatically on this device only.
- Preferences (theme, Web Search, last open chat): localStorage keys starting with `adultgpt.`
- No account, no cloud copy. Clearing site data or uninstalling the app erases chats; chats don't sync between devices.
- Each request sends the new message plus the last 12 messages of that chat (the backend's limit). The model name returned by the backend is ignored and never shown.

## Structure
    Everything lives in the root folder (no sub-folders): index.html, manifest.json, sw.js,
    CSS: themes.css (tokens), style.css, responsive.css, glass.css (liquid glass layer)
    JS: config, storage, api, markdown, ui, settings, chat, app
    Images/fonts: logo-icon.png, logo-full.png, bg-art.webp, icon-192/512.png, apple-touch-icon.png, favicon-32.png, Inter-*.woff
