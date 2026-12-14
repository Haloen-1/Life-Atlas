#!/bin/bash
set -eu
cd "$(dirname "$0")"
bundle="${1:?Supply an absolute build directory}/Life Atlas Journal Scheduler.app"
mkdir -p "$bundle/Contents/MacOS"
cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>uk.lifeatlas.journal-scheduler</string>
<key>CFBundleExecutable</key><string>JournalScheduler</string>
<key>CFBundleName</key><string>Life Atlas Journal Scheduler</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>CFBundleURLTypes</key><array><dict>
<key>CFBundleURLName</key><string>Life Atlas journal schedule</string>
<key>CFBundleURLSchemes</key><array><string>lifeatlas-journal</string></array>
</dict></array>
</dict></plist>
PLIST
swiftc -module-cache-path "$1/ModuleCache" JournalScheduler.swift -o "$bundle/Contents/MacOS/JournalScheduler"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
"$bundle/Contents/MacOS/JournalScheduler" --test
