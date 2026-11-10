/**
 * Minimal Pages Functions context type for `tsc` in CI.
 * Wrangler generates the runtime types (D1, Fetcher, etc.) separately.
 */
type PagesFunction<E = unknown> = (context: {
  request: Request
  env: E
  params: Record<string, string | string[]>
  data: Record<string, unknown>
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>
  waitUntil: (promise: Promise<unknown>) => void
  passThroughOnException: () => void
}) => Response | Promise<Response>
