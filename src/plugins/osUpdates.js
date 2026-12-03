// The operating system's updates, as atrio-alerts reads them from apt every hour (os-updates.json):
// Atrio only shows them and never installs anything. Pure functions, tested with Node (pnpm test:ui).

/** What to run on the server to update by hand: the lists first, then the packages. */
export const UPDATE_COMMAND = 'sudo apt update && sudo apt upgrade'
// Package lists older than this may hide newer updates
export const STALE_DAYS = 7

function count(value) {
	const n = Number(value)
	return Number.isInteger(n) && n >= 0 ? n : 0
}

function epoch(value) {
	const n = Number(value)
	return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n > 0 ? n : null
}

function names(value) {
	return typeof value === 'string' && value ? value.split(',').filter(Boolean) : []
}

/** Whole days from a time in seconds to now (in milliseconds), never below 0; null without a time. */
export function daysSince(seconds, now = Date.now()) {
	return seconds === null ? null : Math.max(0, Math.floor((now / 1000 - seconds) / 86400))
}

/**
 * os-updates.json as the panel shows it; null when there is no such file or it cannot be read
 * (an older service on the server).
 */
export function parseOsUpdates(text, now = Date.now()) {
	let data
	try {
		data = JSON.parse(text)
	}
	catch (e) {
		return null
	}
	if (!data || typeof data !== 'object') return null
	const reboot = data.reboot === true
	const rebootPkgs = names(data.reboot_pkgs)
	if (data.supported !== true) return { supported: false, reboot, rebootPkgs }
	const lists = epoch(data.lists)
	const listsAge = daysSince(lists, now)
	const security = count(data.security)
	const autoLists = !!data.auto_lists && data.auto_lists !== '0'
	return {
		supported: true,
		upgradable: count(data.upgradable),
		security,
		securityPkgs: names(data.security_pkgs),
		securityDays: security ? daysSince(epoch(data.security_since), now) : null,
		listsAge,
		// Lists nobody refreshes: the numbers may be behind
		stale: listsAge !== null && listsAge >= STALE_DAYS,
		autoLists,
		autoUpgrade: !!data.auto_upgrade && data.auto_upgrade !== '0',
		reboot,
		rebootPkgs,
	}
}

/** ok, warm (updates or a restart waiting) or hot (security updates waiting a week). */
export function osUpdatesLevel(info) {
	if (!info) return ''
	if (info.supported && info.security && info.securityDays >= 7) return 'is-hot'
	if (info.reboot || (info.supported && (info.security || info.stale))) return 'is-warm'
	return 'is-ok'
}
