#!/bin/sh
# Makes the download for the Mac: KG-Reader-<version>-mac-arm64.dmg. It opens as a window with the program and the Applications folder to drag it into.
#   sh mac/dmg.sh <node> [folder for the result]     default: mac/out     runs on a Mac, after `npm ci --ignore-scripts`
# <node> goes into the program, so that nobody has to install one: bin/node of the macOS arm64 archive from nodejs.org.
# Only for Apple silicon. Signed without a certificate, even when this Mac has one: the certificate would show the name and the address of its owner.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
stop() { echo "$1" >&2; exit 1; }
[ $# -ge 1 ] || stop "Which Node.js? sh mac/dmg.sh <node> [folder for the result]"
node=$1
out=${2:-$root/mac/out}
[ "$(lipo -archs "$node" 2>/dev/null)" = arm64 ] || stop "not a Node.js for Apple silicon: $node"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

SIGN=- ARCHS=arm64 sh "$root/mac/build.sh" "$work/made" --node "$node"
app="$work/made/KG Reader.app"
inside="$app/Contents"
version=$(plutil -extract CFBundleShortVersionString raw "$inside/Info.plist")
if codesign -dvv "$app" 2>&1 | grep -q '^Authority='; then stop "It is signed with a certificate."; fi
if LC_ALL=C grep -rlq "$HOME" "$app"; then stop "It holds a path of this Mac: $(LC_ALL=C grep -rl "$HOME" "$app" | head -n 3)"; fi

# ---------- does it start, with nothing but what is in it? ----------
env -i HOME="$HOME" PATH=/usr/bin:/bin TMPDIR="$work" KGR_CHECK_PAGE=1 "$inside/MacOS/KGReader" --self-check >"$work/check" || { cat "$work/check"; stop "The self-check failed."; }
grep -q "Node.js: .*Resources/runtime/node" "$work/check" || { cat "$work/check"; stop "It does not use its own Node.js."; }

# ---------- the disk image ----------
mkdir "$work/disk"
ditto "$app" "$work/disk/KG Reader.app"
ln -s /Applications "$work/disk/Applications"
cp "$root/mac/first.txt" "$work/disk/先看這裡 Read me first.txt"
mkdir -p "$out"
dmg="$out/KG-Reader-$version-mac-arm64.dmg"
hdiutil create -quiet -ov -volname "KG Reader $version" -srcfolder "$work/disk" -fs HFS+ -format ULMO "$dmg"
hdiutil verify -quiet "$dmg"
echo "$dmg: $(du -h "$dmg" | cut -f 1), Node.js $("$node" --version)"
shasum -a 256 "$dmg"
