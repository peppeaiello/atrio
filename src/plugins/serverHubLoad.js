// Reads what the Server app shows (plugins/serverHub.js) from the files the services on the server write.
// Every file may be missing (an older service, or one not installed): its card then only says what it is.
import api from '@/service/api.js'
import { isMissingFile } from '@/plugins/activity'
import { backupsInstalled, loadFolderIndex, loadOverview } from '@/plugins/appBackup'
import { parseOsUpdates } from '@/plugins/osUpdates'
import { parseUps } from '@/plugins/ups'
import { activityCard, backupsCard, foldersCard, hardwareCard, hubSummary, latestError, parseActivity, updatesCard } from '@/plugins/serverHub'
import { loadActivitySeen } from '@/plugins/activitySeen'

const STATE = '/var/lib/casaos/atrio'

async function read(path) {
	try {
		const res = await api.file.getContent(path)
		return res.data.success === 200 ? String(res.data.data ?? '') : null
	}
	catch (e) {
		return null
	}
}

// activity.log: '' when there is none yet, null when it could not be read
async function readActivity() {
	try {
		const res = await api.file.getContent(`${STATE}/activity.log`)
		return res.data.success === 200 ? String(res.data.data ?? '') : ''
	}
	catch (e) {
		return isMissingFile(e) ? '' : null
	}
}

function parse(text) {
	try {
		return JSON.parse(text)
	}
	catch (e) {
		return null
	}
}

/**
 * The cards of the Server app and their summary, and what its pages list (`raw`). In `raw` null means
 * the file is missing or could not be read, which the pages say; `installed` is false without atrio-backup.
 */
export async function loadHub() {
	const [disks, updates, ups, activity, overview, folders, installed, seen] = await Promise.all([
		read(`${STATE}/disks.json`), read(`${STATE}/os-updates.json`), read(`${STATE}/ups.json`), readActivity(),
		loadOverview(), loadFolderIndex(), backupsInstalled(), loadActivitySeen(),
	])
	const diskList = parse(disks)?.disks
	const upsInfo = ups ? parseUps(ups) : null
	const updatesInfo = updates ? parseOsUpdates(updates) : null
	const cards = [
		hardwareCard(diskList, upsInfo),
		updatesCard(updatesInfo),
		backupsCard(overview, folders),
		foldersCard(folders),
		activityCard(activity, Date.now(), seen),
	]
	const raw = {
		disks: Array.isArray(diskList) ? diskList : null,
		ups: upsInfo,
		updates: updatesInfo,
		activity: activity === null ? null : parseActivity(activity, 40),
		// The latest error, to mark the errors as seen up to it
		latestError: latestError(activity),
		apps: Array.isArray(overview?.apps) ? overview.apps : null,
		folders: Array.isArray(folders?.folders) ? folders.folders : null,
		connected: overview?.connected !== false && folders?.connected !== false,
		installed,
	}
	return { cards, raw, ...hubSummary(cards) }
}
