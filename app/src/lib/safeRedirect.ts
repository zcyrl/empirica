/**
 * Resolve a post-login `?from=` value to a same-origin path.
 *
 * Anything that resolves to a different origin is rejected. This catches the
 * classic bypasses that a string-prefix check misses: `//evil.com`,
 * `/\evil.com` (browsers treat `\` as `/`), `https://evil.com`, `javascript:`
 * and control-character tricks.
 */
export function safeRedirectPath(
  raw: string | null | undefined,
  origin: string,
  fallback = '/dashboard',
): string {
  if (!raw || !raw.startsWith('/')) return fallback

  try {
    const base = new URL(origin)
    const target = new URL(raw, base)
    if (target.origin !== base.origin) return fallback

    // Dot-segment normalisation can turn an allowed-looking path into `//host`
    // (e.g. `/..//evil.com` → `//evil.com`). Never return a network-path ref.
    const path = `${target.pathname}${target.search}${target.hash}`
    if (!path.startsWith('/') || path.startsWith('//')) return fallback
    return path
  } catch {
    return fallback
  }
}
