function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function fmtWhen(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return ''
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts))
  } catch {
    return ''
  }
}

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const url = new URL(ctx.request.url)
  const parts = url.pathname.replace(/^\/share\/?/, '').split('/').filter(Boolean)
  const kind = parts[0] || ''
  const rawId = parts[1] || ''
  const numId = Number.parseInt(rawId, 10)
  const sessionParam = Number.parseInt(url.searchParams.get('s') || '', 10)
  const origin = url.origin

  let targetPath = '/app/live-sessions'
  let title = 'Empirica Live Classroom'
  let description = 'Join your teacher live on Empirica — interactive video, whiteboard & recorded lessons.'
  let imagePath = '/img/share-live.png'
  let eyebrow = 'Live Classroom'

  try {
    if (kind === 'board' && Number.isFinite(numId) && numId > 0) {
      imagePath = '/img/share-board.png'
      eyebrow = 'Interactive Board Session'
      targetPath = `/app/board/${numId}`
      const row = await ctx.env.DB.prepare(
        `SELECT ts.title, ts.starts_at, t.name AS teacher_name
         FROM teacher_sessions ts
         LEFT JOIN teachers t ON t.id = ts.teacher_id
         WHERE ts.id = ?1 LIMIT 1`,
      )
        .bind(numId)
        .first<{ title: string | null; starts_at: number | null; teacher_name: string | null }>()
        .catch(() => null)
      const tName = row?.teacher_name ? `with ${row.teacher_name}` : 'on Empirica'
      const when = fmtWhen(row?.starts_at)
      title = row?.title ? `${row.title} — Board Session ${tName}` : `Live Board Session ${tName}`
      description = when
        ? `Scheduled for ${when} · Collaborative whiteboard & voice classroom on Empirica.`
        : 'Join this real-time interactive whiteboard & voice session on Empirica.'
    } else if (kind === 'external' && Number.isFinite(numId) && numId > 0) {
      imagePath = '/img/share-live.png'
      eyebrow = 'External Video Class'
      targetPath = `/app/live/external/${numId}`
      const row = await ctx.env.DB.prepare(
        `SELECT ts.title, ts.starts_at, ts.provider, t.name AS teacher_name
         FROM teacher_sessions ts
         LEFT JOIN teachers t ON t.id = ts.teacher_id
         WHERE ts.id = ?1 LIMIT 1`,
      )
        .bind(numId)
        .first<{ title: string | null; starts_at: number | null; provider: string | null; teacher_name: string | null }>()
        .catch(() => null)
      const providerLabel = row?.provider === 'zoom' ? 'Zoom' : row?.provider === 'google_meet' ? 'Google Meet' : 'Empirica'
      const tName = row?.teacher_name ? `with ${row.teacher_name}` : 'on Empirica'
      const when = fmtWhen(row?.starts_at)
      title = row?.title ? `${row.title} (${providerLabel}) — ${tName}` : `Live Class ${tName} via ${providerLabel}`
      description = when
        ? `Scheduled for ${when} · Join directly inside Empirica (${providerLabel}).`
        : `Join this live ${providerLabel} class directly inside your Empirica portal.`
    } else if (kind === 'live' && Number.isFinite(numId) && numId > 0) {
      imagePath = '/img/share-live.png'
      eyebrow = 'Live Video Class'
      targetPath = `/app/live/student/room_t${numId}`
      const teacherRow = await ctx.env.DB.prepare('SELECT name FROM teachers WHERE id = ?1 LIMIT 1')
        .bind(numId)
        .first<{ name: string | null }>()
        .catch(() => null)
      let sessionRow: { id: number; title: string | null; starts_at: number | null; provider: string | null } | null = null
      if (Number.isFinite(sessionParam) && sessionParam > 0) {
        sessionRow = await ctx.env.DB.prepare(
          'SELECT id, title, starts_at, provider FROM teacher_sessions WHERE id = ?1 AND teacher_id = ?2 LIMIT 1',
        )
          .bind(sessionParam, numId)
          .first<{ id: number; title: string | null; starts_at: number | null; provider: string | null }>()
          .catch(() => null)
      }
      if (sessionRow && (sessionRow.provider === 'google_meet' || sessionRow.provider === 'zoom')) {
        targetPath = `/app/live/external/${sessionRow.id}`
      }
      const tName = teacherRow?.name ? `with ${teacherRow.name}` : 'on Empirica'
      const when = fmtWhen(sessionRow?.starts_at)
      title = sessionRow?.title ? `${sessionRow.title} — Live Class ${tName}` : `Live Class ${tName} · Empirica`
      description = when
        ? `Starts ${when} · Join live video class & interactive study materials on Empirica.`
        : `Join ${teacherRow?.name || 'your teacher'}'s live classroom directly on Empirica.`
    }
  } catch {
    // Fallback cleanly to default branding metadata
  }

  const ogImage = `${origin}${imagePath}`
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#15110e" />
    <title>${escHtml(title)}</title>
    <meta name="description" content="${escHtml(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Empirica" />
    <meta property="og:title" content="${escHtml(title)}" />
    <meta property="og:description" content="${escHtml(description)}" />
    <meta property="og:url" content="${escHtml(url.toString())}" />
    <meta property="og:image" content="${escHtml(ogImage)}" />
    <meta property="og:image:secure_url" content="${escHtml(ogImage)}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escHtml(eyebrow)} on Empirica" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escHtml(title)}" />
    <meta name="twitter:description" content="${escHtml(description)}" />
    <meta name="twitter:image" content="${escHtml(ogImage)}" />
    <meta http-equiv="refresh" content="0;url=${escHtml(targetPath)}" />
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#15110e;color:#f5ece0;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}
      .card{max-width:440px;background:#201a16;border:1px solid #3c3028;border-radius:18px;padding:28px 24px}
      .pill{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(217,119,87,.16);color:#e48a6b;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;margin-bottom:12px}
      h1{font-family:Georgia,serif;font-size:24px;margin:0 0 8px}
      p{font-size:14px;color:#c7b8aa;line-height:1.5;margin:0 0 20px}
      a{display:inline-block;padding:11px 22px;border-radius:999px;background:#d97757;color:#fff;text-decoration:none;font-weight:600;font-size:14px}
    </style>
  </head>
  <body>
    <div class="card">
      <div class="pill">${escHtml(eyebrow)}</div>
      <h1>${escHtml(title)}</h1>
      <p>${escHtml(description)}</p>
      <a href="${escHtml(targetPath)}">Open in Empirica →</a>
    </div>
  </body>
</html>`

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
    },
  })
}
