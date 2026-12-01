<script>
// "What's new": what changed in Atrio, version by version. Opened after an update (once for each
// account), from Settings → Updates before an update (the notes of the newer releases on GitHub), and
// any time from the settings and the command palette. The state and the notes are in plugins/whatsNew.
// Every text goes through renderInline, which escapes it: the notes from GitHub are not trusted.
import { restoreFocus, trapTab } from '@/plugins/focusTrap'
import { renderInline, UNRELEASED } from '@/plugins/changelog'
import { openKofi } from '@/plugins/supportNote'
import { CURRENT, release, startUpdate } from '@/plugins/atrioRelease'
import { closeWhatsNew, whatsNew } from '@/plugins/whatsNew'

const RELEASES = 'https://github.com/peppeaiello/atrio/releases'

export default {
	name: 'WhatsNew',
	compatConfig: { MODE: 3 },
	data() {
		return { state: whatsNew, release, releases: RELEASES }
	},
	computed: {
		open() {
			return whatsNew.open
		},
		subtitle() {
			if (whatsNew.mode === 'update') return this.$t('Atrio has been updated to version {version}', { version: CURRENT })
			if (whatsNew.mode === 'upcoming') return this.$t('Version {version} is available', { version: String(whatsNew.to).replace(/^v/, '') })
			return this.$t('You are on version {version}', { version: CURRENT })
		},
		// Before an update: the update can start from here, as from the settings
		canUpdate() {
			return whatsNew.mode === 'upcoming' && release.updaterInstalled && !release.run
		},
		locale() {
			return (this.$i18n.locale || 'en_us').replace('_', '-')
		},
	},
	watch: {
		open(open) {
			if (open) {
				this.returnFocus = document.activeElement
				this.$nextTick(() => this.$refs.card?.focus())
			}
			else this.$nextTick(() => restoreFocus(this.returnFocus))
		},
	},
	methods: {
		renderInline,
		close() {
			closeWhatsNew()
		},
		onKey(event) {
			// Not to the settings panel that may be open under it, which listens on the window
			if (event.key === 'Escape' || event.key === 'Tab') event.stopPropagation()
			if (event.key === 'Escape') this.close()
			else if (event.key === 'Tab') trapTab(event, this.$refs.card)
		},
		support() {
			this.close()
			openKofi()
		},
		update() {
			this.close()
			startUpdate()
		},
		versionLabel(version) {
			return version === UNRELEASED ? this.$t('Not released yet') : version
		},
		dateLabel(date) {
			const time = Date.parse(`${date}T12:00:00Z`)
			if (!date || Number.isNaN(time)) return ''
			try {
				return new Intl.DateTimeFormat(this.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(time)
			}
			catch (e) {
				return date
			}
		},
		groupClass(title) {
			return `is-${String(title).toLowerCase().replace(/[^a-z]+/g, '-')}`
		},
	},
}
</script>

<template>
	<Teleport to="body">
		<transition name="atrio-whats-new">
			<div v-if="open" class="atrio-whats-new-backdrop" @click.self="close" @keydown="onKey">
				<div ref="card" :aria-label="$t('What\'s new in Atrio')" aria-modal="true" class="atrio-whats-new" role="dialog" tabindex="-1">
					<header class="atrio-whats-new-head">
						<img :src="$asset('@/assets/img/logo/atrio-mark.svg')" alt="" class="atrio-whats-new-mark">
						<div class="atrio-whats-new-title">
							<h2>{{ $t('What\'s new in Atrio') }}</h2>
							<p>{{ subtitle }}</p>
						</div>
						<button :aria-label="$t('Close')" class="atrio-icon-button" type="button" @click="close">
							<b-icon icon="close-outline" pack="casa" />
						</button>
					</header>

					<div class="atrio-whats-new-body" :aria-busy="state.loading ? 'true' : 'false'">
						<p v-if="state.loading" class="atrio-whats-new-status" role="status">
							<span class="atrio-whats-new-spinner" />{{ $t('Loading…') }}
						</p>
						<p v-else-if="state.error" class="atrio-whats-new-status" role="alert">
							{{ $t('The notes could not be loaded from GitHub.') }}
							<a :href="releases" rel="noopener noreferrer" target="_blank">{{ $t('Read them on GitHub') }}</a>
						</p>
						<p v-else-if="!state.sections.length" class="atrio-whats-new-status">
							{{ $t('There are no notes for this version.') }}
						</p>

						<section v-for="section in state.sections" :key="section.version" class="atrio-whats-new-version">
							<h3>
								<span class="atrio-whats-new-tag">{{ versionLabel(section.version) }}</span>
								<span v-if="dateLabel(section.date)" class="atrio-whats-new-date">{{ dateLabel(section.date) }}</span>
							</h3>
							<template v-for="(block, index) in section.blocks" :key="index">
								<div v-if="block.type === 'group'" :class="groupClass(block.title)" class="atrio-whats-new-group">
									<h4 v-if="block.title">{{ block.title }}</h4>
									<ul v-if="block.items.length">
										<!-- Escaped by renderInline: only bold, code and http(s) links come back as tags -->
										<li v-for="(item, i) in block.items" :key="i" v-html="renderInline(item)" />
									</ul>
								</div>
								<pre v-else-if="block.type === 'code'" class="atrio-whats-new-code">{{ block.text }}</pre>
								<p v-else class="atrio-whats-new-text" v-html="renderInline(block.text)" />
							</template>
						</section>
					</div>

					<footer class="atrio-whats-new-foot">
						<p v-if="state.supportNote" class="atrio-whats-new-support">
							{{ $t('Atrio is free and made by one person. If you find it useful, you can support it on Ko-fi.') }}
						</p>
						<div class="atrio-whats-new-actions">
							<button v-if="state.mode === 'update'" class="atrio-button atrio-whats-new-kofi" type="button" @click="support">
								<b-icon icon="coffee-outline" pack="mdi" size="is-small" />
								<span>{{ $t('Support Atrio on Ko-fi') }}</span>
								<span class="is-sr-only">({{ $t('opens in a new tab') }})</span>
							</button>
							<span class="atrio-whats-new-spacer" />
							<template v-if="canUpdate">
								<button class="atrio-button" type="button" @click="close">{{ $t('Close') }}</button>
								<button class="atrio-button is-primary" type="button" @click="update">{{ $t('Update now') }}</button>
							</template>
							<button v-else class="atrio-button is-primary" type="button" @click="close">{{ $t('I Got it') }}</button>
						</div>
					</footer>
				</div>
			</div>
		</transition>
	</Teleport>
</template>

<style lang="scss">
.atrio-whats-new-backdrop {
	position: fixed;
	inset: 0;
	z-index: 110;
	display: grid;
	place-items: center;
	padding: 1rem;
	background: rgba(2, 6, 23, 0.55);
	backdrop-filter: blur(12px);
}

.atrio-whats-new {
	display: flex;
	flex-direction: column;
	width: min(36rem, 100%);
	max-height: min(44rem, calc(100dvh - 2rem));
	overflow: hidden;
	border-radius: 28px;
	background: var(--atrio-glass-bg-strong);
	backdrop-filter: blur(32px) saturate(150%);
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1), 0 24px 64px rgba(0, 0, 0, 0.4);
	color: var(--atrio-text);

	// Focus moves to the window itself when it opens; the ring belongs to the controls inside
	&:focus {
		outline: none;
	}
}

.atrio-whats-new-head {
	display: flex;
	align-items: center;
	gap: 1rem;
	padding: 1.5rem 1.5rem 1rem;
}

.atrio-whats-new-mark {
	flex-shrink: 0;
	width: 2.75rem;
	height: 2.75rem;
}

.atrio-whats-new-title {
	flex: 1;
	min-width: 0;

	h2 {
		font-size: 1.375rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	p {
		margin-top: 0.125rem;
		color: var(--atrio-text-muted);
		font-size: 0.875rem;
		font-variant-numeric: tabular-nums;
	}
}

.atrio-whats-new-body {
	flex: 1;
	min-height: 0;
	padding: 0.25rem 1.5rem 1.25rem;
	overflow-y: auto;
	overscroll-behavior: contain;
	scrollbar-color: rgba(255, 255, 255, 0.2) transparent;
	scrollbar-width: thin;
}

.atrio-whats-new-status {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.5rem;
	padding: 1rem;
	border-radius: var(--atrio-radius-md);
	background: rgba(255, 255, 255, 0.05);
	color: var(--atrio-text-soft);
	font-size: 0.875rem;

	a {
		color: var(--atrio-accent);
		text-decoration: underline;
	}
}

.atrio-whats-new-spinner {
	width: 1rem;
	height: 1rem;
	border: 2px solid rgba(255, 255, 255, 0.18);
	border-top-color: var(--atrio-accent);
	border-radius: 50%;
	animation: atrio-update-spin 0.8s linear infinite;
}

.atrio-whats-new-version {
	& + & {
		margin-top: 1.25rem;
		padding-top: 1.25rem;
		border-top: 1px solid rgba(255, 255, 255, 0.08);
	}

	h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.625rem;
		margin-bottom: 0.75rem;
	}
}

.atrio-whats-new-tag {
	padding: 0.125rem 0.625rem;
	border-radius: 999px;
	background: rgba(34, 211, 238, 0.14);
	color: var(--atrio-accent);
	font-size: 0.875rem;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
}

.atrio-whats-new-date {
	color: var(--atrio-text-muted);
	font-size: 0.8125rem;
	font-weight: 500;
}

.atrio-whats-new-group {
	& + & {
		margin-top: 0.875rem;
	}

	h4 {
		margin-bottom: 0.375rem;
		color: var(--atrio-text-muted);
		font-size: 0.6875rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	&.is-new h4 {
		color: var(--atrio-accent);
	}

	&.is-fixed h4 {
		color: var(--atrio-ok-text);
	}

	&.is-changed h4 {
		color: var(--atrio-warn-text);
	}

	ul {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	li {
		position: relative;
		padding-left: 1rem;
		color: var(--atrio-text-soft);
		font-size: 0.875rem;
		line-height: 1.55;

		&::before {
			content: '';
			position: absolute;
			top: 0.6em;
			left: 0.125rem;
			width: 0.3125rem;
			height: 0.3125rem;
			border-radius: 50%;
			background: rgba(255, 255, 255, 0.35);
		}
	}
}

.atrio-whats-new-group,
.atrio-whats-new-text {
	strong {
		color: var(--atrio-text);
		font-weight: 700;
	}

	code {
		padding: 0.0625rem 0.3125rem;
		border-radius: 0.375rem;
		background: rgba(0, 0, 0, 0.3);
		color: var(--atrio-text);
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.8125em;
	}

	a {
		color: var(--atrio-accent);
		text-decoration: underline;
	}
}

.atrio-whats-new-text {
	margin: 0.5rem 0;
	color: var(--atrio-text-soft);
	font-size: 0.875rem;
	line-height: 1.55;
}

.atrio-whats-new-code {
	margin: 0.5rem 0;
	padding: 0.625rem 0.75rem;
	border-radius: 0.625rem;
	background: rgba(0, 0, 0, 0.35);
	color: var(--atrio-text);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 0.75rem;
	white-space: pre-wrap;
	word-break: break-all;
}

.atrio-whats-new-foot {
	padding: 1rem 1.5rem 1.5rem;
	border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.atrio-whats-new-support {
	margin-bottom: 0.75rem;
	color: var(--atrio-text-muted);
	font-size: 0.8125rem;
	line-height: 1.45;
}

.atrio-whats-new-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.5rem;
}

.atrio-whats-new-spacer {
	flex: 1;
}

// Quieter than "Got it": no border, the coffee in Ko-fi's warm colour
.atrio-button.atrio-whats-new-kofi {
	border-color: transparent;
	background: transparent;
	color: var(--atrio-text-soft);
	font-weight: 600;

	.icon {
		color: #fbbf24;
	}

	&:hover {
		background: rgba(255, 255, 255, 0.08);
		color: var(--atrio-text);
	}
}

@media screen and (max-width: 480px) {
	.atrio-whats-new-backdrop {
		align-items: end;
		padding: 0.5rem;
	}

	.atrio-whats-new {
		max-height: calc(100dvh - 1rem);
		border-radius: 24px;
	}

	.atrio-whats-new-head {
		padding: 1.25rem 1.25rem 0.75rem;
	}

	.atrio-whats-new-body {
		padding: 0.25rem 1.25rem 1rem;
	}

	.atrio-whats-new-foot {
		padding: 0.875rem 1.25rem 1.25rem;
	}

	// The buttons one above the other, "Got it" at the bottom, under the thumb
	.atrio-whats-new-actions {
		flex-direction: column;
		align-items: stretch;

		.atrio-button {
			justify-content: center;
		}
	}

	.atrio-whats-new-spacer {
		display: none;
	}
}

.atrio-whats-new-enter-active,
.atrio-whats-new-leave-active {
	transition: opacity 0.2s ease;

	.atrio-whats-new {
		transition: transform 0.25s ease;
	}
}

.atrio-whats-new-enter-from,
.atrio-whats-new-leave-to {
	opacity: 0;

	.atrio-whats-new {
		transform: translateY(1rem) scale(0.98);
	}
}

@media (prefers-reduced-motion: reduce) {
	.atrio-whats-new-enter-active .atrio-whats-new,
	.atrio-whats-new-leave-active .atrio-whats-new {
		transition: none;
	}
}
</style>
