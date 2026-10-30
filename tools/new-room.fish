#!/usr/bin/env fish
# ─────────────────────────────────────────────────────────────────────
# Create (or list) a teacher's Drive folders for Empirica hosting.
#
#   tools/new-room.fish "Mr. Ahmed Hassan"     # create room folders
#   tools/new-room.fish --list                 # list existing rooms
#
# Layout on the configured rclone remote (default: Moafdrawer:Google Drive):
#   Empirica/Teachers/<Teacher Name>/inbox      ← teacher drops raw lessons here
#   Empirica/Teachers/<Teacher Name>/processed  ← masters after you approve them
#
# Uses your already-configured rclone remote. Override with RCLONE_REMOTE:
#   set -x RCLONE_REMOTE "Moafdrawer:"
# ─────────────────────────────────────────────────────────────────────

set -l remote (set -q RCLONE_REMOTE; and echo $RCLONE_REMOTE; or echo "Moafdrawer:")
set -l base "$remote/Empirica/Teachers"

if test (count $argv) -eq 0
  echo "usage: tools/new-room.fish \"Teacher Name\" | --list"
  exit 1
end

if test "$argv[1]" = "--list"
  rclone lsf --dirs-only "$base/" 2>/dev/null; or echo "(no rooms yet — create one)"
  exit 0
end

set -l name $argv[1]
if test -z "$name"
  echo "Teacher name required."
  exit 1
end

echo "→ Creating room for: $name"
rclone mkdir "$base/$name/inbox" ; or begin; echo "✘ rclone mkdir failed"; exit 1; end
rclone mkdir "$base/$name/processed"
rclone mkdir "$base/$name/processed/_encoded"

echo "✔ Done. Folders:"
rclone lsf --dirs-only "$base/$name/"
echo
echo "Next steps:"
echo "  1. Share the inbox link with $name (rclone link \"$base/$name/inbox\")"
echo "  2. When they upload a lesson:"
echo "     tools/encode.fish <downloaded-file> <slug>   # slug e.g. chem-as-atomic-structure"
echo "  3. Register the lesson video in the admin API (the script prints the exact curl)."
