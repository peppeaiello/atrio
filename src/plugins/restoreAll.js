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

/**
 * Where a restore of every app stands, from restore-all.json and the status of the service: whether it runs,
 * which app is being restored, n of N, and how much is done (0 to 1). One whose service is no longer at work
 * (stopped by a restart) is not running any more.
 */
export function progressOf(job, status) {
	if (!job) return null
	const items = job.items || []
	const running = job.state === 'running' && status?.state === 'running'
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
