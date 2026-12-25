/**
 * Empirica scheduled jobs worker.
 *
 * No public route: this worker only runs on the daily cron
 * (`0 6 * * *`). It sends installment reminders that the lazy in-app scan may
 * have missed, purges payment screenshots 12 months after confirmation, and
 * removes expired sessions, links, codes and rate-limit counters.
 *
 * Deploy:  npm run jobs:deploy
 * Locally: npm run jobs:dev
 *          curl 'http://localhost:8788/__scheduled?cron=0+6+*+*+*'
 *
 * Secrets (set only after the owner has a verified Resend domain):
 *   npx wrangler secret put RESEND_API_TOKEN -c jobs-worker/wrangler.jsonc
 *   npx wrangler secret put EMAIL_FROM       -c jobs-worker/wrangler.jsonc
 */

import {
  purgeConfirmedProofs,
  scanPaymentReminders,
} from '../../functions/api/_payment-reminders.js'
import { purgeExpiredRows } from '../../functions/api/_cleanup.js'

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        try {
          const reminders = await scanPaymentReminders(env, { limit: 500 })
          const proofs = await purgeConfirmedProofs(env)
          console.log(
            `daily payments job: scanned ${reminders.scanned}, reminders ${reminders.sent}, emails ${reminders.emails}, proofs purged ${proofs}`,
          )
        } catch (err) {
          console.error('daily payments job failed:', err)
        }
        console.log(`daily cleanup: ${await purgeExpiredRows(env)} expired rows removed`)
      })(),
    )
  },
}
