#!/usr/bin/env python3
"""Render the Empirica 25-second 16:9 motion ad from local SVG artwork."""

from __future__ import annotations

import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt


ROOT = Path(__file__).resolve().parents[1]
OUT = Path(__file__).resolve().parent
WORK = Path("/tmp/opencode/empirica-ad")
W, H, FPS = 1920, 1080, 30
SCENE_LENGTHS = [4.4, 4.4, 4.4, 4.4, 4.4, 5.0]
XFADE = 0.4
TOTAL = sum(SCENE_LENGTHS) - XFADE * (len(SCENE_LENGTHS) - 1)

BG = "#15110e"
SURFACE = "#211914"
SURFACE2 = "#2a211a"
INK = "#f3e9dd"
MUTED = "#b7a38d"
ACCENT = "#d4a27a"
SERIF = "Georgia, 'Times New Roman', serif"
SANS = "Inter, Arial, sans-serif"


def run(args: list[str]) -> None:
    subprocess.run(args, check=True)


def svg_shell(content: str, glow: str = "#bd7545") -> str:
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#211811"/><stop offset=".55" stop-color="{BG}"/><stop offset="1" stop-color="#100e0d"/></linearGradient>
  <radialGradient id="glow"><stop stop-color="{glow}" stop-opacity=".3"/><stop offset="1" stop-color="{glow}" stop-opacity="0"/></radialGradient>
  <linearGradient id="card" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#30241b"/><stop offset="1" stop-color="#1b1511"/></linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f2c9a3"/><stop offset=".5" stop-color="{ACCENT}"/><stop offset="1" stop-color="#9a5f3a"/></linearGradient>
  <linearGradient id="soft" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff8ef"/><stop offset="1" stop-color="#ecd0ad"/></linearGradient>
  <filter id="shadow" x="-40%" y="-40%" width="180%" height="200%"><feGaussianBlur in="SourceAlpha" stdDeviation="24"/><feOffset dy="24"/><feComponentTransfer><feFuncA type="linear" slope=".55"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="softglow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="22" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <pattern id="grid" width="72" height="72" patternUnits="userSpaceOnUse"><path d="M72 0H0V72" fill="none" stroke="#f1d8bc" stroke-opacity=".045" stroke-width="1"/></pattern>
</defs>
<rect width="1920" height="1080" fill="url(#bg)"/>
<ellipse cx="1420" cy="470" rx="680" ry="610" fill="url(#glow)"/>
<rect width="1920" height="1080" fill="url(#grid)" opacity=".35"/>
<path d="M0 870 Q660 790 1250 890 T1920 850V1080H0Z" fill="#100d0b" opacity=".42"/>
<path d="M0 872 Q660 792 1250 892 T1920 852" fill="none" stroke="#d4a27a" stroke-opacity=".08" stroke-width="2"/>
{content}
</svg>'''


def logo(x: int, y: int, size: int, wordmark: bool = True) -> str:
    r = size / 120
    result = f'''<g transform="translate({x} {y}) scale({r})" filter="url(#shadow)">
      <polygon points="60,6 106,33 106,87 60,114 14,87 14,33" fill="url(#gold)"/>
      <polygon points="60,6 106,33 60,60 14,33" fill="#fff" opacity=".28"/>
      <polygon points="14,33 60,60 60,114 14,87" fill="#000" opacity=".14"/>
      <polygon points="60,6 106,33 106,87 60,114 14,87 14,33" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/>
      <path transform="translate(36 36) scale(2)" fill="url(#soft)" d="M12 0C12.9 6.6 17.4 11.1 24 12C17.4 12.9 12.9 17.4 12 24C11.1 17.4 6.6 12.9 0 12C6.6 11.1 11.1 6.6 12 0Z"/>
    </g>'''
    if wordmark:
        result += f'<text x="{x + size + 30}" y="{y + size * .68}" fill="{INK}" font-family="{SERIF}" font-size="{size * .48:.0f}" font-weight="600" letter-spacing="-2">Empirica</text>'
    return result


def heading(kicker: str, title_lines: list[str], subtitle: str = "") -> str:
    pieces = [f'<text x="185" y="270" fill="{ACCENT}" font-family="{SANS}" font-size="23" font-weight="700" letter-spacing="5">{kicker.upper()}</text>']
    y = 390
    for i, text in enumerate(title_lines):
        pieces.append(f'<text x="180" y="{y + 92 * i}" fill="{INK}" font-family="{SERIF}" font-size="86" font-weight="600" letter-spacing="-3">{text}</text>')
    if subtitle:
        y = 390 + 92 * len(title_lines) + 30
        pieces.append(f'<text x="188" y="{y}" fill="{MUTED}" font-family="{SANS}" font-size="27">{subtitle}</text>')
    return "\n".join(pieces)


def panel(x: int, y: int, w: int, h: int, contents: str, tilt: float = -4) -> str:
    cx, cy = x + w / 2, y + h / 2
    return f'''<g transform="rotate({tilt} {cx} {cy})" filter="url(#shadow)">
      <rect x="{x + 18}" y="{y + 22}" width="{w}" height="{h}" rx="34" fill="#090807" opacity=".72"/>
      <rect x="{x + 10}" y="{y + 10}" width="{w}" height="{h}" rx="34" fill="#32241a" stroke="#6e4d35" stroke-opacity=".45" stroke-width="2"/>
      <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="32" fill="url(#card)" stroke="#f5d7b7" stroke-opacity=".25" stroke-width="2"/>
      <path d="M{x + 36} {y + 2}H{x + w - 36}" stroke="#fff" stroke-opacity=".22" stroke-width="2"/>
      {contents}
    </g>'''


def helix(cx: int, cy: int, scale: float = 1) -> str:
    s = scale
    nodes = []
    colors = ["#efc097", "#e8a16e", "#a8c9b2", "#f1d7ad"]
    for i in range(13):
        yy = cy - 215 * s + i * 36 * s
        xx1 = cx + math.sin(i * .65) * 84 * s
        xx2 = cx - math.sin(i * .65) * 84 * s
        nodes.append(f'<path d="M{xx1:.1f},{yy:.1f} L{xx2:.1f},{yy:.1f}" stroke="#edd4b7" stroke-opacity=".35" stroke-width="4"/>')
        nodes.append(f'<circle cx="{xx1:.1f}" cy="{yy:.1f}" r="13" fill="{colors[i % len(colors)]}" filter="url(#softglow)"/>')
        nodes.append(f'<circle cx="{xx2:.1f}" cy="{yy:.1f}" r="13" fill="{colors[(i + 1) % len(colors)]}"/>')
    nodes.append(f'<path d="M{cx} {cy - 230*s} C{cx + 130*s} {cy - 140*s} {cx - 130*s} {cy - 60*s} {cx} {cy} C{cx + 130*s} {cy + 80*s} {cx - 130*s} {cy + 160*s} {cx} {cy + 230*s}" fill="none" stroke="#eec79f" stroke-width="7" stroke-opacity=".8"/>')
    nodes.append(f'<path d="M{cx} {cy - 230*s} C{cx - 130*s} {cy - 140*s} {cx + 130*s} {cy - 60*s} {cx} {cy} C{cx - 130*s} {cy + 80*s} {cx + 130*s} {cy + 160*s} {cx} {cy + 230*s}" fill="none" stroke="#a9c5ab" stroke-width="7" stroke-opacity=".8"/>')
    return "".join(nodes)


def molecule(cx: int, cy: int, s: float = 1) -> str:
    pts = [(cx, cy - 150*s), (cx + 140*s, cy - 55*s), (cx + 90*s, cy + 110*s), (cx - 95*s, cy + 120*s), (cx - 145*s, cy - 48*s)]
    parts = []
    for i, p in enumerate(pts):
        q = pts[(i + 1) % len(pts)]
        parts.append(f'<path d="M{p[0]} {p[1]}L{q[0]} {q[1]}" stroke="#f0d3b5" stroke-opacity=".8" stroke-width="8"/>')
    cols = ["#edaa83", "#a9c9dc", "#e7d4ad", "#b7a5d7", "#b5d1ad"]
    for (x, y), c in zip(pts, cols):
        parts.append(f'<circle cx="{x}" cy="{y}" r="32" fill="{c}" stroke="#fff3e6" stroke-width="3" filter="url(#softglow)"/>')
    parts.append(f'<circle cx="{cx}" cy="{cy}" r="38" fill="url(#gold)" stroke="#fff3e6" stroke-width="3"/>')
    return "".join(parts)


def make_scenes() -> list[Path]:
    WORK.mkdir(parents=True, exist_ok=True)
    scenes: list[str] = []

    # 1. Brand reveal.
    scenes.append(svg_shell(f'''
      <circle cx="1330" cy="510" r="350" fill="none" stroke="{ACCENT}" stroke-opacity=".14" stroke-width="2"/>
      <circle cx="1330" cy="510" r="280" fill="none" stroke="{ACCENT}" stroke-opacity=".15" stroke-width="2"/>
      <circle cx="1330" cy="510" r="205" fill="url(#glow)"/>
      <path d="M1040 740L1330 875 1620 740" fill="none" stroke="{ACCENT}" stroke-opacity=".15" stroke-width="2"/>
      {logo(1160, 330, 340, False)}
      {heading('A calmer way to grow', ['A clearer', 'way forward.'])}
      <text x="188" y="626" fill="{MUTED}" font-family="{SANS}" font-size="28">One place for learning and support.</text>
    '''))

    # 2. Subjects, shown as dimensional cards around a luminous helix.
    science = f'''<text x="1040" y="337" fill="{ACCENT}" font-family="{SANS}" font-size="20" font-weight="700" letter-spacing="4">IGCSE · SCIENCE</text>
      {helix(1330, 590, .76)}
      <g transform="rotate(-10 1110 625)" filter="url(#shadow)"><rect x="990" y="390" width="240" height="380" rx="24" fill="#201914" stroke="#e4c4a4" stroke-opacity=".42" stroke-width="2"/><text x="1030" y="445" fill="{INK}" font-family="{SERIF}" font-size="27">Biology</text><path d="M1040 515C1110 545 1080 600 1150 635M1150 515C1080 545 1110 600 1040 635" fill="none" stroke="#a8c9b2" stroke-width="8"/><circle cx="1040" cy="515" r="9" fill="#efd1a4"/><circle cx="1150" cy="635" r="9" fill="#efd1a4"/><circle cx="1150" cy="515" r="9" fill="#efd1a4"/><circle cx="1040" cy="635" r="9" fill="#efd1a4"/></g>
      <g transform="rotate(9 1540 575)" filter="url(#shadow)"><rect x="1440" y="390" width="250" height="360" rx="24" fill="#211a16" stroke="#e4c4a4" stroke-opacity=".42" stroke-width="2"/><text x="1480" y="445" fill="{INK}" font-family="{SERIF}" font-size="27">Chemistry</text>{molecule(1565, 585, .68)}</g>
      <circle cx="1320" cy="840" r="9" fill="{ACCENT}"/><circle cx="1355" cy="840" r="4" fill="{ACCENT}" opacity=".5"/><circle cx="1380" cy="840" r="4" fill="{ACCENT}" opacity=".3"/>'''
    scenes.append(svg_shell(f'{heading("Find your teacher", ["Make tough", "topics click."], "Clear lessons across the subjects you need.")}{science}', "#ae6745"))

    # 3. Clear, self-paced course path.
    course = f'''<g transform="rotate(-4 1370 560)" filter="url(#shadow)">
      <rect x="1010" y="260" width="690" height="600" rx="34" fill="#241b16" stroke="#e8c7a5" stroke-opacity=".3" stroke-width="2"/>
      <rect x="1010" y="260" width="690" height="80" rx="34" fill="#30231b"/><path d="M1010 340H1700" stroke="#75553b" stroke-opacity=".7"/>
      <circle cx="1060" cy="300" r="8" fill="#d58b68"/><circle cx="1090" cy="300" r="8" fill="#e5be84"/><circle cx="1120" cy="300" r="8" fill="#8dad86"/>
      <text x="1080" y="410" fill="{ACCENT}" font-family="{SANS}" font-size="18" font-weight="700" letter-spacing="3">YOUR COURSE PATH</text>
      <text x="1080" y="465" fill="{INK}" font-family="{SERIF}" font-size="40">Biology · O Level</text>
      <path d="M1105 535V770" stroke="#9a7350" stroke-width="4"/>
      <circle cx="1105" cy="555" r="16" fill="url(#gold)"/><circle cx="1105" cy="630" r="16" fill="url(#gold)"/><circle cx="1105" cy="705" r="16" fill="url(#gold)"/>
      <text x="1150" y="565" fill="{INK}" font-family="{SANS}" font-size="27">Understand the topic</text>
      <text x="1150" y="640" fill="{INK}" font-family="{SANS}" font-size="27">Practice with examples</text>
      <text x="1150" y="715" fill="{INK}" font-family="{SANS}" font-size="27">Revise with confidence</text>
      <text x="1080" y="805" fill="{MUTED}" font-family="{SANS}" font-size="20">A clear path, one lesson at a time.</text>
    </g>
    <path d="M1035 805C1150 885 1385 870 1588 766" fill="none" stroke="{ACCENT}" stroke-opacity=".6" stroke-width="3" stroke-dasharray="7 16"/>'''
    scenes.append(svg_shell(f'{heading("Learning, made clear", ["Learn at", "your pace."], "Follow a structured path, lesson by lesson.")}{course}', "#ad714a"))

    # 4. Checklists and progress, without fabricated scores.
    progress = f'''<g transform="rotate(-5 1260 560)" filter="url(#shadow)">
      <rect x="1010" y="300" width="430" height="510" rx="30" fill="#f4ebdf"/>
      <text x="1060" y="365" fill="#8b5e3c" font-family="{SANS}" font-size="18" font-weight="700" letter-spacing="3">TOPIC CHECKLIST</text>
      <text x="1060" y="420" fill="#3b2a20" font-family="{SERIF}" font-size="36">Small steps add up.</text>
      {''.join(f'<rect x="1060" y="{470+i*66}" width="34" height="34" rx="10" fill="{("#67866b" if i<3 else "#e8ded1")}"/><path d="M1068 {487+i*66}l9 9 17 -20" fill="none" stroke="#fff8ef" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="{1 if i<3 else .1}"/><rect x="1120" y="{478+i*66}" width="{220 if i%2==0 else 180}" height="12" rx="6" fill="#d1c0aa"/>' for i in range(5))}
    </g>
    <g transform="rotate(7 1530 560)" filter="url(#shadow)">
      <rect x="1430" y="380" width="300" height="340" rx="28" fill="url(#card)" stroke="#e8c7a5" stroke-opacity=".35" stroke-width="2"/>
      <text x="1470" y="442" fill="{ACCENT}" font-family="{SANS}" font-size="16" font-weight="700" letter-spacing="3">YOUR PROGRESS</text>
      <path d="M1470 640H1690M1470 590H1690M1470 540H1690" stroke="#fff" stroke-opacity=".1"/>
      <path d="M1470 620C1505 600 1520 614 1550 565S1615 575 1640 510 1680 500 1690 470" fill="none" stroke="url(#gold)" stroke-width="8" stroke-linecap="round"/>
      <circle cx="1690" cy="470" r="12" fill="#f3d0ac" filter="url(#softglow)"/>
      <text x="1470" y="685" fill="{MUTED}" font-family="{SANS}" font-size="17">Keep moving forward</text>
    </g>'''
    scenes.append(svg_shell(f'{heading("Progress you can see", ["Every step", "moves you on."], "Know where you are. Keep growing.")}{progress}', "#9b633f"))

    # 5. Private one-to-one support.
    therapy = f'''<g filter="url(#shadow)">
      <rect x="1050" y="290" width="630" height="500" rx="38" fill="url(#card)" stroke="#f3d9bd" stroke-opacity=".28" stroke-width="2"/>
      <text x="1110" y="360" fill="{ACCENT}" font-family="{SANS}" font-size="18" font-weight="700" letter-spacing="4">ONLINE · PRIVATE · ONE-TO-ONE</text>
      <circle cx="1225" cy="510" r="94" fill="#4e382c" stroke="#d5a57c" stroke-opacity=".72" stroke-width="3"/>
      <circle cx="1225" cy="480" r="34" fill="#e2b991"/><path d="M1155 575Q1225 505 1295 575V600H1155Z" fill="#bd8a67"/>
      <circle cx="1505" cy="510" r="94" fill="#293339" stroke="#a9c2cd" stroke-opacity=".72" stroke-width="3"/>
      <circle cx="1505" cy="480" r="34" fill="#d9bfa5"/><path d="M1435 575Q1505 505 1575 575V600H1435Z" fill="#788c90"/>
      <path d="M1328 510H1400" stroke="#e5c6a6" stroke-width="3" stroke-dasharray="5 12"/>
      <circle cx="1365" cy="510" r="7" fill="{ACCENT}"/>
      <rect x="1170" y="670" width="390" height="46" rx="23" fill="#33251c" stroke="#c89168" stroke-opacity=".42"/>
      <circle cx="1205" cy="693" r="7" fill="#95b48e"/><text x="1230" y="701" fill="{INK}" font-family="{SANS}" font-size="19">A calm space to talk</text>
    </g>
    <circle cx="1380" cy="200" r="130" fill="none" stroke="#e5c4a2" stroke-opacity=".22" stroke-width="2"/><circle cx="1380" cy="200" r="92" fill="none" stroke="#e5c4a2" stroke-opacity=".14" stroke-width="2"/>'''
    scenes.append(svg_shell(f'{heading("Support, when you need it", ["You don’t", "have to do it alone."], "Private, one-to-one online therapy.")}{therapy}', "#7d7465"))

    # 6. Brand outro.
    outro = f'''<circle cx="960" cy="400" r="360" fill="url(#glow)"/><circle cx="960" cy="400" r="315" fill="none" stroke="{ACCENT}" stroke-opacity=".15" stroke-width="2"/><circle cx="960" cy="400" r="260" fill="none" stroke="{ACCENT}" stroke-opacity=".11" stroke-width="2"/>
      {logo(820, 160, 280, False)}
      <text x="960" y="570" text-anchor="middle" fill="{INK}" font-family="{SERIF}" font-size="88" font-weight="600" letter-spacing="-2">Empirica</text>
      <text x="960" y="650" text-anchor="middle" fill="{MUTED}" font-family="{SANS}" font-size="29">Learn with the best. Grow with support.</text>
      <rect x="770" y="725" width="380" height="68" rx="34" fill="url(#gold)"/>
      <text x="960" y="769" text-anchor="middle" fill="#271a12" font-family="{SANS}" font-size="22" font-weight="700" letter-spacing="1">EXPLORE YOUR PATH</text>
      <text x="960" y="900" text-anchor="middle" fill="#907966" font-family="{SANS}" font-size="18" letter-spacing="4">EMPIRICA · LEARNING &amp; GROWTH</text>'''
    scenes.append(svg_shell(outro, "#be8251"))

    paths: list[Path] = []
    for i, svg in enumerate(scenes, start=1):
        svg_path = WORK / f"scene-{i}.svg"
        png_path = WORK / f"scene-{i}.png"
        svg_path.write_text(svg, encoding="utf-8")
        run(["rsvg-convert", "-w", str(W), "-h", str(H), str(svg_path), "-o", str(png_path)])
        paths.append(png_path)
    return paths


def make_music(path: Path) -> None:
    """Compose an original, quiet ambient bed with original soft UI accents."""
    sr = 48000
    n = int(sr * TOTAL)
    t = np.arange(n, dtype=np.float64) / sr
    music = np.zeros(n, dtype=np.float64)
    # Gentle, warm suspended chords; all tones are synthesized here.
    chords = [
        (0.0, 6.0, [130.81, 196.00, 261.63, 329.63]),
        (5.6, 6.0, [146.83, 220.00, 293.66, 349.23]),
        (11.2, 6.0, [110.00, 164.81, 220.00, 261.63]),
        (16.8, 8.2, [123.47, 185.00, 246.94, 293.66]),
    ]
    for start, length, notes in chords:
        mask = (t >= start) & (t < start + length)
        local = t[mask] - start
        envelope = np.minimum(local / 1.7, 1.0) * np.minimum((length - local) / 1.2, 1.0)
        for j, f in enumerate(notes):
            phase = j * 0.8
            tone = np.sin(2 * np.pi * f * local + phase) + 0.22 * np.sin(2 * np.pi * f * 2 * local + phase)
            music[mask] += tone * envelope * (0.018 / (j + 1))
    # A slow high shimmer and stereo width.
    shimmer = np.sin(2 * np.pi * 523.25 * t) * (0.003 + 0.002 * np.sin(2 * np.pi * 0.11 * t))
    music += shimmer

    # Low, soft impact at the logo/scene transitions.
    sfx = np.zeros(n, dtype=np.float64)
    rng = np.random.default_rng(20261031)
    noise = rng.standard_normal(n)
    sos = butter(3, 2400, fs=sr, output="sos", btype="lowpass")
    filtered = sosfilt(sos, noise)
    for at in [0.0, 4.0, 8.0, 12.0, 16.0, 20.0]:
        i0 = int(at * sr)
        end = min(n, i0 + int(0.7 * sr))
        idx = np.arange(end - i0) / sr
        env = np.exp(-idx * 7.2)
        sfx[i0:end] += 0.045 * np.sin(2 * np.pi * (72 - 28 * idx) * idx) * env
        # Short, muted air swell to soften the cut.
        sw0 = max(0, i0 - int(.35 * sr))
        sw_end = min(n, i0 + int(.2 * sr))
        sw_len = sw_end - sw0
        if sw_len > 1:
            q = np.linspace(0, 1, sw_len)
            swell = np.sin(np.pi * q) ** 2
            sfx[sw0:sw_end] += filtered[sw0:sw_end] * swell * 0.002

    # Delicate topic ticks and a final soft glass-like chime.
    for at, freq in [(12.65, 1050), (13.1, 1320), (13.55, 1580)]:
        i0 = int(at * sr)
        length = int(.12 * sr)
        q = np.arange(length) / sr
        sfx[i0:i0 + length] += 0.016 * np.sin(2 * np.pi * freq * q) * np.exp(-q * 32)
    for freq, amp, delay in [(659.25, .012, 0.0), (783.99, .008, .09), (987.77, .004, .18)]:
        i0 = int(20.2 * sr + delay * sr)
        length = int(1.0 * sr)
        q = np.arange(length) / sr
        sfx[i0:i0 + length] += amp * np.sin(2 * np.pi * freq * q) * np.exp(-q * 3.5)

    # Wide but restrained stereo; master peaks remain safely below full scale.
    left = music + sfx
    right = music * 0.94 + np.roll(sfx, int(.008 * sr)) * 0.85
    stereo = np.stack([left, right], axis=1)
    fade_n = int(1.0 * sr)
    stereo[:fade_n] *= np.linspace(0, 1, fade_n)[:, None]
    stereo[-fade_n:] *= np.linspace(1, 0, fade_n)[:, None]
    stereo = np.clip(stereo, -0.9, 0.9)
    pcm = (stereo * 32767).astype("<i2")
    import wave
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def create_silent_clips(scenes: list[Path]) -> list[Path]:
    clips = []
    for i, (scene, length) in enumerate(zip(scenes, SCENE_LENGTHS), start=1):
        clip = WORK / f"clip-{i}.mp4"
        frames = int(round(length * FPS))
        # Distinct pans/zooms per shot create a product-film camera language.
        pan = ["0.15", "-0.2", "0.1", "-0.18", "0.2", "0.0"][i - 1]
        z = f"min(1.0+0.085*on/{frames},1.085)"
        x = f"iw/2-(iw/zoom/2)+({pan})*iw*(on/{frames})"
        y = f"ih/2-(ih/zoom/2)+0.025*ih*sin(on/{frames}*PI)"
        vf = f"zoompan=z='{z}':x='{x}':y='{y}':d=1:s={W}x{H}:fps={FPS},format=yuv420p"
        run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-loop", "1", "-framerate", str(FPS), "-i", str(scene),
            "-t", f"{length:.3f}", "-vf", vf,
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "19",
            "-an", "-movflags", "+faststart", str(clip),
        ])
        clips.append(clip)
    return clips


def assemble(clips: list[Path]) -> None:
    music_path = WORK / "music.wav"
    make_music(music_path)
    inputs: list[str] = []
    for clip in clips:
        inputs.extend(["-i", str(clip)])
    voice = OUT / "voiceover.wav"
    has_voice = voice.exists()
    if has_voice:
        inputs.extend(["-i", str(voice)])
        voice_index = len(clips)
    inputs.extend(["-i", str(music_path)])
    music_index = len(clips) + (1 if has_voice else 0)

    filters = []
    offsets = []
    for i in range(len(clips) - 1):
        offsets.append(sum(SCENE_LENGTHS[:i + 1]) - XFADE * (i + 1))
    for i in range(len(clips)):
        filters.append(f"[{i}:v]settb=AVTB,setpts=PTS-STARTPTS[s{i}]")
    filters.append("[s0]null[v0]")
    for i in range(1, len(clips)):
        offset = offsets[i - 1]
        filters.append(f"[v{i-1}][s{i}]xfade=transition=fade:duration={XFADE}:offset={offset:.3f}[v{i}]")
    filters.append(f"[{music_index}:a]volume=0.72,atrim=duration={TOTAL:.3f},afade=t=in:st=0:d=0.8,afade=t=out:st={TOTAL-1:.2f}:d=1.0[music]")
    if has_voice:
        filters.append(f"[{voice_index}:a]aresample=48000,volume=1.30,apad,atrim=duration={TOTAL:.3f},acompressor=threshold=0.12:ratio=2.3:attack=12:release=220[voice]")
        filters.append("[voice][music]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.90[aout]")
    else:
        filters.append("[music]anull[aout]")
    filter_complex = ";".join(filters)
    output = OUT / "empirica-motion-ad.mp4"
    run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *inputs,
        "-filter_complex", filter_complex,
        "-map", f"[v{len(clips)-1}]", "-map", "[aout]",
        "-t", f"{TOTAL:.3f}", "-r", str(FPS), "-pix_fmt", "yuv420p",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        str(output),
    ])
    print(f"Rendered {output} ({TOTAL:.2f}s, {W}x{H}, {FPS} fps)")


def main() -> None:
    if not (ROOT / "img" / "logo.svg").exists():
        raise SystemExit("Run this script from the Empirica project checkout.")
    WORK.mkdir(parents=True, exist_ok=True)
    scenes = make_scenes()
    clips = create_silent_clips(scenes)
    assemble(clips)


if __name__ == "__main__":
    main()
