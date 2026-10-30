import Logo from './Logo'

export default function Splash() {
  return (
    <div className="flex h-full items-center justify-center bg-bg">
      <div className="flex flex-col items-center gap-4">
        <div className="animate-pulse">
          <Logo size={64} />
        </div>
        <p className="font-ui text-[13px] tracking-wide text-muted">Loading Empirica…</p>
      </div>
    </div>
  )
}
