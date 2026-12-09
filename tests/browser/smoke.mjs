// A check in a real browser, with fake data: the dashboard loads, every panel and window opens and closes
// with Esc and with its X, and nothing throws on the way. Run it with: pnpm test:browser
// It needs Playwright with its Chromium, taken from ATRIO_PLAYWRIGHT or ~/.cache/atrio-pw (a folder with
// node_modules/playwright), and is skipped without it, like the restic tests on the server.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

const where = process.env.ATRIO_PLAYWRIGHT || join(homedir(), '.cache/atrio-pw')
if (!existsSync(join(where, 'node_modules/playwright'))) {
	console.log(`browser check skipped: no Playwright in ${where}`)
	process.exit(0)
}
const { chromium } = createRequire(join(where, 'package.json'))('playwright')
const root = new URL('../..', import.meta.url).pathname
const port = Number(process.env.ATRIO_BROWSER_PORT || 8197)
const base = `http://127.0.0.1:${port}`

// The answers of the fake server: what is not here answers with empty data, as a server with nothing set up
const answers = {
	'GET /v1/users/status': { initialized: true, key: '' },
	'GET /v1/users/current': { id: 1, username: 'alex', role: 'admin', avatar: '', nickname: 'Alex' },
	'GET /v1/sys/version': { current_version: '0.4.15', need_update: false },
	'GET /v1/sys/hardware': { drive_model: 'Generic PC', arch: 'amd64' },
	'GET /v2/app_management/web/appgrid': [],
	'GET /v2/app_management/apps': [],
	'GET /v1/sys/utilization': {
		cpu: { percent: 6, num: 4, temperature: 41, power: { timestamp: '0', value: '0' }, model: 'intel' },
		mem: { total: 16e9, used: 5e9, available: 11e9, free: 9e9, usedPercent: 31 },
		net: [], sys_disk: { size: 500e9, used: 120e9, avail: 380e9, health: true }, sys_usb: [],
	},
	'GET /v1/container': { casaos_apps: [], local_apps: [] },
	'GET /v1/container/usage': [],
	'GET /v1/storage': [],
	'GET /v1/disks': { disks: [], avail: [] },
	'GET /v2/local_storage/merge': [],
}
// Files the panels read (history, activity, settings of the services) are not there yet, as on a new server
const missing = new Set(['GET /v1/file/content'])
// What a user never saved (wallpaper, widgets, Atrio's own settings) is an empty text on CasaOS
const saved = key => key.startsWith('GET /v1/users/current/custom/')
// and saving one answers with what was saved
const stored = key => key.startsWith('POST /v1/users/current/custom/')

// Panels opened the way the app opens them, with what shows them open
const panels = [
	'atrio:open-server', 'atrio:open-settings', 'atrio:open-activity', 'atrio:open-backup-center',
	'atrio:open-folder-backups', 'atrio:open-restore-all', 'atrio:open-disk-usage', 'atrio:open-hardware',
	'atrio:open-network', 'atrio:open-notifications', 'atrio:open-tailscale', 'atrio:open-palette',
]

// Windows opened with Buefy's modal from a component: each must close with its own X
const compose = { name: 'demo', services: { demo: { image: 'nginx:1.27' } }, 'x-casaos': { main: 'demo', tips: { before_install: { en_us: 'Hello' } } } }
const windows = [
	['Apps/TipEditorModal', { composeData: compose, name: 'demo' }],
	['Storage/MergeStorages', {}],
	['Storage/StorageManagerPanel', {}],
	['settings/PortPanel', { initPort: 80 }],
	['settings/UpdateModal', {}],
	['Apps/ExternalLinkPanel', {}],
]

const vite = spawn(join(root, 'node_modules/.bin/vite'), ['--mode', 'dev', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
	{ cwd: root, stdio: 'ignore', detached: true })
const stop = () => { try { process.kill(-vite.pid) } catch {} }
process.on('exit', stop)

let failed = 0
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'ok' : 'NOT OK'}  ${text}`) }

const browser = await chromium.launch()
try {
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
	await context.addInitScript(() => {
		// Not on Chrome's error page, shown while Vite is still starting
		if (window !== window.top || location.protocol !== 'http:') return
		localStorage.setItem('access_token', 'fake')
		localStorage.setItem('refresh_token', 'fake')
		localStorage.setItem('version', '0.4.15')
		localStorage.setItem('user', JSON.stringify({ id: 1, username: 'alex', role: 'admin' }))
	})
	await context.route(/\/v[123]\//, route => {
		const request = route.request()
		const key = `${request.method()} ${new URL(request.url()).pathname}`
		if (process.env.ATRIO_BROWSER_LOG) console.log('  api', key, key in answers ? '' : '(empty)')
		// The events of the message bus come as a bare list, without CasaOS's usual envelope
		if (key === 'GET /v2/users/events') return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
		if (missing.has(key)) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: 404, message: 'no such file or directory' }) })
		route.fulfill({ status: 200, contentType: 'application/json',
			body: JSON.stringify({ success: 200, message: 'ok', data: key in answers ? answers[key] : saved(key) ? '' : stored(key) ? request.postDataJSON() : {} }) })
	})
	const page = await context.newPage()
	const thrown = []
	page.on('pageerror', error => thrown.push(`${error.message} (${(error.stack || '').split('\n').find(l => l.includes('/src/')) || 'no stack'})`.replace(/\s+/g, ' ')))

	let loaded = false
	for (let i = 0; i < 40 && !loaded; i++) {
		try {
			await page.goto(`${base}/#/`, { waitUntil: 'networkidle', timeout: 60000 })
			loaded = true
		} catch { await page.waitForTimeout(1500) }
	}
	say(loaded, 'the dashboard loads')
	if (!loaded) throw new Error('Vite did not start')
	await page.waitForTimeout(2500)
	if (process.env.ATRIO_BROWSER_LOG) for (const f of page.frames()) console.log('  frame', f.url().slice(0, 120))
	say(thrown.length === 0, `nothing throws while the dashboard loads${thrown.length ? ':\n    ' + [...new Set(thrown)].join('\n    ') : ''}`)

	// A component that is gone still has $t (vue-i18n takes away its own one): text made after an await
	say(await page.evaluate(async () => {
		const g = document.querySelector('#app').__vue_app__.config.globalProperties
		let probe
		const modal = g.$buefy.modal.open({ component: { mounted() { probe = this }, render: () => null } })
		await new Promise(resolve => setTimeout(resolve, 300))
		modal.close()
		await new Promise(resolve => setTimeout(resolve, 600))
		return typeof probe?.$t === 'function' && probe.$t('Cancel') === 'Cancel'
	}),
		'$t is there for every component, also after it closes')

	const open = () => page.evaluate(() => document.querySelectorAll('.modal.is-active, .atrio-palette, [role=dialog]:not([hidden])').length)
	const emit = event => page.evaluate(name => {
		document.querySelector('#app').__vue_app__.config.globalProperties.$EventBus.$emit(name)
	}, event)

	for (const event of panels) {
		const before = thrown.length
		await emit(event)
		await page.waitForTimeout(900)
		const shown = await open()
		await page.keyboard.press('Escape')
		await page.waitForTimeout(600)
		const left = await open()
		// Some panels close on Esc one layer at a time: a second Esc must leave nothing open
		if (left) { await page.keyboard.press('Escape'); await page.waitForTimeout(600) }
		const after = await open()
		say(shown > 0 && after === 0 && thrown.length === before,
			`${event}: opens${shown ? '' : ' (NOT)'}, closes with Esc${after ? ' (NOT)' : ''}` +
			(thrown.length > before ? `, threw: ${thrown[before]}` : ''))

		await emit(event)
		await page.waitForTimeout(900)
		const x = page.locator('.modal.is-active .close-button, .modal.is-active [aria-label="Close"], .modal.is-active button.delete').first()
		if (await x.count()) {
			await x.click()
			await page.waitForTimeout(600)
			say(await open() === 0, `${event}: closes with its X`)
		}
		while (await open()) { await page.keyboard.press('Escape'); await page.waitForTimeout(400) }
	}

	for (const [path, props] of windows) {
		const before = thrown.length
		const result = await page.evaluate(async ({ path, props }) => {
			const g = document.querySelector('#app').__vue_app__.config.globalProperties
			const component = (await import(`/src/components/${path}.vue`)).default
			let closed = false
			const modal = g.$buefy.modal.open({ component, hasModalCard: true, props, events: { close: () => { closed = true } } })
			await new Promise(resolve => setTimeout(resolve, 1200))
			const shown = Boolean(document.querySelector('.modal.is-active .modal-card, .modal.is-active .modal-content'))
			const x = document.querySelector('.modal.is-active .close-button, .modal.is-active [aria-label="Close"], .modal.is-active button.delete')
			if (x) x.click()
			await new Promise(resolve => setTimeout(resolve, 500))
			const gone = !document.querySelector('.modal.is-active')
			modal.close()
			await new Promise(resolve => setTimeout(resolve, 400))
			return { shown, x: Boolean(x), closed: closed || gone }
		}, { path, props })
		say(result.shown && result.x && result.closed && thrown.length === before,
			`${path}: opens${result.shown ? '' : ' (NOT)'}, closes with its X${result.x ? (result.closed ? '' : ' (NOT)') : ' (no X found)'}` +
			(thrown.length > before ? `, threw: ${thrown[before]}` : ''))
	}
} finally {
	await browser.close()
	stop()
}
console.log(failed ? `${failed} failed` : 'All browser checks passed')
process.exit(failed ? 1 : 0)
