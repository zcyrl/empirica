import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, ExternalLink, Image as ImageIcon, Loader2, Receipt, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import {
  KIND_LABEL,
  METHOD_LABEL,
  PARTY_LABEL,
  PARTY_VAR,
  STATUS_META,
  LockedError,
  dateTime,
  money,
  moneyApi,
  type Entry,
  type EntryKind,
  type EntryStatus,
  type Party,
  type PartyType,
} from './format'

export function StatusBadge({ status }: { status: EntryStatus }) {
  const m = STATUS_META[status]
  return (
    <span className={cn('font-ui inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold', m.tone)}>
      {m.label}
    </span>
  )
}

export function PartyChip({ party, onClick }: { party: Party; onClick?: () => void }) {
  const clickable = !!onClick && (party.type === 'platform' || !!party.id)
  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={onClick}
      title={PARTY_LABEL[party.type]}
      className="font-ui inline-flex max-w-full min-w-0 items-center gap-1.5 text-left text-[12.5px] disabled:cursor-default enabled:hover:underline"
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PARTY_VAR[party.type] }} />
      <span className="truncate">{party.label}</span>
    </button>
  )
}

function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        className="border-border bg-surface flex h-full w-full max-w-[520px] flex-col border-l shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-border flex items-center gap-3 border-b px-5 py-4">
          <div className="min-w-0 flex-1">{title}</div>
          <button type="button" aria-label="Close" onClick={onClose} className="hover:bg-surface-2 rounded-lg p-2">
            <X size={17} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>
  )
}

const NEXT: Record<EntryStatus, { to: EntryStatus; label: string; danger?: boolean }[]> = {
  pending: [
    { to: 'confirmed', label: 'Mark confirmed' },
    { to: 'rejected', label: 'Reject', danger: true },
    { to: 'void', label: 'Void', danger: true },
  ],
  confirmed: [
    { to: 'refunded', label: 'Mark refunded' },
    { to: 'void', label: 'Void', danger: true },
  ],
  rejected: [],
  refunded: [],
  void: [],
}

interface EntryDetail {
  entry: Entry
  events: { from: string | null; to: string; note: string | null; at: number; actor: string }[]
}

export function EntryDrawer({
  id,
  onClose,
  onChanged,
  onParty,
  onLocked,
}: {
  id: number
  onClose: () => void
  onChanged: () => void
  onParty: (p: Party) => void
  onLocked: () => void
}) {
  const [data, setData] = useState<EntryDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [action, setAction] = useState<EntryStatus | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [zoomProof, setZoomProof] = useState(false)
  const [proofFailed, setProofFailed] = useState(false)

  const load = () =>
    moneyApi<EntryDetail>(`/entries/${id}`)
      .then((res) => {
        setData(res)
        setProofFailed(false)
      })
      .catch((e) => (e instanceof LockedError ? onLocked() : setError(e.message)))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const apply = async () => {
    if (!action) return
    setBusy(true)
    setError(null)
    try {
      await moneyApi(`/entries/${id}/status`, { method: 'POST', body: JSON.stringify({ status: action, note }) })
      setAction(null)
      setNote('')
      await load()
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update.')
    } finally {
      setBusy(false)
    }
  }

  const e = data?.entry
  return (
    <Drawer
      onClose={onClose}
      title={
        <>
          <p className="font-ui text-muted text-[11.5px]">Transaction</p>
          <p className="truncate font-mono text-[15px] font-semibold">{e?.ref ?? '…'}</p>
        </>
      }
    >
      {!data ? (
        error ? (
          <p className="font-ui text-danger text-[13px]">{error}</p>
        ) : (
          <Loader2 className="text-muted mx-auto mt-10 animate-spin" />
        )
      ) : (
        <div className="space-y-5">
          <div>
            <p className={cn('text-[30px] leading-none font-semibold tabular-nums', e!.status === 'void' && 'text-muted line-through')}>
              {money(e!.amountMinor)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={e!.status} />
              <span className="font-ui text-muted text-[12px]">
                {KIND_LABEL[e!.kind]} · {METHOD_LABEL[e!.method] ?? e!.method}
              </span>
            </div>
          </div>

          <div className="border-border bg-bg/60 rounded-xl border p-3">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="min-w-0">
                <p className="font-ui text-muted text-[10.5px] font-semibold uppercase">From</p>
                <PartyChip party={e!.from} onClick={() => onParty(e!.from)} />
                <p className="font-ui text-muted text-[10.5px]">{PARTY_LABEL[e!.from.type]}</p>
              </div>
              <ArrowRight size={16} className="text-muted" />
              <div className="min-w-0">
                <p className="font-ui text-muted text-[10.5px] font-semibold uppercase">To</p>
                <PartyChip party={e!.to} onClick={() => onParty(e!.to)} />
                <p className="font-ui text-muted text-[10.5px]">{PARTY_LABEL[e!.to.type]}</p>
              </div>
            </div>
          </div>

          <dl className="font-ui grid grid-cols-[130px_1fr] gap-y-2 text-[12.5px]">
            <dt className="text-muted">When</dt>
            <dd>{dateTime(e!.occurredAt)}</dd>
            <dt className="text-muted">Recorded</dt>
            <dd>{dateTime(e!.createdAt)}</dd>
            {e!.reference && (
              <>
                <dt className="text-muted">External reference</dt>
                <dd className="font-mono break-all">{e!.reference}</dd>
              </>
            )}
            {e!.source && (
              <>
                <dt className="text-muted">Source</dt>
                <dd className="break-all">
                  {e!.source.type} #{e!.source.id}
                </dd>
              </>
            )}
            {e!.note && (
              <>
                <dt className="text-muted">Note</dt>
                <dd className="whitespace-pre-wrap">{e!.note}</dd>
              </>
            )}
          </dl>

          {e!.hasProof && (
            <div className="border-border bg-bg/60 rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="font-ui text-muted inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase">
                  <Receipt size={13} className="text-accent" />
                  InstaPay Transfer Screenshot
                </p>
                <a
                  href={`/api/admin/money/entries/${e!.id}/proof`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-ui text-accent inline-flex items-center gap-1 text-[11.5px] font-semibold hover:underline"
                >
                  Open full <ExternalLink size={11} />
                </a>
              </div>
              {e!.senderNumber && (
                <p className="font-ui text-muted mb-2 text-[11.5px]">
                  Sent from{' '}
                  <span className="text-text font-mono">{e!.senderNumber}</span>
                </p>
              )}
              {proofFailed ? (
                <p className="font-ui text-muted py-4 text-center text-[12px]">
                  Screenshot could not be loaded (re-unlock cashflow if your 15-minute session expired).
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setZoomProof(true)}
                  className="group relative block w-full overflow-hidden rounded-lg border border-border/80 bg-black/20"
                  title="Click to enlarge screenshot"
                >
                  <img
                    src={`/api/admin/money/entries/${e!.id}/proof`}
                    alt={`InstaPay receipt for ${e!.ref}`}
                    onError={() => setProofFailed(true)}
                    className="mx-auto max-h-64 w-full object-contain transition-transform group-hover:scale-[1.01]"
                  />
                  <span className="font-ui bg-surface/90 text-text border-border/80 absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold shadow-xs">
                    <ImageIcon size={11} /> Click to enlarge
                  </span>
                </button>
              )}
              {zoomProof && (
                <div
                  className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
                  onClick={() => setZoomProof(false)}
                >
                  <div
                    className="border-border bg-surface max-h-[92vh] w-full max-w-3xl overflow-auto rounded-2xl border p-4 shadow-2xl"
                    onClick={(ev) => ev.stopPropagation()}
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <p className="font-serif text-[17px] font-semibold">
                        InstaPay Screenshot · {e!.ref}
                      </p>
                      <button
                        type="button"
                        onClick={() => setZoomProof(false)}
                        className="text-muted hover:text-text rounded-lg p-1.5"
                      >
                        <X size={18} />
                      </button>
                    </div>
                    <img
                      src={`/api/admin/money/entries/${e!.id}/proof`}
                      alt={`Full InstaPay receipt for ${e!.ref}`}
                      className="mx-auto max-h-[78vh] rounded-xl object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <p className="font-ui text-muted mb-2 text-[11px] font-semibold uppercase">History</p>
            <ol className="border-border space-y-3 border-l pl-4">
              {data.events.map((ev, i) => (
                <li key={i} className="relative">
                  <span className="bg-accent absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full" />
                  <p className="font-ui text-[12.5px]">
                    {ev.from ? (
                      <>
                        {STATUS_META[ev.from as EntryStatus]?.label ?? ev.from} → <b>{STATUS_META[ev.to as EntryStatus]?.label ?? ev.to}</b>
                      </>
                    ) : (
                      <>
                        Recorded as <b>{STATUS_META[ev.to as EntryStatus]?.label ?? ev.to}</b>
                      </>
                    )}
                  </p>
                  <p className="font-ui text-muted text-[11px]">
                    {dateTime(ev.at)} · {ev.actor}
                    {ev.note && ev.note !== 'created' ? ` · “${ev.note}”` : ''}
                  </p>
                </li>
              ))}
            </ol>
          </div>

          {NEXT[e!.status].length > 0 && (
            <div className="border-border border-t pt-4">
              <p className="font-ui text-muted mb-2 text-[11px] font-semibold uppercase">Change status</p>
              <div className="flex flex-wrap gap-2">
                {NEXT[e!.status].map((n) => (
                  <button
                    key={n.to}
                    type="button"
                    onClick={() => setAction(action === n.to ? null : n.to)}
                    className={cn(
                      'font-ui rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                      action === n.to
                        ? n.danger
                          ? 'bg-danger border-danger text-white'
                          : 'bg-accent border-accent text-white dark:text-bg'
                        : 'border-border hover:bg-surface-2',
                    )}
                  >
                    {n.label}
                  </button>
                ))}
              </div>
              {action && (
                <div className="mt-3 space-y-2">
                  <textarea
                    value={note}
                    onChange={(ev) => setNote(ev.target.value)}
                    rows={2}
                    maxLength={1000}
                    placeholder={action === 'confirmed' ? 'Note (optional)' : 'Reason (required)'}
                    className="border-border bg-bg font-ui focus:border-accent w-full rounded-lg border px-3 py-2 text-[12.5px] outline-none"
                  />
                  <p className="font-ui text-muted text-[11px]">
                    Amounts and parties can never be edited. Status changes are permanent and recorded with your name.
                  </p>
                  <button
                    type="button"
                    disabled={busy || (action !== 'confirmed' && !note.trim())}
                    onClick={() => void apply()}
                    className="font-ui bg-accent hover:bg-accent-hover dark:text-bg rounded-lg px-3 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
                  >
                    {busy ? 'Saving…' : `Confirm: ${STATUS_META[action].label}`}
                  </button>
                </div>
              )}
              {error && <p className="font-ui text-danger mt-2 text-[12px]">{error}</p>}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}

interface Statement {
  party: Party
  received: number
  paid: number
  pending: number
  count: number
  entries: Entry[]
}

export function PartyDrawer({
  party,
  onClose,
  onEntry,
  onLocked,
}: {
  party: Party
  onClose: () => void
  onEntry: (id: number) => void
  onLocked: () => void
}) {
  const [data, setData] = useState<Statement | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const q = new URLSearchParams({ type: party.type, ...(party.id ? { id: party.id } : {}) })
    moneyApi<Statement>(`/party?${q}`)
      .then(setData)
      .catch((e) => (e instanceof LockedError ? onLocked() : setError(e.message)))
  }, [party, onLocked])
  return (
    <Drawer
      onClose={onClose}
      title={
        <>
          <p className="font-ui text-muted flex items-center gap-1.5 text-[11.5px]">
            <span className="h-2 w-2 rounded-full" style={{ background: PARTY_VAR[party.type] }} />
            {PARTY_LABEL[party.type]} statement
          </p>
          <p className="truncate text-[17px] font-semibold">{data?.party.label ?? party.label}</p>
        </>
      }
    >
      {!data ? (
        error ? (
          <p className="font-ui text-danger text-[13px]">{error}</p>
        ) : (
          <Loader2 className="text-muted mx-auto mt-10 animate-spin" />
        )
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[
              ['Received', data.received],
              ['Paid', data.paid],
              ['Pending', data.pending],
            ].map(([l, v]) => (
              <div key={l as string} className="border-border bg-bg/60 rounded-xl border p-3">
                <p className="font-ui text-muted text-[11px]">{l}</p>
                <p className="text-[15px] font-semibold tabular-nums">{money(v as number)}</p>
              </div>
            ))}
          </div>
          <p className="font-ui text-muted text-[11.5px]">
            {data.count} {data.count === 1 ? 'record' : 'records'}
            {data.count > data.entries.length ? ` · showing the latest ${data.entries.length}` : ''}
          </p>
          <ul className="divide-border divide-y">
            {data.entries.map((e) => {
              const incoming = e.to.type === party.type && (party.type === 'platform' || e.to.id === party.id)
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => onEntry(e.id)} className="hover:bg-surface-2 -mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-lg px-2 py-2.5 text-left">
                    <div className="min-w-0 flex-1">
                      <p className="font-ui truncate text-[12.5px] font-medium">
                        {incoming ? `From ${e.from.label}` : `To ${e.to.label}`}
                      </p>
                      <p className="font-ui text-muted text-[11px]">
                        {KIND_LABEL[e.kind]} · {dateTime(e.occurredAt)}
                        {e.hasProof && (
                          <span className="text-accent ml-1.5 inline-flex items-center gap-0.5 font-semibold">
                            · <Receipt size={10} /> Screenshot
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={cn(
                          'text-[13px] font-semibold tabular-nums',
                          e.status === 'void' || e.status === 'rejected' ? 'text-muted line-through' : '',
                        )}
                      >
                        {incoming ? '+' : '−'}
                        {money(e.amountMinor)}
                      </p>
                      <StatusBadge status={e.status} />
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Drawer>
  )
}

/* ───────────────────────────── record entry ───────────────────────────── */

const PRESETS: Record<string, { from: PartyType; to: PartyType; hint: string }> = {
  expense: { from: 'platform', to: 'external', hint: 'Money Empirica spent — hosting, email, domain, ads…' },
  income: { from: 'external', to: 'platform', hint: 'Money Empirica received outside the app.' },
  refund: { from: 'teacher', to: 'student', hint: 'Money returned to a student.' },
  payout: { from: 'platform', to: 'teacher', hint: 'Money Empirica paid to a teacher or therapist.' },
  course_payment: { from: 'student', to: 'teacher', hint: 'A course payment made outside the app.' },
  plan_payment: { from: 'teacher', to: 'platform', hint: 'A room plan payment.' },
  therapy_payment: { from: 'student', to: 'therapist', hint: 'A therapy payment made outside the app.' },
  adjustment: { from: 'platform', to: 'external', hint: 'A correction. Prefer void + a new entry when possible.' },
}

function PartyPicker({ label, value, onChange }: { label: string; value: Party; onChange: (p: Party) => void }) {
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState<{ id: string; label: string; hint?: string }[]>([])
  useEffect(() => {
    if (value.type === 'platform' || value.type === 'external') return
    const t = setTimeout(() => {
      moneyApi<{ id: string; label: string; hint?: string }[]>(`/parties?type=${value.type}&q=${encodeURIComponent(q)}`)
        .then(setOpts)
        .catch(() => setOpts([]))
    }, 200)
    return () => clearTimeout(t)
  }, [q, value.type])
  return (
    <div className="space-y-1.5">
      <p className="font-ui text-muted text-[12px] font-semibold">{label}</p>
      <select
        value={value.type}
        onChange={(e) => {
          const type = e.target.value as PartyType
          onChange({ type, id: null, label: type === 'platform' ? 'Empirica' : '' })
          setQ('')
        }}
        className="border-border bg-bg font-ui w-full rounded-lg border px-2.5 py-2 text-[12.5px]"
      >
        {(Object.keys(PARTY_LABEL) as PartyType[]).map((t) => (
          <option key={t} value={t}>
            {PARTY_LABEL[t]}
          </option>
        ))}
      </select>
      {value.type === 'external' && (
        <input
          value={value.label}
          onChange={(e) => onChange({ ...value, label: e.target.value })}
          maxLength={160}
          placeholder="Name, e.g. Cloudflare"
          className="border-border bg-bg font-ui focus:border-accent w-full rounded-lg border px-2.5 py-2 text-[12.5px] outline-none"
        />
      )}
      {(value.type === 'student' || value.type === 'teacher' || value.type === 'therapist') && (
        <>
          <input
            value={value.id ? value.label : q}
            onChange={(e) => {
              setQ(e.target.value)
              if (value.id) onChange({ ...value, id: null, label: '' })
            }}
            placeholder={value.type === 'student' ? 'Search name, email or EMP- ID' : 'Search name'}
            className="border-border bg-bg font-ui focus:border-accent w-full rounded-lg border px-2.5 py-2 text-[12.5px] outline-none"
          />
          {!value.id && opts.length > 0 && (
            <ul className="border-border bg-surface max-h-36 overflow-y-auto rounded-lg border">
              {opts.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => onChange({ ...value, id: o.id, label: o.label })}
                    className="font-ui hover:bg-surface-2 w-full px-2.5 py-1.5 text-left text-[12px]"
                  >
                    {o.label}
                    {o.hint && <span className="text-muted"> · {o.hint}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

export function RecordEntryModal({ onClose, onSaved }: { onClose: () => void; onSaved: (ref: string) => void }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' })
  const [kind, setKind] = useState<EntryKind>('expense')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [from, setFrom] = useState<Party>({ type: 'platform', id: null, label: 'Empirica' })
  const [to, setTo] = useState<Party>({ type: 'external', id: null, label: '' })
  const [method, setMethod] = useState('instapay')
  const [status, setStatus] = useState<'confirmed' | 'pending'>('confirmed')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const pickKind = (k: EntryKind) => {
    setKind(k)
    const p = PRESETS[k]
    setFrom({ type: p.from, id: null, label: p.from === 'platform' ? 'Empirica' : '' })
    setTo({ type: p.to, id: null, label: p.to === 'platform' ? 'Empirica' : '' })
  }

  const save = async () => {
    setError(null)
    setBusy(true)
    try {
      // Today means now; another day means noon in Cairo (avoids timezone day-shifts).
      const occurredAt = date === today ? Date.now() : new Date(`${date}T12:00:00+02:00`).getTime()
      const res = await moneyApi<{ ref: string }>('/entries', {
        method: 'POST',
        body: JSON.stringify({ kind, amount, from, to, method, status, occurredAt, reference, note }),
      })
      onSaved(res.ref)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const field = 'border-border bg-bg font-ui focus:border-accent w-full rounded-lg border px-2.5 py-2 text-[12.5px] outline-none'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Record a transaction"
        className="border-border bg-surface max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[19px] font-semibold">Record a transaction</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="hover:bg-surface-2 rounded-lg p-2">
            <X size={17} />
          </button>
        </div>
        <div className="space-y-3.5">
          <label className="font-ui text-muted block text-[12px] font-semibold">
            Type
            <select value={kind} onChange={(e) => pickKind(e.target.value as EntryKind)} className={cn(field, 'mt-1')}>
              {(Object.keys(PRESETS) as EntryKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <span className="text-muted mt-1 block font-normal">{PRESETS[kind].hint}</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="font-ui text-muted block text-[12px] font-semibold">
              Amount (EGP)
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
                placeholder="450.00"
                className={cn(field, 'mt-1 tabular-nums')}
              />
            </label>
            <label className="font-ui text-muted block text-[12px] font-semibold">
              Date
              <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={cn(field, 'mt-1')} />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PartyPicker label="From (paid)" value={from} onChange={setFrom} />
            <PartyPicker label="To (received)" value={to} onChange={setTo} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="font-ui text-muted block text-[12px] font-semibold">
              Method
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={cn(field, 'mt-1')}>
                {Object.entries(METHOD_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="font-ui text-muted block text-[12px] font-semibold">
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value as 'confirmed' | 'pending')} className={cn(field, 'mt-1')}>
                <option value="confirmed">Confirmed (money moved)</option>
                <option value="pending">Pending</option>
              </select>
            </label>
          </div>
          <label className="font-ui text-muted block text-[12px] font-semibold">
            External reference (optional)
            <input value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} placeholder="Invoice or transfer number" className={cn(field, 'mt-1')} />
          </label>
          <label className="font-ui text-muted block text-[12px] font-semibold">
            Note (optional)
            <textarea value={note} maxLength={1000} rows={2} onChange={(e) => setNote(e.target.value)} className={cn(field, 'mt-1')} />
          </label>
          <p className="font-ui text-muted text-[11.5px]">
            Records are permanent: the amount and parties cannot be edited later. Mistakes are fixed by voiding the record with a reason.
          </p>
          {error && <p className="font-ui text-danger text-[12.5px]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="font-ui hover:bg-surface-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !amount}
              onClick={() => void save()}
              className="font-ui bg-accent hover:bg-accent-hover dark:text-bg rounded-lg px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Record'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
