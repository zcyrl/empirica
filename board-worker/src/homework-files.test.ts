import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { CHUNK_BYTES, HomeworkFiles } from './homework-files.ts'

function store() {
  const db = new DatabaseSync(':memory:')
  const files = new HomeworkFiles({
    exec: <T>(q: string, ...b: unknown[]) => {
      const rows = db.prepare(q).all(...(b as never[])) as T[]
      return { toArray: () => rows }
    },
  })
  files.ensureSchema()
  return { db, files }
}
const id = (c: string) => c.repeat(32)
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31) % 251)

test('files of every size come back byte for byte', () => {
  const { files } = store()
  for (const n of [1, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, 3 * CHUNK_BYTES + 7]) {
    files.put(id('a'), bytes(n))
    assert.deepEqual(files.get(id('a')), bytes(n))
  }
  assert.deepEqual(files.info(), { files: 1, bytes: 3 * CHUNK_BYTES + 7 })
})

test('a file with a missing part is not served', () => {
  const { db, files } = store()
  files.put(id('a'), bytes(2 * CHUNK_BYTES))
  db.exec('DELETE FROM chunks WHERE n = 1')
  assert.equal(files.get(id('a')), null)
})

test('removing one file leaves the others and frees its parts', () => {
  const { db, files } = store()
  files.put(id('a'), bytes(CHUNK_BYTES + 1))
  files.put(id('b'), bytes(10))
  files.remove([id('a')])
  assert.equal(files.get(id('a')), null)
  assert.deepEqual(files.get(id('b')), bytes(10))
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM chunks').get() as { n: number }).n, 1)
})
