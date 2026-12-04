// Restore all apps, for starting over on a new machine: what the panel (components/home/RestoreAll.vue)
// works out from the lists the server writes (scripts/atrio-backup, restore-list and restore-all).
// No I/O here, so the tests run it with Node.

// Why a backup cannot be restored on this server, by the "key" the server gives it
export const KEY_REASONS = {
	foreign: 'Made with another backup key: import the Atrio settings file that holds it first (Settings → Settings file)',
	changed: 'Changed after it was made, or made on another server: it cannot be restored',
	old: 'Made by an older Atrio without a signature: it can only be restored from the default backup folder',
	unreadable: 'The backup could not be read',
}

/** Whether this server can restore the app's backup. */
export function canRestore(app) {
	return app?.key === 'ok'
}

/** The apps as the panel shows them: those not installed here first, then by name. */
export function sortApps(apps = []) {
	return [...apps].sort((a, b) => Number(a.installed) - Number(b.installed) || a.app.localeCompare(b.app))
}

/** Ticked to begin with: every app that is not installed here and that this server can restore. */
export function defaultChoice(apps = []) {
	return apps.filter((app) => canRestore(app) && !app.installed).map((app) => app.app)
}

/**
 * The apps still ticked when the same folder is listed again (`before`, then `apps`): not the ones installed
 * since, such as those just restored, which another restore would replace, nor the ones no longer listed.
 */
export function stillChosen(chosen, before = [], apps = []) {
	return chosen.filter((name) => {
		const now = apps.find((app) => app.app === name)
		const was = before.find((app) => app.app === name)
		return Boolean(now) && !(now.installed && was && !was.installed)
	})
}

/**
 * The fields of the request for the apps chosen (names): one RESTORE line per app with its newest backup,
 * and a REPLACE line for each one installed here, which the server otherwise leaves as it is.
 */
export function restoreFields(apps, chosen) {
	const picked = apps.filter((app) => chosen.includes(app.app) && canRestore(app))
	return {
		RESTORE: picked.map((app) => `${app.app}/${app.id}`),
		REPLACE: picked.filter((app) => app.installed).map((app) => app.app),
	}
}

// A restore that has not moved for this long was stopped without saying so (a power cut): neither the
// list nor the status of the service changed (the same limit as a request that stops answering)
export const STALE_MS = 6 * 60 * 60 * 1000

/**
 * Where a restore of every app stands, from restore-all.json and the status of the service: whether it runs,
 * which app is being restored, n of N, and how much is done (0 to 1). One whose service is no longer at work
 * (stopped by a restart), or that has not moved for STALE_MS, is not running any more.
 */
export function progressOf(job, status, now = Date.now()) {
	if (!job) return null
	const items = job.items || []
	const times = [job.time, status?.time].map((time) => Date.parse(time || '')).filter((time) => !Number.isNaN(time))
	const stale = times.length > 0 && now - Math.max(...times) > STALE_MS
	const running = job.state === 'running' && status?.state === 'running' && !stale
	const current = items.find((item) => item.state === 'running')
	const finished = items.filter((item) => !['waiting', 'running'].includes(item.state)).length
	return {
		running,
		stopped: job.state === 'stopped' || (job.state === 'running' && !running),
		app: current?.app || '',
		current: job.current || 0,
		total: job.total || items.length,
		share: items.length ? finished / items.length : 0,
	}
}

/** The end of it: how many apps were restored, failed, need the backup key, or were left as they were. */
export function summaryOf(job) {
	const items = job?.items || []
	const count = (state) => items.filter((item) => item.state === state).length
	// Data folders that were already on this server for an app not installed: renamed aside, never replaced
	const kept = items.reduce((sum, item) => sum + (item.kept?.length || 0), 0)
	return { restored: count('ok'), failed: count('error'), foreign: count('foreign'), skipped: count('skipped'), kept, total: items.length }
}

/**
 * The folders a restore of one app set aside, from its status: "kept: a|b" when it ended well, and the
 * `kept` field also when it failed afterwards (the app did not start).
 */
export function keptFolders(status) {
	const message = String(status?.message || '')
	const kept = message.startsWith('kept: ') ? message.slice(6) : String(status?.kept || '')
	return kept.split('|').filter(Boolean)
}

/**
 * restore-all.json as read after asking for a new restore: the one of an earlier restore (`before`, its start
 * time) is not shown, so a request that failed before the server wrote anything shows only its error.
 */
export function jobSince(job, before) {
	return before && job?.started === before ? null : job
}

/**
 * The name and icon an app is shown with: as installed here (`grid`, already in the user's language), else as
 * its backup recorded them (`listed`, from restore-list), else as the App Store has it (`store`, by id), else
 * its folder. From a backup or the store, an icon only from a web address: the backup folder can be on a share
 * others write to.
 */
export function appLabel(name, { grid = [], listed = [], store = {} } = {}) {
	const web = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '')
	const installed = grid.find((app) => app.name === name)
	const backup = listed.find((app) => app.app === name)
	const known = store[name]
	return {
		title: installed?.title || backup?.title || known?.title || name,
		icon: installed?.icon || web(backup?.icon) || web(known?.icon) || '',
	}
}
