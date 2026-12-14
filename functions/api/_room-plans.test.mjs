import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONFERENCE_MODES,
  DAY_MS,
  FREE_POOL_LIMITS,
  PLANS,
  PLAN_ORDER,
  PROFIT_MARGIN,
  STUDENT_TIERS,
  STUDENT_TIER_ORDER,
  USD_TO_EGP,
  calculatePlanQuote,
  computePlanActivation,
  computePlanSavingsVsMonthly,
  getConferenceMatrix,
  getIgcseSessionWindow,
  getTierMatrix,
} from './_room-plans.js'

test('all 4 plans and 4 student tiers enforce >=15% margin on worst-case paid cloud costs', () => {
  assert.deepEqual(PLAN_ORDER, ['free', 'monthly', 'quarterly', 'yearly'])
  assert.deepEqual(STUDENT_TIER_ORDER, ['s15', 's60', 's200', 's500'])

  assert.equal(PLANS.free.priceEgp, 0)
  assert.equal(PLANS.free.days, 7)
  assert.equal(PLANS.free.maxStudents, 10)
  assert.equal(PLANS.free.maxVideoQuality, '720p')
  assert.equal(PLANS.free.maxHeight, 720)
  assert.equal(PLANS.free.allowBoardCamera, false)

  assert.equal(FREE_POOL_LIMITS.livekitBuild.includedMinutes, 5_000)
  assert.equal(FREE_POOL_LIMITS.livekitShip.monthlyBaseUsd, 50)
  assert.equal(STUDENT_TIERS.s500.maxStudents, 500)

  const matrix = getTierMatrix(Date.UTC(2026, 10, 13))
  let prevYearlyPrice = 0
  for (const tierKey of STUDENT_TIER_ORDER) {
    const tierPlans = matrix[tierKey].plans
    assert.equal(tierPlans.monthly.maxVideoQuality, '720p')
    assert.equal(tierPlans.monthly.maxHeight, 720)
    assert.equal(tierPlans.monthly.allowBoardCamera, false)
    assert.equal(tierPlans.quarterly.maxVideoQuality, '1080p')
    assert.equal(tierPlans.yearly.maxVideoQuality, '1080p')
    assert.equal(tierPlans.yearly.allowBoardCamera, true)

    for (const key of ['monthly', 'quarterly', 'yearly']) {
      const plan = calculatePlanQuote(key, tierKey)
      const exactMin = plan.baseCostUsd * USD_TO_EGP * (1 + PROFIT_MARGIN)
      assert.ok(plan.priceEgp >= exactMin, `${tierKey}/${key} covers base + 15% profit`)
      assert.ok(plan.priceEgp % 5 === 0, `${tierKey}/${key} cleanly rounded to 5 EGP`)
      assert.ok(plan.maxBoardSessions > plan.maxOnlineSessions)
    }

    assert.ok(
      tierPlans.yearly.priceEgp > prevYearlyPrice,
      `${tierKey} yearly price rises with student capacity`,
    )
    prevYearlyPrice = tierPlans.yearly.priceEgp

    assert.ok(tierPlans.quarterly.savings.savedEgp > 0, `${tierKey} quarterly saves vs 1M`)
    assert.ok(tierPlans.yearly.savings.savedEgp > 0, `${tierKey} yearly saves vs 1M`)
  }
})

test('Free Trial remaining days carry forward on top of paid subscription', () => {
  const now = Date.UTC(2026, 10, 13, 10, 0, 0) // 2026-11-13
  const trialExpiresAt = now + 4 * DAY_MS

  const preview = computePlanActivation({
    planKey: 'monthly',
    studentTier: 's60',
    now,
    currentPlanKey: 'free',
    currentExpiresAt: trialExpiresAt,
    currentRoomStatus: 'active',
  })

  assert.equal(preview.isRenewal, false)
  assert.equal(preview.studentTier, 's60')
  assert.equal(preview.maxStudents, 60)
  assert.equal(preview.baseDays, 30)
  assert.equal(preview.bonusTrialDays, 4)
  assert.equal(preview.totalDays, 34)
  assert.equal(preview.targetExpiresAt, now + 34 * DAY_MS)
})

test('Free Trial remaining days also carry forward onto 3 Months and Year Session', () => {
  const now = Date.UTC(2026, 10, 13, 10, 0, 0)
  const trialExpiresAt = now + 4 * DAY_MS

  const q = computePlanActivation({
    planKey: 'quarterly',
    studentTier: 's200',
    now,
    currentPlanKey: 'free',
    currentExpiresAt: trialExpiresAt,
    currentRoomStatus: 'active',
  })
  assert.equal(q.totalDays, 94)
  assert.equal(q.maxStudents, 200)

  const y = computePlanActivation({
    planKey: 'yearly',
    studentTier: 's500',
    now,
    currentPlanKey: 'free',
    currentExpiresAt: trialExpiresAt,
    currentRoomStatus: 'active',
  })
  const igcse = getIgcseSessionWindow(now)
  assert.equal(y.bonusTrialDays, 4)
  assert.equal(y.maxStudents, 500)
  assert.equal(y.targetExpiresAt, igcse.endMs + 4 * DAY_MS)
  assert.equal(y.igcseSessionLabel, 'May/June 2027 IGCSE Session')
})

test('Renewing an active paid plan extends from existing expiry without losing days', () => {
  const now = Date.UTC(2026, 10, 13, 10, 0, 0)
  const existingExpiry = now + 10 * DAY_MS

  const renewal = computePlanActivation({
    planKey: 'monthly',
    studentTier: 's60',
    now,
    currentPlanKey: 'monthly',
    currentExpiresAt: existingExpiry,
    currentRoomStatus: 'active',
  })

  assert.equal(renewal.isRenewal, true)
  assert.equal(renewal.bonusTrialDays, 0)
  assert.equal(renewal.targetExpiresAt, existingExpiry + 30 * DAY_MS)
  assert.equal(renewal.totalDays, 40)
})

test('IGCSE Year Session targets end of June in Africa/Cairo and renews to next year', () => {
  const novStart = Date.UTC(2026, 10, 1, 8, 0, 0)
  const novWin = getIgcseSessionWindow(novStart)
  assert.equal(novWin.sessionYear, 2027)
  const endCairo = new Date(novWin.endMs).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' })
  assert.equal(endCairo, '2027-06-30')

  const febMid = Date.UTC(2027, 1, 15, 8, 0, 0)
  assert.equal(getIgcseSessionWindow(febMid).sessionYear, 2027)

  const renew = computePlanActivation({
    planKey: 'yearly',
    now: febMid,
    currentPlanKey: 'yearly',
    currentExpiresAt: novWin.endMs,
    currentRoomStatus: 'active',
  })
  const nextCairo = new Date(renew.targetExpiresAt).toLocaleDateString('en-CA', {
    timeZone: 'Africa/Cairo',
  })
  assert.equal(nextCairo, '2028-06-30')
  assert.equal(renew.igcseSessionLabel, 'May/June 2028 IGCSE Session')

  const qSavings500 = computePlanSavingsVsMonthly('quarterly', novStart, 's500')
  assert.ok(qSavings500.savedEgp > 1000)
})

test('External Conference drops LiveKit video costs, removes live session cap, and keeps >=15% profit across student tiers', () => {
  assert.deepEqual(CONFERENCE_MODES, ['empirica', 'external'])
  const cm = getConferenceMatrix(Date.UTC(2026, 10, 13))

  const extFree = cm.external.s15.plans.free
  assert.equal(extFree.conferenceMode, 'external')
  assert.equal(extFree.priceEgp, 0)
  assert.equal(extFree.maxOnlineSessions, null)
  assert.equal(extFree.maxBoardSessions, 5)
  assert.equal(extFree.maxVideoQuality, '720p')

  let prevYearlyExt = 0
  for (const tierKey of STUDENT_TIER_ORDER) {
    for (const key of ['monthly', 'quarterly', 'yearly']) {
      const ext = cm.external[tierKey].plans[key]
      const emp = cm.empirica[tierKey].plans[key]
      assert.equal(ext.conferenceMode, 'external')
      assert.equal(ext.maxOnlineSessions, null, `${tierKey}/${key} external has unlimited live classes`)
      assert.equal(ext.costsUsd.livekitOnline, 0, `${tierKey}/${key} external has $0 LiveKit online video cost`)
      assert.ok(ext.costsUsd.cloudflareBoard > 0, `${tierKey}/${key} external still covers Board DO/voice`)
      assert.ok(ext.priceEgp < emp.priceEgp, `${tierKey}/${key} external is cheaper than empirica`)
      const minEgp = ext.baseCostUsd * USD_TO_EGP * (1 + PROFIT_MARGIN)
      assert.ok(ext.priceEgp >= minEgp, `${tierKey}/${key} external maintains >=15% profit`)
      assert.ok(ext.priceEgp % 5 === 0)
    }
    const yr = cm.external[tierKey].plans.yearly
    assert.ok(yr.priceEgp > prevYearlyExt, `${tierKey} external price scales with R2/Board student tier`)
    prevYearlyExt = yr.priceEgp
    assert.ok(cm.external[tierKey].plans.quarterly.savings.savedEgp > 0)
    assert.ok(cm.external[tierKey].plans.yearly.savings.savedEgp > 0)
  }
})

test('board voice is costed on Cloudflare Realtime egress, with no LiveKit minutes', async () => {
  const { computeWorstCaseInfraCostUsd, INFRA_UNIT_RATES } = await import('./_room-plans.js')
  const voice = computeWorstCaseInfraCostUsd({
    maxStudents: 5, months: 1, storageGb: 0, maxOnlineSessions: 0, maxBoardSessions: 1,
    maxVideoQuality: '720p', allowBoardCamera: false, maxSessionMinutes: 60, conferenceMode: 'external',
  })
  assert.equal(voice.estimatedBoardVoiceMins, 0)
  // 5 students × 0.0225 GB + one speaker 0.0225 GB = 0.135 GB per class-hour
  assert.ok(Math.abs(voice.estimatedBoardVoiceGb - 0.135) <= 0.006)
  const cam = computeWorstCaseInfraCostUsd({
    maxStudents: 5, months: 1, storageGb: 0, maxOnlineSessions: 0, maxBoardSessions: 1,
    maxVideoQuality: '1080p', allowBoardCamera: true, maxSessionMinutes: 60, conferenceMode: 'external',
  })
  // 5 × (0.0225 + 0.42) + 0.16 = 2.3725 GB
  assert.equal(cam.estimatedBoardVoiceGb, 2.37)
  assert.equal(INFRA_UNIT_RATES.realtimePerGbEgressUsd, 0.05)
  assert.equal(FREE_POOL_LIMITS.cloudflareRealtime.freeEgressGbPerMonth, 1000)
})

test('prices never fall below the 2026-12-14 floors, and monthly costs more per month than 3 months', async () => {
  const { PRICE_FLOORS_EGP, MONTHLY_PREMIUM } = await import('./_room-plans.js')
  for (const mode of CONFERENCE_MODES) {
    for (const tier of STUDENT_TIER_ORDER) {
      const m = calculatePlanQuote('monthly', tier, mode)
      const q = calculatePlanQuote('quarterly', tier, mode)
      const y = calculatePlanQuote('yearly', tier, mode)
      for (const p of [m, q, y]) {
        assert.ok(p.priceEgp >= PRICE_FLOORS_EGP[mode][p.key][tier], `${mode}/${tier}/${p.key} respects floor`)
        assert.ok(p.priceEgp >= p.baseCostUsd * USD_TO_EGP * (1 + PROFIT_MARGIN), `${mode}/${tier}/${p.key} >= cost + 15%`)
        assert.ok(p.profitMarginPct >= 15)
      }
      assert.ok(m.priceEgp >= (q.priceEgp / 3) * (1 + MONTHLY_PREMIUM) - 5, `${mode}/${tier} monthly premium`)
      assert.ok(q.priceEgp < m.priceEgp * 3, `${mode}/${tier} 3 months saves vs 3 × monthly`)
      assert.ok(y.priceEgp < m.priceEgp * 8, `${mode}/${tier} year saves vs 8 × monthly`)
    }
  }
})
