#!/usr/bin/env bash
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "${1:-}" != --inside ]]; then
    bash "$project_dir/scripts/build.sh"
    export SCREENSHOT_MARK_TEST_ROOT
    # Keep Wayland socket paths below the Unix socket limit even in session scratch.
    SCREENSHOT_MARK_TEST_ROOT="$(mktemp -d "${PI_SCRATCH_DIR:-${TMPDIR:-/tmp}}/sm.XXXXXX")"
    printf '隔离测试目录：%s\n' "$SCREENSHOT_MARK_TEST_ROOT"
fi
: "${SCREENSHOT_MARK_TEST_ROOT:?Run without --inside}"
export XDG_DATA_HOME="$SCREENSHOT_MARK_TEST_ROOT/data"
export XDG_CONFIG_HOME="$SCREENSHOT_MARK_TEST_ROOT/config"
export XDG_CACHE_HOME="$SCREENSHOT_MARK_TEST_ROOT/cache"
# Set this BEFORE dbus-run-session: activated portal services inherit the
# bus daemon's environment, not subsequent changes made by this script.
# Sharing the host runtime directory can unmount the host document portal.
export XDG_RUNTIME_DIR="$SCREENSHOT_MARK_TEST_ROOT/r"
mkdir -p -- "$XDG_RUNTIME_DIR"
chmod 700 -- "$XDG_RUNTIME_DIR"
export GSETTINGS_BACKEND=keyfile GIO_USE_VFS=local GNOME_SHELL_SESSION_MODE=user
mkdir -p "$XDG_DATA_HOME/gnome-shell/extensions" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$SCREENSHOT_MARK_TEST_ROOT/pictures"
if [[ "${1:-}" != --inside ]]; then
    exec dbus-run-session -- bash "$project_dir/scripts/test-shell.sh" --inside
fi
printf 'XDG_PICTURES_DIR="%s/pictures"\n' "$SCREENSHOT_MARK_TEST_ROOT" > "$XDG_CONFIG_HOME/user-dirs.dirs"
ln -s "$project_dir" "$XDG_DATA_HOME/gnome-shell/extensions/screenshot-mark@Yesionio.github.com"
cp -R "$project_dir/tests/shell" "$XDG_DATA_HOME/gnome-shell/extensions/screenshot-mark-test@local"
gsettings set org.gnome.shell enabled-extensions "['screenshot-mark@Yesionio.github.com', 'screenshot-mark-test@local']"
gsettings set org.gnome.shell disabled-extensions '[]'
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.desktop.session idle-delay 0
gnome-shell --wayland --headless --virtual-monitor 1280x800 --no-x11 > "$SCREENSHOT_MARK_TEST_ROOT/shell.log" 2>&1 &
shell_pid=$!
trap 'kill "$shell_pid" 2>/dev/null || true; wait "$shell_pid" 2>/dev/null || true' EXIT
for ((attempt = 0; attempt < 150; attempt++)); do
    if [[ -f "$SCREENSHOT_MARK_TEST_ROOT/result.txt" ]]; then
        cat "$SCREENSHOT_MARK_TEST_ROOT/result.txt"
        if grep -q '^FAIL' "$SCREENSHOT_MARK_TEST_ROOT/result.txt"; then exit 1; fi
        exit 0
    fi
    if ! kill -0 "$shell_pid" 2>/dev/null; then break; fi
    sleep 0.2
done
cat "$SCREENSHOT_MARK_TEST_ROOT/shell.log"
printf '%s\n' 'FAIL isolated Shell test did not finish' >&2
exit 1
