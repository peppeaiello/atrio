<script>
// The Server app: a window like the Settings one (TopBar.vue shares its styles), with an overview and one page
// each for the hardware, the system updates, the backups, the folder backups and the activity, each with how
// it is doing (plugins/serverHub.js). It changes nothing itself: each page opens the panel that exists for it.
// Opened from its tile on the dashboard, or with `$EventBus.$emit('atrio:open-server', page)`; when it closes
// it emits `atrio:server-hub-closed` with what it read, so the tile's count is up to date at once.
import { restoreFocus, trapTab } from '@/plugins/focusTrap'
import { copyText } from '@/plugins/copyText'
import { ice_i18n } from '@/mixins/base/common-i18n'
import { backupRun } from '@/plugins/appBackup'
import { loadHub } from '@/plugins/serverHubLoad'
import { saveActivitySeen } from '@/plugins/activitySeen'
import { openWithReturn } from '@/plugins/panelReturn'
import { backupLevel, backupState, byBackupState, folderRows } from '@/plugins/serverHub'
import { upsLevel, upsTitle } from '@/plugins/ups'
import ActivityList, { ACTIONS } from '@/components/home/ActivityList.vue'
import HardwarePanel from '@/components/home/HardwarePanel.vue'
import InstallCommand from '@/components/InstallCommand.vue'

const PAGES = [
	{ id: 'overview', icon: 'view-grid-outline', title: 'Overview' },
	{ id: 'hardware', icon: 'chip', title: 'Hardware details', open: ['atrio:open-hardware'] },
	{ id: 'updates', icon: 'package-up', title: 'System updates', open: ['atrio:open-hardware', 'updates'] },
	{ id: 'backups', icon: 'shield-check-outline', title: 'Backup center', open: ['atrio:open-backup-center'] },
	{ id: 'folders', icon: 'folder-sync-outline', title: 'Folder backups', open: ['atrio:open-folder-backups'] },
	{ id: 'activity', icon: 'history', title: 'Activity', open: ['atrio:open-activity'] },
]
const MORE = [
	{ id: 'disk', icon: 'chart-donut', title: 'What fills the disk', event: 'atrio:open-disk-usage' },
	{ id: 'restore', icon: 'backup-restore', title: 'Restore all apps', event: 'atrio:open-restore-all' },
	{ id: 'network', icon: 'lan', title: 'Network', event: 'atrio:open-network' },
]
// While the window is open its data is read again this often, and whenever a job ends
const REFRESH_MS = 30 * 1000
// Activity entries and security packages shown before "more"
const ACTIVITY_SHOWN = 10
const PACKAGES_SHOWN = 6
// Phones show one page at a time, like the Settings window (TopBar.vue)
const isPhoneLayout = () => Boolean(window.matchMedia?.('(max-width: 768px)').matches)
const STATE_TEXT = { protected: 'Protected by a schedule', hand: 'By hand only', never: 'Never saved', failed: 'Last automatic backup failed' }

// The full panels' own wording, borrowed so that the two never say things differently: these methods only
// use $t, $i18n, the fields set on `words` and each other.
const BORROWED = {
	hardware: ['verdict', 'verdictLevel', 'reasons', 'kind', 'temperature', 'upsState', 'runtime', 'days', 'listsText'],
	activity: ['text', 'detail', 'title', 'size', 'icon'],
}

// The temperature unit chosen in the Hardware panel
function storedUnit() {
	try {
		return localStorage.getItem('temperatureFormat') === '°F' ? '°F' : '°C'
	}
	catch (e) {
		return '°C'
	}
}

export default {
	name: 'ServerHub',
	compatConfig: { MODE: 3 },
	components: { InstallCommand },
	data() {
		return {
			open: false,
			hub: null,
			// The read failed and there is nothing to show yet
			failed: false,
			page: '',
			pages: PAGES,
			more: MORE,
			// The apps of the dashboard, for their title and icon
			grid: [],
			allPackages: false,
			allActivity: false,
			// Saving "mark as seen" for the errors in Activity
			marking: false,
			run: backupRun,
		}
	},
	computed: {
		summary() {
			if (!this.hub) return this.failed ? this.$t('There was an error loading the data, please try again!') : this.$t('Loading…')
			const n = this.hub.attention
			if (!n) return this.$t('Everything looks fine')
			return n === 1 ? this.$t('1 thing to look at') : this.$t('{count} things to look at', { count: n })
		},
		current() {
			return PAGES.find((item) => item.id === this.page) || PAGES[0]
		},
		raw() {
			return this.hub?.raw || {}
		},
		// Apps as the Backup center lists them: by their CasaOS title and icon, what needs a hand first
		appRows() {
			return (this.raw.apps || []).map((item) => {
				const listed = this.grid.find((app) => app.name === item.app)
				const state = backupState(item)
				return {
					key: item.app,
					name: (listed && ice_i18n(listed.title)) || item.app,
					icon: listed?.icon || this.$asset('@/assets/img/app/default.svg'),
					state,
					failure: state === 'failed' ? item.schedule : null,
				}
			}).sort(byBackupState)
		},
		folders() {
			return folderRows(this.raw.folders)
		},
		packages() {
			const list = this.raw.updates?.securityPkgs || []
			return this.allPackages ? list : list.slice(0, PACKAGES_SHOWN)
		},
		// The latest events Activity knows how to say, newest first
		activityRows() {
			const words = this.words()
			words.titles = Object.fromEntries(this.grid.map((app) => [app.name, ice_i18n(app.title) || app.name]))
			const list = (this.raw.activity || []).filter((event) => ACTIONS[event.action])
			return (this.allActivity ? list : list.slice(0, ACTIVITY_SHOWN)).map((event, index) => ({
				key: `${event.time}-${index}`,
				error: event.result === 'error',
				icon: words.icon(event),
				text: words.text(event),
				time: event.time,
			}))
		},
		activityMore() {
			return (this.raw.activity || []).filter((event) => ACTIONS[event.action]).length > ACTIVITY_SHOWN
		},
	},
	watch: {
		// Each page starts at its top
		page(id) {
			if (id) this.$nextTick(() => {
				if (this.$refs.content) this.$refs.content.scrollTop = 0
			})
		},
		// A job started from Atrio just ended: what the pages say has changed
		'run.app'(now, before) {
			if (before && !now && this.open) this.load()
		},
	},
	created() {
		// Not reactive: the pages read it while rendering, and `titles`/`osUpdates` are set right before
		const words = { $t: (...args) => this.$t(...args), $i18n: this.$i18n, titles: {}, unit: storedUnit(), osUpdates: null }
		for (const name of BORROWED.hardware) words[name] = HardwarePanel.methods[name].bind(words)
		for (const name of BORROWED.activity) words[name] = ActivityList.methods[name].bind(words)
		this.wordsCache = words
	},
	mounted() {
		this.$EventBus.$on('atrio:open-server', this.show)
		window.addEventListener('keydown', this.onKey)
	},
	beforeUnmount() {
		this.$EventBus.$off('atrio:open-server', this.show)
		window.removeEventListener('keydown', this.onKey)
		clearInterval(this.timer)
	},
	methods: {
		async show(page) {
			const asked = typeof page === 'string' && PAGES.some((item) => item.id === page)
			if (asked) this.page = page
			else if (!this.open) this.page = isPhoneLayout() ? '' : 'overview'
			if (!this.open) {
				this.returnFocus = document.activeElement
				this.open = true
				this.allPackages = false
				this.allActivity = false
				this.wordsCache.unit = storedUnit()
				this.$nextTick(() => {
					if (asked && isPhoneLayout()) this.focusContent()
					else this.$refs.sheet?.focus()
				})
				this.loadGrid()
				clearInterval(this.timer)
				this.timer = setInterval(this.load, REFRESH_MS)
			}
			await this.load()
		},
		// Quick refreshes: only the latest answer counts; the last one stays shown while the next is read
		async load() {
			const request = (this.request || 0) + 1
			this.request = request
			try {
				const hub = await loadHub()
				if (request !== this.request) return
				this.hub = hub
				this.failed = false
			}
			catch (e) {
				if (request === this.request && !this.hub) this.failed = true
			}
		},
		async loadGrid() {
			try {
				const res = await this.$openAPI.appGrid.getAppGrid()
				this.grid = (res.data.data || []).map((app) => ({ ...app, icon: app.icon || this.$asset('@/assets/img/app/default.svg') }))
			}
			catch (e) {
				// The apps are listed by their folder name then
			}
		},
		// A page picked in the list: on phones the list goes away, so focus follows to the page
		choosePage(id) {
			this.page = id
			if (isPhoneLayout()) this.$nextTick(() => this.focusContent())
		},
		// Phones: back to the list, with focus on the page just left
		backToList() {
			const left = this.page
			this.page = ''
			this.$nextTick(() => this.$refs.sheet?.querySelector(`[data-page="${left}"]`)?.focus())
		},
		// The heading of the page shown, so a screen reader says where we are; the back button if it has none
		focusContent() {
			const content = this.$refs.content
			if (!content) return
			const back = content.querySelector('.atrio-settings-back')
			const heading = content.querySelector('.atrio-settings-section > h3')
			if (heading) {
				heading.setAttribute('tabindex', '-1')
				heading.focus()
			}
			else back?.focus()
		},
		close(giveFocusBack = true) {
			this.open = false
			clearInterval(this.timer)
			this.$EventBus.$emit('atrio:server-hub-closed', this.hub)
			if (giveFocusBack) this.$nextTick(() => restoreFocus(this.returnFocus))
		},
		onKey(event) {
			if (!this.open || document.querySelector('.modal.is-active')) return
			// On phones Escape steps back from a page to the list first, like the back button
			if (event.key === 'Escape') {
				if (this.page && isPhoneLayout()) this.backToList()
				else this.close()
			}
			else if (event.key === 'Tab') trapTab(event, this.$refs.sheet)
		},
		// The borrowed wording (BORROWED), bound to a small object of its own made in created()
		words() {
			return this.wordsCache
		},
		card(id) {
			return this.hub?.cards.find((item) => item.id === id)
		},
		// The errors so far stay in the list, and no longer count as something to look at
		async markSeen() {
			if (this.marking || !this.raw.latestError) return
			this.marking = true
			try {
				if (await saveActivitySeen(this.raw.latestError)) await this.load()
				else this.$buefy.toast.open({ message: this.$t('Something went wrong'), type: 'is-danger' })
			}
			finally {
				this.marking = false
			}
		},
		text(note) {
			if (!note) return ''
			const list = Array.isArray(note) ? note : [note]
			return list.map((part) => {
				const values = { ...part.values }
				if (part.key === 'Latest: {time}') values.time = this.when(values.time)
				return this.$t(part.key, values)
			}).join(' · ')
		},
		when(time) {
			const date = new Date(time)
			return Number.isNaN(date.getTime()) ? time : date.toLocaleString(this.$i18n.locale?.replace('_', '-'), { dateStyle: 'medium', timeStyle: 'short' })
		},
		// The panels opened from here have a way back to this page (plugins/panelReturn.js)
		openPanel(page) {
			this.close(false)
			openWithReturn(this.$EventBus, page.open, ['atrio:open-server', this.page || page.id], 'Server')
		},
		goMore(item) {
			this.close(false)
			openWithReturn(this.$EventBus, [item.event], ['atrio:open-server', this.page || 'overview'], 'Server')
		},
		// --- Hardware ---
		diskNote(disk) {
			const words = this.words()
			const temp = Number(disk.temp)
			return [words.verdict(disk), temp > 0 ? words.temperature(temp) : '', disk.device, words.kind(disk)].filter(Boolean).join(' · ')
		},
		upsLevel,
		upsTitle,
		upsNote(ups) {
			const words = this.words()
			return [
				words.upsState(ups),
				ups.charge !== null ? `${this.$t('Battery')} ${ups.charge}%` : '',
				ups.runtime !== null ? `${this.$t('Runtime')} ${words.runtime(ups.runtime)}` : '',
			].filter(Boolean).join(' · ')
		},
		// --- System updates ---
		listsText() {
			const words = this.words()
			words.osUpdates = this.raw.updates
			return words.listsText()
		},
		// --- Backups ---
		backupLevel,
		stateText(row) {
			return this.$t(row.added === false ? 'No longer backed up' : STATE_TEXT[row.state])
		},
		failureText(row) {
			return this.$t('The automatic backup of {time} failed: {reason}', { time: this.when(row.failure.last_time), reason: this.$t(row.failure.last_error) })
		},
	},
}
</script>

<template>
	<Teleport to="body">
		<transition name="atrio-window">
			<div v-if="open" class="atrio-sheet-backdrop atrio-window-backdrop" @click.self="close">
				<aside ref="sheet" :aria-label="$t('Server')" :class="{ 'is-browsing': !page }" aria-modal="true" class="atrio-sheet atrio-settings atrio-settings-window atrio-hub" role="dialog" tabindex="-1">
					<header class="atrio-sheet-head">
						<img :src="$asset('@/assets/img/app/server.svg')" alt="" class="atrio-hub-logo">
						<div class="atrio-sheet-title">
							<!-- Phones name the open page here (the back button below leads to the list); wide screens keep Server -->
							<h2>
								<span class="atrio-settings-title">{{ $t('Server') }}</span>
								<span v-if="page" class="atrio-settings-title-category">{{ $t(current.title) }}</span>
							</h2>
							<p class="atrio-hub-summary">
								<span v-if="hub" :class="['atrio-hub-dot', hub.level]" />
								{{ summary }}
							</p>
						</div>
						<button :aria-label="$t('Close')" class="atrio-icon-button" type="button" @click="close">
							<b-icon icon="close-outline" pack="casa" />
						</button>
					</header>

					<div class="atrio-settings-layout">
						<nav :aria-label="$t('Server')" class="atrio-settings-nav">
							<button
								v-for="item in pages" :key="item.id" :aria-current="page === item.id ? 'page' : undefined"
								:class="{ 'is-active': page === item.id }" :data-page="item.id" class="atrio-settings-nav-item" type="button" @click="choosePage(item.id)"
							>
								<b-icon :icon="item.icon" pack="mdi" size="is-20" />
								<span>{{ $t(item.title) }}</span>
								<span v-if="card(item.id)?.level && card(item.id).level !== 'is-ok'" :class="['atrio-hub-dot', card(item.id).level]" />
								<b-icon class="atrio-settings-nav-chevron" icon="chevron-right" pack="mdi" size="is-20" />
							</button>
						</nav>

						<div ref="content" class="atrio-settings-content">
							<button class="atrio-settings-back" type="button" @click="backToList">
								<b-icon icon="chevron-left" pack="mdi" size="is-20" />
								{{ $t('Server') }}
							</button>

							<div v-if="!hub" class="atrio-config-empty">
								<p>{{ summary }}</p>
								<button v-if="failed" class="atrio-button is-small atrio-hub-retry" type="button" @click="load">{{ $t('Retry') }}</button>
							</div>

							<!-- Overview: every page with how it is doing -->
							<template v-else-if="current.id === 'overview'">
								<section class="atrio-settings-section">
									<h3>{{ $t('Overview') }}</h3>
									<button v-for="item in hub.cards" :key="item.id" class="atrio-setting-row atrio-hub-row" type="button" @click="choosePage(item.id)">
										<b-icon :icon="item.icon" pack="mdi" size="is-20" />
										<span class="atrio-setting-label">
											{{ $t(item.title) }}
											<small class="atrio-setting-note">
												<span v-if="item.level" :class="['atrio-hub-dot', item.level]" />
												<span>{{ text(item.note) }}</span>
											</small>
										</span>
										<b-icon class="atrio-hub-chevron" icon="chevron-right" pack="mdi" size="is-20" />
									</button>
								</section>
								<section class="atrio-settings-section">
									<h3>{{ $t('More') }}</h3>
									<div v-for="item in more" :key="item.id" class="atrio-setting-row">
										<b-icon :icon="item.icon" pack="mdi" size="is-20" />
										<span class="atrio-setting-label">{{ $t(item.title) }}</span>
										<button class="atrio-button is-small" type="button" @click="goMore(item)">{{ $t('Open') }}</button>
									</div>
								</section>
							</template>

							<!-- One page each, with the panel that does the work -->
							<template v-else>
								<section class="atrio-settings-section">
									<h3>{{ $t(current.title) }}</h3>
									<div class="atrio-setting-row">
										<b-icon :icon="current.icon" pack="mdi" size="is-20" />
										<span class="atrio-setting-label">
											{{ $t(current.title) }}
											<small class="atrio-setting-note">
												<span v-if="card(current.id)?.level" :class="['atrio-hub-dot', card(current.id).level]" />
												<span>{{ text(card(current.id)?.note) }}</span>
											</small>
										</span>
										<button class="atrio-button is-small" type="button" @click="openPanel(current)">{{ $t('Open') }}</button>
									</div>
								</section>

								<!-- Hardware: the disks as SMART sees them, and the UPS -->
								<template v-if="current.id === 'hardware'">
									<section class="atrio-settings-section">
										<h3>{{ $t('Disks') }}</h3>
										<div v-for="disk in raw.disks || []" :key="disk.device || disk.model" class="atrio-setting-row">
											<b-icon icon="harddisk" pack="mdi" size="is-20" />
											<span class="atrio-setting-label">
												<span :title="disk.serial ? `${disk.model} · ${disk.serial}` : disk.model">{{ disk.model || disk.device }}</span>
												<small class="atrio-setting-note">
													<span :class="['atrio-hub-dot', words().verdictLevel(disk)]" />
													<span>{{ diskNote(disk) }}</span>
												</small>
												<small v-for="reason in words().reasons(disk)" :key="reason" class="atrio-setting-note atrio-hub-reason">{{ reason }}</small>
											</span>
										</div>
										<p v-if="raw.disks === null" class="atrio-hub-empty">{{ $t('This needs the latest version of the service on the server. Run the install command once more.') }}</p>
										<p v-else-if="!raw.disks.length" class="atrio-hub-empty">{{ $t('No SMART data') }}</p>
									</section>

									<section v-if="raw.ups" class="atrio-settings-section">
										<h3>{{ $t('UPS') }}</h3>
										<p v-if="raw.ups.nut === 'missing'" class="atrio-hub-empty">{{ $t('No UPS watched: NUT (Network UPS Tools) is not installed. When NUT watches a UPS, its battery and power cuts show here.') }}</p>
										<p v-else-if="raw.ups.nut === 'unreachable'" class="atrio-hub-empty">{{ $t('NUT is installed but its server (upsd) does not answer.') }}</p>
										<p v-else-if="raw.ups.nut === 'none' || !raw.ups.upses.length" class="atrio-hub-empty">{{ $t('NUT is installed but no UPS is set up in it.') }}</p>
										<template v-else>
											<div v-for="item in raw.ups.upses" :key="item.name" class="atrio-setting-row">
												<b-icon icon="power-plug-outline" pack="mdi" size="is-20" />
												<span class="atrio-setting-label">
													{{ upsTitle(item) }}
													<small class="atrio-setting-note">
														<span :class="['atrio-hub-dot', upsLevel(item)]" />
														<span>{{ upsNote(item) }}</span>
													</small>
												</span>
											</div>
										</template>
									</section>
								</template>

								<!-- System updates: what apt says, read only -->
								<section v-if="current.id === 'updates'" class="atrio-settings-section">
									<h3>{{ $t('Details') }}</h3>
									<p v-if="!raw.updates" class="atrio-hub-empty">{{ $t('This needs the latest version of the service on the server. Run the install command once more.') }}</p>
									<template v-else>
										<p v-if="!raw.updates.supported" class="atrio-hub-empty">{{ $t('Updates are shown on Debian, Ubuntu and other systems that use apt. This one does not.') }}</p>
										<template v-else>
											<div class="atrio-setting-row">
												<b-icon icon="package-variant" pack="mdi" size="is-20" />
												<span class="atrio-setting-label">{{ $t('Updates waiting') }}</span>
												<strong>{{ raw.updates.upgradable || $t('Nothing to install') }}</strong>
											</div>
											<div class="atrio-setting-row">
												<b-icon icon="shield-alert-outline" pack="mdi" size="is-20" />
												<span class="atrio-setting-label">
													{{ $t('Security updates') }}
													<small v-if="raw.updates.security && raw.updates.securityDays" class="atrio-setting-note">
														{{ raw.updates.securityDays === 1 ? $t('waiting since yesterday') : $t('waiting for {n} days', { n: raw.updates.securityDays }) }}
													</small>
												</span>
												<strong>{{ raw.updates.security || $t('Nothing to install') }}</strong>
											</div>
											<div v-if="raw.updates.securityPkgs.length" class="atrio-hub-packages">
												<code v-for="name in packages" :key="name">{{ name }}</code>
												<button v-if="raw.updates.securityPkgs.length > packages.length" class="atrio-hub-link" type="button" @click="allPackages = true">
													{{ $t('{count} more', { count: raw.updates.securityPkgs.length - packages.length }) }}
												</button>
											</div>
											<div class="atrio-setting-row">
												<b-icon icon="format-list-bulleted" pack="mdi" size="is-20" />
												<span class="atrio-setting-label">{{ $t('Package lists') }}</span>
												<strong>{{ listsText() }}</strong>
											</div>
											<div class="atrio-setting-row">
												<b-icon icon="update" pack="mdi" size="is-20" />
												<span class="atrio-setting-label">{{ $t('Automatic') }}</span>
												<strong>{{ raw.updates.autoUpgrade ? $t('Security updates install on their own') : $t('Off') }}</strong>
											</div>
										</template>
										<div class="atrio-setting-row">
											<b-icon icon="restart" pack="mdi" size="is-20" />
											<span class="atrio-setting-label">
												{{ $t('System restart') }}
												<small v-if="raw.updates.reboot && raw.updates.rebootPkgs.length" class="atrio-setting-note">{{ $t('Asked by: {packages}', { packages: raw.updates.rebootPkgs.join(', ') }) }}</small>
											</span>
											<strong>{{ raw.updates.reboot ? $t('Needed to finish installing updates') : $t('Not needed') }}</strong>
										</div>
									</template>
								</section>

								<!-- Backups and folder backups: what needs a hand first -->
								<template v-if="current.id === 'backups' || current.id === 'folders'">
									<section v-if="!raw.installed" class="atrio-settings-section">
										<p class="atrio-hub-empty">{{ $t('Backups need a small service on the server. Run this once on the machine with CasaOS, then reload the page:') }}</p>
										<InstallCommand class="atrio-hub-install" />
									</section>
									<template v-else>
										<p v-if="!raw.connected" class="atrio-backups-error" role="alert">{{ $t('This folder is not connected right now: plug in the disk or reconnect the folder, or choose another one.') }}</p>
										<section v-if="current.id === 'backups'" class="atrio-settings-section">
											<h3>{{ $t('Apps') }}</h3>
											<div v-for="row in appRows" :key="row.key" class="atrio-setting-row">
												<img :src="row.icon" alt="" class="atrio-hub-app-icon" @error="$event.target.src = $asset('@/assets/img/app/default.svg')">
												<span class="atrio-setting-label">
													{{ row.name }}
													<small class="atrio-setting-note">
														<span :class="['atrio-hub-dot', backupLevel(row.state)]" />
														<span>{{ stateText(row) }}</span>
													</small>
													<small v-if="row.failure" class="atrio-setting-note is-hot">{{ failureText(row) }}</small>
												</span>
											</div>
											<p v-if="raw.apps === null" class="atrio-hub-empty">{{ $t('Not listed yet: open the Backup center once.') }}</p>
											<p v-else-if="!appRows.length" class="atrio-hub-empty">{{ $t('Nothing to back up yet. Install an app, or add a folder in Folder backups.') }}</p>
										</section>
										<section class="atrio-settings-section">
											<h3>{{ $t('Folders') }}</h3>
											<div v-for="row in folders" :key="row.key" class="atrio-setting-row">
												<b-icon :icon="row.missing ? 'folder-alert-outline' : 'folder-outline'" pack="mdi" size="is-20" />
												<span class="atrio-setting-label">
													{{ row.name }}
													<small class="atrio-setting-note is-mono">{{ row.path }}</small>
													<small class="atrio-setting-note">
														<span :class="['atrio-hub-dot', backupLevel(row.state)]" />
														<span>{{ stateText(row) }}</span>
													</small>
													<small v-if="row.missing" class="atrio-setting-note is-warm">{{ $t('Not there right now: plug in its disk or reconnect it') }}</small>
												</span>
											</div>
											<p v-if="!folders.length" class="atrio-hub-empty">{{ $t('No folders yet') }}</p>
										</section>
									</template>
								</template>

								<!-- Activity: the same sentences as the Activity tab -->
								<section v-if="current.id === 'activity'" class="atrio-settings-section">
									<div v-if="card('activity')?.level === 'is-warm' && raw.latestError" class="atrio-hub-seen">
										<span>{{ text(card('activity').note) }}</span>
										<button :disabled="marking" class="atrio-button" type="button" @click="markSeen">
											<span v-if="marking" class="atrio-update-spinner" />{{ $t('Mark as seen') }}
										</button>
									</div>
									<h3>{{ $t('Latest') }}</h3>
									<div v-for="row in activityRows" :key="row.key" :class="{ 'is-error': row.error }" class="atrio-setting-row atrio-hub-event">
										<b-icon :icon="row.icon" pack="mdi" size="is-20" />
										<span class="atrio-setting-label">
											<span class="atrio-hub-activity">{{ row.text }}</span>
											<small class="atrio-setting-note"><time :datetime="row.time">{{ when(row.time) }}</time></small>
										</span>
									</div>
									<button v-if="activityMore && !allActivity" class="atrio-hub-link" type="button" @click="allActivity = true">{{ $t('Show older') }}</button>
									<p v-if="raw.activity === null" class="atrio-backups-error" role="alert">{{ $t('The activity could not be read') }}</p>
									<template v-else-if="!activityRows.length">
										<p class="atrio-hub-empty">{{ $t('Nothing yet') }}</p>
										<p class="atrio-hub-empty">{{ $t('Installs, updates, backups and restores appear here as they happen.') }}</p>
									</template>
								</section>
							</template>
						</div>
					</div>
				</aside>
			</div>
		</transition>
	</Teleport>
</template>

<style lang="scss">
.atrio-hub-logo {
	flex: none;
	width: 3rem;
	height: 3rem;
}

.atrio-hub-summary {
	margin-top: 0.125rem;
	color: var(--atrio-text-muted);
	font-size: 0.875rem;
}

.atrio-hub-dot {
	display: inline-block;
	flex: none;
	width: 0.5rem;
	height: 0.5rem;
	vertical-align: middle;
	border-radius: 50%;
	background: var(--atrio-text-muted);

	&.is-ok {
		background: #4ade80;
	}

	&.is-warm {
		background: #fbbf24;
	}

	&.is-hot {
		background: #f87171;
	}
}

// In the sidebar the dot keeps its size: the label next to it takes the room
.atrio-settings-nav .atrio-settings-nav-item > span.atrio-hub-dot {
	flex: none;
}

.atrio-hub-row {
	width: 100%;
	text-align: left;
	cursor: pointer;
	border: 0;
	background: transparent;
	font: inherit;
}

.atrio-hub-chevron {
	flex: none;
	opacity: 0.5;
}

// The values at the end of a row
.atrio-hub .atrio-setting-row > strong {
	color: var(--atrio-text);
	font-size: 0.9375rem;
}

.atrio-hub-empty {
	margin: 0 0.5rem 0.25rem;
	color: var(--atrio-text-muted);
	font-size: 0.8125rem;
	overflow-wrap: anywhere;
}

.atrio-hub-retry {
	margin-top: 0.75rem;
}

// Long names, paths and sentences wrap; the dot stays next to the first line of its note
.atrio-hub .atrio-setting-label {
	overflow-wrap: anywhere;
}

.atrio-hub .atrio-setting-note {
	display: flex;
	align-items: flex-start;
	line-height: 1.4;

	> .atrio-hub-dot {
		margin-top: calc((1.4em - 0.5rem) / 2);
	}

	&.is-hot {
		color: #fca5a5;
	}

	&.is-warm {
		color: #fcd34d;
	}

	&.is-mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
}

// The SMART reasons sit under the verdict, lined up with its text
.atrio-hub-reason {
	padding-left: 0.75rem;
}

.atrio-hub-app-icon {
	flex: none;
	width: 1.5rem;
	height: 1.5rem;
	border-radius: 0.375rem;
	object-fit: cover;
}

.atrio-hub-activity {
	font-weight: 500;
}

// An event that failed: its icon and sentence in red
.atrio-hub-event.is-error {
	> .icon,
	.atrio-hub-activity {
		color: #fca5a5;
	}
}

// The names of the security packages, under their count
.atrio-hub-packages {
	display: flex;
	flex-wrap: wrap;
	gap: 0.25rem;
	margin: -0.25rem 0.5rem 0.25rem 2.75rem;

	code {
		padding: 0.0625rem 0.375rem;
		border-radius: 0.375rem;
		background: rgba(255, 255, 255, 0.06);
		color: var(--atrio-text-soft);
		font-size: 0.75rem;
		overflow-wrap: anywhere;
	}
}

.atrio-hub-seen {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem 1rem;
	margin-bottom: 1rem;
	padding: 0.625rem 0.75rem;
	border-radius: 0.75rem;
	background: rgba(253, 230, 138, 0.08);
	color: #fde68a;
	font-size: 0.875rem;
}

.atrio-hub-link {
	align-self: flex-start;
	padding: 0.125rem 0.5rem;
	color: var(--atrio-text-soft);
	font-size: 0.8125rem;
	text-decoration: underline;
	cursor: pointer;
	border: 0;
	background: transparent;
}

.atrio-hub-install {
	margin: 0.25rem 0.5rem;
}

// The values at the end of a row keep to the right and wrap on a phone rather than push the label out
.atrio-hub .atrio-setting-row > strong {
	max-width: 50%;
	text-align: right;
	overflow-wrap: anywhere;
}
</style>
