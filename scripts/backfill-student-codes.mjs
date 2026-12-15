/**
 * Backfill stable student IDs for accounts created before the migration.
 *
 *   node scripts/backfill-student-codes.mjs --local
 *   node scripts/backfill-student-codes.mjs --remote
 *
 * The ID is deterministic from users.id, so re-running is safe and only fills
 * rows where student_code is still NULL. Apply the migration first.
 */
import { execFileSync } from 'node:child_process'
import { levelSegment, studentCodeForId } from '../functions/api/_student-id.js'

const remote = process.argv.includes('--remote')
const flag = remote ? '--remote' : '--local'

function wranglerD1(args) {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', 'empirica', flag, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}

function parseWranglerJson(output) {
  const start = output.indexOf('[')
  const end = output.lastIndexOf(']')
  if (start === -1 || end === -1) throw new Error('Could not parse wrangler JSON output.')
  return JSON.parse(output.slice(start, end + 1))
}

const raw = wranglerD1([
  '--json',
  '--command',
  'SELECT id, role, is_admin FROM users WHERE student_code IS NULL',
])
const payload = parseWranglerJson(raw)
const rows = payload[0]?.results ?? []

if (rows.length === 0) {
  console.log(`No ${remote ? 'remote' : 'local'} accounts need a student code.`)
  process.exit(0)
}

const updates = []
for (const row of rows) {
  if (!row?.id) continue
  const code = await studentCodeForId(row.id, levelSegment(row.role, row.is_admin))
  updates.push(
    `UPDATE users SET student_code = '${code}' WHERE id = '${row.id}' AND student_code IS NULL;`,
  )
}

wranglerD1(['--command', updates.join('\n')])
console.log(`Backfilled ${updates.length} ${remote ? 'remote' : 'local'} account(s).`)
