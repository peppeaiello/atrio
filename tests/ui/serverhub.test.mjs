// The Server app (src/plugins/serverHub.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activityCard, latestError, backupLevel, backupsCard, backupState, byBackupState, folderRows, foldersCard, hardwareCard, hubSummary, parseActivity, updatesCard } from '../../src/plugins/serverHub.js'

test('hardware: healthy disks say the hottest, a disk to replace is a danger, the UPS battery a warning', () => {
	assert.deepEqual(hardwareCard([{ verdict: 'good', temp: '44' }, { verdict: 'good', temp: '38' }], null).note, { key: 'Disks healthy · hottest {temp} °C', values: { temp: 44 } })
	assert.equal(hardwareCard([{ verdict: 'replace' }], null).level, 'is-hot')
	assert.equal(hardwareCard([{ verdict: 'watch' }], null).level, 'is-warm')
	assert.equal(hardwareCard([{ verdict: 'good' }], { upses: [{ state: 'battery' }] }).level, 'is-warm')
	assert.equal(hardwareCard(undefined, null).level, '')
})

test('updates: security first, then the restart; up to date when nothing waits', () => {
	const card = updatesCard({ supported: true, upgradable: 34, security: 13, securityDays: 1, reboot: true, stale: false })
	assert.deepEqual(card.note.map((part) => part.key), ['{count} security updates', 'Restart needed'])
	assert.equal(card.level, 'is-warm')
	assert.deepEqual(updatesCard({ supported: true, upgradable: 0, security: 0, reboot: false, stale: false }).note, [{ key: 'Up to date' }])
	assert.equal(updatesCard(null).level, '')
})

test('backups: a failed automatic backup or a missing folder is a danger, apps without a schedule only a note', () => {
	const apps = [{ app: 'a', schedule: { last_error: 'x' } }, { app: 'b', schedule: null }]
	assert.equal(backupsCard({ apps }, { folders: [] }).level, 'is-hot')
	assert.equal(backupsCard({ apps, connected: false }, null).note.key, 'The backup folder is not connected')
	assert.equal(backupsCard({ apps: [{ app: 'b', schedule: null }] }, null).level, '')
	assert.equal(backupsCard({ apps: [{ app: 'a', schedule: {} }, { app: 'b' }] }, null).level, 'is-ok')
	assert.deepEqual(backupsCard({ apps: [{ app: 'a', schedule: {} }, { app: 'b' }] }, null).note.values, { done: 1, total: 2 })
})

test('folders: counted, and a folder that is not there is a warning', () => {
	assert.deepEqual(foldersCard({ folders: [] }).note, { key: 'No folders yet' })
	assert.equal(foldersCard({ folders: [{ present: true }, { present: false }] }).level, 'is-warm')
	assert.deepEqual(foldersCard({ folders: [{ present: true }] }).note, { key: '1 folder' })
})

test('activity: errors of the last week, else the latest entry', () => {
	const now = Date.parse('2026-12-04T12:00:00Z')
	const log = '2026-12-01T10:00:00Z\tbackup\terror\ta\tx\n2026-12-04T10:00:00Z\tbackup\tok\ta\t\n'
	assert.equal(activityCard(log, now).level, 'is-warm')
	assert.equal(activityCard('2026-11-01T10:00:00Z\tbackup\terror\ta\tx\n', now).level, 'is-ok')
	assert.deepEqual(activityCard('2026-12-04T10:00:00Z\tbackup\tok\ta\t\n', now).note, { key: 'Latest: {time}', values: { time: '2026-12-04T10:00:00Z' } })
})

test('activity: errors marked as seen no longer count, newer ones do', () => {
	const now = Date.parse('2026-12-04T12:00:00Z')
	const log = '2026-12-01T10:00:00Z\tapp-down\terror\ta\tcrashed\n2026-12-03T10:00:00Z\tapp-down\terror\tb\tunhealthy\n2026-12-04T10:00:00Z\tbackup\tok\ta\t\n'
	assert.equal(latestError(log), '2026-12-03T10:00:00Z')
	assert.equal(latestError('2026-12-04T10:00:00Z\tbackup\tok\ta\t\n'), '')
	assert.equal(latestError(null), '')
	assert.deepEqual(activityCard(log, now).note, { key: '{count} errors in the last 7 days', values: { count: 2 } })
	assert.equal(activityCard(log, now, '2026-12-03T10:00:00Z').level, 'is-ok')
	assert.equal(activityCard(log, now, '2026-12-01T10:00:00Z').level, 'is-warm')
	assert.equal(activityCard(log, now, 'not a time').level, 'is-warm')
})

test('the summary counts what asks for a look, and its level is the worst', () => {
	assert.deepEqual(hubSummary([{ level: 'is-ok' }, { level: 'is-warm' }, { level: 'is-hot' }, { level: '' }]), { attention: 2, level: 'is-hot' })
	assert.deepEqual(hubSummary([{ level: 'is-ok' }]), { attention: 0, level: 'is-ok' })
})

test('backup state as the Backup center says it, sorted failed, never, by hand, protected', () => {
	assert.equal(backupState({ schedule: { last_error: 'x' }, count: 3 }), 'failed')
	assert.equal(backupState({ schedule: {}, count: 0 }), 'protected')
	assert.equal(backupState({ count: 2 }), 'hand')
	assert.equal(backupState({}), 'never')
	// A folder taken off the list keeps only its backups, whatever its old schedule
	assert.equal(backupState({ added: false, schedule: { last_error: 'x' }, count: 1 }), 'hand')
	assert.equal(backupLevel('failed'), 'is-hot')
	assert.equal(backupLevel('protected'), 'is-ok')
	const rows = ['protected', 'hand', 'never', 'failed'].map((state, i) => ({ state, name: `b${i}` }))
	rows.push({ state: 'never', name: 'a' })
	assert.deepEqual(rows.sort(byBackupState).map((row) => `${row.state}:${row.name}`), ['failed:b3', 'never:a', 'never:b2', 'hand:b1', 'protected:b0'])
})

test('folder rows: their own name and path, missing folders flagged, unusable entries dropped', () => {
	const rows = folderRows([
		{ job: '1', path: '/DATA/Photos/', present: true, schedule: {}, backups: [{}] },
		{ job: '2', path: '/media/usb/Docs', present: false, backups: [] },
		null,
		{ job: '3' },
	])
	assert.deepEqual(rows.map((row) => [row.name, row.state, row.missing]), [['Docs', 'never', true], ['Photos', 'protected', false]])
	assert.deepEqual(folderRows(null), [])
})

test('activity log: newest first, at most the limit, a missing file is no events', () => {
	const log = 'T1\tbackup\tok\ta\tmanual\nT2\trestore\terror\tb\tno space\nT3\tatrio-update\tok\t\tservices 0.1.36\n'
	const events = parseActivity(log, 2)
	assert.deepEqual(events.map((event) => event.time), ['T3', 'T2'])
	assert.deepEqual(events[1], { time: 'T2', action: 'restore', result: 'error', app: 'b', detail: 'no space' })
	assert.deepEqual(parseActivity(null), [])
})
