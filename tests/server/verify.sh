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

# Unsigned backups: the same rules as a restore. An app backup made before backups were signed is
# fine in the default folder, which only root can write; a folder backup is always signed.
request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
old="$ID"
sed -i '/^MAC=/d' "$dest/$old.info"
request ACTION=verify APP=web "ID=$old"
check "an old unsigned app backup in the default folder is ok" is "$(result_of "web/$old")" ok
echo "second" > "$photos/2026/b.txt"
request ACTION=folder-backup APP=atrio "JOB=$job"
unsigned="$ID"
sed -i '/^MAC=/d' "$ATRIO_BACKUP_DEST/@folders/$job/$unsigned.info"
request ACTION=verify APP=atrio "JOB=$job" "ID=$unsigned"
check "a folder backup without its signature is damaged" is "$(result_of "@folders/$job/$unsigned")" damaged

# The timer: once a week, at night, in slices
last="$ATRIO_STATE/backup-verify-last"
round="$ATRIO_STATE/backup-verify-round"
rm -f "$checks" "$json" "$last" "$round"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "the first run only starts the count" test ! -e "$checks"
check "it notes when" test -s "$last"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "nothing is checked the same week" test ! -e "$checks"
echo $(( $(date +%s) - 700000 )) > "$last"
if [ "$(date +%H)" -ge 2 ] && [ "$(date +%H)" -lt 6 ]; then night=1; else night=0; fi
if [ "$night" = 0 ]; then
	bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
	check "by day, nothing is checked" test ! -e "$checks"
fi

# A slice with no time left: the round stays open and is not taken as done
logged() { grep -c "	verify	ok	" "$ATRIO_STATE/activity.log"; }
# Backups read in this round (a folder that is not connected is noted as such on every run)
read_ones() { grep -cE "	(ok|damaged)	" "$checks" 2>/dev/null; }
before=$(logged)
ATRIO_VERIFY_ANYTIME=1 ATRIO_VERIFY_SLICE=0 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "a slice with no time left checks nothing" is "$(read_ones)" 0
check "the round stays open" test -e "$round"
check "and is not taken as done" test "$(cat "$last")" -lt $(( $(date +%s) - 600000 ))
check "a slice that stops is not logged as a check" is "$(logged)" "$before"
# A backup already looked at in this round is not read again
echo "web/$cut_id" >> "$round"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "the next run goes on with the others" is "$(result_of "web/$changed")" damaged
check "without reading again the ones already done" test -z "$(result_of "web/$cut_id")"
check "the round ends" test ! -e "$round"
check "and its end is noted" test "$(cat "$last")" -ge $(( $(date +%s) - 100 ))
check "and writes the summary" test -s "$json"
check "a finished round is logged" is "$(logged)" $((before + 1))

# A request from the web UI ends the slice
rm -f "$checks"
echo $(( $(date +%s) - 700000 )) > "$last"
echo "ACTION=folders" > "$ATRIO_STATE/backup-request"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "a waiting request stops the check" is "$(read_ones)" 0
rm -f "$ATRIO_STATE/backup-request"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "and it goes on at the next run" test "$(read_ones)" -gt 0

# shim NAME BODY: a command that runs BODY first, then the real one; shimmed NAME COMMAND... uses it
shim() {
	mkdir -p "$SB/shim-$1"
	printf '#!/bin/bash\n%s\nexec %s "$@"\n' "$2" "$(command -v "$1")" > "$SB/shim-$1/$1"
	chmod +x "$SB/shim-$1/$1"
}
shimmed() { local dir="$SB/shim-$1"; shift; PATH="$dir:$PATH" "$@"; }

request ACTION=backup APP=web "FOLDER=$ATRIO_APPDATA/web/config"
fresh="$ID"

# A disk that goes away while the backup is being read: openssl fails, but nothing is damaged
shim openssl "mv '$ATRIO_BACKUP_DEST' '$SB/unplugged'; exit 1"
shimmed openssl request ACTION=verify APP=web "ID=$fresh"
mv "$SB/unplugged" "$ATRIO_BACKUP_DEST"
check "a disk gone during the check is not damage" is "$(result_of "web/$fresh")" unreachable
check "with the reason" is "$(why_of "web/$fresh")" "The backup folder is not connected"

# A read error, and a folder that stops answering
shim cat 'case "$*" in *.tar.gz) exit 1 ;; esac'
shimmed cat request ACTION=verify APP=web "ID=$fresh"
check "an archive that cannot be read is not damaged" is "$(result_of "web/$fresh")" unreachable
shim cat 'case "$*" in *.tar.gz) exec sleep 30 ;; esac'
ATRIO_READ_LIMIT=1 shimmed cat request ACTION=verify APP=web "ID=$fresh"
check "a reading that hangs is given up" is "$(why_of "web/$fresh")" "The backup folder is too slow or not answering"
request ACTION=verify APP=web "ID=$fresh"
check "read normally, it is fine" is "$(result_of "web/$fresh")" ok
shim find "case \"\$1\" in '$dest') exec sleep 30 ;; esac"
ATRIO_LIST_WAIT=1 shimmed find request ACTION=verify APP=web
check "a folder that does not list is given up" is "$(why_of "web/$fresh")" "The backup folder is too slow or not answering"

# The weekly round reads a network folder again only after four weeks
shim findmnt 'case "$*" in *FSTYPE*) echo cifs; exit 0 ;; esac'
request ACTION=verify APP=web "ID=$fresh"
noted() { awk -F'\t' -v key="web/$fresh" '$1 == key { print $2 }' "$checks"; }
before=$(noted)
sleep 1
rm -f "$round"
echo $(( $(date +%s) - 700000 )) > "$last"
ATRIO_VERIFY_ANYTIME=1 shimmed findmnt bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "the round on a network folder ends" test ! -e "$round"
check "a network folder read lately is left for later" is "$(noted)" "$before"
echo $(( $(date +%s) - 700000 )) > "$last"
ATRIO_VERIFY_REMOTE_EVERY=0 ATRIO_VERIFY_ANYTIME=1 shimmed findmnt bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "and read again after that" test "$(noted)" != "$before"
# Four rounds may take a few hours less than 28 days; three are not enough
for days in 21 27; do
	old=$(date -Iseconds -d "$days days ago -20 hours")
	VKEY="web/$fresh" OLD="$old" awk -F'\t' -v OFS='\t' '$1 == ENVIRON["VKEY"] { $2 = ENVIRON["OLD"] } 1' "$checks" > "$checks.new" && mv "$checks.new" "$checks"
	echo $(( $(date +%s) - 700000 )) > "$last"
	ATRIO_VERIFY_ANYTIME=1 shimmed findmnt bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
	if [ "$days" = 21 ]; then
		check "after three weeks it is still left for later" is "$(noted)" "$old"
	else
		check "the fourth weekly round reads it" test "$(noted)" != "$old"
	fi
done

# Another key (another server, or replaced by an import): not damage, and no alert for each backup
alerts
head -c 32 /dev/urandom | sha256sum | cut -d' ' -f1 > "$ATRIO_STATE/backup.key"
sent=$(grep -c "is damaged" "$FAKE_DOCKER/sent.log")
request ACTION=verify APP=web "ID=$fresh"
check "a backup made with another key has a result of its own" is "$(result_of "web/$fresh")" foreign
check "with the reason" is "$(why_of "web/$fresh")" "Made with another backup key: this server cannot restore it"
check "it is counted apart in the log" has "$ATRIO_STATE/activity.log" "verify	ok	web	0 0 0 1"
alerts
check "and sends no alert" is "$(grep -c "is damaged" "$FAKE_DOCKER/sent.log")" "$sent"

finish
