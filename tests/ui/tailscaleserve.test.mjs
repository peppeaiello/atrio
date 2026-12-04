import { test } from 'node:test'
import assert from 'node:assert/strict'
import { httpsReady, portChanged, serveHost, serveRows } from '../../src/plugins/tailscaleServe.js'

const status = { CertDomains: ['atrio-demo.tail0000.ts.net'], Self: { DNSName: 'atrio-demo.tail0000.ts.net.' } }

test('HTTPS is ready only with certificate domains', () => {
	assert.equal(httpsReady(status), true)
	assert.equal(httpsReady({ CertDomains: null }), false)
	assert.equal(httpsReady(null), false)
})

test('the host is the certificate name, or the tailnet name without its dot', () => {
	assert.equal(serveHost(status), 'atrio-demo.tail0000.ts.net')
	assert.equal(serveHost({ Self: { DNSName: 'box.tail1.ts.net.' } }), 'box.tail1.ts.net')
})

test('apps with a port are listed by title, with their address', () => {
	const grid = [
		{ name: 'memos', title: 'Memos', port: '5230' },
		{ name: 'immich', title: 'Immich', port: '2283' },
		{ name: 'files', title: 'Files', port: '' },
		{ name: 'vault', title: 'Vaultwarden', port: 8081, scheme: 'https' },
	]
	const serve = [{ app: 'vault', port: 8443, target: 'https+insecure://127.0.0.1:8081', active: true }]
	const rows = serveRows(grid, serve, 'atrio-demo.tail0000.ts.net')
	assert.deepEqual(rows.map((row) => row.name), ['immich', 'memos', 'vault'])
	assert.equal(rows[2].shared.url, 'https://atrio-demo.tail0000.ts.net:8443/')
	assert.equal(rows[2].scheme, 'https')
	assert.equal(rows[0].shared, null)
	assert.equal(rows[0].scheme, 'http')
})

test('a changed port is noticed', () => {
	const serve = [{ app: 'immich', port: 8443, target: 'http://127.0.0.1:2283', active: true }]
	assert.equal(portChanged({ name: 'immich', port: '2283' }, serve), false)
	assert.equal(portChanged({ name: 'immich', port: '2284' }, serve), true)
	assert.equal(portChanged({ name: 'memos', port: '5230' }, serve), false)
})
