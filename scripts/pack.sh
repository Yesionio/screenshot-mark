#!/usr/bin/env bash
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="${1:-$project_dir/dist}"
mkdir -p -- "$output_dir"
output_dir="$(cd -- "$output_dir" && pwd)"
gnome-extensions pack --force \
    --extra-source=notificationBridge.js \
    --extra-source=editor \
    --extra-source=README.md \
    --extra-source=LICENSE \
    --out-dir="$output_dir" "$project_dir"
printf '已打包：%s/screenshot-mark@yesion.shell-extension.zip\n' "$output_dir"
