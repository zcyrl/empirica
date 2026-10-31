/** True when a participant is the RTMP/ReplayKit screen feed for the teacher. */
export function isTeacherScreenParticipant(participant: {
  metadata?: string
  identity?: string
}): boolean {
  if (participant.identity?.startsWith('tx_')) return true
  if (!participant.metadata) return false
  try {
    const metadata = JSON.parse(participant.metadata) as { role?: string }
    return metadata.role === 'teacher-screen'
  } catch {
    return false
  }
}

/** iPadOS/Safari does not reliably expose getDisplayMedia. */
export function canUseNativeScreenShare(): boolean {
  if (typeof navigator === 'undefined') return false
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}
