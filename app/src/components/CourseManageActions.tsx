/**
 * Edit / Delete for one course. Used in the Teacher Portal (own room) and the
 * Admin Center (any course). The server enforces ownership and refuses to
 * delete a course that has enrolled students or payment records.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pencil, Trash2, X } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { useToastStore } from '../store/toastStore'
import CourseCreateForm, { type EditableCourse } from './CourseCreateForm'

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="border-border bg-surface my-6 w-full max-w-xl rounded-2xl border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-text rounded-lg p-1.5 cursor-pointer">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export default function CourseManageActions({
  course,
  endpointBase,
  onChanged,
  compact = false,
}: {
  course: EditableCourse
  /** '/api/teacher/courses' or '/api/admin/courses' */
  endpointBase: string
  onChanged: () => void
  compact?: boolean
}) {
  const push = useToastStore((s) => s.push)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmName, setConfirmName] = useState('')
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    if (confirmName.trim() !== course.name.trim()) return
    setBusy(true)
    try {
      await api(`${endpointBase}/${course.id}`, { method: 'DELETE' })
      push(`Deleted “${course.name}”.`)
      setDeleting(false)
      onChanged()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not delete the course', 'err')
    } finally {
      setBusy(false)
    }
  }

  const btn = cn(
    'font-ui inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer',
    compact && 'px-2 py-1 text-[11.5px]',
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => setEditing(true)} className={cn(btn, 'border-border text-text hover:border-accent hover:text-accent')}>
          <Pencil size={12} /> Edit
        </button>
        <button
          type="button"
          onClick={() => {
            setConfirmName('')
            setDeleting(true)
          }}
          className={cn(btn, 'border-border text-muted hover:border-red-500 hover:text-red-500')}
        >
          <Trash2 size={12} /> Delete
        </button>
      </div>

      {editing && (
        <Modal title={`Edit “${course.name}”`} onClose={() => setEditing(false)}>
          <p className="font-ui text-muted text-[12px]">
            Price and installment changes apply to new enrolments. Students already enrolled keep their plan.
          </p>
          <CourseCreateForm
            editCourse={course}
            editEndpoint={`${endpointBase}/${course.id}`}
            onCreated={() => {
              setEditing(false)
              onChanged()
            }}
            onCancel={() => setEditing(false)}
          />
        </Modal>
      )}

      {deleting && (
        <Modal title="Delete course" onClose={() => setDeleting(false)}>
          <p className="font-ui text-muted mt-1 text-[13px]">
            This permanently deletes <b className="text-text">{course.name}</b>, its lessons and homework. A course with
            enrolled students or payment records cannot be deleted.
          </p>
          <label className="font-ui text-muted mt-4 block text-[11.5px] font-semibold">
            Type the course name to confirm
            <input
              autoFocus
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              className="border-border bg-bg text-text mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-red-500"
            />
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setDeleting(false)} className="font-ui hover:bg-surface-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || confirmName.trim() !== course.name.trim()}
              onClick={() => void remove()}
              className="font-ui bg-danger rounded-lg px-3 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Deleting…' : 'Delete course'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
