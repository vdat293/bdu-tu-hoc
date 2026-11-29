#!/bin/sh
set -eu

if [ "${CLIENT_ASSET_HISTORY_ENABLED:-true}" = "false" ]; then
  echo "[asset-history] Disabled via CLIENT_ASSET_HISTORY_ENABLED=false."
  exit 0
fi

SRC_DIR="/usr/share/nginx/html/app-assets"
DEST_DIR="${CLIENT_ASSET_HISTORY_DIR:-/var/cache/bdu-client-assets/app-assets}"
KEEP_DAYS="${CLIENT_ASSET_HISTORY_DAYS:-30}"

case "$KEEP_DAYS" in
  ''|*[!0-9]*) KEEP_DAYS=30 ;;
esac

if [ ! -d "$SRC_DIR" ]; then
  exit 0
fi

mkdir -p "$DEST_DIR"

copied=0
for src_file in "$SRC_DIR"/*; do
  [ -f "$src_file" ] || continue
  base_name=$(basename "$src_file")
  if [ ! -e "$DEST_DIR/$base_name" ]; then
    cp -p "$src_file" "$DEST_DIR/$base_name"
    copied=$((copied + 1))
  fi
done

removed=0
if [ "$KEEP_DAYS" -gt 0 ]; then
  while IFS= read -r expired_file; do
    [ -n "$expired_file" ] || continue
    rm -f "$expired_file"
    removed=$((removed + 1))
  done <<EOF
$(find "$DEST_DIR" -type f -mtime +"$KEEP_DAYS" 2>/dev/null || true)
EOF
fi

echo "[asset-history] Synced $copied new chunk(s), pruned $removed expired chunk(s) (>${KEEP_DAYS}d)."
