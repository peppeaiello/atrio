#!/bin/bash
# Backup checks: a good backup, a cut archive, one changed after it was signed, one that cannot be read,
# a disk that is not connected (not damaged), the weekly run, and one alert per damaged backup.
. "$(dirname "$0")/lib.sh"
sandbox
checks="$ATRIO_STATE/backup-checks"
json="$ATRIO_STATE/backup-checks.json"
dest="$ATRIO_BACKUP_DEST/web"
# result_of KEY: the last result noted for a backup
result_of() { awk -F'\t' -v key="$1" '$1 == key { print $3 }' "$checks"; }
why_of() { awk -F'\t' -v key="$1" '$1 == key { print $6 }' "$checks"; }
alerts() { bash "$SCRIPTS/atrio-alerts" "$@" >/dev/null 2>&1; }

request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
good="$ID"
sleep 1
request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
cut_id="$ID"
sleep 1
request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
changed="$ID"
sleep 1
request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
unread="$ID"

size_before=$(stat -c %s "$dest/$good.tar.gz")
request ACTION=verify APP=web "ID=$good"
check "a check by hand ends done" is "$STATE_" done
check "a good backup is ok" is "$(result_of "web/$good")" ok
check "the date of the check is kept" test -n "$(awk -F'\t' -v key="web/$good" '$1 == key { print $2 }' "$checks")"
check "the UI summary has it" has "$json" "\"web/$good\":{\"time\":"
check "nothing is damaged" has "$json" '"damaged":0'
check "the backup is not touched" is "$(stat -c %s "$dest/$good.tar.gz")" "$size_before"
check "nothing is left in the staging folder" test ! -e "$ATRIO_BACKUP_DEST/.staging"
check "only that backup was read" is "$(wc -l < "$checks")" 1
check "a check is logged" has "$ATRIO_STATE/activity.log" "verify	ok"

# An archive cut short: its checksum no longer matches
truncate -s -100 "$dest/$cut_id.tar.gz"
request ACTION=verify APP=web "ID=$cut_id"
check "a cut archive is damaged" is "$(result_of "web/$cut_id")" damaged
check "with the reason" is "$(why_of "web/$cut_id")" "The archive is incomplete or damaged"
check "the UI summary counts it" has "$json" '"damaged":1'

# A backup changed after it was signed
sed -i 's/^BYTES=.*/BYTES=1/' "$dest/$changed.info"
request ACTION=verify APP=web "ID=$changed"
check "a backup changed after the signature is damaged" is "$(result_of "web/$changed")" damaged
check "with the reason" is "$(why_of "web/$changed")" "Changed after it was made, or made on another server"

# An archive that was never a good one, with its checksum and signature written to match
key=$(cat "$ATRIO_STATE/backup.key")
head -c 5000 /dev/urandom > "$dest/$unread.tar.gz"
sed -i "s/^SHA256=.*/SHA256=$(sha256sum "$dest/$unread.tar.gz" | cut -d' ' -f1)/; /^MAC=/d" "$dest/$unread.info"
printf 'MAC=%s\n' "$({ printf '%s\n' "$key"; cat "$dest/$unread.info"; printf '%s\n' "$key"; } | sha256sum | cut -d' ' -f1)" >> "$dest/$unread.info"
request ACTION=verify APP=web "ID=$unread"
check "an archive that cannot be decrypted is damaged" is "$(result_of "web/$unread")" damaged
check "with the reason" is "$(why_of "web/$unread")" "The archive cannot be decrypted and read to the end"

request ACTION=verify APP=web ID=20990101-000000
check "a backup that is not there is refused" is "$MESSAGE" "Unknown backup"

# Every backup of the app, then everything
request ACTION=verify APP=web
check "every backup of an app can be checked" is "$STATE_" done
check "the good one is still ok" is "$(result_of "web/$good")" ok
check "and the three damaged ones are found again" is "$(grep -c "	damaged	" "$checks")" 3
request ACTION=verify APP=atrio
check "everything can be checked" is "$STATE_" done
check "a check of everything is logged with its counts (good, damaged, not reachable)" has "$ATRIO_STATE/activity.log" "verify	ok		1 3 0"

# A damaged backup sends one alert, and a good one none
printf 'ENABLED=1\nSERVICE=ntfy\nURL=https://ntfy.example\nTOPIC=test-topic\nDISK=0\nHEALTH=0\nTEMP=0\nAPPS=0\nAPP_UPDATES=0\nUPDATES=0\nAPP_DOWN=0\nLANGUAGE=en\n' > "$ATRIO_STATE/alerts.conf"
alerts
check "damaged backups send an alert" has "$FAKE_DOCKER/sent.log" "is damaged: The archive is incomplete or damaged"
check "one for each of the three" is "$(grep -c "is damaged" "$FAKE_DOCKER/sent.log")" 3
check "none for the good one" lacks "$FAKE_DOCKER/sent.log" "$good"
alerts
request ACTION=verify APP=atrio
alerts
check "and only once" is "$(grep -c "is damaged" "$FAKE_DOCKER/sent.log")" 3

# A backup folder whose disk is not connected is not damaged: it is not reachable
mkdir -p "$SB/disk2"
request ACTION=destination APP=web "DEST=$SB/disk2"
request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
away="$ID"
check "the backup is in the other folder" test -s "$SB/disk2/atrio-backups/web/$away.tar.gz"
request ACTION=destination APP=web DEST=
request ACTION=verify APP=web "ID=$away"
check "a backup in a folder that is connected is ok" is "$(result_of "web/$away")" ok
sed -i "s|\t.*|\t/media/gone|" "$ATRIO_STATE/backup-folders"
request ACTION=verify APP=web "ID=$away"
check "a disk that is not connected is not reachable" is "$(result_of "web/$away")" unreachable
check "with the reason" is "$(why_of "web/$away")" "The backup folder is not connected"
check "and not counted as damaged" has "$json" '"damaged":3'
sent=$(grep -c "is damaged" "$FAKE_DOCKER/sent.log")
alerts
check "it sends no alert" is "$(grep -c "is damaged" "$FAKE_DOCKER/sent.log")" "$sent"

# Folder backups
photos="$SB/docs/My Photos"
mkdir -p "$photos/2026"
echo "first" > "$photos/2026/a.txt"
job=$(printf '%s' "$photos" | sha256sum | cut -c1-12)
request ACTION=folder-save APP=atrio "FOLDER=$photos"
request ACTION=folder-backup APP=atrio "JOB=$job"
fid="$ID"
request ACTION=verify APP=atrio "JOB=$job" "ID=$fid"
check "a folder backup is checked" is "$(result_of "@folders/$job/$fid")" ok
check "and labelled with its folder" has "$checks" "$photos"
truncate -s -50 "$ATRIO_BACKUP_DEST/@folders/$job/$fid.tar.gz"
request ACTION=verify APP=atrio "JOB=$job"
check "a damaged folder backup is found" is "$(result_of "@folders/$job/$fid")" damaged
alerts
check "and sends an alert naming the folder" has "$FAKE_DOCKER/sent.log" "The backup of $photos ($fid) is damaged"

# A check of everything forgets the backups that were deleted
request ACTION=delete APP=web "ID=$good"
request ACTION=verify APP=atrio
check "a deleted backup leaves the list" test -z "$(result_of "web/$good")"

# The timer: once a week, at night
rm -f "$checks" "$json" "$ATRIO_STATE/backup-verify-last"
bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
if [ "$(date +%H)" -ge 2 ] && [ "$(date +%H)" -lt 6 ]; then night=1; else night=0; fi
[ "$night" = 1 ] || check "by day, nothing is checked" test ! -e "$checks"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "the timer checks every backup" test -s "$checks"
check "it notes when" test -s "$ATRIO_STATE/backup-verify-last"
check "and writes the summary" test -s "$json"
rm -f "$checks"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "but not again the same week" test ! -e "$checks"
echo $(( $(date +%s) - 700000 )) > "$ATRIO_STATE/backup-verify-last"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "a week later it does" test -s "$checks"

finish
