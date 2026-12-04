// The language the page declares (src/plugins/pageLang.js), run with Node: pnpm test:ui
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { pageLang } from '../../src/plugins/pageLang.js'

const available = ['en_us', 'it_it', 'zh_cn', 'zh_tw', 'pt_br', 'de_de']

test('the page says the language Atrio shows', () => {
	assert.equal(pageLang('en_us', available), 'en')
	assert.equal(pageLang('it_it', available), 'it')
	assert.equal(pageLang('de_de', available), 'de')
	assert.equal(pageLang('zh_cn', available), 'zh-CN')
	assert.equal(pageLang('zh_tw', available), 'zh-TW')
	assert.equal(pageLang('pt_br', available), 'pt-BR')
})

test('a language Atrio does not have is English, as its texts', () => {
	assert.equal(pageLang('xx_yy', available), 'en')
	assert.equal(pageLang(undefined, available), 'en')
})

test('main.js keeps <html lang> in step with the language', () => {
	const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8')
	assert.match(main, /document\.documentElement\.lang = pageLang\(/)
})
