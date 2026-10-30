import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import { useAuthStore } from '../store/authStore'
import Splash from '../components/Splash'
import { CalendarPlus, ShieldAlert, Video, HeartHandshake } from 'lucide-react'

interface TherapistRow {
  id: number
  name: string
  title: string | null
  bio: string | null
}
interface SlotRow {
  id: number
  startsAt: number
  endsAt: number
}
interface MySession {
  id: number
  startsAt: number
  endsAt: number
  therapistName: string
  meetUri: string | null
}

const fmt = (ts: number) =>
  new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export default function Therapy() {
  const push = useToastStore((s) => s.push)
  const user = useAuthStore((s) => s.user)
  const [therapists, setTherapists] = useState<TherapistRow[] | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [slots, setSlots] = useState<SlotRow[]>([])
  const [mine, setMine] = useState<MySession[]>([])
  const [busy, setBusy] = useState(false)

  const loadMine = () => {
    api<MySession[]>('/api/me/sessions')
      .then(setMine)
      .catch(() => setMine([]))
  }
  useEffect(() => {
    api<TherapistRow[]>('/api/therapists').then(setTherapists).catch(() => setTherapists([]))
    loadMine()
  }, [])

  const openSlots = async (id: number) => {
    if (openId === id) {
      setOpenId(null)
      return
    }
    setOpenId(id)
    setSlots([])
    try {
      setSlots(await api<SlotRow[]>(`/api/therapists/${id}/slots`))
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to load slots', 'err')
    }
  }

  const book = async (slot: SlotRow) => {
    setBusy(true)
    try {
      await api('/api/therapy/book', { method: 'POST', body: JSON.stringify({ slotId: slot.id }) })
      push('Session booked — check "Your sessions" below.')
      setOpenId(null)
      loadMine()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Booking failed', 'err')
    } finally {
      setBusy(false)
    }
  }

  if (!therapists) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Therapy</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Book a private one-to-one session with a verified therapist.
        </p>
      </header>

      {/* Persistent safety banner */}
      <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
        <ShieldAlert size={18} className="text-warn shrink-0" />
        <p className="font-ui text-[13px] font-medium text-amber-700 dark:text-amber-300">
          This service is not for emergencies. If you are in crisis, contact your local emergency
          number immediately.
        </p>
      </div>

      {/* Upcoming sessions */}
      {mine.length > 0 && (
        <>
          <h2 className="mb-3 text-[22px] font-semibold">Your sessions</h2>
          <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {mine.map((s) => {
              const revealAt = s.startsAt - 10 * 60 * 1000
              const revealable = Date.now() >= revealAt && Date.now() <= s.endsAt && s.meetUri
              return (
                <div key={s.id} className="rounded-card border border-border bg-surface/80 p-5">
                  <p className="font-ui text-[11.5px] font-bold tracking-[0.1em] text-muted uppercase">
                    With {s.therapistName}
                  </p>
                  <h3 className="mt-1.5 text-[17px] font-semibold">
                    {fmt(s.startsAt)} → {fmt(s.endsAt)}
                  </h3>
                  {revealable ? (
                    <a
                      href={s.meetUri!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-accent hover:bg-accent-hover font-ui mt-3 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-semibold text-white dark:text-bg"
                    >
                      <Video size={15} /> Join the session
                    </a>
                  ) : (
                    <p className="font-ui mt-3 text-[12.5px] text-muted">
                      🔒 The private join link unlocks 10 minutes before the session starts.
                    </p>
                  )}
                  <p className="font-ui mt-2 text-[11.5px] text-muted/80">
                    Join without signing in, or use an alias — never your real name.
                  </p>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Therapist cards */}
      <h2 className="mb-3 text-[22px] font-semibold">Our therapists</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {therapists.map((t) => (
          <div key={t.id} className="rounded-xl border border-border bg-surface p-4 transition-all hover:border-accent hover:shadow-md">
            <div className="bg-accent/10 text-accent flex h-9 w-9 items-center justify-center rounded-lg">
              <HeartHandshake size={18} />
            </div>
            <h3 className="mt-3 text-[15px] font-semibold">{t.name}</h3>
            {t.title && <p className="font-ui text-[11.5px] text-muted">{t.title}</p>}
            {t.bio && <p className="font-ui mt-1.5 text-[12px] leading-snug text-muted">{t.bio}</p>}
            <button
              type="button"
              onClick={() => openSlots(t.id)}
              className="bg-accent hover:bg-accent-hover font-ui mt-3 flex w-full items-center justify-center gap-2 rounded-lg py-2 text-[12.5px] font-semibold text-white dark:text-bg"
            >
              <CalendarPlus size={14} /> {openId === t.id ? 'Hide slots' : 'Book a session'}
            </button>

            {openId === t.id && (
              <div className="border-border/60 mt-3 divide-y divide-border/60 border-t">
                {slots.length === 0 ? (
                  <p className="font-ui p-3 text-[12px] text-muted">No open slots right now — check back soon.</p>
                ) : (
                  slots.map((s) => (
                    <div key={s.id} className="font-ui flex items-center justify-between gap-2 p-3 text-[12.5px]">
                      <span>{fmt(s.startsAt)}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => book(s)}
                        className="text-accent shrink-0 font-semibold hover:underline disabled:opacity-50"
                      >
                        Book
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
