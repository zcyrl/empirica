const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

import { useBanStore } from '../store/banStore'

export interface ApiError extends Error {
  status: number
  banned?: boolean
  reason?: string | null
  locked?: boolean
  paymentId?: number | null
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    credentials: 'include',
    headers: init.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    let banned = false
    let reason: string | null = null
    let deleteAt: number | null = null
    let locked = false
    let paymentId: number | null = null
    try {
      const body = (await res.json()) as {
        error?: string
        banned?: boolean
        reason?: string | null
        contact?: string
        deleteAt?: number | null
        locked?: boolean
        paymentId?: number | null
      }
      if (body?.error) message = body.error
      if (body?.banned) {
        banned = true
        reason = body.reason ?? null
        deleteAt = typeof body.deleteAt === 'number' ? body.deleteAt : null
        // Suspended accounts get a full-screen notice with the admin contact.
        useBanStore.getState().setBan(reason, body.contact, deleteAt)
      }
      if (body?.locked) locked = true
      if (typeof body?.paymentId === 'number') paymentId = body.paymentId
    } catch {
      /* keep default message */
    }
    const err = new Error(message) as ApiError
    err.status = res.status
    if (banned) {
      err.banned = true
      err.reason = reason
    }
    if (locked) err.locked = true
    if (paymentId !== null) err.paymentId = paymentId
    throw err
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
