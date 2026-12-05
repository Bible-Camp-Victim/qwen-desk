#!/bin/zsh
# Build "Qwen Desk.app" (ad-hoc signed) and install it to /Applications.
set -e
cd "$(dirname "$0")"
APP="build/Qwen Desk.app"
rm -rf build && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O -o "$APP/Contents/MacOS/QwenDesk" QwenDesk.swift -framework AppKit -framework WebKit
cp QwenDesk.icns "$APP/Contents/Resources/"
# the server lives in this repo; the app finds it through this file
(cd .. && pwd) > "$APP/Contents/Resources/repo-path.txt"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Qwen Desk</string>
  <key>CFBundleDisplayName</key><string>Qwen Desk</string>
  <key>CFBundleIdentifier</key><string>local.qwen-desk</string>
  <key>CFBundleExecutable</key><string>QwenDesk</string>
  <key>CFBundleIconFile</key><string>QwenDesk</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.2</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
# Sign with a stable identity when one exists, so macOS permissions (Accessibility, Screen Recording)
# survive rebuilds; ad-hoc otherwise. Override with QD_SIGN="Apple Development: …" or QD_SIGN=-.
SIGN=${QD_SIGN:-$(security find-identity -p codesigning -v 2>/dev/null | awk -F'"' '/Apple Development|Developer ID Application/{print $2; exit}')}
codesign --force --deep -s "${SIGN:--}" "$APP" && echo "signed: ${SIGN:-ad-hoc}"
DEST=/Applications; [ -w /Applications ] || DEST=~/Applications; mkdir -p $DEST
rm -rf "$DEST/Qwen Desk.app" && cp -R "$APP" "$DEST/"
echo "installed: $DEST/Qwen Desk.app"
