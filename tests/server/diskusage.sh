#!/bin/bash
# What fills the disk: the scan of disks, Docker, logs, app folders, backups and the largest folders,
# with a time limit per folder, network folders never read, the result kept between scans, and the
# guided cleanup (build cache, an app's logs) that touches nothing else.
. "$(dirname "$0")/lib.sh"
sandbox
add_app photos immich:2 sha256:pppp
export ATRIO_DATA_ROOT="$ATRIO_APPDATA" ATRIO_DU_WAIT=4 ATRIO_MOUNTS="$SB/mounts"
USAGE="$ATRIO_STATE/disk-usage.json"

# A folder both apps use, a big one, one that never answers, a network share and a second disk
# (also mounted a second time somewhere else)
mkdir -p "$ATRIO_APPDATA/shared" "$ATRIO_APPDATA/big/inner" "$ATRIO_APPDATA/slow" "$ATRIO_APPDATA/nas" \
	"$ATRIO_APPDATA/usb/films" "$ATRIO_APPDATA/usb2" "$ATRIO_BACKUP_DEST/web"
head -c 2000000 /dev/zero > "$ATRIO_APPDATA/big/inner/disk.img"
head -c 300000 /dev/zero > "$ATRIO_APPDATA/usb/films/film.mkv"
echo private > "$ATRIO_APPDATA/nas/file.txt"
head -c 5000 /dev/zero > "$ATRIO_BACKUP_DEST/web/20260101-000000.tar.gz"
printf '/\text4\t/dev/sda2\n%s\tnfs4\tnas:/share\n%s\text4\t/dev/sdb1\n%s\text4\t/dev/sdb1[/films]\n/boot/efi\tvfat\t/dev/sda1\n' \
	"$ATRIO_APPDATA/nas" "$ATRIO_APPDATA/usb" "$ATRIO_APPDATA/usb2" > "$ATRIO_MOUNTS"
docker_state "[c['mounts'].append('$ATRIO_APPDATA/shared') for c in state['containers']]"
# An app with a folder inside another of its folders: counted once
docker_state "state['containers'][0]['mounts'].append('$ATRIO_APPDATA/web/config/cache')"
mkdir -p "$ATRIO_APPDATA/web/config/cache"

# du that hangs on the folder that does not answer, and notes every folder it is asked for
REAL_DU=$(command -v du)
mkdir -p "$SB/bin"
cat > "$SB/bin/du" <<DU
#!/bin/bash
printf '%s\n' "\$*" >> "$SB/du.log"
case "\$*" in *"/slow"*) exec sleep 60 ;; esac
exec "$REAL_DU" "\$@"
DU
chmod +x "$SB/bin/du"
export PATH="$SB/bin:$PATH"

# Docker's logs: the web app's with an older rotated file, and a photos log
mkdir -p "$FAKE_DOCKER/containers/c-web" "$FAKE_DOCKER/containers/c-photos"
head -c 3000 /dev/zero > "$FAKE_DOCKER/containers/c-web/c-web-json.log"
head -c 1000 /dev/zero > "$FAKE_DOCKER/containers/c-web/c-web-json.log.1"
head -c 500 /dev/zero > "$FAKE_DOCKER/containers/c-photos/c-photos-json.log"
O1=sha256:$(printf '1%.0s' {1..64})
docker_state "state['images'].append({'id': '$O1', 'size': 4000, 'created': '2025-01-01T00:00:00Z', 'tags': ['old:1'], 'digests': []})"
docker_state "state['df'] = {'Images': ['1.5GB', '500MB (33%)'], 'Containers': ['12.5kB', '0B (0%)'], 'Local Volumes': ['2GB', '0B (0%)'], 'Build Cache': ['750.2MB', '750.2MB']}"

# Python on the result: q 'expression on u'
q() {
	python3 -c 'import json, sys; u = json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$USAGE" "$1"
}
folder() {
	q "[f['$2'] for f in u['folders'] if f['path'] == '$1'][0]"
}

# Waits for the scan running on its own to end (60 seconds at most)
scan_done() {
	local i
	for i in $(seq 120); do
		[ -f "$USAGE" ] && [ "$(q "u['scanning']")" = False ] && return 0
		sleep 0.5
	done
	return 1
}
LOCK="$ATRIO_STATE/disk-usage.lock"
holds_lock() { ! flock -n "$LOCK" true; }

# A lock file left by a scan that was killed (a restart) holds nothing
: > "$LOCK"
started=$SECONDS
request ACTION=disk-usage APP=atrio
check "the scan starts, also with a lock file left behind" is "$STATE_ $MESSAGE" "done started"
check "and the request returns at once" test $((SECONDS - started)) -lt 3
check "the result says it is running" is "$(q "u['scanning']"), $(q "bool(u['scan_started'])")" "True, True"
check "it holds its own lock" holds_lock
check "not the one of the backups" flock -n "$ATRIO_STATE/backup.lock" true
request ACTION=disk-usage APP=atrio
check "a second scan meanwhile is not started" is "$STATE_ $MESSAGE" "done running"
request ACTION=backup APP=web
check "a backup is made while the scan runs" is "$STATE_" done
check "the scan was still running then" holds_lock
request ACTION=disk-usage-quick APP=atrio
check "a quick refresh meanwhile keeps saying it runs" is "$(q "u['scanning']")" True
check "the scan finishes" scan_done
took=$((SECONDS - started))
check "and lets go of its lock" flock -n "$LOCK" true
check "its result is valid JSON" q 'True'
check "with the time it was read" is "$(q "u['time'][:2]")" 20
check "the disks are listed" is "$(q "sorted(d['mount'] for d in u['disks'])")" "['/', '$ATRIO_APPDATA/usb']"
check "a disk mounted twice is listed once, not the boot partition" is "$(q "len(u['disks'])")" 2
check "with their size" q "all(d['size'] > 0 and d['used'] >= 0 for d in u['disks'])"
check "Docker's images in bytes" is "$(q "u['docker']['images']")" 1500000000
check "the build cache" is "$(q "u['docker']['build_cache'], u['docker']['build_reclaimable']")" "(750200000, 750200000)"
check "small sizes too" is "$(q "u['docker']['containers']")" 12500
check "the unused images as remove-images sees them" is "$(q "u['docker']['unused'], u['docker']['unused_count']")" "(4000, 1)"
check "the images list is fresh" has "$ATRIO_STATE/images.json" '"tags":"old:1"'
check "Docker's disk" is "$(q "u['docker']['mount']")" /
check "the logs of each app, with the rotated files" is "$(q "[(l['app'], l['bytes']) for l in u['logs']]")" "[('web', 4000), ('photos', 500)]"
check "each app's folders" is "$(q "[f['path'] for a in u['apps'] if a['app'] == 'web' for f in a['folders']]")" "['$ATRIO_APPDATA/shared', '$ATRIO_APPDATA/web/config']"
check "with their size" q "[f['bytes'] for a in u['apps'] if a['app'] == 'web' for f in a['folders'] if f['path'].endswith('/config')][0] > 0"
check "a folder two apps use is marked as shared" is "$(q "{f['shared'] for a in u['apps'] for f in a['folders'] if f['path'].endswith('/shared')}")" "{True}"
check "an app's own folder is not" is "$(q "[f['shared'] for a in u['apps'] if a['app'] == 'photos' for f in a['folders'] if f['path'].endswith('/config')][0]")" False
check "the backups" is "$(q "[(b['path'], b['bytes'] >= 5000) for b in u['backups']]")" "[('$ATRIO_BACKUP_DEST', True)]"
check "the largest folders" is "$(folder "$ATRIO_APPDATA/big" depth)" 1
check "with their size" q "[f['bytes'] for f in u['folders'] if f['path'] == '$ATRIO_APPDATA/big'][0] >= 2000000"
check "and one level deeper" is "$(folder "$ATRIO_APPDATA/big/inner" depth)" 2
check "the data folder's total" is "$(folder "$ATRIO_APPDATA" depth)" 0
check "a folder that does not answer is given up" is "$(folder "$ATRIO_APPDATA/slow" why)" timeout
check "after its time limit, not the scan's" test "$took" -lt 30
check "the rest is read anyway" is "$(folder "$ATRIO_APPDATA/usb/films" depth)" 1
check "a second disk is read on its own" is "$(folder "$ATRIO_APPDATA/usb" depth)" 0
check "a network folder is listed as such" is "$(folder "$ATRIO_APPDATA/nas" why)" network
check "and never read" lacks "$SB/du.log" "/nas"
check "not counted in the total" is "$(folder "$ATRIO_APPDATA/nas" bytes)" -1
check "the scan is complete" is "$(q "u['partial']")" False
check "looking changes nothing in Docker" lacks "$FAKE_DOCKER/calls.log" "prune"
check "no image is removed" lacks "$FAKE_DOCKER/calls.log" "image rm"
check "logs are left as they are" is "$(stat -c %s "$FAKE_DOCKER/containers/c-web/c-web-json.log")" 3000
check "the scan never touched the status of the requests" lacks "$ATRIO_STATE/backup-status.json" '"action":"disk-usage","app":"atrio","id":"","step":"scanning"'
check "looking is not logged" lacks "$ATRIO_STATE/activity.log" "disk-"

# The result stays: the quick refresh after a cleanup keeps the folders and their time
before=$(q "u['time']")
sleep 1
request ACTION=disk-usage-quick APP=atrio
check "a quick refresh" is "$STATE_" done
check "keeps the folders read before" is "$(q "u['time']")" "$before"
check "and their sizes" is "$(folder "$ATRIO_APPDATA/big" depth)" 1
check "with Docker read again" q "u['quick_time'] > '$before'"
rm -rf "$ATRIO_STATE/disk-usage"
request ACTION=disk-usage-quick APP=atrio
check "without a scan before, the folders are empty" is "$(q "u['time'], u['folders']")" "('', [])"

# Out of time: what was not read is marked, the result still written
ATRIO_DU_LIMIT=0 request ACTION=disk-usage APP=atrio
check "a scan out of time still finishes" scan_done
check "and says it is partial" is "$(q "u['partial']")" True
check "with the folders it did not read" is "$(folder "$ATRIO_APPDATA/big" why)" time

# A folder cut short because the whole scan ran out of time, not its own limit: said so
ATRIO_DU_LIMIT=3 ATRIO_DU_WAIT=60 request ACTION=disk-usage APP=atrio
check "a scan that runs out of time inside a folder finishes" scan_done
check "that folder was not read for lack of time" is "$(folder "$ATRIO_APPDATA/slow" why)" time
check "and the scan is partial" is "$(q "u['partial']")" True

# Someone looking whether a scan runs holds its lock for an instant: the scan starting then still runs
before=$(q "u['time']")
sleep 1
flock "$LOCK" sleep 0.7 &
holder=$!
for i in $(seq 40); do holds_lock && break; sleep 0.05; done
ATRIO_BACKUP_LOCKED=1 bash "$SCRIPTS/atrio-backup" --disk-scan </dev/null >/dev/null 2>&1
wait "$holder"
check "a scan is not lost to a look at its lock" test "$(q "u['time']")" != "$before"

# A scan stopped on its way (the unit stopped, an error): the result does not say "scanning" for ever
ATRIO_BACKUP_LOCKED=1 setsid bash "$SCRIPTS/atrio-backup" --disk-scan </dev/null >/dev/null 2>&1 &
scan_pid=$!
for i in $(seq 40); do [ "$(q "u['scanning']")" = True ] && break; sleep 0.25; done
check "a scan of its own is running" is "$(q "u['scanning']")" True
kill -TERM -- "-$scan_pid" 2>/dev/null || kill -TERM "$scan_pid"
wait "$scan_pid" 2>/dev/null
check "stopped, it says it is over" is "$(q "u['scanning']")" False
check "and lets go of its lock" scan_done

# Clearing an app's logs: only the current file of its own containers, emptied while it runs
request ACTION=disk-trim-logs APP=web
check "an app's logs are cleared" is "$STATE_ $MESSAGE" "done 3000"
check "the file stays, empty" is "$(stat -c %s "$FAKE_DOCKER/containers/c-web/c-web-json.log")" 0
check "the rotated one is left" is "$(stat -c %s "$FAKE_DOCKER/containers/c-web/c-web-json.log.1")" 1000
check "the other app's logs too" is "$(stat -c %s "$FAKE_DOCKER/containers/c-photos/c-photos-json.log")" 500
check "the result is read again" is "$(q "[l['bytes'] for l in u['logs'] if l['app'] == 'web'][0]")" 1000
check "the activity log has it" has "$ATRIO_STATE/activity.log" "disk-trim-logs	ok	web	3000"
docker_state "[c.update(log='$ATRIO_APPDATA/photos/config/data.txt') for c in state['containers'] if c['project'] == 'photos']"
request ACTION=disk-trim-logs APP=photos
check "a log file outside Docker's folder is never touched" is "$STATE_ $MESSAGE" "error This app has no logs to clear"
check "the file stays as it was" has "$ATRIO_APPDATA/photos/config/data.txt" "version 1"
check "a failure is logged" has "$ATRIO_STATE/activity.log" "disk-trim-logs	error	photos"
docker_state "[c.update(logtype='journald') for c in state['containers'] if c['project'] == 'web']"
head -c 10 /dev/zero > "$FAKE_DOCKER/containers/c-web/c-web-json.log"
request ACTION=disk-trim-logs APP=web
check "nor logs Docker does not keep in json files" is "$(stat -c %s "$FAKE_DOCKER/containers/c-web/c-web-json.log")" 10
request ACTION=disk-trim-logs APP=atrio
check "a request with no app is refused" is "$STATE_ $MESSAGE" "error Unknown app"

# The build cache
touch "$FAKE_DOCKER/prune-fails"
request ACTION=disk-prune-cache APP=atrio
check "a build cache that cannot be cleared says so" is "$STATE_ $MESSAGE" "error The build cache could not be cleared"
check "and is logged" has "$ATRIO_STATE/activity.log" "disk-prune-cache	error"
rm "$FAKE_DOCKER/prune-fails"
request ACTION=disk-prune-cache APP=atrio
check "the build cache is cleared" is "$STATE_" done
check "with Docker's own command" has "$FAKE_DOCKER/calls.log" "builder prune -a -f"
check "the result shows it gone" is "$(q "u['docker']['build_cache']")" 0
check "the activity log has it" has "$ATRIO_STATE/activity.log" "disk-prune-cache	ok"
check "images were never removed by the cleanup" is "$(docker_query "len(state['images'])")" 3
finish
