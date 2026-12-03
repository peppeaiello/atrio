#!/bin/bash
# The backup center: the list of apps with their schedule, last backup and space used, and the state of
# the backup folder, also with no backup at all.
. "$(dirname "$0")/lib.sh"
sandbox
overview="$ATRIO_STATE/backup-overview.json"
folders="$ATRIO_STATE/folder-backups.json"
add_app other redis:7 sha256:bbbb

request ACTION=overview APP=atrio
check "the overview is made" is "$STATE_" done
check "it names every installed app" has "$overview" '"app":"web"'
check "the other one too" has "$overview" '"app":"other"'
check "an app never saved has no backups" has "$overview" '"app":"web","count":0,"bytes":0,"last_time":"","schedule":null'
check "the backup folder is connected" has "$overview" '"connected":true'
check "its free space is there" grep -Eq '"free":[0-9]+' "$overview"
check "the folder list is written with it" test -f "$folders"
check "looking is not logged" test ! -s "$ATRIO_STATE/activity.log"

request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
request ACTION=schedule APP=other EVERY=daily TIME=03:00 KEEP=2 "FOLDER=$ATRIO_APPDATA/other/config"
request ACTION=overview APP=atrio
check "a backup by hand is counted" has "$overview" '"app":"web","count":1,'
check "with its time" grep -Eq '"app":"web","count":1,"bytes":[1-9][0-9]*,"last_time":"20' "$overview"
check "an app with a schedule shows it" has "$overview" '"app":"other","count":0,"bytes":0,"last_time":"","schedule":{"every":"daily","time":"03:00","day":1,"keep":2'
check "the overview is valid JSON" python3 -c 'import json, sys; json.load(open(sys.argv[1]))' "$overview"

# An automatic backup that failed leaves its reason (written by the scheduler, see schedule.sh), and a
# backup folder whose disk is not mounted is said not to be connected
printf 'LAST_TIME=2026-12-01T03:00:00+01:00\nLAST_ERROR=The backup folder is not connected\n' >> "$ATRIO_STATE/schedules/other"
printf 'DEST=%s\nMOUNT=/not/a/mount\n' "$ATRIO_BACKUP_DEST" > "$ATRIO_STATE/backup.conf"
request ACTION=overview APP=atrio
check "a folder that is not connected is said" has "$overview" '"connected":false'
check "the failure of an automatic backup is there" has "$overview" '"last_error":"The backup folder is not connected"'
check "the overview is still valid JSON" python3 -c 'import json, sys; json.load(open(sys.argv[1]))' "$overview"

# A remembered folder that does not answer is asked once, not once for every app
rm -f "$ATRIO_STATE/backup.conf"
printf '%s\t%s\n' "$SB/dead" /dead/mount >> "$ATRIO_STATE/backup-folders"
mkdir -p "$SB/shim"
cat > "$SB/shim/findmnt" <<SHIM
#!/bin/bash
printf '%s\n' "\$*" >> "$SB/findmnt.log"
exec $(command -v findmnt) "\$@"
SHIM
chmod +x "$SB/shim/findmnt"
PATH="$SB/shim:$PATH" request ACTION=overview APP=atrio
check "the overview with a dead folder is made" is "$STATE_" done
check "the dead folder is asked once" is "$(grep -c "$SB/dead\$" "$SB/findmnt.log")" 1

finish
