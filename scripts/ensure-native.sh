#!/usr/bin/env bash
# Ensure node-datachannel native binary is present (Bun may skip install scripts).
set -euo pipefail
mapfile -t pkgs < <(find node_modules -path '*/node-datachannel/package.json' 2>/dev/null | head -20)
for pkg in "${pkgs[@]:-}"; do
  dir="$(dirname "$pkg")"
  if [[ ! -f "$dir/build/Release/node_datachannel.node" ]]; then
    (cd "$dir" && npx --yes prebuild-install -r napi) || true
  fi
done
