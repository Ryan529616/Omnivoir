#!/bin/sh
# Puts "Omnivoir.app" together. Runs on a Mac with Xcode or only its command line tools (xcode-select --install), after `npm ci`.
#   sh mac/build.sh [folder for the result] [--node <file>]     default: mac/out
#   --node   a Node.js to put inside, the one from nodejs.org; without it the program looks for the Node.js of the Mac
# ARCHS=arm64      only for Apple silicon; both kinds of processor when left out
# SIGN="<name>"    a certificate of your own. Without one the Mac asks again after every build whether the program may read a folder.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out=$root/mac/out
node=
stop() { echo "$1" >&2; exit 1; }
while [ $# -gt 0 ]; do
  case $1 in
    --node) [ $# -ge 2 ] || stop "--node needs a file"; node=$2; shift 2 ;;
    -*) stop "unknown: $1" ;;
    *) out=$1; shift ;;
  esac
done
[ "$(uname)" = Darwin ] || stop "This has to run on a Mac."
xcrun --find swiftc >/dev/null 2>&1 || stop "The Swift compiler is missing. Run: xcode-select --install"
[ -d "$root/node_modules/pdfjs-dist" ] || stop "The packages are missing. Run in $root: npm ci"
if [ -n "$node" ]; then
  [ -f "$node" ] || stop "not a file: $node"
  # The one of Homebrew needs other files of Homebrew, and would not start on another Mac.
  if otool -L "$node" | grep '^[[:space:]]' | grep -Ev '^[[:space:]]+/(usr/lib|System)/' | grep -q .; then
    stop "This Node.js needs libraries that are not part of macOS. Take the one from nodejs.org."
  fi
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app="$work/Omnivoir.app"
inside=$app/Contents
res=$inside/Resources
mkdir -p "$inside/MacOS" "$res"

# ---------- the program ----------
sdk=$(xcrun --sdk macosx --show-sdk-path)
set --
for a in ${ARCHS:-arm64 x86_64}; do
  xcrun swiftc -O -wmo -swift-version 5 -parse-as-library -module-name Omnivoir -sdk "$sdk" -target "$a-apple-macos14.0" "$root"/mac/src/*.swift -o "$work/Omnivoir-$a"
  set -- "$@" "$work/Omnivoir-$a"
done
xcrun lipo -create "$@" -output "$inside/MacOS/Omnivoir"

version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$root/package.json" | head -n 1)
cp "$root/mac/Info.plist" "$inside/Info.plist"
numeric=${version%%-*}
build=$numeric
case "$version" in
  "$numeric"-rc.*) build="${numeric}fc${version##*.}" ;;
esac
plutil -replace CFBundleShortVersionString -string "$numeric" "$inside/Info.plist"
plutil -replace CFBundleVersion -string "$build" "$inside/Info.plist"
plutil -insert OmnivoirVersion -string "$version" "$inside/Info.plist"
if [ -n "${OMNIVOIR_UPDATE_PUBLIC_KEY:-}" ]; then
  plutil -insert OmnivoirUpdateKey -string "$OMNIVOIR_UPDATE_PUBLIC_KEY" "$inside/Info.plist"
fi

# ---------- the icon ----------
icons=$work/Omnivoir.iconset
mkdir "$icons"
for s in 16 32 128 256 512; do
  d=$((s * 2))
  sips -z $s $s "$root/mac/icon.png" --out "$icons/icon_${s}x${s}.png" >/dev/null
  sips -z $d $d "$root/mac/icon.png" --out "$icons/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$res/Omnivoir.icns"

# ---------- the server and the page; of the libraries, what they load (the same as in tools/pack.mjs) ----------
for d in server web locales; do cp -RL "$root/$d" "$res/$d"; done
cp "$root/package.json" "$res/"
words=$root
[ -f "$words/LICENSE" ] || words=$root/public
cp "$words/LICENSE" "$res/"
cp -RL "$words/licenses" "$res/licenses"
part() {
  m=node_modules/$1
  shift
  for f in "$@"; do
    mkdir -p "$(dirname "$res/$m/$f")"
    cp -RL "$root/$m/$f" "$res/$m/$f"
  done
}
part pdfjs-dist package.json LICENSE legacy/build/pdf.min.mjs legacy/build/pdf.worker.min.mjs cmaps standard_fonts wasm iccs
part katex package.json LICENSE dist/katex.mjs dist/katex.min.css dist/fonts
part acorn package.json LICENSE dist/acorn.mjs
part fflate package.json LICENSE esm/browser.js
part tesseract.js package.json LICENSE.md dist/tesseract.esm.min.js dist/worker.min.js dist/worker.min.js.LICENSE.txt dist/tesseract.min.js.LICENSE.txt
part tesseract.js-core package.json LICENSE tesseract-core-lstm.wasm.js
part @tesseract.js-data/chi_tra package.json 4.0.0_best_int/chi_tra.traineddata.gz
part @tesseract.js-data/eng package.json 4.0.0_best_int/eng.traineddata.gz
# a copy that can write lessons brings the tools for it
if [ -f "$root/tools/lesson.mjs" ]; then
  mkdir -p "$res/tools" "$res/docs"
  cp "$root/tools/lesson.mjs" "$root/tools/browser.mjs" "$res/tools/"
  cp "$root/docs/lesson-guide.md" "$res/docs/"
  part pdfjs-dist legacy/build/pdf.mjs legacy/build/pdf.worker.mjs # server/lessons.mjs reads the papers with these
  part playwright-core package.json LICENSE NOTICE browsers.json index.js index.mjs lib
fi
find "$res/node_modules" -type f \( -name 'LiberationSans*' -o -name LICENSE_LIBERATION -o -name '*quickjs*' -o -name '*.ttf' -o -name '*.woff' \) -delete
find "$res" -name .DS_Store -delete
if [ -n "$node" ]; then
  mkdir "$res/runtime"
  cp -L "$node" "$res/runtime/node"
  chmod 755 "$res/runtime/node"
  codesign --verify "$res/runtime/node" 2>/dev/null || codesign --force --sign - "$res/runtime/node"
fi

# ---------- signed, and put in its place ----------
xattr -cr "$app"
codesign --force --sign "${SIGN:--}" "$app"
codesign --verify --strict "$app"
mkdir -p "$out"
rm -rf "$out/Omnivoir.app"
ditto "$app" "$out/Omnivoir.app"
echo "$out/Omnivoir.app  $version, $(xcrun lipo -archs "$inside/MacOS/Omnivoir")"
echo "Try it: \"$out/Omnivoir.app/Contents/MacOS/Omnivoir\" --self-check"
