import PlanIcon, { type PlanTier } from '../PlanIcon'
import WelcomeModal from '../WelcomeModal'

interface Props {
  teacherName: string
  planKey: PlanTier
  planLabel: string
  conferenceMode: 'empirica' | 'external'
  studentTierLabel?: string
  maxCourses: number | null
  maxLessons: number | null
  maxStorageGb?: number
  maxOnlineSessions: number | null
  maxBoardSessions: number | null
  maxVideoQuality?: '720p' | '1080p'
  expiresText?: string | null
  onExploreBenefits: () => void
  onClose: () => void
}

/**
 * One-time floating "Welcome to Empirica" celebration card shown when a newly
 * subscribed teacher enters the Room & Plan tab for the first time.
 */
export default function TeacherWelcomeCard({
  teacherName,
  planKey,
  planLabel,
  conferenceMode,
  studentTierLabel,
  maxCourses,
  maxLessons,
  maxStorageGb,
  maxOnlineSessions,
  maxBoardSessions,
  maxVideoQuality,
  expiresText,
  onExploreBenefits,
  onClose,
}: Props) {
  const modeText =
    conferenceMode === 'external'
      ? 'External Conference (Google Meet / Zoom inside Empirica)'
      : 'Empirica Conference (Built-in LiveKit)'

  const benefits = [
    studentTierLabel || 'Full Student Roster',
    maxCourses !== null ? `Up to ${maxCourses} Courses` : 'Unlimited Courses',
    maxLessons !== null
      ? `${maxLessons} Lessons (${maxStorageGb ?? 0} GB R2)`
      : 'Unlimited R2 Lessons',
    conferenceMode === 'external'
      ? 'Unlimited Meet / Zoom Live'
      : maxOnlineSessions !== null
        ? `${maxOnlineSessions} LiveKit Classes`
        : 'Unlimited LiveKit Classes',
    maxBoardSessions !== null
      ? `${maxBoardSessions} Interactive Board Sessions`
      : 'Unlimited Board Sessions',
    maxVideoQuality === '1080p' ? '1080p Full HD Streaming' : '720p HD Video Delivery',
  ]

  return (
    <WelcomeModal
      scene="atelier"
      icon={<PlanIcon tier={planKey} size={54} />}
      badge={planLabel}
      secondaryBadge={modeText}
      description={
        <>
          Your <strong className="text-text">{planLabel}</strong> studio is officially open
          {teacherName ? `, ${teacherName}` : ''}. Everything from encrypted video hosting and
          Interactive Board classrooms to direct InstaPay billing is ready for your IGCSE
          students{expiresText ? ` — active through ${expiresText}` : ''}.
        </>
      }
      highlights={benefits}
      dismissLabel="Dismiss"
      ctaLabel="Explore your benefits"
      onExplore={onExploreBenefits}
      onClose={onClose}
    />
  )
}
