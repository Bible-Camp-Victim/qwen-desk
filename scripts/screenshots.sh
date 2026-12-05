#!/bin/zsh
# Capture README screenshots with headless Chrome against a running server (uses ?demo=1 so no real name appears).
# Usage: scripts/screenshots.sh <chat-id>
set -e
cd "$(dirname "$0")/.."
T=$(cat ~/.qwen-desk/token); CHAT=${1:-}; OUT=docs/images; TMP=$(mktemp -d)
C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
shot() { perl -e "alarm 40; exec @ARGV" "$C" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$TMP/profile" --window-size=1440,900 --virtual-time-budget=9000 \
  --screenshot="$1" "http://127.0.0.1:8097/?k=$T&demo=1&$2" >/dev/null 2>&1 || true; }
typeset -A THEME=(claude light clay light graphite light noir dark mist light studio dark midnight dark blossom light grove light tide light ink light sunset dark)
mkdir -p "$OUT" "$TMP/sets"
for s in claude clay graphite noir mist studio midnight blossom grove tide ink sunset; do
  shot "$TMP/sets/$s.png" "design=$s&theme=${THEME[$s]}&chat=$CHAT"
  magick "$TMP/sets/$s.png" -resize 720x450 -gravity south -background '#00000000' -splice 0x34 -fill '#888' -font /System/Library/Fonts/Helvetica.ttc -pointsize 20 -annotate +0+6 "$s" "$TMP/sets/$s-l.png"
done
magick montage "$TMP"/sets/{claude,clay,graphite,noir,mist,studio,midnight,blossom,grove,tide,ink,sunset}-l.png -tile 4x3 -geometry +12+12 -background none "$OUT/design-sets.png"
shot "$OUT/chat-clay-dark.png" "design=clay&theme=dark&chat=$CHAT"
shot "$OUT/environment.png" "design=graphite&theme=dark&chat=$CHAT&pane=environment"
shot "$OUT/artifacts.png" "design=clay&theme=light&view=artifacts"
shot "$OUT/settings.png" "design=noir&theme=dark&view=settings"
shot "$OUT/plugins.png" "design=mist&theme=light&view=plugins"
shot "$OUT/home.png" "design=clay&theme=dark"
for f in "$OUT"/*.png; do magick "$f" -strip "$f"; done
rm -rf "$TMP"; ls -la "$OUT"
