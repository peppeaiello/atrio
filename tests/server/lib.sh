#!/bin/bash
# Shared helpers for the tests of the services on the server. Each test file sources this, calls
# `sandbox` for a fresh folder, and uses `request` and `check`. Nothing outside the sandbox is
# touched: the services run with ATRIO_* paths inside it and a fake docker (fake/docker).
set -uo pipefail

TESTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Numbers written the Italian way (12,5), when that language is installed: the services must not
# depend on the server's language (awk and smartctl follow it)
if locale -a 2>/dev/null | grep -qi '^it_IT\.utf-\?8$'; then
	export LC_ALL=it_IT.UTF-8
fi
SCRIPTS=$(cd "$TESTS/../../scripts" && pwd)
PASSED=0
FAILED=0

# A new sandbox with one app; $1: what the app's container runs (default ok)
sandbox() {
	# Set when the tests run inside a systemd service: the scripts would then ask the real systemd-run
	unset INVOCATION_ID
	# Not under /tmp: the services refuse /tmp as a backup folder
	mkdir -p "${ATRIO_TEST_TMP:-$TESTS/.tmp}"
	SB=$(mktemp -d "${ATRIO_TEST_TMP:-$TESTS/.tmp}/atrio-test.XXXXXX")
	export FAKE_DOCKER="$SB/docker"
	export ATRIO_STATE="$SB/state" ATRIO_APPS="$SB/apps" ATRIO_APPDATA="$SB/data" ATRIO_BACKUP_DEST="$SB/data/.atrio-backups"
	export ATRIO_CASAOS_ENV="$SB/casaos.env" ATRIO_WWW="$SB/www" ATRIO_HEALTH_WAIT=4 ATRIO_HEALTH_STEADY=2
	# Where atrio-backup puts the Docker Compose it downloads, never /usr/local/lib here
	export ATRIO_COMPOSE_DIR="$SB/lib"
	# And restic, with its cache (folder backups made with restic: tests/server/restic.sh)
	export ATRIO_RESTIC_CACHE="$SB/restic-cache"
	# System updates and the UPS (atrio-alerts): never this machine's own files
	export ATRIO_RUN="$SB/run" ATRIO_APT_STATE="$SB/apt" ATRIO_DPKG_STATUS="$SB/dpkg-status" ATRIO_NUT="$SB/nut"
	export PATH="$TESTS/fake:$PATH"
	mkdir -p "$FAKE_DOCKER" "$ATRIO_STATE" "$ATRIO_APPS" "$ATRIO_APPDATA"
	: > "$SB/casaos.env"
	add_app web nginx:1.0 sha256:aaaa
	trap 'rm -rf "$SB"' EXIT
}

# add_app NAME REF IMAGE_ID: a compose file as CasaOS writes it, a data folder and a running container
add_app() {
	local name="$1" ref="$2" image="$3"
	mkdir -p "$ATRIO_APPS/$name" "$ATRIO_APPDATA/$name/config"
	echo "version 1" > "$ATRIO_APPDATA/$name/config/data.txt"
	cat > "$ATRIO_APPS/$name/docker-compose.yml" <<COMPOSE
name: $name
services:
    $name:
        environment:
            image: not-the-image
        image: $ref
        volumes:
            - type: bind
              source: $ATRIO_APPDATA/$name/config
              target: /config
x-casaos:
    main: $name
COMPOSE
	python3 - "$FAKE_DOCKER/state.json" "$name" "$ref" "$image" "$ATRIO_APPDATA/$name/config" <<'PY'
import json, os, sys
path, name, ref, image, mount = sys.argv[1:]
state = json.load(open(path)) if os.path.exists(path) else {'containers': [], 'images': [], 'registry': {}}
state['containers'].append({'id': 'c-' + name, 'project': name, 'service': name, 'ref': ref, 'image': image, 'state': 'running', 'mounts': [mount]})
if not any(i['id'] == image for i in state['images']):
    state['images'].append({'id': image, 'size': 1000, 'created': '2026-01-01T00:00:00Z', 'tags': [ref], 'digests': ['sha256:' + '1' * 64]})
json.dump(state, open(path, 'w'), indent=1)
PY
}

# The real restic for the tests of backups made with it: ATRIO_TEST_RESTIC, ~/.local/share/atrio-test/restic,
# or restic on the PATH. Puts it in Atrio's place as a release with a made-up hash had given it, and sets
# REAL_RESTIC; fails (the caller skips its tests) when there is none.
use_real_restic() {
	REAL_RESTIC="${ATRIO_TEST_RESTIC:-}"
	[ -n "$REAL_RESTIC" ] || { [ -x "$HOME/.local/share/atrio-test/restic" ] && REAL_RESTIC="$HOME/.local/share/atrio-test/restic"; }
	[ -n "$REAL_RESTIC" ] || REAL_RESTIC=$(command -v restic 2>/dev/null)
	[ -n "$REAL_RESTIC" ] && "$REAL_RESTIC" version >/dev/null 2>&1 || return 1
	export ATRIO_RESTIC_SHA256=$(printf 'a%.0s' {1..64})
	mkdir -p "$SB/lib"
	cp "$REAL_RESTIC" "$SB/lib/restic"
	printf '%s %s\n' "$ATRIO_RESTIC_SHA256" "$(sha256sum < "$SB/lib/restic" | cut -d' ' -f1)" > "$SB/lib/restic.sum"
	rm -f "$ATRIO_STATE/restic-download-failed"
}

# Changes the fake docker's state with a line of Python on `state`
docker_state() {
	python3 - "$FAKE_DOCKER/state.json" "$1" <<'PY'
import json, sys
path, code = sys.argv[1:]
state = json.load(open(path))
exec(code)
json.dump(state, open(path, 'w'), indent=1)
PY
}

docker_query() {
	python3 -c 'import json, sys; state = json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$FAKE_DOCKER/state.json" "$1"
}

# request KEY=value...: sends it as the web UI does and runs atrio-backup; sets STATE_, MESSAGE, ID
request() {
	printf '%s\n' "$@" > "$ATRIO_STATE/backup-request"
	bash "$SCRIPTS/atrio-backup" >/dev/null 2>&1
	read_status
}

read_status() {
	STATE_=$(sed -n 's/.*"state":"\([a-z]*\)".*/\1/p' "$ATRIO_STATE/backup-status.json")
	MESSAGE=$(sed -n 's/.*"message":"\([^"]*\)".*/\1/p' "$ATRIO_STATE/backup-status.json")
	ID=$(sed -n 's/.*"id":"\([^"]*\)".*/\1/p' "$ATRIO_STATE/backup-status.json")
}

# check "what should be true" COMMAND...
check() {
	local what="$1"
	shift
	if "$@" >/dev/null 2>&1; then
		PASSED=$((PASSED + 1))
	else
		FAILED=$((FAILED + 1))
		printf '  FAIL %s: %s\n' "$(basename "$0" .sh)" "$what"
		[ -n "${MESSAGE:-}" ] && printf '       last message: %s\n' "$MESSAGE"
	fi
}

is() { [ "$1" = "$2" ]; }
has() { grep -qF -- "$2" "$1"; }
lacks() { ! grep -qF -- "$2" "$1"; }
count_backups() { ls "$ATRIO_BACKUP_DEST/$1"/*.info 2>/dev/null | wc -l; }

finish() {
	printf '%s: %s passed, %s failed\n' "$(basename "$0" .sh)" "$PASSED" "$FAILED"
	[ "$FAILED" -eq 0 ]
}
