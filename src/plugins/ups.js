// A UPS watched by NUT, as atrio-alerts reads it every 5 minutes with upsc (ups.json). Atrio never
// installs NUT and never shuts the machine down: upsmon does that, when it is set up to.
// Pure functions, tested with Node (pnpm test:ui).

export const NUT_HOME = 'https://networkupstools.org/'
// How upsmon is set up to shut the machine down when the battery runs out
export const UPSMON_DOCS = 'https://networkupstools.org/docs/man/upsmon.html'

const STATES = ['online', 'battery', 'low', 'unknown']
const NUT = ['ok', 'none', 'unreachable', 'missing']
const SHUTDOWN = ['yes', 'no', 'unknown']

function number(value) {
	if (value === '' || value === null || value === undefined) return null
	const n = Number(value)
	return Number.isFinite(n) && n >= 0 ? n : null
}

/** ups.json as the panel shows it; null when there is no such file (an older service). */
export function parseUps(text) {
	let data
	try {
		data = JSON.parse(text)
	}
	catch (e) {
		return null
	}
	if (!data || typeof data !== 'object' || !NUT.includes(data.nut)) return null
	const upses = (Array.isArray(data.upses) ? data.upses : []).filter((ups) => ups && ups.name).map((ups) => {
		const charge = number(ups.charge)
		return {
			name: String(ups.name),
			state: STATES.includes(ups.state) ? ups.state : 'unknown',
			status: String(ups.status || ''),
			charge: charge === null ? null : Math.min(100, charge),
			runtime: number(ups.runtime),
			load: number(ups.load),
			model: String(ups.model || ''),
			mfr: String(ups.mfr || ''),
		}
	})
	return { nut: data.nut, shutdown: SHUTDOWN.includes(data.shutdown) ? data.shutdown : 'unknown', upses }
}

/** The dot and pill of a UPS: on mains is fine, on battery a warning, a low battery a danger. */
export function upsLevel(ups) {
	return { online: 'is-ok', battery: 'is-warm', low: 'is-hot' }[ups?.state] || ''
}

/** The name shown for a UPS: maker and model when NUT knows them, its NUT name otherwise. */
export function upsTitle(ups) {
	const model = ups.model && ups.mfr && !ups.model.toLowerCase().startsWith(ups.mfr.toLowerCase()) ? `${ups.mfr} ${ups.model}` : ups.model
	return model || ups.name
}

/** Runtime in seconds as { hours, minutes }, rounded down to the minute; null when unknown. */
export function runtimeParts(seconds) {
	if (seconds === null || seconds === undefined) return null
	const minutes = Math.floor(seconds / 60)
	return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}
