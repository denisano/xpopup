#!/bin/sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$ROOT_DIR"

BIN_DIR="$ROOT_DIR/node_modules/.bin"
TERSER="$BIN_DIR/terser"
CLEANCSS="$BIN_DIR/cleancss"

if [ ! -x "$TERSER" ] || [ ! -x "$CLEANCSS" ]; then
  echo "Build tools are not installed. Run 'npm install' first." >&2
  exit 1
fi

mkdir -p dist/js dist/css

"$TERSER" \
  --compress \
  --mangle \
  --output dist/js/jquery.xpopup.min.js \
  -- src/js/jquery.xpopup.js \
  src/js/xpopup_utils.js \
  src/js/xpopup_storage.js \
  src/js/xpopup_window_image.js \
  src/js/xpopup_window_ui.js \
  src/js/xpopup_window_size.js \
  src/js/xpopup_window_anim.js \
  src/js/xpopup_window_ctrl.js \
  src/js/xpopup_gallery.js \
  src/js/xpopup_types.js \
  src/js/xpopup_autorun.js

cat banner.txt dist/js/jquery.xpopup.min.js > dist/js/jquery.xpopup.min.js.tmp
mv -f dist/js/jquery.xpopup.min.js.tmp dist/js/jquery.xpopup.min.js

"$CLEANCSS" src/css/xpopup-icons.css > dist/css/xpopup-icons.min.css.tmp
cat banner.txt dist/css/xpopup-icons.min.css.tmp > dist/css/xpopup-icons.min.css
rm -f dist/css/xpopup-icons.min.css.tmp

cat src/css/xpopup.css src/css/xpopup-icons.css src/css/xpopup-skins.css | "$CLEANCSS" > dist/css/xpopup.min.css.tmp
cat banner.txt dist/css/xpopup.min.css.tmp > dist/css/xpopup.min.css
rm -f dist/css/xpopup.min.css.tmp
