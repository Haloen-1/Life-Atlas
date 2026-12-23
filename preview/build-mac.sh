#!/bin/bash
# Run with bash preview/build-mac.sh <empty output directory>. Requires Google Chrome to launch.
set -eu
out=$(cd "${1:?Supply a build directory}" && pwd)
app="$out/Life Atlas Preview.app"
if [ -e "$app" ]; then echo "Build in a fresh directory to preserve the previous app." >&2; exit 1; fi
cd "$(dirname "$0")/.."
osacompile -o "$app" preview/launch.applescript
resources="$app/Contents/Resources"
web="$resources/atlas"
mkdir -p "$web/vendor"
# Include only runtime files. Keep the packaged preview visibly distinct even in a pop-out.
cp atlas-ui.js atlas-ui.css styles.css controls.css controls.js habits.js area-map.js journal.js icon.svg "$web/"
cp vendor/d3.v7.min.js "$web/vendor/"
if [ -f Life-Atlas-Windows-Reminders.zip ]; then cp Life-Atlas-Windows-Reminders.zip "$web/"; fi
sed -e '/rel="manifest"/d' -e 's/<title>Life Atlas</<title>Life Atlas Preview</' \
    -e 's|<h1>Life Atlas</h1>|<h1>Life Atlas</h1><small class="eyebrow">Preview</small>|' index.html > "$web/index.html"
sed 's/life-atlas-state-v1/life-atlas-preview-state-v1/' app.js > "$web/app.js"
sed 's/Life Atlas - Quick capture/Life Atlas Preview - Quick capture/' quick-capture.js > "$web/quick-capture.js"
grep -q 'const STORAGE_KEY = "life-atlas-preview-state-v1"' "$web/app.js"
icons="$out/Preview.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" life-atlas.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z "$((2*size))" "$((2*size))" life-atlas.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$resources/applet.icns"
plutil -remove CFBundleIconName "$app/Contents/Info.plist" 2>/dev/null || true
plutil -replace CFBundleIdentifier -string uk.lifeatlas.preview "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
