#!/bin/bash
# The nightly update does not take a new major version on its own (when the image says its version),
# and the check records where the project of an image says its source is.
. "$(dirname "$0")/lib.sh"
sandbox
log="$ATRIO_STATE/activity.log"
image() { docker_query "state['containers'][0]['image']"; }
export ATRIO_AUTO_UPDATE_TIME="$(date -d '-5 min' +%H:%M)"
night() {
	printf '1\n' > "$ATRIO_STATE/auto-update-slot"
	bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
}
digest() { printf 'sha256:'; printf "$1%.0s" {1..64}; }
SRC=org.opencontainers.image.source
VER=org.opencontainers.image.version

# The running image says what it is; the registry has a new one
docker_state "state['images'][0]['labels'] = {'$SRC': 'https://github.com/nginx/nginx.git', '$VER': '1.27.3'}"
new=$(digest 2)
docker_state "state['remote'] = {'registry-1.docker.io/library/nginx:1.0': '$new'}"
docker_state "state['registry'] = {'nginx:1.0': {'id': 'sha256:cccc', 'digest': '$new', 'labels': {'$VER': '2.0.0'}}}"
request ACTION=auto-updates APP=web AUTO=1
bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1

request ACTION=check-updates APP=web
check "the source of the project is in the check, as a plain address" has "$ATRIO_STATE/updates.json" '"source":"https://github.com/nginx/nginx"'

first=$(count_backups web)
: > "$FAKE_DOCKER/calls.log"
night
check "a new major version is not taken at night" is "$(image)" sha256:aaaa
check "and is found before the backup, so none is made" is "$(count_backups web)" "$first"
check "and the app is never stopped" test "$(grep -c '^stop' "$FAKE_DOCKER/calls.log")" -eq 0
check "the tag goes back to the running image" is "$(docker_query "[i['id'] for i in state['images'] if 'nginx:1.0' in i['tags']][0]")" sha256:aaaa
check "the result says it needs a confirmation" has "$ATRIO_STATE/auto-update-results" "A new major version is out (1.27.3 → 2.0.0)"
check "as an error, for the alert" is "$(cut -f3 "$ATRIO_STATE/auto-update-results")" error
check "and the log has it" has "$log" "auto-update	error	web	A new major version"
check "the app still shows a newer image" has "$ATRIO_STATE/updates.json" '"state":"update"'
before=$(count_backups web)
night
check "the same image is not looked at again the next night" is "$(count_backups web)" "$before"

# By hand, the same update goes through
request ACTION=update-app APP=web
check "by hand the new image is taken" is "$(image)" sha256:cccc

# Same major: the nightly update goes on as before
newer=$(digest 3)
docker_state "state['remote']['registry-1.docker.io/library/nginx:1.0'] = '$newer'"
docker_state "state['registry']['nginx:1.0'] = {'id': 'sha256:dddd', 'digest': '$newer', 'labels': {'$VER': '2.1.0'}}"
night
check "a new minor version is updated as always" is "$(image)" sha256:dddd
check "as done" is "$(cut -f3 "$ATRIO_STATE/auto-update-results")" ok

# Without a version in the image (or latest, dates): as before
add_app plain redis:7 sha256:bbbb
newest=$(digest 4)
docker_state "state['remote']['registry-1.docker.io/library/redis:7'] = '$newest'"
docker_state "state['registry']['redis:7'] = {'id': 'sha256:eeee', 'digest': '$newest'}"
request ACTION=auto-updates APP=plain AUTO=1
night
check "an image with no version label is updated as before" is "$(docker_query "state['containers'][1]['image']")" sha256:eeee

add_app dated redis:6 sha256:b0b0
docker_state "state['images'][-1]['labels'] = {'$VER': '2023.10.0'}"
dated=$(digest 5)
docker_state "state['remote']['registry-1.docker.io/library/redis:6'] = '$dated'"
docker_state "state['registry']['redis:6'] = {'id': 'sha256:e0e0', 'digest': '$dated', 'labels': {'$VER': '2024.1.0'}}"
request ACTION=auto-updates APP=dated AUTO=1
night
check "a change of year in a date is not a major version" is "$(docker_query "state['containers'][2]['image']")" sha256:e0e0

# Year.month versions: the label left by an Ubuntu base image, and date tags across a new year
n=3
for pair in "ubuntu 22.04 24.04 6" "monthly v24.12.1 v25.01.1 7"; do
	read -r name from to hex <<< "$pair"
	add_app "$name" "$name:1" "sha256:old$hex"
	docker_state "state['images'][-1]['labels'] = {'$VER': '$from'}"
	next=$(digest "$hex")
	docker_state "state['remote']['registry-1.docker.io/library/$name:1'] = '$next'"
	docker_state "state['registry']['$name:1'] = {'id': 'sha256:new$hex', 'digest': '$next', 'labels': {'$VER': '$to'}}"
	request ACTION=auto-updates "APP=$name" AUTO=1
	night
	check "$from → $to is not a major version" is "$(docker_query "state['containers'][$n]['image']")" "sha256:new$hex"
	n=$((n + 1))
done

# Odd source labels never reach the check
docker_state "state['images'][0]['labels'] = {'$SRC': 'http://example.com/a b\";x'}"
request ACTION=check-updates APP=web
check "a source that is not a plain https address is left out" lacks "$ATRIO_STATE/updates.json" example.com
finish
