/**
 * Shared subject card visuals — the category icons and board/level badge tones
 * used by the Past Paper Tracker-style subject and course cards.
 */
import {
  Activity,
  Briefcase,
  Calculator,
  Cpu,
  FlaskConical,
  Globe,
  GraduationCap,
  Landmark,
  Languages,
  Palette,
} from 'lucide-react'
import { SYLLABUS_SEEDS, type LevelTag, type SubjectCategory } from '../data/syllabusSeeds'

const Icon = Globe
export type SubjectIcon = typeof Icon

export const CATEGORY_ICONS: Record<SubjectCategory | 'All', SubjectIcon> = {
  All: Globe,
  Sciences: FlaskConical,
  Math: Calculator,
  Humanities: Landmark,
  Languages: Languages,
  Arts: Palette,
  Tech: Cpu,
  Business: Briefcase,
  PE: Activity,
}

export const boardBadgeCls = (board: string | null | undefined) => {
  switch (board) {
    case 'Cambridge':
      return 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    case 'Edexcel':
      return 'border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300'
    case 'AQA':
      return 'border-purple-500/25 bg-purple-500/10 text-purple-700 dark:text-purple-300'
    case 'OCR':
      return 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    default:
      return 'border-border bg-surface text-muted'
  }
}

export const levelBadgeCls = (level: LevelTag | string | null | undefined) => {
  switch (level) {
    case 'IAL':
    case 'A-level':
      return 'border-accent/30 bg-accent/10 text-accent font-semibold'
    case 'IGCSE':
      return 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300'
    case 'GCSE':
      return 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
    case 'O Level':
      return 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300'
    default:
      return 'border-border bg-surface text-muted'
  }
}

/** Find the catalogue category for a course (by code first, then subject name). */
export function subjectCategoryFor(
  code: string | null | undefined,
  name?: string | null,
): SubjectCategory | null {
  const normalizedCode = code?.trim().toUpperCase()
  if (normalizedCode) {
    const byCode = SYLLABUS_SEEDS.find((s) => s.code.toUpperCase() === normalizedCode)
    if (byCode) return byCode.category
  }
  const normalizedName = name?.trim().toLowerCase()
  if (normalizedName) {
    const byName = SYLLABUS_SEEDS.find((s) => s.name.toLowerCase() === normalizedName)
    if (byName) return byName.category
    const partial = SYLLABUS_SEEDS.find(
      (s) => normalizedName.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(normalizedName),
    )
    if (partial) return partial.category
  }
  return null
}

/** Category icon for a course; a quiet graduation cap when the subject is custom. */
export function subjectIconFor(
  code: string | null | undefined,
  name?: string | null,
): SubjectIcon {
  const category = subjectCategoryFor(code, name)
  return category ? (CATEGORY_ICONS[category] ?? GraduationCap) : GraduationCap
}
