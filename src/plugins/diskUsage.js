// What fills the disk: the server's scan (disk-usage.json, written by atrio-backup) grouped by disk for
// the panel. Pure functions, without the API, so that they run in the tests (tests/ui).

// A log this big is offered to be cleared
export const BIG_LOG = 100 * 1024 * 1024
// A scan older than this is shown as old
export const OLD_SCAN_MS = 24 * 60 * 60 * 1000

/** How full a disk is, from 0 to 100. */
export function usedPercent(disk) {
	if (!(disk?.size > 0)) return 0
	return Math.min(100, Math.max(0, Math.round((disk.used / disk.size) * 100)))
}

/** The share of the disk a number of bytes is, from 0 to 1, for the bars. */
export function share(bytes, disk) {
	if (!(disk?.size > 0) || !(bytes > 0)) return 0
	return Math.min(1, bytes / disk.size)
}

// A scan that says it runs for longer than this was stopped without saying so (a power cut): the server
// gives it 15 minutes, and stops it 10 minutes after that (scripts/atrio-backup, DU_LIMIT and RuntimeMaxSec)
export const SCAN_STALE_MS = 30 * 60 * 1000
// After asking for a scan, the result is read again this many times until it says the scan runs
export const START_POLLS = 5

/** Whether the server is reading the disks now: a scan that started too long ago is not. */
export function isScanning(usage, now = Date.now()) {
	if (!usage?.scanning) return false
	const started = Date.parse(usage.scan_started || '')
	return !Number.isNaN(started) && now - started <= SCAN_STALE_MS
}

/**
 * Whether the panel reads the result again, and how many more tries it waits for a scan just asked for to
 * show up (`pending`): null when it stops. The server may answer "started" before the result says so.
 */
export function nextFollow(usage, pending = 0, now = Date.now()) {
	if (isScanning(usage, now)) return 0
	return pending > 0 ? pending - 1 : null
}

/** Whether the scan is missing or older than a day. */
export function isOld(usage, now = Date.now()) {
	const time = Date.parse(usage?.time || '')
	return Number.isNaN(time) || now - time > OLD_SCAN_MS
}

const known = (bytes) => (bytes > 0 ? bytes : 0)

/**
 * Each disk with what takes its space: { mount, system, size, used, avail, percent, images, unused, unusedCount,
 * buildCache, logs, appData, backups, apps: [{ app, bytes, shared, logs }], folders: [{ path, bytes, why, inside: [...] }],
 * slow: [paths that took too long] }. A folder two apps use counts once in appData.
 */
export function groupByDisk(usage) {
	if (!usage?.disks) return []
	const docker = usage.docker?.available ? usage.docker : null
	return usage.disks.map((disk) => {
		const here = (item) => item.mount === disk.mount
		const dockerHere = docker && docker.mount === disk.mount
		const logs = (usage.logs || []).filter(here)
		const counted = new Set()
		let appData = 0
		const apps = new Map()
		for (const entry of usage.apps || []) {
			const folders = (entry.folders || []).filter(here)
			if (!folders.length) continue
			for (const folder of folders) {
				if (counted.has(folder.path)) continue
				counted.add(folder.path)
				appData += known(folder.bytes)
			}
			apps.set(entry.app, {
				app: entry.app,
				bytes: folders.reduce((sum, folder) => sum + known(folder.bytes), 0),
				shared: folders.some((folder) => folder.shared),
				logs: 0,
				folders,
			})
		}
		for (const log of logs) {
			const app = apps.get(log.app) || { app: log.app, bytes: 0, shared: false, logs: 0, folders: [] }
			app.logs += known(log.bytes)
			apps.set(log.app, app)
		}
		const entries = (usage.folders || []).filter(here)
		const top = entries.filter((entry) => entry.depth === 1)
		const folders = top.filter((entry) => entry.bytes >= 0).map((entry) => ({
			...entry,
			inside: entries.filter((inner) => inner.depth === 2 && inner.path.startsWith(`${entry.path}/`)).sort((a, b) => b.bytes - a.bytes),
		})).sort((a, b) => b.bytes - a.bytes)
		return {
			mount: disk.mount,
			system: disk.mount === '/',
			size: disk.size,
			used: disk.used,
			avail: disk.avail,
			percent: usedPercent(disk),
			images: dockerHere ? known(docker.images) : 0,
			unused: dockerHere ? known(docker.unused) : 0,
			unusedCount: dockerHere ? docker.unused_count || 0 : 0,
			buildCache: dockerHere ? known(docker.build_cache) : 0,
			logs: logs.reduce((sum, log) => sum + known(log.bytes), 0),
			appData,
			backups: (usage.backups || []).filter(here).reduce((sum, backup) => sum + known(backup.bytes), 0),
			roots: entries.filter((entry) => entry.depth === 0).map((entry) => entry.path),
			apps: [...apps.values()].sort((a, b) => b.bytes + b.logs - (a.bytes + a.logs)),
			folders,
			// The same folder may be among the largest ones, an app's (or two apps') and the backups
			slow: [...new Set([...entries, ...(usage.apps || []).flatMap((entry) => entry.folders || []), ...(usage.backups || [])]
				.filter((entry) => here(entry) && entry.why === 'timeout').map((entry) => entry.path))],
		}
	})
}

/** Folders that were not read because they are network folders (shares, clouds). */
export function networkFolders(usage) {
	const paths = [...(usage?.folders || []), ...(usage?.backups || [])].filter((entry) => entry.why === 'network').map((entry) => entry.path)
	return [...new Set(paths)]
}

/** The apps whose logs are big enough to offer clearing them, largest first: [{ app, bytes }]. */
export function bigLogs(usage, limit = BIG_LOG) {
	const sums = new Map()
	for (const log of usage?.logs || []) sums.set(log.app, (sums.get(log.app) || 0) + known(log.bytes))
	return [...sums].filter(([, bytes]) => bytes >= limit).map(([app, bytes]) => ({ app, bytes })).sort((a, b) => b.bytes - a.bytes)
}

/** What the guided cleanup can offer: { images, imageCount, buildCache, logs: [{ app, bytes }] }. */
export function cleanup(usage) {
	const docker = usage?.docker?.available ? usage.docker : {}
	return {
		images: known(docker.unused),
		imageCount: docker.unused_count || 0,
		buildCache: known(docker.build_reclaimable),
		logs: bigLogs(usage),
	}
}
