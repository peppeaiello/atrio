// The "What's new" window (components/home/WhatsNew.vue):
//   after an update, once for each CasaOS account, the notes of every version since the one it last saw;
//   from Settings → Updates, before updating, the notes of the newer releases on GitHub;
//   from the settings and the command palette, any time, the notes of this version and the ones before.
// The version last seen is kept with the account on the server (CasaOS custom storage), so that a
// new browser does not show it again. The notes of this build come from CHANGELOG.md (vite.config.mjs).
import { reactive } from 'vue'
import api from '@/service/api.js'
import { CURRENT, release, releaseNotes } from '@/plugins/atrioRelease'
import { UNRELEASED, sectionsBetween } from '@/plugins/changelog'

/* global __ATRIO_CHANGELOG__ */
// The newest sections of CHANGELOG.md; a development build has "Unreleased" on top
export const NOTES = __ATRIO_CHANGELOG__
const KEY = 'atrio_whats_new'
// Kept in the browser by 0.1.32 for its Ko-fi note: the version seen before this window existed
const LEGACY_SEEN = 'atrio:last-version'
const LEGACY_ASKED = 'atrio:support-asked'

// mode: 'update' (after an update), 'current' (opened by hand), 'upcoming' (before an update)
export const whatsNew = reactive({ open: false, mode: '', from: '', to: '', sections: [], loading: false, error: false, supportNote: false })

function show(mode, fields) {
	Object.assign(whatsNew, { mode, from: '', to: CURRENT, sections: [], loading: false, error: false, supportNote: false }, fields, { open: true })
}

/** The notes of this version and the ones before it, as far back as the build keeps them. */
export function openCurrentNotes() {
	const to = NOTES[0]?.version === UNRELEASED ? UNRELEASED : CURRENT
	show('current', { sections: sectionsBetween(NOTES, '', to) })
}

/** The notes of the releases between this version and the latest one, from GitHub. */
export async function openUpcomingNotes() {
	const to = release.latest
	show('upcoming', { to, loading: true })
	try {
		const sections = await releaseNotes(to)
		if (whatsNew.mode === 'upcoming' && whatsNew.to === to) whatsNew.sections = sections
	}
	catch (e) {
		if (whatsNew.mode === 'upcoming' && whatsNew.to === to) whatsNew.error = true
	}
	finally {
		if (whatsNew.mode === 'upcoming' && whatsNew.to === to) whatsNew.loading = false
	}
}

export function closeWhatsNew() {
	whatsNew.open = false
}

function legacySeen() {
	try {
		return localStorage.getItem(LEGACY_SEEN) || ''
	}
	catch (e) {
		return ''
	}
}

function forgetLegacy() {
	try {
		localStorage.removeItem(LEGACY_SEEN)
		localStorage.removeItem(LEGACY_ASKED)
	}
	catch (e) {
		// Nothing was kept
	}
}

/**
 * After an update, the first time this account opens Atrio: the notes since the version it saw last.
 * On a first install the version is only written down.
 */
export async function maybeShowWhatsNew() {
	if (import.meta.env.DEV) return
	let saved
	try {
		const res = await api.users.getCustomStorage(KEY)
		// Asked again on the next page load, rather than shown when it is not known
		if (res.data.success !== 200) return
		saved = res.data.data && typeof res.data.data === 'object' ? res.data.data : {}
	}
	catch (e) {
		return
	}
	const previous = typeof saved.seen === 'string' && saved.seen ? saved.seen : legacySeen()
	if (previous === CURRENT) return
	const sections = previous ? sectionsBetween(NOTES, previous, CURRENT) : []
	// The line about Ko-fi comes with the first notes this account sees, and only then
	const supportNote = sections.length > 0 && !saved.supportNoted
	try {
		const res = await api.users.setCustomStorage(KEY, { seen: CURRENT, supportNoted: Boolean(saved.supportNoted || supportNote) })
		// Not written: shown on the next page load instead of on every one
		if (res.data.success !== 200) return
	}
	catch (e) {
		return
	}
	forgetLegacy()
	if (sections.length) show('update', { from: previous, sections, supportNote })
}
