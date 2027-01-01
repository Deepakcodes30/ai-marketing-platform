#!/usr/bin/env bash
# Builds a shareable ZIP of a project folder WITHOUT secrets or build output, then verifies the archive.
#   scripts/make-distributable.sh <project-dir> <output.zip> [top-level-name]
# Excluded: .env and every .env.* except .env.example, .env.local, key/cert files, database dumps, logs, node_modules, .next, uploads, private-uploads, coverage.
# The check at the end lists the archive and FAILS (and deletes it) if anything sensitive-looking is inside. It prints file names only, never contents.
set -euo pipefail
src="${1:?project dir}"; out="${2:?output zip}"; name="${3:-$(basename "$src")}"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/$name"
( cd "$src" && tar --exclude='./node_modules' --exclude='./.next' --exclude='./uploads' --exclude='./private-uploads' --exclude='./coverage' --exclude='*/.git' \
    --exclude='.env' --exclude='.env.*' --exclude='*.pem' --exclude='*.key' --exclude='*.p12' --exclude='*.pfx' \
    --exclude='*.sql' --exclude='*.dump' --exclude='*.log' --exclude='id_rsa*' --exclude='*service-account*.json' -cf - . ) | tar -xf - -C "$tmp/$name"
[ -f "$src/.env.example" ] && cp "$src/.env.example" "$tmp/$name/.env.example"   # the template is wanted, and holds no values
rm -f "$out"; ( cd "$tmp" && zip -qr "$out" "$name" ) 2>/dev/null || ( cd "$tmp" && python3 -m zipfile -c "$out" "$name" )
bad="$(unzip -Z1 "$out" | grep -E '(^|/)\.env($|\.)|\.(pem|key|p12|pfx|sql|dump|log)$|id_rsa|service-account' | grep -v '\.env\.example$' || true)"
if [ -n "$bad" ]; then echo "REFUSED: the archive contains sensitive-looking files:"; echo "$bad"; rm -f "$out"; exit 1; fi
echo "OK: $(unzip -Z1 "$out" | wc -l) files, no env files, keys, dumps or logs. $out"
