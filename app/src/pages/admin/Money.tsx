/**
 * Admin money dashboard (/admin/money).
 *
 * Admin-only route, and every money request also needs a password step-up on
 * this session (15 minutes). The page auto-locks when that expires, when the
 * admin presses Lock, and after 10 minutes without activity.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Eye,
  History,
  Landmark,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Timer,
  Undo2,
  Users,
  Wallet,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import { useToastStore } from '../../store/toastStore'
import {
  KIND_LABEL,
  LockedError,
  METHOD_LABEL,
  PARTY_VAR,
  STATUS_META,
  dateTime,
  money,
  moneyApi,
  type Entry,
  type Party,
  type PartyType,
  type Summary,
} from '../../components/money/format'
import { MoneyBars, MoneyFlow, MoneyStyles, RankList } from '../../components/money/MoneyCharts'
import { EntryDrawer, PartyChip, PartyDrawer, RecordEntryModal, StatusBadge } from '../../components/money/MoneyPanels'
import RoomCashflowPanel from '../../components/money/RoomCashflowPanel'

const DAY = 86_400_000
const RANGES = [
  { id: '7d', label: '7D', days: 7 },
  { id: '30d', label: '30D', days: 30 },
  { id: '90d', label: '90D', days: 90 },
  { id: '12m', label: '12M', days: 365 },
  { id: 'all', label: 'All', days: 0 },
] as const
type RangeId = (typeof RANGES)[number]['id']
const IDLE_LOCK_MS = 10 * 60 * 1000

export default function MoneyPage() {
  const [state, setState] = useState<'checking' | 'locked' | 'open'>('checking')
  const [expiresAt, setExpiresAt] = useState<number | null>(null)

  const check = useCallback(() => {
    moneyApi<{ unlocked: boolean; expiresAt: number | null }>('/status')
      .then((s) => {
        setExpiresAt(s.expiresAt)
        setState(s.unlocked ? 'open' : 'locked')
      })
      .catch(() => setState('locked'))
  }, [])
  useEffect(check, [check])

  const lock = useCallback(() => {
    void moneyApi('/lock', { method: 'POST', body: '{}' }).catch(() => {})
    setExpiresAt(null)
    setState('locked')
  }, [])

  const handleLocked = useCallback(() => setState('locked'), [])

  return (
    <div className="money-root">
      <MoneyStyles />
      {state === 'checking' ? (
        <div className="flex h-[60vh] items-center justify-center">
          <Loader2 className="text-muted animate-spin" />
        </div>
      ) : state === 'locked' ? (
        <LockScreen
          onUnlocked={(exp) => {
            setExpiresAt(exp)
            setState('open')
          }}
        />
      ) : (
        <Dashboard expiresAt={expiresAt ?? Date.now()} onLock={lock} onLocked={handleLocked} />
      )}
    </div>
  )
}

/* ─────────────────────────────── lock screen ─────────────────────────────── */

function LockCountdown({ expiresAt, onLock }: { expiresAt: number; onLock: () => void }) {
  const [now, setNow] = useState(Date.now())
  const lastActivity = useRef(Date.now())

  useEffect(() => {
    const mark = () => (lastActivity.current = Date.now())
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }))
    const t = window.setInterval(() => {
      const n = Date.now()
      setNow(n)
      if (n >= expiresAt || n - lastActivity.current > IDLE_LOCK_MS) onLock()
    }, 1000)
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark))
      clearInterval(t)
    }
  }, [expiresAt, onLock])

  const left = Math.max(0, expiresAt - now)
  const mm = Math.floor(left / 60000)
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')

  return (
    <span
      className="font-ui border-border text-muted inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[12px] tabular-nums"
      title="Cashflow locks automatically when this runs out or after 10 minutes without activity"
    >
      <Timer size={14} /> Locks in {mm}:{ss}
    </span>
  )
}

function LockScreen({ onUnlocked }: { onUnlocked: (expiresAt: number) => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await moneyApi<{ expiresAt: number }>('/unlock', { method: 'POST', body: JSON.stringify({ password }) })
      setPassword('')
      onUnlocked(r.expiresAt)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <form onSubmit={submit} className="border-border bg-surface/80 rounded-card w-full max-w-sm border p-7 text-center shadow-sm">
        <span className="bg-accent/12 text-accent mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl">
          <ShieldCheck size={24} />
        </span>
        <h1 className="text-[24px] font-semibold">Cashflow is protected</h1>
        <p className="font-ui text-muted mt-1.5 text-[13px]">
          Confirm your password to view cashflow on this device for 15 minutes. Every unlock is recorded.
        </p>
        <input
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Your password"
          aria-label="Password"
          className="border-border bg-bg font-ui focus:border-accent mt-5 w-full rounded-lg border px-3 py-2.5 text-[13.5px] outline-none"
        />
        {error && <p className="font-ui text-danger mt-2 text-[12.5px]">{error}</p>}
        <button
          type="submit"
          disabled={busy || !password}
          className="font-ui bg-accent hover:bg-accent-hover dark:text-bg mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60"
        >
          <Lock size={15} /> {busy ? 'Checking…' : 'Unlock cashflow'}
        </button>
      </form>
    </div>
  )
}

/* ─────────────────────────────── dashboard ─────────────────────────────── */

interface ListResp {
  entries: Entry[]
  total: number
  moved: number
  limit: number
  offset: number
}

function Dashboard({ expiresAt, onLock, onLocked }: { expiresAt: number; onLock: () => void; onLocked: () => void }) {
  const push = useToastStore((s) => s.push)
  const [range, setRange] = useState<RangeId>('30d')
  const [summary, setSummary] = useState<Summary | null>(null)
  const [list, setList] = useState<ListResp | null>(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const [partyType, setPartyType] = useState('')
  const [offset, setOffset] = useState(0)
  const [openEntry, setOpenEntry] = useState<number | null>(null)
  const [openParty, setOpenParty] = useState<Party | null>(null)
  const [recording, setRecording] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [audit, setAudit] = useState<{ action: string; target: string | null; detail: string | null; created_at: number; actor: string | null }[] | null>(null)

  const from = useMemo(() => {
    const r = RANGES.find((x) => x.id === range)!
    return r.days ? Date.now() - r.days * DAY : 0
  }, [range])

  const guard = useCallback(
    (e: unknown) => {
      if (e instanceof LockedError) onLocked()
      else push(e instanceof Error ? e.message : 'Something went wrong.', 'err')
    },
    [onLocked, push],
  )

  const filterQuery = useCallback(
    (extra: Record<string, string | number> = {}) => {
      const p = new URLSearchParams({ from: String(from) })
      if (q.trim()) p.set('q', q.trim())
      if (kind) p.set('kind', kind)
      if (status) p.set('status', status)
      if (partyType) p.set('partyType', partyType)
      for (const [k, v] of Object.entries(extra)) p.set(k, String(v))
      return p.toString()
    },
    [from, q, kind, status, partyType],
  )

  const loadSummary = useCallback(() => {
    moneyApi<Summary>(`/summary?from=${from}`).then(setSummary).catch(guard)
  }, [from, guard])
  const loadList = useCallback(() => {
    moneyApi<ListResp>(`/entries?${filterQuery({ limit: 25, offset })}`).then(setList).catch(guard)
  }, [filterQuery, offset, guard])

  useEffect(loadSummary, [loadSummary])
  useEffect(() => {
    const t = setTimeout(loadList, q ? 250 : 0)
    return () => clearTimeout(t)
  }, [loadList, q])
  useEffect(() => setOffset(0), [q, kind, status, partyType, range])

  const refresh = () => {
    loadSummary()
    loadList()
    setReloadTick((n) => n + 1)
  }

  const sync = async () => {
    setSyncing(true)
    try {
      const r = await moneyApi<{ imported: Record<string, number> }>('/sync', { method: 'POST', body: '{}' })
      const n = Object.values(r.imported).reduce((a, b) => a + b, 0)
      push(n ? `Imported ${n} past ${n === 1 ? 'payment' : 'payments'} into the ledger.` : 'Everything is already in the ledger.')
      refresh()
    } catch (e) {
      guard(e)
    } finally {
      setSyncing(false)
    }
  }

  const exportHref = `/api/admin/money/export.csv?${filterQuery()}`
  const t = summary?.totals

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">Cashflow</h1>
          <p className="font-ui text-muted mt-1 text-[13.5px]">
            Every pound recorded on Empirica — who paid, who received, and where it stands. Visible to admins only.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LockCountdown expiresAt={expiresAt} onLock={onLock} />
          <button
            type="button"
            onClick={onLock}
            className="font-ui border-border hover:bg-surface-2 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold"
          >
            <Lock size={14} /> Lock
          </button>
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Period" className="border-border bg-surface/80 flex rounded-lg border p-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={range === r.id}
              onClick={() => setRange(r.id)}
              className={cn(
                'font-ui rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors',
                range === r.id ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-text',
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={refresh}
            className="font-ui border-border hover:bg-surface-2 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <a
            href={exportHref}
            className="font-ui border-border hover:bg-surface-2 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold"
          >
            <Download size={14} /> Export CSV
          </a>
          <button
            type="button"
            onClick={() => setRecording(true)}
            className="font-ui bg-accent hover:bg-accent-hover dark:text-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-white"
          >
            <Plus size={15} /> Record transaction
          </button>
        </div>
      </div>

      {/* KPI tiles */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Scale size={16} />} label="Money moved" value={t ? money(t.volume) : null} sub={t && `${t.confirmedCount} confirmed payments`} />
        <Kpi
          icon={<Landmark size={16} />}
          label="Empirica net"
          value={t ? money(t.platformNet) : null}
          tone={t ? (t.platformNet >= 0 ? 'good' : 'bad') : undefined}
          sub={t && `${money(t.platformIn)} in · ${money(t.platformOut)} out`}
        />
        <Kpi icon={<Users size={16} />} label="Paid to teachers" value={t ? money(t.toTeachers) : null} dot={PARTY_VAR.teacher} sub={t && `Therapists: ${money(t.toTherapists)}`} />
        <Kpi
          icon={<History size={16} />}
          label="Pending"
          value={t ? money(t.pending) : null}
          sub={t && `${t.pendingCount} awaiting confirmation`}
          tone={t && t.pendingCount ? 'warn' : undefined}
        />
        <Kpi icon={<ArrowDownLeft size={16} />} label="Empirica income" value={t ? money(t.platformIn) : null} dot={PARTY_VAR.platform} />
        <Kpi icon={<ArrowUpRight size={16} />} label="Empirica spending" value={t ? money(t.platformOut) : null} dot={PARTY_VAR.external} />
        <Kpi icon={<Undo2 size={16} />} label="Refunds" value={t ? money(t.refunds) : null} sub={t && `Returned to students: ${money(t.toStudents)}`} />
        <Kpi icon={<Wallet size={16} />} label="Rejected" value={t ? money(t.rejected) : null} sub={t && `${t.rejectedCount} rejected payments`} />
      </section>

      {/* Live Teacher Room Cashflow & Free-vs-Paid Cloud Quota Audit */}
      <RoomCashflowPanel reloadSignal={reloadTick} onError={guard} />

      {/* Charts */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Money moved over time" sub={summary ? `Confirmed money per ${summary.bucket}, by destination` : undefined}>
          {summary ? <MoneyBars data={summary} /> : <Skeleton h={260} />}
        </Card>
        <Card className="xl:col-span-2" title="Who pays whom" sub="Band width is money. Click a band to list those payments.">
          {summary ? (
            <MoneyFlow
              data={summary}
              onPick={(f) => {
                setPartyType(f)
                document.getElementById('money-table')?.scrollIntoView({ behavior: 'smooth' })
              }}
            />
          ) : (
            <Skeleton h={260} />
          )}
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card title="Top teachers" sub="Money received">
          {summary ? (
            <RankList
              items={summary.topTeachers}
              color={PARTY_VAR.teacher}
              empty="No teacher payments yet."
              onPick={(id) => setOpenParty({ type: 'teacher', id, label: summary.topTeachers.find((x) => x.id === id)?.label ?? '' })}
            />
          ) : (
            <Skeleton h={160} />
          )}
        </Card>
        <Card title="Top payers" sub="Students and teachers">
          {summary ? (
            <RankList
              items={summary.topPayers.map((p) => ({ ...p, id: p.id }))}
              color={PARTY_VAR.student}
              empty="No payments yet."
              onPick={(id) => {
                const [type, pid] = id.split(':')
                setOpenParty({ type: type as PartyType, id: pid, label: summary.topPayers.find((x) => x.id === id)?.label ?? '' })
              }}
            />
          ) : (
            <Skeleton h={160} />
          )}
        </Card>
        <Card title="Spending" sub="Where Empirica's money went">
          {summary ? <RankList items={summary.topExpenses} color={PARTY_VAR.external} empty="No expenses recorded." /> : <Skeleton h={160} />}
        </Card>
        <Card title="By type" sub="Confirmed money">
          {summary ? (
            <RankList
              items={Object.entries(summary.byKind)
                .map(([k, v]) => ({ id: k, label: KIND_LABEL[k as keyof typeof KIND_LABEL] ?? k, ...v }))
                .sort((a, b) => b.amount - a.amount)}
              color="var(--color-accent)"
              empty="Nothing yet."
              onPick={(id) => {
                setKind(id)
                document.getElementById('money-table')?.scrollIntoView({ behavior: 'smooth' })
              }}
            />
          ) : (
            <Skeleton h={160} />
          )}
        </Card>
      </section>

      {/* Transactions */}
      <section id="money-table" className="border-border bg-surface/80 rounded-card border">
        <div className="border-border flex flex-wrap items-center gap-2 border-b p-4">
          <h2 className="mr-auto text-[18px] font-semibold">Transactions</h2>
          <label className="border-border bg-bg flex items-center gap-2 rounded-lg border px-2.5">
            <Search size={14} className="text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, LG- ref, code, note"
              aria-label="Search transactions"
              className="font-ui w-48 bg-transparent py-2 text-[12.5px] outline-none"
            />
          </label>
          <Select value={kind} onChange={setKind} label="Type" all="All types" options={Object.entries(KIND_LABEL)} />
          <Select
            value={status}
            onChange={setStatus}
            label="Status"
            all="All statuses"
            options={Object.entries(STATUS_META).map(([k, v]) => [k, v.label])}
          />
          <Select
            value={partyType}
            onChange={setPartyType}
            label="Party"
            all="All parties"
            options={[
              ['student', 'Students'],
              ['teacher', 'Teachers'],
              ['therapist', 'Therapists'],
              ['platform', 'Empirica'],
              ['external', 'Outside / vendors'],
            ]}
          />
        </div>
        {!list ? (
          <Skeleton h={240} />
        ) : list.entries.length === 0 ? (
          <div className="font-ui text-muted px-4 py-14 text-center text-[13px]">
            No transactions match.
            {list.total === 0 && !q && !kind && !status && !partyType && (
              <p className="mt-1">Record one, or import the payments that already exist in the app below.</p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead>
                <tr className="font-ui text-muted border-border border-b text-[11px] font-semibold uppercase">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-2 py-2.5">Ref</th>
                  <th className="px-2 py-2.5">Type</th>
                  <th className="px-2 py-2.5">From → To</th>
                  <th className="px-2 py-2.5">Method</th>
                  <th className="px-2 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-border/70 divide-y">
                {list.entries.map((e) => (
                  <tr
                    key={e.id}
                    onClick={() => setOpenEntry(e.id)}
                    onKeyDown={(ev) => ev.key === 'Enter' && setOpenEntry(e.id)}
                    tabIndex={0}
                    className="hover:bg-surface-2/70 focus-visible:bg-surface-2 cursor-pointer outline-none"
                  >
                    <td className="font-ui text-muted px-4 py-2.5 text-[12px] whitespace-nowrap">{dateTime(e.occurredAt)}</td>
                    <td className="px-2 py-2.5 font-mono text-[11.5px]">{e.ref}</td>
                    <td className="font-ui px-2 py-2.5 text-[12.5px] whitespace-nowrap">{KIND_LABEL[e.kind]}</td>
                    <td className="max-w-[300px] px-2 py-2.5" onClick={(ev) => ev.stopPropagation()}>
                      <div className="flex min-w-0 items-center gap-1.5">
                        <PartyChip party={e.from} onClick={() => setOpenParty(e.from)} />
                        <span className="text-muted shrink-0">→</span>
                        <PartyChip party={e.to} onClick={() => setOpenParty(e.to)} />
                      </div>
                    </td>
                    <td className="font-ui text-muted px-2 py-2.5 text-[12px]">{METHOD_LABEL[e.method] ?? e.method}</td>
                    <td className="px-2 py-2.5">
                      <StatusBadge status={e.status} />
                    </td>
                    <td
                      className={cn(
                        'px-4 py-2.5 text-right text-[13px] font-semibold whitespace-nowrap tabular-nums',
                        (e.status === 'void' || e.status === 'rejected') && 'text-muted line-through',
                      )}
                    >
                      <span className="inline-flex items-center justify-end gap-1.5">
                        {e.hasProof && (
                          <span
                            title="InstaPay screenshot attached — click to inspect"
                            className="border-border bg-surface text-muted hover:border-accent/50 hover:text-accent inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors"
                          >
                            <Eye className="h-3 w-3" />
                          </span>
                        )}
                        <span>{money(e.amountMinor)}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list && list.total > 0 && (
          <div className="font-ui border-border text-muted flex flex-wrap items-center gap-3 border-t px-4 py-3 text-[12px]">
            <span>
              {list.offset + 1}–{Math.min(list.offset + list.limit, list.total)} of {list.total} · money moved in these results:{' '}
              <b className="text-text tabular-nums">{money(list.moved)}</b>
            </span>
            <div className="ml-auto flex gap-1.5">
              <button
                type="button"
                disabled={list.offset === 0}
                onClick={() => setOffset(Math.max(0, list.offset - list.limit))}
                className="border-border hover:bg-surface-2 rounded-lg border px-2.5 py-1.5 font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={list.offset + list.limit >= list.total}
                onClick={() => setOffset(list.offset + list.limit)}
                className="border-border hover:bg-surface-2 rounded-lg border px-2.5 py-1.5 font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Housekeeping */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Import past payments" sub="Room plans, therapy and paid enrollments recorded before the ledger existed. Safe to run more than once.">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void sync()}
            className="font-ui border-border hover:bg-surface-2 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold disabled:opacity-60"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Importing…' : 'Import now'}
          </button>
        </Card>
        <Card title="Cashflow activity log" sub="Unlocks, exports, records and status changes by admins.">
          {audit === null ? (
            <button
              type="button"
              onClick={() => moneyApi<typeof audit>('/audit').then(setAudit).catch(guard)}
              className="font-ui border-border hover:bg-surface-2 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold"
            >
              <History size={14} /> Show log
            </button>
          ) : audit.length === 0 ? (
            <p className="font-ui text-muted text-[12.5px]">No activity yet.</p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto">
              {audit.map((a, i) => (
                <li key={i} className="font-ui flex gap-2 text-[12px]">
                  <span className="text-muted w-36 shrink-0 tabular-nums">{dateTime(a.created_at)}</span>
                  <span className="min-w-0">
                    <b>{AUDIT_LABEL[a.action] ?? a.action}</b>
                    <span className="text-muted">
                      {' '}
                      · {a.actor ?? 'Unknown'}
                      {a.target ? ` · ${a.target}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      {summary?.truncated && (
        <p className="font-ui text-muted text-[12px]">This period has more than 50,000 records; charts show the first 50,000. Narrow the period for exact charts. The table and CSV are complete.</p>
      )}

      {openEntry !== null && (
        <EntryDrawer
          id={openEntry}
          onClose={() => setOpenEntry(null)}
          onChanged={refresh}
          onLocked={onLocked}
          onParty={(p) => {
            setOpenEntry(null)
            setOpenParty(p)
          }}
        />
      )}
      {openParty && (
        <PartyDrawer
          party={openParty}
          onClose={() => setOpenParty(null)}
          onLocked={onLocked}
          onEntry={(id) => {
            setOpenParty(null)
            setOpenEntry(id)
          }}
        />
      )}
      {recording && (
        <RecordEntryModal
          onClose={() => setRecording(false)}
          onSaved={(ref) => {
            setRecording(false)
            push(`Recorded ${ref}.`)
            refresh()
          }}
        />
      )}
    </div>
  )
}

const AUDIT_LABEL: Record<string, string> = {
  'money.unlock': 'Unlocked money',
  'money.unlock_failed': 'Failed unlock attempt',
  'money.entry': 'Recorded a transaction',
  'money.status': 'Changed a status',
  'money.export': 'Exported CSV',
  'money.sync': 'Imported past payments',
}

function Kpi({
  icon,
  label,
  value,
  sub,
  tone,
  dot,
}: {
  icon: ReactNode
  label: string
  value: string | null
  sub?: string | null | false
  tone?: 'good' | 'bad' | 'warn'
  dot?: string
}) {
  return (
    <div className="border-border bg-surface/80 rounded-card border p-4">
      <p className="font-ui text-muted flex items-center gap-1.5 text-[12px] font-medium">
        {dot ? <span className="h-2 w-2 rounded-full" style={{ background: dot }} /> : <span className="text-muted">{icon}</span>}
        {label}
      </p>
      {value === null ? (
        <div className="bg-surface-2 mt-2 h-7 w-32 animate-pulse rounded" />
      ) : (
        <p
          className={cn(
            'mt-1.5 text-[22px] leading-tight font-semibold tabular-nums',
            tone === 'bad' && 'text-danger',
            tone === 'good' && 'text-text',
          )}
        >
          {value}
        </p>
      )}
      {sub && (
        <p className={cn('font-ui mt-1 text-[11.5px]', tone === 'warn' ? 'text-amber-700 dark:text-amber-300' : 'text-muted')}>{sub}</p>
      )}
    </div>
  )
}

function Card({ title, sub, className, children }: { title: string; sub?: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn('border-border bg-surface/80 rounded-card border p-4', className)}>
      <h2 className="text-[16px] font-semibold">{title}</h2>
      {sub && <p className="font-ui text-muted mt-0.5 mb-3 text-[12px]">{sub}</p>}
      {!sub && <div className="mb-3" />}
      {children}
    </section>
  )
}

function Skeleton({ h }: { h: number }) {
  return <div className="bg-surface-2/70 animate-pulse rounded-xl" style={{ height: h }} />
}

function Select({
  value,
  onChange,
  label,
  all,
  options,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  all: string
  options: [string, string][]
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="border-border bg-bg font-ui rounded-lg border px-2.5 py-2 text-[12.5px]"
    >
      <option value="">{all}</option>
      {options.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  )
}
