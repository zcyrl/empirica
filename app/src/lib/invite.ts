/**
 * Invite links: `?invite=<token>` on a board or live-class URL. Redeeming
 * records a server-side grant for the signed-in account; the token is then
 * removed from the address bar so it is not re-shared from a screenshot.
 */
import { api } from './api'

export async function redeemInviteFromUrl(
  target: { kind: 'board'; id: number } | { kind: 'live'; room: string },
): Promise<string | null> {
  const params = new URLSearchParams(window.location.search)
  const token = params.get('invite')
  if (!token) return null
  let error: string | null = null
  try {
    await api('/api/invites/redeem', { method: 'POST', body: JSON.stringify({ ...target, token }) })
  } catch (e) {
    error = e instanceof Error ? e.message : 'This invite link could not be used.'
  }
  params.delete('invite')
  const rest = params.toString()
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`)
  return error
}
