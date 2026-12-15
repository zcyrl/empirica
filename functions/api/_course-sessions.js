/**
 * Server-side guard for course exam sessions: a valid session label, and
 * January is only offered by Edexcel (Cambridge, AQA and OCR start in
 * May/Jun or Oct/Nov).
 */
const SESSION_RE = /^(Jan|May\/Jun|Oct\/Nov)\s+(\d{4})$/

export function examSessionError(board, session) {
  if (session == null || String(session).trim() === '') return null
  const value = String(session).trim()
  const match = SESSION_RE.exec(value)
  if (!match) return 'Exam session must look like May/Jun 2027.'
  if (match[1] === 'Jan' && String(board || '').trim() !== 'Edexcel') {
    return `January exam sessions are not available for ${String(board || 'this exam board').trim() || 'this exam board'}. Choose May/Jun or Oct/Nov.`
  }
  return null
}
