# Empo APK Direct-AI Throwaway Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Throwaway personal APK that answers from bundled syllabus chunks via on-device BM25 + user key, no server.

**Architecture:** Bundle `chunks.json` in WebView assets; add `retrieval.js` (normalise+BM25 port) and `direct-ai.js` (OpenAI-compatible fetch + native Java HTTPS bridge fallback to bypass file:// CORS); Settings holds key; preview fallback remains.

**Tech Stack:** Vanilla JS (no new npm deps), Java 17 + aapt2/d8/zipalign/apksigner, WebView + JavascriptInterface bridge.

**Spec:** User approval 2026-11-04 in-chat (throwaway, personal use only, never distributed; real product server-side key). Design: on-device + BYOK.

## Global Constraints
- THROWAWAY personal build only, never distributed; no publisher PDFs shared.
- Key comes only from Settings screen (localStorage `empo.direct.v1`); never in APK, repo, logs, or test fixtures (tests use `test-key`).
- `AndroidManifest.xml`: `allowBackup=false`, add `INTERNET` permission.
- CSP: change `connect-src 'self'` to `connect-src 'self' https:`.
- Output budget >=1500 tokens (use 1800), one retry on empty content with nudge; key redacted from all error text.
- Basic errors only: no internet, rate limit (429), bad key (401/403); skip parity test, retries/backoff, timeouts, daily cap.
- Frontend/app/ only; no changes to app/, functions/, server/; no new npm packages.

## Review Focus
- File:// fetch to model fails CORS/preflight (custom `x-opencode-session`) — native bridge must be used in APK; reasonable expectation: chat still works offline-preview when no network/key.
- Empty model content triggers exactly one retry, not infinite loop.
- Bad key message never echoes key characters.
- Bundled chunks.json source list shown to user before build.
- APK contains no API key string (grep `API_KEY` / key pattern finds nothing).

---

### Task 1: Spike report + source inventory + prompts bundle

**Files:**
- Modify: none (report only)
- Test: none

**Interfaces:**
- Consumes: prototype `data/chunks.json`, `config.py:38-49`, endpoint CORS headers
- Produces: source list (4 PDFs) + CORS verdict (use native bridge)

- [ ] **Step 1: Record CORS spike result**
Spike done 2026-11-04: `GET /models` with `Origin: null` returns `Access-Control-Allow-Origin: *` (pass); `OPTIONS /chat/completions` returns 404; `POST /chat/completions` error path returns no ACAO header; allowed-headers list omits `x-opencode-session` required by `config.py:44-47`. Verdict: file:// fetch unreliable → implement native Java `EmpoNative.post()` bridge, keep JS fetch as desktop fallback.
- [ ] **Step 2: Record bundled sources**
`chunks.json` 160 chunks / 736K from: `0620_syllabus.pdf` (49, Cambridge IGCSE Chemistry syllabus), `Summary-Notes-9700-unit-1.pdf` (8, PMT-style Cell notes with bit.ly/pmt links), `AS_biology_Ali_Wael_final.pdf` (88, 51M teacher compilation), `1.2-Cells-as-the-Basic-Units...MCQ-QP.pdf` (15, MCQ paper). All are publisher/teacher-copyrighted → APK personal only, never share.
- [ ] **Step 3: Copy prompts for inline use**
Read `prototype/prompts/answer.txt`, `generate-topic.txt`, `evaluate.txt` for Task 3 constants (no separate asset fetch).

### Task 2: On-device retrieval (BM25 port) + bundled corpus

**Files:**
- Create: `Empo AI/Frontend/app/js/retrieval.js`
- Create: `Empo AI/Frontend/app/data/chunks.json` (copy from prototype/data/chunks.json)
- Create: `Empo AI/Frontend/app/tests/retrieval.test.js`
- Modify: `Empo AI/Frontend/app/js/ai.js` to import search for direct path (Task 3 wires it)

**Interfaces:**
- Consumes: `chunks.json` array with `text, source_id, section, page_start, page_end`
- Produces: `loadChunks(fetchFn) -> chunks[]`, `searchChunks(chunks, query, k=5, level) -> [{...chunk, score}]`, `normaliseText(), normaliseQuery(), tokenize()` matching `normalise.py:112-174`

- [ ] **Step 1: Write failing test `tests/retrieval.test.js`**
```js
// hydrogen test resolves to Section 12.5 p.38; RER resolves to Summary-Notes p.3; injection-looking query still searches (guard lives in direct-ai)
```
- [ ] **Step 2: Run test to verify it fails**
Run: `node --test tests/retrieval.test.js` Expected: FAIL (module missing)
- [ ] **Step 3: Implement `js/retrieval.js`**
Port `normalise.py`: zero-width strip, dash map, `_CHARGE_RE` ion join, molecule fixes, `STOPWORDS`, `_variants` plurals, BM25Okapi (k1=1.5,b=0.75) + section-number +50 boost (`search.py:79-83`), level preference (`search.py:67-75`), min-score filter 0.1.
- [ ] **Step 4: Copy corpus**
Run: `cp prototype/data/chunks.json Frontend/app/data/chunks.json` (736K). JS loads via `fetch('data/chunks.json')` with `file://` + `fetch('www/data/...')` fallback for WebView.
- [ ] **Step 5: Run tests**
Run: `npm test` Expected: PASS (existing 24 + new retrieval tests)

### Task 3: Direct model client + native bridge + ai.js wiring

**Files:**
- Create: `Empo AI/Frontend/app/js/direct-ai.js`
- Modify: `Empo AI/Frontend/app/js/ai.js:743-778`
- Modify: `Empo AI/Frontend/app/js/app.js:497-527,1426-1540` (use direct when bridge missing)
- Create: `Empo AI/Frontend/app/tests/direct-ai.test.js`

**Interfaces:**
- Consumes: `searchChunks()` from Task 2, `localStorage empo.direct.v1 {baseUrl,model,apiKey}`
- Produces: `getDirectSettings(), setDirectSettings(), clearDirectKey(), hasDirectKey(), askDirect(question,mode,sources,opts), generateDirect(), evaluateDirect()`; error messages contain no key; `redactKey(text,key)`

- [ ] **Step 1: Write failing test `tests/direct-ai.test.js`**
```js
// redactKey removes test-key; empty-key error says "Add your key in Settings"; 401 maps to bad-key; 429 maps to rate-limit; empty content triggers one retry (mock fetch counts 2 calls)
```
- [ ] **Step 2: Run to verify fail**
Run: `node --test tests/direct-ai.test.js` Expected: FAIL
- [ ] **Step 3: Implement `js/direct-ai.js`**
System prompt = `answer.txt` inline; user message = `format_context` port + level/fallback rule (`answer.py:361-384`); `max_tokens: 1800`; headers include `x-opencode-session: empo-ai-pdf-prototype` + `User-Agent`; transport: if `window.EmpoNative?.post` use it else `fetch`; one retry on empty with `EMPTY_ANSWER_NUDGE` (`answer.py:42-46`); citation parse = `CITATION_RE` port (`answer.py:48-53`); refusal text exact `The answer is not in the syllabus material.`; fallback label exact.
- [ ] **Step 4: Wire `ai.js`/`app.js`**
`askAI()` tries bridge first, then `askDirect()` if key present and `!offline`, else `null` → preview. Same for generate/evaluate. Chat shows `Grounded` pill when direct succeeds, `preview:false`.
- [ ] **Step 5: Run tests**
Run: `npm test` Expected: PASS, no key strings in repo (`grep -r API_KEY` finds only placeholder)

### Task 4: Settings UI + manifest + CSP (key safety)

**Files:**
- Modify: `Empo AI/Frontend/app/index.html:8,372-420`
- Modify: `Empo AI/Frontend/app/js/app.js:873-935` (renderSettings, save, test-connection button)
- Modify: `Empo AI/Frontend/app/js/store.js:32-39` (add `aiBaseUrl, aiModel` defaults; key NOT in store)
- Modify: `/tmp/opencode/empo-apk/AndroidManifest.xml` (allowBackup=false + INTERNET) — source template lives in build script, not repo

**Interfaces:**
- Consumes: `getDirectSettings/setDirectSettings` from Task 3
- Produces: Settings fields (Base URL, Model, API Key password input), Test button, status line; manifest has `android:allowBackup="false"` + `<uses-permission android:name="android.permission.INTERNET"/>`

- [ ] **Step 1: Edit `index.html` CSP + Settings dialog**
CSP: `connect-src 'self' https:`; add three inputs + Test + Clear-key button; help text: personal throwaway, key stays on device.
- [ ] **Step 2: Wire `app.js` settings**
Load/save `empo.direct.v1`, Test does `GET {baseUrl}/models` via native/fetch, shows model count or basic error (no internet/bad key/rate limit), redacted.
- [ ] **Step 3: Verify no key persistence in repo/APK**
Run: `grep -R "sk-" "Empo AI/Frontend/app" --exclude-dir=node_modules; grep -R "API_KEY" /tmp/opencode/empo-apk/assets || true` Expected: no hits except placeholder docs.

### Task 5: Rebuild throwaway APK + verify

**Files:**
- Modify: `/tmp/opencode/empo-apk/java/ai/empo/app/MainActivity.java` (add NativeBridge + INTERNET handling)
- Build output: `/tmp/opencode/empo-apk/empo-app-direct.apk` (do NOT commit to repo)

**Interfaces:**
- Consumes: updated `Frontend/app/` www tree from Tasks 2-4
- Produces: signed aligned APK with `EmpoNative.post`, `allowBackup=false`

- [ ] **Step 1: Update `MainActivity.java`**
Add `addJavascriptInterface(new NativeBridge(),"EmpoNative")`, `NativeBridge.post(url,headersJson,body)` via `HttpsURLConnection` on bridge thread, return `{"status":N,"body":"..."}`; keep `setAllowUniversalAccessFromFileURLs(true)`, file chooser, `WebViewClient`.
- [ ] **Step 2: Rebuild with existing tools only**
Run: `aapt2 compile/link + javac + d8 + zip + zipalign + apksigner` (same as 2026-11-04 build). No `npm install`, no `sdkmanager` installs.
- [ ] **Step 3: Verify**
Run: `apksigner verify`, `zipalign -c`, `aapt dump badging` (package `ai.empo.app`, versionCode 2), `npm test` PASS, `unzip -l` shows `www/data/chunks.json` + `www/js/retrieval.js` + `www/js/direct-ai.js`, `grep` finds no key in APK assets.
- [ ] **Step 4: Report**
Report: CORS spike verdict, 4 source PDFs + do-not-share warning, APK path + sha256, what works (chat/generate/eval with key) vs limits (no add-source indexing, no OCR/vision, preview when offline/no key).
