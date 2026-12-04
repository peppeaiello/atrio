#!/bin/bash
# Restore all apps, as on a new machine: the list of the apps with backups in a folder, several apps put back
# in a row, one that fails while the others go on, a backup made with another key, an installed app left as it
# is unless chosen, a request that comes while the weekly check runs, and one push alert at the end.
. "$(dirname "$0")/lib.sh"
sandbox
touch "$FAKE_DOCKER/pull-on-up"
list="$ATRIO_STATE/restore-list.json"
progress="$ATRIO_STATE/restore-all.json"
log="$ATRIO_STATE/activity.log"
# py EXPRESSION FILE: a value of a JSON file, with `d` the parsed file
py() { python3 -c 'import json, sys; d = json.load(open(sys.argv[2])); print(eval(sys.argv[1]))' "$1" "$2"; }
listed() { py "next((a['$2'] for a in d['apps'] if a['app'] == '$1'), '')" "$list"; }
item() { py "next((i['$2'] for i in d['items'] if i['app'] == '$1'), '')" "$progress"; }
running() { docker_query "next((c['state'] for c in state['containers'] if c['project'] == '$1'), '')"; }
# uninstall NAME: the app is gone from this server, its backups stay
uninstall() {
	rm -rf "${ATRIO_APPS:?}/$1" "${ATRIO_APPDATA:?}/$1"
	docker_state "state['containers'] = [c for c in state['containers'] if c['project'] != '$1']"
}
backup() { request ACTION=backup APP="$1" "FOLDER=$ATRIO_APPDATA/$1/config"; }

for name in alpha beta gamma delta; do
	add_app "$name" "$name:1.0" "sha256:$name"
done
# alpha has the name and icon CasaOS shows; its backup keeps them for a machine where it is not installed
printf '    icon: "https://cdn.example/alpha.png"\n    title:\n        en_us: Alpha Notes\n        zh_cn: x\n' >> "$ATRIO_APPS/alpha/docker-compose.yml"

# delta is saved with the key of the old server; the others with the key this server has now
backup delta
delta_id="$ID"
cp "$ATRIO_STATE/backup.key" "$SB/old.key"
head -c 32 /dev/urandom | sha256sum | cut -d' ' -f1 > "$ATRIO_STATE/backup.key"
for name in alpha beta gamma web; do
	backup "$name"
	printf -v "id_$name" '%s' "$ID"
done
check "the backups are made" is "$(count_backups alpha)$(count_backups web)" 11
for name in alpha beta gamma delta; do
	uninstall "$name"
done
echo "version 2" > "$ATRIO_APPDATA/web/config/data.txt"

# Push alerts on: the apps of this server are noted before the restore
printf 'ENABLED=1\nSERVICE=ntfy\nURL=https://ntfy.example\nTOPIC=t\nDISK=0\nHEALTH=0\nTEMP=0\nAPPS=1\nAPP_UPDATES=0\nUPDATES=0\nAPP_DOWN=0\n' > "$ATRIO_STATE/alerts.conf"
bash "$SCRIPTS/atrio-alerts" >/dev/null 2>&1

# --- The list -----------------------------------------------------------------------------------
request ACTION=restore-list APP=atrio
check "the list ends done" is "$STATE_" done
check "it names the folder" is "$(py "d['dest']" "$list")" "$ATRIO_BACKUP_DEST"
check "every app with backups is listed" is "$(py "' '.join(sorted(a['app'] for a in d['apps']))" "$list")" "alpha beta delta gamma web"
check "with its newest backup" is "$(listed alpha id)" "$id_alpha"
check "an app that is gone is not installed" is "$(listed alpha installed)" False
check "an app that is here is installed" is "$(listed web installed)" True
check "a backup of this server has the right key" is "$(listed alpha key)" ok
check "a backup made with another key says so" is "$(listed delta key)" foreign
check "with its size" test "$(listed alpha size)" -gt 0
check "with the name CasaOS showed" is "$(listed alpha title)" "Alpha Notes"
check "and its icon" is "$(listed alpha icon)" "https://cdn.example/alpha.png"
check "none for an app without them" is "$(listed gamma title)" ""
check "the folder backups are not an app" lacks "$list" '"app":"@folders"'

# --- Several apps in a row, one failing, one made with another key, one installed -----------------
truncate -s -100 "$ATRIO_BACKUP_DEST/beta/$id_beta.tar.gz"
request ACTION=restore-all APP=atrio TOKEN=all-1 "RESTORE=alpha/$id_alpha" "RESTORE=beta/$id_beta" "RESTORE=gamma/$id_gamma" \
	"RESTORE=delta/$delta_id" "RESTORE=web/$id_web"
check "restore-all ends done" is "$STATE_" done
check "the status is the request's, at the end" has "$ATRIO_STATE/backup-status.json" '"action":"restore-all","app":"atrio"'
check "with its token" has "$ATRIO_STATE/backup-status.json" '"token":"all-1"'
check "and the counts" is "$MESSAGE" "2 1 1 1"
check "the progress file is done" is "$(py "d['state']" "$progress")" done
check "and says how far it went" is "$(py "(d['current'], d['total'])" "$progress")" "(5, 5)"
check "the first app is back" test -f "$ATRIO_APPS/alpha/docker-compose.yml"
check "with its data" is "$(cat "$ATRIO_APPDATA/alpha/config/data.txt")" "version 1"
check "and running" is "$(running alpha)" running
check "it is restored" is "$(item alpha state)" ok
check "a damaged backup fails" is "$(item beta state)" error
check "with its reason" is "$(item beta message)" "This backup is damaged and was not restored"
check "and nothing of it is left half done" test ! -e "$ATRIO_APPS/beta"
check "the apps after it are restored all the same" is "$(item gamma state)" ok
check "the one after it runs" is "$(running gamma)" running
check "a backup made with another key is reported" is "$(item delta state)" foreign
check "saying to import the settings file first" is "$(item delta message)" "This backup was made with another backup key: import the Atrio settings file that holds it first (Settings → Settings file), then restore"
check "and it is not restored" test ! -e "$ATRIO_APPS/delta"
check "an installed app is left as it is" is "$(item web state)" skipped
check "its data too" is "$(cat "$ATRIO_APPDATA/web/config/data.txt")" "version 2"
check "and no copy of it is made" is "$(count_backups web)" 1
check "each restore is in Activity" has "$log" "	restore	ok	alpha	$id_alpha"
check "each failure too" has "$log" "	restore	error	beta	This backup is damaged"
check "and the summary" has "$log" "	restore-all	ok		2 1 1 1"
check "the backup center lists the apps put back" has "$ATRIO_STATE/backup-overview.json" '"app":"gamma"'

# One push alert at the end, and no "installed" alert for each app put back
bash "$SCRIPTS/atrio-alerts" >/dev/null 2>&1
check "one alert says how it went" is "$(grep -c "Apps restored: 2 of 4" "$FAKE_DOCKER/sent.log")" 1
check "naming the key" has "$FAKE_DOCKER/sent.log" "1 needs the backup key"
check "no alert for each app installed by the restore" lacks "$FAKE_DOCKER/sent.log" "alpha is installed"
check "the install is still in Activity" has "$log" "	app-installed	ok	alpha	"
bash "$SCRIPTS/atrio-alerts" >/dev/null 2>&1
check "the alert is sent once" is "$(grep -c "Apps restored" "$FAKE_DOCKER/sent.log")" 1

# The installed app, chosen to be replaced: a copy of it first, then its backup
request ACTION=restore-all APP=atrio "RESTORE=web/$id_web" REPLACE=web
check "an installed app chosen is restored" is "$(item web state)" ok
check "with the data of its backup" is "$(cat "$ATRIO_APPDATA/web/config/data.txt")" "version 1"
check "after a copy of how it was" is "$(count_backups web)" 2

# Nothing chosen, or a request that is not valid
request ACTION=restore-all APP=atrio
check "nothing chosen is an error" is "$MESSAGE" "No apps were chosen"
request ACTION=restore-all APP=atrio "RESTORE=../etc/20260101-000000"
check "a name that is not an app is not taken" is "$MESSAGE" "No apps were chosen"

# --- A new machine without the key yet: nothing is created, and the key is asked for ------------
mv "$ATRIO_STATE/backup.key" "$SB/new.key"
request ACTION=restore-list APP=atrio
check "without a key every signed backup needs it" is "$(listed alpha key)" foreign
check "the list says there is no key" is "$(py "d['has_key']" "$list")" False
uninstall alpha
request ACTION=restore-all APP=atrio "RESTORE=alpha/$id_alpha"
check "a restore without the key asks for it" is "$(item alpha state)" foreign
check "and does not create a key of its own" test ! -e "$ATRIO_STATE/backup.key"
# The settings file brings the key of the old server: delta can be restored then
cp "$SB/old.key" "$ATRIO_STATE/backup.key"
request ACTION=restore-all APP=atrio "RESTORE=delta/$delta_id"
check "with the old server's key it is restored" is "$(item delta state)" ok
mv "$SB/new.key" "$ATRIO_STATE/backup.key"

# --- A folder that is not on the list yet, such as a disk from the old server -------------------
mkdir -p "$SB/data/disk/atrio-backups"
cp -a "$ATRIO_BACKUP_DEST/alpha" "$SB/data/disk/atrio-backups/"
request ACTION=restore-list APP=atrio "FROM=$SB/data/disk"
check "a disk chosen is read in its atrio-backups folder" is "$(py "d['dest']" "$list")" "$SB/data/disk/atrio-backups"
check "with its apps" is "$(py "[a['app'] for a in d['apps']]" "$list")" "['alpha']"
check "only looking does not add it to the backup folders" test ! -e "$ATRIO_STATE/backup-folders"
request ACTION=restore-all APP=atrio "FROM=$SB/data/disk/atrio-backups" "RESTORE=alpha/$id_alpha"
check "an app is restored from it" is "$(item alpha state)" ok
check "and it becomes one of the backup folders" has "$ATRIO_STATE/backup-folders" "$SB/data/disk/atrio-backups"
request ACTION=restore-list APP=atrio FROM=/etc
check "a system folder is refused" is "$MESSAGE" "This folder cannot be read: choose another one"

# --- A request that comes while the weekly check runs: the check gives way ------------------------
last="$ATRIO_STATE/backup-verify-last"
round="$ATRIO_STATE/backup-verify-round"
read_ones() { cat "$ATRIO_STATE/backup-checks" 2>/dev/null | grep -cE "	(ok|damaged|foreign)	"; }
uninstall gamma
rm -f "$ATRIO_STATE/backup-checks" "$round"
echo $(( $(date +%s) - 700000 )) > "$last"
printf '%s\n' ACTION=restore-all APP=atrio TOKEN=all-2 "RESTORE=gamma/$id_gamma" > "$ATRIO_STATE/backup-request"
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "the check stops for the waiting request" is "$(read_ones)" 0
check "its round stays open" test -e "$round"
check "the request is still there" test -f "$ATRIO_STATE/backup-request"
bash "$SCRIPTS/atrio-backup" >/dev/null 2>&1
read_status
check "then the restore runs" is "$STATE_" done
check "and puts the app back" is "$(item gamma state)" ok
check "running" is "$(running gamma)" running
ATRIO_VERIFY_ANYTIME=1 bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "the check goes on afterwards" test "$(read_ones)" -gt 0

# --- Data folders already here for an app that is not installed: set aside, never replaced -------
leftover() {
	uninstall gamma
	mkdir -p "$ATRIO_APPDATA/gamma/config"
	echo "leftover" > "$ATRIO_APPDATA/gamma/config/data.txt"
}
aside_of() { ls -d "$ATRIO_APPDATA/gamma/config (before restore "*")" 2>/dev/null | head -n 1; }
leftover
request ACTION=restore-all APP=atrio "RESTORE=gamma/$id_gamma"
check "an app with its folder already here is restored" is "$(item gamma state)" ok
check "with the data of its backup" is "$(cat "$ATRIO_APPDATA/gamma/config/data.txt")" "version 1"
check "the folder that was there is kept next to it" test -n "$(aside_of)"
check "with what it held" is "$(cat "$(aside_of)/data.txt")" leftover
check "the summary names it" is "$(py "next(i['kept'] for i in d['items'] if i['app'] == 'gamma')" "$progress")" "['$(aside_of)']"
check "the compose folder is not kept as an app" is "$(ls "$ATRIO_APPS" | grep -c gamma)" 1
# The restore of one app by hand shares it, and says so in its status
rm -rf "$(aside_of)"
leftover
request ACTION=restore APP=gamma "ID=$id_gamma"
check "a restore by hand ends done" is "$STATE_" done
check "and says which folder it kept" is "$MESSAGE" "kept: $(aside_of)"
check "keeping it" is "$(cat "$(aside_of)/data.txt")" leftover
# A folder that is a disk of its own cannot be renamed: that app is not restored, nothing is touched
rm -rf "$(aside_of)"
leftover
mkdir -p "$SB/shim-findmnt"
printf '#!/bin/bash\ncase "$*" in *gamma/config) echo "%s"; exit 0 ;; esac\nexec %s "$@"\n' "$ATRIO_APPDATA/gamma/config" "$(command -v findmnt)" > "$SB/shim-findmnt/findmnt"
chmod +x "$SB/shim-findmnt/findmnt"
PATH="$SB/shim-findmnt:$PATH" request ACTION=restore-all APP=atrio "RESTORE=gamma/$id_gamma" "RESTORE=alpha/$id_alpha" REPLACE=alpha
check "a folder that is a disk of its own fails that app" is "$(item gamma state)" error
check "with a clear reason" is "$(item gamma message)" "A data folder of this app is already on this server and is a disk of its own: it cannot be set aside, so the app was not restored. Move its files elsewhere first"
check "its files are untouched" is "$(cat "$ATRIO_APPDATA/gamma/config/data.txt")" leftover
check "nothing is set aside" test -z "$(aside_of)"
check "the app is not installed" test ! -e "$ATRIO_APPS/gamma/docker-compose.yml"
check "the others go on" is "$(item alpha state)" ok
check "an installed app replaced keeps nothing aside" is "$(py "next(i['kept'] for i in d['items'] if i['app'] == 'alpha')" "$progress")" "[]"

# A folder already here that an installed app uses too: renaming it would pull it from under that app
rm -rf "$(aside_of)"
leftover
docker_state "[c['mounts'].append('$ATRIO_APPDATA/gamma/config') for c in state['containers'] if c['project'] == 'alpha']"
request ACTION=restore-all APP=atrio "RESTORE=gamma/$id_gamma"
check "a folder another app uses fails that app" is "$(item gamma state)" error
check "with a clear reason" is "$(item gamma message)" "A data folder of this app is already used by another app on this server: it cannot be set aside, so the app was not restored. Nothing was changed"
check "its files are untouched" is "$(cat "$ATRIO_APPDATA/gamma/config/data.txt")" leftover
check "nothing is set aside" test -z "$(aside_of)"
check "the app is not installed" test ! -e "$ATRIO_APPS/gamma/docker-compose.yml"
docker_state "[c['mounts'].remove('$ATRIO_APPDATA/gamma/config') for c in state['containers'] if c['project'] == 'alpha']"

# Set aside, then the app does not start: the folders set aside are still said
leftover
failshim="$SB/shim-up"
mkdir -p "$failshim"
printf '#!/bin/bash\ncase "$*" in *compose*up*) exit 1 ;; esac\nexec %s "$@"\n' "$TESTS/fake/docker" > "$failshim/docker"
chmod +x "$failshim/docker"
PATH="$failshim:$PATH" request ACTION=restore-all APP=atrio "RESTORE=gamma/$id_gamma"
check "an app that does not start after its folder was set aside fails" is "$(item gamma state)" error
check "the folder set aside is named in the summary" is "$(py "next(i['kept'] for i in d['items'] if i['app'] == 'gamma')" "$progress")" "['$(aside_of)']"
check "keeping what it held" is "$(cat "$(aside_of)/data.txt")" leftover
rm -rf "$(aside_of)"
leftover
PATH="$failshim:$PATH" request ACTION=restore APP=gamma "ID=$id_gamma"
check "a restore by hand that fails then" is "$STATE_" error
check "says which folder it kept" is "$(py "d.get('kept')" "$ATRIO_STATE/backup-status.json")" "$(aside_of)"
rm -rf "$(aside_of)"

# A restore of the same backup stopped on its way left the folder as it was under a temporary name:
# trying again keeps it, never deletes it
leftover
mkdir -p "$ATRIO_APPDATA/gamma/config.atrio-old-$id_gamma"
echo original > "$ATRIO_APPDATA/gamma/config.atrio-old-$id_gamma/data.txt"
request ACTION=restore APP=gamma "ID=$id_gamma"
check "trying again after a restore that stopped ends done" is "$STATE_" done
check "the folder left under its temporary name is kept" is "$(cat "$ATRIO_APPDATA"/gamma/config\ \(before\ restore\ */data.txt | sort | tr '\n' ' ')" "leftover original "
check "and said" is "$(printf '%s' "$MESSAGE" | tr '|' '\n' | grep -c 'before restore')" 2
check "no temporary name is left" test ! -e "$ATRIO_APPDATA/gamma/config.atrio-old-$id_gamma"
rm -rf "$ATRIO_APPDATA"/gamma/config\ \(before\ restore\ *

# Stopped while the backup is put in place: the folders go back as they were
echo "version 2" > "$ATRIO_APPDATA/alpha/config/data.txt"
tarshim="$SB/shim-tar"
mkdir -p "$tarshim"
printf '#!/bin/bash\ncase "$*" in *-xzpf*) kill -TERM "$ATRIO_PARENT" ;; esac\nexec %s "$@"\n' "$(command -v tar)" > "$tarshim/tar"
chmod +x "$tarshim/tar"
printf '%s\n' ACTION=restore APP=alpha "ID=$id_alpha" > "$ATRIO_STATE/backup-request"
PATH="$tarshim:$PATH" bash -c 'export ATRIO_PARENT=$$; exec bash "$0"' "$SCRIPTS/atrio-backup" >/dev/null 2>&1
check "a restore stopped while it puts the files back leaves the folder as it was" is "$(cat "$ATRIO_APPDATA/alpha/config/data.txt")" "version 2"
check "under its own name" test ! -e "$ATRIO_APPDATA/alpha/config.atrio-old-$id_alpha"

# --- Stopped by force: the page is not left waiting ----------------------------------------------
uninstall gamma
shimdir="$SB/shim"
mkdir -p "$shimdir"
# The request is stopped while it puts the app back (as systemd stops it on a restart)
printf '#!/bin/bash\ncase "$*" in *compose*up*) kill -TERM "$ATRIO_PARENT" ;; esac\nexec %s "$@"\n' "$TESTS/fake/docker" > "$shimdir/docker"
chmod +x "$shimdir/docker"
printf '%s\n' ACTION=restore-all APP=atrio "RESTORE=gamma/$id_gamma" > "$ATRIO_STATE/backup-request"
PATH="$shimdir:$PATH" bash -c 'export ATRIO_PARENT=$$; exec bash "$0"' "$SCRIPTS/atrio-backup" >/dev/null 2>&1
check "a restore-all stopped by force says so" is "$(py "d['state']" "$progress")" stopped

# A power cut: nothing could say it stopped. The next run (the automatic one after the start) does.
sed -i 's/^{"state":"stopped"/{"state":"running"/' "$progress"
request ACTION=restore-list APP=atrio
check "a restore-all left running by a power cut is stopped by the next run" is "$(py "d['state']" "$progress")" stopped

finish
