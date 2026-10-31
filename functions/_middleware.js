/**
 * Canonical-host redirect.
 *
 * Anyone who reaches the project through *.pages.dev (including preview
 * deployments) is sent to the custom domain with the same path/query, so the
 * zone WAF/rate-limit rules cannot be bypassed via the pages.dev hostname.
 *
 * Local development is never redirected.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export async function onRequest(context) {
  const url = new URL(context.request.url)
  const host = url.hostname.toLowerCase()

  const isPagesDev = host === 'pages.dev' || host.endsWith('.pages.dev')
  const isLocal = LOCAL_HOSTS.has(host) || host.endsWith('.localhost')

  if (!isPagesDev || isLocal) return context.next()

  const canonicalHost = ((context.env && context.env.CANONICAL_HOST) || '')
    .trim()
    .toLowerCase()
  // No canonical custom domain configured yet (production is *.pages.dev), so
  // never redirect to the placeholder value or back to another pages.dev host.
  if (
    !canonicalHost ||
    canonicalHost === 'domain_here' ||
    canonicalHost === host ||
    canonicalHost.endsWith('.pages.dev')
  ) {
    return context.next()
  }
  const target = new URL(context.request.url)
  target.protocol = 'https:'
  target.host = canonicalHost

  return Response.redirect(target.toString(), 301)
}
