/**
 * Masks an email for privacy if hidden (e.g., moaf***@gmail.com).
 */
export function maskEmail(email: string | null | undefined, hide = true): string {
  if (!email) return ''
  if (!hide) return email

  const parts = email.split('@')
  if (parts.length !== 2) return email

  const [name, domain] = parts
  if (name.length <= 3) {
    return `${name.charAt(0)}***@${domain}`
  }
  const visible = name.slice(0, 3)
  return `${visible}***@${domain}`
}
