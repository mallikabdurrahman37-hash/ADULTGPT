# ADULTGPT — Frontend

No Limits. Just Answers. A vanilla HTML / CSS / JavaScript chat app (no framework, no build step) that talks to your existing text backend (unchanged) and, for images, to the `adultgpt-image-api` Cloudflare Worker.

## Run locally
Service workers and installation need `http://localhost` or HTTPS, so don't just double-click `index.html`. From this folder:

    python3 -m http.server 8080      # then open http://localhost:8080

## Deploy
Upload the whole folder to any static host. No build command, publish directory is the project root.
- **Vercel:** import the repo, Framework Preset *Other*, leave build command empty, output directory `.` (root).
- **GitHub Pages:** Settings → Pages → deploy from branch `main`, folder `/ (root)`. All paths are relative, so the `/ADULTGPT/` sub-path works.
- Both hostnames (`adultgpt.vercel.app`, `mallikabdurrahman37-hash.github.io`) must stay in the Turnstile widget and in the Worker's `TURNSTILE_HOSTNAMES`.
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

## Image features (v1.1.0)
Added inside the existing chat — no new pages, no new framework:
- **Analyze** — tap the picture button next to the input, choose a PNG / JPEG / WebP, optionally type a question, send. The answer arrives as a normal assistant message.
- **Create** — turn on the **Image** chip, pick Square / Portrait / Landscape, describe the image, send. The result appears in the chat with **Download**, **Regenerate**, **Edit** and **Remove** buttons.
- **Edit** — press **Edit** on any generated, edited or uploaded image (or attach a picture and choose *Edit it*), describe the change, send. The result is a *new* message; the original is never overwritten.
- Plain text messages still go to the Render backend exactly as before (`/api/chat`, same payload). Only image requests go to the Worker.

### Turnstile Site Key
`config.js` → `TURNSTILE_SITE_KEY` (public key only — the Secret Key lives in the Worker as `TURNSTILE_SECRET`). Each image request renders a fresh Turnstile widget (explicit rendering, actions `image_analyze`, `image_generate`, `image_edit`), uses the single-use token once and removes the widget. The widget is invisible unless Cloudflare needs the person to interact. Set the key to `YOUR_CLOUDFLARE_TURNSTILE_SITE_KEY` and image requests stop with a friendly "not set up" message.

### Image settings (`config.js`)
`IMAGE_API_BASE_URL`, `IMAGE_SIZES` (1024×1024, 768×1024, 1024×768), reference-image limit `IMAGE_EDIT_REF_MAX_SIDE` (512), upload limits and timeouts. Editing resizes only the *copy sent to the model* to fit 512×512 (aspect ratio kept); the stored image and the result keep their full resolution. The edit output shape follows the source image (nearest of the three sizes).

### Local image storage
IndexedDB `adultgpt` is now version 2: the existing `conversations` store is untouched and an `images` store holds the image blobs. Messages that have images carry an `image` field (id, kind, size). Deleting an image, a conversation, clearing a conversation or "Delete all" removes the matching blobs. If the browser is out of space the image is kept in memory for the session and the person is told to download it. Local data is not a backup: clearing site data or uninstalling the PWA removes it.

### Notes
- **Regenerate** on an image adds a new image with the same prompt/shape (the previous one stays). Regenerate on a text answer behaves as before.
- Image features need an internet connection. Nothing from the Worker, Turnstile or the images is cached by the service worker (shell files only).
- **Local testing:** the Turnstile widget and the Worker only accept your two approved hostnames, so on `localhost` the interface works but image requests will be refused. Test image features on the Vercel / GitHub Pages deployment, or temporarily add `localhost` to the Turnstile widget hostnames and the Worker's `TURNSTILE_HOSTNAMES` / allowed origins.

### Files changed in this update
Modified: `index.html` (composer controls, icons, two copy lines in Settings, new script/CSS tags), `chat.js` (small hooks: image messages, retry, delete/purge, composer submit), `storage.js` (images store, schema v2), `config.js` (image settings), `sw.js` (cache v5 + new files).
New: `images.js`, `imgtools.js`, `turnstile.js`, `imageapi.js`, `images.css`.
Unchanged: `api.js` (text backend), `app.js`, `settings.js`, `ui.js`, `markdown.js`, all other CSS, assets, `manifest.json`.

## Structure
    Everything lives in the root folder (no sub-folders): index.html, manifest.json, sw.js,
    CSS: themes.css (tokens), style.css, responsive.css, glass.css (liquid glass layer)
    JS: config, storage, api, imgtools, turnstile, imageapi, markdown, ui, settings, images, chat, app
    Image UI styles: images.css
    Images/fonts: logo-icon.png, logo-full.png, bg-art.webp, icon-192/512.png, apple-touch-icon.png, favicon-32.png, Inter-*.woff
