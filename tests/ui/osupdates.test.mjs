// The operating system's updates shown in the hardware panel (src/plugins/osUpdates.js): pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { daysSince, osUpdatesLevel, parseOsUpdates } from '../../src/plugins/osUpdates.js'

const NOW = 1_800_000_000_000
const ago = (days) => String(NOW / 1000 - days * 86400 - 60)
const file = (fields) => JSON.stringify({ time: 'x', supported: true, upgradable: 4, security: 0, security_pkgs: '', security_since: '', lists: ago(1), auto_lists: '1', auto_upgrade: '1', reboot: false, reboot_pkgs: '', ...fields })

test('reads the counts, the lists and the automatic updates', () => {
	const info = parseOsUpdates(file({ security: 2, security_pkgs: 'openssl,curl', security_since: ago(3) }), NOW)
	assert.equal(info.upgradable, 4)
	assert.equal(info.security, 2)
	assert.deepEqual(info.securityPkgs, ['openssl', 'curl'])
	assert.equal(info.securityDays, 3)
	assert.equal(info.listsAge, 1)
	assert.equal(info.stale, false)
	assert.equal(info.autoLists, true)
	assert.equal(info.autoUpgrade, true)
})

test('package lists nobody refreshes are stale, a missing time is unknown', () => {
	assert.equal(parseOsUpdates(file({ lists: ago(9), auto_lists: '0' }), NOW).stale, true)
	assert.equal(parseOsUpdates(file({ lists: ago(9), auto_lists: '0' }), NOW).autoLists, false)
	const unknown = parseOsUpdates(file({ lists: '' }), NOW)
	assert.equal(unknown.listsAge, null)
	assert.equal(unknown.stale, false)
})

test('a restart needed and a system without apt', () => {
	const info = parseOsUpdates(JSON.stringify({ supported: false, reboot: true, reboot_pkgs: 'linux-base' }), NOW)
	assert.deepEqual(info, { supported: false, reboot: true, rebootPkgs: ['linux-base'] })
	assert.equal(osUpdatesLevel(info), 'is-warm')
})

test('no file or a broken one is nothing to show', () => {
	assert.equal(parseOsUpdates('', NOW), null)
	assert.equal(parseOsUpdates('{"supported":', NOW), null)
	assert.equal(parseOsUpdates('null', NOW), null)
})

test('levels: fine, something waiting, security waiting a week', () => {
	assert.equal(osUpdatesLevel(parseOsUpdates(file({}), NOW)), 'is-ok')
	assert.equal(osUpdatesLevel(parseOsUpdates(file({ reboot: true }), NOW)), 'is-warm')
	assert.equal(osUpdatesLevel(parseOsUpdates(file({ security: 1, security_since: ago(2) }), NOW)), 'is-warm')
	assert.equal(osUpdatesLevel(parseOsUpdates(file({ security: 1, security_since: ago(8) }), NOW)), 'is-hot')
	assert.equal(osUpdatesLevel(null), '')
})

test('days since never go below zero', () => {
	assert.equal(daysSince(NOW / 1000 + 500, NOW), 0)
	assert.equal(daysSince(null, NOW), null)
})
