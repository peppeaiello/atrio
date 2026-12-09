#!/bin/bash
# Folder backups with restic: the download of restic, snapshots that save only what changed, restoring
# them, the schedule's cleanup, deleting, the checks, another backup key, and the full archives as before
# when restic cannot be had. The download is tried with a stand-in; the rest needs the real restic
# (ATRIO_TEST_RESTIC, ~/.local/share/atrio-test/restic, or restic on the PATH), and is skipped without it.
. "$(dirname "$0")/lib.sh"
sandbox
index="$ATRIO_STATE/folder-backups.json"
photos="$SB/docs/My Photos"
mkdir -p "$photos/2026"
echo "first" > "$photos/2026/a.txt"
chmod 750 "$photos"
job=$(printf '%s' "$photos" | sha256sum | cut -c1-12)
store_dir="$ATRIO_BACKUP_DEST/@folders"
infos() { ls "$store_dir/$job"/*.info 2>/dev/null | wc -l; }
request ACTION=folder-save APP=atrio "FOLDER=$photos"

# --- The download, with a stand-in for the release
release="$SB/release"
mkdir -p "$release"
printf '#!/bin/sh\necho stand-in\n' > "$release/restic"
bzip2 -c "$release/restic" > "$release/restic_0.20.0_linux_amd64.bz2"
export ATRIO_RESTIC_URL="file://$release" ATRIO_RESTIC_ARCH=x86_64
ATRIO_RESTIC_SHA256=$(printf '0%.0s' {1..64}) bash "$SCRIPTS/atrio-backup" --check-updates >/dev/null 2>&1
check "a release that is not the expected one is not used" test ! -e "$SB/lib/restic"
check "nothing half-made is left" is "$(ls -A "$SB/lib" 2>/dev/null | grep -c '^\.restic')" 0
check "and the download is tried again only a day later" test -f "$ATRIO_STATE/restic-download-failed"
rm -f "$ATRIO_STATE/restic-download-failed"
ATRIO_RESTIC_SHA256=$(sha256sum < "$release/restic_0.20.0_linux_amd64.bz2" | cut -d' ' -f1) bash "$SCRIPTS/atrio-backup" --check-updates >/dev/null 2>&1
check "the expected release is unpacked in place" is "$("$SB/lib/restic" 2>/dev/null)" stand-in
check "with what it came from" test -s "$SB/lib/restic.sum"
rm -f "$SB/lib/restic" "$SB/lib/restic.sum"
unset ATRIO_RESTIC_URL ATRIO_RESTIC_ARCH

# --- Without restic (no internet in the tests): full archives, as before
request ACTION=folder-backup APP=atrio JOB="$job"
check "without restic a folder is still backed up" is "$STATE_" done
full="$ID"
check "as a full archive" test -f "$store_dir/$job/$full.tar.gz"
check "the panel says the next ones hold the whole folder" has "$index" '"incremental":false,"folders"'
check "and lists it as a full archive" has "$index" "\"id\":\"$full\""
rm -f "$ATRIO_STATE/restic-download-failed"

real="${ATRIO_TEST_RESTIC:-}"
[ -n "$real" ] || { [ -x "$HOME/.local/share/atrio-test/restic" ] && real="$HOME/.local/share/atrio-test/restic"; }
[ -n "$real" ] || real=$(command -v restic 2>/dev/null)
if [ -z "$real" ] || ! "$real" version >/dev/null 2>&1; then
	echo "  restic: the real restic is not here, its tests are skipped"
	finish
	exit $?
fi
# The real program in Atrio's place, as a release with this (made up) hash had given it
export ATRIO_RESTIC_SHA256=$(printf 'a%.0s' {1..64})
mkdir -p "$SB/lib"
cp "$real" "$SB/lib/restic"
printf '%s %s\n' "$ATRIO_RESTIC_SHA256" "$(sha256sum < "$SB/lib/restic" | cut -d' ' -f1)" > "$SB/lib/restic.sum"
key_store="restic-$(sha256sum < "$ATRIO_STATE/backup.key" | cut -c1-8)"
store="$store_dir/$key_store"
snapshots() { RESTIC_REPOSITORY="$store" RESTIC_PASSWORD_FILE="$ATRIO_STATE/backup.key" "$real" snapshots --json --no-lock 2>/dev/null | grep -o '"id":"[0-9a-f]\{64\}"' | wc -l; }

# --- Snapshots
request ACTION=folder-backup APP=atrio JOB="$job"
check "with restic a backup is made" is "$STATE_" done
first="$ID"
check "as a snapshot, with no archive" test ! -e "$store_dir/$job/$first.tar.gz"
check "in the store of this backup key" test -f "$store/config"
check "signed" has "$store_dir/$job/$first.info" "MAC="
check "naming its snapshot" has "$store_dir/$job/$first.info" "FORMAT=restic"
check "the panel lists it as one that saves what changed" has "$index" "\"id\":\"$first\""
check "and says the next ones do too" has "$index" '"incremental":true,"folders"'
check "the full archive stays listed" has "$index" "\"id\":\"$full\""
check "restic's cache is Atrio's own" test -d "$SB/restic-cache"

head -c 300000 /dev/urandom > "$photos/2026/big.bin"
request ACTION=folder-backup APP=atrio JOB="$job"
second="$ID"
added=$(sed -n 's/^ADDED=//p' "$store_dir/$job/$second.info")
check "a second backup adds about what is new" test "$added" -gt 200000 -a "$added" -lt 600000
request ACTION=folder-backup APP=atrio JOB="$job"
added=$(sed -n 's/^ADDED=//p' "$store_dir/$job/$ID.info")
check "and nothing much when nothing changed" test "$added" -lt 50000
check "each backup is a snapshot" is "$(snapshots)" 3

# --- Restoring
echo "changed" > "$photos/2026/a.txt"
request ACTION=folder-restore APP=atrio JOB="$job" ID="$first" MODE=copy
check "a snapshot is restored as a copy" is "$STATE_" done
copy=$(ls -d "$SB/docs/My Photos (backup "* 2>/dev/null | head -n 1)
check "with the files of then" is "$(cat "$copy/2026/a.txt" 2>/dev/null)" first
check "without the newer ones" test ! -e "$copy/2026/big.bin"
check "and the folder's own mode" is "$(stat -c %a "$copy")" 750
check "nothing is left behind" is "$(ls -A "$SB/docs" | grep -c atrio-restore)" 0
request ACTION=folder-restore APP=atrio JOB="$job" ID="$second" MODE=replace
check "a snapshot is restored in place" is "$STATE_" done
check "the folder is as it was" is "$(cat "$photos/2026/a.txt")" first
check "with the file of then" test -f "$photos/2026/big.bin"
check "the folder before is kept aside" test -n "$(ls -d "$SB/docs/My Photos (before restore "* 2>/dev/null)"
request ACTION=folder-restore APP=atrio JOB="$job" ID="$full" MODE=copy
check "a full archive made before still restores" is "$STATE_" done
cp "$store_dir/$job/$first.info" "$SB/info.saved"
sed -i "s|^FOLDER=.*|FOLDER=$SB/docs/other|" "$store_dir/$job/$first.info"
request ACTION=folder-restore APP=atrio JOB="$job" ID="$first" MODE=copy
check "a changed backup is refused" is "$MESSAGE" "This backup was changed after it was made, or made on another server, and was not restored"
cp "$SB/info.saved" "$store_dir/$job/$first.info"

# --- Opened without Atrio, as the settings say (src/plugins/backupKey.js)
cp "$ATRIO_STATE/backup.key" "$store_dir/backup.key"
(cd "$store_dir" && "$real" -r restic-* --password-file backup.key restore latest --path "$photos" --target "$SB/by-hand" -q >/dev/null 2>&1)
check "a snapshot opens with restic and the key alone" is "$(cat "$SB/by-hand$photos/2026/a.txt" 2>/dev/null)" first
rm -f "$store_dir/backup.key"

# --- The checks
request ACTION=verify APP=atrio JOB="$job"
check "the snapshots check fine" has "$ATRIO_STATE/backup-checks.json" "\"@folders/$job/$first\":{"
check "all of them" is "$(grep -o '"result":"ok"' "$ATRIO_STATE/backup-checks.json" | wc -l)" "$(infos)"
check "a quarter of the data at a time" is "$(cat "$ATRIO_STATE"/restic-check-*)" 2
# A good check, then the list of snapshots cannot be read (a share that drops): nothing is called damaged
mv "$SB/lib/restic" "$SB/lib/restic.real"
printf '#!/bin/sh\n[ "$1" = snapshots ] && exit 1\nexec "%s" "$@"\n' "$SB/lib/restic.real" > "$SB/lib/restic"
chmod 755 "$SB/lib/restic"
cp "$SB/lib/restic.sum" "$SB/lib/restic.sum.real"
printf '%s %s\n' "$ATRIO_RESTIC_SHA256" "$(sha256sum < "$SB/lib/restic" | cut -d' ' -f1)" > "$SB/lib/restic.sum"
request ACTION=verify APP=atrio JOB="$job"
check "snapshots that cannot be listed are not called damaged" is "$(grep -o '"result":"damaged"' "$ATRIO_STATE/backup-checks.json" | wc -l)" 0
mv -f "$SB/lib/restic.real" "$SB/lib/restic"
mv -f "$SB/lib/restic.sum.real" "$SB/lib/restic.sum"

# --- The schedule keeps its number, and frees the space of the others
run_due() {
	sed -i 's/^SLOT=.*/SLOT=1/' "$ATRIO_STATE/folder-jobs/$job"
	bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
}
request ACTION=folder-save APP=atrio JOB="$job" EVERY=daily TIME=03:00 KEEP=1
before=$(infos)
run_due
run_due
run_due
check "only the last automatic one is kept" is "$(infos)" $((before + 1))
check "the others leave the store" is "$(snapshots)" $((before))
# A snapshot no .info names (a backup stopped right after restic wrote it) goes at the next cleanup
RESTIC_REPOSITORY="$store" RESTIC_PASSWORD_FILE="$ATRIO_STATE/backup.key" "$real" backup -q --host atrio --tag "atrio-job=$job" "$photos" >/dev/null 2>&1
run_due
check "a snapshot with no backup to show for it goes" is "$(snapshots)" $((before))

# --- Deleting
request ACTION=folder-delete APP=atrio JOB="$job" ID="$second"
check "a snapshot is deleted" is "$STATE_" done
check "its .info goes" test ! -e "$store_dir/$job/$second.info"
check "and its snapshot" is "$(snapshots)" $((before - 1))

# --- Damage is found
pack=$(find "$store/data" -type f | head -n 1)
chmod u+w "$pack" && printf 'damage' | dd of="$pack" bs=1 seek=100 conv=notrunc 2>/dev/null
for _ in 1 2 3 4; do
	request ACTION=verify APP=atrio JOB="$job" ID="$first"
	grep -q "\"@folders/$job/$first\":{[^}]*\"result\":\"damaged\"" "$ATRIO_STATE/backup-checks.json" && break
done
check "a damaged store is found within four checks" grep -q "\"@folders/$job/$first\":{[^}]*\"result\":\"damaged\"" "$ATRIO_STATE/backup-checks.json"

# --- Another backup key (a settings file from elsewhere): a store of its own, the old one foreign
openssl rand -hex 32 > "$ATRIO_STATE/backup.key"
request ACTION=folder-backup APP=atrio JOB="$job"
check "a new key makes a store of its own" test "$(ls -d "$store_dir"/restic-* | wc -l)" -eq 2
request ACTION=verify APP=atrio JOB="$job" ID="$first"
check "the old snapshots are another key's" grep -q "\"@folders/$job/$first\":{[^}]*\"result\":\"foreign\"" "$ATRIO_STATE/backup-checks.json"
finish
