# Empo — standalone app

A local, installable version of the Empo frontend supplied in
[`../`](../). It turns the static mobile/desktop HTML into one responsive app
that opens from the application launcher.

**Status:** UI preview. The interface, conversations, sources, Generate, and
Eval work locally. The AI, PDF extraction, retrieval, and citations are
intentionally **not connected** yet. Everything that is mocked is labelled in
the app and listed below.

The app ships with two appearances:

- **Glass** (default) — a light frosted/liquid treatment adapted from the
  supplied `Elements Resource/Glass UI` reference. Frosted glass is used for
  readable surfaces (sidebar, cards, chat bubbles, composer, sheets); liquid
  glass is used for small controls (send, action chips, nav lens, switches).
- **Material** — the original warm, opaque UI.

Switch them in **Settings → Appearance**; the choice is saved on this laptop.
The glass treatment uses plain blur/saturate (no SVG displacement filter), has
a `@supports` opaque fallback, and respects `prefers-reduced-motion`.

## Install on this laptop

```fish
cd '/home/vom/Projects/Empirica/Empo AI/Frontend/app'
./scripts/install.sh
```

That creates:

- `~/.local/bin/empo-app` — launch from a terminal
- `~/.local/share/applications/empo.desktop` — the launcher entry
- `~/.local/share/icons/hicolor/512x512/apps/empo.png` — the app icon

Open **Empo** from the application launcher, or run:

```fish
empo-app
```

The default window is phone-sized. Resize it wider than 900 px for the
desktop/sidebar layout, or use the launcher action **Open desktop layout**.

Remove the launcher entry:

```fish
./scripts/uninstall.sh
```

## What works

- **Chat** — send a message, get a local preview reply, citations for the demo
  bank, estimated token counts, and a thinking state.
- **Conversations** — create, switch, search, rename via first message, and
  delete. Stored in `localStorage` on this laptop.
- **Home** — greeting, recent conversations, source summary, quick actions.
- **Generate** — choose a topic, count, and style. RER and gas-test questions
  come from the demo bank with citations; other topics use clearly labelled
  local templates.
- **Eval** — keyword rubric for the RER demo, with covered/missing points and a
  model answer. Other topics use a generic keyword check.
- **Sources** — list, add, and remove PDFs with the prototype limits
  (25 MB/file, 8 PDFs, 120 MB total). Files are **metadata only** in this
  build; bytes are not read or uploaded.
- **Settings** — appearance (Glass / Material), level, fallback, offline,
  reset. These match the prototype status line.
- **Responsive layout** — sidebar on desktop, top bar + bottom tab bar on
  mobile, bottom-sheet dialogs on mobile. The active nav item uses a moving
  liquid-glass lens in Glass mode.
- **Keyboard** — `Ctrl/Cmd+K` search, `Ctrl/Cmd+N` new conversation,
  `Ctrl/Cmd+,` settings, `Ctrl/Cmd+1…4` views. `Enter` sends,
  `Shift+Enter` adds a line.

## What is intentionally missing

| Not connected | Where it will go |
| --- | --- |
| Model calls and streaming | `js/ai.js` `previewAnswer()` |
| PDF text extraction, chunking, BM25/vector retrieval | Replace source metadata flow with an upload endpoint; call the Empo service |
| Server-validated citations | Return citation objects from the service, not the model |
| Accounts, entitlements, quotas | Empirica session + `/api/ai/*` proxy |
| Conversation sync across devices | Replace `localStorage` with the thread API |
| Voice input | `#voiceBtn` currently shows a labelled toast |

The three functions in `js/ai.js` are the seam:

```js
previewAnswer(question, mode, sources)   // → { text, citations, tokens, preview }
previewQuestions(topic, count, style, sources)
evaluateAnswer(question, answer)
```

Replace them with `fetch()` calls when the service is available. Keep the
returned shape so the UI does not need to change.

## Run without Electron

Any static server works:

```fish
cd '/home/vom/Projects/Empirica/Empo AI/Frontend/app'
python3 -m http.server 4173
```

Then open <http://127.0.0.1:4173/>. The app has a strict CSP and makes no
network requests.

## Tests

```fish
npm test
```

21 tests cover formatting, state migration, the Glass/Material default and
fallback, source limits, the demo answer bank, the injection guard, question
generation, and the Eval rubric.

## File map

| File | Purpose |
| --- | --- |
| `index.html` | App shell, screens, dialogs, inline icon sprite. |
| `styles.css` | Design tokens, responsive layout, mobile bottom sheets. |
| `js/app.js` | Rendering, events, persistence wiring, dialogs. |
| `js/ai.js` | Preview answer/generate/eval engine and the integration seam. |
| `js/store.js` | State schema, migrations, source limits, seed demo data. |
| `js/format.js` | Time/size/title/token helpers. |
| `js/theme-boot.js` | Applies a saved Material/Glass choice before first paint. |
| `main.cjs` | Electron main process and window. |
| `launch.sh` | Finds `electron44` (or fallback) and opens the app. |
| `scripts/install.sh` | Creates the launcher entry and icon. |
| `assets/` | Empo mark, app icon, bundled Newsreader font, licence. |
| `tests/` | Node test suite. |

## Design source

The original design files stay untouched in the parent folder:
`Frontend/index.html` (desktop), `Frontend/app.html` (phone shell), and
`Frontend/image.png` (desktop reference). This app merges their layout,
palette, type, and interaction ideas into one responsive product shell.

The bundled Newsreader font is under the SIL Open Font License; the licence is
in `assets/fonts/OFL.txt`.
