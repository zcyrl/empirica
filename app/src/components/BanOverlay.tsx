import { useBanStore } from '../store/banStore'
import { ShieldOff, Mail } from 'lucide-react'

/** Full-screen notice shown when the API reports a suspended account. */
export default function BanOverlay() {
  const { banned, reason, contact } = useBanStore()
  if (!banned) return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
      <div className="border-border bg-surface w-full max-w-md rounded-2xl border p-7 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/15 text-red-500">
          <ShieldOff size={26} />
        </div>
        <h1 className="mt-4 text-[22px] font-semibold">Account suspended</h1>
        <p className="font-ui mt-2 text-[13.5px] leading-relaxed text-muted">
          Your access to Empirica has been suspended by an administrator.
        </p>
        {reason && (
          <div className="border-border bg-bg mt-4 rounded-xl border p-3.5 text-left">
            <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">Reason</p>
            <p className="mt-1 text-[13.5px] leading-relaxed">{reason}</p>
          </div>
        )}
        <a
          href={`mailto:${contact}?subject=Empirica%20account%20suspension%20appeal`}
          className="bg-accent hover:bg-accent-hover font-ui mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13.5px] font-semibold text-white dark:text-bg"
        >
          <Mail size={15} /> Contact {contact}
        </a>
      </div>
    </div>
  )
}
