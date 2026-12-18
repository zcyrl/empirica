import type { Stroke, Tab } from '../components/board/model'

export interface LibraryNoteMeta {
  id: string
  courseId: number
  courseName?: string | null
  title: string
  pageCount: number
  strokeCount: number
  coverHash: string | null
  created: number
  updated: number
}

export interface LibraryNote extends LibraryNoteMeta {
  tab: Tab
  strokes: Stroke[]
}

export const noteAssetUrl = (noteId: string, hash: string) =>
  `/api/teacher/notes/${encodeURIComponent(noteId)}/assets/${hash}`
