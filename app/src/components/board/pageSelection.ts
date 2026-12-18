/** Parse a human page selection like "1-5, 8, 12-20" into zero-based page indices. */
export function parsePageSelection(input: string, pageCount: number): { pages: number[]; error: string | null } {
  const text = input.trim().replace(/\s*-\s*/g, '-')
  if (!text) return { pages: [], error: 'Enter at least one page or range.' }
  const chosen = new Set<number>()
  for (const part of text.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/)
    if (!m) return { pages: [], error: `“${part}” is not a page or range (use e.g. 1-5, 8).` }
    let a = Number(m[1])
    let b = m[2] ? Number(m[2]) : a
    if (a > b) [a, b] = [b, a]
    if (a < 1 || b > pageCount) return { pages: [], error: `Choose pages between 1 and ${pageCount}.` }
    for (let i = a; i <= b; i++) chosen.add(i)
  }
  if (!chosen.size) return { pages: [], error: 'Choose at least one page.' }
  return { pages: [...chosen].sort((a, b) => a - b).map((n) => n - 1), error: null }
}
