#!/usr/bin/env bash
# Render the extension icons from the SVG sources with headless Chrome.
# Usage: bash assets-src/render-icons.sh   (run from anywhere)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../public/icon"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
tmp="$(mktemp -d)"
mkdir -p "$out"

for size in 16 32 48 128; do
  src="icon.svg"
  [ "$size" -le 16 ] && src="icon-small.svg"
  cat > "$tmp/icon-$size.html" <<HTML
<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent}img{display:block;width:${size}px;height:${size}px}</style></head>
<body><img src="file://$here/$src"></body></html>
HTML
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --allow-file-access-from-files --window-size="$size,$size" \
    --screenshot="$out/$size.png" "file://$tmp/icon-$size.html" >/dev/null 2>&1
  echo "wrote $out/$size.png"
done
rm -rf "$tmp"
