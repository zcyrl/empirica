# Changelog

## Unreleased — 2026-12-25

### Homework hand-in and marking

- Students can hand in homework: photos, PDF or Word files, a written answer, or both. Phone photos are shrunk before upload. Work can be taken back and changed until it is marked, and late work is labelled.
- Teachers open a homework to see who has and has not handed in, view the files, give a mark and feedback, or ask for it again. Students are notified when homework is set and when it is marked.
- Teachers can now edit and delete homework. Deleting it also erases the files students handed in.
- Homework due "today" is no longer shown as overdue during that day.
- Files are private to the student and the course teacher. They are included in the account data export and erased with the account.

### Homework files and links

- Assigning homework now takes a file or a link: up to 5 files (PDF, Word or photos, 10 MB each) and 5 web links. Students open them from the homework.
- Assistants can set homework in the courses they help with, and edit what they set. The teacher is notified. Only the teacher can delete homework.

### Course assistants

- New **Assistant** role. In Users, an admin gives an account the role and picks the courses it helps with; the teacher is notified.
- For those courses only, an assistant can see enrolled students and their progress, mark homework, write feedback or ask for a redo, and schedule sessions in the teacher's room (within the teacher's plan). They can cancel a session they scheduled until the teacher uses it.
- Assistants never see payments, plans, emails or phone numbers, cannot start or host classes, and cannot mark their own work. Removing a course takes effect at once.
- Teachers see who marked each piece of work.
- Role changes in the admin audit log now show the previous role correctly.

### Storage

- Homework files are stored on the free Durable Object plan, with limits per file, submission, teacher and platform. Teachers see how much space they use, and admins see file storage and database use on Cashflow.
- Each teacher's notes Library is limited to 500 MB.
- Expired sessions, links, codes and rate-limit counters are removed daily.

### Speed and reliability

- Pages load on demand: the first download is about 70% smaller. A tab left open during an update reloads itself instead of breaking.
- Unknown addresses show a proper "page not found" page, and `security.txt` is published again.

## Unreleased — 2026-12-18

### Course notes Library

- Teachers now have a **Library** below the session creation card on Live Sessions. Saved notes are grouped as cards with course badges and a first-page preview; click a note to open its full preview page, with **Export pages** and **Start board session** buttons at the top right.
- Add notes to the Library once per course (PDF, images or text). A board started from a Library note opens with its pages and saved writing; exiting or ending the board asks whether to save the changes back to that note, so the next lesson opens with the edits. Saved notes do not count toward the 500 MB board-session storage limit.
- Export any page selection (e.g. `1-5, 8, 12-20`) as an annotated PDF, with the teacher's pen/highlighter marks included, from the Library preview or the board's Export menu.
- Large PDFs are now accepted up to 200 MB and pages are compressed more efficiently (1500px wide WebP at tuned quality), cutting the 9700 Biology notes from 117 MB to roughly 30 MB while staying crisp.
- Live Sessions layout: the Library sits full-width beneath the creation form and sessions card, and the note cards flow 3-up on wide screens.

### Board controls on phones

- On phones, the board microphone and camera controls float in their own pill above the bottom controls, so the mic is always visible instead of being covered by the zoom buttons or scrolled off the teacher toolbar. Desktop and tablet keep the original layout.
- On phones the board's zoom buttons are hidden (pinch to zoom) and the teacher toolbar scrolls sideways for tools, undo/redo and page settings; Clear stays at the end.

### Board camera group

- Active cameras no longer pile down the board corner. One or two cameras show live tiles in a compact bottom-right group; three or more collapse into overlapping profile pictures (falling back to initials).
- Pressing the group opens a floating window with all active cameras in a 6-column grid (a 6×6 grid of windows, scroll down for more). Close it with the X, Escape or the backdrop. Students still see only the teacher and their own preview, never another student.

### Chat in board sessions

- Board sessions have a chat. Teachers find it as a Chat tab next to the student list; students open it from the left edge or the chat button. Messages show the sender's name and picture, and a small notification pops up when a new message arrives.
- Students never see each other's names or pictures — other students appear as "Student"; only the teacher sees who wrote what.
- Messages are limited to 500 characters and students can send one every 5 seconds. Teachers can long-press (or right-click) a message to copy it or to block that student from chatting for the rest of the session. Chat history is cleared when the session ends.

### Quieter background refreshes

- Teacher pages, payments and the notification bell refresh in the background every 2 minutes (notifications every 5) instead of every 30–60 seconds; they still refresh immediately when you switch back to the tab. Students' live-sessions list still refreshes every 30 seconds so a starting class shows up quickly.
- The board sends its teacher heartbeat and voice-usage report once a minute instead of twice; the voice safety check runs every 2 minutes.

### Lighter live boards

- The teacher's ink is sent to students in small bundles (25 a second) instead of one message per pen movement, and connection checks no longer wake the board server. Boards use far fewer server resources; drawing looks the same.

### Course studio and session list polish

- The Add a course studio keeps its Continue / Cancel bar visible at the bottom of the subject step on every screen height, and the selected subject card no longer has its ring or shadow clipped by the scroll area.
- Removed the redundant green "Board" chip from teacher session rows — the row already shows a pen icon, "Board session", and the board export/open actions.

### Smoother board sessions

- Ending a board no longer throws an error in students' browsers as the page switches to "This board session has ended".
- Turning a microphone or camera off on the board answers at once; the voice service clean-up happens in the background and can no longer hold up everyone else's audio for several seconds.
- Page imports upload faster: while a teacher is well below the board storage limit, each page skips two extra storage checks, and five pages upload at a time instead of three.

### Board tabs hold up to 800 pages

- A board tab now accepts up to 800 imported pages (previously 200), so long papers and notes can be shared in one tab. Each page image is still capped at 2 MB; the per-teacher board storage total is now 500 MB (previously 100 MB).

### Teacher History rows fit on every screen

- Long session titles now shorten with "…" on one line, with the time on the right (under the row on phones). The session type, course name, status and duration sit on their own line below, and a long course name is shortened instead of overlapping (hover shows it in full).

### iPad board recording stops and saves

- **Stop now always stops.** On iPad the board recording could keep running after Stop: the sound mix never started, so the recorder had nothing to finish. The mix now carries a silent signal from the start, Stop gives up waiting after a few seconds and saves what was captured, and the button shows "Saving…" meanwhile.
- If the iPad blocks mixing sound, recording switches to the board plus your microphone (or the board only) within 5 seconds and says so, instead of recording nothing.
- Board recordings on iPad keep to memory and save in 20-minute parts; desktop recording is unchanged.

### Last active now follows activity

- **"Last active" means last seen, not last sign-in.** Authenticated requests now refresh an account's last-active time together with the session's last-seen time (at most once every five minutes), so an account that stays signed in from an earlier sign-in no longer looks inactive since that sign-in. Admin-browser visits to someone else's account still do not count as that person's activity; on an admin's own account they do.

### Owner test sign-ins

- The owner's local ops console can create a single-use, 30-minute sign-in link for an account. Opening it marks that browser as an admin browser: sign-ins from it raise no alerts, are not listed in the account's devices or history, never sign a student out of their own device, and are recorded in the admin audit log. Pressing Continue in Firefox/Zen now works (same-origin form posts with `Origin: null` are accepted when the browser marks them same-origin). Migration: `2026-12-16-admin-browsers.sql`.

### Profile Security centre: password, WhatsApp & devices

- **New Security card in Profile.** It replaces the old inline Password card and opens a Security centre dialog with three tabs: Password, Contact and Devices.
  - **Password:** change your password with a strength meter; all other devices are signed out. A notification (and email when enabled) confirms the change.
  - **Contact:** add, change or remove a WhatsApp number. The number is format-checked, labelled Unverified, and only visible to you, platform admins and the teachers of courses you are enrolled in.
  - **Devices:** see where you are signed in, sign out one device or all other devices, trust this device, and remove a trusted device (which also signs it out). Recent sign-ins are listed with browser, place, time and method.
- **New sign-in alerts.** A sign-in from a device you have not trusted creates an in-app notification and, when email delivery is configured, an email with a link to review your security — except on a brand-new account, anonymous accounts, and trusted devices.
- **Teacher classes: one running session at a time.** Teachers can stay signed in on several devices, but only one live class or board can run at once; starting another returns a clear message naming the running session. Student accounts keep their one-device rule.
- **WhatsApp links for admins and teachers.** Admins see each user's WhatsApp number in the Users list, and teachers see it under each student in My Students.
- Migration: `2026-12-16-account-security.sql` (`npm run db:migrate:account-security`).

## Unreleased — 2026-12-15

### Board recording on iPad

- **Record board on iPad.** When a device has no screen capture (iPad Safari and other iPadOS browsers), the board header now offers **Record board** instead of hiding recording. It captures the teacher's live board canvas — pages, committed and live strokes, laser — mixed with the teacher's microphone and unmuted students' voices, and saves the file to the device (Downloads) when stopped.
- **Same recording indicator rule.** Students still receive the `rec` indicator before/while recording, and recording stops at once if they cannot be told (for example while the board link is not open). Desktop browsers keep the existing screen/tab capture recording path unchanged.
- **Memory-safe parts on iPad.** If private disk writes (OPFS `createWritable`) are unavailable, board recordings auto-save in 20-minute parts (`…_part1.mp4`, `…_part2.mp4`, …) with a toast for each saved part so a long session does not grow memory unbounded.

### Teacher Room course cards & floating Add/Edit course studio

- **Your courses at a glance.** The Teacher Room now lists the room's current courses as themed cards (subject category icon, name, subject/code, exam session, lesson count, price or Free, board and level badges, verification status and admin note when rejected) with an **Edit** button on every card. **Add course** sits in the same panel; both open a floating, animated Course Studio dialog.
- **Subject picker in the Past Paper Tracker style.** Step 1 searches the full 140-subject catalogue by name or code, has a filter icon opening a board/level panel with live per-option counts, shows how many subjects are currently available, and renders subjects as cards (category icon, syllabus topic count, code/board/level badges, official specification link) with a selected state and Continue button.
- **Details, cover and calendar exam-session picker.** Step 2 shows the chosen subject strip, cover preview (click to zoom, upload, default banner picker, remove), course name, price, installment split, description and an **exam session** field (same 56px height as the price box) that opens a floating calendar window grouped by year. New courses default to **May/Jun 2027**; past sessions are disabled and **January is disabled for Cambridge, AQA and OCR** (Edexcel qualifications offer January) with an explanation on each option and in the popup.
- **Board-aware validation everywhere.** The teacher create/edit and admin create/edit routes share a server-side `examSessionError` guard (valid session label; January only for Edexcel), and the Overview/Admin course form uses the same upcoming-session and board-availability helpers.

### Course separation, verification workflow & catalogue updates

- **Courses are now separated across the Teacher Portal.** Live Sessions, Upload Lessons, Assign Homework, My Students and History each carry a course selector/filter and show the course name badge, so teachers running several courses no longer see one mixed list. Live/board session creation (scheduled and instant) accepts an optional `courseId` owned by the teacher's room and defaults to their first course; existing sessions stay as general sessions. Migration: `2026-12-15-course-approval-and-session-course.sql` (`npm run db:migrate:course-approval`).
- **New courses from teachers wait for admin verification.** Courses created by teachers start as **Pending verification** and are not shown in the public catalogue or open for enrolment until approved. The platform admin gets an email request, and reviews them from **Requests & Feedback** (approve or reject with an optional note). Approved courses publish immediately; rejected courses show the admin note to the teacher, who can edit the course to resubmit it. `adel@empirica.edu` and admin accounts are auto-approved.
- **Course creation form redesigned.** The banner preview is click-to-zoom and never opens the upload/picker; use the explicit upload photo, default banner picker, or remove banner buttons. Choosing a subject code syncs the matching default banner, and choosing a default banner selects its subject/board/level. Course name is optional with a gray `<Subject> – <Code>` placeholder. The teacher Room now places the full-width Add a course panel directly under the active plan summary, while Upgrade/Renew pricing stays collapsed until expanded.
- **Edexcel International A Level modular codes.** Added the missing unit codes for Accounting, Business, Economics, Biology, Chemistry, Physics and Mathematics (`WAC`, `WBS`, `WEC`, `WBI`, `WCH`, `WPH`, `WMA` Unit 1–6/4), with matching default banners and thumbnails generated in the same style.
- **Edexcel International GCSE (Modular) codes.** Added the modular qualification codes — Accounting `4XAC1`, Biology `4XBI1`, Chemistry `4XCH1`, Commerce `4XCM1`, Economics `4XEC1`, English Language A `4XEA1`, English Literature `4XET1`, English as a Second Language `4XES2`, Geography `4XGE1`, History `4XHI1`, Mathematics A Foundation/Higher `4XMAF`/`4XMAH`, Physics `4XPH1`, Religious Studies `4XRS1` and Science (Double Award) `4XSD1` — with matching default banners and thumbnails (140 catalogue seeds total).
- **Exam session menu goes forward only.** The course form lists only the current or upcoming exam sessions and defaults to the next one instead of offering past sessions such as Oct/Nov 2026.
- **Email domain consistency.** Account email references and production accounts using `@empirica.com` were moved to `@empirica.edu`.
- **Readable native selects.** Select controls and option popups now explicitly use the active theme's text/surface colours and `color-scheme` on every theme.

### Live classes can run on Cloudflare Realtime (behind a switch)

- **Live video classes now have a second media engine.** The same classroom (waiting room, blind audience, one-speaker rule, hand-raise, recording notice, End class) can run on **Cloudflare Realtime SFU** — the stack board sessions already use — instead of LiveKit. A new `LiveRoom` Durable Object is the authority: students only ever receive the teacher's mic/cam/screen, the teacher pulls only the approved speaker's mic, and revoking a mic cuts the audio on the server within about a second rather than trusting the student's tab. There is no speaker side-room any more, and screen share (including on iPadOS 27 Safari, via the browser's own picker) needs no separate broadcaster app on this path.
- **Reliability fixes on the Realtime stage.** The live room Durable Object now restores each socket's role from its serialized WebSocket attachment after a hibernation wake-up (previously presence, pushes, pulls and disconnect handling could stop working after an idle room woke up), nudges the teacher's receiver when a student reconnects, student media calls carry their class room explicitly, and a failed screen publish releases the captured tracks.
- **Nothing changes for classes today.** The provider switch (`LIVE_MEDIA_PROVIDER`) still defaults to LiveKit in production. Cloudflare Realtime becomes the default only after side-by-side decision tests pass (blind classroom, waiting room, one-second revoke, TURN on restrictive networks, cross-device joins, audio/screen quality) and the owner signs off. Usage on the new path is metered as `live_rt_ping` egress, like board voice.


### User IDs with level segments, admin-set passwords

- **User IDs now carry the account level** — `EMP-ADM-…`, `EMP-STU-…`, `EMP-TEA-…`, `EMP-THE-…` — instead of a bare `EMP-…`, and the label is **User ID** everywhere (profile, teacher lists, payments, exports), not "Student ID", since teachers and therapists have one too. The suffix is unchanged; changing an account's level rewrites only the segment.
  - One-time data migration `2026-12-15-user-id-levels.sql` (`npm run db:migrate:user-id-levels`) inserts the segment into existing IDs.
- **Admins can set a specific password** when resetting one from the Admin Center (or leave blank for a generated temporary password, as before). The new password works immediately and the account is signed out everywhere.



### External conference classes (Google Meet / Zoom)

- **External classes are no longer shown inside Empirica.** Google Meet refuses to be framed and Zoom's web client is unreliable (and often blocked) in a frame, so the class page is now a launch hub: **Open Google Meet** / **Open Zoom** opens the meeting in a new tab, and "Open in a side window" remains as a secondary action.
  - Zoom classes also show **Open in the Zoom app** (for `/j/<id>` links) and a small **Join in the browser instead** link to the Zoom web-client URL.
  - Keep the Empirica page open while the class runs in the other tab; it keeps checking every 15 seconds and switches to the ended screen when the teacher ends the class.
  - Access rules are unchanged: the meeting link is still only ever sent to the host, enrolled students and invite holders, and never appears on public share previews.
- **Instant start.** The teacher's Live Sessions page now has an **Instant start** button (top of the page for Meet/Zoom rooms, and in the schedule form) that begins the class right now at the current time — using the form's title, type (live class or board) and meeting link — instead of picking a date and time first. The top button now carries the form title too.
- **Ending an external class.** Empirica cannot tell when a Google Meet or Zoom call itself ends (neither provider reports it), so the hub page now makes ending one tap: a full-width **I ended the meeting — End class** button on the card, and when the teacher comes back to the Empirica tab after time away in the meeting, a prompt asks whether the meeting has ended (**End class in Empirica** / **Keep class going**). Students still move to the ended screen within the 15-second check. The existing auto-end after the host is away for over 15 minutes is unchanged.

### Courses, invites, recording

- **Course management.** Teachers and admins can now edit a course (details, price, installments, cover photo) and delete it.
  - Deletion is refused while students are enrolled or payments exist.
  - Price changes apply to new enrolments only.
  - Teachers do this from **Teacher → Overview**; admins edit any course from Admin Center → Courses.
- **The platform owner's room never hits plan caps or expiry.** It is set to unlimited and kept active automatically. The same treatment now applies to any room granted the exclusive unlimited override by an administrator (e.g. `adel@empirica.edu`): unlimited caps, kept active on a rolling yearly plan that renews itself before it can lapse — turning the override off in Admin returns the room to its normal plan.
- **Profile banners are for teachers, therapists and admins only.** The server ignores student banners and the Profile page hides the control.
- **New course card.** The top quarter shows the course cover photo, or a quiet graph-paper band when there is none, with the teacher's picture overlapping it.
- **Secure invite links** for board sessions and live classes. Any signed-in account can ask to join one session; the teacher still admits them, and they show as **Guest**.
  - Links are signed and expire (board 7 days, live 48 h).
  - Grants are per account and per session (live: 12 h).
  - **Reset invite link** revokes everything at once.
  - New migration `2026-12-15-session-invites.sql`.
- **Share previews leak nothing.** They show session details only for signed links. The live share link had pointed to a room name the server did not recognise; that is fixed.
- **Teacher-side recording** for boards and live classes. It is saved to the teacher's device with no upload, and students always see a Recording notice. Terms and Privacy updated (`TERMS_VERSION` 2026-12-15).

## Unreleased — 2026-12-14

### Appearance picker, link previews, diagnostics, automatic deploys

- New **Appearance** picker everywhere (sidebar, right-click menu, mobile): preview cards drawn in each theme's real colours, plus **Auto**, which follows the device's light/dark setting live. The desktop panel opens beside the sidebar instead of over it; mobile gets a bottom sheet. Arrow keys, Home/End and Escape work, focus returns to the button, and the browser bar colour follows the theme.
- New link-preview banners (`img/og-*-v2.png`, exercise-book design) and plain preview text for board and live-class links. The app and landing page now use absolute Open Graph image URLs, so WhatsApp and similar apps show them.
- Session diagnostics. The board Durable Object writes structured events: connections, admit and mute, every voice/camera step with timing and result, and End. Browsers report voice, camera and page failures to `POST /api/diag` (logged only, never stored). Workers Logs are enabled on the board worker.
- Terms and Privacy updated (14 Dec 2026): board voice/camera via Cloudflare Realtime, the muted-by-default and blind-classroom rules, technical session logs and browser diagnostics kept for up to 30 days with IP addresses removed, and admin temporary passwords. `TERMS_VERSION` is now `2026-12-14`.
- Every push to `main` now runs the tests, type checks and build in GitHub Actions, then deploys the board worker, jobs worker and Pages.

### Signup without the email code (until a domain is verified)

- The 6-digit signup code is now **automatic**: it is required only once email can actually be delivered, meaning a Resend token plus an `EMAIL_FROM` on a verified domain, not the `onboarding@resend.dev` sandbox. `EMAIL_VERIFICATION=1` or `0` forces it either way. Signup still needs Turnstile and the per-IP limits.
- The sign-up screen asks `/api/auth/signup-config` and hides the code step, "Forgot password?" and "Email me a sign-in link" while email cannot be delivered. If the server ever asks for a code, the code step comes back automatically.
- Admin Center → **Reset password** creates a one-time temporary password for a user (not for admins), signs them out everywhere, and is recorded in the audit log. This is how forgotten passwords are recovered until email works.

### Room plan prices re-set for Cloudflare board voice

- `_room-plans.js` now costs board voice and camera on Cloudflare Realtime egress ($0.05/GB, no minutes) instead of LiveKit.
- Price = max(worst-case cost + 15%, floor at 60% of the previous price, monthly ≥ 3-month per-month price + 10%).
- Every plan is cheaper than before. Examples: s15 Empirica 1,130 → 810 (1 month), 2,625 → 2,205 (3 months), 6,685 → 5,680 (1 year). s15 External 560 → 340 (1 month).
- `profitMarginPct` now reports the real markup.
- Admin Cashflow shows a **Cloudflare Realtime** free-pool meter (1,000 GB) and meters board usage at Realtime rates. The board client logs `board_rt_ping`.
- `docs/PRICING_AND_OPERATIONS.md` §3, §5, §6 and §7 are regenerated from the code.

### pdf.js 6.5.438

- Upgraded `pdfjs-dist` 5.7.284 → 6.5.438, fixing GHSA-hq66-cqwq-w95j (arbitrary JS from a malicious PDF). `npm audit` reports 0 vulnerabilities.
- Imports now free the document through its loading task. Password-protected and corrupt PDFs get clear messages.

### Board voice and camera move to Cloudflare Realtime SFU

- Board sessions now carry voice and camera over **Cloudflare Realtime SFU** instead of LiveKit. Billing is egress-only ($0.05/GB, first 1,000 GB/month free), so typical classes are free. Live video classes stay on LiveKit.
- The board's Durable Object is the media authority. It checks admission, mute state and session ownership, and it holds the Realtime secret. The browser never names a track. Students receive only the teacher. The teacher receives only students who are admitted, unmuted and online.
- Muting, removing or declining a student force-closes their tracks on the SFU immediately (measured 0.3–0.7 s). This does not depend on the student's browser. End and Delete close every track for everyone.
- Cloudflare TURN credentials are issued server-side for restrictive networks, with a STUN fallback. Bandwidth caps protect the free tier: Opus mono ≤ 32 kbps, teacher camera ≤ 720p/900 kbps, student camera ≤ 360p/300 kbps.
- `BOARD_MEDIA_PROVIDER` (`cloudflare` | `livekit`) switches provider instantly. If the chosen provider is not configured, the other one is used. With neither configured, the board works and voice is hidden.
- New secrets on the `empirica-board` worker: `CF_REALTIME_APP_ID`, `CF_REALTIME_APP_TOKEN`, `CF_TURN_KEY_ID` and `CF_TURN_KEY_API_TOKEN` (`npm run board:secrets`). No D1 migration.
- Tests cover access rules, mute races, end, reloads, expired SFU sessions and provider fallback (`npm test`, 66 tests). An end-to-end run against the real SFU with headless Chromium passed every check, including TURN-relay-only connections.
- Docs: `docs/board-sessions.md` (voice and video, secrets, manual checklist) and `docs/PRICING_AND_OPERATIONS.md` §2.3 (egress model and free hours for 1–5 students).

## Unreleased — 2026-11-13

### InstaPay course payments, installments and reminders

- Students now pay teachers directly through InstaPay. A teacher saves an encrypted payment link in **Room & Plan**; only a mask is ever returned to the browser. Paid courses cannot be published or sold without it.
- Added checkout with a unique `EMP-XXXX-XXXX` transaction code per installment, InstaPay redirect, client-compressed screenshot upload (PNG/JPEG/WebP, magic-byte checked, ≤ 1.5 MB) and private proof delivery.
- Checkout now also asks for the **phone number the transfer was sent from** and validates it server-side; the teacher/admin sees it beside the screenshot and in the payment CSV. Teacher Room subscription proofs collect and show the same number.
- Added 1–3 installment plans (14/30/60-day intervals) with a teacher-chosen equal or custom split; custom amounts are validated to add up exactly to the course price.
- Added a single course-access rule used by lessons, videos, homework, live sessions and boards: first installment confirmed/waived, and a 14-day grace period before lockout.
- Added inbox notifications and the bell (sidebar + mobile), polling every 60 seconds and on focus; added payment emails via Resend (skipped gracefully until configured).
- Added the teacher **Payments** page: to-confirm queue with screenshots, confirm/reject with reason, history with filters/search/totals and formula-safe CSV export, per-student plan view, and waive with reason.
- Added the student **Payments** section on the dashboard and a locked-course screen with **Pay now**.
- Added a daily `jobs-worker/` (06:00 UTC) for reminder catch-up and 12-month screenshot purge, plus `npm run jobs:dev` / `jobs:deploy`.
- Ledger integration: pending on first screenshot, confirmed/rejected/void on teacher action; rejected-and-resubmitted payments create a new ledger attempt.
- Updated Terms of Service and Privacy Policy for direct-to-teacher payments, installments, the 14-day grace period, disputes, 5-year financial retention and 12-month screenshot deletion; bumped `TERMS_VERSION`.
- Added `docs/payments.md`, unit tests for the installment split, custom split validation, transaction codes, InstaPay allowlist, access rule and reminder stages.
- Added the official InstaPay logo at `app/public/img/instapay-logo.png`.
- Renamed the admin **Money** section to **Cashflow** (the `/app/admin/money` route and ledger internals are unchanged).

### Board sessions

- Added camera sharing to board sessions. The teacher can show themselves to the class; an unmuted student can turn on their camera in the same way as their microphone, and only the teacher sees it. Muting a student turns both their microphone and camera off.
- Suppressed the iPadOS copy/paste/cut popover on the board so Apple Pencil writing is not interrupted.

## Unreleased — 2026-11-12

### Cashflow (money ledger and admin dashboard)

- Added an append-only money ledger (`ledger_entries`, `ledger_events`) in exact piastres; database triggers block deletes and edits of amounts, parties and dates.
- Added `functions/api/_ledger.ts` (`recordLedger`, `setLedgerStatus`) for every feature that moves money, and hooks for room plan activation and therapy payments.
- Added the admin-only **Cashflow** dashboard (`/app/admin/money`): totals, money over time, who-pays-whom flow, top teachers/payers/spending, a searchable transaction list, per-party statements, status changes with history, manual entries, CSV export and an activity log.
- Cashflow requires a password step-up per session (15 minutes, rate-limited, audited) on top of admin access, and locks after 10 minutes idle.

### Board sessions

- Added live board sessions: a teacher-only writing board scheduled like a live class. **Start board session** sits next to **Start live class**; the schedule form has a Live class / Board session switch.
- Board page (`/app/board/:id`) with header tabs for every opened item, a right-edge semicircle launcher (Whiteboard, Notes, Past papers, Graph paper), and a toolbar with pen, highlighter, eraser, laser pointer, zoom, undo/redo, add page and clear.
- Notes accept PDF, images and TXT/Markdown; past papers accept PDF only (signature checked). Files are rendered to page images on the teacher's device; students never download pdf.js or the original file.
- Students watch read-only, follow the teacher's tab and viewport, and can browse freely with **Back to teacher**.
- Board colour (8 presets + custom) and grid options (plain, squares, ruled lines, dots; three spacings) per tab.
- Waiting room: students must be admitted by the teacher; approval is remembered per board. Nothing on the board, including page images and voice, reaches a waiting student.
- Teacher-only student list on a snapping left bar: admit/decline, mute/unmute, lower hands, remove; ✋ on raised hands with a chime and toast. Only the teacher sees the student count.
- Board voice over the existing LiveKit project: teacher mic to the class, students hidden and listen-only, unmuted students speak privately to the teacher.
- Realtime relay on a Cloudflare Durable Object (`board-worker/`, hibernatable WebSockets, SQLite storage). Requires `server/migrations/2026-11-12-board-sessions.sql` and `npm run board:deploy` before the Pages deploy.

## 1.4.1 — 2026-11-11

### Student IDs and video security

- Added a stable public student ID (`EMP-XXXX-XXXX-XXXX`) derived from the user UUID with SHA-256 + Crockford Base32, stored in `users.student_code` with a unique index.
- Added the ID to the profile (copyable), the teacher's student list, lesson video playback, and the student live classroom.
- Added a moving timestamped watermark plus a static corner badge to lesson video and the student live room. It is a traceability deterrent, not DRM. See `docs/student-ids.md`.
- Added `functions/api/_student-id.js`, tests, the migration, and `scripts/backfill-student-codes.mjs`.

### Fixes

- Landing-page sign-up and log-in now go to the app's `/app/signup` and `/app/login` flows instead of the stale duplicate modal. Signup keeps the 6-digit email verification step.
- Paid teacher plans are now requested and left `pending` for admin activation; the free trial is one-time. Teachers can no longer self-grant a paid plan.
- Live-session usage now counts sessions since `plan_started_at`, so monthly/yearly caps reset with the plan period.
- Fixed the lesson-player sidebar navigating to `/app/app/lesson/...` and bouncing to the dashboard.
- Welcome email and default announcement CTA now point to `/app/courses`; old app routes redirect to `/app/*`.
- Dashboard "Continue watching" cards now link to the next lesson.
- Student live sessions now expose the optional teacher Meet link within 10 minutes of the start.
- Newsletter opt-in is off by default (landing, app, and API).
- `/privacy/` and `/terms/` theme initialisation moved to `js/theme-init.js`, so the static CSP no longer blocks it.
- `/css/*` now revalidates instead of caching a week without a content hash.
- Teacher student list uses one aggregate query instead of one per student.
- Welcome and "account exists" emails use `context.waitUntil`, and a failed CAPTCHA no longer consumes the email verification token.
- Account data export now includes feedback and therapy requests.
- R2 video docs corrected: the bucket is not enabled yet; the optional binding is documented in `wrangler.jsonc`.

## Unreleased — 2026-11-08

### Security

- Fixed a post-login open redirect via `?from=` (`//`, `/\`, `..//`, `javascript:` and encoded variants are now rejected by resolving against the current origin).
- Recorded Terms/Privacy acceptance (`terms_accepted_at`, `terms_version`) on login, signup, password reset and magic-link verification; added the migration and `npm run db:migrate:terms`.
- Blocked banned accounts from obtaining sessions through magic links or password resets, and added missing ban checks to profile, change-password, delete-account and export-data.
- Hardened login rate limiting with a per-email+IP bucket and a higher per-email ceiling, and added a per-IP cap to `verify-code`.
- Made the D1 rate limiter atomic (single UPSERT with `RETURNING`) and capped its counter.
- Strengthened the CSRF origin check with `Sec-Fetch-Site` and returned JSON 404s for malformed `/api//…` paths.
- Added `X-Permitted-Cross-Domain-Policies`, expanded `Permissions-Policy`, changed the canonical redirect to `308`, and stopped reset tokens lingering in browser history.
- Added `robots.txt`, `sitemap.xml` and `/.well-known/security.txt`.
- Added an optional `PASSWORD_ITERATIONS` setting (50k–600k) with transparent rehash on login.
- Restricted profile `avatarUrl`/`bannerUrl` and course `bannerUrl` uploads to validated raster data URLs (`png`, `jpeg`, `webp`, `gif`), `https://` URLs or `/img/` assets (blocking `data:image/svg+xml` and arbitrary schemes).
- Filtered `GET /api/feedback` to `type = 'general'` only and removed `contact` (email) and `userId` from public feedback responses; deduplicated feedback upvotes per user.
- Scoped protected HLS video playlist/segment/key endpoints (`/api/video/:id/*`) so teachers can only access videos belonging to their own courses (unless enrolled or admin).
- Added per-email rate limits to `forgot-password` and `magic-link`, marked auto-created magic-link accounts `email_verified = 0` until verified, and added per-user rate limits + full cleanup (`deleteUserPermanently`) to `change-password` and `delete-account`.
- Enforced waiting-room approval on student token issuance in the standalone `server/livekit-express` service.

## 1.4.0 — 2026-10-31

### Security

- Added Cloudflare Turnstile to account creation, teacher-room applications and feedback, verified server-side with `TURNSTILE_SECRET`.
- Added shared D1-backed rate limiting for every mutating API endpoint, plus tighter per-action limits for signup, feedback and teacher requests.
- Capped signup/account creation at 5 per IP per day; feedback is limited to 3/hour and 10/day per user.
- Added read-only guards for anonymous/unverified accounts, a 7-day anonymous-account cleanup script, and a database unique index for one pending teacher-room request per user.
- Added a 30-day cooldown after a rejected teacher-room request and a 50-request global pending cap.
- Added request body size limits, field validation, duplicate-feedback rejection and a hidden feedback honeypot.
- Added `LOCKDOWN=1` to pause signup, teacher requests and feedback with a 503 response.
- Added a `*.pages.dev` → custom-domain redirect, with a safe placeholder guard until the canonical domain is configured.
- Added cache headers for public/static data and `no-store` defaults for authenticated API responses.
- Added `docs/security-hardening.md` with migration, secret, cleanup and dashboard instructions.

### Legal

- Added full Terms of Service and Privacy Policy pages at `/terms/` and `/privacy/`, available signed in or out and matching the five site themes.
- Added an explicit zero-tolerance clause: sharing lessons, live online lessons, recordings or account access can lead to a permanent ban with no course refund or credit.
- Documented fees and refunds, live-class rules, therapy limitations and confidentiality, intellectual property, liability, termination and Egyptian governing law.
- Documented the data Empirica collects, cookies and storage, processors, therapy and minors’ data, retention, security and user rights.
- Linked the policies from the auth screens, landing footer, Rights tab and the profile page.

### Mobile & tablet UI

- Added a floating mobile menu with page links, log in, and sign up (replaces the hidden desktop nav on phones and tablets).
- Rebuilt the landing story as readable cards on phones and short tablets instead of a pinned scroll section.
- Made the hero, path tabs, teacher tabs, scene strip, courses, steps, FAQ, and footer fit phone and iPad widths without sideways scrolling.
- Reworked course, booking, and auth dialogs into bottom sheets on phones and scrollable cards on short screens.
- Added safe-area support (notch and home indicator), 44px touch targets, 16px form fields to stop iOS zoom, and reduced-motion/paint work on mobile.
- Applied the same safe-area and dynamic-viewport fixes to the signed-in app shell and bottom navigation.
- The signed-in mobile bottom bar theme button now opens a floating appearance card with all five themes instead of toggling light/dark.

### Fixes

- The close (X) button on the login, signup, and reset-password screens now returns to the public home page instead of bouncing back to the sign-in screen.
- Courses can now be created on an unlimited room instead of failing with “Your plan allows up to null course(s).”
- Fixed light-theme contrast: muted text is darker, form controls no longer inherit faint label colours, and native dropdowns follow the selected light/dark appearance.
- Scoped Tailwind dark-mode utilities to the app’s selected theme instead of the operating-system preference.

### Courses

- Added course banner uploads with a 16:9 preview, stored with the course and shown on course cards.
- The course subject picker now follows the board catalogue: choose the exam board and level, then the subject name and syllabus code from the shared syllabus list instead of typing them.
- Exam sessions are now chosen from a dropdown menu generated around the current year.
- Course cards show the syllabus code and exam board alongside the subject and level.

### Live sessions

- Students now have a Live Sessions page showing classes scheduled by their teachers.
- Teachers get a Create class button on each scheduled session; once started, students see a Join class button.
- Added a green “Lesson time is now” badge during the scheduled slot and an amber countdown badge before it.
- Countdowns and session lists refresh when the browser tab is focused or reopened.
- Ending a live class marks the scheduled session as ended for students.

### Administration

- Admins can now create a course directly from Courses & Teachers, reusing the Teacher Room card (board, level, subject, exam session, price, banner) and choosing the owning teacher room.
- Added status filter chips to the Admin Center user list: All, Banned, Authorized, Unauthorized, Admin, Teacher, Therapist, and Student.
- Banned accounts are now permanently removed automatically 90 days after the ban.
- The suspension notice now shows the exact permanent-deletion date.
- Admins can permanently delete a banned account after typing its email to confirm. Teacher/therapist rooms and courses are kept but unlinked.

### Therapy

- Replaced open-slot booking with a request-based therapy flow.
- Clients now submit a request with their reason, goals, preferred times, and an optional contact note.
- Therapists review requests, confirm a date and duration, set a price, and add payment instructions.
- Clients mark a payment as sent; therapists confirm it before the session is finalised.
- The Google Meet link is created only after payment is confirmed and unlocks for the client 10 minutes before the session.
- Added therapist decline and client cancellation flows.
- Replaced the therapist Availability page with a Requests inbox; Upcoming Sessions now shows paid sessions only.
- Added automatic Google Meet link creation for therapy sessions via the Google Calendar API.
- Added encrypted storage of the Meet link and the backing Google Calendar event id.
- Added therapist controls to create, copy, or replace a session's Meet link from the Sessions page.
- Added Google Meet URL validation and clear errors when `TOKEN_ENC_KEY` or Google credentials are missing.
- Deleting an unbooked slot now removes its Google Calendar event.
- Clients still receive the join link only from 10 minutes before the session starts.

## 1.3.0 — 2026-10-31

### Live classroom

- Added teacher-approved waiting rooms. Students request access, see teacher presence, and cannot connect until a teacher accepts.
- Added teacher Accept/Decline controls in the Attendees drawer.
- Added direct-token bypass protection; a student cannot obtain a LiveKit token without an approved request.
- Added the single-speaker side room for microphone approval, keeping students hidden from one another while allowing the teacher to hear the approved student.
- Added hand raising, remote mute, microphone permission grant/revoke, screen sharing, camera/microphone controls, and end-class handling.
- Added device permission error messages and retry actions.
- Added the iPad RTMP/Ingress screen-share fallback with stream-key setup instructions.

### Administration

- Added a Courses & Teachers tab in the Admin Center.
- Added per-course and bulk course reassignment to teacher rooms.
- Added teacher usage counts and plan details in the existing admin drawer.

### Platform

- Added `live_join_requests` to the D1 schema.
- Moved the Resend API token out of the repository and into a Cloudflare secret.
- Updated `Permissions-Policy` so camera, microphone, display capture, autoplay, and fullscreen work in production.
- Split the LiveKit frontend code out of the main bundle with route-level lazy loading.
- Rewrote the project README with setup, architecture, and security guidance.

## 1.2.0

- Unified authentication window with sign-in, sign-up, magic links, and password reset.
- Resend announcements and subscriber preferences.
- Redesigned profile settings, avatar/banner uploads, data export, and account deletion.
- Course teacher avatar synchronization.
- Feedback portal with categories, target routing, upvotes, and status tracking.
- Theme toggle updates.
