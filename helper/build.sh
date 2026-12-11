#!/bin/sh
# Builds the Bridge helper for each system and uploads it to the public downloads bucket.
# Usage: sh helper/build.sh            build everything and upload
#        sh helper/build.sh --no-upload
#        TARGETS="darwin-arm64 darwin-x64" sh helper/build.sh   build only some systems
set -eu
cd "$(dirname "$0")/.."

VERSION=$(sed -n "s/^const VERSION = '\(.*\)'.*/\1/p" helper/bridge.mjs | head -n 1)
DIST=helper/dist
TARGETS=${TARGETS:-"darwin-arm64 darwin-x64 linux-x64 linux-arm64 windows-x64"}
[ -n "$VERSION" ] || { echo "Could not read VERSION from helper/bridge.mjs"; exit 1; }

rm -rf "$DIST"
mkdir -p "$DIST"
echo "Building Bridge $VERSION"

name_for() {
  case "$1" in
    darwin-arm64) echo bridge-mac-arm64 ;;
    darwin-x64) echo bridge-mac-x64 ;;
    linux-x64) echo bridge-linux-x64 ;;
    linux-arm64) echo bridge-linux-arm64 ;;
    windows-x64) echo bridge-windows-x64 ;;
    *) echo "Unknown target $1" >&2; exit 1 ;;
  esac
}

for target in $TARGETS; do
  name=$(name_for "$target")
  bun build helper/bridge.mjs --compile --minify --target="bun-$target" --outfile "$DIST/$name" > /dev/null
  if [ "$target" = "windows-x64" ]; then
    [ -f "$DIST/$name.exe" ] || mv "$DIST/$name" "$DIST/$name.exe"
    rm -rf "$DIST/win"
    mkdir -p "$DIST/win"
    cp "$DIST/$name.exe" "$DIST/win/bridge.exe"
    (cd "$DIST/win" && zip -q -9 "../$name.zip" bridge.exe)
    rm -rf "$DIST/win"
    echo "  $name.zip"
  else
    gzip -9 -c "$DIST/$name" > "$DIST/$name.gz"
    echo "  $name.gz"
  fi
done

bun build helper/bridge.mjs --target=node --outfile "$DIST/bridge.mjs" > /dev/null
chmod +x "$DIST/bridge.mjs"
echo "  bridge.mjs"
printf '{"version": "%s"}\n' "$VERSION" > "$DIST/version.json"
echo "  version.json"

if [ "${1:-}" = "--no-upload" ]; then
  exit 0
fi

# Upload with the secret key from .env.local. The key goes to curl on stdin, never on the command line or the screen.
URL=$(sed -n 's/^NEXT_PUBLIC_SUPABASE_URL=//p' .env.local | tr -d '"\r' | head -n 1)
KEY=$(sed -n 's/^SUPABASE_SECRET_KEY=//p' .env.local | tr -d '"\r' | head -n 1)
[ -n "$URL" ] && [ -n "$KEY" ] || { echo "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local"; exit 1; }

upload() {
  file=$1
  type=$2
  printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$KEY" "$KEY" |
    curl -fsS -K - -X POST \
      -H "x-upsert: true" \
      -H "cache-control: max-age=60" \
      -H "content-type: $type" \
      --data-binary "@$DIST/$file" \
      -o /dev/null \
      "$URL/storage/v1/object/downloads/$file"
  echo "Uploaded $file"
}

for f in "$DIST"/*.gz; do [ -f "$f" ] && upload "$(basename "$f")" application/gzip; done
for f in "$DIST"/*.zip; do [ -f "$f" ] && upload "$(basename "$f")" application/zip; done
upload bridge.mjs text/javascript
upload version.json application/json
echo "Done. Files are at $URL/storage/v1/object/public/downloads/"
