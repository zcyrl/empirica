# Kensaku — how texts are analyzed

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src-tauri/src/indexer/extract/` (`mod.rs`, `text.rs`, `delimited.rs`, `office.rs`, `pdf.rs`, `pdf_image.rs`, `external.rs`), `src-tauri/src/indexer/content.rs`, `tokenizer.rs`, `ignore.rs`; docs `docs/EXTRACTORS.md`, `docs/LANGUAGES.md`, `docs/ARCHITECTURE.md` §8.

`[source]` unless labelled otherwise. This is the file the user asked for: every criterion, limit, and branch by which Kensaku turns bytes into searchable text.

## 0. Pipeline shape

```
magic-byte sniff ─► dispatcher ─► built-in or opt-in external extractor
                                     (isolated worker, timeout) ─► state machine
```

`[source]` `docs/ARCHITECTURE.md:372-382`. State machine: `pending → ok | skipped(reason) | failed(reason)`, max 3 attempts with backoff; counts surfaced ("38 files could not be read"), never silently dropped. Each extractor runs with a timeout and panic boundary in its own worker — a malformed file must never take down the daemon.

## 1. Detection: magic first, extension second

`sniff_format(path)` `[source]` `src-tauri/src/indexer/extract/mod.rs:109-179`:

- Reads the first 16 bytes (`n>=4` required).
- Image magics checked first: `89 50 4E 47` (PNG), `FF D8 FF` (JPEG), `GIF8`, `RIFF` (covers WEBP), `BM` (BMP) `[source]` `mod.rs:124-131`.
- ZIP magic `PK\x03\x04` maps to Office/EPUB/OD* **by extension**, defaulting to DOCX `[source]` `mod.rs:133-149`.
- RTF magic `{\rtf` → `Rtf` `[source]` `mod.rs:120-121`.
- `heic/heif` only via extension, not magic `[source]` `mod.rs:170-172` — and then rejected downstream (not decodable).
- `DocumentFormat` enum `[source]` `mod.rs:91-106`; result type `DocumentExtract{text,page_count,is_encrypted,is_scanned,format_name}` `[source]` `mod.rs:81-88`.

Only files passing `is_indexable_extension || is_indexable_file_name || external::handles` are queued `[source]` `src-tauri/src/indexer/mod.rs:697-701`. The indexable list includes text/code plus `pdf,doc,docx,ppt,pptx,xls,xlsx,epub,odt,ods,odp,rtf,pages,key,numbers` and raster `png,jpg,jpeg,gif,bmp,webp,tiff,tif` `[source]` `src-tauri/src/indexer/content.rs:1325-1413`. Archives (`zip,tar,gz,7z,rar`) and media are **name-only** (`NAME_SEARCHABLE_SINCE_V6`, `src-tauri/src/config.rs:328-332`) unless an external plugin handles them `[inference]`.

## 2. Global caps (every extractor obeys these)

| Cap | Value | Source |
| --- | --- | --- |
| File-size gate | `content_max_file_size_mb = 100` MB default (config; above = metadata-only) | `src-tauri/src/config.rs:166-175,272-286` |
| Text cap | `content_max_text_bytes = 4,000,000` default (~2,000 pages) | `src-tauri/src/config.rs:272-286` |
| Live values | Initial statics `20 MB / 1 MB`; replaced at runtime by `set_content_caps` | `extract/mod.rs:38-56`, `src-tauri/src/config.rs:572-579` (migration) |
| Extraction timeout | 8 s base; `8 + size/5MB*2`, capped 120 s | `extract/mod.rs:277-286` |
| Slot wait | 30 s; concurrency `clamp(parallelism, 2, 8)` on a dedicated `kensaku-extract-N` rayon pool | `extract/mod.rs:291-384` |
| Cache | 16 entries; only `text ≤ 256 KB && !retry`; key `(path,size,mtime)` | `extract/mod.rs:227-249,571-577` |
| Snippet read | `SNIPPET_READ_LIMIT = 64 KB`; row snippet 200 B; snippet cache 32 entries | `indexer/content.rs:1186,1267,273,495,578` |

Historic doc values (1 MB full, head 512 KB + tail 512 KB, 20 MB metadata-only) in `ARCHITECTURE.md:189,535` are **superseded by the config defaults above** `[inference]` — code is authoritative.

Timeout/slot-busy → `(None, retry=true)` with once-per-path warning (4,096 cap); pool-create failure → inline fallback; `catch_unwind → None`; `release_memory()` after `[source]` `extract/mod.rs:390-404,430-440,519-535,540-565,579`.

## 3. Plain text and code — `extract/text.rs`

Entry `extract_text(path, max_bytes) -> Option<String>` `[source]` `text.rs:32-65`:

1. `File::open` + `.take(max_bytes).read_to_end` `[source]` `text.rs:32-36`. Missing file → `None`.
2. Empty buffer → `None` `[source]` `text.rs:38-40`.
3. **UTF-16 BOM**: `FF FE → LE`, `FE FF → BE`, `as_chunks::<2>`, `String::from_utf16().ok()`; `< 2 B → None`; odd trailing byte truncated, no panic `[source]` `text.rs:8-30,214-221`.
4. **Binary reject**: NUL in first 1,024 bytes → `None` `[source]` `text.rs:48-50`. A NUL after 1 KB is kept then stripped.
5. **UTF-8**: `String::from_utf8` else lossy fallback `[source]` `text.rs:53-59`.
6. **Markdown frontmatter**: stripped only if file starts with `---\n` (or `\r\n`) plus a later `\n---`; otherwise kept verbatim `[source]` `text.rs:124-136,276-282`.
7. `clean_text`: strip leading `\uFEFF`, remove `\0`, trim `[source]` `text.rs:138-144`. Whitespace-only → `Some("")`; capped reads verified (`len ≤ 101` for `max_bytes=100`) `[source]` `text.rs:184-190,285-290`.

**Huge-file path** (only `PlainText|Unknown` with `file_size > 1,000,000`, hard-coded): head 512,000 B + tail 512,000 B via `Seek(End(-512_000))`, joined with `"\n\n... [content omitted] ...\n\n"` `[source]` `extract/mod.rs:721-756`. Office/PDF/delimited use `"... [content truncated at limit]"` instead.

## 4. CSV / TSV — `extract/delimited.rs`

Entry `extract_delimiter(path, max_bytes)` `[source]` `delimited.rs:24-33`:

- File larger than `max_bytes` → `truncated=true`; reads `take(max_bytes)`.
- `hint_for_path`: `.tsv → b'\t'` else `b','` `[source]` `delimited.rs:301-306`.
- `decode_text` `[source]` `delimited.rs:120-136`: UTF-16 BOM reuse, else UTF-8 BOM (`EF BB BF`) strip + `from_utf8_lossy`; NUL in first 1,024 → `None`; empty → `None`.
- `sniff_delimiter` `[source]` `delimited.rs:140-163`: first 8 KB / 20 records (`SNIFF_BYTES`, `SNIFF_RECORDS`); candidates `[hint, ',', ';', '\t']`, tie goes to earlier (hint first); requires width ≥ 2.
- Row model `[source]` `delimited.rs:1-9,47-116`: first record = header (`column_name`, fallback `column{N+1}`); each data row emitted as one line `col = "val", ...` with the header repeated; cell line breaks → space; blank single-empty rows skipped; CRLF handled; quoted `"" → "`; ragged rows keep extras as `column4`; unclosed quote runs to end, never panics.
- Truncation `[source]` `delimited.rs:90-110`: rows kept whole, never head/tail split; over cap with `mark==0` (first row too long) → `clip_to_char_boundary`, else `truncate(mark)` (drop partial row). Header-only files still index column names. Unterminated last record dropped when truncated.
- Empty/whitespace → `None` `[source]` `delimited.rs:412-416`.

## 5. Office and ebook formats — `extract/office.rs`

Shared behaviour for DOCX/PPTX/XLSX/EPUB/ODT/ODS/ODP `[source]` `office.rs:14-19,569-582`:

- `File::open.ok()?`, `ZipArchive::new.ok()?`; corrupt/empty → `None`.
- `quick-xml` streaming; `Event::Err/Eof → break`; entities decoded (`&amp;`, `&#233;`, unknown kept raw).
- Final `trim.is_empty() → None`; truncation marker appended when `len >= max_bytes`, checked between sheets/slides.

| Format | Entry | Member / tags | Cap |
| --- | --- | --- | --- |
| DOCX | `extract_docx` `office.rs:21-81` | `word/document.xml` else `None`; `w:t` (+`GeneralRef`), `w:p → \n`; only `w:t` indexed | — |
| PPTX | `extract_pptx` `office.rs:83-166` | `ppt/slides/slide*.xml` numeric sort; `a:t`, `a:p → space`; header `--- Slide N ---`; empty slides skipped (so `slide10` can render as `Slide 3`) | — |
| XLSX | `extract_xlsx` `office.rs:168-301` | `xl/sharedStrings.xml` (`t` accumulation, first 2,000 strings); sheets `xl/worksheets/sheet*.xml` sorted, `take(10)`; cells `v\|t`, rows → `\n` | 2,000 strings / 10 sheets |
| EPUB | `extract_epub` `office.rs:303-366` | `*.xhtml\|*.html` sorted, `take(50)`; all text nodes, `p\|h1\|h2\|h3 → \n` | 50 chapters |
| ODT/ODS/ODP | `extract_odt` `office.rs:368-415` | `content.xml` else `None`; all text, `text:p\|text:h → \n`; dispatched as `format_name="OpenDocument"` | — |

Security note: ZIP parsing uses `zip` + `quick-xml` with **DTDs disabled** (billion-laughs protection) `[source]` `docs/ARCHITECTURE.md:376`.

## 6. PDF text layer — `extract/pdf.rs`

Type `PdfExtractResult{text,page_count,is_encrypted,is_scanned,ocr_unavailable}` `[source]` `pdf.rs:4-13`.

`extract_pdf(path, max_bytes)` `[source]` `pdf.rs:15-107`, outer `catch_unwind → None`:

- `Document::load` failure → `eprintln` + `None`; garbage fails fast `[source]` `pdf.rs:19-24`, `mod.rs:813-822`.
- Encrypted → `Some("[Encrypted PDF: Password Protected]", page_count=0)` `[source]` `pdf.rs:26-34`.
- Per page `doc.extract_text([n])`, skip empty, separator `\n\n--- Page {n} ---\n`; between-pages cap appends truncation marker; final char-boundary truncate `[source]` `pdf.rs:36-54,79-86`.
- `is_scanned = page_count > 0 && trim.len() < 50` `[source]` `pdf.rs:59` (a stamped page number like `Page 3` counts toward the 50).
- Branch `[source]` `pdf.rs:64-77`: scanned + OCR enabled → `extract_scanned_pdf_ocr` (sets `ocr_unavailable` flag); OCR text merged (`empty → ocr only`, `non-empty → full + "\n\n" + ocr`); scanned + no OCR + empty → `"[Scanned PDF: Image only]"`.
- OCR page budget: accurate 20 / Indra 10 / Tesseract 6 `[source]` `pdf.rs:114-120`.
- `extract_scanned_pdf_ocr` `[source]` `pdf.rs:127-169`: `page_images(doc, max_ocr_pages)`; undecodable logged once; per image `ocr_decoded_image`: `Text` appends, `NoText` skips, `Unavailable → unavailable=true; break`.

Image decode for scanned PDFs — `extract/pdf_image.rs`:

- Limits `MAX_PDF_IMAGE_PIXELS = 50,000,000`, `MIN_PDF_IMAGE_SIDE = 64` `[source]` `pdf_image.rs:21,25`.
- `page_images` in page order, `HashSet` dedupe by object id, cap at `max_images`, `get_object.as_stream` else `on_skip("page {n}: {reason}")` `[source]` `pdf_image.rs:32-60`.
- `decode_image_stream` `[source]` `pdf_image.rs:63-120`: `Width|Height` required; `< 64` → too small; `w*h > 50M` → exceeds budget; `ImageMask` → stencil; terminal filter dispatch: `DCT/DCTDecode` → JPEG `load_from_memory`; `JPXDecode` unsupported; `CCITTFax/CCF` unsupported; `JBIG2` unsupported; else raw `decompressed_content_with_limit(w*h*4+1024)`. Prefix lossless filters stripped (`unwrap_prefix_filters`, 256 MB limit).
- `color_components` `[source]` `pdf_image.rs:152-197`: Gray 1, RGB 3, CMYK 4 (with `k=255-C` conversion), ICC `N=1|3|4`, missing → 1, `Indexed`/other → error.
- `raw_to_image` `[source]` `pdf_image.rs:218-281`: `(8,1)` gray + invert flag, `(8,3)` RGB, `(8,4)` CMYK, `(1,1)` bit-packed with row stride `div_ceil(8)`; `Decode[1 0]` inverts; short buffer → `"short: X of N"` error.

`[unknown]` JPEG 2000, fax, and JBIG2 scans are not decoded (explicitly unsupported above); they surface as image-only or failed with a reason.

## 7. RTF — `text.rs:67-122`

- `extract_rtf`: `take(max_bytes)`, `from_utf8_lossy`, reject unless `starts_with("{\rtf")` → `None`; char state machine over `{`/`}`/`\`/space/control with `depth <= 1` emit; break at cap; empty → `None` `[source]` `text.rs:67-122`.
- Dispatched by magic header or `.rtf` extension as `format_name="Rich Text"` `[source]` `extract/mod.rs:120-121,169,675-684`.

## 8. External extractors (opt-in, zero by default)

`[source]` `docs/EXTRACTORS.md`, `src-tauri/src/indexer/extract/external.rs`:

- Config lives in `config.json` → `extractors[]`: `name`, one selector (`extensions` lowercase, `*` allowed; `mime` exact/type-wildcard), absolute `command`, `args` (no shell split; `{path}` substituted else appended), `timeout_ms` 100–7,000 (default 5,000; outer watchdog 8 s), `max_output_bytes` 1 KiB–4 MiB (default 1 MB), `enabled` (default `false` — no plugin runs without explicit `true`).
- Matching: extensions and MIME ORed; first enabled match in array order wins; excluded extensions/dirs still win (remove a format from `excluded_extensions` first).
- Child contract: empty env (plus minimal `PATH`/`SYSTEMROOT`), CWD = file's parent, no stdin, stderr ignored; must exit `0`, write UTF-8 to stdout, respect byte/time caps.
- Failures (timeout, non-zero exit, output cap, non-UTF8, empty) → `Err → None`, logged, surfaced in Settings → Doctor and daemon stderr; last 64 failures retained; file keeps last good text. Saving config clears the extraction cache and re-queues affected extensions.
- Safety boundary: absolute-path executable only; `.bat`/`.cmd` rejected on Windows (no implicit `cmd.exe`); Unix runs in its own process group with `SIGKILL` on timeout; secrets (API keys, daemon tokens) never inherited. Not an OS sandbox — "use only scripts you trust" (short paraphrase).

Example shipped in docs: ASCII STL via `tr`/`sed` one-liner (example, not a shipped pack) `[source]` `docs/EXTRACTORS.md`.

## 9. CJK and code tokenizer — `indexer/tokenizer.rs`

`[source]` `src-tauri/src/indexer/tokenizer.rs:17-36,70-166`, `docs/LANGUAGES.md:23-50`:

- `is_cjk` covers Hiragana, Katakana (+ half-width), Hangul Jamo + syllables, CJK Unified + extensions, Bopomofo, CJK compatibility forms.
- A contiguous CJK run emits interleaved **unigrams + bigrams** with exact byte offsets and sequential positions (e.g. `最終報告書 → 最, 最終, 終, 終報, 報, 報告, 告, 告書, 書`).
- Non-CJK `alphanumeric` runs split on non-alnum/CJK (`calculate_total_tax → calculate, total, tax`); mixed scripts split at boundaries (`README最終.md → readme, 最, 最終, 終, md`).
- Analyzer `kensaku_analyzer = KensakuTokenizer + RemoveLongFilter(40) + LowerCaser`, registered as `"kensaku"` for `filename` + `content`; `content_folded` uses trigram `(3,3)` `[source]` `tokenizer.rs:161-166`, `indexer/content.rs:376-391,458-464,609-620`. Tokens longer than 40 chars are dropped; queries sanitize `:^[]{}~*?\()" -+!&|/` `[source]` `indexer/content.rs:1445-1453`.

## 10. Error taxonomy (what "skipped/failed" means)

- `ok`: text extracted and indexed.
- `skipped(reason)`: binary (NUL in first 1 KB), oversize (`> content_max_file_size_mb`), unsupported (archives/media without a plugin), OCR-disabled images, empty after cleaning.
- `failed(reason)`: corrupt ZIP/PDF, encrypted PDF (explicit placeholder, still `ok` with marker text), OCR `Unavailable` (retried), extractor timeout/exit/output/UTF-8 errors (retried, max 3 attempts).
- Placeholders are searchable text, not empties: `"[Encrypted PDF…]"`, `"[Scanned PDF: Image only]"`, `"... [content truncated at limit]"`, `"... [content omitted] ..."` `[source]` throughout §3–6.

## 11. What this means for Empo

- Copy the **per-format criteria table** (detection → caps → truncation → error → placeholder) into Empo's ingestion spec; teacher PDFs/DOCX/slides need the same explicit contract `[inference]`.
- Copy the **head+tail for huge files** and the **row-atomic CSV** rule: never index a half row, never silently drop a file `[inference]`.
- Copy the **magic-first sniffing** so a `.pdf` renamed to `.txt` still routes correctly `[inference]`.
- Do not copy the local-only 100 MB / 4 MB numbers blindly; Empo's caps must be per-tenant cost caps enforced in Postgres + R2, not a desktop config file `[inference]`.
