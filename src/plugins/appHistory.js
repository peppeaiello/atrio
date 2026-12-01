// One app's CPU and memory from history-apps.tsv (atrio-alerts, one sample every 5 minutes):
// "time app cpu% memoryMiB received/s sent/s". No imports, so that Node can test it.

/**
 * { times, cpu: [% of one core | null], memory: [MiB | null] } over the last `seconds`. The times are those of
 * every sample, so a stopped app leaves a gap up to now. Empty when the app is in none of them.
 */
export function appSeries(text, app, now = Date.now() / 1000, seconds = 86400) {
	const samples = new Map()
	let seen = false
	for (const line of text.split('\n')) {
		const [time, name, cpu, memory] = line.split('\t')
		const at = Number(time)
		if (!at || at < now - seconds) continue
		if (!samples.has(at)) samples.set(at, null)
		if (name === app) {
			samples.set(at, { cpu: Number(cpu) || 0, memory: Number(memory) || 0 })
			seen = true
		}
	}
	const series = { times: [], cpu: [], memory: [] }
	if (!seen) return series
	const add = (time, value) => {
		series.times.push(time)
		series.cpu.push(value ? value.cpu : null)
		series.memory.push(value ? value.memory : null)
	}
	let previous = 0
	for (const time of [...samples.keys()].sort((a, b) => a - b)) {
		// The server was off: the lines do not bridge the gap
		if (previous && time - previous > 900) add(previous + 300, null)
		add(time, samples.get(time))
		previous = time
	}
	return series
}
