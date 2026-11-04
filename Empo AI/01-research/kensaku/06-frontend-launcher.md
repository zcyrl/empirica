# Kensaku — frontend launcher UX

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src/App.tsx`, `src/components/` (`SearchBar.tsx`, `VirtualGrid.tsx`, `ResultItem.tsx`, `FileRow.tsx`, `PreviewDialog.tsx`, `SettingsModal.tsx`, `SetupModal.tsx`, `SlashMenu.tsx`, `ScopeMenu.tsx`, `FilterChips.tsx`, `CategoryChips.tsx`, `KeyHintStrip.tsx`, `EmptyState.tsx`, `HoverDetails.tsx`, `DuplicatesModal.tsx`, `DetailsDialog.tsx`), `src/lib/` (`query.ts`, `format.ts`, `thumbnails.ts`, `hints.ts`), `src-tauri/src/commands.rs`, `src-tauri/src/preview.rs`, `src-tauri/src/main_window.rs`.

`[source]` unless labelled otherwise.

## 1. Shell layout

`src/App.tsx:73-1296` wires: `SetupModal`-gated first run (`is_setup_complete`), `SearchBar`, `SlashMenu`/`ScopeMenu`, `interpretation Understood as`, `CategoryChips + ResultControls`, `FilterChips`, command output, `VirtualGrid → ResultItem(grid)/FileRow(list)`, `HomeView` (recents), `DuplicatesModal/ContextMenu/DetailsDialog/HelpDialog/PreviewDialog`, settings overlay, `KeyHintStrip`, toasts.

- Default screen: input + list + right-side preview. No tabs, no sidebar, no modes `[source]` `ARCHITECTURE.md:386-388`.
- `SearchBar.tsx:1-91`: Spotlight capsule, rotating placeholders (`Search everything / invoice… / type:pdf… / screenshots…`), `Terminal` glyph in command mode (`/`/`>`), live `N results / No results`, `Esc` clears.
- Chips under the input appear only when a filter/scope is active; click removes `[source]` `ARCHITECTURE.md:390`.
- `/` in the box = command menu (filters, `/dupes`, `/reindex`, `/doctor`, `/settings`); `@` = directory scope picker inserting `in:"<path>"`; `>` = verbatim command prefix `[source]` `ARCHITECTURE.md:391-392`, `App.tsx:605-674`.
- Sort control: Best match / Newest / Oldest / Largest / Name, executed server-side (`SortOrder::parse`, `commands.rs:203-206`) `[source]` `ARCHITECTURE.md`, `App.tsx:1090-1103`.
- Facets (`SearchResponse.facets`) computed server-side over the full matched set before the display limit; `CategoryChips` click = include, Alt-click = exclude `[source]` `App.tsx:552-578`, `USAGE.md:105-127`.

## 2. Perceived-speed rules

- Render previous results during computation; fire immediately on Enter/paste; prefetch top-5 snippets; never animate reordering; empty state = recent files before any query `[source]` `ARCHITECTURE.md:396-404`.
- Stale-while-revalidate: 40 ms debounce, keep old results, monotonic `seq` guard discards stale responses `[source]` `App.tsx:292-340`.
- Snippets post-paint via `IntersectionObserver` (top-20) + `path⊘mtime⊘query` LRU-200; extraction-free server path (`MAX_SNIPPET 499`, `compute_snippets`, `get_snippets(paths ≤ 50)`) `[source]` `App.tsx:56-71,342-440`, `commands.rs:236-275`.
- Infinite scroll with `offset` dedup + `exhaustedKey`; results never reorder (stable keys, server sort) `[source]` `App.tsx:442-477`.
- Bottom bar: `12 ms · 1,204,553 files · 2 s old · semantic ✓` (latency, corpus, freshness, tier) `[source]` `ARCHITECTURE.md:394`.
- Freshness banner + semantic `≈` badge (vector-only hits, no mode switch) `[source]` `ARCHITECTURE.md`.

## 3. Launcher behaviours

- Hidden-to-tray start; global summon keystroke (default `Alt+Space`, `CONFIG.md:27`); memory trimmed while hidden; reopen restores last query (`remember_query`/`last_query`) `[source]` `App.tsx:79-89`, `main_window.rs`, `commands.rs:1284-1296`.
- Blur-hide unless `app_mode==app` or a modal is open; `Esc` clears the query, second `Esc` hides in `launcher` mode `[source]` `App.tsx:909-960`.
- Recents ranked by frecency (`opens`, `last_open`) and persisted across restarts; Home shows recent files/queries/pins/suggestions from the local usage table `[source]` `commands.rs:1062-1137`, `ARCHITECTURE.md:664-680`.
- Right-click: open, show in folder, copy path, details; Space previews (Quick Look) for PDFs/images/text; grid or list layout; full keyboard nav `[source]` `README.md`.
- Drag-out: `ResultItem`/`FileRow` draggable into other apps (copies the file, not just the path) — per-OS tested on Finder/Explorer/Files `[source]` `PLAN.md` §2.4 (shipped after plan).
- First run (shipped): Welcome → Folders → Preferences → Optional packs → Scanning → Done; `first_scan_done` marker gates `is_setup_complete()`; `complete_setup` saves config + starts indexing but does not mark Done; kill mid-scan resumes to Scanning; Settings → About offers **Run setup again** `[source]` `ARCHITECTURE.md:738-780`, `commands.rs:966-1038`.

## 4. Preview and thumbnails

- `get_file_preview → FilePreview{preview_type: dir/image/pdf/doc/presentation/sheet/text/binary, width/height, total_lines/child_count}` `[source]` `commands.rs:527-643`, `preview.rs`.
- `get_thumbnail` (320 px JPEG) + `get_thumbnail_data` (`data:` URL); Tauri `assetProtocol` serves `$CONFIG/kensaku/thumbs/**` `[source]` `commands.rs:679,1575`, `tauri.conf.json:16-25`, `lib/thumbnails.ts:39-62`.
- Monospace highlighted code/text; page render for PDF; thumbnail for images; virtualized list with fixed row height (no layout shift) `[source]` `ARCHITECTURE.md`.

## 5. Settings (progressive disclosure)

Watched folders, exclusion preset, shortcut, and AI toggle stay visible; downloads live in setup; Settings shows installed status + **Run setup again**; everything else is a documented config file, not UI `[source]` `ARCHITECTURE.md:395`.

- `SetupModal`: folders, exclusions, preferences, optional packs (OCR language, semantic models, vision), first-scan progress (files/folders/docs/images/OCR'd/embedded + bar + ETA), Done summary.
- `SettingsModal`: shortcut capture, theme, `app_mode` (launcher/app), autostart (`get/set_autostart`; dev refuses), stats, OCR, models, kit, doctor tabs (`components/settings/*.tsx`).

## 6. What this means for Empo

- Copy the **bottom-bar honesty** (latency · corpus · freshness · tier) and the **chip contract** — a grounded study chat needs the same "where did this come from and how old is it" strip `[inference]`.
- Copy **snippets-post-paint** and **seq-guarded stale-while-revalidate**: students type fast on phones; never block painting on retrieval `[inference]`.
- Do not copy tray/summon/blur-hide; Empo lives inside the Empirica app behind existing auth, not as a desktop summon layer `[inference]`.
