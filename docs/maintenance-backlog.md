# Maintenance backlog

One small, real improvement per day. This list exists so there is always a
useful next commit — not so the commit graph can be filled with empty commits.
Do not create empty or backdated commits; they do not help the streak and they
make the history lie.

## How to use it

1. Pick the first unchecked task in **Now — no domain needed**.
2. Read the files named in the task. Keep the change small.
3. Run the checks that apply:
   - `npm run typecheck --prefix app`
   - `npm run build` (after changes to the app, `scripts/`, or the landing page)
4. Commit with a scoped message, tick the box in the same commit, and push to
   `main`.
5. If a task no longer applies, tick it and write one line saying why.

GitHub only counts commits on the default branch (or `gh-pages`) when the
commit author email is added to your GitHub account. `git config user.email`
here is `contact@empirica-igcse.com`; confirm it under GitHub → Settings → Emails.

## Domain status

There is no custom domain yet (expected next week). Everything in the first
section works on `empirica.pages.dev` and needs no domain. Tasks marked
**[domain]** are deliberately postponed.

Two things are blocked by the missing domain even though the code works:

- Resend's `onboarding@resend.dev` sender can only deliver to the Resend
  account owner's address. Signup/reset emails to other people will not arrive
  until a sending domain is verified. Test with the account owner's inbox.
- Search engines and social previews will use the `*.pages.dev` host until the
  canonical domain is set.

---

## Now — no domain needed

### 1. [x] Fix signup from the landing page — P0

**Problem:** the API now requires a 6-digit `verificationToken` on signup, but
the landing-page auth modal (`index.html`, `js/main.js`) has no code field and
sends no token. Every signup from `/` fails. The same code still reads
`sandboxLink` / `sandboxResetUrl`, which the API no longer returns.

**Where:** `index.html` (auth modal, lines ~293–370), `js/main.js` (auth modal
logic), `css/style.css` (`.auth-modal` blocks).

**Fix:** prefer deleting the duplicate modal and pointing `data-login` /
`data-signup` at `/app/login` and `/app/signup` (the redirects already exist).
That removes the drift permanently. If the modal must stay, port the same code
step and Turnstile flow used by `app/src/components/AuthWindow.tsx`.

**Done when:** a logged-out visitor can create an account end to end from `/`,
and `grep -n "sandboxLink\|sandboxResetUrl" js/main.js` returns nothing.

### 2. [x] Send email with `ctx.waitUntil`, not `void` — P0

**Problem:** `void sendWelcomeEmail(...)` and `void sendAccountExistsEmail(...)`
start work that is not tied to the request lifetime. Cloudflare may cancel it
after the response, so the welcome / "account exists" email can silently never
send. The same pattern also makes the existing-email response faster than the
new-email response, which leaks account existence through timing.

**Where:** `functions/api/[[route]].ts` lines ~991, ~1145, ~1173; handlers are
called from `routeRequest(context)`.

**Fix:** pass `context.waitUntil` (or a small `background` helper) into the
handlers and wrap these sends. For the send-code and signup branches, return
the same generic response after the database write, and let the email send in
the background on both branches. Do not await the email on only one branch.

**Done when:** no `void send...` remains, both branches return in comparable
time, and test emails still arrive.

### 3. [x] Do not burn the email code when CAPTCHA fails — P1

**Problem:** `handleSignup` calls `consumeVerificationToken` before Turnstile
and the IP rate-limit check. A user whose CAPTCHA expired loses the verified
code and has to request a new one.

**Where:** `functions/api/[[route]].ts`, `handleSignup` (~lines 1113–1136).

**Fix:** run validation, Turnstile, and rate limits first; consume the token
immediately before the `INSERT INTO users`. Keep the error messages the same.

**Done when:** a request with a valid token and a bad CAPTCHA returns 403 and
the same token still works on the next attempt.

### 4. Typecheck the API — P1

**Problem:** `npm run build` typechecks `app/` only. The 5,700-line Pages
Function is bundled by Wrangler without `tsc`, so API type errors ship.

**Where:** root `package.json`, new `functions/tsconfig.json`.

**Fix:** add `@cloudflare/workers-types` as a root dev dependency, a
`functions/tsconfig.json` with `types: ["@cloudflare/workers-types"]`, and a
root `typecheck:api` script. Fix the errors it reports (expect a few around
`D1Result` and `Response`). Do not change runtime behaviour just to silence it.

**Done when:** `npm run typecheck:api` passes and fails on a deliberately wrong
type.

### 5. Add CI for typecheck and build — P1

**Problem:** nothing runs before a push; a broken build reaches `main`.

**Where:** new `.github/workflows/ci.yml`.

**Fix:** on push and pull request: Node 20, `npm ci --prefix app`, app
typecheck, API typecheck (after task 4), tests (after task 6), `npm run build`.
Cache the npm directory. No deployment step yet.

**Done when:** the workflow is green on a push and a deliberately broken commit
fails it.

### 6. First automated tests, no new framework — P1

**Problem:** the risky shared helpers have no tests. Use Node's built-in
`node:test` so this adds no dependency.

**Where:** new `functions/api/_rate-limit.test.mjs`,
`functions/api/_http.test.mjs`, `functions/api/_turnstile.test.mjs`; root
`npm test` script.

**Fix:** cover the concrete cases:
- rate limit: first N allowed, N+1 blocked, window reset allows again.
- `readJson`: body over `MAX_JSON_BYTES` is rejected; malformed JSON rejected.
- Turnstile: missing secret fails closed in production, allowed only on
  localhost; bad action rejected; network failure fails closed.

Stub D1 and `fetch`; do not hit the network.

**Done when:** `npm test` passes and fails if a limit or the fail-closed branch
is changed.

### 7. [x] Stop caching unhashed CSS/JS for a week — P1

**Problem:** `scripts/build.mjs` writes `Cache-Control: public, max-age=604800`
for `/css/*` and 3600 for `/js/*`, but the filenames never change between
deploys. After a deploy, returning visitors keep old CSS for up to 7 days and
see a broken layout.

**Where:** `scripts/build.mjs`, `_headers` block.

**Fix:** one of:
- set `/css/*` and `/js/*` to `max-age=0, must-revalidate` (smallest), or
- copy the files with a content hash in the name and point `index.html` at the
  hashed names (more work, better caching).

**Done when:** deploy a CSS change, reload in a normal browser, and the new
style appears without a hard refresh.

### 8. [x] Make the docs match the code — P2

**Problem:** `README.md` says version 1.3.0 while `package.json` says 1.4.0.
The changelog stops at 1.4.0 and does not mention the anti-enumeration,
versioned password hashing, or new migrations from 2026-11-01. The repository
layout is missing `functions/_middleware.js`, `server/maintenance/`, and the
new scripts.

**Where:** `README.md`, `CHANGELOG.md`.

**Fix:** bump the README version, add an `Unreleased` changelog section listing
today's security work, and update the layout tree. Keep it factual.

**Done when:** the three files agree on version and the migration names.

### 9. Centralise the site URL before the domain exists — P2

**Problem:** `https://empirica.pages.dev` is hardcoded in email templates and
admin defaults. When the domain arrives, each place has to be found by hand.

**Where:** `functions/api/[[route]].ts` (~309, 328, 414, 548–549, 641, 660),
`app/src/pages/UsersPage.tsx` (72, 1005).

**Fix:** add a `SITE_URL` env var with the current default
`https://empirica.pages.dev`; build links from it. Add the var to
`wrangler.jsonc` and the README environment table. Do not change the live URL
yet.

**Done when:** changing `SITE_URL` in one place changes every generated link.

### 10. Apply migrations in order, once — P2

**Problem:** `npm run db:migrate` runs only `2026-11-01-security-hardening.sql`.
Every later migration is applied by hand. A fresh environment or a new machine
will miss columns and fail at runtime.

**Where:** `package.json`, new `scripts/migrate.mjs`, `server/migrations/`.

**Fix:** create a `schema_migrations` table, list files sorted by name, skip
already-applied ones, and run the rest with `wrangler d1 execute --file`. Add
`db:migrate` / `db:migrate:local` scripts that call it. Keep a `--dry-run`.

**Done when:** running it twice applies nothing the second time, and the
teacher-overrides / feedback migrations are recorded.

---

## Next — still no domain

### 11. Make the rate limiter atomic — P2

**Problem:** `checkRate` reads `count`, then updates it. Concurrent requests
can all read the same count and pass, so a 10/minute login limit can be
exceeded.

**Where:** `functions/api/_rate-limit.js`.

**Fix:** do the window reset and increment in one `INSERT ... ON CONFLICT DO
UPDATE ... RETURNING count` statement; allow only when the returned count is
within the limit. Add a concurrency test with a fake D1 that serialises writes.

**Done when:** the test fires 50 parallel requests at limit 5 and exactly 5 are
allowed.

### 12. Clean up expired rows — P2

**Problem:** expired sessions, reset tokens, magic links, verification codes,
join requests, and old rate-limit counters are only removed on incidental
paths. Several tables have no expiry index, so a cleanup scan would be slow.

**Where:** new `server/maintenance/cleanup-expired.sql`, `server/schema.sql`,
new migration for indexes, `package.json`.

**Fix:** delete rows older than their TTL; add `idx_sessions_expires`,
`idx_password_resets_expires`, `idx_magic_links_expires`, and
`idx_email_verify_expires`. Add `db:cleanup` scripts for local and remote.

**Done when:** the script removes only expired rows and a second run deletes 0.

### 13. Extract password hashing and test it — P2

**Problem:** `hashPasswordV2`, `parsePasswordHash`, and `verifyPassword` are
buried in the route file and untested. A change to the format can lock every
user out.

**Where:** `functions/api/[[route]].ts` (~160–210); new
`functions/api/_passwords.ts` + `_passwords.test.mjs`.

**Fix:** move the three functions and the iteration constants. Add tests for:
legacy v1 hex, v2 current, v2 with a different iteration count, malformed v2
falls back safely, wrong password fails, correct password passes.

**Done when:** the route imports the module and `npm test` covers both formats.

### 14. Extract session and cookie helpers — P2

**Problem:** `createSession`, `userFromRequest`, and the cookie builders mix
cookie flags, sliding expiry, and the one-device rule in the route file. A
mistake here logs everyone out or keeps a kicked device alive.

**Where:** `functions/api/[[route]].ts` (~744–825); new `_sessions.ts` + tests.

**Fix:** move them with no behaviour change. Test: student login deletes prior
sessions, admin keeps multiple, expired session is rejected, sliding expiry
only bumps after a day, `Secure` is set on https and not on localhost.

**Done when:** the route file shrinks by the moved lines and tests pass.

### 15. Split the admin users tab — P2

**Problem:** `UsersPage.tsx` is 1,117 lines and holds three unrelated tabs.
The user table, role dialog, and grant form start at line 425.

**Where:** `app/src/pages/UsersPage.tsx`; new
`app/src/pages/admin/UsersTable.tsx`.

**Fix:** move tab 1 and its local state/handlers into the new component. Pass
the refresh callback as a prop. Do not change markup or behaviour.

**Done when:** `UsersPage.tsx` is under 850 lines, `npm run typecheck --prefix
app` passes, and the admin page works in the browser.

### 16. Split the announcements tab — P2

**Problem:** the same file also owns the Resend broadcast composer and history
from line 883.

**Where:** `UsersPage.tsx`; new `app/src/pages/admin/AnnouncementsPanel.tsx`.

**Fix:** move the composer, preview, and past-broadcast list. Keep the API
calls identical.

**Done when:** `UsersPage.tsx` is under 700 lines and a test broadcast still
renders in the preview.

### 17. Split the profile cards — P2

**Problem:** `ProfilePage.tsx` is 947 lines with seven independent sections
(personal info, email, password, backup, delete, newsletter, legal).

**Where:** `app/src/pages/ProfilePage.tsx`; new
`app/src/pages/profile/` components.

**Fix:** extract the password/security card and the delete-account card first —
they hold most of the state and the risk. Keep the page as the layout shell.

**Done when:** the page is under 700 lines and both flows still work.

### 18. Split the feedback modals — P2

**Problem:** `FeedbackPage.tsx` is 890 lines; the submit modal starts at 558
and the teacher-room modal at 745.

**Where:** `app/src/pages/FeedbackPage.tsx`; new
`app/src/components/feedback/SubmitFeedbackModal.tsx` and
`TeacherRoomModal.tsx`.

**Fix:** move the modal markup and local state. Keep validation and API calls
unchanged.

**Done when:** the page is under 600 lines and both modals open, submit, and
close as before.

### 19. Split the live attendees drawer — P2

**Problem:** `TeacherLiveRoom.tsx` is 1,409 lines; the attendees drawer and its
row component are lines ~926–1200.

**Where:** `app/src/components/live/TeacherLiveRoom.tsx`; new
`AttendeesDrawer.tsx`.

**Fix:** move `AttendeesDrawer`, `AttendeeRow`, and the row helpers. Pass the
handlers; do not touch the LiveKit hooks.

**Done when:** the file is under 1,200 lines and accept/decline/mute/approve
still work in the live room.

### 20. Make the auth dialog accessible — P2

**Problem:** the app auth dialog is keyboard-usable but does not trap focus,
does not return focus to the trigger, and the error text is not announced. A
screen-reader user may not hear why signup failed.

**Where:** `app/src/components/AuthWindow.tsx`, `app/src/pages/LoginPage.tsx`,
`SignupPage.tsx`, `ResetPasswordPage.tsx`.

**Fix:** add a focus trap while open, restore focus on close, `role="alert"`
plus `aria-live="polite"` on the error, `aria-invalid` on the failing field,
and `aria-describedby` linking the field to the error. Test with Tab, Shift+Tab,
Escape, and a screen reader.

**Done when:** focus never leaves the dialog while open and the error is read
once when it appears.

### 21. Finish the landing-page cleanup — P3

**Problem:** after task 1, `js/main.js` may still contain unused auth helpers,
and `css/style.css` may keep the `.auth-modal` rules.

**Where:** `js/main.js`, `css/style.css`.

**Fix:** grep for the removed selectors and delete only what is now unreachable.
Run the landing page and check the remaining interactions (theme, tabs, FAQ,
motion reel).

**Done when:** no dead auth selector remains and the landing page has no console
errors.

### 22. Write a deploy and rollback runbook — P3

**Problem:** deploy steps are spread across `README.md`, `DEPLOY.md`, and
`docs/security-hardening.md`; some are stale (the landing-page zip workflow).

**Where:** new `docs/runbook.md`; link it from the README.

**Fix:** document: build, deploy, set secrets, apply migrations, verify health,
roll back a Pages deployment, and rotate a leaked secret. Keep it to one page.

**Done when:** someone who has never deployed the repo can follow it.

### 23. Decide the fate of the reference LiveKit server — P3

**Problem:** `server/livekit-express/src/server.mjs` is 725 lines of token and
room logic that the Pages Function also implements. It is described as an
optional reference, but it can drift and confuse the next reader.

**Where:** `server/livekit-express/`, `package.json`, `README.md`.

**Fix:** either keep it with a clear "reference only, not deployed" banner and
one test, or delete it and the `livekit:*` scripts. Do not leave it ambiguous.

**Done when:** the README states one answer and no script points at dead code.

---

## After the domain arrives — [domain]

Do these only once the domain is live and DNS is on Cloudflare.

### D1. Verify the sending domain in Resend — P0

Add the domain, publish the DKIM/SPF records, wait for verification, then set
`EMAIL_FROM` to `Empirica <no-reply@yourdomain>`. Send a real test to Gmail and
Outlook and check SPF/DKIM pass.

### D2. Set `CANONICAL_HOST` and test the redirect

Set `CANONICAL_HOST` in `wrangler.jsonc`, deploy, and confirm
`https://<project>.pages.dev/app/login` redirects to the same path on the
domain with a 301. Confirm localhost is not redirected.

### D3. Update the external consoles

- Google Cloud OAuth: add the production redirect URI if the callback uses the
  site origin; keep the OAuth Playground URI used to mint the refresh token.
- Cloudflare Turnstile: add the new hostname to the widget.
- Cloudflare WAF/rate limits: recreate any rules that were scoped to the
  `pages.dev` host.

### D4. Add SEO basics

Set the canonical URL, Open Graph/Twitter tags, `robots.txt`, and a small
`sitemap.xml` for `/`, `/terms/`, `/privacy/`, and the public course pages.
Use the real domain in all of them.

### D5. Update `SITE_URL`

Change the `SITE_URL` env var from task 9 to the domain, deploy, and check one
welcome email, one reset email, and one magic link. Old `pages.dev` links in
already-sent email should still redirect.

### D6. Add `security.txt`

Publish `/.well-known/security.txt` with a contact address and expiry. This is
a small trust signal and costs one file.

---

## Done log

Add one line per finished task: date, task number, commit hash. This makes it
obvious when the list is stale.

- 2026-11-03 — repo cleanup, security commits, backlog created (`7e977d0`)
- 2026-11-11 — tasks 1, 2, 3, 7, 8; student IDs + video watermarks; admin audit; plan/session/lesson-nav/dashboard fixes (`6b3820d`)
