import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import type { AdminCourse } from '../lib/types'

/** Admin: choose which courses an assistant helps with. */
export default function AssistantCourses({
  userId,
  courses,
  onClose,
}: {
  userId: string
  courses: AdminCourse[]
  onClose: () => void
}) {
  const push = useToastStore((s) => s.push)
  const [picked, setPicked] = useState<Set<number> | null>(null)
  const [busy, setBusy] = useState(false)
  const url = `/api/admin/users/${userId}/assistant-courses`

  useEffect(() => {
    api<{ courseIds: number[] }>(url)
      .then((r) => setPicked(new Set(r.courseIds)))
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Could not load the assistant’s courses.', 'err')
        onClose()
      })
    // Load once per opened panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const save = async () => {
    setBusy(true)
    try {
      await api(url, { method: 'PUT', body: JSON.stringify({ courseIds: [...picked!] }) })
      push(`Saved. This assistant now helps with ${picked!.size} ${picked!.size === 1 ? 'course' : 'courses'}.`)
      onClose()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not save.', 'err')
      setBusy(false)
    }
  }

  return (
    <div className="border-border bg-surface-2/40 font-ui border-t px-4 py-3">
      <p className="text-[13px] font-semibold">Courses this assistant helps with</p>
      <p className="text-muted mt-0.5 text-[12px]">
        They can see enrolled students, set and mark homework, and schedule sessions there. They never see payments or contact details.
      </p>
      <div className="mt-2 max-h-64 overflow-y-auto">
        {picked === null ? (
          <p className="text-muted py-2 text-[12.5px]">Loading…</p>
        ) : (
          courses.map((c) => (
            <label key={c.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px]">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} className="accent-accent h-4 w-4 shrink-0" />
              <span className="min-w-0">
                {c.name} <span className="text-muted">— {c.teacherName}</span>
              </span>
            </label>
          ))
        )}
      </div>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy || picked === null}
          onClick={() => void save()}
          className="bg-accent hover:bg-accent-hover dark:text-bg min-h-10 cursor-pointer rounded-lg px-4 text-[12.5px] font-semibold text-white disabled:opacity-60"
        >
          Save courses
        </button>
        <button type="button" onClick={onClose} className="border-border text-muted hover:text-text min-h-10 cursor-pointer rounded-lg border px-3 text-[12.5px] font-semibold">
          Cancel
        </button>
      </div>
    </div>
  )
}
