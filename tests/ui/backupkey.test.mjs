// Opening a backup without Atrio (src/plugins/backupKey.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { KDF_ITER, OPEN_COMMAND } from '../../src/plugins/backupKey.js'

const script = readFileSync(new URL('../../scripts/atrio-backup', import.meta.url), 'utf8')

test('the command uses the cipher and the key derivation of the backups', () => {
	assert.equal(Number(script.match(/^KDF_ITER=(\d+)$/m)[1]), KDF_ITER)
	assert.match(script, /openssl enc -aes-256-cbc -pbkdf2 -iter "\$KDF_ITER" -salt -pass "file:\$KEY"/)
	assert.match(OPEN_COMMAND, /openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:backup\.key -in BACKUP\.tar\.gz \| tar -xzf - -C restored/)
})

test('the page names the key a settings file replaced as the server does', () => {
	assert.match(script, /backup\.key\.replaced|\$KEY\.replaced-/)
	const page = readFileSync(new URL('../../src/components/settings/SettingsBackup.vue', import.meta.url), 'utf8')
	assert.match(page, /a file whose name starts with backup\.key\.replaced\./)
})

test('the restic command opens the store the folder backups use', async () => {
	const { RESTIC_COMMAND } = await import('../../src/plugins/backupKey.js')
	assert.match(script, /printf 'restic-%s'/)
	assert.match(script, /^FOLDER_BUCKET="@folders"$/m)
	assert.match(script, /--host atrio --tag "atrio-job=\$JOB"/)
	assert.match(RESTIC_COMMAND, /^restic -r restic-\* --password-file backup\.key restore latest --path FOLDER --target restored$/)
})
