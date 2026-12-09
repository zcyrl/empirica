# Main domain — purchase and launch plan

**Status:** waiting to buy the domain. Nothing in this file is applied yet.

**Production today:** <https://empirica.pages.dev> (deployment `af9f9f04`,
source `6b3820d`).

**Rule:** the site keeps working on `empirica.pages.dev` until the new domain
resolves, has valid TLS, and can send email. Domain-dependent work ships only
after that. Until then, leave `CANONICAL_HOST` as `DOMAIN_HERE` and
`EMAIL_FROM` as the current test sender.

Related context: `docs/maintenance-backlog.md` (task 9 and D2),
`Empo AI/03-delivery/risks-decisions-open-questions.md` (R12, D15), and
the private security-hardening notes (kept outside the public repo).

---

## 1. Decisions to make before buying

| Decision | Recommendation | Why |
| --- | --- | --- |
| Domain name | Short, easy to say and spell, no hyphen or number | Students will type it and say it aloud |
| TLD | `.com` if available; otherwise `.io`, `.app`, `.co`, `.school`, `.education` | `.com` is still the default trust signal; `.app` is HTTPS-only, which suits this app |
| Canonical host | Apex (`yourdomain.com`) redirecting `www` → apex | Shorter links; one canonical URL for SEO and email |
| Registrar | Porkbun, Namecheap, or Cloudflare Registrar if it sells that TLD | Free WHOIS privacy, easy DNS handoff, clear renewal price |
| DNS | Cloudflare (free plan) | Already used by Pages, Resend, and Turnstile |
| Sender address | `Empirica <no-reply@yourdomain.com>` | Auth mail should not invite replies; use a monitored address for announcements |
| Budget | Check the **renewal** price, not just the first year | Promo pricing often doubles on renewal |

Before paying:

- [ ] Check the name on a trademark register (at least your target market).
- [ ] Check the matching social handles, even if you do not use them yet.
- [ ] Check plural/typo variants; buy the obvious misspelling only if cheap.
- [ ] Confirm the registrar supports the TLD and includes WHOIS privacy.
- [ ] Enable 2FA on the registrar and Cloudflare accounts.
- [ ] Put the renewal date in a calendar with 30 days' notice and auto-renew on.

Candidate patterns to check (availability is **not** confirmed here):
`empirica.com`, `getempirica.com`, `empirica.school`, `empirica.study`,
`empirica.education`, `empirica.academy`, `empirica.io`, `empirica.app`.

Avoid `.eg` unless the entity and registration requirements are clear; a
global TLD is simpler for an online product.

## 2. What "launched" means

All of these are true:

- [ ] Apex and `www` serve the site over HTTPS with a valid certificate.
- [ ] One hostname is canonical; the other 308-redirects to it.
- [ ] `empirica.pages.dev` 308-redirects to the canonical host (path and query preserved).
- [ ] Resend shows the domain as **Verified**; SPF, DKIM, and DMARC pass.
- [ ] Signup codes, password resets, magic links, and announcements arrive at Gmail, Outlook, Yahoo, and iCloud (not just the Resend owner).
- [ ] `EMAIL_FROM` uses the new domain.
- [ ] The Turnstile widget allows the new hostname; signup works in a real browser.
- [ ] All hardcoded `empirica.pages.dev` links are updated (or redirect cleanly).
- [ ] `sitemap.xml`, `robots.txt`, and `.well-known/security.txt` use the new URL.
- [ ] The smoke test in §7 passes.

## 3. Purchase-day runbook

Do these in order. Each phase is safe to pause before the next one.

### Phase 0 — pre-flight (15 min)

- [ ] Confirm `main` is clean and record the current production deployment:
  `npx wrangler pages deployment list --project-name empirica`.
- [ ] Take a D1 export as cheap insurance:
  `npx wrangler d1 export empirica --remote --output=backup-$(date +%F).sql`.
- [ ] Decide the exact canonical host (`apex` or `www`) and write it down here:
  `CANONICAL_HOST = ____________________`.
- [ ] Rotate the leaked Resend key and update `RESEND_API_TOKEN` if that has not
  been done yet (it is independent of the domain).

### Phase 1 — domain and DNS (15–60 min, plus propagation)

- [ ] Buy the domain at the registrar.
- [ ] Add the domain as a zone in Cloudflare and copy the assigned nameservers
  into the registrar.
- [ ] Wait for the Cloudflare zone to show **Active**.
- [ ] Do not add a Pages custom domain yet; finish email first.

### Phase 2 — email (30–60 min, plus DNS propagation)

Email comes before the site because signup cannot work without it.

- [ ] Resend → **Domains** → **Add domain**, using the apex (for example
  `yourdomain.com`).
- [ ] Add the DNS records Resend generates in Cloudflare:
  - MX and TXT for the `send.` subdomain (Return-Path/bounces),
  - DKIM TXT record(s),
  - SPF TXT record for the sending subdomain.
  Copy the values from Resend; do not invent them.
- [ ] Add a DMARC record at `_dmarc.yourdomain.com`:
  `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com; adkim=r; aspf=r`.
  Start with `p=none`, not `reject`.
- [ ] Wait for Resend to show **Verified**.
- [ ] Send a test email from Resend to a Gmail address and an Outlook address.
  Check **Show original** / authentication results for SPF, DKIM, and DMARC
  pass.
- [ ] Optional: enable Cloudflare Email Routing for `hello@` / `dmarc@`
  addresses. Root MX records for Email Routing do not conflict with Resend's
  `send.` subdomain records.

Once verified, update the sender:

```bash
# EMAIL_FROM is a plain var in wrangler.jsonc, not a secret.
# Edit: "EMAIL_FROM": "Empirica <no-reply@yourdomain.com>"
npm run build
npx wrangler pages deploy dist --project-name empirica
```

- [ ] Send a real signup code and a password reset to an inbox you do not own
  (a friend's Gmail is ideal) and confirm delivery is not limited to the Resend
  account owner.

### Phase 3 — Cloudflare Pages custom domain (10–30 min)

- [ ] Cloudflare dashboard → **Workers & Pages** → `empirica` →
  **Custom domains** → **Set up a domain**.
- [ ] Add the canonical host first (for example `yourdomain.com`). Cloudflare
  offers to create the DNS record automatically when the zone is in the same
  account.
- [ ] Add the other host (`www.yourdomain.com` or the apex) the same way.
- [ ] Wait for both to show **Active** with a valid certificate.
- [ ] Open `https://yourdomain.com/`, `/app/login`, and `/app/signup` directly.

Do not set `CANONICAL_HOST` yet. If you do it before TLS is active, every
`pages.dev` request redirects to a host that does not answer, including your
own admin access.

### Phase 4 — canonical redirect (10 min)

Pick one redirect direction:

- **Apex canonical:** `CANONICAL_HOST=yourdomain.com`, then add a Cloudflare
  **Redirect Rule** for `www.yourdomain.com/*` → `https://yourdomain.com/$1`
  (301). The Pages middleware only handles `*.pages.dev`.
- **`www` canonical:** `CANONICAL_HOST=www.yourdomain.com`, then add a Redirect
  Rule for the apex → `www`.

Then:

- [ ] Edit `CANONICAL_HOST` in `wrangler.jsonc` (no protocol, no trailing slash).
- [ ] `npm run build && npx wrangler pages deploy dist --project-name empirica`.
- [ ] Verify the redirect preserves the path, query, and method:

```bash
curl -sSI https://empirica.pages.dev/terms/ | grep -i '^location'
# expect: https://yourdomain.com/terms/

curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -X POST https://empirica.pages.dev/api/auth/login
# expect: 308 https://yourdomain.com/api/auth/login
```

- [ ] Confirm `https://yourdomain.com/` does **not** redirect in a loop.

Rollback: set `CANONICAL_HOST` back to `DOMAIN_HERE`, rebuild, redeploy. The
site is immediately reachable on `pages.dev` again.

### Phase 5 — third-party hostnames (10 min)

- [ ] Cloudflare Turnstile → widget → **Hostname management** → add
  `yourdomain.com` and `www.yourdomain.com` (if used).
- [ ] Google Cloud OAuth client: the app uses a stored refresh token, so there
  is usually no redirect URI to change. Check the client's **Authorized
  domains** only if it lists `empirica.pages.dev`.
- [ ] LiveKit: no hostname change; the app connects to the LiveKit cloud URL
  from the API.
- [ ] Resend: no hostname change beyond the domain verification.

Turnstile fails closed in this app. A missing hostname is a signup outage, so
do this before announcing the domain.

### Phase 6 — links, SEO, and content (30–60 min)

Do the `SITE_URL` refactor first (backlog task 9). It replaces the hardcoded
`https://empirica.pages.dev` in generated links with one env var. Without it,
each spot below must be edited by hand.

| File | What to change |
| --- | --- |
| `wrangler.jsonc` | `SITE_URL` (after task 9) and `CANONICAL_HOST` |
| `functions/api/[[route]].ts` | Welcome, reset, magic-link, account-exists, and announcement links (currently lines ~387, 406, 492, 626–627, 719, 738) |
| `app/src/pages/UsersPage.tsx` | Default broadcast action URL and placeholder |
| `sitemap.xml` | All three `<loc>` entries |
| `robots.txt` | `Sitemap:` line |
| `.well-known/security.txt` | `Canonical:` line |
| `privacy/index.html`, `terms/index.html` | Visible website URL |
| `README.md` | Production URL |
| `docs/INGEST.md`, `CHANGELOG.md`, `Empo AI/*` | Examples and decision notes after launch |
| `js/config.js` | No change: app routes are relative |

- [ ] Add the domain to Google Search Console (DNS TXT verification) and submit
  `https://yourdomain.com/sitemap.xml`.
- [ ] Add the domain to Bing Webmaster Tools.
- [ ] Consider canonical/OG tags on the landing page. They do not exist today,
  and `pages.dev` is currently the only URL.
- [ ] Check the privacy/terms wording with the owner if the legal entity or
  contact address changes. Do not rewrite legal text silently.

### Phase 7 — full smoke test

Run the checklist in §7 on the new domain. Then update the docs:

- [ ] `README.md` production URL and environment table.
- [ ] `CHANGELOG.md` launch entry.
- [ ] `docs/maintenance-backlog.md`: close D2 and task 9.
- [ ] `Empo AI/03-delivery/risks-decisions-open-questions.md`: mark D15/R12
  resolved.
- [ ] GitHub repository homepage URL.
- [ ] `main-domain/README.md`: flip the status at the top.

## 4. What not to do

- **Do not set `CANONICAL_HOST` before the custom domain has TLS.** It is a
  one-variable lockout for `pages.dev`.
- **Do not delete the `pages.dev` deployment.** It is the rollback path.
- **Do not change `EMAIL_FROM` before Resend verifies the domain.** Auth email
  will fail.
- **Do not start DMARC at `p=reject`.** Use `p=none`, read reports for 2–4
  weeks, then move to `p=quarantine`.
- **Do not share cookies across hosts.** Session cookies are host-only by
  design (`Path=/`, no `Domain=`), so users sign in once on the new domain.
  That is expected; adding `Domain=` would weaken isolation.
- **Do not use preview deployment URLs for testing after launch.** The
  middleware redirects every `*.pages.dev` host once `CANONICAL_HOST` is set.
- **Do not hand-edit DNS records Resend or Cloudflare generates** unless you
  know the consequence; a wrong SPF record silently breaks delivery.

## 5. Time and risk

| Phase | Time | Main risk | Mitigation |
| --- | --- | --- | --- |
| Buy + DNS | 1–2 h | Registrar/NS delay | Do it on a weekday, keep the old site live |
| Email | 1–2 h | DNS propagation, wrong SPF | Copy Resend records exactly; test two providers |
| Pages domain | 30 min | Certificate delay | Wait for **Active** before Phase 4 |
| Canonical redirect | 10 min | Lockout | Verify TLS first; rollback is one var |
| Turnstile | 5 min | Signup outage | Add hostnames before announcing |
| Links/SEO | 1 h | Missed hardcoded URL | Use task 9 (`SITE_URL`) |

## 6. Rollback

1. Code: Cloudflare Pages → Deployments → previous deployment → **Rollback**.
2. Redirect: set `CANONICAL_HOST` to `DOMAIN_HERE` and redeploy.
3. Domain: remove the custom domain from Pages. The DNS zone and email records
   can stay; removing them is not required for rollback.
4. Email: revert `EMAIL_FROM` only if the new domain is the problem. The old
   `onboarding@resend.dev` sender only delivers to the Resend owner, so it is a
   last resort, not a working fallback for students.
5. Database: no domain-related migrations, so nothing to undo in D1.

## 7. Smoke test after launch

- [ ] `https://yourdomain.com/` loads with no mixed-content or CSP errors.
- [ ] `/privacy/` and `/terms/` load; theme toggle works.
- [ ] `/courses` 302s to `/app/courses`.
- [ ] `/app/signup` shows **Send code**; a new Gmail address receives the code.
- [ ] Complete signup, log in, and see a student ID (`EMP-…`) on the profile.
- [ ] Password reset email arrives and the link works.
- [ ] Magic-link email arrives and signs in.
- [ ] Enrolled student opens a lesson; the watermark shows the student ID.
- [ ] Student joins a live room; the watermark is visible in fullscreen.
- [ ] A session with a Meet link reveals it inside the 10-minute window.
- [ ] Teacher student list shows student IDs; admin audit rows are written.
- [ ] `/api/auth/me` returns `401` when signed out (not an HTML page).
- [ ] `https://empirica.pages.dev/anything` 308s to the same path on the new
  domain.
- [ ] `curl -sSI https://yourdomain.com/ | grep -i strict-transport-security`
  shows the expected HSTS header.
- [ ] SPF, DKIM, and DMARC pass on a real received email.
- [ ] No console errors on landing, login, signup, dashboard, lesson.

## 8. After launch (first two weeks)

- [ ] Watch Resend delivery, bounce, and complaint rates daily.
- [ ] Read DMARC aggregate reports; fix alignment issues before tightening.
- [ ] Check Search Console coverage and 404s.
- [ ] Add an uptime check for `/` and `/api/auth/me` (expect 401; monitor
  treats it as up).
- [ ] Move DMARC to `p=quarantine` after clean reports, then consider
  `p=reject`.
- [ ] Do not submit HSTS preload until every subdomain is HTTPS-only.
- [ ] Re-check renewal price and auto-renew.

## 9. Open questions for the owner

1. Which name and TLD, and is the budget first-year or renewal?
2. Apex or `www` as canonical?
3. Who owns the registrar and Cloudflare accounts, and who has recovery access?
4. `no-reply@` only, or a monitored `hello@` for replies?
5. Launch date and whether existing users get an announcement.
6. Is an Arabic-language domain or `.eg` presence needed?
