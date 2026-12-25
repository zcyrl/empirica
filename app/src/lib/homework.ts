import { api } from './api'
import type { HomeworkFile } from './types'

/** Keep in sync with HOMEWORK_LIMITS in functions/api/_homework-rules.js. */
export const MAX_FILES = 10
export const MAX_MATERIAL_FILES = 5
export const MAX_MATERIAL_LINKS = 5
export const MAX_FILE_BYTES = 10_000_000
export const ANSWER_MAX_CHARS = 5_000
export const FILE_ACCEPT = '.pdf,.docx,image/jpeg,image/png,image/webp'

const PHOTO_MAX_DIMENSION = 2000

export function formatBytes(n: number): string {
  if (n >= 1_000_000_000) return `${Number((n / 1_000_000_000).toFixed(2))} GB`
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))} MB`
  return `${Math.ceil(n / 1000)} KB`
}

/** A date picker value means "by the end of that day", in the teacher's own time zone. */
export const dueFromDateInput = (value: string) => (value ? new Date(`${value}T23:59:59`).getTime() : null)

export function dateInputFromDue(ts: number | null): string {
  if (ts === null) return ''
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export const formatDay = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

export const formatMoment = (ts: number) =>
  new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** A usable web address, adding https:// when it was left out; null if it is not one. */
export function normalizeLink(raw: string): string | null {
  const text = raw.trim()
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
    const ok = ['https:', 'http:'].includes(url.protocol) && url.hostname.includes('.') && !url.username && !url.password
    return ok && !/\s/.test(text) ? url.href : null
  } catch {
    return null
  }
}

export const shortLink = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

/**
 * Shrink a phone photo (often 4–8 MB) to a readable few hundred KB before it is
 * uploaded. Falls back to the original if the browser cannot decode it.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, PHOTO_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    // Transparent screenshots would turn black in a JPEG.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}

/** @param url where the file belongs, e.g. `/api/me/homework/12/files` */
export async function uploadHomeworkFile(url: string, file: File): Promise<HomeworkFile> {
  const isPhoto = file.type.startsWith('image/')
  const body = isPhoto ? await shrinkPhoto(file) : file
  if (body.size > MAX_FILE_BYTES)
    throw new Error(`${file.name} is ${formatBytes(body.size)}. Each file can be up to ${formatBytes(MAX_FILE_BYTES)}.`)
  const name = body === file ? file.name : `${file.name.replace(/\.[^.]+$/, '')}.jpg`
  return api<HomeworkFile>(`${url}?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body,
  })
}
