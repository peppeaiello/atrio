#!/bin/bash
# App backups with restic: snapshots of the compose folder and the data folders that save only what changed,
# restoring them (and the full archives made before), the backup before an update and the way back, the
# cleanup, deleting, the checks, Restore all apps, and another backup key. Full archives as before when restic
# cannot be had. Needs the real restic (see use_real_restic in lib.sh); skipped without it.
. "$(dirname "$0")/lib.sh"
sandbox
data="$ATRIO_APPDATA/web/config"
index="$ATRIO_STATE/backups/web.json"
dir="$ATRIO_BACKUP_DEST/web"
chmod 750 "$data"
backup() { request ACTION=backup APP=web "FOLDER=$data"; }
info() { printf '%s/%s.info' "$dir" "$1"; }
running() { docker_query "next((c['state'] for c in state['containers'] if c['project'] == '$1'), '')"; }

# --- Without restic (no internet in the tests): full archives, as before
backup
check "without restic an app is still backed up" is "$STATE_" done
full="$ID"
check "as a full archive" test -f "$dir/$full.tar.gz"
check "listed as one" has "$index" '"incremental":false,"folders":["'
check "and the panel says the next ones hold everything" has "$index" '"running":true,"incremental":false'

if ! use_real_restic; then
	echo "  apprestic: the real restic is not here, its tests are skipped"
	finish
	exit $?
fi
store="$ATRIO_BACKUP_DEST/@apps/restic-$(sha256sum < "$ATRIO_STATE/backup.key" | cut -c1-8)"
snapshots() {
	RESTIC_REPOSITORY="$store" RESTIC_PASSWORD_FILE="$ATRIO_STATE/backup.key" "$REAL_RESTIC" snapshots --json --no-lock --tag "atrio-app=${1:-web}" 2>/dev/null \
		| grep -o '"id":"[0-9a-f]\{64\}"' | wc -l
}
infos() { ls "$dir"/*.info 2>/dev/null | wc -l; }

# --- Snapshots
echo "version 1" > "$data/data.txt"
backup
check "with restic an app is backed up" is "$STATE_" done
first="$ID"
check "as a snapshot, with no archive" test ! -e "$dir/$first.tar.gz"
check "in the apps' store of this backup key" test -f "$store/config"
check "signed" has "$(info "$first")" "MAC="
check "naming its snapshot" has "$(info "$first")" "FORMAT=restic"
check "with the compose folder first" is "$(sed -n 's/^FOLDER=//p' "$(info "$first")" | head -n 1)" "$ATRIO_APPS/web"
check "and the data folder" has "$(info "$first")" "FOLDER=$data"
check "the app runs again" is "$(running web)" running
check "the panel lists it as one that saves what changed" has "$index" "\"id\":\"$first\""
check "as incremental" grep -q "\"id\":\"$first\"[^}]*\"incremental\":true" "$index"
check "the full archive stays listed" has "$index" "\"id\":\"$full\""
check "the panel says the next ones save what changed" has "$index" '"running":true,"incremental":true'
check "a snapshot is in the store" is "$(snapshots)" 1

head -c 300000 /dev/urandom > "$data/big.bin"
backup
second="$ID"
added=$(sed -n 's/^ADDED=//p' "$(info "$second")")
check "a second backup adds about what is new" test "$added" -gt 200000 -a "$added" -lt 600000
check "its size is what it added" grep -q "\"id\":\"$second\"[^}]*\"size\":$added," "$index"
backup
added=$(sed -n 's/^ADDED=//p' "$(info "$ID")")
check "and nothing much when nothing changed" test "$added" -lt 50000
third="$ID"
request ACTION=overview APP=atrio
total=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print([a for a in d["apps"] if a["app"]=="web"][0]["bytes"])' "$ATRIO_STATE/backup-overview.json")
check "the backup center counts every backup of the app" grep -q '"app":"web","count":4' "$ATRIO_STATE/backup-overview.json"
check "with the space of what they added and the full archive" is "$total" \
	"$(( $(stat -c %s "$dir/$full.tar.gz") + $(cat "$dir"/*.info | sed -n 's/^ADDED=//p' | awk '{ s += $1 } END { print s + 0 }') ))"
check "and says the next ones save what changed" has "$ATRIO_STATE/backup-overview.json" '"incremental":true,"apps"'


# --- Restoring
echo "version 2" > "$data/data.txt"
echo "# changed" >> "$ATRIO_APPS/web/docker-compose.yml"
request ACTION=restore APP=web "ID=$first"
check "a snapshot is restored" is "$STATE_" done
check "with the data of then" is "$(cat "$data/data.txt")" "version 1"
check "without the newer files" test ! -e "$data/big.bin"
check "the compose file of then" lacks "$ATRIO_APPS/web/docker-compose.yml" "# changed"
check "the folder's own mode" is "$(stat -c %a "$data")" 750
check "nothing is left next to the data" is "$(ls -A "$ATRIO_APPDATA/web" | grep -c atrio)" 0
check "nor in the apps' folder" is "$(ls -A "$ATRIO_APPS" | grep -vc '^web$')" 0
check "nor in Atrio's state" is "$(ls -A "$ATRIO_STATE" | grep -c atrio-restore)" 0
check "the app runs" is "$(running web)" running
before=$(ls -t "$dir"/*.info | head -n 1)
check "a copy of how it was is made first, as a snapshot" has "$before" "REASON=before-restore"
check "with restic" has "$before" "FORMAT=restic"
before_id=$(basename "$before" .info)
request ACTION=restore APP=web "ID=$before_id"
check "that copy restores" is "$(cat "$data/data.txt")" "version 2"
request ACTION=restore APP=web "ID=$full"
check "a full archive made before still restores" is "$STATE_" done
check "with its data" is "$(cat "$data/data.txt")" "version 1"
cp "$(info "$first")" "$SB/info.saved"
sed -i "s|^ADDED=.*|ADDED=1|" "$(info "$first")"
request ACTION=restore APP=web "ID=$first"
check "a changed backup is refused" is "$MESSAGE" "This backup was changed after it was made, or made on another server, and was not restored"
cp "$SB/info.saved" "$(info "$first")"
# A signed backup of another app, put in this app's folder: never restored over it
add_app other other:1.0 sha256:other
request ACTION=backup APP=other "FOLDER=$ATRIO_APPDATA/other/config"
cp "$ATRIO_BACKUP_DEST/other/$ID.info" "$dir/20990101-000000.info"
request ACTION=restore APP=web ID=20990101-000000
check "a backup of another app is refused" is "$MESSAGE" "Unknown backup"
rm -f "$dir/20990101-000000.info"
check "and was not taken for this app's" is "$(cat "$data/data.txt")" "version 1"

# --- Opened without Atrio, as the settings say (src/plugins/backupKey.js)
cp "$ATRIO_STATE/backup.key" "$SB/key.copy"
"$REAL_RESTIC" -r "$store" --password-file "$SB/key.copy" restore latest --tag atrio-app=web --path "$ATRIO_APPS/web" --path "$data" --target "$SB/by-hand" -q >/dev/null 2>&1
check "a snapshot opens with restic and the key alone" test -f "$SB/by-hand$data/data.txt"

# --- Before an update, and the way back
docker_state "state['registry'] = {'nginx:1.2': {'id': 'sha256:eeee', 'digest': 'sha256:' + '2' * 64}}"
echo nginx:1.2 > "$FAKE_DOCKER/crash"
echo "version 3" > "$data/data.txt"
count=$(infos)
request ACTION=update-app APP=web SET_IMAGE=web=nginx:1.2
check "an update that does not start goes back" is "$MESSAGE" "The new version did not start, so the app went back to how it was before the update"
check "the backup before it is a snapshot" has "$(ls -t "$dir"/*.info | head -n 1)" "REASON=before-update"
check "made with restic" has "$(ls -t "$dir"/*.info | head -n 1)" "FORMAT=restic"
check "the compose file is the one from before" has "$ATRIO_APPS/web/docker-compose.yml" "        image: nginx:1.0"
check "the data are the ones from before" is "$(cat "$data/data.txt")" "version 3"
check "and the app runs" is "$(running web)" running
rm "$FAKE_DOCKER/crash"

# --- The cleanup: three backups before an update or a restore, their snapshots with them
for _ in 1 2 3; do
	request ACTION=update-app APP=web SET_IMAGE=web=nginx:1.2
	request ACTION=update-app APP=web SET_IMAGE=web=nginx:1.0
done
check "only three automatic backups are kept" is "$(grep -lE '^REASON=before-' "$dir"/*.info | wc -l)" 3
check "the full archive made by hand stays" test -f "$dir/$full.tar.gz"
check "every snapshot left has its backup" is "$(snapshots)" "$(grep -l '^FORMAT=restic' "$dir"/*.info | wc -l)"
# A snapshot no .info names (a backup stopped right after restic wrote it) goes at the next cleanup
RESTIC_REPOSITORY="$store" RESTIC_PASSWORD_FILE="$ATRIO_STATE/backup.key" "$REAL_RESTIC" backup -q --host atrio --tag atrio-app=web "$data" >/dev/null 2>&1
request ACTION=update-app APP=web SET_IMAGE=web=nginx:1.2
check "a snapshot with no backup to show for it goes" is "$(snapshots)" "$(grep -l '^FORMAT=restic' "$dir"/*.info | wc -l)"
check "the other app's snapshots stay" is "$(snapshots other)" 1

# --- On a schedule: the number chosen is kept, with the snapshots of the others gone
request ACTION=schedule APP=web EVERY=daily TIME=03:00 KEEP=2 "FOLDER=$data"
for _ in 1 2 3 4; do
	sed -i 's/^SLOT=.*/SLOT=1/' "$ATRIO_STATE/schedules/web"
	bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
	sleep 1
done
check "automatic backups are snapshots too" has "$(ls -t "$dir"/*.info | head -n 1)" "FORMAT=restic"
check "only the last 2 automatic ones are kept" is "$(grep -l '^REASON=scheduled' "$dir"/*.info | wc -l)" 2
check "with their snapshots alone" is "$(snapshots)" "$(grep -l '^FORMAT=restic' "$dir"/*.info | wc -l)"
request ACTION=schedule APP=web EVERY=off

# --- Deleting
count=$(snapshots)
request ACTION=delete APP=web "ID=$second"
check "a snapshot is deleted" is "$STATE_" done
check "its .info goes" test ! -e "$(info "$second")"
check "and its snapshot" is "$(snapshots)" $((count - 1))
check "it leaves the list" lacks "$index" "\"id\":\"$second\""

# --- The checks
request ACTION=verify APP=web
check "the snapshots check fine" has "$ATRIO_STATE/backup-checks.json" "\"web/$first\":{"
check "all of them" is "$(grep -o '"web/[0-9-]*":{[^}]*"result":"ok"' "$ATRIO_STATE/backup-checks.json" | wc -l)" "$(infos)"
pack=$(find "$store/data" -type f | head -n 1)
chmod u+w "$pack" && printf 'damage' | dd of="$pack" bs=1 seek=100 conv=notrunc 2>/dev/null
for _ in 1 2 3 4; do
	request ACTION=verify APP=web ID="$first"
	grep -q "\"web/$first\":{[^}]*\"result\":\"damaged\"" "$ATRIO_STATE/backup-checks.json" && break
done
check "a damaged store is found within four checks" grep -q "\"web/$first\":{[^}]*\"result\":\"damaged\"" "$ATRIO_STATE/backup-checks.json"
# A fresh store for what follows
rm -rf "$ATRIO_BACKUP_DEST/@apps" "$ATRIO_STATE"/restic-check-*
rm -f $(grep -l '^FORMAT=restic' "$dir"/*.info)

# --- Restore all apps, as on a new machine
backup
id_web="$ID"
request ACTION=backup APP=other "FOLDER=$ATRIO_APPDATA/other/config"
id_other="$ID"
echo "other 1" > "$ATRIO_APPDATA/other/config/data.txt"
request ACTION=backup APP=other "FOLDER=$ATRIO_APPDATA/other/config"
id_other="$ID"
rm -rf "${ATRIO_APPS:?}/other" "${ATRIO_APPDATA:?}/other"
docker_state "state['containers'] = [c for c in state['containers'] if c['project'] != 'other']"
touch "$FAKE_DOCKER/pull-on-up"
request ACTION=restore-list APP=atrio
list="$ATRIO_STATE/restore-list.json"
check "the list has the app with snapshots" grep -q "\"app\":\"other\",\"id\":\"$id_other\"" "$list"
check "saying it saves what changed" grep -q "\"app\":\"other\"[^}]*\"incremental\":true" "$list"
check "with the right key" grep -q "\"app\":\"other\"[^}]*\"key\":\"ok\"" "$list"
check "and the store is not an app" lacks "$list" '"app":"@apps"'
request ACTION=restore-all APP=atrio TOKEN=all-1 "RESTORE=other/$id_other"
check "restore-all puts it back" is "$MESSAGE" "1 0 0 0"
check "its compose file" test -f "$ATRIO_APPS/other/docker-compose.yml"
check "its data" is "$(cat "$ATRIO_APPDATA/other/config/data.txt")" "other 1"
check "and it runs" is "$(running other)" running

# --- Another backup key (a settings file from elsewhere): a store of its own, the old one foreign
cp "$ATRIO_STATE/backup.key" "$SB/old.key"
openssl rand -hex 32 > "$ATRIO_STATE/backup.key"
request ACTION=verify APP=web ID="$id_web"
check "the old snapshots are another key's" grep -q "\"web/$id_web\":{[^}]*\"result\":\"foreign\"" "$ATRIO_STATE/backup-checks.json"
request ACTION=restore APP=web "ID=$id_web"
check "and restoring one asks for its key" is "$MESSAGE" "This backup was made with another backup key: import the Atrio settings file that holds it first (Settings → Settings file), then restore"
request ACTION=restore-list APP=atrio
check "the list says so too" grep -q "\"app\":\"web\"[^}]*\"key\":\"foreign\"" "$list"
backup
new_key_id="$ID"
check "a new key makes a store of its own" is "$(ls -d "$ATRIO_BACKUP_DEST/@apps"/restic-* | wc -l)" 2
count=$(infos)
request ACTION=delete APP=web "ID=$id_web"
check "a snapshot of the old key can still be deleted" is "$STATE_" done
cp "$SB/old.key" "$ATRIO_STATE/backup.key"
request ACTION=restore APP=web "ID=$new_key_id"
check "a snapshot of the other key is refused with the old one" is "$MESSAGE" "This backup was made with another backup key: import the Atrio settings file that holds it first (Settings → Settings file), then restore"
finish
