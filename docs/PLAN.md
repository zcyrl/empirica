# Empirica – Project Plan

> One calm home for IGCSE & A Level lessons, with a space for every teacher.

## 1. Vision
- Students pick a **teacher**, follow clear **self-paced courses**, and know where they stand before exam day.
- Teachers get their own tab/profile, their own courses, and their own look inside the shared platform.
- The feel: **minimal, warm, comfortable.** No clutter, no price shock.

## 2. Brand
| Item | Decision |
|---|---|
| Name | **Empirica** |
| Logo | Four-point sparkle inside a hexagonal gem. Colours follow the active theme (gem = accent, star = contrast colour) |
| Fonts | Fraunces (bold serif headlines), Inter (UI) |
| Tone | Friendly, clear, calm. Human, not corporate |

## 3. Design system
**Themes** (picked from one compact half-circle "contrast" button, saved in `localStorage`):
`Mocha Dark` (default) · `Mocha Light` · `Sage` · `Rose Sand` · `Midnight Ink`

**Tokens** (CSS variables, defined per theme in `css/style.css`):
`--bg --surface --ink --muted --line --accent --on --g1 --g2 --g3`

**Look reference:** the Paper Sync landing page: centered hero, small pill, huge bold serif headline, serif subtext, one filled button + one quiet button, soft pastel mesh glow behind everything (warm red glow in dark).

**Motion:** splash intro (logo pop, rings, letter-by-letter name, tagline, slide-up), floating subject chips, scroll reveals, soft hover lifts. Everything respects `prefers-reduced-motion`.

## 4. Information architecture
```
Splash intro (once per visit, skippable)
└─ Landing
   ├─ Hero            (pill, headline, description, 2 buttons)
   ├─ Teachers        (one tab per teacher → profile + courses)
   ├─ Features        (lessons, progress, revision)
   ├─ How it works    (3 steps)
   ├─ About Empirica  (description)
   └─ FAQ
Auth: Log in · Sign up
Course page: details, lessons list, price, Enroll
Student dashboard: my courses, progress, continue watching
Teacher dashboard: upload lessons, manage courses, see students
Admin: approve teachers, courses, payments
```

## 5. Pricing rule
Prices are **never** on the browse cards. They show only after "View course" (dialog or course page), once the student is already interested.

## 6. Roadmap
### Phase 1: Front-end prototype (done in this zip)
- [x] Splash intro, themed logo, 5 themes
- [x] Teacher tabs + course cards + price dialog
- [x] Generated images (covers, avatars, feature art)
- [ ] Replace placeholder avatars with real teacher photos
- [ ] Add the remaining courses (the old site lists 8)
- [ ] Real copy review (Arabic version?)

### Phase 2: Content & pages
- [ ] Log in / Sign up pages
- [ ] Course detail page (syllabus, lesson list, free preview lesson)
- [ ] Teacher profile pages
- [ ] Student reviews / results section
- [ ] Contact + WhatsApp button

### Phase 3: Real platform
- [ ] Auth (email + Google)
- [ ] Database: users, teachers, courses, lessons, enrollments, progress
- [ ] Video hosting with protected playback
- [ ] Payments (Egypt: card + wallet options, e.g. Paymob or Fawry)
- [ ] Student dashboard with progress tracking
- [ ] Teacher dashboard (upload, edit, analytics)

### Phase 4: Launch & grow
- [ ] Domain + hosting (static front-end on Cloudflare Pages or similar)
- [ ] Analytics, SEO basics, social preview image
- [ ] Beta with a small group of students → fix → public launch

## 7. Suggested stack
| Layer | Start | Later |
|---|---|---|
| Front-end | Plain HTML/CSS/JS (this zip) | Astro or SvelteKit if it grows |
| Hosting | Cloudflare Pages / GitHub Pages | same |
| Backend | none | Supabase (auth + Postgres + storage) |
| Video | YouTube unlisted / Vimeo | Bunny Stream or similar |
| Payments | manual (WhatsApp) | Paymob / Fawry |

## 8. Data model (Phase 3)
`users(id, name, email, role)` · `teachers(user_id, bio, subjects, photo)` · `courses(id, teacher_id, title, level, subject, price, cover)` · `lessons(id, course_id, title, video_id, order)` · `enrollments(user_id, course_id, paid_at)` · `progress(user_id, lesson_id, done_at)`

## 9. Run it locally
```bash
unzip empirica-site.zip
cd empirica
python -m http.server 8000
# open http://localhost:8000
```
Add a teacher: edit the `TEACHERS` array at the top of `js/main.js`.

## 10. Risks
- **Video piracy:** use protected hosting, not public links.
- **Teacher content:** get written permission for photos, names and course material.
- **Payments:** test with small amounts first and keep a manual fallback.
- **Scope creep:** finish Phase 2 before touching Phase 3.

## 11. Prompt for your coding agent (OpenCode / Antigravity)
```text
Build "Empirica", an IGCSE & A Level online-lessons website for multiple teachers.
Stack: plain HTML/CSS/JS, no framework. Fonts: Fraunces (700 headlines) + Inter.
Look: match the Paper Sync landing page: centered hero, small bordered pill, huge tight bold serif
headline, serif subtext, one filled accent button + one quiet button, soft pastel mesh gradient glow.
Themes via CSS variables on [data-theme]: dark (default, mocha), light (mocha), sage, rose, ink.
One compact half-circle icon button opens the theme menu; save choice in localStorage (try/catch).
Logo: four-point sparkle star inside a hexagonal gem, inline SVG <symbol>, filled with theme variables.
Splash intro once per session (sessionStorage), skippable: logo pop, expanding rings, letter-by-letter
name, tagline, slide-up exit. Respect prefers-reduced-motion.
Sections: hero, Teachers (tab per teacher, profile + course cards), Features, How it works, About, FAQ.
Course cards never show prices; "View course" opens a dialog with the price.
Teachers come from a TEACHERS array in js/main.js. Mobile-first, responsive, accessible.
Output: index.html, css/style.css, js/main.js, img/*.svg.
```

## 12. Update: three sections + motion scenes
- **Home (logged out):** splash intro, glass nav panel (IGCSE · National · Psychotherapy · About · FAQ), a reel of 15 motion-graphic scenes in `img/scenes/`.
- **IGCSE / National tabs:** teacher tabs → teacher profile card + course cards (real covers for O Level Biology and Chemistry; scenes for the rest). Price only after "View course".
- **Psychotherapy tab:** mood check-in, how it works, therapist cards with booking dialog, "private by design" notes. Booking is front-end only until the backend exists.
- **FAQ + Rights** tabs at the end. Deployment steps and the agent prompt are in `DEPLOY.md`.

## 13. Update: scroll story + Teacher Portal covers
- Home page tells its story while you scroll: the big animated logo flies to the top-right corner, then chapters (welcome + themes, IGCSE, National, Psychotherapy, Private, Progress) swap with motion scenes.
- **Course covers are never animated by the landing page.** Teachers upload their own cover (image or video preview) in the **Teacher Portal**; until then a static placeholder (`img/cover-*.svg`) shows.
