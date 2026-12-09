// The translations kept complete by hand (Italian and Simplified Chinese), run with Node: pnpm test:ui
// The other languages come from CasaOS and fall back to English for Atrio's own phrases: their count is
// printed, not checked.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const dir = new URL('../../src/assets/lang/', import.meta.url)
const read = name => JSON.parse(readFileSync(new URL(name, dir), 'utf8'))
const en = read('en_US.json')
const kept = ['it_IT.json', 'zh_CN.json']
const placeholders = text => (String(text).match(/\{[A-Za-z0-9_]+\}/g) || []).sort()

for (const name of kept) {
	const lang = read(name)

	test(`${name} has every English phrase`, () => {
		const missing = Object.keys(en).filter(key => !(key in lang))
		assert.deepEqual(missing, [], `${missing.length} phrases missing in ${name}`)
	})

	test(`${name} has no phrase English does not have`, () => {
		assert.deepEqual(Object.keys(lang).filter(key => !(key in en)), [])
	})

	test(`${name} leaves no phrase empty that English fills`, () => {
		assert.deepEqual(Object.keys(lang).filter(key => String(en[key] ?? '').trim()
			&& (typeof lang[key] !== 'string' || !lang[key].trim())), [])
	})

	test(`${name} keeps the placeholders of each phrase`, () => {
		const wrong = Object.keys(en).filter(key => key in lang
			&& placeholders(en[key]).join() !== placeholders(lang[key]).join())
		assert.deepEqual(wrong, [])
	})
}

test('the other languages: phrases still in English', t => {
	const others = readdirSync(dir).filter(name => name.endsWith('.json') && name !== 'en_US.json' && !kept.includes(name))
	for (const name of others) {
		const lang = read(name)
		t.diagnostic(`${name}: ${Object.keys(en).filter(key => !(key in lang)).length} of ${Object.keys(en).length} in English`)
	}
})
