// What changed in each version, for the "What's new" window: CHANGELOG.md read at build time
// (vite.config.mjs) and the text of the GitHub releases read before an update. Plain functions on
// text, with no Vue, so that tests/ui can run them in Node.
//
// A section is { version, date, blocks }, newest first. Blocks are
//   { type: 'group', title, items: [text] }   "**New**" and the list under it
//   { type: 'text', text }                    a paragraph
//   { type: 'code', text }                    a ``` block
// Texts keep their markdown; renderInline turns them into safe HTML.

export const UNRELEASED = 'Unreleased'
// Once a group heading such as "**Fixed**" alone on a line
const GROUP = /^\*\*([^*]+)\*\*:?$/
// "## 0.1.32 — 2026-11-27", "## Unreleased"
const HEADING = /^##\s+(\S+)(?:\s+[—–-]\s+(\S+))?\s*$/

// Semantic versions: 1.2.0 > 1.2.0-rc.2 > 1.2.0-rc.1
function parseVersion(version) {
	const [core, pre = ''] = String(version).replace(/^v/, '').split('-', 2)
	return { core: core.split('.').map((n) => Number(n) || 0), pre: pre ? pre.split('.') : [] }
}

/** true when version `a` comes after version `b`; "Unreleased" comes after every version. */
export function isNewer(a, b) {
	if (a === UNRELEASED || b === UNRELEASED) return a === UNRELEASED && b !== UNRELEASED
	const x = parseVersion(a)
	const y = parseVersion(b)
	for (let i = 0; i < 3; i++) {
		if ((x.core[i] || 0) !== (y.core[i] || 0)) return (x.core[i] || 0) > (y.core[i] || 0)
	}
	if (!x.pre.length || !y.pre.length) return !x.pre.length && y.pre.length > 0
	for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
		const p = x.pre[i]
		const q = y.pre[i]
		if (p === undefined || q === undefined) return q === undefined
		if (p === q) continue
		const np = Number(p)
		const nq = Number(q)
		if (!Number.isNaN(np) && !Number.isNaN(nq)) return np > nq
		return p > q
	}
	return false
}

/** The blocks of the text of one version (the lines under its heading). */
export function parseBlocks(text) {
	const blocks = []
	let group = null
	let paragraph = null
	let code = null
	for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
		const line = raw.replace(/\s+$/, '')
		if (code) {
			if (/^```/.test(line)) {
				blocks.push({ type: 'code', text: code.join('\n') })
				code = null
			}
			else code.push(raw)
			continue
		}
		if (/^```/.test(line)) {
			paragraph = null
			code = []
			continue
		}
		if (!line) {
			paragraph = null
			continue
		}
		const heading = line.match(GROUP)
		if (heading) {
			group = { type: 'group', title: heading[1].trim(), items: [] }
			blocks.push(group)
			paragraph = null
			continue
		}
		const item = line.match(/^[-*]\s+(.*)$/)
		if (item) {
			if (!group) {
				group = { type: 'group', title: '', items: [] }
				blocks.push(group)
			}
			group.items.push(item[1])
			paragraph = null
			continue
		}
		// The wrapped line of a list item
		if (/^\s+\S/.test(line) && group?.items.length && !paragraph) {
			group.items[group.items.length - 1] += ` ${line.trim()}`
			continue
		}
		if (paragraph) paragraph.text += ` ${line.trim()}`
		else {
			paragraph = { type: 'text', text: line.trim() }
			blocks.push(paragraph)
			// Text after a list belongs to no group: a list further down starts a new one
			group = null
		}
	}
	if (code) blocks.push({ type: 'code', text: code.join('\n') })
	// A heading with no list keeps the text under it ("**Updating**" and a paragraph); with nothing, it goes
	return blocks.filter((block, i) => block.type !== 'group' || block.items.length || (blocks[i + 1] && blocks[i + 1].type !== 'group'))
}

/**
 * The sections of CHANGELOG.md, newest first, at most `limit`. Empty sections are left out, and so
 * is "Unreleased" unless `unreleased` is true (a development build).
 */
export function parseChangelog(text, { limit = 10, unreleased = false } = {}) {
	const sections = []
	let current = null
	let inFence = false
	for (const line of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
		if (/^```/.test(line)) inFence = !inFence
		const heading = !inFence && line.match(HEADING)
		if (heading) {
			current = { version: heading[1], date: heading[2] || '', lines: [] }
			sections.push(current)
		}
		else if (current) current.lines.push(line)
	}
	return sections
		.filter((section) => unreleased || section.version !== UNRELEASED)
		.map((section) => ({ version: section.version, date: section.date, blocks: parseBlocks(section.lines.join('\n')) }))
		.filter((section) => section.blocks.length)
		.slice(0, limit)
}

/**
 * The text of a GitHub release without what scripts/release-notes.sh adds under every release:
 * the line about Ko-fi after "---" and the "Full changelog" link.
 */
export function stripReleaseFooter(body) {
	const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n')
	const rule = lines.findLastIndex((line) => /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line))
	const kept = rule >= 0 && lines.slice(rule + 1).some((line) => /ko-fi|full changelog/i.test(line)) ? lines.slice(0, rule) : lines
	return kept.filter((line) => !/^\s*\*\*Full changelog\*\*/i.test(line)).join('\n').trim()
}

/**
 * The sections of GitHub releases (the JSON of /releases), newest first: published versions after
 * `from` up to `to`, drafts and pre-releases left out.
 */
export function releaseSections(releases, from, to) {
	return (Array.isArray(releases) ? releases : [])
		.filter((release) => release && !release.draft && !release.prerelease && typeof release.tag_name === 'string')
		.map((release) => ({
			version: release.tag_name.replace(/^v/, ''),
			date: typeof release.published_at === 'string' ? release.published_at.slice(0, 10) : '',
			blocks: parseBlocks(stripReleaseFooter(typeof release.body === 'string' ? release.body : '')),
		}))
		.filter((section) => isNewer(section.version, from) && !isNewer(section.version, to))
		.sort((a, b) => (isNewer(a.version, b.version) ? -1 : isNewer(b.version, a.version) ? 1 : 0))
}

/** The sections after version `from` up to `to` (both as in the headings), newest first. */
export function sectionsBetween(sections, from, to) {
	return sections.filter((section) => (!from || isNewer(section.version, from)) && !isNewer(section.version, to))
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function escapeHtml(text) {
	return String(text ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c])
}

// After escaping: [label](http(s)://...) where the address has no space, quote or bracket
const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s()<>"']+)\)/g
const BARE = /(^|[\s(])(https?:\/\/[^\s<>"'()]+[^\s<>"'().,;:!?])/g

function link(href, label) {
	return `<a href="${href}" rel="noopener noreferrer" target="_blank">${label}</a>`
}

/**
 * Markdown of one line as HTML that is safe to show, whoever wrote it: everything is escaped first,
 * then only **bold**, `code` and http(s) links become tags again.
 */
export function renderInline(text) {
	// Code first, so that what is inside it stays as written
	return String(text ?? '').replace(/\u0000/g, '').split(/(`[^`]+`)/).map((part) => {
		if (/^`[^`]+`$/.test(part)) return `<code>${escapeHtml(part.slice(1, -1))}</code>`
		const links = []
		let html = escapeHtml(part).replace(LINK, (match, label, href) => {
			links.push(link(href, label))
			return `\u0000${links.length - 1}\u0000`
		})
		html = html.replace(BARE, (match, before, href) => {
			links.push(link(href, href))
			return `${before}\u0000${links.length - 1}\u0000`
		})
		html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		return html.replace(/\u0000(\d+)\u0000/g, (match, index) => links[Number(index)])
	}).join('')
}
