// The reasons the push alerts give in Italian (scripts/atrio-alerts, reason), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const it = JSON.parse(read('src/assets/lang/it_IT.json'))
const backup = read('scripts/atrio-backup')
const block = read('scripts/atrio-alerts').match(/^reason\(\) \{\n([\s\S]*?)^\}/m)[1]
const reasons = [...block.matchAll(/^\t\t"((?:[^"\\]|\\.)*)"\) echo "((?:[^"\\]|\\.)*)" ;;$/gm)]
	.map(match => match.slice(1).map(text => text.replace(/\\(.)/g, '$1')))

test('they are the ones the web UI shows', () => {
	assert.ok(reasons.length > 30)
	for (const [english, italian] of reasons) assert.equal(italian, it[english], english)
})

test('each one is still a message of atrio-backup', () => {
	assert.deepEqual(reasons.map(([english]) => english).filter(english => !backup.includes(`"${english}"`)), [])
	assert.match(backup, /fail "A new major version is out \(\$jump\): /)
})
