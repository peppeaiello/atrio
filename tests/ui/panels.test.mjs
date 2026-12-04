// The methods of the Restore all apps and What fills the disk panels, run with Node: pnpm test:ui.
// Only their <script> is taken: the imports are replaced by what each test passes in.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as restoreAll from '../../src/plugins/restoreAll.js'

function panel(name, stubs) {
	const source = readFileSync(new URL(`../../src/components/home/${name}.vue`, import.meta.url), 'utf8')
	const script = source.match(/<script>([\s\S]*?)<\/script>/)[1]
	const imported = [...script.matchAll(/^import\s+(?:\{([^}]*)\}|(\w+))\s+from.*$/gm)]
		.flatMap((match) => (match[1] ?? match[2]).split(',').map((word) => word.trim()).filter(Boolean))
	const body = script.replace(/^import .*$/gm, '').replace('export default', 'return')
	const component = new Function(...imported, body)(...imported.map((word) => stubs[word]))
	// A plain stand-in for the instance: data, methods and computed values read on demand
	const vm = { ...component.data(), $t: (text) => text }
	for (const [key, method] of Object.entries(component.methods)) vm[key] = method?.bind(vm)
	for (const [key, get] of Object.entries(component.computed)) Object.defineProperty(vm, key, { get: get.bind(vm) })
	return vm
}

const app = (name, installed) => ({ app: name, id: '20261201-030000', installed, key: 'ok' })

test('a restore followed after reopening the page keeps its result on screen when it ends', async () => {
	let job = { state: 'running', started: 'a', current: 1, total: 1, items: [{ app: 'web', state: 'running' }] }
	let status = { state: 'running' }
	const vm = panel('RestoreAll', { ...restoreAll, backupRun: { app: '', action: '' }, loadStatus: async () => status, loadRestoreAll: async () => job })
	await vm.poll()
	assert.equal(vm.restoring, true)
	job = { ...job, state: 'done', items: [{ app: 'web', state: 'ok' }] }
	status = { state: 'done' }
	await vm.poll()
	assert.equal(vm.restoring, false)
	assert.equal(vm.showResult, true)
})

test('apps restored since they were ticked are not left ticked, to be replaced again', () => {
	const vm = panel('RestoreAll', { ...restoreAll, backupRun: { app: '', action: '' } })
	vm.applyList({ dest: '/b', apps: [app('web', false), app('blog', false), app('wiki', true), app('gone', false)] })
	vm.chosen = ['web', 'blog', 'wiki', 'gone']
	// web was restored; wiki was ticked on purpose while installed; gone has no backups any more
	vm.applyList({ dest: '/b', apps: [app('web', true), app('blog', false), app('wiki', true)] })
	assert.deepEqual(vm.chosen, ['blog', 'wiki'])
})

test('a cleanup that failed still says why after the disks are read again', async () => {
	let asked
	const vm = panel('DiskUsagePanel', {
		backupRun: { app: '' },
		scanDiskUsage: async () => ({ disks: [] }),
		isScanning: () => false,
		nextFollow: () => null,
		START_POLLS: 5,
	})
	vm.$buefy = { dialog: { confirm: (options) => { asked = options } }, toast: { open() {} } }
	vm.confirm({ title: 't', work: async () => { throw new Error('This app has no logs to clear') } })
	await asked.onConfirm()
	assert.equal(vm.error, 'This app has no logs to clear')
})
