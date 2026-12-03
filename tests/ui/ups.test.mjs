// A UPS watched by NUT, in the hardware panel (src/plugins/ups.js): pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseUps, runtimeParts, upsLevel, upsTitle } from '../../src/plugins/ups.js'

const ups = (fields) => ({ name: 'eaton', state: 'online', status: 'OL CHRG', charge: '100', runtime: '1830', load: '23', model: 'Ellipse ECO 650', mfr: 'EATON', ...fields })

test('reads a UPS with its numbers', () => {
	const data = parseUps(JSON.stringify({ nut: 'ok', shutdown: 'yes', upses: [ups({})] }))
	assert.equal(data.nut, 'ok')
	assert.equal(data.shutdown, 'yes')
	assert.deepEqual(data.upses[0], { name: 'eaton', state: 'online', status: 'OL CHRG', charge: 100, runtime: 1830, load: 23, model: 'Ellipse ECO 650', mfr: 'EATON' })
})

test('numbers NUT does not report stay unknown', () => {
	const [one] = parseUps(JSON.stringify({ nut: 'ok', shutdown: 'no', upses: [ups({ charge: '', runtime: '', load: 'x', state: 'weird' })] })).upses
	assert.equal(one.charge, null)
	assert.equal(one.runtime, null)
	assert.equal(one.load, null)
	assert.equal(one.state, 'unknown')
})

test('NUT missing, not answering or without a UPS', () => {
	for (const nut of ['missing', 'unreachable', 'none']) {
		assert.deepEqual(parseUps(JSON.stringify({ nut, shutdown: 'no', upses: [] })), { nut, shutdown: 'no', upses: [] })
	}
	assert.equal(parseUps(JSON.stringify({ nut: 'other' })), null)
	assert.equal(parseUps('not json'), null)
	assert.equal(parseUps(JSON.stringify({ nut: 'ok', shutdown: 'maybe', upses: [] })).shutdown, 'unknown')
})

test('levels by state', () => {
	assert.equal(upsLevel({ state: 'online' }), 'is-ok')
	assert.equal(upsLevel({ state: 'battery' }), 'is-warm')
	assert.equal(upsLevel({ state: 'low' }), 'is-hot')
	assert.equal(upsLevel({ state: 'unknown' }), '')
})

test('the title adds the maker when the model does not name it', () => {
	assert.equal(upsTitle({ name: 'eaton', model: 'Ellipse ECO 650', mfr: 'EATON' }), 'EATON Ellipse ECO 650')
	assert.equal(upsTitle({ name: 'apc', model: 'APC Back-UPS 700', mfr: 'APC' }), 'APC Back-UPS 700')
	assert.equal(upsTitle({ name: 'myups', model: '', mfr: '' }), 'myups')
})

test('runtime in hours and minutes', () => {
	assert.deepEqual(runtimeParts(1830), { hours: 0, minutes: 30 })
	assert.deepEqual(runtimeParts(7260), { hours: 2, minutes: 1 })
	assert.equal(runtimeParts(null), null)
})
