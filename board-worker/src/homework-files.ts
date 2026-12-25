/**
 * Homework file store — the logic behind the HomeworkRoom Durable Object.
 *
 * One Durable Object per homework (`homework-<id>`) holds the bytes students
 * hand in. Who may read or write them, and every size limit, is decided by the
 * Pages API (functions/api/_homework.ts) in D1 before a request gets here.
 *
 * Files are split into 1 MB rows because a single SQLite row cannot hold a
 * whole 10 MB file.
 *
 * No runtime imports (tested in Node with node:sqlite).
 */

export interface FileSql {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): { toArray(): T[] }
}

export const CHUNK_BYTES = 1_000_000
/** Hard stop; the API enforces the real (lower) per-file limit. */
export const MAX_STORED_FILE_BYTES = 12_000_000

export const FILE_ID_RE = /^[a-f0-9]{32}$/

export class HomeworkFiles {
  private readonly sql: FileSql

  constructor(sql: FileSql) {
    this.sql = sql
  }

  ensureSchema() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, size INTEGER NOT NULL, created INTEGER NOT NULL)`)
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS chunks (file_id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (file_id, n)) WITHOUT ROWID`,
    )
  }

  /** Store a file. Call inside a transaction: a half-written file must not survive. */
  put(id: string, bytes: Uint8Array, now = Date.now()) {
    this.remove([id])
    this.sql.exec(`INSERT INTO files (id, size, created) VALUES (?, ?, ?)`, id, bytes.byteLength, now)
    for (let n = 0, at = 0; at < bytes.byteLength; n++, at += CHUNK_BYTES) {
      this.sql.exec(`INSERT INTO chunks (file_id, n, data) VALUES (?, ?, ?)`, id, n, bytes.slice(at, at + CHUNK_BYTES))
    }
  }

  /** The whole file, or null when it is missing or incomplete. */
  get(id: string): Uint8Array<ArrayBuffer> | null {
    const file = this.sql.exec<{ size: number }>(`SELECT size FROM files WHERE id = ?`, id).toArray()[0]
    if (!file) return null
    const out = new Uint8Array(file.size)
    let at = 0
    for (const row of this.sql
      .exec<{ data: ArrayBuffer | Uint8Array }>(`SELECT data FROM chunks WHERE file_id = ? ORDER BY n`, id)
      .toArray()) {
      const part = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data)
      if (at + part.byteLength > file.size) return null
      out.set(part, at)
      at += part.byteLength
    }
    return at === file.size ? out : null
  }

  remove(ids: string[]) {
    for (const id of ids) {
      this.sql.exec(`DELETE FROM chunks WHERE file_id = ?`, id)
      this.sql.exec(`DELETE FROM files WHERE id = ?`, id)
    }
  }

  info(): { files: number; bytes: number } {
    const row = this.sql
      .exec<{ n: number; b: number }>(`SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM files`)
      .toArray()[0]
    return { files: Number(row?.n ?? 0), bytes: Number(row?.b ?? 0) }
  }
}
