// The notes of the "What's new" window (src/plugins/changelog.js), run with Node:
//   pnpm test:ui        or        node --test tests/ui
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isNewer, parseBlocks, parseChangelog, releaseSections, renderInline, sectionsBetween, stripReleaseFooter } from '../../src/plugins/changelog.js'

const CHANGELOG = `# Changelog

What changes in each Atrio release.

## Unreleased

**Changed**

- Something not released yet.

## 0.1.33 — 2026-12-01

**New**

- **What's new**: a window with what changed, after an update. It is opened once
  for each account, with \`code\` and a [link](https://example.com/a?b=1&c=2).
- Second item.

**Fixed**

- A fix.

## 0.1.32 — 2026-11-27

0.1.31 was withdrawn: this release has its changes.

**Updating**

Run the install command once more:

\`\`\`
curl -fsSL https://example.com/install.sh | sudo bash
## not a heading
\`\`\`

## 0.1.31 — 2026-11-26

## 0.1.30 — 2026-11-25

**Fixed**

- Older.
`

test('reads the versions, newest first, without empty ones or Unreleased', () => {
	const sections = parseChangelog(CHANGELOG)
	assert.deepEqual(sections.map((s) => s.version), ['0.1.33', '0.1.32', '0.1.30'])
	assert.equal(sections[0].date, '2026-12-01')
})

test('keeps Unreleased on top in a development build, and the limit', () => {
	const sections = parseChangelog(CHANGELOG, { unreleased: true, limit: 2 })
	assert.deepEqual(sections.map((s) => s.version), ['Unreleased', '0.1.33'])
})

test('groups, wrapped items, paragraphs and code blocks', () => {
	const [latest, previous] = parseChangelog(CHANGELOG)
	assert.deepEqual(latest.blocks.map((b) => b.title), ['New', 'Fixed'])
	assert.equal(latest.blocks[0].items.length, 2)
	assert.equal(latest.blocks[0].items[0], "**What's new**: a window with what changed, after an update. It is opened once for each account, with `code` and a [link](https://example.com/a?b=1&c=2).")
	assert.deepEqual(previous.blocks.map((b) => b.type), ['text', 'group', 'text', 'code'])
	assert.equal(previous.blocks[1].title, 'Updating')
	assert.equal(previous.blocks[3].text, 'curl -fsSL https://example.com/install.sh | sudo bash\n## not a heading')
})

test('a list after a paragraph starts a new group', () => {
	const blocks = parseBlocks('Some text\n\n- item one\n- item two')
	assert.deepEqual(blocks, [{ type: 'text', text: 'Some text' }, { type: 'group', title: '', items: ['item one', 'item two'] }])
})

test('the versions between two versions', () => {
	const sections = parseChangelog(CHANGELOG, { unreleased: true })
	assert.deepEqual(sectionsBetween(sections, '0.1.30', '0.1.33').map((s) => s.version), ['0.1.33', '0.1.32'])
	assert.deepEqual(sectionsBetween(sections, '0.1.32', '0.1.32'), [])
	assert.deepEqual(sectionsBetween(sections, '', 'Unreleased').map((s) => s.version), ['Unreleased', '0.1.33', '0.1.32', '0.1.30'])
	// After a downgrade there is nothing new
	assert.deepEqual(sectionsBetween(sections, '0.1.40', '0.1.33'), [])
})

test('compares versions', () => {
	assert.equal(isNewer('0.1.10', '0.1.9'), true)
	assert.equal(isNewer('v1.0.0', '1.0.0-rc.2'), true)
	assert.equal(isNewer('1.0.0-rc.2', '1.0.0-rc.10'), false)
	assert.equal(isNewer('Unreleased', '9.9.9'), true)
	assert.equal(isNewer('9.9.9', 'Unreleased'), false)
})

test('the real CHANGELOG.md has its latest released versions', () => {
	const text = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8')
	const sections = parseChangelog(text)
	const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
	assert.equal(sections.length, 10)
	assert.ok(sections.some((s) => s.version === version), `no section for ${version}`)
	for (const section of sections) {
		assert.match(section.version, /^\d+\.\d+\.\d+/)
		assert.ok(section.blocks.length)
	}
})

const FOOTER = '\n\n---\nAtrio is free and open source. If it saves you time, you can support its development on [Ko-fi](https://ko-fi.com/peppeaiello). Bug reports and stars are just as welcome.\n\n**Full changelog**: https://github.com/peppeaiello/atrio/compare/v0.1.31...v0.1.32\n'

test('strips the note that every GitHub release ends with', () => {
	assert.equal(stripReleaseFooter(`**New**\r\n\r\n- One${FOOTER}`), '**New**\n\n- One')
	// Only a footer: nothing is left
	assert.equal(stripReleaseFooter(FOOTER), '')
	// A rule that is not the footer stays
	assert.equal(stripReleaseFooter('a\n---\nb'), 'a\n---\nb')
})

test('the sections of GitHub releases between two versions', () => {
	const releases = [
		{ tag_name: 'v0.1.35', body: '- Draft', draft: true },
		{ tag_name: 'v0.1.34', body: `**New**\n\n- Newest${FOOTER}`, published_at: '2026-12-05T10:00:00Z' },
		{ tag_name: 'v0.1.34-rc.1', body: '- Pre', prerelease: true },
		{ tag_name: 'v0.1.33', body: `**Fixed**\n\n- Middle${FOOTER}`, published_at: '2026-12-01T10:00:00Z' },
		{ tag_name: 'v0.1.32', body: '- Installed already' },
		{ tag_name: 7, body: null },
	]
	const sections = releaseSections(releases, '0.1.32', 'v0.1.34')
	assert.deepEqual(sections, [
		{ version: '0.1.34', date: '2026-12-05', blocks: [{ type: 'group', title: 'New', items: ['Newest'] }] },
		{ version: '0.1.33', date: '2026-12-01', blocks: [{ type: 'group', title: 'Fixed', items: ['Middle'] }] },
	])
	assert.deepEqual(releaseSections({ message: 'rate limited' }, '0.1.32', '0.1.34'), [])
})

test('renders bold, code and links', () => {
	assert.equal(
		renderInline('**Bold** with `a <b>` and [docs](https://example.com/x?a=1&b=2)'),
		'<strong>Bold</strong> with <code>a &lt;b&gt;</code> and <a href="https://example.com/x?a=1&amp;b=2" rel="noopener noreferrer" target="_blank">docs</a>',
	)
	assert.equal(
		renderInline('see https://ntfy.sh.'),
		'see <a href="https://ntfy.sh" rel="noopener noreferrer" target="_blank">https://ntfy.sh</a>.',
	)
	assert.equal(renderInline('`**not bold**`'), '<code>**not bold**</code>')
})

test('never lets HTML through', () => {
	const evil = [
		'<img src=x onerror=alert(1)>',
		'<script>alert(1)</script>',
		'[click](javascript:alert(1))',
		'[click](https://example.com/" onmouseover="alert(1))',
		'[x](https://a.com/"><script>alert(1)</script>)',
		'**<svg onload=alert(1)>**',
		'`</code><script>alert(1)</script>`',
		'\u00000\u0000 [a](https://a.com)',
		'https://example.com/"onmouseover="alert(1)',
	]
	for (const text of evil) {
		const html = renderInline(text)
		// Only the tags renderInline makes, and no attribute it did not write
		const tags = html.match(/<[^>]*>/g) || []
		for (const tag of tags) {
			assert.match(tag, /^<(\/?(strong|code|a)|a href="https?:\/\/[^"\s]*" rel="noopener noreferrer" target="_blank")>$/, `${text} -> ${html}`)
		}
		assert.doesNotMatch(html, /href="javascript|<script|<img|<svg|\u0000/i, `${text} -> ${html}`)
	}
})
