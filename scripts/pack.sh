#!/usr/bin/env bash
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="${1:-$project_dir/dist}"
mkdir -p -- "$output_dir"
output_dir="$(cd -- "$output_dir" && pwd)"
# Prepare translations and local schemas for the standalone editor.
bash "$project_dir/scripts/build.sh"
gnome-extensions pack --force \
    --podir="$project_dir/po" \
    --gettext-domain=screenshot-mark \
    --extra-source=i18n.js \
    --extra-source=notificationBridge.js \
    --extra-source=schemas \
    --extra-source=editor \
    --extra-source=README.md \
    --extra-source=LICENSE \
    --out-dir="$output_dir" "$project_dir"
# gnome-extensions strips compiled schemas because installation normally rebuilds
# them. Include ours explicitly so the bundled standalone editor also runs unpacked.
(cd -- "$project_dir" && zip -q "$output_dir/screenshot-mark@Yesionio.github.com.shell-extension.zip" schemas/gschemas.compiled)
printf '已打包：%s/screenshot-mark@Yesionio.github.com.shell-extension.zip\n' "$output_dir"
