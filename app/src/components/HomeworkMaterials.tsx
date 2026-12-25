import { ExternalLink } from 'lucide-react'
import type { HomeworkMaterial } from '../lib/types'
import { shortLink } from '../lib/homework'
import HomeworkFiles from './HomeworkFiles'

/** Worksheets and links the teacher or assistant set with a homework. */
export default function HomeworkMaterials({ materials, base }: { materials?: HomeworkMaterial[]; base: string }) {
  if (!materials?.length) return null
  return (
    <div className="mt-3 space-y-1.5">
      <HomeworkFiles files={materials.filter((m) => !m.url)} base={`${base}/materials`} />
      {materials.map(
        (m) =>
          m.url && (
            <a
              key={m.id}
              href={m.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="border-border bg-bg/60 hover:text-accent font-ui flex min-h-10 items-center gap-2.5 rounded-lg border px-3 text-[12.5px] font-semibold"
            >
              <ExternalLink size={15} className="text-muted shrink-0" aria-hidden />
              <span className="truncate">{shortLink(m.url)}</span>
            </a>
          ),
      )}
    </div>
  )
}
