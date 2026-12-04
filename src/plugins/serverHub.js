// The Server app of the dashboard: one place for the hardware, the system updates, the backups and the
// activity, each with how it is doing. The cards only read what the services on the server already write
// (scripts/atrio-alerts, scripts/atrio-backup) and open the panels that exist for each.
// No I/O here, so the tests run it with Node.
import { osUpdatesLevel } from './osUpdates.js'
import { upsLevel } from './ups.js'

/** The names of the built-in tiles, which keep their place in the app order: no compose project can have a colon, and no link is likely to. */
export const SERVER_APP = 'atrio:server'
export const SETTINGS_APP = 'atrio:settings'

// Errors in Activity within this many days make its card ask for a look
export const ACTIVITY_DAYS = 7
const LEVEL_ORDER = { 'is-hot': 2, 'is-warm': 1, 'is-ok': 0, '': 0 }

function worst(...levels) {
	// Of equal weight, a known level wins over none
	return levels.reduce((a, b) => (LEVEL_ORDER[b] > LEVEL_ORDER[a] || (!a && b) ? b : a), '')
}

// A text to translate: the key and its values
function say(key, values) {
	return values ? { key, values } : { key }
}

function plural(n, one, many) {
	return n === 1 ? say(one) : say(many, { count: n })
}

/** Disks (disks.json) and UPS (ups.json, parsed): the worst of them. */
export function hardwareCard(disks, ups) {
	const card = { id: 'hardware', icon: 'chip', title: 'Hardware details', level: '', note: say('Temperatures, disks and UPS') }
	const list = Array.isArray(disks) ? disks : []
	const onBattery = (ups?.upses || []).find((item) => item.state === 'battery' || item.state === 'low')
	if (onBattery) {
		card.level = upsLevel(onBattery)
		card.note = say(onBattery.state === 'low' ? 'The UPS battery is low' : 'The server runs on the UPS battery')
	}
	const replace = list.filter((disk) => disk.verdict === 'replace').length
	const watch = list.filter((disk) => disk.verdict === 'watch').length
	if (replace) {
		card.level = 'is-hot'
		card.note = plural(replace, '1 disk should be replaced soon', '{count} disks should be replaced soon')
	}
	else if (watch && !onBattery) {
		card.level = 'is-warm'
		card.note = plural(watch, 'Keep an eye on 1 disk', 'Keep an eye on {count} disks')
	}
	else if (list.length && !onBattery) {
		const temps = list.map((disk) => Number(disk.temp)).filter((t) => Number.isFinite(t) && t > 0)
		card.level = 'is-ok'
		card.note = temps.length
			? say('Disks healthy · hottest {temp} °C', { temp: Math.max(...temps) })
			: say('Disks healthy')
	}
	return card
}

/** os-updates.json, parsed (plugins/osUpdates.js). */
export function updatesCard(info) {
	const card = { id: 'updates', icon: 'package-up', title: 'System updates', level: osUpdatesLevel(info), note: say('Updates of the operating system and whether a restart is needed') }
	if (!info) return card
	const parts = []
	if (info.supported && info.security) parts.push(plural(info.security, '1 security update', '{count} security updates'))
	else if (info.supported && info.upgradable) parts.push(plural(info.upgradable, '1 update waiting', '{count} updates waiting'))
	if (info.reboot) parts.push(say('Restart needed'))
	if (!parts.length) parts.push(say(info.supported ? 'Up to date' : 'Not available on this system'))
	card.note = parts
	return card
}

function failedSchedules(items = []) {
	return items.filter((item) => item.schedule?.last_error).length
}

/** backup-overview.json and folder-backups.json: the apps protected and the automatic backups that failed. */
export function backupsCard(overview, folders) {
	const card = { id: 'backups', icon: 'shield-check-outline', title: 'Backup center', level: '', note: say('Every app and folder, what is protected and the space the backups use') }
	if (!overview && !folders) return card
	const apps = overview?.apps || []
	const failed = failedSchedules(apps) + failedSchedules(folders?.folders)
	if (overview?.connected === false || folders?.connected === false) {
		card.level = 'is-hot'
		card.note = say('The backup folder is not connected')
		return card
	}
	if (failed) {
		card.level = 'is-hot'
		card.note = plural(failed, '1 automatic backup failed', '{count} automatic backups failed')
		return card
	}
	const done = apps.filter((app) => app.schedule).length
	// Apps with no schedule are a choice, not something to look at: the note says it, without a colour
	card.level = done ? 'is-ok' : ''
	card.note = say('{done} of {total} apps protected by a schedule', { done, total: apps.length })
	return card
}

/** folder-backups.json: how many folders, and whether one is missing. */
export function foldersCard(folders) {
	const card = { id: 'folders', icon: 'folder-sync-outline', title: 'Folder backups', level: '', note: say('Documents, photos and other folders, by hand or on a schedule') }
	if (!folders) return card
	const list = (folders.folders || []).filter((folder) => folder.added !== false)
	if (!list.length) {
		card.note = say('No folders yet')
		return card
	}
	const missing = list.filter((folder) => folder.present === false).length
	card.level = missing ? 'is-warm' : 'is-ok'
	card.note = missing
		? plural(missing, '1 folder is not there right now', '{count} folders are not there right now')
		: plural(list.length, '1 folder', '{count} folders')
	return card
}

/**
 * activity.log ("time<tab>action<tab>ok|error<tab>app<tab>detail" per line): errors of the last days, else the
 * latest entry. Errors up to `seen` (the time of the latest one marked as seen, plugins/activitySeen.js) do not count.
 */
export function activityCard(text, now = Date.now(), seen = '') {
	const card = { id: 'activity', icon: 'history', title: 'Activity', level: '', note: say('Installs, updates, backups and restores') }
	if (typeof text !== 'string') return card
	const lines = text.split('\n').filter(Boolean).map((line) => line.split('\t'))
	if (!lines.length) return card
	const errors = unseenErrors(lines, now, seen)
	card.level = errors ? 'is-warm' : 'is-ok'
	card.note = errors
		? plural(errors, '1 error in the last 7 days', '{count} errors in the last 7 days')
		: say('Latest: {time}', { time: lines[lines.length - 1][0] })
	return card
}

const ACTIVITY_SINCE = (now) => now - ACTIVITY_DAYS * 86400 * 1000

/** The errors of the last days after `seen`, from activity.log split in lines and fields. */
function unseenErrors(lines, now, seen) {
	const since = Math.max(ACTIVITY_SINCE(now), Date.parse(seen) + 1 || 0)
	return lines.filter(([time, , state]) => state === 'error' && Date.parse(time) >= since).length
}

/** The time of the latest error in activity.log, to mark it and the older ones as seen ('' with none). */
export function latestError(text) {
	if (typeof text !== 'string') return ''
	const errors = text.split('\n').filter(Boolean).map((line) => line.split('\t')).filter(([, , state]) => state === 'error')
	return errors.length ? errors[errors.length - 1][0] : ''
}

/** Every card, in the order of the panel, and how many ask for a look. */
export function hubSummary(cards) {
	const attention = cards.filter((card) => card.level === 'is-warm' || card.level === 'is-hot').length
	return { attention, level: worst(...cards.map((card) => card.level)) }
}

// --- What the pages of the window list ------------------------------------------------------------------

// The order of the Backup center: what needs a hand first
const BACKUP_ORDER = { failed: 0, never: 1, hand: 2, protected: 3 }

/**
 * How protected an app or folder is, as the Backup center says it: { schedule, count, added } →
 * 'failed', 'never', 'hand' or 'protected'. A folder taken off the list (added false) only keeps its backups.
 */
export function backupState(item) {
	if (item.added === false) return item.count ? 'hand' : 'never'
	if (item.schedule?.last_error) return 'failed'
	if (item.schedule) return 'protected'
	return item.count ? 'hand' : 'never'
}

/** The level of the dot next to a state. */
export function backupLevel(state) {
	return { failed: 'is-hot', never: 'is-warm', hand: 'is-warm', protected: 'is-ok' }[state] || ''
}

/** Sorts rows with a `state` and a `name`: failed, never saved, by hand, protected, then by name. */
export function byBackupState(a, b) {
	return BACKUP_ORDER[a.state] - BACKUP_ORDER[b.state] || String(a.name).localeCompare(String(b.name))
}

/** The folders of folder-backups.json as rows: the folder's own name, its path, its state and whether it is there. */
export function folderRows(folders) {
	return (Array.isArray(folders) ? folders : []).filter((folder) => folder && folder.path).map((folder) => {
		const count = (folder.backups || []).length
		return {
			key: folder.job || folder.path,
			name: folder.path.split('/').filter(Boolean).pop() || folder.path,
			path: folder.path,
			added: folder.added,
			missing: folder.present === false,
			state: backupState({ schedule: folder.schedule, count, added: folder.added }),
		}
	}).sort(byBackupState)
}

/** activity.log as events, newest first, at most `limit`: { time, action, result, app, detail }. */
export function parseActivity(text, limit = 8) {
	if (typeof text !== 'string') return []
	return text.split('\n').filter(Boolean).map((line) => {
		const [time, action, result, app, detail] = line.split('\t')
		return { time, action, result, app: app || '', detail: detail || '' }
	}).reverse().slice(0, limit)
}
