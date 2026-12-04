// Apps in HTTPS through Tailscale Serve, for components/home/TailscalePanel.vue: which apps can be shared and
// at which address. The server (atrio-backup, action "tailscale", serve-on / serve-off) leaves Atrio's own
// entries in tailscale.json under "serve". No I/O here, so the tests run it with Node.

/** Whether HTTPS certificates are on in the tailnet: Tailscale then names the domain they are for. */
export function httpsReady(status) {
	return Array.isArray(status?.CertDomains) && status.CertDomains.length > 0
}

/** The name the certificates are for (homeserver.tail1234.ts.net), or the server's own tailnet name. */
export function serveHost(status) {
	return status?.CertDomains?.[0] || (status?.Self?.DNSName || '').replace(/\.$/, '')
}

/**
 * One row per app that has a port on the server, by title (never moved by a switch, which would put another
 * app under the pointer):
 * { name, title, icon, port, scheme, shared: { port, active, url } | null }.
 * `grid` is CasaOS's app grid with the titles already in the page's language.
 */
export function serveRows(grid = [], serve = [], host = '') {
	return grid
		.filter((app) => app.name && /^\d+$/.test(String(app.port || '')))
		.map((app) => {
			const entry = serve.find((item) => item.app === app.name)
			return {
				name: app.name,
				title: app.title || app.name,
				icon: app.icon,
				port: String(app.port),
				scheme: app.scheme === 'https' ? 'https' : 'http',
				shared: entry ? { port: entry.port, active: Boolean(entry.active), url: host ? `https://${host}:${entry.port}/` : '' } : null,
			}
		})
		.sort((a, b) => a.title.localeCompare(b.title))
}

/** The app's port changed since it was shared: the address still opens the old one. */
export function portChanged(row, serve = []) {
	const entry = serve.find((item) => item.app === row.name)
	return Boolean(entry && !String(entry.target || '').endsWith(`:${row.port}`))
}
