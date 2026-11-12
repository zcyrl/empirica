# Cashflow — money ledger and admin dashboard

One append-only ledger records every pound that moves through or around
Empirica, and an admin-only **Cashflow** dashboard (`/app/admin/money`) shows it.

## What gets recorded

| Type | From → To | Recorded automatically when |
| --- | --- | --- |
| Course payment | student → teacher | InstaPay payments (see `docs/prompts/opencode-instapay-payments.md`); paid enrollments via **Import past payments** |
| Room plan | teacher → Empirica | an admin activates a paid plan (`/api/admin/teachers/:id/plan`) |
| Therapy session | client → therapist | the client reports payment (pending) and the therapist confirms it (confirmed) |
| Expense, other income, refund, payout, adjustment | any → any | an admin records it in the dashboard |

Amounts are stored as integer **piastres** (`amount_minor`, 1 EGP = 100), so
totals are exact. Statuses: `pending → confirmed / rejected / void`,
`confirmed → refunded / void`. Rejected, refunded and void are final.
"Money moved" counts confirmed and refunded entries.

## Security

- **Admin only.** The route is wrapped in `AdminOnly`, the nav link only renders
  for admins, and the API sits behind the `/api/admin` gate (`is_admin = 1`).
- **Password step-up.** Every money endpoint also needs the admin to re-enter
  their password. The unlock is stored server side per hashed session id
  (`admin_stepup`) and lasts 15 minutes; another session or device stays locked
  (`423`). The page also locks after 10 minutes without activity and on **Lock**.
- **Rate-limited and audited.** 5 unlock attempts per 15 minutes per admin.
  Unlocks, failed unlocks, recorded transactions, status changes, imports and
  CSV exports are written to `admin_audit_log` and shown in the dashboard.
- **Append-only by the database.** SQLite triggers abort any `DELETE` on
  `ledger_entries` / `ledger_events` and any `UPDATE` of an entry's amount,
  parties, kind, reference, source or dates. Only status (with a logged event
  and a required reason for void/reject/refund) can change.
- **Idempotent.** `(source_type, source_id, kind)` is unique, so hooks and imports
  never double-count.
- **Safe output.** JSON with `no-store`; the CSV export prefixes cells starting
  with `= + - @` and is audited.

## For developers

Use `functions/api/_ledger.ts` from any feature that moves money:

```ts
import { recordLedger, setLedgerStatus } from './_ledger'

const { ref } = await recordLedger(env, {
  kind: 'course_payment',
  amountMinor: 400000, // 4,000.00 EGP
  from: { type: 'student', id: user.id, label: 'Name (EMP-…)' },
  to: { type: 'teacher', id: teacher.id, label: teacher.name },
  method: 'instapay',
  status: 'pending',
  source: { type: 'course_payment', id: payment.id },
  reference: payment.code,
  createdBy: user.id,
})
await setLedgerStatus(env, { source: { type: 'course_payment', id: payment.id }, kind: 'course_payment' }, 'confirmed', teacherUserId)
```

Never return ledger rows from a non-admin endpoint.

Files: `server/migrations/2026-11-12-money-ledger.sql`, `functions/api/_ledger.ts`,
`functions/api/_money.ts`, `app/src/pages/admin/Money.tsx`, `app/src/components/money/`.

## Deploy

```bash
npm run db:migrate:money
npm run build && npx wrangler pages deploy dist --project-name empirica
```

Then open **Cashflow** as an admin, unlock, and press **Import past payments** once
to bring in the paid room plans and therapy payments that existed before.

## Manual test checklist

1. A student or teacher opening `/app/admin/money` is sent to the dashboard; the API answers 403.
2. An admin sees the lock screen; a wrong password is refused; the right one opens the dashboard for 15 minutes.
3. A second browser signed in as the same admin is still locked.
4. Record an expense of 1,234.56 EGP → it appears with that exact amount, in the totals and the chart.
5. Void it without a reason → refused; with a reason → done, and it can no longer change.
6. Open a payment → its history shows every status change with who and when.
7. Click a party → its statement shows received, paid and pending.
8. Export CSV → the file opens in a spreadsheet; the export appears in the activity log.
9. Press **Lock** → the lock screen returns and the API answers 423.
