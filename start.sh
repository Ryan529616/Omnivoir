#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -d node_modules/pdfjs-dist ]; then
  printf '%s\n' 'Install dependencies once with npm ci --ignore-scripts before starting.' >&2
  exit 1
fi
exec node server/server.mjs
