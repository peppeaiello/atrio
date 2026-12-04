// How to open an Atrio backup without Atrio, shown next to the backup key (components/settings/BackupKey.vue).
// The cipher and key derivation must stay those of scripts/atrio-backup (KDF_ITER): tests/ui/backupkey.test.mjs checks it.
export const KDF_ITER = 200000
export const OPEN_COMMAND = `mkdir restored && openssl enc -d -aes-256-cbc -pbkdf2 -iter ${KDF_ITER} -pass file:backup.key -in BACKUP.tar.gz | tar -xzf - -C restored`
