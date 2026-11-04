# Empo — standalone app

A local, installable version of the Empo frontend supplied in
[`../`](../). It turns the static mobile/desktop HTML into one responsive app
that opens from the application launcher.

**Status:** local desktop app with a local AI bridge. In Electron, Chat,
Generate, and Eval call the same OpenAI-compatible model and PDF retrieval
prototype in [`../../prototype/`](../../prototype/). In a plain browser, or
when the bridge is offline, the labelled preview engine is used instead.

The app ships with two independent appearance axes:

- **Surface:** Material (warm opaque) or Glass (minimal neutral frosted).
- **Mode:** Light or dark. Use the sun/moon button to the left of the search
  icon in the top bar. Both Material and Glass work in both modes.

Switch the surface in **Settings → Appearance**; the mode button is always in
the top bar. The choice is saved on this laptop.

Glass uses plain blur/saturate (no SVG displacement filter), has a `@supports`
opaque fallback, and respects `prefers-reduced-motion`.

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

- **Chat** — sends the question to the local AI bridge, retrieves matching
  pages from the indexed PDFs, and returns a cited answer. The model and key
  stay in Electron's main process. If the bridge is offline, the answer is
  labelled **Preview** and comes from the local demo bank. The local Pro build
  answers openly: when retrieval is thin it answers under the labelled
  **General knowledge** fallback instead of hard-refusing (toggle in Settings).
- **Attachments** — drag files or photos anywhere onto the window, or paste
  with `Ctrl/Cmd+V`, to attach them to the next message. Photos are read by
  the vision model (so "what does this image show?" and marked-answer-sheet
  marking work without retrieval); PDFs and `.md` files are indexed into
  Sources on send. Multiple files are supported and removable before sending.
- **Generate** — asks the bridge for practice questions on any topic that
  matches the indexed material, validates every source/section/page against
  the retrieved chunks, and falls back to clearly labelled templates.
- **Eval** — sends the question and answer to the bridge for a source-grounded
  rubric, then falls back to the local keyword check if the bridge is offline.
- **Conversations** — create, switch, search, rename via first message, and
  delete. Stored in `localStorage` on this laptop. Every request carries up to
  200 recent user/assistant turns (length-capped and token-budgeted) so
  follow-ups like "mark page number 1" or "what about the SER?" resolve
  without starting over. The footer shows the active context window (1M).
- **Home** — greeting, recent conversations, source summary, quick actions.
- **Sources** — list, add, and remove PDFs, photo notes (png/jpg/webp/bmp/
  tiff), and revision notes (.md/.txt) with the local **Pro** limits (80 MB/
  file, 8 sources, 500 MB total). With the bridge online, adding a file copies
  it into the prototype corpus and indexes only the new source (scanned pages
  get OCR through a quality gate; `.md` notes index as text). Removing a
  source here stops it being used for answers (a tombstone prevents re-adding
  it from the bridge); the prototype file is left on disk. Sources already
  indexed by the bridge are synced into this list when the app connects, so
  the count cannot drift from "indexed sources".
- **Photo questions** — attach photos by the 📷 button, drag/drop anywhere on
  the window, or `Ctrl/Cmd+V`. The vision model reads them (labelled, not a
  cited source); multiple files/pictures can be queued and removed before
  sending. Clipboard images without a file path are staged through Electron's
  temp area.
- **Marking question papers** — Empo recognises QP-style sources (many numbered
  questions with A-D options), detects answers circled or written in PDF ink,
  maps each stroke to the option it covers with clean OCR, and reports marks it
  cannot read. A page hint ("mark page number 1", "p. 2", "mark this page")
  limits the scan to that page; if it has no circled answers Empo tries nearby
  and recently shown pages, then says which page it actually marked.
  The answer key is solved by the vision model from the clean page (not OCR
  alone), and each potential wrong answer gets a high-resolution question crop
  as a second opinion. The table shades correct answers green, wrong answers
  red with the correct letter, and unresolved ones amber. Unreadable marks
  explain why they failed and offer an A-D entry box that sends the entered
  answer back to the marker. When there are wrong answers, a button asks
  whether you want an explanation of why they are wrong. A photo/PDF of a
  raster-marked paper goes through the vision detector and is reported the same
  way if handwriting is unclear.
- **Diagrams & figures** — answers about cells, viruses, and the RER include a
  grounded SVG diagram plus the top matching PDF figures, each page-cited.
  Figures render as aspect-preserving 420 px cards (480 px preview, never
  stretched); click one to open a smooth right-hand viewer that fetches the
  full 1200 px copy on demand, with source/page metadata and
  Escape/backdrop close.
- **Settings** — surface (Glass / Material), level, open/labelled fallback
  (on by default in this Pro build), offline, plan label, reset.
- **Responsive layout** — sidebar on desktop, top bar + bottom tab bar on
  mobile, bottom-sheet dialogs on mobile. The active nav item uses a moving
  liquid-glass lens in Glass mode.
- **Keyboard** — `Ctrl/Cmd+K` search, `Ctrl/Cmd+N` new conversation,
  `Ctrl/Cmd+,` settings, `Ctrl/Cmd+1…4` views. `Enter` sends,
  `Shift+Enter` adds a line. The mode menu supports arrow keys, Enter, and
  Escape.

## AI bridge

`main.cjs` starts `../../prototype/api_server.py` on an ephemeral loopback
port and keeps the random bridge token. `preload.cjs` exposes only narrow IPC
calls to the renderer (`status`, `answer`, `generate`, `evaluate`, `addSource`,
`setTheme`). The page itself makes no network request, so the strict CSP stays
in place.

The bridge uses `prototype/.env` for `API_KEY`, `BASE_URL`, and `MODEL_NAME`.
Never put a key in the renderer or commit `.env`. If the bridge cannot start,
the app still loads and stays in preview mode; the status bar says
`AI: preview`.

## Run without Electron

Any static server works:

```fish
cd '/home/vom/Projects/Empirica/Empo AI/Frontend/app'
python3 -m http.server 4173
```

Then open <http://127.0.0.1:4173/>. The browser build is preview-only: it has
no preload, no bridge, and no network calls.

## Tests

```fish
npm test
```

The Node suite covers formatting, state migration, the Glass/Material +
light/dark state, Pro source limits (PDF/photo/note), source tombstones,
the demo answer bank, the injection guard, question generation, and the Eval
rubric. The live bridge is exercised with the smoke
commands in `../../prototype/README.md`.

## File map

| File | Purpose |
| --- | --- |
| `index.html` | App shell, screens, dialogs, inline icon sprite. |
| `styles.css` | Design tokens, responsive layout, Material/Glass, light/dark. |
| `js/app.js` | Rendering, events, persistence wiring, dialogs, AI status. |
| `js/ai.js` | Live bridge client plus the labelled preview/fallback engine. |
| `js/store.js` | State schema, migrations, source limits, seed demo data. |
| `js/format.js` | Time/size/title/token helpers. |
| `js/theme-boot.js` | Applies the saved surface and mode before first paint. |
| `main.cjs` | Electron main process, local AI bridge, IPC. |
| `preload.cjs` | Narrow, key-free bridge exposed to the renderer. |
| `launch.sh` | Finds `electron44` (or fallback) and opens the app. |
| `scripts/install.sh` | Creates the launcher entry and icon. |
| `assets/` | Empo star mark, app icon, bundled Newsreader font, licence. |
| `tests/` | Node test suite. |

## Design source

The original design files stay untouched in the parent folder:
`Frontend/index.html` (desktop), `Frontend/app.html` (phone shell), and
`Frontend/image.png` (desktop reference). This app merges their layout,
palette, type, and interaction ideas into one responsive product shell.

The bundled Newsreader font is under the SIL Open Font License; the licence is
in `assets/fonts/OFL.txt`.
