import { useEffect, useRef, useState } from 'react'
import { Bell, CheckCheck } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { cn } from '../lib/cn'
import { formatCairoDateTime } from '../lib/payments'
import { useNotificationStore, initNotifications } from '../store/notificationStore'

export default function NotificationBell({ mobile = false }: { mobile?: boolean }) {
  const navigate = useNavigate()
  const items = useNotificationStore((s) => s.items)
  const unread = useNotificationStore((s) => s.unread)
  const markRead = useNotificationStore((s) => s.markRead)
  const refresh = useNotificationStore((s) => s.refresh)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    initNotifications()
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const openItem = async (id: number, link: string | null, readAt: number | null) => {
    setOpen(false)
    if (!readAt) {
      try {
        await markRead([id])
      } catch {
        /* navigation still works */
      }
    }
    if (link) navigate(link)
  }

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'relative rounded-lg p-1.5 text-muted transition-colors hover:bg-accent-soft hover:text-accent cursor-pointer',
          open && 'bg-accent-soft text-accent',
          mobile && 'flex w-11 shrink-0 flex-col items-center justify-center py-2.5',
        )}
        title="Notifications"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Bell size={17} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Notifications"
          className={cn(
            'animate-fade-up z-[80] overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl',
            mobile
              ? 'fixed inset-x-2 bottom-[calc(4.4rem+env(safe-area-inset-bottom))] w-auto'
              : 'absolute right-0 top-full mt-2 w-80',
          )}
        >
          <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
            <div>
              <p className="text-[13px] font-semibold">Notifications</p>
              <p className="font-ui text-[10.5px] text-muted">
                {unread > 0 ? `${unread} unread` : 'You are all caught up'}
              </p>
            </div>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void markRead([], true)}
                className="font-ui inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-accent hover:bg-accent/10"
              >
                <CheckCheck size={13} /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 ? (
              <p className="font-ui px-4 py-8 text-center text-[12.5px] text-muted">
                No notifications yet.
              </p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  role="menuitem"
                  onClick={() => void openItem(n.id, n.link, n.readAt)}
                  className={cn(
                    'block w-full border-b border-border/50 px-3.5 py-3 text-left transition-colors last:border-0 hover:bg-accent-soft/60',
                    !n.readAt && 'bg-accent-soft/35',
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={cn(
                        'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                        n.readAt ? 'bg-transparent' : 'bg-accent',
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold leading-snug">{n.title}</p>
                      {n.body && (
                        <p className="font-ui mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted">
                          {n.body}
                        </p>
                      )}
                      <p className="font-ui mt-1 text-[10px] text-muted/80">
                        {formatCairoDateTime(n.createdAt)}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
