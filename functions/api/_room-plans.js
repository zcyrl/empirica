/**
 * Teacher Room subscription plans, 4 student-capacity gap ranges (up to 500
 * students), real Paid-Rate Cloud Infrastructure cost math (EGP + >=15% profit),
 * Free-Tier Pool constants for Admin Cashflow auditing, IGCSE session windows,
 * and trial-rollover / renewal expiry calculation.
 *
 * Pure JS (zero DOM/D1 dependencies) so Cloudflare Functions, Vite frontend types,
 * and Node unit tests share one single source of truth.
 */

export const DAY_MS = 24 * 60 * 60 * 1000

/** CBE mid-market USD -> EGP reference rate used to cost cloud infrastructure. */
export const USD_TO_EGP = 53.45

/** Target minimum profit margin applied on top of worst-case Paid-Rate infra cost. */
export const PROFIT_MARGIN = 0.15

/** Monthly is priced at least this much above the 3-month plan's per-month price. */
export const MONTHLY_PREMIUM = 0.1

/**
 * Verified published Cloud Provider Unit Rates (USD):
 * - Cloudflare R2 Standard: $0.015 / GB-month ($0.15 per 10 GB), $0 egress,
 *   plus Class A ($4.50 / 1M PUT/LIST) and Class B ($0.36 / 1M GET).
 * - LiveKit Cloud (Ship tier $50/mo base incl. 150k participant-mins + 250 GB;
 *   overages billed at $0.12 / GB WebRTC downstream + $0.0005 / participant-min).
 *   Live video classes only.
 * - Cloudflare Realtime SFU (board voice/camera since 2026-12-14): egress only,
 *   $0.05 / GB; first 1,000 GB/month free account-wide (shared with TURN), which
 *   worst-case pricing ignores.
 * - Cloudflare Durable Objects + Workers Paid ($5/mo base, DO hibernation skips
 *   idle duration; requests $0.15 / 1M, active duration $12.50 / 1M GB-s).
 */
export const INFRA_UNIT_RATES = {
  livekitPerMinUsd: 0.0005,
  livekitPerGbDownUsd: 0.12,
  livekitShipBaseMonthlyUsd: 50,
  realtimePerGbEgressUsd: 0.05,
  /** Board audio per student-hour at the client caps (Opus ≤ 32 kbps + RTP/UDP overhead). */
  boardVoiceGbPerStudentHour: 0.0225,
  /** Teacher camera per student-hour (≤ 720p / 900 kbps + overhead). */
  boardCameraGbPerStudentHour: 0.42,
  /** One unmuted student to the teacher, per class-hour: voice / voice + 360p camera. */
  boardSpeakerVoiceGbPerHour: 0.0225,
  boardSpeakerCameraGbPerHour: 0.16,
  r2StoragePerGbMonthUsd: 0.015,
  r2Per10GbMonthUsd: 0.15,
  r2ClassBPerMillionUsd: 0.36,
  r2ClassAPerMillionUsd: 4.5,
  doRequestPerMillionUsd: 0.15,
  doDurationPerMillionGbSUsd: 12.5,
  doSqliteAndStorageBasePerBoardUsd: 0.0015,
  workersPaidMonthlyUsd: 5,
}

/**
 * Free-tier vs Paid-tier provider monthly allowances used in Admin Cashflow
 * (`/admin/money`) to show whether current usage is absorbed inside free limits
 * or consuming paid plan quotas / overages.
 */
export const FREE_POOL_LIMITS = {
  livekitBuild: {
    key: 'build',
    label: 'LiveKit Build (Free Sandbox)',
    monthlyBaseUsd: 0,
    includedMinutes: 5_000,
    includedBandwidthGb: 50,
    hardCap: true,
    note: 'Free tier: first 5,000 participant-mins & 50 GB/month are $0 (hard-capped).',
  },
  livekitShip: {
    key: 'ship',
    label: 'LiveKit Ship (Production)',
    monthlyBaseUsd: 50,
    includedMinutes: 150_000,
    includedBandwidthGb: 250,
    overagePerMinUsd: 0.0005,
    overagePerGbDownUsd: 0.12,
    hardCap: false,
    note: '$50/mo includes 150,000 mins & 250 GB; extra mins cost $0.0005 & extra GB cost $0.12.',
  },
  r2: {
    label: 'Cloudflare R2 Free Allowance',
    freeStorageGbMonth: 10,
    freeClassBPerMonth: 10_000_000,
    freeClassAPerMonth: 1_000_000,
    note: 'First 10 GB/month + 10M reads + 1M writes are $0 every month.',
  },
  /** Workers Free: shared by boards, live rooms, saved notes and homework files. */
  durableObjectStorage: {
    label: 'File storage (Durable Objects)',
    freeBytes: 5_000_000_000,
    note: 'Boards, saved notes and homework files share 5 GB on the free plan. Uploads fail when it is full.',
  },
  /** Workers Free caps ONE database at 500 MB; the 5 GB figure is per account. */
  d1Database: {
    label: 'Database (D1)',
    freeBytes: 500_000_000,
    note: 'Accounts, courses and payment screenshots share 500 MB on the free plan. Every write, including sign-in, fails when it is full.',
  },
  cloudflareRealtime: {
    label: 'Cloudflare Realtime (Board Voice/Camera)',
    freeEgressGbPerMonth: 1_000,
    perGbUsd: 0.05,
    note: 'First 1,000 GB/month of egress are $0 (SFU + TURN share it); then $0.05/GB. Ingress is free.',
  },
  cloudflareDo: {
    label: 'Cloudflare Workers + DO',
    freeRequestsPerMonth: 1_000_000,
    freeGbSecPerMonth: 400_000,
    workersPaidBaseMonthlyUsd: 5,
    note: '400k GB-s & 1M requests/month included; Workers Paid adds $5/month.',
  },
  resend: {
    label: 'Resend Transactional Email',
    freeEmailsPerMonth: 3_000,
    freeEmailsPerDay: 100,
    note: 'First 3,000 emails/month (100/day) are $0 on the free plan.',
  },
}

/** Backward-compatible rate summary exported for tooling & docs. */
export const INFRA_RATES = {
  r2Per10GbMonthUsd: INFRA_UNIT_RATES.r2Per10GbMonthUsd,
  livekitShipMonthlyShareUsd: 1.5,
  livekitPerGbDownstreamUsd: INFRA_UNIT_RATES.livekitPerGbDownUsd,
  livekitPerParticipantMinUsd: INFRA_UNIT_RATES.livekitPerMinUsd,
  cloudflareDoMonthlyShareUsd: 0.35,
  resendsAndWorkersShareUsd: 0.35,
}

export const STUDENT_TIER_ORDER = ['s15', 's60', 's200', 's500']

export const CONFERENCE_MODES = ['empirica', 'external']

export function normalizeConferenceMode(mode) {
  return mode === 'external' ? 'external' : 'empirica'
}

export const STUDENT_TIERS = {
  s15: {
    key: 's15',
    label: '1–15 Students',
    shortLabel: '1–15',
    minStudents: 1,
    maxStudents: 15,
    summary: 'Starter tutors & small IGCSE groups',
  },
  s60: {
    key: 's60',
    label: '16–60 Students',
    shortLabel: '16–60',
    minStudents: 16,
    maxStudents: 60,
    summary: 'Growing classes & revision cohorts',
  },
  s200: {
    key: 's200',
    label: '61–200 Students',
    shortLabel: '61–200',
    minStudents: 61,
    maxStudents: 200,
    summary: 'Established teachers & multi-group streams',
  },
  s500: {
    key: 's500',
    label: '201–500 Students',
    shortLabel: '201–500',
    minStudents: 201,
    maxStudents: 500,
    summary: 'Large academies & flagship IGCSE cohorts',
  },
}

export function normalizeStudentTier(tierKey) {
  if (typeof tierKey === 'string' && STUDENT_TIERS[tierKey]) return tierKey
  return 's15'
}

/**
 * Compute worst-case Paid-Rate cloud cost assuming 100% of `maxStudents` join
 * every live/board session for the full capped duration (`maxSessionMinutes`).
 */
export function computeWorstCaseInfraCostUsd({
  maxStudents,
  months,
  storageGb,
  maxOnlineSessions,
  maxBoardSessions,
  maxVideoQuality,
  allowBoardCamera,
  maxSessionMinutes = 60,
  conferenceMode = 'empirica',
}) {
  const isExternal = normalizeConferenceMode(conferenceMode) === 'external'
  const sessionHours = maxSessionMinutes / 60
  const videoMbps = maxVideoQuality === '720p' ? 0.85 : 1.35
  const gbPerHourVideo = (videoMbps * 3600) / (8 * 1024)

  const liveDownGb = isExternal ? 0 : maxOnlineSessions * maxStudents * gbPerHourVideo * sessionHours
  const livePartMins = isExternal ? 0 : maxOnlineSessions * (maxStudents + 1) * maxSessionMinutes
  const livekitOnline = isExternal
    ? 0
    : Number(
        (
          liveDownGb * INFRA_UNIT_RATES.livekitPerGbDownUsd +
          livePartMins * INFRA_UNIT_RATES.livekitPerMinUsd
        ).toFixed(2),
      )

  // Board voice/camera on Cloudflare Realtime: egress GB only, no minutes.
  // Worst case: every student receives the teacher's voice (and camera when the
  // plan allows it) for every full session, plus one student speaking.
  const perStudentGb =
    INFRA_UNIT_RATES.boardVoiceGbPerStudentHour + (allowBoardCamera ? INFRA_UNIT_RATES.boardCameraGbPerStudentHour : 0)
  const speakerGb = allowBoardCamera
    ? INFRA_UNIT_RATES.boardSpeakerCameraGbPerHour
    : INFRA_UNIT_RATES.boardSpeakerVoiceGbPerHour
  const boardVoiceDownGb = maxBoardSessions * sessionHours * (maxStudents * perStudentGb + speakerGb)
  const boardVoicePartMins = 0
  const boardDoPerSession =
    ((2_000 + maxStudents * 30) * INFRA_UNIT_RATES.doRequestPerMillionUsd) / 1e6 +
    ((200 + maxStudents * 2) * INFRA_UNIT_RATES.doDurationPerMillionGbSUsd) / 1e6 +
    INFRA_UNIT_RATES.doSqliteAndStorageBasePerBoardUsd
  const cloudflareBoard = Number(
    (boardVoiceDownGb * INFRA_UNIT_RATES.realtimePerGbEgressUsd + maxBoardSessions * boardDoPerSession).toFixed(2),
  )

  const r2StorageAndOps = Number(
    (
      storageGb * months * INFRA_UNIT_RATES.r2StoragePerGbMonthUsd +
      ((maxStudents * 6 * months * 600) * INFRA_UNIT_RATES.r2ClassBPerMillionUsd) / 1e6 +
      storageGb * 0.01
    ).toFixed(2),
  )

  const platformOps = Number(((0.35 + maxStudents * 0.0015) * months).toFixed(2))

  const totalUsd = Number(
    (r2StorageAndOps + livekitOnline + cloudflareBoard + platformOps).toFixed(2),
  )
  return {
    r2StorageAndOps,
    livekitOnline,
    cloudflareBoard,
    platformOps,
    totalUsd,
    estimatedLiveGb: Number(liveDownGb.toFixed(2)),
    estimatedLiveMins: Math.round(livePartMins),
    estimatedBoardVoiceGb: Number(boardVoiceDownGb.toFixed(2)),
    estimatedBoardVoiceMins: Math.round(boardVoicePartMins),
  }
}

/** Round UP to nearest 5 EGP so margin never drops below 15.0% due to rounding. */
function ceilToFiveEgp(amount) {
  return Math.ceil(amount / 5) * 5
}

/**
 * Minimum price per plan (EGP), frozen on 2026-12-14 at 60% of the prices
 * before board voice moved to Cloudflare Realtime. Cost + 15% can drop below
 * this on cheap tiers; the floor keeps fixed costs (domain, Workers Paid,
 * LiveKit base, support) covered. Price = max(cost + 15%, floor).
 */
export const PRICE_FLOORS_EGP = {
  empirica: {
    monthly: { s15: 680, s60: 2555, s200: 8370, s500: 20825 },
    quarterly: { s15: 1575, s60: 5895, s200: 19205, s500: 47700 },
    yearly: { s15: 4015, s60: 14660, s200: 47150, s500: 116560 },
  },
  external: {
    monthly: { s15: 340, s60: 1225, s200: 3945, s500: 9780 },
    quarterly: { s15: 780, s60: 2745, s200: 8740, s500: 21565 },
    yearly: { s15: 2070, s60: 7005, s200: 21735, s500: 53080 },
  },
}

export const PLAN_ORDER = ['free', 'monthly', 'quarterly', 'yearly']

const PAID_PLAN_SPECS = {
  monthly: {
    key: 'monthly',
    label: '1 Month',
    badge: null,
    days: 30,
    months: 1,
    billingType: 'fixed',
    maxVideoQuality: '720p',
    maxHeight: 720,
    maxBitrateBps: 900_000,
    maxSessionMinutes: 60,
    allowBoardCamera: false,
    tagline: 'Consistent teaching, billed 30 days at a time',
    perksHeader: 'Everything in Free Trial, plus:',
    tiers: {
      s15: { maxCourses: 4, maxLessons: 30, maxStorageGb: 15, maxOnlineSessions: 8, maxBoardSessions: 16 },
      s60: { maxCourses: 6, maxLessons: 40, maxStorageGb: 35, maxOnlineSessions: 8, maxBoardSessions: 16 },
      s200: { maxCourses: 8, maxLessons: 50, maxStorageGb: 70, maxOnlineSessions: 8, maxBoardSessions: 16 },
      s500: { maxCourses: 12, maxLessons: 80, maxStorageGb: 140, maxOnlineSessions: 8, maxBoardSessions: 16 },
    },
  },
  quarterly: {
    key: 'quarterly',
    label: '3 Months',
    badge: 'Most popular',
    days: 90,
    months: 3,
    billingType: 'fixed',
    maxVideoQuality: '1080p',
    maxHeight: 1080,
    maxBitrateBps: 1_600_000,
    maxSessionMinutes: 60,
    allowBoardCamera: true,
    tagline: 'Covers the Oct/Nov IGCSE session (July 1 – October 1) in 1080p Full HD',
    perksHeader: 'Everything in 1 Month, plus:',
    tiers: {
      s15: { maxCourses: 8, maxLessons: 80, maxStorageGb: 35, maxOnlineSessions: 14, maxBoardSessions: 32 },
      s60: { maxCourses: 12, maxLessons: 100, maxStorageGb: 80, maxOnlineSessions: 14, maxBoardSessions: 32 },
      s200: { maxCourses: 16, maxLessons: 140, maxStorageGb: 160, maxOnlineSessions: 14, maxBoardSessions: 32 },
      s500: { maxCourses: 24, maxLessons: 200, maxStorageGb: 320, maxOnlineSessions: 14, maxBoardSessions: 32 },
    },
  },
  yearly: {
    key: 'yearly',
    label: '1 Year Session',
    badge: 'Full IGCSE Session',
    days: 242, // Baseline Nov 1 -> Jun 30 May/June IGCSE session window
    months: 8,
    billingType: 'igcse_session',
    maxVideoQuality: '1080p',
    maxHeight: 1080,
    maxBitrateBps: 1_600_000,
    maxSessionMinutes: 60,
    allowBoardCamera: true,
    tagline: 'Covers the entire IGCSE session through exam day',
    perksHeader: 'Everything in 3 Months, plus:',
    tiers: {
      s15: { maxCourses: 15, maxLessons: 200, maxStorageGb: 80, maxOnlineSessions: 34, maxBoardSessions: 76 },
      s60: { maxCourses: 20, maxLessons: 260, maxStorageGb: 180, maxOnlineSessions: 34, maxBoardSessions: 76 },
      s200: { maxCourses: 28, maxLessons: 350, maxStorageGb: 360, maxOnlineSessions: 34, maxBoardSessions: 76 },
      s500: { maxCourses: 40, maxLessons: 500, maxStorageGb: 700, maxOnlineSessions: 34, maxBoardSessions: 76 },
    },
  },
}

const FREE_PLAN_BASE = {
  key: 'free',
  label: 'Free Trial',
  badge: null,
  days: 7,
  months: 0.25,
  billingType: 'trial',
  studentTier: 'free',
  studentTierLabel: '1–10 Students',
  maxStudents: 10,
  maxCourses: 1,
  maxLessons: 5,
  maxStorageGb: 2,
  maxOnlineSessions: 2,
  maxBoardSessions: 5,
  maxVideoQuality: '720p',
  maxHeight: 720,
  maxBitrateBps: 900_000,
  maxSessionMinutes: 45,
  allowBoardCamera: false,
  costsUsd: {
    r2StorageAndOps: 0,
    livekitOnline: 0,
    cloudflareBoard: 0,
    platformOps: 0,
  },
  baseCostUsd: 0,
  baseCostEgp: 0,
  profitMarginPct: 15,
  priceEgp: 0,
  tagline: 'Explore your private Teacher Room free for 7 days',
  perksHeader: 'Includes everything to get started:',
  perks: [
    'Up to 10 enrolled students (est. 1–10 per trial room)',
    '7-day trial — unused days roll over when you subscribe',
    'Hard-capped at 720p HD (uploads & live streams auto-scaled)',
    '1 course with up to 5 recorded lessons (2 GB Cloudflare R2)',
    '2 online live classes (45m cap) via LiveKit classroom',
    '5 interactive writing board sessions (Cloudflare Realtime voice)',
  ],
}

/**
 * Compute full quote & limits for `(planKey, studentTierKey)`.
 * Uses Paid Cloud Unit Rates at 100% max-student attendance so prices stay
 * profitable even after exceeding all monthly provider free tiers.
 */
export function calculatePlanQuote(planKey, studentTierKey = 's15', conferenceMode = 'empirica') {
  const normMode = normalizeConferenceMode(conferenceMode)
  const isExternal = normMode === 'external'

  if (planKey === 'free') {
    const perks = isExternal
      ? [
          'Up to 10 enrolled students (est. 1–10 per trial room)',
          '7-day trial — unused days roll over when you subscribe',
          'Unlimited live classes inside Empirica via Zoom / Google Meet',
          'Recorded uploads validated & capped at 720p HD (5 lessons / 2 GB R2)',
          '5 interactive writing board sessions (Cloudflare Realtime voice)',
        ]
      : [...FREE_PLAN_BASE.perks]
    return {
      ...FREE_PLAN_BASE,
      conferenceMode: normMode,
      maxOnlineSessions: isExternal ? null : FREE_PLAN_BASE.maxOnlineSessions,
      tagline: isExternal
        ? 'Try External Zoom/Meet + Empirica LMS & Board free for 7 days'
        : FREE_PLAN_BASE.tagline,
      perks,
    }
  }
  const spec = PAID_PLAN_SPECS[planKey]
  if (!spec) throw new Error(`Unknown room plan: ${planKey}`)

  const normTier = normalizeStudentTier(studentTierKey)
  const tierInfo = STUDENT_TIERS[normTier]
  const quotas = spec.tiers[normTier]

  const infra = computeWorstCaseInfraCostUsd({
    maxStudents: tierInfo.maxStudents,
    months: spec.months,
    storageGb: quotas.maxStorageGb,
    maxOnlineSessions: isExternal ? 0 : quotas.maxOnlineSessions,
    maxBoardSessions: quotas.maxBoardSessions,
    maxVideoQuality: spec.maxVideoQuality,
    allowBoardCamera: spec.allowBoardCamera,
    maxSessionMinutes: spec.maxSessionMinutes,
    conferenceMode: normMode,
  })

  const baseCostUsd = infra.totalUsd
  const baseCostEgp = Math.round(baseCostUsd * USD_TO_EGP)
  const costPlusEgp = ceilToFiveEgp(baseCostUsd * USD_TO_EGP * (1 + PROFIT_MARGIN))
  const floorEgp = PRICE_FLOORS_EGP[normMode]?.[spec.key]?.[normTier] ?? 0
  // Longer plans must always save money: monthly costs at least 10% more per
  // month than the 3-month plan (which includes the board camera).
  const termFloorEgp =
    planKey === 'monthly'
      ? ceilToFiveEgp((calculatePlanQuote('quarterly', normTier, normMode).priceEgp / 3) * (1 + MONTHLY_PREMIUM))
      : 0
  const priceEgp = Math.max(costPlusEgp, floorEgp, termFloorEgp)

  const studentBullet = `Up to ${tierInfo.maxStudents} students (${tierInfo.shortLabel} range)`
  let perks
  if (isExternal) {
    if (planKey === 'monthly') {
      perks = [
        studentBullet,
        '30-day access + remaining Free Trial days added on top',
        'Unlimited live video sessions inside Empirica (Google Meet / Zoom)',
        `Up to ${quotas.maxCourses} courses & ${quotas.maxLessons} recorded lessons (${quotas.maxStorageGb} GB R2, 720p cap)`,
        `${quotas.maxBoardSessions} interactive board sessions (Cloudflare Realtime voice, 15m idle auto-stop)`,
        'Renewable anytime with remaining paid days preserved',
      ]
    } else if (planKey === 'quarterly') {
      perks = [
        studentBullet,
        'Covers Oct/Nov session (Jul 1 – Oct 1) · 90-day term + trial days added',
        'Unlimited live video sessions inside Empirica (Google Meet / Zoom)',
        `Up to ${quotas.maxCourses} courses & ${quotas.maxLessons} recorded lessons (${quotas.maxStorageGb} GB R2, 1080p HD)`,
        `${quotas.maxBoardSessions} board sessions with voice + camera (Cloudflare Realtime)`,
        'Priority AES-128 HLS video protection',
      ]
    } else {
      perks = [
        studentBullet,
        'Covers the full IGCSE session (Nov start → June 30 end)',
        'Unlimited live video sessions inside Empirica (Google Meet / Zoom)',
        `Up to ${quotas.maxCourses} courses & ${quotas.maxLessons} recorded lessons (${quotas.maxStorageGb} GB R2, 1080p HD)`,
        `${quotas.maxBoardSessions} board sessions with voice + camera (Cloudflare Realtime)`,
        'Remaining Free Trial days roll over past session end',
      ]
    }
  } else if (planKey === 'monthly') {
    perks = [
      studentBullet,
      '30-day access + remaining Free Trial days added on top',
      'Video strictly validated & capped at 720p HD (auto-scaled)',
      `Up to ${quotas.maxCourses} courses & ${quotas.maxLessons} lessons (${quotas.maxStorageGb} GB R2)`,
      `${quotas.maxOnlineSessions} live classes/mo (60m max) + ${quotas.maxBoardSessions} board audio sessions`,
      'Renewable anytime with remaining paid days preserved',
    ]
  } else if (planKey === 'quarterly') {
    perks = [
      studentBullet,
      'Covers Oct/Nov session (Jul 1 – Oct 1) · 90-day term + trial days added',
      'Upgraded 1080p Full HD live streams & recorded lessons',
      `Up to ${quotas.maxCourses} courses & ${quotas.maxLessons} lessons (${quotas.maxStorageGb} GB R2)`,
      `${quotas.maxOnlineSessions} live classes (60m max) + ${quotas.maxBoardSessions} board sessions (with cam)`,
      'Priority AES-128 HLS video protection',
    ]
  } else {
    perks = [
      studentBullet,
      'Covers the full IGCSE session (Nov start → June 30 end)',
      '1080p Full HD recorded & live classroom streams included',
      `Up to ${quotas.maxCourses} courses & ${quotas.maxLessons} lessons (${quotas.maxStorageGb} GB R2)`,
      `${quotas.maxOnlineSessions} live classes + ${quotas.maxBoardSessions} board sessions (with cam)`,
      'Remaining Free Trial days roll over past session end',
    ]
  }

  return {
    key: spec.key,
    conferenceMode: normMode,
    label: spec.label,
    badge: spec.badge,
    days: spec.days,
    months: spec.months,
    billingType: spec.billingType,
    studentTier: normTier,
    studentTierLabel: tierInfo.label,
    maxStudents: tierInfo.maxStudents,
    maxCourses: quotas.maxCourses,
    maxLessons: quotas.maxLessons,
    maxStorageGb: quotas.maxStorageGb,
    maxOnlineSessions: isExternal ? null : quotas.maxOnlineSessions,
    maxBoardSessions: quotas.maxBoardSessions,
    maxVideoQuality: spec.maxVideoQuality,
    maxHeight: spec.maxHeight,
    maxBitrateBps: spec.maxBitrateBps,
    maxSessionMinutes: spec.maxSessionMinutes,
    allowBoardCamera: spec.allowBoardCamera,
    costsUsd: {
      r2StorageAndOps: infra.r2StorageAndOps,
      livekitOnline: infra.livekitOnline,
      cloudflareBoard: infra.cloudflareBoard,
      platformOps: infra.platformOps,
    },
    estimatedUsage: {
      liveGb: infra.estimatedLiveGb,
      liveMins: infra.estimatedLiveMins,
      boardVoiceGb: infra.estimatedBoardVoiceGb,
      boardVoiceMins: infra.estimatedBoardVoiceMins,
    },
    baseCostUsd,
    baseCostEgp,
    // Real markup over worst-case cost (above 15% when the price floor applies).
    profitMarginPct:
      baseCostUsd > 0
        ? Math.max(Math.round(PROFIT_MARGIN * 100), Math.round((priceEgp / (baseCostUsd * USD_TO_EGP) - 1) * 100))
        : Math.round(PROFIT_MARGIN * 100),
    priceEgp,
    tagline: isExternal
      ? planKey === 'monthly'
        ? 'Host live video on Zoom/Meet + Empirica LMS & Board (30 days)'
        : planKey === 'quarterly'
          ? 'Covers Oct/Nov IGCSE session (July 1 – October 1) with Zoom/Meet + R2 & Board'
          : 'Full IGCSE session through exam day with Zoom/Meet + LMS'
      : spec.tagline,
    perksHeader: spec.perksHeader,
    perks,
  }
}

/** Build the 4 plans (`free`, `monthly`, `quarterly`, `yearly`) for a student range & mode. */
export function getPlansForStudentTier(studentTierKey = 's15', conferenceMode = 'empirica') {
  const norm = normalizeStudentTier(studentTierKey)
  const normMode = normalizeConferenceMode(conferenceMode)
  return {
    free: calculatePlanQuote('free', norm, normMode),
    monthly: calculatePlanQuote('monthly', norm, normMode),
    quarterly: calculatePlanQuote('quarterly', norm, normMode),
    yearly: calculatePlanQuote('yearly', norm, normMode),
  }
}

/** Pre-computed baseline plans (`1–15 Students` tier, Empirica Conference). */
export const PLANS = getPlansForStudentTier('s15', 'empirica')

/** Complete 4x4 pricing matrix across all student ranges for a conference mode. */
export function getTierMatrix(now = Date.now(), conferenceMode = 'empirica') {
  const normMode = normalizeConferenceMode(conferenceMode)
  const matrix = {}
  for (const tierKey of STUDENT_TIER_ORDER) {
    const tierPlans = getPlansForStudentTier(tierKey, normMode)
    const entries = {}
    for (const planKey of PLAN_ORDER) {
      const plan = tierPlans[planKey]
      entries[planKey] = {
        ...plan,
        savings: computePlanSavingsVsMonthly(planKey, now, tierKey, normMode),
      }
    }
    matrix[tierKey] = {
      ...STUDENT_TIERS[tierKey],
      plans: entries,
    }
  }
  return matrix
}

/** Return both Empirica Conference and External Conference matrices cleanly. */
export function getConferenceMatrix(now = Date.now()) {
  return {
    empirica: getTierMatrix(now, 'empirica'),
    external: getTierMatrix(now, 'external'),
  }
}

/** Extract Africa/Cairo calendar parts (YYYY-MM-DD HH:MM:SS) cleanly. */
function cairoDateParts(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms))
  const map = {}
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value)
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour,
    minute: map.minute,
    second: map.second,
  }
}

/** Convert an Africa/Cairo local timestamp to epoch milliseconds cleanly (DST-safe). */
export function cairoLocalToUtcMs(year, month, day, hour = 23, minute = 59, second = 59, ms = 999) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  const actual = cairoDateParts(guess)
  const actualAsUtc = Date.UTC(
    actual.year,
    actual.month - 1,
    actual.day,
    actual.hour,
    actual.minute,
    actual.second,
    ms,
  )
  const offsetMs = actualAsUtc - guess
  const refined = Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMs
  const check = cairoDateParts(refined)
  const checkAsUtc = Date.UTC(
    check.year,
    check.month - 1,
    check.day,
    check.hour,
    check.minute,
    check.second,
    ms,
  )
  return refined + (Date.UTC(year, month - 1, day, hour, minute, second, ms) - checkAsUtc)
}

/**
 * Determine the active IGCSE session window for the 1-Year Session plan.
 *
 * Example: May–June IGCSE session starts beginning of November (Nov 1) and
 * ends at the close of June (June 30, 23:59:59.999 Africa/Cairo).
 */
export function getIgcseSessionWindow(now = Date.now()) {
  const { year, month, day } = cairoDateParts(now)
  const sessionYear =
    month >= 7 || (month === 5 && day > 15) || month === 6 ? year + 1 : year
  const startMs = cairoLocalToUtcMs(sessionYear - 1, 11, 1, 0, 0, 0, 0)
  const endMs = cairoLocalToUtcMs(sessionYear, 6, 30, 23, 59, 59, 999)
  return {
    sessionYear,
    label: `May/June ${sessionYear} IGCSE Session`,
    startMs,
    endMs,
  }
}

/**
 * Compute target start/expiry timestamps when activating or renewing a plan.
 */
export function computePlanActivation({
  planKey,
  studentTier = 's15',
  conferenceMode = 'empirica',
  now = Date.now(),
  currentPlanKey = null,
  currentExpiresAt = null,
  currentRoomStatus = null,
}) {
  const normTier = normalizeStudentTier(studentTier)
  const normMode = normalizeConferenceMode(conferenceMode)
  const plan = calculatePlanQuote(planKey, normTier, normMode)

  const isCurrentlyActive =
    currentRoomStatus === 'active' &&
    typeof currentExpiresAt === 'number' &&
    currentExpiresAt > now

  const remainingActiveMs = isCurrentlyActive ? Math.max(0, currentExpiresAt - now) : 0
  const hasActiveTrial = isCurrentlyActive && currentPlanKey === 'free' && plan.key !== 'free'
  const bonusTrialMs = hasActiveTrial ? remainingActiveMs : 0
  const bonusTrialDays = bonusTrialMs > 0 ? Math.round(bonusTrialMs / DAY_MS) : 0

  const isRenewal =
    isCurrentlyActive && currentPlanKey !== 'free' && currentPlanKey === plan.key

  let igcseSessionLabel = null
  let startsAt = now
  let baseEndMs

  if (plan.billingType === 'igcse_session') {
    const anchor = isRenewal ? Math.max(now, currentExpiresAt) + 46 * DAY_MS : now
    const win = getIgcseSessionWindow(anchor)
    igcseSessionLabel = win.label
    baseEndMs = win.endMs
    if (isRenewal) startsAt = currentExpiresAt
  } else if (isRenewal) {
    startsAt = currentExpiresAt
    baseEndMs = currentExpiresAt + plan.days * DAY_MS
  } else {
    baseEndMs = now + plan.days * DAY_MS
    if (isCurrentlyActive && currentPlanKey !== 'free' && currentExpiresAt > baseEndMs) {
      baseEndMs = currentExpiresAt
    }
  }

  const targetExpiresAt = baseEndMs + bonusTrialMs
  const totalDays = Math.max(1, Math.round((targetExpiresAt - now) / DAY_MS))
  const baseDays =
    plan.billingType === 'igcse_session'
      ? Math.max(1, Math.round((baseEndMs - (isRenewal ? currentExpiresAt : now)) / DAY_MS))
      : plan.days

  return {
    planKey: plan.key,
    conferenceMode: normMode,
    studentTier: normTier,
    maxStudents: plan.maxStudents,
    isRenewal,
    baseDays,
    bonusTrialDays,
    bonusTrialMs,
    totalDays,
    startsAt,
    targetExpiresAt,
    igcseSessionLabel,
  }
}

export function planOrderIndex(key) {
  const idx = PLAN_ORDER.indexOf(key)
  return idx === -1 ? 99 : idx
}

/**
 * Compute exact EGP saved compared to paying the 1 Month plan month-by-month
 * within the same student capacity tier and conference mode.
 */
export function computePlanSavingsVsMonthly(
  planKey,
  now = Date.now(),
  studentTierKey = 's15',
  conferenceMode = 'empirica',
) {
  const normTier = normalizeStudentTier(studentTierKey)
  const normMode = normalizeConferenceMode(conferenceMode)
  const plan = calculatePlanQuote(planKey, normTier, normMode)
  const monthly = calculatePlanQuote('monthly', normTier, normMode)
  if (!plan || !monthly || plan.priceEgp <= 0 || plan.key === 'monthly') {
    return {
      equivalentMonths: 0,
      monthlyEquivalentEgp: 0,
      savedEgp: 0,
      savingsPct: 0,
      effectiveMonthlyEgp: plan?.priceEgp ?? 0,
    }
  }

  let equivalentMonths = Math.max(1, Math.round(plan.days / monthly.days))
  if (plan.billingType === 'igcse_session') {
    const win = getIgcseSessionWindow(now)
    const remainingDays = Math.max(1, Math.round((win.endMs - now) / DAY_MS))
    equivalentMonths = Math.max(8, Math.round(remainingDays / monthly.days))
  }

  const monthlyEquivalentEgp = equivalentMonths * monthly.priceEgp
  const savedEgp = Math.max(0, monthlyEquivalentEgp - plan.priceEgp)
  const savingsPct =
    monthlyEquivalentEgp > 0 ? Math.round((savedEgp / monthlyEquivalentEgp) * 100) : 0
  const effectiveMonthlyEgp = Math.round(plan.priceEgp / equivalentMonths)

  return {
    equivalentMonths,
    monthlyEquivalentEgp,
    savedEgp,
    savingsPct,
    effectiveMonthlyEgp,
  }
}
