#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$project_dir"
case "${1:-compile}" in
    update)
        xgettext --language=JavaScript --from-code=UTF-8 --keyword=_ \
            --add-comments=Translators: --sort-by-file --no-git --package-name=screenshot-mark \
            --copyright-holder='Screenshot Mark contributors' \
            --output=po/screenshot-mark.pot --files-from=po/POTFILES
        for catalog in po/*.po; do
            msgmerge --update --backup=none "$catalog" po/screenshot-mark.pot
        done
        ;;
    compile)
        for catalog in po/*.po; do
            language="$(basename -- "$catalog" .po)"
            destination="locale/$language/LC_MESSAGES"
            mkdir -p -- "$destination"
            msgfmt --check --check-format "$catalog" --output-file="$destination/screenshot-mark.mo"
        done
        ;;
    *)
        printf 'Usage: bash scripts/i18n.sh [update|compile]\n' >&2
        exit 2
        ;;
esac
