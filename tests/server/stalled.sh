#!/bin/bash
# A backup folder that stops answering in the middle of a backup (a NAS that goes to sleep): the backup ends with
# a message, the app is started again and the next backups work. Requests a page left halfway are cleaned up.
. "$(dirname "$0")/lib.sh"
sandbox
data="$ATRIO_APPDATA/web/config"
backup() { request ACTION=backup APP=web "FOLDER=$data"; }
running() { docker_query "next(c['state'] for c in state['containers'] if c['project'] == 'web')"; }
slow="The backup folder is too slow or not answering"

# --- Full archives, copied to a network folder: findmnt says it is one, and cp never ends while it is stuck
mkdir -p "$SB/bin"
printf '#!/bin/bash\ncase " $* " in *" FSTYPE "*) echo cifs ;; *) exec %s "$@" ;; esac\n' "$(command -v findmnt)" > "$SB/bin/findmnt"
printf '#!/bin/bash\n[ -e "%s/stuck" ] && [[ "${!#}" == *.tar.gz.tmp ]] && { echo part > "${!#}"; sleep 60; }\nexec %s "$@"\n' "$SB" "$(command -v cp)" > "$SB/bin/cp"
chmod 755 "$SB/bin/findmnt" "$SB/bin/cp"
PATH="$SB/bin:$PATH"
touch "$SB/stuck"
export ATRIO_WRITE_LIMIT=2
backup
check "a copy that never ends is stopped" is "$STATE_ $MESSAGE" "error $slow"
check "the app runs again" is "$(running)" running
check "no half copy is left" is "$(ls "$ATRIO_BACKUP_DEST/web" | wc -l)" 0
rm "$SB/stuck"
backup
check "once it answers the backup is made" is "$STATE_ $(count_backups web)" "done 1"
unset ATRIO_WRITE_LIMIT
backup
check "and with the usual limit" is "$STATE_ $(count_backups web)" "done 2"

# --- A request begun and never sent goes, a new one stays
touch -d '1 hour ago' "$ATRIO_STATE/backup-request.old-1.tmp"
touch "$ATRIO_STATE/backup-request.new-1.tmp"
request ACTION=scan APP=web
check "a request left halfway is removed" test ! -e "$ATRIO_STATE/backup-request.old-1.tmp"
check "not one being written now" test -e "$ATRIO_STATE/backup-request.new-1.tmp"

# --- restic, which writes there directly with the app stopped
if ! use_real_restic; then
	echo "  stalled: the real restic is not here, its tests are skipped"
	finish
	exit $?
fi
mv "$SB/lib/restic" "$SB/lib/restic.real"
printf '#!/bin/bash\n[ -e "%s/stuck" ] && [ "$1" = backup ] && sleep 60\nexec "%s" "$@"\n' "$SB" "$SB/lib/restic.real" > "$SB/lib/restic"
chmod 755 "$SB/lib/restic"
printf '%s %s\n' "$ATRIO_RESTIC_SHA256" "$(sha256sum < "$SB/lib/restic" | cut -d' ' -f1)" > "$SB/lib/restic.sum"
backup
check "a snapshot is made" is "$STATE_" done
touch "$SB/stuck"
ATRIO_WRITE_LIMIT=4 backup
check "a snapshot that never ends is stopped" is "$STATE_ $MESSAGE" "error $slow"
check "the app runs again after it" is "$(running)" running
job_folder="$SB/docs/Photos"
mkdir -p "$job_folder"
echo one > "$job_folder/a.txt"
request ACTION=folder-save APP=atrio "FOLDER=$job_folder"
job=$(printf '%s' "$job_folder" | sha256sum | cut -c1-12)
ATRIO_WRITE_LIMIT=4 request ACTION=folder-backup APP=atrio "JOB=$job"
check "the same for a folder" is "$STATE_ $MESSAGE" "error $slow"
rm "$SB/stuck"
backup
check "the next snapshot works" is "$STATE_" done
finish
