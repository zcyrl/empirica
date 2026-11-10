# Hosting a teacher's video (Drive → encrypted chunks → app)

Videos are **mastered on your Drive** (via your existing rclone remote) and
**served by Cloudflare R2 as AES-128 encrypted HLS chunks**. The decryption key
lives only in D1, encrypted with `TOKEN_ENC_KEY`, and is handed out by the API
only to students enrolled in that course. The playlist file by itself is useless.

## One-time setup

1. Enable **R2** in the Cloudflare dashboard (Storage & Databases → R2 → Enable,
   free tier is 10 GB), create the `empirica-videos` bucket, then uncomment the
   `r2_buckets` binding in `wrangler.jsonc` and redeploy. Until then
   `/api/video/*` returns 503 by design; YouTube lesson links still work.
2. Export your token for uploads: `set -x CLOUDFLARE_API_TOKEN ...`
3. Make sure `ffmpeg`, `openssl`, `rclone`, and `wrangler` are installed (they are on this machine).

## 1. Create the teacher's folders

```fish
tools/new-room.fish "Mr. Ahmed Hassan"
tools/new-room.fish --list
```

This creates on your Drive:

```
Empirica/Teachers/Mr. Ahmed Hassan/inbox      ← send this link to the teacher
Empirica/Teachers/Mr. Ahmed Hassan/processed  ← keep approved masters here
```

## 2. When a lesson arrives

Download it, encode, and upload in one step:

```fish
rclone copy "Moafdrawer:Empirica/Teachers/Mr. Ahmed Hassan/inbox/atomic.mp4" ./atomic.mp4
tools/encode.fish ./atomic.mp4 chem-as-atomic-structure 42
```

`42` is the lesson ID (admin → Users/Rooms, or the `lessons` table). The script:

- generates a random AES-128 key per video,
- re-encodes to 720p H.264/AAC and slices it into 6-second `.ts` chunks,
- encrypts every chunk (AES-128 HLS) and uploads chunks + `index.m3u8` to R2,
- prints the **key hex once** and the exact curl to register it.

## 3. Register the video on the lesson

```fish
curl -X POST "https://empirica.pages.dev/api/admin/lessons/42/video" \
  -b admin-cookies.txt -H 'content-type: application/json' \
  -d '{"storagePath":"chem-as-atomic-structure","keyHex":"<32-hex>"}'
```

The key is encrypted with AES-GCM before it touches D1.

## 4. Playback protections

- `GET /api/video/:id/playlist` — rewritten m3u8, requires enrollment (admins bypass).
- `GET /api/video/:id/file/seg_00001.ts` — chunk, requires enrollment.
- `GET /api/video/:id/file/enc.key` — key, requires enrollment.
- Player: hls.js, watermark (alias + timestamp, drifting), blank on tab switch,
  download/inspection shortcuts blocked, resume position saved.

Screen recording cannot be *prevented* by any website — the encrypted chunks +
watermark + focus-loss blanking make casual capture traceable and impractical.

## Moving a course between teachers

Rooms are isolated by `courses.teacher_id`. A teacher's endpoints only ever
query their own room, so no cross-room reads/edits are possible.
