#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "${BASH_SOURCE[0]}")/.."

runtime="${ELECTRON_DIST:-$PWD/node_modules/electron/dist}"
if [[ ! -x "$runtime/electron" ]]; then
    printf 'Electron is missing. Run npm ci or set ELECTRON_DIST to an installed Electron distribution.\n' >&2
    exit 1
fi

npm run build

data_home="${XDG_DATA_HOME:-$HOME/.local/share}"
app_dir="$data_home/mattgram"
launcher="$HOME/.local/bin/mattgram"
desktop_entry="$data_home/applications/mattgram.desktop"
icon_dir="$data_home/icons/hicolor/scalable/apps"
mkdir -p -- "$app_dir" "$(dirname "$launcher")" "$(dirname "$desktop_entry")" "$icon_dir"

stage="$(mktemp -d -- "$app_dir/.install.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
cp -a -- "$runtime" "$stage/runtime"
cp -a -- electron dist package.json "$app_dir/"
install -D -m 644 -- desktop/mattgram.png "$app_dir/desktop/mattgram.png"
if [[ -d "$app_dir/runtime" ]]; then
    mv -- "$app_dir/runtime" "$stage/runtime-old"
fi
mv -- "$stage/runtime" "$app_dir/runtime"
printf '#!/usr/bin/env bash\nexec %q --class=mattgram %q "$@"\n' "$app_dir/runtime/electron" "$app_dir" > "$launcher"
chmod 755 -- "$launcher"
install -m 644 -- desktop/mattgram.svg "$icon_dir/mattgram.svg"
awk -v launcher="$launcher" -v icon="$app_dir/desktop/mattgram.png" '
    $0 == "Exec=\"@LAUNCHER@\"" { print "Exec=\"" launcher "\""; next }
    $0 == "Icon=@ICON@" { print "Icon=" icon; next }
    { print }
' \
    desktop/mattgram.desktop > "$desktop_entry"

printf 'Mattgram installed. Launch it from your app menu or run %s.\n' "$launcher"
