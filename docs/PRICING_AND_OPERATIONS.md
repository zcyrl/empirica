# Empirica — Complete Operations Cost, Student Capacity & Pricing Guide (A to Z)

> **Source of Truth:** Derived directly from Empirica's production codebase ([`functions/api/_room-plans.js`](../functions/api/_room-plans.js), [`functions/api/_money.ts`](../functions/api/_money.ts), [`docs/payments.md`](payments.md), [`docs/INGEST.md`](INGEST.md), and [`Empo AI/02-architecture/billing-cost-observability.md`](../Empo%20AI/02-architecture/billing-cost-observability.md)).  
> **Reference FX Rate:** `1 USD = 53.45 EGP` (configured in `_room-plans.js` & `platform_billing_config`).  
> **Target Worst-Case Markup:** `+15%` minimum above 100% worst-case paid cloud cost (rounded up to nearest `5 EGP`), producing **~42%–48% real net margin** at typical 65% attendance.

---

## Table of Contents

1. [How Student Counting & Capacity Tiers Work](#1-how-student-counting--capacity-tiers-work)
2. [Every Cost Driver Explained (Video, Live, Board, Storage, DB, Email, AI)](#2-every-cost-driver-explained)
3. [What Each Individual Student Costs (Per-Hour & Per-Month Unit Economics)](#3-what-each-individual-student-costs)
4. [Exact "Freely Free" Capacity ($0/Month Limits)](#4-exact-freely-free-capacity-0month-limits)
5. [Scaling Forecast: 10 to 5,000 Active Students](#5-scaling-forecast-10-to-5000-active-students)
6. [Complete Teacher Room Pricing Tables (All Modes & Cycles)](#6-complete-teacher-room-pricing-tables)
7. [Break-Even Analysis & The Fixed-Cost Cliff](#7-break-even-analysis--the-fixed-cost-cliff)
8. [All 4 Revenue Streams & Payment Gateways (InstaPay vs Paymob/Fawry)](#8-all-4-revenue-streams--payment-gateways)
9. [Empo AI Cost & Pricing Model](#9-empo-ai-cost--pricing-model)
10. [Operational Guardrails & Launch Checklist](#10-operational-guardrails--launch-checklist)

---

## 1. How Student Counting & Capacity Tiers Work

Understanding **how students are counted** is critical because different parts of Empirica count students differently:

### 1.1 The 3 Ways Students Are Counted

| Count Type                               | Definition                                                                                                | Where It Applies                                          | Why It Matters for Cost                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **1. Enrolled Students (Room Tier Cap)** | Distinct students enrolled across a teacher's courses.                                                    | Teacher Room Plans (`free`, `s15`, `s60`, `s200`, `s500`) | Sets the **hard ceiling** for worst-case cost budgeting and tier selection.                                          |
| **2. Live Concurrent Participants**      | `Students in room + 1 Teacher` (+1 hidden side-room connection when a student is unmuted to speak).       | LiveKit Cloud (Live Classes); Cloudflare Realtime SFU (Board Voice) | LiveKit: **participant-minutes** (`(Students + 1) × Minutes`) AND **downstream GB**. Board voice (Cloudflare): **egress GB only** (`Students × Bitrate × Hours`), first **1,000 GB/month free**. |
| **3. Active Monthly Students**           | Students who log in, watch recorded videos, submit homework/proofs, or receive emails in a 30-day window. | Cloudflare D1, R2, Pages Functions, Resend Email, Empo AI | Drives email volume, R2 video reads (Class B), D1 queries, and AI token spend.                                       |

### 1.2 Teacher Room Student Capacity Tiers

| Tier Key | Student Range | Max Enrolled Students | Target Teacher Profile |
| --- | --- | --- | --- |
| `free` | `1–10` | **10** | 7-day trial room (unused days roll over on upgrade) |
| `s15` | `1–15` | **15** | Private IGCSE tutor / small group |
| `s60` | `16–60` | **60** | Growing teacher / revision cohort |
| `s200` | `61–200` | **200** | Established IGCSE teacher / multi-group streams |
| `s500` | `201–500` | **500** | Large academy / flagship national & IGCSE cohorts |

### 1.3 How the Blind Classroom & Waiting Room Protect Your Bill
- **Waiting Room (`live_join_requests`):** Students do **not** receive a LiveKit token when they open the page. A token is issued **only after** the teacher is connected and accepts them — eliminating idle pre-class LiveKit billing.
- **Hidden Subscribe-Only Students:** Students join with `hidden: true` (no camera/mic upstream). Only **1 stream** (the teacher's video/screen) is fanned out downstream to students.
- **Single-Speaker Side Room:** When a teacher approves 1 student to speak, only that 1 student + teacher join a tiny audio-only side room (`2 × audio mins`). Other students never connect to it.
- **15-Minute Idle Auto-Stop & Duration Caps:** Free trial sessions cap at **45 min**, paid live sessions cap at **60 min**, and board sessions auto-hibernate via Durable Object hibernation (`$0` while idle).

---

## 2. Every Cost Driver Explained

Every cloud bill in Empirica comes from **8 components**. Here are the exact published provider unit rates and formulas:

### 2.1 Live Video Classes (LiveKit Cloud)
LiveKit charges **two separate meters** on every live class:
1. **Participant-Minutes:** `(Number of Students + 1 Teacher) × Session Minutes × $0.0005`
2. **Downstream Video Bandwidth (GB):** `Number of Students × (Video Mbps × 3600 ÷ 8 ÷ 1024) × Session Hours × $0.12`

| Quality Cap       | Plan Availability         | Max Bitrate Used in Model        | Data per Student per Hour | LiveKit Cost per Student per Hour (Paid Rate)               |
| ----------------- | ------------------------- | -------------------------------- | ------------------------- | ----------------------------------------------------------- |
| **720p HD**       | Free Trial & 1-Month Plan | `0.85 Mbps` (capped at 900 kbps) | **`0.3735 GB / hr`**      | `$0.0448` (GB) + `$0.0300` (60m) = **`$0.0748` (4.00 EGP)** |
| **1080p Full HD** | 3-Month & 1-Year IGCSE    | `1.35 Mbps` (capped at 1.6 Mbps) | **`0.5933 GB / hr`**      | `$0.0712` (GB) + `$0.0300` (60m) = **`$0.1012` (5.41 EGP)** |
|                   |                           |                                  |                           |                                                             |

- **LiveKit Free Tier ("Build"):** `$0/mo` — **5,000 participant-mins** + **50 GB/mo** (hard-capped).
- **LiveKit Production ("Ship"):** **`$50/mo` (2,673 EGP)** — includes **150,000 participant-mins** + **250 GB/mo**. Overages: `$0.0005/min` and `$0.12/GB`.

> **Key Takeaway:** **Live video is by far your #1 cost driver** — roughly **350× more expensive per student-hour** than recorded R2 video playback!

---

### 2.2 Recorded Lesson Videos (Cloudflare R2 + AES-128 HLS)
Recorded lessons are encoded via `tools/encode.fish` into **6-second `.ts` chunks** encrypted with AES-128 and stored in Cloudflare R2 (`empirica-videos`).

| Video Quality | Bitrate | File Size per 1-Hour Lesson | Monthly Storage Cost per 1-Hr Lesson | Upload Cost (Class A, 600 chunks) | Playback Cost per Student-Hour Watched (Class B, 600 GETs) | Egress Bandwidth Fee |
| --- | --- | --- | --- | --- | --- | --- |
| **720p HD** | `900 kbps` | **`0.3955 GB`** (~405 MB) | **`$0.0059 / mo`** (0.32 EGP) | `$0.0027` (one-time) | **`$0.000216`** (0.012 EGP) | **`$0.00` (FREE!)** |
| **1080p Full HD** | `1,600 kbps` | **`0.7031 GB`** (~720 MB) | **`$0.0106 / mo`** (0.56 EGP) | `$0.0027` (one-time) | **`$0.000216`** (0.012 EGP) | **`$0.00` (FREE!)** |

- **R2 Free Allowance (every month):** **10 GB storage** (`~25.3 hours` of 720p video OR `~14.2 hours` of 1080p video) + **1,000,000 Class A writes** + **10,000,000 Class B reads** (`16,666 hours` of student playback/month) + **$0 egress** = **`$0.00`**.
- **R2 Paid Rates (above free allowance):** `$0.015 / GB-month` storage, `$4.50 / 1M` Class A writes, `$0.36 / 1M` Class B reads, **`$0.00` egress forever**.
- **YouTube Unlisted / External Video:** **`$0.00`** to Empirica (zero R2 storage or reads).

---

### 2.3 Interactive Writing Board (`board-worker` Durable Objects + Cloudflare Realtime Voice)
Board sessions have **two separate cost pieces**:
1. **Canvas Sync (Cloudflare Durable Objects — `BoardRoom`):**
   - Uses WebSocket Hibernation (`$0` when no stroke is being drawn).
   - Formula per session: `((2,000 + 30 × Students) × $0.15 / 1M) + ((200 + 2 × Students) × $12.50 / 1M) + $0.0015`.
   - Cost for a **60-student, 1-hour board session**: **`~$0.006` (0.32 EGP)** — practically free!
   - Voice/camera signalling adds ~3–6 Durable Object requests per student per hour (no D1 writes).
2. **Board Voice / Camera (Cloudflare Realtime SFU, since 2026-12-14):**
   - Billed **only on egress** from Cloudflare to browsers: **`$0.05/GB`**, with the **first 1,000 GB/month free** (account-wide, shared with Cloudflare TURN). Ingress is free; no per-minute charge.
   - Caps enforced by the board client: Opus mono **≤ 32 kbps**, teacher camera **≤ 720p / 24 fps / 900 kbps**, student camera **≤ 360p / 20 fps / 300 kbps**. Measured on the real SFU: teacher mic ≈ 25 kbps, teacher camera ≈ 450 kbps at 540p.
   - Per **student-hour** (worst case at the caps, incl. ~50% RTP/UDP overhead on audio):
     - **Voice only** (1-Month plan): `~50 kbps` → **`0.0225 GB`** → **`$0.0011`** (0.06 EGP) beyond the free tier.
     - **Voice + teacher camera** (3-Month / 1-Year plans): `~0.0225 + 0.42 GB` → **`0.4425 GB`** → **`$0.0221`** (1.18 EGP) beyond the free tier.
     - An unmuted student only adds egress to the **teacher**: `+0.0225 GB/h` (voice) or `+0.16 GB/h` (voice + camera) **per class-hour**, not per student.
   - **Free hours per month inside the 1,000 GB free tier** (teacher talking to every student for the whole hour):

     | Students in the board | Voice only: GB per class-hour | **Free class-hours / month** | Voice + teacher cam: GB per class-hour | **Free class-hours / month** |
     | --- | --- | --- | --- | --- |
     | 1 | 0.0225 | **44,444** | 0.4425 | **2,260** |
     | 2 | 0.045 | **22,222** | 0.885 | **1,130** |
     | 3 | 0.0675 | **14,815** | 1.3275 | **753** |
     | 4 | 0.09 | **11,111** | 1.77 | **565** |
     | 5 | 0.1125 | **8,889** | 2.2125 | **452** |

     For comparison, LiveKit's free 5,000 participant-minutes covered only **~13 class-hours/month** for 5 students + teacher, platform-wide.
   - Rule of thumb: **voice is effectively free at any realistic scale**; only the teacher camera uses meaningful bandwidth (~0.44 GB per student-hour). 1,000 GB ≈ **2,260 student-hours of voice + camera** per month before the first cent.
   - LiveKit stays configured as an instant fallback (`BOARD_MEDIA_PROVIDER=livekit`); when it serves the board the old LiveKit costs apply (`$0.0324–$0.0350/student-hr`).

> **Pricing (2026-12-14):** `_room-plans.js` now costs board voice/camera on Cloudflare Realtime egress, and plan prices were re-set from it (with floors). See §6.

---

### 2.4 Database (Cloudflare D1) & Payment Proof Screenshots
- **Free Tier:** **500 MB per database** (5 GB is the total across all databases on the account), **5M row reads/day** (~150M/mo), **100k row writes/day** (~3M/mo).
- **Workers Paid (`$5/mo`):** **5 GB included** (`$0.75/GB` extra), **25B reads/mo**, **50M writes/mo**.
- **Watch out for `payment_proofs`:** InstaPay screenshots are resized in the browser to `≤ 1.5 MB` (typically `150–350 KB` compressed JPEG/WebP) and stored in D1 for **12 months** before `jobs-worker` auto-purges them.
  - At `250 KB` average per screenshot, **1,000 payment proofs = ~250 MB** (`50%` of the free 500 MB database).
  - **Capacity:** about **1,500 active payment proofs** plus users, courses, lessons, and ledger rows. The admin Cashflow page shows how full the database is; plan the move to Workers Paid (or R2 for proofs) at 80%.
- `jobs-worker` also removes expired sessions, sign-in links, codes and old rate-limit rows every day.

#### Homework files, notes and boards (Durable Object storage)
- **Free Tier:** **5 GB for the whole account**, no payment card needed. Boards, the notes Library and homework files share it. (R2 has 10 GB free but needs a payment method on the account.)
- **Homework limits:** 10 MB per file, 10 files and 25 MB per submission, 500 MB per teacher, 2 GB for the platform (`HOMEWORK_LIMITS` in `functions/api/_homework-rules.js`). Photos are shrunk in the browser, typically to 0.3–0.8 MB, so 2 GB holds roughly **2,500–6,500 photo pages**.
- Deleting a homework erases its files at once and frees the space.

---

### 2.5 API Hosting, Cron Jobs & Anti-Bot (Cloudflare Pages, Workers, Turnstile)
- **Cloudflare Pages (Static SPA):** Unlimited bandwidth & requests (**`$0`**).
- **Pages Functions (`/api/*`) + `jobs-worker`:** Free up to **100,000 requests/day (~3M/mo)**. Workers Paid (**`$5/mo` = 267 EGP**) unlocks **10M requests/mo** + full Durable Objects & D1 production limits.
- **Cloudflare Turnstile (Human Gate):** **`$0`** unlimited.

---

### 2.6 Transactional & Reminder Emails (Resend)
Each active student triggers roughly **3–5 emails/month**:
- Signup / login verification code (1)
- Installment payment reminders (`due_3d`, `due_0d`, `overdue_7d`, `overdue_13d`, `locked`) + confirmation receipt (2–3)
- Teacher/admin announcements (1)

| Resend Tier | Monthly Cost | Included Emails | Max Active Students Supported (~4 emails/student/mo) |
| --- | --- | --- | --- |
| **Free** | **`$0`** | 3,000 / mo (100 / day) | **~750 active students** (max ~25–30 new signups/day) |
| **Pro** | **`$20 / mo` (1,069 EGP)** | 50,000 / mo (no daily cap) | **~12,500 active students** |
| **Scale** | **`$90 / mo` (4,811 EGP)** | 100,000 / mo | **~25,000 active students** |

---

### 2.7 Domain & Google Meet (Therapy)
- **Custom Domain (`.com` / `.app`):** `~$12–$15 / year` (**`~$1.25 / mo` ≈ 67 EGP/mo**). Required before public launch so Resend can verify SPF/DKIM/DMARC and email all students (not just the owner).
- **Google Calendar / Meet API (Therapy):** **`$0 / mo`** via standard Google OAuth refresh token (`calendar.events` scope).

---

## 3. What Each Individual Student Costs

Here is the exact **marginal cost of 1 student** performing each action on paid cloud rates:

| Student Activity | Cloud Resource Consumed | Exact Cost (USD) | Exact Cost (EGP) |
| --- | --- | --- | --- |
| **Attend 1 hour of 720p Live Class** | 60 LiveKit mins + 0.3735 GB down | **`$0.0748`** | **4.00 EGP** |
| **Attend 1 hour of 1080p Live Class** | 60 LiveKit mins + 0.5933 GB down | **`$0.1012`** | **5.41 EGP** |
| **Attend 1 hour of Board + Voice** | 0.0225 GB Cloudflare Realtime egress + DO (first 1,000 GB/mo free) | **`$0.0012`** (`$0` inside free tier) | **0.06 EGP** |
| **Attend 1 hour of Board + Voice & Teacher Cam** | 0.4425 GB Cloudflare Realtime egress + DO (first 1,000 GB/mo free) | **`$0.0222`** (`$0` inside free tier) | **1.19 EGP** |
| *(LiveKit fallback)* Board + Voice / + Cam | 60 LiveKit mins + 0.02–0.04 GB + DO | `$0.0324` / `$0.0350` | 1.73 / 1.87 EGP |
| **Attend 1 hour of Silent Board (DO only)** | ~30 DO reqs + ~2 GB-s | **`$0.0001`** | **0.005 EGP** |
| **Watch 1 hour of Recorded R2 Video** | 600 HLS GETs + `$0` egress | **`$0.00022`** | **0.012 EGP** |
| **Store 1 hour of 720p Video on R2 (per mo)** | 0.3955 GB-month | **`$0.0059`** | **0.32 EGP** |
| **1 Month of LMS-Only Student** (8 hrs R2 watch, 4 emails, 250 API reqs, proofs) | R2 reads + D1 + Resend share | **`$0.003–$0.028`** | **0.20 – 1.50 EGP** |
| **1 Month of Native Live Student (Realistic 65%)** (5 live 720p hrs + 8 board hrs + 8 R2 hrs) | LiveKit (live) + Cloudflare Realtime (board) + R2 + DO + Resend | **`$0.39`** | **~21 EGP** |
| **1 Month of Native Live Student (Worst-Case 100%)** (8 live 720p hrs + 16 board hrs + 8 R2 hrs) | LiveKit (live) + Cloudflare Realtime (board) + R2 + DO + Resend | **`$0.62`** | **~33 EGP** |
| **1 Month of Empo AI Free Student** (150–450 msgs on Flash-Lite) | Gemini API tokens | **`$0.06–$0.18`** | **3 – 10 EGP** |
| **1 Month of Empo AI Plus Student** (600 msgs on Flash) | Gemini API tokens | **`$1.44`** | **~77 EGP** |

---

## 4. Exact "Freely Free" Capacity ($0/Month Limits)

How many students can run on Empirica for **$0.00/month** before any paid plan is required?

| Deployment Scenario | What Works for $0/mo | First Bottleneck Hit | Exact Free Capacity |
| --- | --- | --- | --- |
| **A. LMS + External Zoom/Meet + YouTube/Unlisted** | Courses, homework, student IDs, InstaPay payments, silent board, therapy Meet links | **Resend Free** (3,000 emails/mo, 100/day) | **750 – 1,000 active students/mo** |
| **B. LMS + External Zoom/Meet + Encrypted R2 Video** | Everything in A + AES-128 HLS watermarked lessons on R2 | **R2 Free Storage** (10 GB) & **Resend** (3k emails/mo) | **~750 active students** watching up to **16,666 hrs/mo** across **25.3 hrs** of 720p recorded lessons |
| **C. Native Live Classes (LiveKit Build Free)** | Built-in blind classroom + waiting room | **LiveKit Build** (5,000 participant-mins/mo hits *before* 50 GB) | **10 trial classes/mo platform-wide** (10 students + 1 teacher × 45m = 495 mins/class) → **5 Free-Trial teachers/mo** OR **1 teacher with 9 students** (8 × 60m classes) |
| **C2. Board Sessions with Voice/Camera (Cloudflare Realtime)** | Live board + teacher voice/camera + unmuted students, waiting room, blind classroom | **Realtime free egress** (1,000 GB/mo, shared with TURN) | **~44,000 student-hours of voice** or **~2,260 student-hours of voice + teacher camera** per month (e.g. 5 students: ~8,900 voice class-hours or ~450 camera class-hours) |
| **D. Therapy Portal Only** | Booking requests, payment tracking, auto Google Meet links | **Resend Free** (3,000 emails/mo) | **~1,000 therapy bookings/mo** |

> **Important Note on `onboarding@resend.dev`:** Until you buy a custom domain (`~$12/yr`) and verify it in Resend, Resend only delivers emails to your own owner email. So **real-world free operation with external students starts at `~$1.25/mo` (~67 EGP/mo) for the domain**.

---

## 5. Scaling Forecast: 10 to 5,000 Active Students

Assumptions per active student per month (realistic 65% usage):
- **Recorded R2 Playback:** 8 hours/mo (`4,800` Class B GETs/student)
- **R2 Video Library:** `~0.12 GB` per active student (min `5 GB`)
- **Emails:** 4 emails/student/mo
- **API Requests:** 250 requests/student/mo
- **Native Live Profile (Column B):** 5 hours 720p live on LiveKit + 8 hours board voice on Cloudflare Realtime per student/mo (+5% teacher minutes)

| Total Active Students | Mode A: External Zoom/Meet + R2 + Board (Total Cost) | Mode A Cost / Student | Mode B: Native Empirica Live + Board Voice (Total Cost) | Mode B Cost / Student | LiveKit Mins / GB (live video only) | Board Voice Egress (Cloudflare) | Upgrades Triggered |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **10** | **`$0.00`** (0 EGP) | **0.0 EGP** | **`$0.00`** (0 EGP) | 0.0 EGP | 3,150m / 19 GB | 2 GB (free) | LiveKit Build (free) still enough |
| **50** | **`$1.25`** (67 EGP) | **1.3 EGP** | **`$51.25`** (2,739 EGP) | 54.8 EGP | 15,750m / 93 GB | 9 GB (free) | Domain (`$1.25`) + LiveKit Ship (`$50`) |
| **100** | **`$1.28`** (68 EGP) | **0.7 EGP** | **`$56.28`** (3,008 EGP) | 30.1 EGP | 31,500m / 187 GB | 18 GB (free) | +Workers Paid (`$5`), R2 >10 GB |
| **250** | **`$1.55`** (83 EGP) | **0.3 EGP** | **`$82.58`** (4,414 EGP) | 17.7 EGP | 78,750m / 467 GB | 45 GB (free) | LiveKit GB overage starts |
| **500** | **`$2.00`** (107 EGP) | **0.2 EGP** | **`$142.81`** (7,633 EGP) | 15.3 EGP | 157,500m / 934 GB | 90 GB (free) | LiveKit minute overage starts |
| **1,000** | **`$27.90`** (1,491 EGP) | **1.5 EGP** | **`$354.52`** (18,949 EGP) | 18.9 EGP | 315,000m / 1,868 GB | 180 GB (free) | +Resend Pro (`$20`) |
| **2,500** | **`$31.32`** (1,674 EGP) | **0.7 EGP** | **`$930.37`** (49,728 EGP) | 19.9 EGP | 787,500m / 4,669 GB | 450 GB (free) | Board voice still inside the free 1,000 GB |
| **5,000** | **`$40.14`** (2,145 EGP) | **0.4 EGP** | **`$1,893.25`** (101,194 EGP) | 20.2 EGP | 1.57M m / 9,338 GB | 900 GB (free) | Consider LiveKit Scale / self-host |

> **Scale Insight:** Board voice no longer adds LiveKit minutes, so Native mode costs about **half** what it did (5,000 students: ~`$1,893/mo` vs `$3,248/mo` before). Board voice for 5,000 students (~900 GB/month) still fits inside Cloudflare's free 1,000 GB.

---

## 6. Complete Teacher Room Pricing Tables

Prices come from `functions/api/_room-plans.js` (this section is generated from it). Rule since 2026-12-14:
**price = max(worst-case cost + 15%, floor, monthly ≥ 3-month per-month price + 10%)**, rounded up to 5 EGP.
- *Worst-case cost* = 100% of the tier's maximum students in every allowed live and board session for the full 60 minutes, at paid rates (LiveKit for live video; Cloudflare Realtime egress for board voice/camera, ignoring its 1,000 GB free tier).
- *Floor* = 60% of the pre-2026-12-14 price (`PRICE_FLOORS_EGP`), so cheap tiers still cover fixed costs (domain, Workers Paid, LiveKit base, support).
- *Monthly premium*: a 1-month plan always costs at least 10% more per month than the 3-month plan, so longer plans always save money.
- Margin columns: profit as a share of price at 100% worst-case attendance, and at a realistic 65% (live and board usage × 0.65).

### 6.1 Empirica Native Mode (LiveKit Video + Cloudflare Realtime Board Voice + R2 HLS)

| Tier | Cycle | Quotas (Courses / Lessons / R2 / Live / Board) | Worst-Case Cost (USD) | Worst-Case Cost (EGP) | **Price (EGP)** | Price / Student / Mo | Margin (100% / 65% Attend.) | Was |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Free Trial** (1–10) | 7 Days | 1 / 5 / 2 GB / 2 live (45m) / 5 board | $0.00 | 0 | **0 EGP** | 0 EGP | Acquisition | 0 |
| **`s15` (1–15)** | 1 Month (720p) | 4 / 30 / 15 GB / 8 live / 16 board | $10.34 | 553 | **810 EGP** | 54 EGP | 31.8% / **53.9%** | 1,130 |
|  | 3 Months (1080p) | 8 / 80 / 35 GB / 14 live / 32 board | $35.80 | 1,914 | **2,205 EGP** | 49 EGP | 13.2% / **41.0%** | 2,625 |
|  | 1 Year IGCSE (8m, 1080p) | 15 / 200 / 80 GB / 34 live / 76 board | $92.36 | 4,937 | **5,680 EGP** | 47 EGP | 13.1% / **39.0%** | 6,685 |
| **`s60` (16–60)** | 1 Month (720p) | 6 / 40 / 35 GB / 8 live / 16 board | $38.75 | 2,071 | **3,030 EGP** | 51 EGP | 31.6% / **54.7%** | 4,255 |
|  | 3 Months (1080p) | 12 / 100 / 80 GB / 14 live / 32 board | $134.30 | 7,178 | **8,260 EGP** | 46 EGP | 13.1% / **42.2%** | 9,820 |
|  | 1 Year IGCSE (8m, 1080p) | 20 / 260 / 180 GB / 34 live / 76 board | $336.95 | 18,010 | **20,715 EGP** | 43 EGP | 13.1% / **41.0%** | 24,430 |
| **`s200` (61–200)** | 1 Month (720p) | 8 / 50 / 70 GB / 8 live / 16 board | $126.40 | 6,756 | **9,865 EGP** | 49 EGP | 31.5% / **55.0%** | 13,945 |
|  | 3 Months (1080p) | 16 / 140 / 160 GB / 14 live / 32 board | $437.47 | 23,383 | **26,895 EGP** | 45 EGP | 13.1% / **42.7%** | 32,005 |
|  | 1 Year IGCSE (8m, 1080p) | 28 / 350 / 360 GB / 34 live / 76 board | $1,080.87 | 57,773 | **66,440 EGP** | 42 EGP | 13.0% / **42.0%** | 78,580 |
| **`s500` (201–500)** | 1 Month (720p) | 12 / 80 / 140 GB / 8 live / 16 board | $314.11 | 16,789 | **24,490 EGP** | 49 EGP | 31.4% / **55.0%** | 34,705 |
|  | 3 Months (1080p) | 24 / 200 / 320 GB / 14 live / 32 board | $1,086.47 | 58,072 | **66,785 EGP** | 45 EGP | 13.0% / **42.8%** | 79,500 |
|  | 1 Year IGCSE (8m, 1080p) | 40 / 500 / 700 GB / 34 live / 76 board | $2,669.06 | 142,661 | **164,065 EGP** | 41 EGP | 13.0% / **42.3%** | 194,260 |

### 6.2 External Conference Mode (Zoom/Meet for video + Empirica Board with Cloudflare Realtime voice)

| Tier | 1 Month (EGP) | 3 Months (EGP) | 1 Year IGCSE (EGP) | Monthly Worst-Case Cost | Cost Breakdown (Monthly) | Was (1M / 3M / 1Y) |
| --- | --- | --- | --- | --- | --- | --- |
| **`s15` (1–15)** | **340 EGP** | **870 EGP** | **2,445 EGP** | `$1.12` (60 EGP) | Board Realtime + DO `$0.36` + R2 `$0.39` + Ops `$0.37` | 560 / 1,295 / 3,450 |
| **`s60` (16–60)** | **1,225 EGP** | **3,005 EGP** | **7,965 EGP** | `$2.59` (138 EGP) | Board Realtime + DO `$1.20` + R2 `$0.95` + Ops `$0.44` | 2,035 / 4,570 / 11,675 |
| **`s200` (61–200)** | **3,945 EGP** | **9,450 EGP** | **24,080 EGP** | `$6.44` (344 EGP) | Board Realtime + DO `$3.78` + R2 `$2.01` + Ops `$0.65` | 6,575 / 14,565 / 36,225 |
| **`s500` (201–500)** | **9,780 EGP** | **23,220 EGP** | **58,260 EGP** | `$14.57` (779 EGP) | Board Realtime + DO `$9.32` + R2 `$4.15` + Ops `$1.10` | 16,295 / 35,935 / 88,460 |

External monthly prices sit on the floor: without LiveKit video their worst-case cost is only a few dollars, so cost + 15% alone would be 70–900 EGP. External 3-month and 1-year plans include the board camera, whose worst case (teacher 720p camera to every student, every session) is what sets their price.

### 6.3 "Silent Board" mode is no longer needed

The old recommendation to turn board audio off for Zoom/Meet teachers existed because LiveKit board audio was 92–98% of External-mode cost. On Cloudflare Realtime, board **voice** costs about `$0.0011` per student-hour beyond the free 1,000 GB, so leaving it on costs almost nothing. Only the board **camera** uses meaningful bandwidth.

---

## 7. Break-Even Analysis & The Fixed-Cost Cliff

Board voice no longer uses LiveKit, so the only reason to pay for **LiveKit Ship (`$50`)** is live *video* classes. Production fixed cost: **LiveKit Ship `$50` + Workers Paid `$5` + Domain `$1.25` = `$56.25/mo` ≈ `3,007 EGP/mo`**. Ship includes 150,000 participant-minutes + 250 GB; board voice rides on Cloudflare's free 1,000 GB.

Worst case per `s15` Empirica teacher (1 Month plan, 100% attendance): 7,680 LiveKit minutes + 44.8 GB live video, 5.8 GB board voice (Cloudflare, free tier), plus R2 + ops `$0.79`.

| Paying `s15` Empirica Teachers (810 EGP/mo) | Monthly Revenue | Total Infra Cost | Net Profit | Net Margin |
| --- | --- | --- | --- | --- |
| 1 Teacher | 810 EGP | 3,049 EGP | **-2,239 EGP** | -276.4% |
| 2 Teachers | 1,620 EGP | 3,091 EGP | **-1,471 EGP** | -90.8% |
| 3 Teachers | 2,430 EGP | 3,133 EGP | **-703 EGP** | -28.9% |
| **4 Teachers (Break-Even)** | 3,240 EGP | 3,176 EGP | **+64 EGP** | 2.0% |
| 5 Teachers | 4,050 EGP | 3,218 EGP | **+832 EGP** | 20.5% |
| 6 Teachers | 4,860 EGP | 3,382 EGP | **+1,478 EGP** | 30.4% |
| 8 Teachers | 6,480 EGP | 4,041 EGP | **+2,439 EGP** | 37.6% |
| 10 Teachers | 8,100 EGP | 4,701 EGP | **+3,399 EGP** | 42.0% |

> **One `s60` Empirica teacher alone** (`3,030 EGP/mo`, worst case inside the Ship bundle): -52 EGP/month, roughly break-even by itself.
> **Without live video classes** (board + LMS only, no LiveKit Ship), the fixed floor is just `$6.25/mo` (~334 EGP): one `s15` teacher already nets +434 EGP/month.

### Sample 10-Teacher Mixed Portfolio (~450 Enrolled Students)
Mix: `4× s15 Empirica` + `3× s60 Empirica` + `2× s60 External` + `1× s200 Empirica`, all on 1 Month plans (**Revenue: `24,645 EGP/mo`**)

| Attendance Scenario | Total Monthly Cost (incl. Ship, Overages, Realtime, R2, Workers, Resend Pro, Domain) | Net Monthly Profit | Annualized Net Profit | Net Margin |
| --- | --- | --- | --- | --- |
| **100% Worst-Case** | 13,320 EGP (`$249.20`) | **+11,325 EGP** | +135,902 EGP/yr | **46.0%** |
| **65% Realistic IGCSE** | 8,630 EGP (`$161.46`) | **+16,015 EGP** | +192,181 EGP/yr | **65.0%** |

---

## 8. All 4 Revenue Streams & Payment Gateways

| Revenue Stream | Payer → Receiver | Current Payment Method | Empirica Fee / Price | Recommended Phase-2 Option |
| --- | --- | --- | --- | --- |
| **1. Teacher Room Plans** | Teacher → Empirica | Direct InstaPay (`EMP-XXXX-XXXX` + proof + admin confirm) | **0% gateway fee**; full Room Plan price | Add Paymob/Kashier for auto-renewal (+3.5% card fee buffer) |
| **2. Course Tuition** | Student → Teacher | Direct P2P InstaPay (1–3 equal/custom installments, 14d grace, auto-lock) | **0% Empirica commission** (teacher keeps 100%) | Optional Paymob/Fawry checkout (pass 3% gateway + 1–2% convenience fee to payer) |
| **3. Therapy Sessions** | Client → Therapist | Direct InstaPay / Manual → auto Google Meet link | Currently `0%` tracked in ledger | **10%–15% commission per confirmed session** OR **500–750 EGP/mo therapist seat** |
| **4. Empo AI** | Student / Teacher → Empirica | Phase 1: Manual InstaPay admin grant | Free (`0 EGP`) / Plus (`149 EGP/mo`) | Phase 2: Paymob / Fawry hosted checkout + webhooks |

### Egyptian Payment Gateway Fee Comparison

| Provider | Supported Methods | Typical Fee | Settlement | When to Use |
| --- | --- | --- | --- | --- |
| **InstaPay Direct (Built)** | All Egyptian banks & Meeza | **0%** | Instant | **Now (0–100 teachers):** Zero fees, zero chargebacks |
| **Paymob** | Visa/MC, Meeza, Mobile Wallets, Fawry | **~2.5%–2.9% + 2–3 EGP** | T+2 to T+5 | **Scaling / Empo AI B2C:** Automated card & wallet checkout |
| **Fawry Pay** | Cash kiosks + Fawry app | **~2.0%–3.0% + 3–5 EGP** | T+3 to T+7 | Unbanked students paying cash |
| **Kashier** | Cards, wallets, Meeza | **~2.5% + 2–3 EGP** | T+2 to T+3 | Fast-onboarding Paymob alternative |

---

## 9. Empo AI Cost & Pricing Model

Grounded study companion answering from each teacher's own lessons & homework (separate Python/FastAPI + Postgres/pgvector service, `~$20–$25/mo` fixed base):

| Plan | Daily / Monthly Limits | Model Routing | Est. Cost / Active Student / Mo | Recommended Price | Gross Margin |
| --- | --- | --- | --- | --- | --- |
| **Empo Free** | 15 msgs/day, 1 teacher, text-only, 7d history | Gemini 2.5 Flash-Lite (`$0.10/$0.40` per 1M) | **3–10 EGP** (`$0.06–$0.18`) | **0 EGP** | Funded by 5%–10% Plus conversion |
| **Empo Plus** | 300/day fair use, all enrolled teachers, 30 file/photo uploads/mo, 90d history | Flash-Lite (routing) + Flash (`$0.30/$2.50` per 1M) | **45–77 EGP** (avg 600 msgs/mo) | **149 EGP / mo** (or **999 EGP / IGCSE session**) | **~48%–70%** |
| **Teacher AI Bundle** | Pooled seats for all enrolled students in teacher's room | Same as Plus | **25–45 EGP / active student** | **+50 EGP / student / mo** (e.g. `+600 EGP` on `s15`, `+2,000 EGP` on `s60`) | **~50%–65%** |

---

## 10. Operational Guardrails & Launch Checklist

1. **FX Safety Buffer:** Cloud bills are in **USD**; subscriptions are in **EGP**. Audit `USD_TO_EGP` in `functions/api/_room-plans.js` and `platform_billing_config` every 30 days. If USD/EGP moves `> 5%`, update the rate immediately (or set a `+5%` buffer, e.g. `56.00`).
2. **Protect LiveKit Free Pool:** While on LiveKit Build (`5,000 mins/mo`), default Free Trial teachers to **External Mode (Zoom/Meet)** or cap concurrent Native LiveKit trials to **≤ 4 teachers/month**.
3. **Upgrade Triggers (Never Pay Early):**
   - **Buy Custom Domain (`~$12/yr`):** Unlocks Resend delivery to all inboxes. Until then signup works **without** the email code (it switches on automatically once `EMAIL_FROM` is a verified domain), and forgotten passwords are reset by the admin (Admin Center → Reset password).
   - **Upgrade Workers Paid (`$5/mo`):** At `> 80,000` API requests/day or `> 100` active students.
   - **Upgrade LiveKit Ship (`$50/mo`):** Only for live *video* classes (board voice is on Cloudflare Realtime): on your **1st paid `s60` Empirica teacher** or **4th paid `s15` Empirica teacher** (see §7).
   - **Upgrade Resend Pro (`$20/mo`):** At `> 2,500` emails/month (`~650–750` active students).
4. **Admin Cashflow Auditing (`/app/admin/money`):** Record every cloud invoice (`LiveKit`, `Cloudflare`, `Resend`, `Domain`) as an `expense` in the append-only ledger so real-time net profit is always visible alongside confirmed `plan_payment` revenue.
