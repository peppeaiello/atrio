// The App Store pins each app to one tag, and CasaOS calls any other tag an update, even an older one.
// An older image can refuse the data of a newer one, so Atrio checks the direction before offering or running it.

export function tagOf(image = '') {
	const ref = image.split('@')[0]
	const colon = ref.lastIndexOf(':')
	return colon > ref.lastIndexOf('/') ? ref.slice(colon + 1) : 'latest'
}

// A plain version: "2", "1.14.5", "v2.0.0-rc1", "10.10-alpine". Not "latest", and not a date such as
// "2023.10.0" or "20231015" (a first number of four digits or more), whose first number is a year.
const PLAIN_VERSION = /^v?(\d{1,3})(?:\.\d+)*(?:[-+_.][\w.+-]*)?$/

// Year.month with a leading zero: "24.04" (Ubuntu), "v25.01.1". No plain version writes "01".
const YEAR_MONTH = /^v?(?:1[5-9]|[23]\d)\.0[1-9](?!\d)/

/** The major number of a tag, or null when it cannot be told (latest, dates, names). */
export function majorOf(tag) {
	if (YEAR_MONTH.test(String(tag || ''))) return null
	const match = PLAIN_VERSION.exec(String(tag || ''))
	return match ? Number(match[1]) : null
}

/** True when moving from one tag to the other raises the major number; false when it cannot be told. */
export function isMajorJump(from, to) {
	const before = majorOf(from)
	const after = majorOf(to)
	return before !== null && after !== null && after > before
}

/**
 * Where to read what changed: from the project's source address (the image's
 * org.opencontainers.image.source label, read by the server), or '' when there is nothing reliable.
 * GitHub projects get their releases page, any other plain https address is the project page itself.
 */
export function releaseNotesUrl(source) {
	let url
	try {
		url = new URL(String(source || ''))
	}
	catch (e) {
		return ''
	}
	if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return ''
	const path = url.pathname.replace(/\.git$/, '').replace(/\/+$/, '')
	if (url.hostname === 'github.com') {
		const [owner, repo] = path.split('/').filter(Boolean)
		return owner && repo ? `https://github.com/${owner}/${repo}/releases` : ''
	}
	return path ? `https://${url.host}${path}` : ''
}

/** What to tell before an update from one tag to another: { major, from, to, url }. */
export function updateNotice(installedTag, nextTag, source) {
	return { major: isMajorJump(installedTag, nextTag), from: installedTag, to: nextTag, url: releaseNotesUrl(source) }
}

function versionParts(tag) {
	const match = /^v?(\d+(?:\.\d+)*)/.exec(tag)
	return match ? match[1].split('.').map(Number) : null
}

/** True when moving to the store's tag goes back, or when a tag like "latest" makes it impossible to tell. */
export function wouldGoBack(installed, store) {
	if (!store || installed === store) return false
	const store_ = versionParts(store)
	if (!store_) return false
	const installed_ = versionParts(installed)
	if (!installed_) return true
	for (let i = 0; i < Math.max(store_.length, installed_.length); i++) {
		const diff = (store_[i] || 0) - (installed_[i] || 0)
		if (diff) return diff < 0
	}
	return false
}

/** The first service of an app that the store's version would take back, or null. Pass `compose` if already loaded. */
export async function findDowngrade(openAPI, name, compose) {
	try {
		const { appStore, compose: api } = openAPI.appManagement
		const services = (compose || (await api.myComposeApp(name)).data.data.compose)?.services || {}
		const checks = await Promise.all(Object.entries(services).map(async ([service, { image }]) => {
			const store = await appStore.composeAppServiceStableTag(name, service).then((res) => res.data.data.tag, () => '')
			return { service, installed: tagOf(image), store }
		}))
		return checks.find((check) => wouldGoBack(check.installed, check.store)) || null
	}
	catch (e) {
		return null
	}
}
