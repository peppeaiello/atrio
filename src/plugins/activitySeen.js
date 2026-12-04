// "Mark as seen" for the errors in Activity: the time of the latest error the user has seen, kept for their
// CasaOS account (custom storage, as plugins/whatsNew.js does), so it holds on every browser. Errors up to
// that time stay in the list but no longer count as something to look at (plugins/serverHub.js).
import api from '@/service/api.js'

const KEY = 'atrio_activity_seen'

/** The time saved, '' when there is none or it cannot be read. */
export async function loadActivitySeen() {
	try {
		const res = await api.users.getCustomStorage(KEY)
		const seen = res.data.success === 200 ? res.data.data?.seen : ''
		return typeof seen === 'string' ? seen : ''
	}
	catch (e) {
		return ''
	}
}

/** Saves `time` (an activity.log time); true when it was written. */
export async function saveActivitySeen(time) {
	try {
		const res = await api.users.setCustomStorage(KEY, { seen: time })
		return res.data.success === 200
	}
	catch (e) {
		return false
	}
}
