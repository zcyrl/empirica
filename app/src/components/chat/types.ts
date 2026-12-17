export interface ChatMessage {
  id: string
  at: number
  text: string
  mine: boolean
  from: { role: 'teacher' | 'student'; name: string; uid?: string }
}

export type ChatErrorCode = 'empty' | 'too_long' | 'throttled' | 'blocked'

export const CHAT_MAX_CHARS = 500
export const CHAT_COOLDOWN_MS = 5_000
