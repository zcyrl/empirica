import { cn } from '../lib/cn'

export default function StatCard({
  label,
  value,
  sub,
  badge,
  icon,
}: {
  label: string
  value: string
  sub?: string
  badge?: string
  icon?: React.ReactNode
}) {
  return (
    <div className="animate-fade-up rounded-card border border-border bg-surface/80 p-6 shadow-xs backdrop-blur-xs">
      <div className="font-ui flex items-center justify-between text-[11.5px] font-bold tracking-[0.12em] text-muted uppercase">
        <span>{label}</span>
        {icon !== undefined ? (
          icon
        ) : badge ? (
          <span className="font-ui rounded-full border border-border px-2 py-0.5 text-[10.5px] font-semibold normal-case">
            {badge}
          </span>
        ) : null}
      </div>
      <p className="mt-3 text-[30px] leading-none font-semibold text-foreground">{value}</p>
      {sub && <p className="font-ui mt-2.5 text-[12px] leading-snug text-muted">{sub}</p>}
    </div>
  )
}
