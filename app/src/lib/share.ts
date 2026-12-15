import { useToastStore } from '../store/toastStore'

export function buildAbsoluteShareUrl(path: string): string {
  // Server-built links (signed share / invite URLs) are already absolute.
  if (/^https?:\/\//.test(path)) return path
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  if (typeof window === 'undefined') return cleanPath
  return `${window.location.origin}${cleanPath}`
}

export async function shareSessionLink(opts: {
  path: string
  title: string
  text: string
}): Promise<boolean> {
  const url = buildAbsoluteShareUrl(opts.path)
  const push = useToastStore.getState().push

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: opts.title,
        text: opts.text,
        url,
      })
      return true
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return false
    }
  }

  try {
    await navigator.clipboard.writeText(url)
    push('Session link copied — ready to paste in WhatsApp or chat')
    return true
  } catch {
    push(`Share link: ${url}`)
    return false
  }
}
