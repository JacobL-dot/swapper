#!/bin/sh
# Builds the Mac package for the update button: dist/Swapper-<version>-mac-arm64.zip (ad-hoc signed).
# Then upload it:  gh release create v<version> dist/Swapper-<version>-mac-arm64.zip
set -e
cd "$(dirname "$0")/.."
V=$(node -p "require('./package.json').version")
npx electron-builder --mac dir --arm64
# Signing fails inside iCloud-synced folders (they add extended attributes), so sign a clean copy in /tmp.
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
ditto --norsrc --noextattr --noqtn dist/mac-arm64/Swapper.app "$T/Swapper.app"
xattr -cr "$T/Swapper.app"
codesign --force --deep --sign - "$T/Swapper.app"
codesign --verify --deep --strict "$T/Swapper.app"
rm -f "dist/Swapper-$V-mac-arm64.zip"
ditto -c -k --keepParent "$T/Swapper.app" "dist/Swapper-$V-mac-arm64.zip"
echo "dist/Swapper-$V-mac-arm64.zip"
