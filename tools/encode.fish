#!/usr/bin/env fish
# ─────────────────────────────────────────────────────────────────────
# Encode a master video into encrypted HLS chunks and upload them to R2.
#
#   tools/encode.fish <input-video> <storage-slug> [lesson-id]
#
#   <input-video>   local file (download it from the teacher's Drive inbox)
#   <storage-slug>  folder name in the R2 bucket, e.g. chem-as-atomic-structure
#   [lesson-id]     optional — prints the exact admin curl to attach it
#
# What it does:
#   1. Generates a random 16-byte AES-128 key (per video, never uploaded).
#   2. Re-encodes to 720p H.264 + AAC, sliced into 6-second .ts segments.
#   3. Encrypts every segment with AES-128 (HLS), playlist references "enc.key"
#      which the Empirica API serves only to enrolled students.
#   4. Uploads segments + index.m3u8 to R2 (bucket empirica-videos).
#   5. Prints the key hex ONCE — register it with the admin API; it is stored
#      AES-GCM-encrypted in D1, so the playlist alone is useless.
#
# Requires: ffmpeg, openssl, npx wrangler (CLOUDFLARE_API_TOKEN in env).
# ─────────────────────────────────────────────────────────────────────

set -l input $argv[1]
set -l slug $argv[2]
set -l lessonId $argv[3]
set -l bucket (set -q R2_BUCKET; and echo $R2_BUCKET; or echo "empirica-videos")

if test -z "$input" -o -z "$slug"
  echo "usage: tools/encode.fish <input-video> <storage-slug> [lesson-id]"
  exit 1
end
if not test -f "$input"
  echo "✘ Input not found: $input"
  exit 1
end
if not set -q CLOUDFLARE_API_TOKEN
  echo "✘ CLOUDFLARE_API_TOKEN is not set — needed to upload to R2."
  exit 1
end

set -l work (mktemp -d /tmp/opencode/empirica-encode.XXXXXX)
set -l out "$work/out"
mkdir -p "$out"

echo "→ Key: generating random AES-128 key"
set -l keyhex (openssl rand -hex 16)   # 16 bytes = 32 hex chars
set -l keyfile "$work/aes.key"
printf "%s" (echo $keyhex | xxd -r -p) > "$keyfile"

# ffmpeg key info: URI written into the playlist + local key path
printf "enc.key\n%s\n" $keyfile > "$work/keyinfo"

echo "→ Encoding 720p HLS (AES-128, 6s segments)…"
ffmpeg -hide_banner -loglevel error -y -i "$input" \
  -vf "scale=-2:720:flags=lanczos,format=yuv420p" \
  -c:v libx264 -preset veryfast -crf 23 -profile:v main -pix_fmt yuv420p \
  -g 48 -keyint_min 48 -sc_threshold 0 \
  -c:a aac -b:a 128k -ac 2 \
  -f hls -hls_time 6 -hls_playlist_type vod \
  -hls_segment_filename "$out/seg_%05d.ts" \
  -hls_key_info_file "$work/keyinfo" \
  "$out/index.m3u8"
or begin
  echo "✘ ffmpeg failed"
  exit 1
end

echo "→ Uploading chunks to R2 bucket '$bucket' under '$slug/'…"
for f in "$out"/seg_*.ts "$out"/index.m3u8
  set -l name (basename "$f")
  npx wrangler r2 object put "$bucket/$slug/$name" --file "$f" --remote --quiet
  or begin
    echo "✘ Upload failed for $name (is R2 enabled on the account?)"
    exit 1
  end
end

set -l total (du -sh "$out" | cut -f1)
echo
echo "✔ Encoded and uploaded: $slug ($total)"
echo "──────────────────────────────────────────────"
echo "  storagePath:  $slug"
echo "  AES key hex:  $keyhex"
echo "──────────────────────────────────────────────"
echo "Register it now (key is stored encrypted; this is the only time it's printed):"
if test -n "$lessonId"
  echo "  curl -X POST \"\$EMPIRICA/app/api/admin/lessons/$lessonId/video\" \\"
else
  echo "  curl -X POST \"\$EMPIRICA/app/api/admin/lessons/<LESSON_ID>/video\" \\"
end
echo "    -b admin-cookies.txt -H 'content-type: application/json' \\"
echo "    -d '{\"storagePath\":\"$slug\",\"keyHex\":\"$keyhex\"}'"
echo
echo "Keep the master in the teacher's Drive 'processed' folder:"
echo "  rclone copy \"$input\" \"\$RCLONE_REMOTE/Empirica/Teachers/<Teacher>/processed/\""
echo
echo "Temp files kept at: $work"
