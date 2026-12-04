import assert from 'node:assert/strict'
import test from 'node:test'
import { goBack, openWithReturn, takeReturn } from '../../src/plugins/panelReturn.js'

// A tiny EventBus: each event runs its handlers right away, like the real one
function bus() {
	const handlers = {}
	return {
		$on: (name, fn) => (handlers[name] = fn),
		$emit: (name, ...args) => handlers[name]?.(...args),
	}
}

test('the panel opened gets the way back, and only it', () => {
	const b = bus()
	let got
	b.$on('open-hardware', () => (got = takeReturn()))
	openWithReturn(b, ['open-hardware'], ['open-server', 'hardware'], 'Server')
	assert.deepEqual(got, { open: ['open-server', 'hardware'], label: 'Server', then: null })
	assert.equal(takeReturn(), null)
})

test('a panel nobody listens to leaves nothing behind for the next one', () => {
	const b = bus()
	openWithReturn(b, ['nobody'], ['open-server'], 'Server')
	assert.equal(takeReturn(), null)
})

test('going back reopens the opener with its own way back', () => {
	const b = bus()
	const seen = []
	b.$on('open-center', () => seen.push(['center', takeReturn()]))
	const fromServer = { open: ['open-server', 'backups'], label: 'Server', then: null }
	const way = { open: ['open-center'], label: 'Backup center', then: fromServer }
	goBack(b, way)
	assert.deepEqual(seen, [['center', fromServer]])
	assert.equal(takeReturn(), null)
})

test('an error in the panel still forgets the way back', () => {
	const b = bus()
	b.$on('broken', () => {
		throw new Error('boom')
	})
	assert.throws(() => openWithReturn(b, ['broken'], ['open-server'], 'Server'))
	assert.equal(takeReturn(), null)
})
