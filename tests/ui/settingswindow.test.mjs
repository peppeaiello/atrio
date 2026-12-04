// The settings window (TopBar.vue) and its shortcuts in the command palette, run with Node: pnpm test:ui.
// Only the <script> of each component is taken: the imports are replaced by stubs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// What the browser gives: a phone or a wide screen, the tab's session storage, the focused element
let phone = false
const stored = new Map()
globalThis.window = { matchMedia: () => ({ matches: phone }) }
globalThis.sessionStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)) }
globalThis.document = { activeElement: null, querySelector: () => null }

function load(path) {
	const source = readFileSync(new URL(`../../src/components/${path}`, import.meta.url), 'utf8')
	const script = source.match(/<script>([\s\S]*?)<\/script>/)[1]
	// Every imported name, including `a as b`, becomes an empty stand-in
	const imported = [...script.matchAll(/^import\s+(?:\{([^}]*)\}|(\w+))\s+from.*$/gm)]
		.flatMap((match) => (match[1] ?? match[2]).split(',').map((word) => word.trim().split(/\s+as\s+/).pop()).filter(Boolean))
	const body = script.replace(/^import .*$/gm, '').replace('export default', 'return')
	return new Function(...imported, body)(...imported.map(() => () => {}))
}

function settings() {
	const component = load('TopBar.vue')
	const vm = { $t: (text) => text, $refs: {}, $messageBus() {}, $store: { commit() {} }, $nextTick: (run) => run?.() }
	for (const [key, method] of Object.entries(component.methods)) vm[key] = method.bind(vm)
	// The version check asks the server: not here
	vm.checkVersion = () => {}
	vm.settingsOpen = false
	vm.settingsCategory = ''
	vm.updateInfo = { need_update: false }
	for (const [key, get] of Object.entries(component.computed)) Object.defineProperty(vm, key, { get: get.bind(vm) })
	// The watcher runs by hand, as Vue would after each change
	vm.pick = (id) => {
		vm.chooseSettingsCategory(id)
		component.watch.settingsCategory.call(vm, id)
	}
	return { vm, component }
}

test('wide screens reopen on the last category seen; a category asked for wins', () => {
	phone = false
	stored.clear()
	const { vm } = settings()
	vm.openSettings({ type: 'click' })
	assert.equal(vm.settingsCategory, 'appearance')
	vm.pick('storage')
	vm.closeSettings(false)
	vm.openSettings()
	assert.equal(vm.settingsCategory, 'storage')
	vm.closeSettings(false)
	vm.openSettings('alerts')
	assert.equal(vm.settingsCategory, 'alerts')
	vm.closeSettings(false)
	vm.openSettings('not-a-category')
	assert.equal(vm.settingsCategory, 'storage')
})

test('phones start from the list; Escape inside a category goes back to the list, then closes', () => {
	phone = true
	stored.clear()
	const { vm } = settings()
	vm.openSettings()
	assert.equal(vm.settingsCategory, '')
	vm.pick('updates')
	vm.onSettingsKey({ key: 'Escape' })
	assert.equal(vm.settingsOpen, true)
	assert.equal(vm.settingsCategory, '')
	vm.onSettingsKey({ key: 'Escape' })
	assert.equal(vm.settingsOpen, false)
})

test('wide screens: Escape closes even with a category open', () => {
	phone = false
	const { vm } = settings()
	vm.openSettings('system')
	vm.onSettingsKey({ key: 'Escape' })
	assert.equal(vm.settingsOpen, false)
})

test('the title names the open category, and Updates has a dot when something waits', () => {
	const { vm } = settings()
	vm.settingsCategory = 'backup'
	assert.equal(vm.settingsCurrent.title, 'Backup')
	vm.settingsCategory = ''
	assert.equal(vm.settingsCurrent, null)
	assert.equal(vm.settingsAttention.updates, '')
	vm.updateInfo.need_update = true
	assert.equal(vm.settingsAttention.updates, 'A new version is available!')
})

test('the command palette opens the settings window on a given category', () => {
	const component = load('home/CommandPalette.vue')
	const sent = []
	const vm = { $t: (text) => text, apps: [], $EventBus: { $emit: (...args) => sent.push(args) } }
	const actions = component.computed.actions.call(vm)
	// The settings file is under Backup
	for (const [id, category] of [['appearance', 'appearance'], ['alerts', 'alerts'], ['file', 'backup'], ['updates', 'updates']]) {
		const action = actions.find((item) => item.id === `settings-${id}`)
		assert.ok(action, id)
		action.run()
		assert.deepEqual(sent.pop(), ['atrio:open-settings', category])
	}
})

test('every category has what it shows in the window, and every component there is a category', () => {
	const { component } = settings()
	const source = readFileSync(new URL('../../src/components/TopBar.vue', import.meta.url), 'utf8')
	const shown = new Set([...source.matchAll(/v-show="settingsCategory === '([a-z]+)'"/g)].map((match) => match[1]))
	const ids = component.data.call({ getInitLang: () => 'en_us', $store: { state: { user: {} } } }).settingsCategories.map((item) => item.id)
	assert.deepEqual([...shown].sort(), [...ids].sort())
})

test('the old name of a category still opens it: the settings file is under Backup', () => {
	phone = false
	stored.clear()
	stored.set('atrio:settings-category', 'file')
	const { vm } = settings()
	vm.openSettings()
	assert.equal(vm.settingsCategory, 'backup')
	vm.closeSettings(false)
	vm.openSettings('file')
	assert.equal(vm.settingsCategory, 'backup')
})
