/** Short notification tones for the teacher (raised hand, join request). */
let ctx: AudioContext | null = null

export function chime(kind: 'hand' | 'join') {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const now = ctx.currentTime
    const notes = kind === 'hand' ? [880, 1175] : [660, 880]
    notes.forEach((f, i) => {
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      osc.type = 'sine'
      osc.frequency.value = f
      const t = now + i * 0.12
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
      osc.connect(gain).connect(ctx!.destination)
      osc.start(t)
      osc.stop(t + 0.25)
    })
  } catch {
    /* audio unavailable — the toast is enough */
  }
}
