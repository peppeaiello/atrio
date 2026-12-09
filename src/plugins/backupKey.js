// How to open an Atrio backup without Atrio, shown next to the backup key (components/settings/BackupKey.vue).
// The cipher and key derivation must stay those of scripts/atrio-backup (KDF_ITER): tests/ui/backupkey.test.mjs checks it.
export const KDF_ITER = 200000
export const OPEN_COMMAND = `mkdir restored && openssl enc -d -aes-256-cbc -pbkdf2 -iter ${KDF_ITER} -pass file:backup.key -in BACKUP.tar.gz | tar -xzf - -C restored`
// Backups made with restic (scripts/atrio-backup, make_folder_snapshot and make_app_snapshot): one store per backup
// folder and key, named restic-<8 hex>, in its @folders folder for folders and @apps for apps. The newest backup of
// FOLDER comes back in "restored", with its full path.
export const RESTIC_COMMAND = 'restic -r restic-* --password-file backup.key restore latest --path FOLDER --target restored'
