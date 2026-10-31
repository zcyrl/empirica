# Empirica motion ad

`empirica-motion-ad.mp4` is a 25-second, 16:9 (1920×1080), 30 fps motion-ad draft. It uses Empirica's mocha palette and hexagon mark, with layered 2.5D camera moves, original synthesized music, soft UI-style sound effects, and a synthetic English scratch voiceover.

## Re-render

From the repository root, run:

```bash
python3 video/render_ad.py
```

The renderer uses Python, NumPy, SciPy, `rsvg-convert`, and FFmpeg. It writes temporary scene images and clips under `/tmp/opencode/empirica-ad/` and places the finished MP4 here. `video/voiceover.wav` is the editable narration stem. Replace the scratch voice with an approved recorded or licensed performance before publishing a paid campaign, then rerun the renderer.

The ad is a video, so it cannot transmit real device haptics. Tactile clicks and soft impacts are represented in its sound design instead.
