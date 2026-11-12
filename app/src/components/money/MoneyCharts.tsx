import { useMemo, useRef, useState } from 'react'
import { PARTY_LABEL, PARTY_VAR, money, moneyShort, type PartyType, type Summary } from './format'

/**
 * Party colours: the reference categorical palette, validated as a stack in
 * this order (teacher, platform, external, therapist, student) against the
 * app's light (#fdfaf5) and dark (#1e1814) surfaces. Light-mode contrast is
 * below 3:1 for three slots, so every chart has a legend, a tooltip and the
 * transactions table as the text view.
 */
export function MoneyStyles() {
  return (
    <style>{`
      .money-root {
        --m-teacher: #eb6834;
        --m-platform: #1baf7a;
        --m-external: #eda100;
        --m-therapist: #e87ba4;
        --m-student: #2a78d6;
      }
      :where(.dark, [data-theme='dark'], [data-theme='midnight']) .money-root {
        --m-teacher: #d95926;
        --m-platform: #199e70;
        --m-external: #c98500;
        --m-therapist: #d55181;
        --m-student: #3987e5;
      }
    `}</style>
  )
}

const SERIES = [
  { key: 'teachers', label: 'To teachers', color: PARTY_VAR.teacher },
  { key: 'platformIn', label: 'To Empirica', color: PARTY_VAR.platform },
  { key: 'platformOut', label: 'Empirica spending', color: PARTY_VAR.external },
  { key: 'therapists', label: 'To therapists', color: PARTY_VAR.therapist },
  { key: 'other', label: 'Other (refunds…)', color: PARTY_VAR.student },
] as const
type SeriesKey = (typeof SERIES)[number]['key']

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="font-ui text-muted flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px]">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  )
}

const niceMax = (v: number) => {
  if (v <= 0) return 100
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

const bucketLabel = (key: string, bucket: 'day' | 'month') => {
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  return bucket === 'month'
    ? dt.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** Stacked columns: money moved per day/month, split by where it went. */
export function MoneyBars({ data }: { data: Summary }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const series = data.series
  const W = 760
  const H = 240
  const pad = { l: 56, r: 8, t: 10, b: 26 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const totals = series.map((s) => SERIES.reduce((a, k) => a + s[k.key as SeriesKey], 0))
  const max = niceMax(Math.max(0, ...totals))
  const n = Math.max(series.length, 1)
  const slot = iw / n
  const bw = Math.max(2, Math.min(28, slot * 0.68))
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max)
  const labelEvery = Math.ceil(n / 8)
  const empty = totals.every((t) => t === 0)

  return (
    <div ref={wrap} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Money moved over time, stacked by destination">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-border" strokeWidth={1} />
            <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--color-muted)] font-ui text-[10.5px] tabular-nums">
              {moneyShort(t)}
            </text>
          </g>
        ))}
        {series.map((s, i) => {
          const cx = pad.l + slot * i + slot / 2
          let acc = 0
          const parts = SERIES.map((k) => ({ ...k, v: s[k.key as SeriesKey] })).filter((p) => p.v > 0)
          return (
            <g key={s.key} opacity={hover === null || hover === i ? 1 : 0.45}>
              {parts.map((p, j) => {
                const y0 = y(acc)
                acc += p.v
                const y1 = y(acc)
                const h = Math.max(0, y0 - y1 - (j < parts.length - 1 ? 2 : 0)) // 2px surface gap between segments
                const top = j === parts.length - 1
                const r = top ? Math.min(4, bw / 2, h) : 0
                const x = cx - bw / 2
                return (
                  <path
                    key={p.key}
                    fill={p.color}
                    d={
                      r > 0
                        ? `M${x},${y1 + h} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y1 + h} Z`
                        : `M${x},${y1} h${bw} v${h} h${-bw} Z`
                    }
                  />
                )
              })}
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-[var(--color-muted)] font-ui text-[10.5px]">
                  {bucketLabel(s.key, data.bucket)}
                </text>
              )}
              {/* Hit target: the whole column, bigger than the mark. */}
              <rect
                x={pad.l + slot * i}
                y={pad.t}
                width={slot}
                height={ih}
                fill="transparent"
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
              />
            </g>
          )
        })}
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-muted/50" strokeWidth={1} />
      </svg>
      {empty && (
        <p className="font-ui text-muted pointer-events-none absolute inset-0 flex items-center justify-center text-[13px]">
          No confirmed money in this period yet.
        </p>
      )}
      {hover !== null && series[hover] && (
        <div
          className="border-border bg-surface font-ui pointer-events-none absolute top-2 z-10 min-w-[190px] rounded-xl border px-3 py-2 text-[12px] shadow-xl"
          style={{
            left: `clamp(0px, calc(${((pad.l + slot * hover + slot / 2) / W) * 100}% - 95px), calc(100% - 200px))`,
          }}
        >
          <p className="text-text mb-1 font-semibold">{bucketLabel(series[hover].key, data.bucket)}</p>
          {SERIES.map((k) => (
            <p key={k.key} className="text-muted flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px]" style={{ background: k.color }} />
                {k.label}
              </span>
              <span className="text-text tabular-nums">{money(series[hover][k.key as SeriesKey])}</span>
            </p>
          ))}
          <p className="border-border text-text mt-1 flex justify-between border-t pt-1 font-semibold tabular-nums">
            <span>Total</span>
            <span>{money(totals[hover])}</span>
          </p>
        </div>
      )}
      <div className="mt-2">
        <Legend items={SERIES.map((s) => ({ label: s.label, color: s.color }))} />
      </div>
    </div>
  )
}

/** Who pays whom: payers on the left, receivers on the right, band width = money. */
export function MoneyFlow({ data, onPick }: { data: Summary; onPick?: (from: PartyType, to: PartyType) => void }) {
  const [hover, setHover] = useState<string | null>(null)
  const flows = data.flows.filter((f) => f.amount > 0)
  const layout = useMemo(() => {
    const W = 760
    const nodeW = 12
    const gap = 12
    const LABEL = 34 // every node keeps room for its two label lines
    const sum = (list: { amount: number }[]) => list.reduce((a, b) => a + b.amount, 0)
    const total = sum(flows)
    const left = [...new Set(flows.map((f) => f.from))].map((t) => ({ t, v: sum(flows.filter((f) => f.from === t)) })).sort((a, b) => b.v - a.v)
    const right = [...new Set(flows.map((f) => f.to))].map((t) => ({ t, v: sum(flows.filter((f) => f.to === t)) })).sort((a, b) => b.v - a.v)
    const BAND = 220 // pixels shared by all money on one side
    const k = total ? BAND / total : 0
    const slot = (v: number) => Math.max(v * k, 3)
    const height = (side: typeof left) => side.reduce((a, n) => a + Math.max(slot(n.v), LABEL), 0) + gap * Math.max(0, side.length - 1)
    const H = Math.max(240, height(left), height(right)) + 8
    const place = (side: typeof left) => {
      let yy = (H - height(side)) / 2
      return side.map((n) => {
        const h = slot(n.v)
        const room = Math.max(h, LABEL)
        const node = { ...n, y: yy + (room - h) / 2, h, off: 0 }
        yy += room + gap
        return node
      })
    }
    const L = place(left)
    const R = place(right)
    const xL = 150
    const xR = W - 150
    const bands = [...flows]
      .sort((a, b) => b.amount - a.amount)
      .map((f) => {
        const a = L.find((n) => n.t === f.from)!
        const b = R.find((n) => n.t === f.to)!
        const h = Math.max(f.amount * k, 1.5)
        const y0 = a.y + a.off
        const y1 = b.y + b.off
        a.off += h
        b.off += h
        const x0 = xL + nodeW
        const x1 = xR
        const mx = (x0 + x1) / 2
        return {
          key: `${f.from}>${f.to}`,
          f,
          d: `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1} L${x1},${y1 + h} C${mx},${y1 + h} ${mx},${y0 + h} ${x0},${y0 + h} Z`,
          mid: (y0 + y1 + h) / 2,
        }
      })
    return { W, H, L, R, xL, xR, nodeW, bands }
  }, [flows])

  if (!flows.length)
    return <p className="font-ui text-muted py-16 text-center text-[13px]">No confirmed money flows in this period yet.</p>

  const hovered = layout.bands.find((b) => b.key === hover)
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${layout.W} ${layout.H}`} className="block h-auto w-full" role="img" aria-label="Money flow between parties">
        {layout.bands.map((b) => (
          <path
            key={b.key}
            d={b.d}
            fill={PARTY_VAR[b.f.from]}
            opacity={hover === null ? 0.42 : hover === b.key ? 0.75 : 0.12}
            className="cursor-pointer transition-opacity"
            onPointerEnter={() => setHover(b.key)}
            onPointerLeave={() => setHover(null)}
            onClick={() => onPick?.(b.f.from, b.f.to)}
          />
        ))}
        {layout.L.map((n) => (
          <g key={`l-${n.t}`}>
            <rect x={layout.xL} y={n.y} width={layout.nodeW} height={n.h} rx={3} fill={PARTY_VAR[n.t]} />
            <text x={layout.xL - 8} y={n.y + n.h / 2} dy="-0.2em" textAnchor="end" className="fill-[var(--color-text)] font-ui text-[12px] font-semibold">
              {PARTY_LABEL[n.t]}
            </text>
            <text x={layout.xL - 8} y={n.y + n.h / 2} dy="1.05em" textAnchor="end" className="fill-[var(--color-muted)] font-ui text-[11px] tabular-nums">
              {moneyShort(n.v)} EGP
            </text>
          </g>
        ))}
        {layout.R.map((n) => (
          <g key={`r-${n.t}`}>
            <rect x={layout.xR} y={n.y} width={layout.nodeW} height={n.h} rx={3} fill={PARTY_VAR[n.t]} />
            <text x={layout.xR + layout.nodeW + 8} y={n.y + n.h / 2} dy="-0.2em" className="fill-[var(--color-text)] font-ui text-[12px] font-semibold">
              {PARTY_LABEL[n.t]}
            </text>
            <text x={layout.xR + layout.nodeW + 8} y={n.y + n.h / 2} dy="1.05em" className="fill-[var(--color-muted)] font-ui text-[11px] tabular-nums">
              {moneyShort(n.v)} EGP
            </text>
          </g>
        ))}
      </svg>
      {hovered && (
        <div
          className="border-border bg-surface font-ui pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-xl border px-3 py-2 text-[12px] shadow-xl"
          style={{ top: `${(hovered.mid / layout.H) * 100}%` }}
        >
          <p className="text-text font-semibold">
            {PARTY_LABEL[hovered.f.from]} → {PARTY_LABEL[hovered.f.to]}
          </p>
          <p className="text-muted tabular-nums">
            {money(hovered.f.amount)} · {hovered.f.count} {hovered.f.count === 1 ? 'payment' : 'payments'}
          </p>
        </div>
      )}
    </div>
  )
}

/** Horizontal bars for a ranked list (single hue: magnitude only). */
export function RankList({
  items,
  color,
  empty,
  onPick,
}: {
  items: { id: string; label: string; amount: number; count: number; hint?: string }[]
  color: string
  empty: string
  onPick?: (id: string) => void
}) {
  const max = Math.max(1, ...items.map((i) => i.amount))
  if (!items.length) return <p className="font-ui text-muted py-6 text-center text-[12.5px]">{empty}</p>
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.id}>
          <button
            type="button"
            disabled={!onPick}
            onClick={() => onPick?.(i.id)}
            className="group w-full text-left disabled:cursor-default"
          >
            <div className="font-ui flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="text-text truncate font-medium group-enabled:group-hover:underline">{i.label}</span>
              <span className="text-text shrink-0 tabular-nums">{money(i.amount)}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="bg-surface-2 h-1.5 flex-1 overflow-hidden rounded-full">
                <div className="h-full rounded-full" style={{ width: `${(i.amount / max) * 100}%`, background: color }} />
              </div>
              <span className="font-ui text-muted w-16 shrink-0 text-right text-[10.5px]">
                {i.count} {i.count === 1 ? 'payment' : 'payments'}
              </span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}
