import { useEffect, useState } from 'react'
import { api } from './api'
import type { Overview } from './types'

/** Fetches the student overview; returns null while loading. */
export function useOverview() {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const reload = () => {
    setLoading(true)
    api<Overview>('/api/me/overview')
      .then((d) => setData(d))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false))
  }

  useEffect(reload, [])
  return { data, error, loading, reload }
}
