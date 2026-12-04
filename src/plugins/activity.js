// Activity (activity.log, written by the services on the server): what each entry is about, for the filter,
// and the panel that opens it. Used by components/home/ActivityList.vue. No I/O here, so the tests run it with Node.

// CasaOS's answer to reading a file that does not exist (with HTTP 500), as in plugins/atrioRelease.js
const FILE_MISSING = 60001

/** The filters above the list, in order: the key and its label to translate. */
export const ACTIVITY_FILTERS = [
	['all', 'All'],
	['errors', 'Errors'],
	['apps', 'Apps'],
	['backups', 'Backups'],
	['system', 'System'],
]

const APPS = new Set(['app-installed', 'app-removed', 'app-updated', 'app-down', 'app-up', 'update-app', 'ignore-updates', 'auto-updates', 'auto-update', 'disk-trim-logs'])
const BACKUPS = new Set(['backup', 'restore', 'restore-all', 'delete', 'destination', 'schedule', 'folder-backup', 'folder-restore', 'folder-delete', 'folder-save', 'folder-remove', 'export-settings', 'import-settings', 'verify'])
// Of an app, on the Backup tab of its panel
const APP_BACKUP = new Set(['backup', 'restore', 'delete', 'schedule', 'verify'])

/** 'apps', 'backups' or 'system': what an entry is about. */
export function activityKind(action) {
	if (APPS.has(action)) return 'apps'
	if (BACKUPS.has(action)) return 'backups'
	return 'system'
}

/** Whether an entry shows under a filter of ACTIVITY_FILTERS. */
export function matchesFilter(event, filter) {
	if (!filter || filter === 'all') return true
	if (filter === 'errors') return event.result === 'error'
	return activityKind(event.action) === filter
}

/**
 * The panel an entry opens, as an EventBus event and its arguments, or null. `apps` maps the apps installed now
 * (by name) to what `atrio:open-app` takes: an app removed since has nothing to open.
 */
export function activityTarget(event, apps = {}) {
	const app = event.app && apps[event.app]
	switch (event.action) {
		case 'app-removed': return null
		case 'folder-backup':
		case 'folder-restore':
		case 'folder-delete':
		case 'folder-save': return event.app ? ['atrio:open-folder-backups', event.app] : ['atrio:open-folder-backups']
		case 'folder-remove': return ['atrio:open-folder-backups']
		case 'restore-all': return ['atrio:open-restore-all']
		case 'destination': return ['atrio:open-settings', 'backup']
		case 'verify': return app ? ['atrio:open-app', app, 'backup'] : ['atrio:open-backup-center']
		case 'export-settings':
		case 'import-settings': return ['atrio:open-settings', 'backup']
		case 'atrio-update': return ['atrio:open-settings', 'updates']
		case 'disk-health':
		case 'disk-test': return ['atrio:open-hardware', 'disks']
		case 'ups': return ['atrio:open-hardware']
		case 'remove-images':
		case 'disk-prune-cache': return ['atrio:open-disk-usage']
		case 'tailscale': return ['atrio:open-tailscale']
	}
	if (!app) return null
	return APP_BACKUP.has(event.action) ? ['atrio:open-app', app, 'backup'] : ['atrio:open-app', app]
}

/**
 * Reading activity.log failed with `error`: true when the server said there is no such file (nothing happened
 * yet, or an older service), false when it could not be read (no answer, logged out, another error).
 */
export function isMissingFile(error) {
	const status = error?.response?.status
	return error?.response?.data?.success === FILE_MISSING || status === 404
}
