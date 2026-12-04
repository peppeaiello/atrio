// Restore all apps (src/plugins/restoreAll.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canRestore, defaultChoice, jobSince, keptFolders, progressOf, restoreFields, sortApps, STALE_MS, summaryOf } from '../../src/plugins/restoreAll.js'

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

test('a restore that has not moved for hours was stopped without saying so (a power cut)', () => {
	const now = Date.parse('2026-12-03T12:00:00Z')
	const at = (ms) => new Date(now - ms).toISOString()
	const job = { state: 'running', time: at(STALE_MS + 60000), current: 1, total: 2, items: [{ app: 'a', state: 'running' }, { app: 'b', state: 'waiting' }] }
	const left = progressOf(job, { state: 'running', time: at(STALE_MS + 60000) }, now)
	assert.equal(left.running, false)
	assert.equal(left.stopped, true)
	// The status of the service moved a minute ago: still at work on a long app
	assert.equal(progressOf(job, { state: 'running', time: at(60000) }, now).running, true)
	// Started from the page: running
	assert.equal(progressOf({ ...job, time: at(1000) }, { state: 'running' }, now).running, true)
})

test('after asking for a new restore, the result of the one before is not shown', () => {
	const old = { state: 'done', started: '2026-12-01T10:00:00+01:00', items: [] }
	assert.equal(jobSince(old, '2026-12-01T10:00:00+01:00'), null)
	const fresh = { state: 'running', started: '2026-12-03T10:00:00+01:00', items: [] }
	assert.equal(jobSince(fresh, '2026-12-01T10:00:00+01:00'), fresh)
	assert.equal(jobSince(old, ''), old)
	assert.equal(jobSince(null, 'x'), null)
})

test('the folders a restore set aside are read when it ended well and when it failed afterwards', () => {
	assert.deepEqual(keptFolders({ state: 'done', message: 'kept: /a (before restore x)|/b' }), ['/a (before restore x)', '/b'])
	assert.deepEqual(keptFolders({ state: 'error', message: 'The files are back, but the app did not start: check it in its panel', kept: '/a|/b' }), ['/a', '/b'])
	assert.deepEqual(keptFolders({ state: 'done', message: '' }), [])
	assert.deepEqual(keptFolders(undefined), [])
})

test('an app not installed here is named as its backup or the App Store has it', async () => {
	const { appLabel } = await import('../../src/plugins/restoreAll.js')
	const grid = [{ name: 'web', title: 'Web server', icon: 'https://cdn/web.png' }]
	const listed = [
		{ app: 'web', title: 'Old name', icon: 'https://cdn/old.png' },
		{ app: 'memos', title: 'Memos', icon: 'https://cdn/memos.png' },
		{ app: 'blog', title: '', icon: 'javascript:alert(1)' },
	]
	const store = { blog: { title: 'Ghost', icon: 'https://cdn/ghost.png' } }
	assert.deepEqual(appLabel('web', { grid, listed, store }), { title: 'Web server', icon: 'https://cdn/web.png' })
	assert.deepEqual(appLabel('memos', { grid, listed, store }), { title: 'Memos', icon: 'https://cdn/memos.png' })
	assert.deepEqual(appLabel('blog', { grid, listed, store }), { title: 'Ghost', icon: 'https://cdn/ghost.png' })
	assert.deepEqual(appLabel('other', { grid, listed, store }), { title: 'other', icon: '' })
	assert.deepEqual(appLabel('other'), { title: 'other', icon: '' })
})
