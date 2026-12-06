#!/usr/bin/env fish
# ─────────────────────────────────────────────────────────────────────
# Encode a master video into encrypted HLS chunks and upload them to R2.
#
#   tools/encode.fish <input-video> <storage-slug> [lesson-id] [720p|1080p]
#
#   <input-video>   local file (download it from the teacher's Drive inbox)
#   <storage-slug>  folder name in the R2 bucket, e.g. chem-as-atomic-structure
#   [lesson-id]     optional — prints the exact admin curl to attach it
#   [720p|1080p]    optional — target height cap (defaults to 720p so lower
#                              teacher tiers never receive un-capped >720p streams)
#
# Requires: ffmpeg, ffprobe, openssl, npx wrangler (CLOUDFLARE_API_TOKEN in env).
# ─────────────────────────────────────────────────────────────────────

set -l input $argv[1]
set -l slug $argv[2]
set -l lessonId $argv[3]
set -l qualityArg (string lower -- "$argv[4]")
set -l targetHeight 720
if test "$qualityArg" = "1080p"
  set targetHeight 1080
end
set -l bucket (set -q R2_BUCKET; and echo $R2_BUCKET; or echo "empirica-videos")

if test -z "$input" -o -z "$slug"
  echo "usage: tools/encode.fish <input-video> <storage-slug> [lesson-id] [720p|1080p]"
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

set -l sourceHeight (ffprobe -v error -select_streams v:0 -show_entries stream=height -of csv=p=0 "$input" 2>/dev/null | head -n 1 | string trim)
if test -z "$sourceHeight"
  set sourceHeight $targetHeight
end
set -l actualMaxHeight $targetHeight
if test "$sourceHeight" -lt "$targetHeight"
  set actualMaxHeight $sourceHeight
end

set -l work (mktemp -d /tmp/opencode/empirica-encode.XXXXXX)
set -l out "$work/out"
mkdir -p "$out"

echo "→ Key: generating random AES-128 key"
set -l keyhex (openssl rand -hex 16)
set -l keyfile "$work/aes.key"
printf "%s" (echo $keyhex | xxd -r -p) > "$keyfile"
printf "enc.key\n%s\n" $keyfile > "$work/keyinfo"

echo "→ Source height: "$sourceHeight"p · Encoding "$targetHeight"p-capped HLS (AES-128, 6s segments)…"
ffmpeg -hide_banner -loglevel error -y -i "$input" \
  -vf "scale=-2:min($targetHeight\,ih):flags=lanczos,format=yuv420p" \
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
set -l sizeBytes 0
for f in "$out"/seg_*.ts "$out"/index.m3u8
  set -l name (basename "$f")
  set -l fbytes (wc -c < "$f" | string trim)
  set sizeBytes (math "$sizeBytes + $fbytes")
  npx wrangler r2 object put "$bucket/$slug/$name" --file "$f" --remote --quiet
  or begin
    echo "✘ Upload failed for $name (is R2 enabled on the account?)"
    exit 1
  end
end

set -l total (du -sh "$out" | cut -f1)
echo
echo "✔ Encoded and uploaded: $slug ($total · $sizeBytes bytes · capped at "$targetHeight"p)"
echo "──────────────────────────────────────────────"
echo "  storagePath:  $slug"
echo "  AES key hex:  $keyhex"
echo "  sourceHeight: $sourceHeight"
echo "  maxHeight:    $targetHeight"
echo "  sizeBytes:    $sizeBytes"
echo "──────────────────────────────────────────────"
echo "Register it now (key is stored encrypted; this is the only time it's printed):"
if test -n "$lessonId"
  echo "  curl -X POST \"\$EMPIRICA/app/api/admin/lessons/$lessonId/video\" \\"
else
  echo "  curl -X POST \"\$EMPIRICA/app/api/admin/lessons/<LESSON_ID>/video\" \\"
end
echo "    -b admin-cookies.txt -H 'content-type: application/json' \\"
echo "    -d '{\"storagePath\":\"$slug\",\"keyHex\":\"$keyhex\",\"sourceHeight\":$sourceHeight,\"maxHeight\":$targetHeight,\"sizeBytes\":$sizeBytes}'"
echo
echo "Keep the master in the teacher's Drive 'processed' folder:"
echo "  rclone copy \"$input\" \"\$RCLONE_REMOTE/Empirica/Teachers/<Teacher>/processed/\""
echo
echo "Temp files kept at: $work"
