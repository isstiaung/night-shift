#!/bin/bash
# Puts the map online: tools/map/publish.sh VERSION [tiles|labels]   (see tools/map/README.md)
# Files are cached for good, so a rebuilt map needs a new VERSION, set in public/map-style.json too.
set -euo pipefail
cd "$(dirname "$0")/../.."
export V="${1:?give a version, such as 20261214}" WRANGLER_HIDE_BANNER=true WRANGLER_SEND_METRICS=false
what="${2:-all}" OUT=tools/map/out FROM=https://tiles.openfreemap.org
put() { # key, file, type
  node_modules/.bin/wrangler r2 object put "night-shift-map/$V/$1" --file "$2" --remote --content-type "$3" \
    --cache-control "public, max-age=31536000, immutable" </dev/null >/dev/null 2>&1 && echo "ok $1" || { echo "FAILED $1"; return 1; }
}
export -f put
if [ "$what" != tiles ]; then
  mkdir -p "$OUT/fonts/Noto Sans Regular" "$OUT/sprites"
  for f in ofm.json ofm.png ofm@2x.json ofm@2x.png; do [ -s "$OUT/sprites/$f" ] || curl -sf "$FROM/sprites/ofm_f384/$f" -o "$OUT/sprites/$f"; done
  for i in $(seq 0 255); do r="$((i * 256))-$((i * 256 + 255))"; f="$OUT/fonts/Noto Sans Regular/$r.pbf"; [ -s "$f" ] || curl -sf "$FROM/fonts/Noto%20Sans%20Regular/$r.pbf" -o "$f"; done
  [ -s "$OUT/fonts/OFL.txt" ] || curl -sf https://raw.githubusercontent.com/notofonts/latin-greek-cyrillic/main/OFL.txt -o "$OUT/fonts/OFL.txt"
  (cd "$OUT" && find fonts sprites -type f -print0) | xargs -0 -n 1 -P 12 bash -c 'case "$0" in *.pbf) t=application/x-protobuf;; *.json) t=application/json;; *.txt) t=text/plain;; *) t=image/png;; esac; put "$0" "tools/map/out/$0" "$t"'
fi
if [ "$what" != labels ]; then for f in planet relief; do put "$f.pmtiles" "$OUT/$f.pmtiles" application/octet-stream; done; fi
