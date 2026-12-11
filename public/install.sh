#!/bin/sh
# Installs Bridge on a Mac or Linux computer and connects it.
# Usage: curl -fsSL https://bridgeai-app.vercel.app/install.sh | sh -s CODE
set -eu

CODE="${1:-}"
BASE="https://tmlntucjubmafblcdats.supabase.co/storage/v1/object/public/downloads"
DIR="$HOME/.bridge/bin"
BIN="$DIR/bridge"

OS=$(uname -s)
ARCH=$(uname -m)
if [ "$OS" = "Darwin" ] && [ "$ARCH" = "x86_64" ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = "1" ]; then
  ARCH=arm64
fi
case "$OS-$ARCH" in
  Darwin-arm64) FILE=bridge-mac-arm64 ;;
  Darwin-x86_64) FILE=bridge-mac-x64 ;;
  Linux-x86_64 | Linux-amd64) FILE=bridge-linux-x64 ;;
  Linux-aarch64 | Linux-arm64) FILE=bridge-linux-arm64 ;;
  *)
    echo "Sorry, Bridge does not run on this computer yet ($OS $ARCH)."
    exit 1
    ;;
esac

echo "Installing Bridge..."
mkdir -p "$DIR"
TMP="$DIR/.download.$$"
trap 'rm -f "$TMP" "$TMP.bin"' EXIT
if command -v curl > /dev/null 2>&1; then
  curl -fsSL "$BASE/$FILE.gz" -o "$TMP"
elif command -v wget > /dev/null 2>&1; then
  wget -q "$BASE/$FILE.gz" -O "$TMP"
else
  echo "Bridge needs curl or wget to download. Install one of them and try again."
  exit 1
fi
gunzip -c "$TMP" > "$TMP.bin"
chmod +x "$TMP.bin"
mv -f "$TMP.bin" "$BIN"
echo "Bridge is installed at ~/.bridge/bin/bridge"

if [ -z "$CODE" ]; then
  echo "To connect this computer, run: ~/.bridge/bin/bridge join CODE"
  echo "To start Bridge again later, run: ~/.bridge/bin/bridge"
  exit 0
fi

echo "Connecting..."
rm -f "$TMP"
trap - EXIT
# The script itself arrives on standard input, so Bridge reads answers from the terminal instead.
if (exec < /dev/tty) 2> /dev/null; then
  exec "$BIN" join "$CODE" < /dev/tty
else
  exec "$BIN" join "$CODE"
fi
