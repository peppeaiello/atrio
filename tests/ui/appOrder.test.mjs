// The order of the apps on the dashboard (src/plugins/appOrder.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeAppOrder } from '../../src/plugins/appOrder.js'

const BUILT_IN = ['App Store', 'Files', 'atrio:server', 'atrio:settings']
const isBuiltIn = (name) => BUILT_IN.includes(name)
const NOW = [...BUILT_IN, 'jellyfin', 'immich']

test('new built-in apps go right after the built-in apps already placed, new apps at the end', () => {
	assert.deepEqual(
		mergeAppOrder(['immich', 'App Store', 'Files', 'jellyfin'], NOW, isBuiltIn),
		['immich', 'App Store', 'Files', 'atrio:server', 'atrio:settings', 'jellyfin'],
	)
	assert.deepEqual(
		mergeAppOrder(['Files', 'atrio:server', 'App Store', 'atrio:settings'], [...NOW, 'nextcloud'], isBuiltIn),
		['Files', 'atrio:server', 'App Store', 'atrio:settings', 'jellyfin', 'immich', 'nextcloud'],
	)
})

test('no saved order: the natural order', () => {
	assert.deepEqual(mergeAppOrder([], NOW, isBuiltIn), NOW)
	assert.deepEqual(mergeAppOrder(null, NOW, isBuiltIn), NOW)
})

test('a saved order without App Store and Files puts the built-in apps first', () => {
	assert.deepEqual(mergeAppOrder(['jellyfin', 'immich'], NOW, isBuiltIn), [...BUILT_IN, 'jellyfin', 'immich'])
})

test('apps no longer there are dropped', () => {
	assert.deepEqual(
		mergeAppOrder(['App Store', 'gone', 'Files', 'atrio:server', 'atrio:settings', 'jellyfin', 'old'], NOW, isBuiltIn),
		[...BUILT_IN, 'jellyfin', 'immich'],
	)
})
