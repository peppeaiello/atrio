// What fills the disk, grouped by disk for the panel (src/plugins/diskUsage.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BIG_LOG, bigLogs, cleanup, groupByDisk, isOld, isScanning, networkFolders, nextFollow, SCAN_STALE_MS, share, START_POLLS, usedPercent } from '../../src/plugins/diskUsage.js'

const GB = 1e9
const usage = {
	time: '2026-12-03T10:00:00+01:00',
	disks: [
		{ mount: '/', type: 'ext4', size: 500 * GB, used: 400 * GB, avail: 100 * GB },
		{ mount: '/media/usb', type: 'exfat', size: 1000 * GB, used: 100 * GB, avail: 900 * GB },
	],
	docker: { available: true, mount: '/', images: 30 * GB, unused: 4 * GB, unused_count: 3, build_cache: 2 * GB, build_reclaimable: 2 * GB },
	logs: [
		{ app: 'immich', bytes: 300 * 1024 * 1024, mount: '/' },
		{ app: 'web', bytes: 1000, mount: '/' },
	],
	apps: [
		{ app: 'immich', folders: [
			{ path: '/DATA/AppData/immich', mount: '/', bytes: 50 * GB, shared: false, why: '' },
			{ path: '/DATA/Media', mount: '/', bytes: 100 * GB, shared: true, why: '' },
			{ path: '/media/usb/photos', mount: '/media/usb', bytes: 80 * GB, shared: false, why: '' },
		] },
		{ app: 'jellyfin', folders: [
			{ path: '/DATA/Media', mount: '/', bytes: 100 * GB, shared: true, why: '' },
			{ path: '/DATA/AppData/jellyfin', mount: '/', bytes: -1, shared: false, why: 'timeout' },
		] },
	],
	backups: [
		{ path: '/DATA/AppData/.atrio-backups', mount: '/', bytes: 20 * GB, why: '' },
		{ path: '/mnt/nas/backups', mount: '/mnt/nas', bytes: -1, why: 'network' },
	],
	folders: [
		{ path: '/DATA', mount: '/', bytes: 200 * GB, depth: 0, why: '' },
		{ path: '/DATA/AppData', mount: '/', bytes: 90 * GB, depth: 1, why: '' },
		{ path: '/DATA/AppData/immich', mount: '/', bytes: 50 * GB, depth: 2, why: '' },
		{ path: '/DATA/Media', mount: '/', bytes: 100 * GB, depth: 1, why: '' },
		{ path: '/DATA/Slow', mount: '/', bytes: -1, depth: 1, why: 'timeout' },
		{ path: '/DATA/nas', mount: '/DATA/nas', bytes: -1, depth: 1, why: 'network' },
		{ path: '/media/usb', mount: '/media/usb', bytes: 90 * GB, depth: 0, why: '' },
	],
	partial: false,
}

test('a folder too slow to read is named once, and a slow backup folder too', () => {
	const slow = { path: '/DATA/Media', mount: '/', bytes: -1, why: 'timeout' }
	const [disk] = groupByDisk({
		disks: [{ mount: '/', size: 10, used: 5, avail: 5 }],
		apps: [{ app: 'a', folders: [slow] }, { app: 'b', folders: [slow] }],
		folders: [{ ...slow, depth: 1 }],
		backups: [{ path: '/DATA/backups', mount: '/', bytes: -1, why: 'timeout' }],
	})
	assert.deepEqual(disk.slow, ['/DATA/Media', '/DATA/backups'])
})

test('each disk gets what is on it', () => {
	const [system, usb] = groupByDisk(usage)
	assert.equal(system.mount, '/')
	assert.equal(system.system, true)
	assert.equal(system.percent, 80)
	assert.equal(system.images, 30 * GB)
	assert.equal(system.unused, 4 * GB)
	assert.equal(system.buildCache, 2 * GB)
	assert.equal(system.logs, 300 * 1024 * 1024 + 1000)
	assert.equal(system.backups, 20 * GB)
	assert.equal(usb.images, 0)
	assert.equal(usb.appData, 80 * GB)
	assert.deepEqual(usb.roots, ['/media/usb'])
})

test('a folder two apps use counts once', () => {
	const [system] = groupByDisk(usage)
	assert.equal(system.appData, 150 * GB)
	const immich = system.apps.find((app) => app.app === 'immich')
	assert.equal(immich.bytes, 150 * GB)
	assert.equal(immich.shared, true)
	assert.equal(immich.logs, 300 * 1024 * 1024)
	assert.equal(system.apps[0].app, 'immich')
})

test('the largest folders, with what is inside them', () => {
	const [system] = groupByDisk(usage)
	assert.deepEqual(system.folders.map((f) => f.path), ['/DATA/Media', '/DATA/AppData'])
	assert.deepEqual(system.folders[1].inside.map((f) => f.path), ['/DATA/AppData/immich'])
	assert.deepEqual(system.slow, ['/DATA/Slow', '/DATA/AppData/jellyfin'])
})

test('network folders are listed apart, once', () => {
	assert.deepEqual(networkFolders(usage), ['/DATA/nas', '/mnt/nas/backups'])
})

test('the cleanup offers the unused images, the build cache and only big logs', () => {
	assert.deepEqual(cleanup(usage), { images: 4 * GB, imageCount: 3, buildCache: 2 * GB, logs: [{ app: 'immich', bytes: 300 * 1024 * 1024 }] })
	assert.deepEqual(bigLogs({ logs: [{ app: 'a', bytes: BIG_LOG - 1 }] }), [])
	assert.deepEqual(cleanup({ docker: { available: false } }), { images: 0, imageCount: 0, buildCache: 0, logs: [] })
})

test('sizes and shares never go wrong on odd disks', () => {
	assert.equal(usedPercent({ size: 0, used: 5 }), 0)
	assert.equal(usedPercent({ size: 100, used: 150 }), 100)
	assert.equal(share(50, { size: 200 }), 0.25)
	assert.equal(share(-1, { size: 200 }), 0)
	assert.equal(share(500, { size: 200 }), 1)
	assert.deepEqual(groupByDisk(null), [])
})

test('a scan older than a day, or none, is old', () => {
	const time = Date.parse(usage.time)
	assert.equal(isOld(usage, time + 1000), false)
	assert.equal(isOld(usage, time + 2 * 24 * 3600 * 1000), true)
	assert.equal(isOld({ time: '' }), true)
	assert.equal(isOld(null), true)
})

test('a scan that says it runs for too long was stopped without saying so', () => {
	const now = Date.parse('2026-12-03T12:00:00Z')
	const started = (ms) => ({ scanning: true, scan_started: new Date(now - ms).toISOString() })
	assert.equal(isScanning(started(60 * 1000), now), true)
	assert.equal(isScanning(started(SCAN_STALE_MS + 1000), now), false)
	assert.equal(isScanning({ scanning: true, scan_started: '' }, now), false)
	assert.equal(isScanning({ scanning: false, scan_started: new Date(now).toISOString() }, now), false)
	assert.equal(isScanning(null, now), false)
})

test('a scan just asked for is waited for until the result says it runs', () => {
	const now = Date.parse('2026-12-03T12:00:00Z')
	const old = { scanning: false, scan_started: '' }
	const running = { scanning: true, scan_started: new Date(now).toISOString() }
	// The old result still: a few more tries, then it stops
	assert.equal(nextFollow(old, START_POLLS, now), START_POLLS - 1)
	assert.equal(nextFollow(old, 1, now), 0)
	assert.equal(nextFollow(old, 0, now), null)
	// Running: followed until it is over
	assert.equal(nextFollow(running, 3, now), 0)
	assert.equal(nextFollow(running, 0, now), 0)
	// Stuck for ever after a power cut: not followed
	assert.equal(nextFollow({ ...running, scan_started: new Date(now - SCAN_STALE_MS - 1).toISOString() }, 0, now), null)
})
