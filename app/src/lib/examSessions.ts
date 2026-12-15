/** Session series and board availability shared by every course form. */

export type ExamSessionSeries = 'Jan' | 'May/Jun' | 'Oct/Nov'

export const EXAM_SESSION_SERIES: {
  label: ExamSessionSeries
  /** Last month of the series, 0-based (for hiding sessions once they pass). */
  endMonth: number
  name: string
  months: string
}[] = [
  { label: 'Jan', endMonth: 0, name: 'January', months: 'January' },
  { label: 'May/Jun', endMonth: 5, name: 'May–June', months: 'May–June' },
  { label: 'Oct/Nov', endMonth: 10, name: 'October–November', months: 'October–November' },
]

export interface ExamSessionIssue {
  code: 'format' | 'past' | 'board'
  message: string
}

export function parseExamSession(
  session: string | null | undefined,
): { series: ExamSessionSeries; year: number } | null {
  if (!session) return null
  const match = /^(Jan|May\/Jun|Oct\/Nov)\s+(\d{4})$/.exec(session.trim())
  if (!match) return null
  return { series: match[1] as ExamSessionSeries, year: Number(match[2]) }
}

/** Current and upcoming exam sessions only — past sessions are meaningless. */
export function examSessionOptions(now = new Date()): string[] {
  const year = now.getFullYear()
  const month = now.getMonth()
  const options: string[] = []
  for (let y = year; y <= year + 2; y++) {
    for (const { label, endMonth } of EXAM_SESSION_SERIES) {
      if (y === year && endMonth < month) continue
      options.push(`${label} ${y}`)
    }
  }
  return options
}

/**
 * January series are offered by Edexcel (International GCSE / IAL). Cambridge,
 * AQA and OCR qualifications start in May/Jun or Oct/Nov, so January is invalid
 * for them.
 */
export function seriesAvailableForBoard(board: string | null | undefined, series: ExamSessionSeries): boolean {
  if (series === 'Jan') return board === 'Edexcel'
  return true
}

export function examSessionIssue(
  board: string | null | undefined,
  session: string | null | undefined,
  now = new Date(),
): ExamSessionIssue | null {
  const parsed = parseExamSession(session)
  if (!parsed) {
    return { code: 'format', message: 'Choose a valid exam session, e.g. May/Jun 2027.' }
  }
  const normalized = `${parsed.series} ${parsed.year}`
  if (!examSessionOptions(now).includes(normalized)) {
    return { code: 'past', message: `${normalized} has already passed. Choose an upcoming session.` }
  }
  if (!seriesAvailableForBoard(board, parsed.series)) {
    return {
      code: 'board',
      message: `January sessions are not offered for ${board || 'this exam board'}. Choose May/Jun or Oct/Nov.`,
    }
  }
  return null
}

/** Upcoming sessions valid for a board (January only for Edexcel). */
export function examSessionsForBoard(board: string | null | undefined, now = new Date()): string[] {
  return examSessionOptions(now).filter((session) => examSessionIssue(board, session, now) === null)
}

/**
 * New courses default to the next May/Jun series (May/Jun 2027 as of Dec 2026),
 * which every supported board offers.
 */
export function defaultExamSession(now = new Date()): string {
  const options = examSessionOptions(now)
  return (
    options.find((session) => session.startsWith('May/Jun ')) ??
    options[0] ??
    `May/Jun ${now.getFullYear() + 1}`
  )
}

/** Calendar popover: each upcoming year with every series and its availability. */
export interface ExamSessionYearGroup {
  year: number
  sessions: {
    session: string
    label: ExamSessionSeries
    name: string
    issue: ExamSessionIssue | null
  }[]
}

export function groupedExamSessions(board: string | null | undefined, now = new Date()): ExamSessionYearGroup[] {
  const available = new Set(examSessionOptions(now))
  const startYear = now.getFullYear()
  const years: ExamSessionYearGroup[] = []
  for (let year = startYear; year <= startYear + 2; year++) {
    const sessions = EXAM_SESSION_SERIES.map(({ label, name }) => {
      const session = `${label} ${year}`
      const issue = available.has(session)
        ? examSessionIssue(board, session, now)
        : { code: 'past' as const, message: `${session} has already passed.` }
      return { session, label, name, issue }
    })
    if (sessions.some((s) => !s.issue)) years.push({ year, sessions })
  }
  return years
}
