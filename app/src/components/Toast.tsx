import { CheckCircle2, XCircle } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useToastStore } from '../store/toastStore'

export default function Toast() {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  // On the full-screen board the bottom edge holds the toolbar, so toasts go on top.
  const board = useLocation().pathname.startsWith('/board/')
  if (toasts.length === 0) return null
  return (
    <div
      className={`pointer-events-none fixed left-1/2 z-50 flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2 ${board ? 'top-16' : 'bottom-5'}`}
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className={`${cn2(t)}${board ? ' bg-surface/95' : ''}`}
        >
          {t.kind === 'ok' ? <CheckCircle2 size={17} className="shrink-0" /> : <XCircle size={17} className="shrink-0" />}
          <span className="flex-1 text-left">{t.text}</span>
        </button>
      ))}
    </div>
  )
}

function cn2(t: { kind: 'ok' | 'err' }) {
  const base =
    'animate-toast-in font-ui pointer-events-auto flex items-center gap-2.5 rounded-xl border px-4 py-3 text-[13.5px] font-medium shadow-lg backdrop-blur-sm cursor-pointer'
  const tone =
    t.kind === 'ok'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
      : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
  return `${base} ${tone}`
}
