// Restore all apps (src/plugins/restoreAll.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canRestore, defaultChoice, progressOf, restoreFields, sortApps, summaryOf } from '../../src/plugins/restoreAll.js'

const APPS = [
	{ app: 'web', id: '20261201-030000', installed: true, key: 'ok' },
	{ app: 'immich', id: '20261202-030000', installed: false, key: 'ok' },
	{ app: 'old', id: '20261101-030000', installed: false, key: 'foreign' },
	{ app: 'blog', id: '20261203-030000-1', installed: false, key: 'ok' },
]

test('only a backup with this server\'s key can be restored', () => {
	assert.equal(canRestore(APPS[0]), true)
	assert.equal(canRestore(APPS[2]), false)
	assert.equal(canRestore(undefined), false)
})

test('ticks the apps that are not installed and can be restored', () => {
	assert.deepEqual(defaultChoice(APPS), ['immich', 'blog'])
	assert.deepEqual(defaultChoice([]), [])
})

test('lists the apps not installed first, by name', () => {
	assert.deepEqual(sortApps(APPS).map((app) => app.app), ['blog', 'immich', 'old', 'web'])
})

test('asks to replace only the installed apps chosen, and never a foreign backup', () => {
	assert.deepEqual(restoreFields(APPS, ['web', 'immich', 'old']), {
		RESTORE: ['web/20261201-030000', 'immich/20261202-030000'],
		REPLACE: ['web'],
	})
	assert.deepEqual(restoreFields(APPS, []), { RESTORE: [], REPLACE: [] })
})

test('follows the progress: which app, n of N, how much is done', () => {
	const job = {
		state: 'running',
		current: 2,
		total: 3,
		items: [{ app: 'a', state: 'ok' }, { app: 'b', state: 'running' }, { app: 'c', state: 'waiting' }],
	}
	assert.deepEqual(progressOf(job, { state: 'running' }), { running: true, stopped: false, app: 'b', current: 2, total: 3, share: 1 / 3 })
	// The service is no longer at work: stopped, not running for ever
	assert.equal(progressOf(job, { state: 'idle' }).stopped, true)
	assert.equal(progressOf(job, { state: 'idle' }).running, false)
	assert.equal(progressOf(null, null), null)
})

test('sums up the end', () => {
	const job = { state: 'done', items: [{ state: 'ok', kept: ['/DATA/AppData/a/config (before restore 2026-12-03 10.00)'] }, { state: 'ok', kept: [] }, { state: 'error' }, { state: 'foreign' }, { state: 'skipped' }] }
	assert.deepEqual(summaryOf(job), { restored: 2, failed: 1, foreign: 1, skipped: 1, kept: 1, total: 5 })
	assert.deepEqual(summaryOf(null), { restored: 0, failed: 0, foreign: 0, skipped: 0, kept: 0, total: 0 })
})
