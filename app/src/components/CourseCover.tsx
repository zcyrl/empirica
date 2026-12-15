/**
 * Top quarter of a course card: the course's cover photo (set by its teacher)
 * with the teacher's profile picture overlapping the bottom edge. Without a
 * cover, a quiet graph-paper band in the theme's accent colour.
 */
import { useState } from 'react'
import { GraduationCap } from 'lucide-react'
import { cn } from '../lib/cn'

export default function CourseCover({
  bannerUrl,
  teacherAvatarUrl,
  teacherName,
  className,
}: {
  bannerUrl?: string | null
  teacherAvatarUrl?: string | null
  teacherName: string
  className?: string
}) {
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [bannerFailed, setBannerFailed] = useState(false)
  return (
    <div className={cn('relative h-[88px] shrink-0 sm:h-24', className)}>
      <div className="border-border/50 bg-accent-soft absolute inset-0 overflow-hidden border-b">
        {bannerUrl && !bannerFailed ? (
          <img
            onError={() => setBannerFailed(true)}
            src={bannerUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div
            aria-hidden="true"
            className="h-full w-full opacity-70"
            style={{
              backgroundImage:
                'linear-gradient(color-mix(in srgb, var(--color-accent) 14%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--color-accent) 14%, transparent) 1px, transparent 1px)',
              backgroundSize: '16px 16px',
            }}
          />
        )}
      </div>
      <div
        className="border-surface bg-surface-2 absolute -bottom-5 left-4 flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border-[3px] shadow-sm"
        title={teacherName}
      >
        {teacherAvatarUrl && !avatarFailed ? (
          <img src={teacherAvatarUrl} alt={teacherName} onError={() => setAvatarFailed(true)} className="h-full w-full object-cover" />
        ) : (
          <GraduationCap size={18} className="text-accent" />
        )}
      </div>
    </div>
  )
}
