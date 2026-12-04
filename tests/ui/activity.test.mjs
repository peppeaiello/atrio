import assert from 'node:assert/strict'
import test from 'node:test'
import { activityKind, activityTarget, isMissingFile, matchesFilter } from '../../src/plugins/activity.js'
import { readFileSync } from 'node:fs'

test('every action has a kind, and the filters follow it', () => {
	assert.equal(activityKind('app-installed'), 'apps')
	assert.equal(activityKind('folder-backup'), 'backups')
	assert.equal(activityKind('ups'), 'system')
	const error = { action: 'backup', result: 'error' }
	assert.ok(matchesFilter(error, 'all'))
	assert.ok(matchesFilter(error, 'errors'))
	assert.ok(matchesFilter(error, 'backups'))
	assert.ok(!matchesFilter(error, 'apps'))
	assert.ok(!matchesFilter({ action: 'backup', result: 'ok' }, 'errors'))
})

test('an entry opens what it is about, only while it is there', () => {
	const memos = { name: 'memos' }
	const apps = { memos }
	assert.deepEqual(activityTarget({ action: 'backup', app: 'memos' }, apps), ['atrio:open-app', memos, 'backup'])
	assert.deepEqual(activityTarget({ action: 'app-updated', app: 'memos' }, apps), ['atrio:open-app', memos])
	assert.equal(activityTarget({ action: 'backup', app: 'gone' }, apps), null)
	assert.equal(activityTarget({ action: 'app-removed', app: 'memos' }, apps), null)
	assert.deepEqual(activityTarget({ action: 'folder-backup', app: '/DATA/Photos' }), ['atrio:open-folder-backups', '/DATA/Photos'])
	assert.deepEqual(activityTarget({ action: 'verify', app: '' }), ['atrio:open-backup-center'])
	assert.deepEqual(activityTarget({ action: 'disk-test' }), ['atrio:open-hardware', 'disks'])
	assert.deepEqual(activityTarget({ action: 'export-settings' }), ['atrio:open-settings', 'backup'])
})

test('every action the list knows has a kind that a filter shows', () => {
	const source = readFileSync(new URL('../../src/components/home/ActivityList.vue', import.meta.url), 'utf8')
	const block = source.slice(source.indexOf('export const ACTIONS'), source.indexOf('export default'))
	const actions = [...block.matchAll(/^\t'([a-z-]+)': \[/gm)].map((m) => m[1])
	assert.ok(actions.length > 30)
	for (const action of actions) assert.ok(['apps', 'backups', 'system'].includes(activityKind(action)), action)
})

test('a missing log is not an error, other failures are', () => {
	assert.ok(isMissingFile({ response: { status: 500, data: { success: 60001 } } }))
	assert.ok(isMissingFile({ response: { status: 404 } }))
	assert.ok(!isMissingFile({ response: { status: 401 } }))
	assert.ok(!isMissingFile({ response: { status: 500, data: {} } }))
	assert.ok(!isMissingFile(new Error('Network Error')))
})
