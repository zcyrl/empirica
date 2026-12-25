/**
 * Homework files — one SQLite-backed Durable Object per homework.
 *
 * Durable Object storage is on Cloudflare's free plan (5 GB per account, no
 * payment card), unlike R2. Reached only through the Pages API binding; there
 * is no public route, so requests here are already authorised.
 */

import { DurableObject } from 'cloudflare:workers'
import { FILE_ID_RE, HomeworkFiles, MAX_STORED_FILE_BYTES } from './homework-files'

interface HomeworkEnv {
  [key: string]: unknown
}

export class HomeworkRoom extends DurableObject<HomeworkEnv> {
  private files: HomeworkFiles

  constructor(ctx: DurableObjectState, env: HomeworkEnv) {
    super(ctx, env)
    this.files = new HomeworkFiles(ctx.storage.sql as unknown as ConstructorParameters<typeof HomeworkFiles>[0])
    this.files.ensureSchema()
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname

    const fileMatch = path.match(/^\/files\/([a-f0-9]{32})$/)
    if (fileMatch && request.method === 'PUT') {
      const buf = await request.arrayBuffer()
      if (buf.byteLength === 0 || buf.byteLength > MAX_STORED_FILE_BYTES)
        return Response.json({ error: 'File is too large.' }, { status: 413 })
      try {
        this.ctx.storage.transactionSync(() => this.files.put(fileMatch[1], new Uint8Array(buf)))
      } catch (err) {
        console.error('homework file store failed', err)
        const full = String(err).includes('SQLITE_FULL')
        return Response.json({ error: 'Storage is full.' }, { status: full ? 507 : 500 })
      }
      return Response.json({ ok: true, size: buf.byteLength })
    }
    if (fileMatch && request.method === 'GET') {
      const bytes = this.files.get(fileMatch[1])
      return bytes ? new Response(bytes) : new Response('Not found', { status: 404 })
    }

    if (path === '/remove' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { ids?: unknown }
      const ids = Array.isArray(body.ids) ? body.ids.filter((v): v is string => typeof v === 'string' && FILE_ID_RE.test(v)) : []
      this.ctx.storage.transactionSync(() => this.files.remove(ids))
      return Response.json({ ok: true })
    }

    if (path === '/wipe' && request.method === 'POST') {
      await this.ctx.storage.deleteAll()
      this.files.ensureSchema()
      return Response.json({ ok: true })
    }

    if (path === '/info' && request.method === 'GET') return Response.json(this.files.info())

    return new Response('Not found', { status: 404 })
  }
}
