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
| **2. Live Concurrent Participants**      | `Students in room + 1 Teacher` (+1 hidden side-room connection when a student is unmuted to speak).       | LiveKit Cloud (Live Classes & Board Voice)                | Billed by **participant-minutes** (`(Students + 1) × Minutes`) AND **downstream GB** (`Students × Bitrate × Hours`). |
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

### 2.3 Interactive Writing Board (`board-worker` Durable Objects + LiveKit Voice)
Board sessions have **two separate cost pieces**:
1. **Canvas Sync (Cloudflare Durable Objects — `BoardRoom`):**
   - Uses WebSocket Hibernation (`$0` when no stroke is being drawn).
   - Formula per session: `((2,000 + 30 × Students) × $0.15 / 1M) + ((200 + 2 × Students) × $12.50 / 1M) + $0.0015`.
   - Cost for a **60-student, 1-hour board session**: **`~$0.006` (0.32 EGP)** — practically free!
2. **Board Voice / Camera (LiveKit Audio/Cam):**
   - **Voice-only (1-Month plan, `45 kbps = 0.0198 GB/hr`):** `$0.0024` (GB) + `$0.0300` (60m) = **`$0.0324 / student-hr` (1.73 EGP)**.
   - **Voice + Cam (3-Month/1-Year plan, `95 kbps = 0.0417 GB/hr`):** `$0.0050` (GB) + `$0.0300` (60m) = **`$0.0350 / student-hr` (1.87 EGP)**.

> **Hidden Cost Alert:** Even in `external` (Zoom/Meet) mode, routing Board voice through LiveKit accounts for **92%–98% of the entire External Mode cost**! Turning off LiveKit audio on the board when a teacher is already on Zoom/Meet drops board cost by **99.5%**.

---

### 2.4 Database (Cloudflare D1) & Payment Proof Screenshots
- **Free Tier:** **5 GB storage**, **5M row reads/day** (~150M/mo), **100k row writes/day** (~3M/mo).
- **Workers Paid (`$5/mo`):** **5 GB included** (`$0.75/GB` extra), **25B reads/mo**, **50M writes/mo**.
- **Watch out for `payment_proofs`:** InstaPay screenshots are resized in the browser to `≤ 1.5 MB` (typically `150–350 KB` compressed JPEG/WebP) and stored in D1 for **12 months** before `jobs-worker` auto-purges them.
  - At `250 KB` average per screenshot, **1,000 payment proofs = ~250 MB** (`5%` of the free 5 GB D1 limit).
  - **Capacity:** D1's free 5 GB easily holds **~15,000–18,000 active payment proofs** plus all users, courses, lessons, and ledger rows.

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
| **Attend 1 hour of Board + Voice** | 60 LiveKit mins + 0.0198 GB + DO | **`$0.0324`** | **1.73 EGP** |
| **Attend 1 hour of Board + Voice & Cam** | 60 LiveKit mins + 0.0417 GB + DO | **`$0.0350`** | **1.87 EGP** |
| **Attend 1 hour of Silent Board (DO only)** | ~30 DO reqs + ~2 GB-s | **`$0.0001`** | **0.005 EGP** |
| **Watch 1 hour of Recorded R2 Video** | 600 HLS GETs + `$0` egress | **`$0.00022`** | **0.012 EGP** |
| **Store 1 hour of 720p Video on R2 (per mo)** | 0.3955 GB-month | **`$0.0059`** | **0.32 EGP** |
| **1 Month of LMS-Only Student** (8 hrs R2 watch, 4 emails, 250 API reqs, proofs) | R2 reads + D1 + Resend share | **`$0.003–$0.028`** | **0.20 – 1.50 EGP** |
| **1 Month of Native Live Student (Realistic 65%)** (5 live 720p hrs + 8 board hrs + 8 R2 hrs) | LiveKit + R2 + DO + Resend | **`$0.64`** | **~34 EGP** |
| **1 Month of Native Live Student (Worst-Case 100%)** (8 live 720p hrs + 16 board hrs + 8 R2 hrs) | LiveKit + R2 + DO + Resend | **`$1.12`** | **~60 EGP** |
| **1 Month of Empo AI Free Student** (150–450 msgs on Flash-Lite) | Gemini API tokens | **`$0.06–$0.18`** | **3 – 10 EGP** |
| **1 Month of Empo AI Plus Student** (600 msgs on Flash) | Gemini API tokens | **`$1.44`** | **~77 EGP** |

---

## 4. Exact "Freely Free" Capacity ($0/Month Limits)

How many students can run on Empirica for **$0.00/month** before any paid plan is required?

| Deployment Scenario | What Works for $0/mo | First Bottleneck Hit | Exact Free Capacity |
| --- | --- | --- | --- |
| **A. LMS + External Zoom/Meet + YouTube/Unlisted** | Courses, homework, student IDs, InstaPay payments, silent board, therapy Meet links | **Resend Free** (3,000 emails/mo, 100/day) | **750 – 1,000 active students/mo** |
| **B. LMS + External Zoom/Meet + Encrypted R2 Video** | Everything in A + AES-128 HLS watermarked lessons on R2 | **R2 Free Storage** (10 GB) & **Resend** (3k emails/mo) | **~750 active students** watching up to **16,666 hrs/mo** across **25.3 hrs** of 720p recorded lessons |
| **C. Native Live Classes (LiveKit Build Free)** | Built-in blind classroom + waiting room + board voice | **LiveKit Build** (5,000 participant-mins/mo hits *before* 50 GB) | **10 trial classes/mo platform-wide** (10 students + 1 teacher × 45m = 495 mins/class) → **5 Free-Trial teachers/mo** OR **1 teacher with 9 students** (8 × 60m classes) |
| **D. Therapy Portal Only** | Booking requests, payment tracking, auto Google Meet links | **Resend Free** (3,000 emails/mo) | **~1,000 therapy bookings/mo** |

> **Important Note on `onboarding@resend.dev`:** Until you buy a custom domain (`~$12/yr`) and verify it in Resend, Resend only delivers emails to your own owner email. So **real-world free operation with external students starts at `~$1.25/mo` (~67 EGP/mo) for the domain**.

---

## 5. Scaling Forecast: 10 to 5,000 Active Students

Assumptions per active student per month (realistic 65% usage):
- **Recorded R2 Playback:** 8 hours/mo (`4,800` Class B GETs/student)
- **R2 Video Library:** `~0.12 GB` per active student (min `5 GB`)
- **Emails:** 4 emails/student/mo
- **API Requests:** 250 requests/student/mo
- **Native Live Profile (Column B):** 5 hours 720p live + 8 hours board voice/student/mo (+5% teacher minutes)

| Total Active Students | Mode A: External Zoom/Meet + R2 + Silent Board (Total Cost) | Mode A Cost / Student | Mode B: Native Empirica Live + Board Voice (Total Cost) | Mode B Cost / Student | LiveKit Mins / GB (Mode B) | Emails / R2 Storage | Upgrades Triggered |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **10** | **`$0.00`** (0 EGP) | **0.0 EGP** | **`$50.00`** (2,673 EGP)* | 267.3 EGP | 8,190m / 20 GB | 40 / 5 GB | *LiveKit Ship if >5k mins |
| **50** | **`$1.25`** (67 EGP) | **1.3 EGP** | **`$51.25`** (2,739 EGP) | 54.8 EGP | 40,950m / 101 GB | 200 / 6 GB | Custom Domain (`$1.25`) |
| **100** | **`$1.28`** (68 EGP) | **0.7 EGP** | **`$56.28`** (3,008 EGP) | 30.1 EGP | 81,900m / 203 GB | 400 / 12 GB | +Workers Paid (`$5`), R2 >10 GB |
| **250** | **`$1.55`** (83 EGP) | **0.3 EGP** | **`$114.70`** (6,131 EGP) | 24.5 EGP | 204,750m / 506 GB | 1,000 / 30 GB | LiveKit Ship overages start |
| **500** | **`$2.00`** (107 EGP) | **0.2 EGP** | **`$278.30`** (14,875 EGP) | 29.8 EGP | 409,500m / 1,013 GB | 2,000 / 60 GB | Still inside Resend Free |
| **1,000** | **`$27.90`** (1,491 EGP) | **1.5 EGP** | **`$625.51`** (33,433 EGP) | 33.4 EGP | 819,000m / 2,026 GB | 4,000 / 120 GB | +Resend Pro (`$20`) |
| **2,500** | **`$31.32`** (1,674 EGP) | **0.7 EGP** | **`$1,607.83`** (85,939 EGP) | 34.4 EGP | 2.05M m / 5,065 GB | 10,000 / 300 GB | Pure linear LiveKit scaling |
| **5,000** | **`$40.14`** (2,145 EGP) | **0.4 EGP** | **`$3,248.17`** (173,615 EGP) | 34.7 EGP | 4.10M m / 10,129 GB | 20,000 / 600 GB | Consider LiveKit Scale / self-host |

> **Scale Insight:** At **5,000 students**, running Empirica in **External + R2 + Silent Board** mode costs only **2,145 EGP/month total** (`0.40 EGP/student`), whereas running full **Native LiveKit** costs **173,615 EGP/month** (`34.7 EGP/student` — fully covered by teacher room subscriptions priced at `49–75 EGP/student`).

---

## 6. Complete Teacher Room Pricing Tables

### 6.1 Empirica Native Mode (LiveKit Video + Board Voice + R2 HLS) — *Live in `_room-plans.js`*

| Tier | Cycle | Quotas (Courses / Lessons / R2 / Live / Board) | Worst-Case Cost (USD) | Worst-Case Cost (EGP) | **Price (EGP)** | Price / Student / Mo | Margin (100% / 65% Attend.) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Free Trial** (1–10) | 7 Days | 1 / 5 / 2 GB / 2 live (45m) / 5 board | $0.00 | 0 | **0 EGP** | 0 EGP | Acquisition |
| **`s15` (1–15)** | 1 Month (720p) | 4 / 30 / 15 GB / 8 live / 16 board | $18.31 | 979 | **1,130 EGP** | 75 EGP | 13.4% / **43%** |
| | 3 Months (1080p) | 8 / 80 / 35 GB / 14 live / 32 board | $42.69 | 2,282 | **2,625 EGP** | 58 EGP | 13.1% / **42%** |
| | 1 Year IGCSE (8m, 1080p) | 15 / 200 / 80 GB / 34 live / 76 board | $108.72 | 5,811 | **6,685 EGP** | 56 EGP | 13.1% / **41%** |
| **`s60` (16–60)** | 1 Month (720p) | 6 / 40 / 35 GB / 8 live / 16 board | $69.21 | 3,699 | **4,255 EGP** | 71 EGP | 13.1% / **43%** |
| | 3 Months (1080p) | 12 / 100 / 80 GB / 14 live / 32 board | $159.74 | 8,538 | **9,820 EGP** | 55 EGP | 13.1% / **43%** |
| | 1 Year IGCSE (8m, 1080p) | 20 / 260 / 180 GB / 34 live / 76 board | $397.38 | 21,240 | **24,430 EGP** | 51 EGP | 13.1% / **42%** |
| **`s200` (61–200)** | 1 Month (720p) | 8 / 50 / 70 GB / 8 live / 16 board | $226.86 | 12,126 | **13,945 EGP** | 70 EGP | 13.0% / **43%** |
| | 3 Months (1080p) | 16 / 140 / 160 GB / 14 live / 32 board | $520.64 | 27,828 | **32,005 EGP** | 53 EGP | 13.1% / **43%** |
| | 1 Year IGCSE (8m, 1080p) | 28 / 350 / 360 GB / 34 live / 76 board | $1,278.39 | 68,330 | **78,580 EGP** | 49 EGP | 13.0% / **42%** |
| **`s500` (201–500)** | 1 Month (720p) | 12 / 80 / 140 GB / 8 live / 16 board | $564.56 | 30,176 | **34,705 EGP** | 69 EGP | 13.0% / **43%** |
| | 3 Months (1080p) | 24 / 200 / 320 GB / 14 live / 32 board | $1,293.33 | 69,128 | **79,500 EGP** | 53 EGP | 13.0% / **43%** |
| | 1 Year IGCSE (8m, 1080p) | 40 / 500 / 700 GB / 34 live / 76 board | $3,160.35 | 168,921 | **194,260 EGP** | 49 EGP | 13.0% / **42%** |

### 6.2 External Conference Mode (Zoom/Meet + Board WITH LiveKit Audio) — *Live in `_room-plans.js`*

| Tier | 1 Month (EGP) | 3 Months (EGP) | 1 Year IGCSE (EGP) | Monthly Worst-Case Cost | Cost Breakdown (Monthly) |
| --- | --- | --- | --- | --- | --- |
| **`s15` (1–15)** | **560 EGP** | **1,295 EGP** | **3,450 EGP** | `$9.09` (486 EGP) | Board LiveKit `$8.33` + R2 `$0.39` + Ops `$0.37` |
| **`s60` (16–60)** | **2,035 EGP** | **4,570 EGP** | **11,675 EGP** | `$33.05` (1,767 EGP) | Board LiveKit `$31.66` + R2 `$0.95` + Ops `$0.44` |
| **`s200` (61–200)** | **6,575 EGP** | **14,565 EGP** | **36,225 EGP** | `$106.90` (5,714 EGP) | Board LiveKit `$104.24` + R2 `$2.01` + Ops `$0.65` |
| **`s500` (201–500)** | **16,295 EGP** | **35,935 EGP** | **88,460 EGP** | `$265.02` (14,165 EGP) | Board LiveKit `$259.77` + R2 `$4.15` + Ops `$1.10` |

### 6.3 Recommended Addition: "LMS + Silent Board" Mode (Zoom/Meet Audio + DO-Only Board)

When a teacher uses Zoom or Google Meet, they already have audio running there. Disabling LiveKit audio on the board cuts cost by **92%–98%**:

| Tier | Actual Monthly Infra Cost | Suggested Monthly Price | Suggested 3-Mo Price | Suggested 1-Yr IGCSE Price | **Gross Margin** |
| --- | --- | --- | --- | --- | --- |
| **`s15` (1–15)** | `$0.84` (**45 EGP**) | **350 EGP** | **900 EGP** | **2,200 EGP** | **87%** |
| **`s60` (16–60)** | `$1.49` (**80 EGP**) | **950 EGP** | **2,400 EGP** | **5,800 EGP** | **92%** |
| **`s200` (61–200)** | `$2.82` (**151 EGP**) | **2,500 EGP** | **6,500 EGP** | **15,500 EGP** | **94%** |
| **`s500` (201–500)** | `$5.55` (**297 EGP**) | **5,000 EGP** | **13,000 EGP** | **31,000 EGP** | **94%** |

---

## 7. Break-Even Analysis & The Fixed-Cost Cliff

Moving from Free Tier (`$0`) to Production Native Live (**LiveKit Ship `$50` + Workers Paid `$5` + Domain `$1.25` = `$56.25/mo` ≈ `3,007 EGP/mo`**) creates a one-time fixed-cost step. Because LiveKit Ship includes **150,000 mins + 250 GB/mo**, your profit climbs sharply once you cross 3 small teachers:

| Paying `s15` Empirica Teachers (1,130 EGP/mo) | Monthly Revenue | Total Infra Cost | Net Profit | Net Margin |
| --- | --- | --- | --- | --- |
| 1 Teacher | 1,130 EGP | 3,034 EGP | **-1,904 EGP** | -168.5% |
| 2 Teachers | 2,260 EGP | 3,074 EGP | **-814 EGP** | -36.0% |
| **3 Teachers (Break-Even)** | **3,390 EGP** | **3,115 EGP** | **+275 EGP** | **+8.1%** |
| 5 Teachers *(fits inside Ship bundle!)* | 5,650 EGP | 3,196 EGP | **+2,454 EGP** | **+43.4%** |
| 6 Teachers | 6,780 EGP | 3,541 EGP | **+3,239 EGP** | **+47.8%** |
| 10 Teachers | 11,300 EGP | 7,124 EGP | **+4,176 EGP** | **+37.0%** |

> **Shortcut to Break-Even:** Just **1 single `s60` Empirica teacher (`4,255 EGP/mo`)** puts you into profit on Day 1 (`+1,248 EGP` net above your entire `$56` fixed floor).

### Sample 10-Teacher Mixed Portfolio (~450 Enrolled Students)
Mix: `4× s15 Empirica` + `3× s60 Empirica` + `2× s60 External` + `1× s200 Empirica` (**Revenue: `35,300 EGP/mo`**)

| Attendance Scenario | Total Monthly Cost (incl. Ship, Overages, R2, Workers, Resend Pro, Domain) | Net Monthly Profit | Annualized Net Profit | Net Margin |
| --- | --- | --- | --- | --- |
| **100% Worst-Case** | 28,835 EGP (`$539.48`) | **+6,465 EGP** | +77,580 EGP/yr | **18.3%** |
| **65% Realistic IGCSE** | 18,356 EGP (`$343.43`) | **+16,944 EGP** | **+203,328 EGP/yr** | **48.0%** |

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
   - **Buy Custom Domain (`~$12/yr`):** Immediately before public student signups (unlocks Resend delivery to all inboxes).
   - **Upgrade Workers Paid (`$5/mo`):** At `> 80,000` API requests/day or `> 100` active students.
   - **Upgrade LiveKit Ship (`$50/mo`):** On your **1st paid `s60` Empirica teacher** or **3rd paid `s15` Empirica teacher**.
   - **Upgrade Resend Pro (`$20/mo`):** At `> 2,500` emails/month (`~650–750` active students).
4. **Admin Cashflow Auditing (`/app/admin/money`):** Record every cloud invoice (`LiveKit`, `Cloudflare`, `Resend`, `Domain`) as an `expense` in the append-only ledger so real-time net profit is always visible alongside confirmed `plan_payment` revenue.
