#!/usr/bin/env bash
set -euo pipefail

for command in openssl dbus-run-session gnome-keyring-daemon xvfb-run; do
    command -v "$command" >/dev/null || { printf 'Smoke test requires %s.\n' "$command" >&2; exit 1; }
done

test_dir="$(mktemp -d "${TMPDIR:-/tmp}/mattgram-test.XXXXXX")"
trap 'rm -rf -- "$test_dir"' EXIT
mkdir -m 700 "$test_dir/data" "$test_dir/config" "$test_dir/cache" "$test_dir/runtime"
export XDG_DATA_HOME="$test_dir/data" XDG_CONFIG_HOME="$test_dir/config" XDG_RUNTIME_DIR="$test_dir/runtime"
export XDG_CACHE_HOME="$test_dir/cache" XDG_CURRENT_DESKTOP=GNOME LC_ALL=C.UTF-8
unset WAYLAND_DISPLAY GNOME_KEYRING_CONTROL

openssl req -x509 -newkey rsa:2048 -noenc -days 1 -subj '/CN=127.0.0.1' \
    -keyout "$test_dir/key.pem" -out "$test_dir/cert.pem" 2>"$test_dir/openssl.log" || {
    cat "$test_dir/openssl.log" >&2
    exit 1
}

dbus-run-session -- bash -euc '
    printf %s mattgram-test | gnome-keyring-daemon --unlock --components=secrets >/dev/null
    exec xvfb-run -a -s "-screen 0 1440x1000x24" node test/electron-smoke.mjs "$1"
' bash "$test_dir"
