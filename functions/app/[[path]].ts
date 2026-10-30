/**
 * SPA fallback for /app/* — serves real asset files when they exist
 * (JS bundles, images), otherwise the app's index.html so client-side
 * routes like /app/courses work on hard refresh.
 */
interface Env {
  ASSETS: Fetcher
}

const hasFileExtension = (pathname: string) => {
  const last = pathname.split('/').pop() ?? ''
  const dot = last.lastIndexOf('.')
  return dot > 0 && !last.slice(dot + 1).includes('/')
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url)

  if (!hasFileExtension(url.pathname)) {
    const index = await env.ASSETS.fetch(new Request(url.origin + '/app/index.html'))
    if (index.status !== 404) return index
  }

  return env.ASSETS.fetch(request)
}
