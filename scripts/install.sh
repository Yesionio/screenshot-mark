#!/usr/bin/env bash
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
for dependency in gjs gnome-extensions msgfmt glib-compile-schemas zip; do
    command -v "$dependency" >/dev/null || { printf '缺少依赖：%s\n' "$dependency" >&2; exit 1; }
done
# Check the same introspection modules the standalone editor imports.
gjs -c 'imports.gi.versions.Gtk="4.0"; imports.gi.versions.Adw="1"; const {Gtk,Adw,GdkPixbuf,PangoCairo}=imports.gi; const Cairo=imports.cairo; if (!Gtk.FileChooserNative || !Adw.MessageDialog || !GdkPixbuf.Pixbuf || !PangoCairo.show_layout || !Cairo.ImageSurface) throw new Error("缺少编辑器组件");'
build_dir="$(mktemp -d "${PI_SCRATCH_DIR:-${TMPDIR:-/tmp}}/screenshot-mark-install.XXXXXX")"
trap 'rm -rf -- "$build_dir"' EXIT
bash "$project_dir/scripts/pack.sh" "$build_dir"
gnome-extensions install --force "$build_dir/screenshot-mark@Yesionio.github.com.shell-extension.zip"
printf '%s\n' '已安装到当前用户的扩展目录。' \
    '首次安装请注销并重新登录，再运行：gnome-extensions enable screenshot-mark@Yesionio.github.com' \
    '更新后也建议注销并重新登录，以加载新的 Shell 模块。'
