// The history of one app (src/plugins/appHistory.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appSeries } from '../../src/plugins/appHistory.js'

const NOW = 1_000_000
const line = (ago, app, cpu = 1, memory = 100) => `${NOW - ago}\t${app}\t${cpu}\t${memory}\t0\t0`

test('keeps one app, with a gap where it was not running', () => {
	const text = [line(900, 'web', 12.5, 256), line(900, 'db'), line(600, 'db'), line(300, 'web', 3, 200), ''].join('\n')
	assert.deepEqual(appSeries(text, 'web', NOW), {
		times: [NOW - 900, NOW - 600, NOW - 300],
		cpu: [12.5, null, 3],
		memory: [256, null, 200],
	})
})

test('breaks the line where the server was off', () => {
	const text = [line(7200, 'web'), line(300, 'web')].join('\n')
	assert.deepEqual(appSeries(text, 'web', NOW).cpu, [1, null, 1])
})

test('drops old samples and is empty for an app with none', () => {
	const text = [line(90000, 'web'), line(300, 'db')].join('\n')
	assert.deepEqual(appSeries(text, 'web', NOW), { times: [], cpu: [], memory: [] })
})
