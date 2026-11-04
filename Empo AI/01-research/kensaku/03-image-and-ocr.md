# Kensaku — how images are analyzed

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src-tauri/src/indexer/extract/image.rs`, `src-tauri/src/ocr.rs`, `src-tauri/src/ocr_indra/`, `src-tauri/src/embed/visual.rs`, `src-tauri/src/indexer/burst.rs`, `src-tauri/src/indexer/metadata_db.rs` (burst helpers), `src/lib/thumbnails.ts`.

`[source]` unless labelled otherwise. This is the file the user asked for: every criterion by which Kensaku turns pixels into searchable text (and, in beta, into vectors).

## 1. Which images are eligible

- Backend raster gate `[source]` `src-tauri/src/indexer/extract/image.rs:38-43`: `png | jpg | jpeg | gif | webp | bmp | tiff | tif`.
- Deliberately excluded: HEIC/HEIF (no `image`-crate platform decoder) and SVG (not raster) `[source]` `image.rs:30-34`.
- Frontend gate adds `pdf` to the thumbnail list (`THUMB_EXTS`) but OCR still only runs on the 8 raster extensions `[source]` `src/lib/thumbnails.ts:10-21`.

## 2. Pixel and thumbnail budgets

| Rule | Value | Source |
| --- | --- | --- |
| Max decodable image | `MAX_IMAGE_PIXELS = 50,000,000` (50 MP); larger rejected before pixel allocation | `image.rs:10-14` |
| Header pre-check | `image::image_dimensions`; `w*h > 50M → None` | `image.rs:636-645` |
| Guarded decode | `Limits{max_image_width=w, max_image_height=h, max_alloc=50M*5}` | `image.rs:660-670` |
| Thumbnail | Longest side `THUMB_SIZE = 240`, `thumbnail(240,240).to_rgb8()`, JPEG quality 80, temp `.thumb-<pid>-<seq>.tmp` + atomic rename (Windows: delete+rename) | `image.rs:36,741-788` |
| Freshness | Target exists, `max(w,h)==240`, source decodable, `target.mtime >= source.mtime`; legacy 480 px thumbs regenerated | `image.rs:790-811,1011-1030` |

Doc drift: `docs/ARCHITECTURE.md:253-259` (§5.5) and `BENCHMARKS.md:127` still say "480 px thumbnail"; **code is 240 px** `[inference]` — code is authoritative.

## 3. OCR engines: selection and fallback

Constants `[source]` `src-tauri/src/ocr.rs:12-17`: `tesseract | accurate | indra | none`.

- Config default is `ocr_engine = accurate` `[source]` `src-tauri/src/config.rs:144-148` (the adjacent doc comment saying "tesseract (fast default)" is stale; `default_ocr_engine` + `docs/CONFIG.md:39` confirm `accurate`).
- Effective engine `usable_engine()` `[source]` `src-tauri/src/ocr.rs:205-232`:
  - `indra` selected → `indra ? accurate ? tesseract ? none`
  - `accurate` selected → `accurate ? tesseract ? none`
  - `tesseract` selected → `tesseract ? accurate ? none`
- Per-file dispatch `[source]` `image.rs:489-544` (`ocr_image` + `ocr_decoded_image`; scanned-PDF path stages a temp `kensaku-ocr-<pid>-<seq>.png` for Tesseract): Indra tried first when selected, then accurate, then Tesseract.
- Outcome enum `[source]` `src-tauri/src/ocr.rs:26-37`: `Text(String)` (indexed), `NoText` (engine ran, found nothing — final), `Unavailable` (engine could not run — retried later).
- Status surfaced as `OcrStatus{engine, active_engine, accurate_available/compiled/problem, indra_available/problem}` `[source]` `image.rs:46-105`.
- Revision: `OCR_REVISION = 2` (bump re-queues every image + PDF once); signature = `{usable_engine}:{OCR_REVISION}:{ocr_max_image_bytes}` `[source]` `src-tauri/src/ocr.rs:19-24,236-245`.

### 3.1 Tesseract (always-available fallback)

- Probe: `tesseract --version` + `--list-langs`; `engine_present && !languages.is_empty() → available` `[source]` `image.rs` status builder.
- Invocation: `--psm 3`, `OMP_THREAD_LIMIT=1` / `OMP_NUM_THREADS=1`, hidden console on Windows, stdin-bytes on macOS (avoids per-file TCC prompts), private `TESSDATA_PREFIX` preferred `[source]` `image.rs:142-150,267-271,306-310,571-595,587`.
- Language data: `eng.traineddata` from `tessdata_fast`, reuse if `> 1 MB`, `.part` + rename; lazy dir creation `[source]` `image.rs:81-83,341-427`.
- Cached `tesseract_usable()` probe `[source]` `image.rs:434-464`.

### 3.2 PP-OCRv6 "accurate" (default, ~6 MB pack)

- Pack dir: `<config>/ocr` (`KENSAKU_OCR_PACK_DIR` override); files `det.onnx` (1,780,590 B) + `rec.onnx` (4,462,639 B) + `dict.txt` (27,156 B) ≈ 6.27 MB `[source]` `src-tauri/src/ocr.rs:43-65`, `src-tauri/src/models.rs:58-83`, `README.md`, `LANGUAGES.md:97`.
- Runtime: ONNX Runtime looked up beside the exe, `../Resources`, `../lib/kensaku`, `../lib`, macOS app bundle path, Linux `/usr/lib/kensaku`; `ORT_DYLIB_PATH` override; panic-safe probe `[source]` `src-tauri/src/ocr.rs:90-170`. Runnable iff compiled with `accurate-ocr` + pack present + runtime loadable + self-test passes `[source]` `ocr.rs:195-197`.
- Model: single joint multilingual PP-OCRv6 tiny (Latin/CJK/Korean/Cyrillic); fixed angle detection (no deskew) `[source]` `docs/LANGUAGES.md:100-101`.
- Reading order: `recognize()` with `OrderBy::Horizontal`; space fix via `keys_with_space()` `[source]` `ocr.rs:270-289,336-364`.
- Self-test: known image `001.png` must read `"open settings"` `[source]` `ocr.rs:428-476`.

### 3.3 Indra (optional, ~27 MB pack, deskew + multi-script)

Scope note: upright + straighten + detect + route + CTC + reading-order; no layout/markdown/math/LM `[source]` `src-tauri/src/ocr_indra/engine.rs:1-6`.

- Pack dir `<config>/ocr-indra` (`KENSAKU_INDRA_PACK_DIR` override); 8 files (`det`, `rec`, `rec_cjk`, `rec_rtl`, `rec_world`, `script`, `orient`, `meta.json`) totalling 26,824,128 B ≈ 27 MB `[source]` `ocr_indra/mod.rs:23-46`, `models.rs:90-163`.
- Deskew: `DESKEW_MAX=45.0`, `DESKEW_MIN=0.3`; OpenCV-like bilinear rotate with replicate; 2° grid on 400 px thumb → top-2 + 0 refined at 0.5° then 0.1° on 800 px thumb; blank page → 0 `[source]` `ocr_indra/skew.rs:9-114`.
- Orientation: `PREVIEW_SIDE=1600`, `ORIENT_SIDE=768`, `ORIENT_MIN=0.95`; deskew preview → `orientation()` → quarter-turn (`rot90_cw/ccw` in `imageops.rs:44-63`) → re-estimate skew if turned `[source]` `engine.rs:23-29,122-189`.
- Detection: adaptive second pass (`ADAPTIVE_MIN_H=9.0`, `TARGET_H=12.0`, `MAX_SIDE=2048`) `[source]` `engine.rs:20-22,201-223`.
- Script routing: `ROUTE_SURE=0.95`; groups from `meta.json:script_groups` (`rec_{name}.onnx`); `line_groups()` via `script.onnx`; unsure lines run base too, best confidence wins; `MIN_CONF=0.5` drops rules/checkboxes; dark-line inversion `is_dark_line()`; CTC greedy `run_ctc()` `[source]` `engine.rs:32-36,90-102,260-324,339-366`, `imageops.rs:294-306`.
- Text: `Vocab::decode`, Hangul jamo → syllable composition, RTL detection/flip, leader-line drop `[source]` `ocr_indra/text.rs:47-112,129-244`.
- Claim matches code: auto script router (Latin/Cyrillic + CJK + RTL + World) + auto orientation + deskew `[source]` `LANGUAGES.md:99-101`, `README.md:90`.
- Self-test mirrors accurate (`ocr_indra/mod.rs:110-145`).

## 4. How an image becomes text (step by step)

1. Extension gate (§1) + file-size gate (`content_max_file_size_mb`) + OCR-enabled check (images return `None` before cache when OCR is off) `[source]` `extract/mod.rs:470-486,688-690`.
2. `dimensions()` header check; reject `> 50 MP` `[source]` `image.rs:636-645`.
3. Optional size cap `ocr_max_image_bytes` (`0` = no limit in code; `LANGUAGES.md:117` claims "0 uses 20 MB" — **code is authoritative, doc is stale**) `[source]` `image.rs:20-28,478-487`, `config.rs:153-156`.
4. `decode_guarded()` with allocation limits; EXIF orientation is **not** handled (full-repo grep for `exif/EXIF/orientation` hits only vendor docs and the `ARCHITECTURE.md:543` roadmap bullet) `[source]` `image.rs:660-670` `[inference]`.
5. `usable_engine()` dispatch (§3); Tesseract via temp PNG, accurate/Indra in-process; `Text → indexed`, `NoText → final done`, `Unavailable → retry` `[source]` `image.rs:489-544`, `pdf.rs:158-163`, `extract/mod.rs:691-709`.
6. Whitespace-only OCR output = `NoText` (final); lines with fewer than 3 alphanumerics are dropped from burst signatures but OCR text itself is kept for BM25 `[source]` `indexer/burst.rs:53-68`, `indexer/mod.rs:830-835`.

Scanned-PDF images follow the same engines with a tighter page budget (accurate 20 / Indra 10 / Tesseract 6 pages) `[source]` `extract/pdf.rs:114-120`.

## 5. Thumbnail → perceptual hash (dedupe without full decodes)

- `hash_image()`: `resize_exact(9,8,Triangle) → luma8`, 64 bits (`left > right`, row-major) `[source]` `image.rs:679-700`.
- `phash64()`: decode source then hash; `phash64_from_thumbnail()`: hash the stored thumbnail; `phash64_cached()`: `thumbnail()` then hash (single decode, thumb reused for grid + `/dupes`); `phash64_reusing_fresh_thumbnail()`: hash only if `is_fresh`, else `None` (no source decode — crawl-path optimization) `[source]` `image.rs:703-727`.
- Consumers: preview (`preview.rs:72-79,156`), agent image embedding from thumbnail (`agent/mod.rs:208`) `[source]`.

## 6. Screenshot-burst grouping (why "that error screenshot" collapses to one row)

- Params: `BURST_WINDOW_SECS = 600` (10 min), `MAX_SIGNATURE_LINES = 32` `[source]` `burst.rs:11,15`.
- Signature: lowercase/normalize, drop lines with < 3 alnum, FNV-1a, sort + dedup + truncate-32 `[source]` `burst.rs:37-68`. Requires ≥ 3 lines each side to compare (`usable()`) `[source]` `burst.rs:27-30`.
- Similarity: Sørensen–Dice `text_overlap()` `[source]` `burst.rs:89-109`.
- Rule `is_same_burst()` `[source]` `burst.rs:117-126`: (a) usable + ≥ 3 shared + Dice ≥ 0.70 + Hamming ≤ 10; (b) usable + ≥ 5 shared + Dice ≥ 0.70 + Hamming ≤ 32 (scroll allowance); (c) unusable text + Hamming ≤ 6 only.
- Assignment `assign_burst_for_path` `[source]` `metadata_db.rs:1004-1119`: candidates share the **same directory**, **±10 min** (`modified BETWEEN`), **equal decoded width/height**, nearest-128 by mtime; Hamming `(phash^cand).count_ones()` + `text_overlap` → merge into lowest id. Backfill 50-at-a-time while idle; watcher hooks on write; search collapses rows by `burst` in one in-memory pass; `/dupes` exposes the same groups `[source]` `ARCHITECTURE.md:253-259,265-274`, `watcher.rs:547-566,668,791`, `search/mod.rs:381-399,1524-1525`, `commands.rs:800-807`.

## 7. Visual (CLIP) tier: beta, not in results

- Scaffolding header: "deterministic mock is test-only; live builds return no encoder; visual tier stays disabled" `[source]` `src-tauri/src/embed/visual.rs:1-7`.
- `VISUAL_DIM = 512`, `MOCK=100/ONNX=101`, 224×224 Triangle RGB NCHW preprocessing, hash-projection mock encoder, `active_encoder()` returns `Some(MOCK)` only under `cfg(test)` else `None` `[source]` `visual.rs:16-22,219-335`.
- Config `visual_search_beta_enabled` "only gates the Beta settings tab and model download; intentionally not wired into search yet" `[source]` `config.rs:157-160`.
- Plan (not shipped): SigLIP/CLIP ViT-B/32 int8 `load-dynamic` optional Vision Pack (~155 MB: `vision_model.onnx` 89 MB + `text_model.onnx` 64.5 MB + tokenizer + config), `visual_units(node_id,model_id,vec_id)` + i8 store, RRF fuse, idle VLM captions, opt-in face clustering, ~20 ms/image on 2 threads with battery/fullscreen/query pauses `[source]` `ARCHITECTURE.md:692-712`, `models.rs:199-236,357-359`, `BENCHMARKS.md:142`.
- `[unknown]` Visual retrieval quality: not measured and not in the default search path.

## 8. Battery and idle gating (images)

- `crawl_mode`: `full | balanced` (idle CPU/I-O) `| eco` (also paces on battery); `pause_indexing` gates reads but keeps renames/deletes live `[source]` `config.rs:126-132`.
- Embed queue has a 2-thread pool with `query_in_flight` preemption but its battery check is an unimplemented `TODO` `[source]` `embed/queue.rs:59-92`.
- OCR has no battery/idle gate — only the opt-in `ocr_max_image_bytes` size cap `[source]` §4 step 3.

## 9. What this means for Empo

- Copy **OCR-before-vision**: text in teacher slides, whiteboard photos, and homework scans is higher-value and cheaper than CLIP; keep vision beta until text OCR is measured `[inference]`.
- Copy the **engine ladder** (best → fallback → none) plus per-file `Text/NoText/Unavailable` and the `OCR_REVISION` re-queue rule, so a model-pack upgrade heals the index without a manual rebuild `[inference]`.
- Copy **thumbnail-hash-then-compare** instead of full-image hashing; Empo's R2 originals + 240 px previews follow the same pattern `[inference]`.
- Do not copy screenshot bursts literally; Empo's analogue is **version groups** (same homework brief, multiple uploads) merged only on conservative name + size + time heuristics `[inference]`.
