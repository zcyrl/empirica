/**
 * Subject picker in the Past Paper Tracker card style: search, a floating
 * board/level filter panel with live counts, and themed subject cards.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ExternalLink, ListFilter, Search, X } from 'lucide-react'
import {
  FILTER_BOARDS,
  LEVEL_TAGS,
  SYLLABUS_SEEDS,
  filterSeeds,
  type Board,
  type LevelTag,
  type Level,
  type SyllabusSeed,
} from '../data/syllabusSeeds'
import { CATEGORY_ICONS, boardBadgeCls, levelBadgeCls } from '../lib/subjectTheme'
import { cn } from '../lib/cn'

export default function CourseSubjectPicker({
  value,
  onSelect,
  autoFocus = false,
}: {
  /** Selected subject code (or null before a choice). */
  value: string | null
  onSelect: (seed: SyllabusSeed) => void
  autoFocus?: boolean
}) {
  const [query, setQuery] = useState('')
  const [board, setBoard] = useState<Board | 'All'>('All')
  const [level, setLevel] = useState<LevelTag | 'All'>('All')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filterRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    if (!filtersOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!filterRef.current?.contains(e.target as Node)) setFiltersOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setFiltersOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [filtersOpen])

  const seeds = useMemo(
    () =>
      filterSeeds(SYLLABUS_SEEDS, {
        query,
        board,
        level: level as LevelTag | Level | 'All',
      }),
    [query, board, level],
  )

  // Counts under the current search + the *other* filter so each option shows
  // how many subjects choosing it would make available.
  const boardCounts = useMemo(() => {
    const base = filterSeeds(SYLLABUS_SEEDS, { query, board: 'All', level: level as LevelTag | 'All' })
    const counts: Record<string, number> = { All: base.length }
    for (const b of FILTER_BOARDS) if (b !== 'All') counts[b] = 0
    for (const seed of base) counts[seed.board] = (counts[seed.board] ?? 0) + 1
    return counts
  }, [query, level])

  const levelCounts = useMemo(() => {
    const base = filterSeeds(SYLLABUS_SEEDS, { query, board, level: 'All' })
    const counts: Record<string, number> = { All: base.length }
    for (const l of LEVEL_TAGS) if (l !== 'All') counts[l] = 0
    for (const seed of base) counts[seed.levelTag] = (counts[seed.levelTag] ?? 0) + 1
    return counts
  }, [query, board])

  const activeFilters = (board !== 'All' ? 1 : 0) + (level !== 'All' ? 1 : 0)
  const hasActiveFilters = activeFilters > 0 || query.trim() !== ''
  const reset = () => {
    setQuery('')
    setBoard('All')
    setLevel('All')
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Search + filter toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search subjects by name or code, e.g. Chemistry or 4XCH1"
            aria-label="Search subjects"
            className="font-ui border-border bg-bg text-text placeholder:text-muted focus:border-accent w-full rounded-xl border py-2.5 pr-9 pl-9 text-[13.5px] outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="text-muted hover:text-text absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 transition-colors cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div ref={filterRef} className="relative flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            aria-label={`Filter subjects${activeFilters ? ` (${activeFilters} active)` : ''}`}
            className={cn(
              'font-ui relative inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold transition-all duration-200 cursor-pointer',
              filtersOpen || activeFilters > 0
                ? 'border-accent bg-accent-soft text-accent shadow-xs'
                : 'border-border bg-bg text-muted hover:border-accent hover:text-text',
            )}
          >
            <ListFilter size={15} />
            <span className="hidden sm:inline">Filter</span>
            {activeFilters > 0 && (
              <span className="bg-accent font-ui inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white dark:text-bg">
                {activeFilters}
              </span>
            )}
          </button>

          {filtersOpen && (
            <div
              role="dialog"
              aria-label="Filter subjects"
              className="animate-popover-in border-border bg-surface absolute top-[calc(100%+0.6rem)] right-0 z-40 w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border p-4 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="font-ui text-[11px] font-bold tracking-[0.12em] text-muted uppercase">
                  Filter subjects
                </p>
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  aria-label="Close filters"
                  className="text-muted hover:text-text rounded-md p-1 transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <p className="font-ui text-muted mb-1.5 text-[11.5px] font-semibold">Exam board</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Exam board filter">
                    {FILTER_BOARDS.map((b) => {
                      const selected = board === b
                      const count = boardCounts[b] ?? 0
                      return (
                        <button
                          key={b}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setBoard(b)}
                          className={cn(
                            'font-ui inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-all duration-150 cursor-pointer',
                            selected
                              ? 'border-accent bg-accent text-white shadow-xs dark:text-bg'
                              : 'border-border bg-bg text-muted hover:border-accent/60 hover:text-text',
                          )}
                        >
                          {b === 'All' ? 'All boards' : b}
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none',
                              selected ? 'bg-black/15' : 'bg-border/70',
                            )}
                          >
                            {count}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <p className="font-ui text-muted mb-1.5 text-[11.5px] font-semibold">Level</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Level filter">
                    {LEVEL_TAGS.map((l) => {
                      const selected = level === l
                      const count = levelCounts[l] ?? 0
                      return (
                        <button
                          key={l}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setLevel(l)}
                          className={cn(
                            'font-ui inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-all duration-150 cursor-pointer',
                            selected
                              ? 'border-accent bg-accent text-white shadow-xs dark:text-bg'
                              : 'border-border bg-bg text-muted hover:border-accent/60 hover:text-text',
                          )}
                        >
                          {l === 'All' ? 'All levels' : l}
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none',
                              selected ? 'bg-black/15' : 'bg-border/70',
                            )}
                          >
                            {count}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="border-border/70 mt-3 flex items-center justify-between gap-2 border-t pt-2.5">
                <button
                  type="button"
                  onClick={reset}
                  disabled={!hasActiveFilters}
                  className="font-ui text-muted hover:text-accent text-[11.5px] font-semibold transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-default"
                >
                  Reset filters
                </button>
                <span className="font-ui text-muted text-[11px]">
                  <strong className="text-text">{seeds.length}</strong> of {SYLLABUS_SEEDS.length} subjects available
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Result summary for mobile / active filters */}
      <div className="font-ui text-muted mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span>
          Showing <strong className="text-text">{seeds.length}</strong> subject{seeds.length === 1 ? '' : 's'} available
          {board !== 'All' && ` for ${board}`}
          {level !== 'All' && ` · ${level}`}
          {query.trim() && ` · “${query.trim()}”`}
        </span>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={reset}
            className="text-accent font-semibold hover:underline cursor-pointer"
          >
            Clear all
          </button>
        )}
      </div>

      {/* Subject cards — Past Paper Tracker style */}
      <div className="-mx-1.5 mt-1.5 min-h-0 flex-1 overflow-y-auto px-1.5 pt-1.5 pb-2">
        {seeds.length === 0 ? (
          <div className="border-border bg-bg/40 flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed p-8 text-center">
            <Search size={28} className="text-muted/60 mb-2" />
            <p className="text-[15px] font-semibold">No subjects found</p>
            <p className="font-ui text-muted mt-1 max-w-sm text-[12.5px] leading-relaxed">
              Try another spelling or code, or clear the board and level filters.
            </p>
            <button
              type="button"
              onClick={reset}
              className="font-ui border-border bg-surface hover:border-accent hover:text-accent mt-3 rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 pb-1 sm:grid-cols-2 lg:grid-cols-3">
            {seeds.map((seed) => {
              const selected = value === seed.code
              const Icon = CATEGORY_ICONS[seed.category] ?? CATEGORY_ICONS.All
              return (
                <div
                  key={`${seed.board}-${seed.code}-${seed.levelTag}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  onClick={() => onSelect(seed)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(seed)
                    }
                  }}
                  className={cn(
                    'group relative flex cursor-pointer flex-col justify-between rounded-xl border p-3.5 text-left transition-all duration-200 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
                    selected
                      ? 'border-accent bg-accent-soft/35 ring-accent/25 -translate-y-0.5 shadow-md ring-2'
                      : 'border-border bg-bg/50 hover:border-accent hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-[0.99]',
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-200',
                          selected
                            ? 'bg-accent text-white dark:text-bg'
                            : 'bg-accent/10 text-accent group-hover:bg-accent group-hover:text-white dark:group-hover:text-bg',
                        )}
                      >
                        <Icon size={18} />
                      </span>
                      <div className="flex items-center gap-1.5">
                        {seed.url && (
                          <a
                            href={seed.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            title={`View official ${seed.board} ${seed.name} specification`}
                            aria-label={`View official ${seed.board} ${seed.name} specification`}
                            className="text-muted hover:bg-border/60 hover:text-accent flex h-7 w-7 items-center justify-center rounded-md transition-colors"
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}
                        {selected && (
                          <span className="font-ui bg-accent animate-fade-in inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold text-white dark:text-bg">
                            <Check size={11} /> Selected
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3">
                      <h3
                        className={cn(
                          'text-[14.5px] leading-tight font-semibold transition-colors',
                          selected ? 'text-accent' : 'text-text group-hover:text-accent',
                        )}
                      >
                        {seed.name}
                      </h3>
                      <p className="font-ui text-muted mt-0.5 text-[11.5px]">
                        {seed.topics.length} syllabus topics
                      </p>
                    </div>
                  </div>

                  <div className="border-border/50 mt-3.5 flex flex-wrap items-center gap-1.5 border-t pt-2">
                    <span className="font-mono border-border bg-surface text-text rounded-md border px-2 py-0.5 text-[11px] font-bold">
                      {seed.code}
                    </span>
                    <span
                      className={cn(
                        'font-ui rounded-md border px-2 py-0.5 text-[11px] font-semibold',
                        boardBadgeCls(seed.board),
                      )}
                    >
                      {seed.board}
                    </span>
                    <span
                      className={cn(
                        'font-ui rounded-md border px-2 py-0.5 text-[11px]',
                        levelBadgeCls(seed.levelTag),
                      )}
                    >
                      {seed.levelTag}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
