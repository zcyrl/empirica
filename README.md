# Empirica — Learning & Growth Platform (v1.2.0)

> **Empirica** brings IGCSE and national-curriculum teachers together with private one-to-one online therapy into one calm, focused platform. Pick your teacher, follow clear self-paced courses, submit homework, and know exactly where you stand before exam day.

---

## 🌟 What's New in v1.2.0

### 1. Motion-Sleek Unified Auth Window
- **Frictionless In-Place Switch**: Seamlessly transition between **Sign In** and **Create Account** inside a single centered modal card with dark blurred ambient backdrops. No jarring window redirects or page reloads.
- **Show/Hide Password**: Integrated visibility toggle eye button.
- **Opt-in Newsletter & Tips Checkbox**: `[x] Email me new features and tips` natively connected to user preferences.
- **Magic Link Request**: "Email me a sign-in link instead" option.
- **Direct Route Aliasing**: `/login` and `/signup` render the unified authentication modal with proper mode presets.

### 2. Email Announcements & Feature Blasts via Resend API
- Integrated **Resend API** for high-deliverability transactional and marketing emails (`REDACTED_RESEND_KEY`).
- **Admin Broadcast Center**:
  - Live preview pane for email announcements.
  - Custom banner image selector with presets.
  - Descriptive rich announcement copy and call-to-action button links.
  - Real-time subscriber count indicator showing total opted-in students.
  - Batch / direct delivery pipeline with delivery logs and audit history.
- **User Subscription Control**: Students can toggle feature email preferences on sign up or anytime via Profile Settings.

### 3. Redesigned Profile Settings
- **Hero Profile Cover & Avatar**:
  - Customizable 1080p banner upload with real-time compression and remove button.
  - Overlapping circular avatar with hover upload overlay and initials fallback.
  - Identity details: Full Name, Role badge (`Admin`, `Teacher`, `Student`), Display Name, and "Member since" timestamp.
  - Quick stat counters: Enrolled Courses, Completed Lessons, and Day Streaks.
- **Structured Settings Cards**:
  - **Personal Information**: Inline editing for First Name, Last Name, and Display Name.
  - **Email Address**: Active & Verified status badge with privacy eye mask/unmask toggle (`maskEmail`).
  - **Password & Security**: Strong password updating with length validation and confirmation matching.
  - **Data Backup & Portability**: 1-click export of study history as JSON and CSV spreadsheets.
  - **Permanent Delete**: Self-serve permanent account deletion with password verification.
  - **Email Preferences**: Instant toggle switch for announcement and feature emails.

### 4. Course Owner Profile Picture (PFP) Sync
- **Course Catalog Banner**: Rounded teacher profile picture displayed on the course introduction banner with instructor name, title, and level badges.
- **Inside Enrollment View (`Manage Courses`)**: Active enrolled courses display the instructor's rounded pfp synced in real-time with their profile picture.
- **Dashboard Widget**: Continue Learning cards display the teacher's synced avatar.

### 5. Feedback & Community Direct Developer Pipeline
- **Dedicated Feedback Portal** matching the Paper Sync workflow:
  - Direct Developer Pipeline status banner with active pulsing green indicator (`Expect response within 24 hours`).
  - Target destination selector: Submit feedback to **The Website & Platform** or route directly to **A Specific Teacher**.
  - Categorization: *Feature Idea*, *Course & Syllabus*, *Bug Report*, *General Question*.
  - Star rating (1–5 stars) and detailed feedback text.
  - Community submissions board with category badges, recipient badges, timestamps, upvoting system, and status tags (`Under Review`, `Planned`, `In Progress`, `Completed`).
  - Clean empty state with glowing message bubble and 1-click submission trigger.

### 6. Theme Toggle Placement
- Styled theme toggle button with Sun / Moon icon aligned directly next to the brand logo in the top sidebar header, matching the Paper Sync design language.
- Opening landing page dynamic island updated with theme switcher beside the Empirica logo.

---

## 🛠️ Tech Stack & Architecture

- **Frontend**:
  - React 19 (SPA under `/app/`)
  - Vite 8 + Tailwind CSS 4
  - Zustand (state management for auth, theme, toasts)
  - Lucide React icons
  - Canvas 1080p image processing utilities
- **Backend**:
  - Cloudflare Pages Functions (`functions/api/[[route]].ts`)
  - Cloudflare D1 Database (`empirica` database: `d5478f66-4f65-488a-8998-ea7728bafec3`)
  - Cloudflare R2 Video Storage (`empirica-videos`)
  - PBKDF2 with SHA-256 password hashing & device-kick active session tracking
- **Email Delivery**:
  - Resend API (`POST https://api.resend.com/emails`)

---

## 🚀 Deployment

### Cloudflare Pages
Deploying the static landing page, compiled React SPA, and serverless Pages Functions:

```bash
# 1. Build the frontend and assemble dist/
npm run build

# 2. Deploy to Cloudflare Pages
CLOUDFLARE_API_TOKEN="<your_cloudflare_api_token>" npx wrangler pages deploy dist --project-name empirica
```

Live deployment URL: **[https://empirica.pages.dev](https://empirica.pages.dev)**

---

## 📄 License
Empirica platform and educational content are proprietary. All rights reserved.
