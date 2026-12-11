#!/bin/bash
# Builds Bridge.app for Mac (Apple silicon and Intel in one app), signs it with Developer ID,
# notarizes and staples it, packs Bridge-mac.zip and Bridge-mac.dmg, and uploads both to the
# public `downloads` bucket.
#
# Usage: apps/mac/build.sh [options]
#   --no-notarize     stop after signing (no notarization, no Gatekeeper check, no upload)
#   --no-upload       do everything except the upload
#   --no-dmg          skip the .dmg
#   --adhoc           sign ad hoc for a local test build (implies --no-notarize)
#
# Environment (all optional):
#   SIGN_IDENTITY     default "Developer ID Application: Diego Prozzi (GT5MPW83L7)"
#   ASC_KEY_PATH      App Store Connect API key (.p8); default: the AuthKey_*.p8 in ~/.appstoreconnect/private_keys
#   ASC_KEY_ID        default: read from the key's file name (AuthKey_<KEYID>.p8)
#   ASC_ISSUER_ID     required for notarizing: your App Store Connect issuer id
#   NOTARY_PROFILE    use a notarytool keychain profile instead of the API key
#   HELPER_DIR        folder with ready bridge-mac-arm64 and bridge-mac-x64 (skips building and patching)
#   APP_VERSION       default: the helper's VERSION in helper/bridge.mjs
#
# Needs: Command Line Tools (swiftc, codesign, notarytool, stapler) and bun (to build the helper).
# Nothing secret is printed: the Supabase key goes to curl on stdin, never on the command line.

set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
BUILD="$HERE/build"
APP="$BUILD/Bridge.app"
ZIP="$BUILD/Bridge-mac.zip"
DMG="$BUILD/Bridge-mac.dmg"

NOTARIZE=1
UPLOAD=1
MAKE_DMG=1
ADHOC=0
for arg in "$@"; do
  case "$arg" in
    --no-notarize) NOTARIZE=0; UPLOAD=0 ;;
    --no-upload) UPLOAD=0 ;;
    --no-dmg) MAKE_DMG=0 ;;
    --adhoc) ADHOC=1; NOTARIZE=0; UPLOAD=0 ;;
    -h|--help) sed -n '2,23p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg"; exit 64 ;;
  esac
done

IDENTITY=${SIGN_IDENTITY:-"Developer ID Application: Diego Prozzi (GT5MPW83L7)"}
[ "$ADHOC" = 1 ] && IDENTITY="-"
VERSION=${APP_VERSION:-$(sed -n "s/^const VERSION = '\(.*\)'.*/\1/p" "$ROOT/helper/bridge.mjs" | head -n 1)}
VERSION=${VERSION:-0.1.0}
BUILD_NUMBER=$(date -u +%Y%m%d%H%M)
SUPABASE_URL=https://tmlntucjubmafblcdats.supabase.co
BUCKET_LIMIT=52428800   # the downloads bucket takes files up to 50 MB

step() { printf '\n== %s\n' "$*"; }
fail() { printf '\nFAILED: %s\n' "$*" >&2; exit 1; }

step "Bridge for Mac $VERSION (build $BUILD_NUMBER)"
mkdir -p "$BUILD"
rm -rf "$APP" "$BUILD/obj" "$BUILD/icon" "$ZIP" "$DMG" "$BUILD/dmg"
mkdir -p "$BUILD/obj" "$BUILD/icon"

# ---------- helper binaries ----------
# The app ships its own build of helper/bridge.mjs, with a few sentences changed for the app
# (patch-helper.mjs; helper/ itself is not touched). HELPER_DIR skips this and uses ready binaries.

if [ -n "${HELPER_DIR:-}" ]; then
  echo "Using ready helper binaries from $HELPER_DIR (not patched for the app)"
else
  step "Building the helper for the app"
  command -v bun >/dev/null || fail "bun is needed to build the helper (or set HELPER_DIR)."
  HELPER_DIR="$BUILD/helper"
  rm -rf "$HELPER_DIR" "$BUILD/helper-src"
  mkdir -p "$HELPER_DIR" "$BUILD/helper-src"
  bun "$HERE/patch-helper.mjs" "$ROOT/helper/bridge.mjs" "$BUILD/helper-src/bridge.mjs"
  for t in arm64 x64; do
    bun build "$BUILD/helper-src/bridge.mjs" --compile --minify --target="bun-darwin-$t" --outfile "$HELPER_DIR/bridge-mac-$t" >/dev/null
  done
fi
echo "Helper: $HELPER_DIR ($("$HELPER_DIR/bridge-mac-arm64" version 2>/dev/null || echo 'version unknown'))"

# ---------- app executable (arm64 + x86_64) ----------

step "Compiling the app"
SDK=$(xcrun --show-sdk-path)
for arch in arm64 x86_64; do
  xcrun swiftc -O -swift-version 5 -target "$arch-apple-macos13.0" -sdk "$SDK" \
    "$HERE"/Sources/*.swift -o "$BUILD/obj/Bridge-$arch"
done
lipo -create -output "$BUILD/obj/Bridge" "$BUILD/obj/Bridge-arm64" "$BUILD/obj/Bridge-x86_64"
lipo -info "$BUILD/obj/Bridge"

# ---------- icon ----------

step "Drawing the icon"
xcrun swiftc -O "$HERE/Icon/MakeIcon.swift" -o "$BUILD/obj/MakeIcon"
"$BUILD/obj/MakeIcon" "$BUILD/icon/AppIcon.iconset" >/dev/null
iconutil -c icns "$BUILD/icon/AppIcon.iconset" -o "$BUILD/icon/AppIcon.icns"

# ---------- bundle ----------

step "Putting Bridge.app together"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$HERE/Info.plist" "$APP/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$APP/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$BUILD_NUMBER" "$APP/Contents/Info.plist"
plutil -lint "$APP/Contents/Info.plist" >/dev/null
printf 'APPL????' > "$APP/Contents/PkgInfo"
cp "$BUILD/obj/Bridge" "$APP/Contents/MacOS/Bridge"
cp "$BUILD/icon/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
cp "$HELPER_DIR/bridge-mac-arm64" "$HELPER_DIR/bridge-mac-x64" "$APP/Contents/Resources/"
chmod 755 "$APP/Contents/MacOS/Bridge" "$APP/Contents/Resources/bridge-mac-arm64" "$APP/Contents/Resources/bridge-mac-x64"
xattr -cr "$APP"

# ---------- sign ----------

step "Signing with: $IDENTITY"
TS=(--timestamp)
[ "$ADHOC" = 1 ] && TS=()
# Inner programs first: the two helpers need the hardened runtime plus JIT for their JavaScript engine.
for h in bridge-mac-arm64 bridge-mac-x64; do
  codesign --force --options runtime ${TS[@]+"${TS[@]}"} --identifier com.diegoprozzi.bridge.helper \
    --entitlements "$HERE/Helper.entitlements" --sign "$IDENTITY" "$APP/Contents/Resources/$h"
done
codesign --force --options runtime ${TS[@]+"${TS[@]}"} --entitlements "$HERE/Bridge.entitlements" --sign "$IDENTITY" "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"

if [ "$NOTARIZE" = 0 ]; then
  ditto -c -k --keepParent --zlibCompressionLevel 9 "$APP" "$ZIP"
  step "Done (not notarized): $APP"
  ls -l "$ZIP"
  exit 0
fi

# ---------- notarize ----------

if [ -z "${NOTARY_PROFILE:-}" ]; then
  if [ -z "${ASC_KEY_PATH:-}" ]; then
    ASC_KEY_PATH=$(ls "$HOME"/.appstoreconnect/private_keys/AuthKey_*.p8 2>/dev/null | head -n 1 || true)
  fi
  [ -n "${ASC_KEY_PATH:-}" ] && [ -f "$ASC_KEY_PATH" ] || fail "No App Store Connect API key. Set ASC_KEY_PATH or NOTARY_PROFILE."
  ASC_KEY_ID=${ASC_KEY_ID:-$(basename "$ASC_KEY_PATH" | sed -n 's/^AuthKey_\(.*\)\.p8$/\1/p')}
  ASC_ISSUER_ID=${ASC_ISSUER_ID:?Set ASC_ISSUER_ID to your App Store Connect issuer id}
  NOTARY_AUTH=(--key "$ASC_KEY_PATH" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID")
else
  NOTARY_AUTH=(--keychain-profile "$NOTARY_PROFILE")
fi

json_field() { plutil -extract "$1" raw -o - - 2>/dev/null || true; }

notarize() {
  local file=$1
  local out err status id
  out=$(mktemp)
  err=$(mktemp)
  echo "Sending $(basename "$file") to Apple. This usually takes a few minutes."
  if ! xcrun notarytool submit "$file" "${NOTARY_AUTH[@]}" --wait --timeout 45m --output-format json >"$out" 2>"$err"; then
    true
  fi
  status=$(json_field status <"$out")
  id=$(json_field id <"$out")
  echo "Notary status: ${status:-none} ${id:+(submission $id)}"
  if [ "$status" != "Accepted" ]; then
    echo "--- notarytool said:"
    cat "$out" "$err"
    if [ -n "$id" ]; then
      echo "--- notary log:"
      xcrun notarytool log "$id" "${NOTARY_AUTH[@]}" 2>&1 || true
    fi
    rm -f "$out" "$err"
    fail "Notarization did not pass for $(basename "$file")."
  fi
  rm -f "$out" "$err"
}

step "Notarizing the app"
ditto -c -k --keepParent "$APP" "$BUILD/obj/Bridge-notarize.zip"
notarize "$BUILD/obj/Bridge-notarize.zip"
xcrun stapler staple "$APP"
xcrun stapler validate "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"

step "Packing Bridge-mac.zip"
ditto -c -k --keepParent --zlibCompressionLevel 9 "$APP" "$ZIP"

if [ "$MAKE_DMG" = 1 ]; then
  step "Packing Bridge-mac.dmg"
  mkdir -p "$BUILD/dmg"
  ditto "$APP" "$BUILD/dmg/Bridge.app"
  ln -s /Applications "$BUILD/dmg/Applications"
  hdiutil create -quiet -volname "Bridge" -srcfolder "$BUILD/dmg" -ov -format ULMO "$DMG"
  rm -rf "$BUILD/dmg"
  codesign --force --timestamp --sign "$IDENTITY" "$DMG"
  notarize "$DMG"
  xcrun stapler staple "$DMG"
  xcrun stapler validate "$DMG"
fi

# ---------- Gatekeeper, the way a downloaded copy is checked ----------

step "Checking Gatekeeper on a quarantined copy from the zip"
GK=$(mktemp -d "${TMPDIR:-/tmp}/bridge-gatekeeper.XXXXXX")
ditto -x -k "$ZIP" "$GK"
xattr -w com.apple.quarantine "0081;$(printf %x "$(date +%s)");Safari;" "$GK/Bridge.app"
spctl -a -vv -t exec "$GK/Bridge.app" 2>&1 | tee "$GK/spctl.txt"
grep -q "accepted" "$GK/spctl.txt" || fail "Gatekeeper did not accept the app."
if [ -f "$DMG" ]; then
  spctl -a -vv -t open --context context:primary-signature "$DMG" 2>&1 || fail "Gatekeeper did not accept the dmg."
fi
rm -rf "$GK"

# ---------- upload ----------

sizes() {
  for f in "$@"; do
    if [ -f "$f" ]; then
      printf '%s  %s bytes  sha256 %s\n' "$(basename "$f")" "$(stat -f%z "$f")" "$(shasum -a 256 "$f" | cut -d' ' -f1)"
    fi
  done
}

if [ "$UPLOAD" = 0 ]; then
  step "Done (not uploaded)"
  sizes "$ZIP" "$DMG"
  exit 0
fi

step "Uploading to the downloads bucket"
KEY=$(sed -n 's/^SUPABASE_SECRET_KEY=//p' "$ROOT/.env.local" | tr -d '"\r' | head -n 1)
[ -n "$KEY" ] || fail "SUPABASE_SECRET_KEY is missing from .env.local."

upload() {
  local file=$1 type=$2 name size code resp
  name=$(basename "$file")
  size=$(stat -f%z "$file")
  if [ "$size" -gt "$BUCKET_LIMIT" ]; then
    fail "$name is $size bytes, over the bucket's limit of $BUCKET_LIMIT bytes."
  fi
  resp=$(mktemp)
  code=$(printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$KEY" "$KEY" |
    curl -sS -K - -X POST \
      -H "x-upsert: true" \
      -H "cache-control: max-age=60" \
      -H "content-type: $type" \
      --data-binary "@$file" \
      -o "$resp" -w '%{http_code}' \
      "$SUPABASE_URL/storage/v1/object/downloads/$name")
  if [ "$code" != "200" ]; then
    echo "Upload of $name answered HTTP $code:"
    cat "$resp"; echo
    rm -f "$resp"
    fail "Upload of $name did not work."
  fi
  rm -f "$resp"
  local public="$SUPABASE_URL/storage/v1/object/public/downloads/$name"
  local served
  served=$(curl -sSI "$public" | tr -d '\r' | sed -n 's/^[Cc]ontent-[Ll]ength: //p' | tail -n 1)
  [ "$served" = "$size" ] || fail "$public serves $served bytes, expected $size."
  echo "Uploaded $public"
}

upload "$ZIP" application/zip
if [ -f "$DMG" ]; then upload "$DMG" application/x-apple-diskimage; fi

step "Done"
sizes "$ZIP" "$DMG"
