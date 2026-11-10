import { useEffect, useState } from 'react'

/**
 * Traceability watermark for protected video.
 *
 * Shows the signed-in student's stable public ID plus a timestamp. The moving
 * label makes casual cropping harder; the static corner badge survives a crop
 * of the centre. This is a deterrent, not DRM: anything rendered in a browser
 * can be removed by a determined user. The value is that a leaked recording
 * identifies the account it came from.
 */
export default function SecurityWatermark({
  code,
  context,
}: {
  code: string
  context?: string
}) {
  const [pos, setPos] = useState({ x: 8, y: 72, rot: -8 })
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let alive = true
    let timer = 0
    const tick = () => {
      if (!alive) return
      setPos({
        x: 5 + Math.random() * 80,
        y: 8 + Math.random() * 76,
        rot: -14 + Math.random() * 28,
      })
      setNow(new Date())
      timer = window.setTimeout(tick, 8000 + Math.random() * 4000)
    }
    timer = window.setTimeout(tick, 500)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [])

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden">
      <div className="absolute top-2.5 left-2.5 rounded-md border border-white/10 bg-black/35 px-2 py-1 font-mono text-[10px] font-semibold tracking-[0.08em] text-white/70 backdrop-blur-sm">
        {code}
        {context ? <span className="text-white/45"> · {context}</span> : null}
      </div>
      <span
        className="absolute font-mono text-[13px] font-bold whitespace-nowrap text-white/30 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
        style={{ left: `${pos.x}%`, top: `${pos.y}%`, transform: `rotate(${pos.rot}deg)` }}
      >
        {code} · {now.toLocaleString()}
      </span>
    </div>
  )
}
