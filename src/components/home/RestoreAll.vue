<script>
// Restore all apps: starting over on a new machine. Lists the apps that have backups in a backup folder (the one
// set by default, or a disk from the old server), and puts the chosen ones back one after the other with the
// same restore as the Backup tab of an app. The server does the work to the end, also with this page closed,
// and this panel follows it (plugins/restoreAll.js). Opened with `$EventBus.$emit('atrio:open-restore-all')`,
// from the backup center and the command palette.
import { copyText } from '@/plugins/copyText'
import { renderSize } from '@/mixins/file_utils'
import { restoreFocus, trapTab } from '@/plugins/focusTrap'
import { ice_i18n } from '@/mixins/base/common-i18n'
import BackupFolderPicker from '@/components/home/BackupFolderPicker.vue'
import { backupRun, backupsInstalled, escapeHtml, loadRestoreAll, loadRestoreList, loadStatus, restoreAllApps, scanRestoreList } from '@/plugins/appBackup'
import { appLabel, canRestore, defaultChoice, jobSince, KEY_REASONS, progressOf, restoreFields, sortApps, stillChosen, summaryOf } from '@/plugins/restoreAll'
import InstallCommand from '@/components/InstallCommand.vue'
import PanelBack from '@/components/PanelBack.vue'
import { takeReturn } from '@/plugins/panelReturn'

const POLL_MS = 2000
const STEPS = {
	preparing: 'Getting ready…',
	compose: 'Downloading Docker Compose…',
	checking: 'Checking…',
	stopping: 'Stopping the app…',
	archiving: 'Saving the files…',
	uploading: 'Sending the backup to its folder…',
	downloading: 'Getting the backup from its folder…',
	restoring: 'Putting the files back…',
	starting: 'Starting the app…',
	keeping: 'Setting aside the folders already here…',
	waiting: 'Waiting for an automatic backup to finish…',
}

export default {
	name: 'RestoreAll',
	compatConfig: { MODE: 3 },
	components: { PanelBack, InstallCommand, BackupFolderPicker },
	data() {
		return {
			backTo: null,
			open: false,
			installed: null,
			list: null,
			chosen: [],
			job: null,
			status: null,
			grid: [],
			// The App Store's name and icon of each app, by id, for the backups made before Atrio kept them
			store: {},
			error: '',
			picking: false,
			// The result of the last restore stays on screen until the list is asked for again
			showResult: false,
			// The start time of the restore shown before a new one was asked for (see jobSince)
			before: '',
			run: backupRun,
		}
	},
	computed: {
		busy() {
			return Boolean(this.run.app)
		},
		// Started from this page (running now, whatever the files say), or already running on the server when
		// the panel opened
		progress() {
			return progressOf(this.job, this.run.action === 'restore-all' ? { state: 'running', time: new Date().toISOString() } : this.status)
		},
		restoring() {
			return Boolean(this.progress?.running)
		},
		summary() {
			return summaryOf(this.job)
		},
		apps() {
			return sortApps(this.list?.apps || [])
		},
		// The folders to choose from: the backup folders Atrio knows, and the one listed now
		folders() {
			const known = this.list?.folders || []
			return this.list?.dest && !known.includes(this.list.dest) ? [...known, this.list.dest] : known
		},
		replacing() {
			return this.apps.filter((app) => app.installed && this.chosen.includes(app.app))
		},
		anyForeign() {
			return this.apps.some((app) => app.key === 'foreign')
		},
		stepText() {
			const status = this.status
			if (!this.restoring || !status || status.action !== 'restore' || status.app !== this.progress.app) return this.$t('Getting ready…')
			return this.$t(STEPS[status.step] || 'Getting ready…')
		},
	},
	mounted() {
		this.$EventBus.$on('atrio:open-restore-all', this.show)
		window.addEventListener('keydown', this.onKey)
	},
	beforeUnmount() {
		this.$EventBus.$off('atrio:open-restore-all', this.show)
		window.removeEventListener('keydown', this.onKey)
		clearInterval(this.timer)
	},
	methods: {
		renderSize,
		canRestore,
		async show() {
			// Opened from another window: the way back to it (plugins/panelReturn.js)
			const way = takeReturn()
			if (!this.open || way) this.backTo = way
			if (!this.open) {
				this.returnFocus = document.activeElement
				this.open = true
				this.$nextTick(() => this.$refs.sheet?.focus())
			}
			this.error = ''
			this.picking = false
			this.installed = await backupsInstalled()
			if (!this.installed) return
			this.loadGrid()
			await this.poll()
			clearInterval(this.timer)
			this.timer = setInterval(this.poll, POLL_MS)
			if (this.restoring || this.showResult) return
			// The last list right away, read again from the folder
			const last = await loadRestoreList()
			if (last) this.applyList(last)
			if (!this.busy && this.status?.state !== 'running') await this.scan(last && last.dest !== last.conf_dest ? last.dest : '')
		},
		async poll() {
			const [status, job] = await Promise.all([loadStatus(), loadRestoreAll()])
			this.status = status
			// Just asked: the file still holds the last restore until the server takes the request
			if (this.pending && job?.state !== 'running') return
			this.pending = false
			this.job = jobSince(job, this.before)
			// Followed here, also when started before the page was opened: its result stays when it ends
			if (this.restoring) this.showResult = true
		},
		async loadGrid() {
			try {
				const res = await this.$openAPI.appGrid.getAppGrid()
				this.grid = (res.data.data || []).filter((app) => app.app_type === 'v2app').map((app) => ({ ...app, title: ice_i18n(app.title) }))
			}
			catch (e) {
				// The apps are named by their folder then
			}
			if (Object.keys(this.store).length) return
			try {
				const list = (await this.$openAPI.appManagement.appStore.composeAppStoreInfoList()).data.data?.list || {}
				this.store = Object.fromEntries(Object.entries(list).map(([id, app]) => [id, { title: ice_i18n(app.title), icon: app.icon }]))
			}
			catch (e) {
				// Without the App Store too
			}
		},
		applyList(list) {
			const before = this.list
			this.list = list
			if (!list) return
			// Another folder: its apps ticked as they should be
			if (list.dest !== before?.dest || !this.chosen.length) this.chosen = defaultChoice(list.apps || [])
			else this.chosen = stillChosen(this.chosen, before.apps, list.apps)
		},
		async scan(from) {
			this.error = ''
			this.showResult = false
			this.before = ''
			try {
				this.applyList(await scanRestoreList(from || undefined))
				this.picking = false
			}
			catch (e) {
				this.error = this.message(e)
			}
		},
		pickFolder(path) {
			this.scan(path)
		},
		start() {
			const fields = restoreFields(this.apps, this.chosen)
			const count = fields.RESTORE.length
			if (!count) return
			const replace = this.replacing.length
				? ` ${this.$t('{count} of them are installed here: each is replaced by its backup, after a copy of how it is now.', { count: this.replacing.length })}`
				: ''
			this.$buefy.dialog.confirm({
				title: count === 1 ? this.$t('Restore 1 app?') : this.$t('Restore {count} apps?', { count }),
				message: this.$t('Atrio puts them back one after the other from their newest backup, with their settings and their data, and starts them. It can take a while: you can close this page, the restore goes on on the server.') + escapeHtml(replace),
				confirmText: this.$t('Restore'),
				cancelText: this.$t('Cancel'),
				type: 'is-danger',
				onConfirm: () => this.restore(fields),
			})
		},
		async restore(fields) {
			this.error = ''
			this.showResult = true
			this.pending = true
			// The result of the restore before this one is not this one's
			this.before = this.job?.started || this.before || ''
			this.job = { state: 'running', current: 0, total: fields.RESTORE.length, items: [] }
			const from = this.list && this.list.dest !== this.list.conf_dest ? this.list.dest : undefined
			try {
				await restoreAllApps(fields, from)
			}
			catch (e) {
				this.error = this.message(e)
			}
			this.pending = false
			await this.poll()
			this.loadGrid()
			const done = this.summary
			if (!this.error && this.job?.state === 'done') {
				this.$buefy.toast.open({
					message: this.$t('Apps restored: {done} of {total}', { done: done.restored, total: done.total - done.skipped }),
					type: done.failed || done.foreign ? 'is-warning' : 'is-success',
					duration: 8000,
				})
			}
		},
		backToList() {
			this.showResult = false
			this.scan(this.list && this.list.dest !== this.list.conf_dest ? this.list.dest : '')
		},
		toggle(app) {
			if (!canRestore(app) || this.busy) return
			this.chosen = this.chosen.includes(app.app) ? this.chosen.filter((name) => name !== app.app) : [...this.chosen, app.app]
		},
		close() {
			this.open = false
			clearInterval(this.timer)
			this.$nextTick(() => restoreFocus(this.returnFocus))
		},
		onKey(event) {
			if (!this.open) return
			if (event.key === 'Escape' && !document.querySelector('.dialog.modal.is-active')) this.close()
			else if (event.key === 'Tab') trapTab(event, this.$refs.sheet)
		},
		message(e) {
			return e.message === 'Unknown request'
				? this.$t('This needs the latest version of the service on the server. Run the install command once more.')
				: this.$t(e.message)
		},
		title(name) {
			return appLabel(name, { grid: this.grid, listed: this.list?.apps, store: this.store }).title
		},
		icon(name) {
			return appLabel(name, { grid: this.grid, listed: this.list?.apps, store: this.store }).icon || this.$asset('@/assets/img/app/default.svg')
		},
		when(time) {
			const date = new Date(time)
			return Number.isNaN(date.getTime()) ? time : date.toLocaleString(this.$i18n.locale?.replace('_', '-'), { dateStyle: 'medium', timeStyle: 'short' })
		},
		keyText(app) {
			return KEY_REASONS[app.key] ? this.$t(KEY_REASONS[app.key]) : ''
		},
		itemText(item) {
			return {
				waiting: this.$t('Waiting'),
				running: this.$t('Restoring…'),
				ok: this.$t('Restored'),
				error: this.$t('Not restored'),
				foreign: this.$t('Needs the backup key'),
				skipped: this.$t('Left as it is'),
			}[item.state] || ''
		},
		itemIcon(item) {
			return { waiting: 'clock-outline', running: 'progress-upload', ok: 'check-circle-outline', error: 'alert-circle-outline', foreign: 'key-alert-outline', skipped: 'minus-circle-outline' }[item.state] || 'circle-outline'
		},
		openSettings() {
			this.close()
			this.$EventBus.$emit('atrio:open-settings')
		},
		openActivity() {
			this.close()
			this.$EventBus.$emit('atrio:open-activity')
		},
	},
}
</script>

<template>
	<Teleport to="body">
		<transition name="atrio-sheet">
			<div v-if="open" class="atrio-sheet-backdrop" @click.self="close">
				<aside ref="sheet" :aria-label="$t('Restore all apps')" aria-modal="true" class="atrio-sheet atrio-folders atrio-backups atrio-restore-all" role="dialog" tabindex="-1">
					<header class="atrio-sheet-head">
						<PanelBack :to="backTo" @back="close" />
						<span class="atrio-folders-icon"><b-icon icon="backup-restore" pack="mdi" /></span>
						<div class="atrio-sheet-title">
							<h2>{{ $t('Restore all apps') }}</h2>
							<p class="atrio-folders-sub">{{ $t('Starting over on a new machine: every app back from its newest backup') }}</p>
						</div>
						<button :aria-label="$t('Close')" class="atrio-icon-button" type="button" @click="close">
							<b-icon icon="close-outline" pack="casa" />
						</button>
					</header>

					<p v-if="installed === null" class="atrio-config-empty">{{ $t('Loading…') }}</p>

					<template v-else-if="!installed">
						<p>{{ $t('Backups need a small service on the server. Run this once on the machine with CasaOS, then reload the page:') }}</p>
						<InstallCommand />
					</template>

					<template v-else>
						<p v-if="error" class="atrio-backups-error" role="alert">{{ error }}</p>

						<!-- Running, or just finished -->
						<template v-if="job && (restoring || showResult)">
							<div class="atrio-restore-all-progress" aria-live="polite">
								<template v-if="restoring">
									<strong v-if="progress.app">{{ $t('Restoring {app} · {current} of {total}', { app: title(progress.app), current: progress.current, total: progress.total }) }}</strong>
									<strong v-else>{{ $t('Getting ready…') }}</strong>
									<small>{{ stepText }}</small>
								</template>
								<template v-else-if="progress?.stopped">
									<strong>{{ $t('The restore stopped before the end') }}</strong>
									<small>{{ $t('The server stopped it, for example with a restart. The apps already restored stay as they are: choose the others again.') }}</small>
								</template>
								<template v-else>
									<strong>{{ $t('Apps restored: {done} of {total}', { done: summary.restored, total: summary.total - summary.skipped }) }}</strong>
									<small>{{ [summary.failed ? (summary.failed === 1 ? $t('1 not restored') : $t('{count} not restored', { count: summary.failed })) : '', summary.foreign ? (summary.foreign === 1 ? $t('1 needs the backup key') : $t('{count} need the backup key', { count: summary.foreign })) : '', summary.skipped ? (summary.skipped === 1 ? $t('1 left as it was') : $t('{count} left as they were', { count: summary.skipped })) : '', summary.kept ? (summary.kept === 1 ? $t('1 folder already here set aside') : $t('{count} folders already here set aside', { count: summary.kept })) : ''].filter(Boolean).join(' · ') }}</small>
								</template>
								<div :class="{ 'is-failed': !restoring && (summary.failed || summary.foreign) }" class="atrio-restore-all-bar">
									<span :style="{ width: `${Math.round((restoring ? progress.share : 1) * 100)}%` }" />
								</div>
								<small v-if="restoring">{{ $t('You can close this page: the restore goes on on the server, and a push alert says when it ends.') }}</small>
							</div>

							<p v-if="!restoring && summary.foreign" class="atrio-backups-error" role="alert">
								{{ $t('Some backups were made with another backup key. Import the Atrio settings file of the old server first (Settings → Settings file), then restore those apps.') }}
							</p>

							<ul class="atrio-restore-all-items">
								<li v-for="item in job.items" :key="item.app" :class="`is-${item.state}`">
									<b-icon :icon="itemIcon(item)" pack="mdi" size="is-20" />
									<span class="atrio-folders-name">
										<strong translate="no">{{ title(item.app) }}</strong>
										<small>{{ itemText(item) }}</small>
										<small v-if="item.message" class="atrio-backups-damaged">{{ $t(item.message) }}</small>
										<small v-for="folder in item.kept || []" :key="folder" class="atrio-backups-offline">{{ $t('Its folder already here was kept as {folder}', { folder }) }}</small>
									</span>
								</li>
							</ul>

							<div v-if="!restoring" class="atrio-backups-actions atrio-restore-all-end">
								<button v-if="summary.foreign" class="atrio-button is-small" type="button" @click="openSettings">{{ $t('Open Settings') }}</button>
								<button class="atrio-button is-small" type="button" @click="openActivity">{{ $t('Open Activity') }}</button>
								<button :disabled="busy" class="atrio-button is-small" type="button" @click="backToList">{{ $t('Back to the list') }}</button>
							</div>
						</template>

						<!-- The apps in a backup folder -->
						<template v-else>
							<p>{{ $t('On a new machine, install CasaOS and Atrio, import the Atrio settings file of the old server (it holds the backup key), then put every app back here, with its settings and its data.') }}</p>

							<h4>{{ $t('Backup folder') }}</h4>
							<div class="atrio-backups-dest">
								<select :disabled="busy || !list" :value="list?.dest" class="atrio-backups-input is-mono" @change="scan($event.target.value)">
									<option v-for="folder in folders" :key="folder" :value="folder">{{ folder }}</option>
								</select>
								<button v-if="!picking" :disabled="busy" class="atrio-button is-small" type="button" @click="picking = true">{{ $t('Another folder') }}</button>
							</div>
							<BackupFolderPicker
								v-if="picking" :busy="busy" :action="$t('Look in this folder')" :note="$t('A disk or a network folder with the backups of the old server: Atrio also looks in its atrio-backups folder.')"
								start="/DATA" @cancel="picking = false" @pick="pickFolder"
							/>
							<p v-if="job?.state === 'stopped' || (job?.state === 'running' && !restoring)" class="atrio-backups-note">{{ $t('The last restore of all apps stopped before the end.') }}</p>

							<p v-if="busy && !list" class="atrio-backups-step">{{ $t('Looking for backups…') }}</p>
							<p v-else-if="busy" class="atrio-backups-step">{{ $t('Another backup is in progress') }}</p>

							<template v-if="list">
								<p v-if="!list.connected" class="atrio-backups-error" role="alert">{{ $t('This folder is not connected right now: plug in the disk or reconnect the folder, or choose another one.') }}</p>
								<p v-else-if="!apps.length" class="atrio-config-empty">{{ $t('No app backups in this folder.') }}</p>

								<div v-if="!list.has_key || anyForeign" class="atrio-restore-all-key">
									<b-icon icon="key-alert-outline" pack="mdi" size="is-20" />
									<p>
										{{ list.has_key
											? $t('Some backups were made with another backup key. Import the Atrio settings file of the old server first (Settings → Settings file), then restore those apps.')
											: $t('This server has no backup key yet: backups made on another server cannot be read until you import its Atrio settings file (Settings → Settings file).') }}
									</p>
									<button class="atrio-button is-small" type="button" @click="openSettings">{{ $t('Open Settings') }}</button>
								</div>

								<ul v-if="apps.length" class="atrio-folders-list">
									<li v-for="app in apps" :key="app.app">
										<label :class="{ 'is-disabled': !canRestore(app) }" class="atrio-folders-row atrio-restore-all-app">
											<input :checked="chosen.includes(app.app)" :disabled="busy || !canRestore(app)" type="checkbox" @change="toggle(app)">
											<img :src="icon(app.app)" alt="" class="atrio-center-app-icon" @error="$event.target.src = $asset('@/assets/img/app/default.svg')">
											<span class="atrio-folders-name">
												<strong translate="no">{{ title(app.app) }}</strong>
												<small>{{ [$t('Backup of {time}', { time: when(app.time) }), renderSize(app.incremental ? app.bytes : app.size), app.count > 1 ? $t('{count} backups', { count: app.count }) : ''].filter(Boolean).join(' · ') }}</small>
												<small v-if="app.installed" class="atrio-backups-offline">{{ $t('Installed here: ticked, it is replaced by its backup') }}</small>
												<small v-if="keyText(app)" class="atrio-backups-damaged">{{ keyText(app) }}</small>
											</span>
										</label>
									</li>
								</ul>

								<div v-if="apps.length" class="atrio-restore-all-go">
									<button :disabled="busy || !chosen.length || !list.connected" class="atrio-button is-primary" type="button" @click="start">
										{{ chosen.length === 1 ? $t('Restore 1 app') : $t('Restore {count} apps', { count: chosen.length }) }}
									</button>
									<small class="atrio-backups-note">{{ $t('One after the other, from the newest backup of each. If one fails, the others go on.') }}</small>
								</div>
							</template>
						</template>
					</template>
				</aside>
			</div>
		</transition>
	</Teleport>
</template>

<style lang="scss">
.atrio-restore-all {
	select.atrio-backups-input {
		flex: 1 1 12rem;
		min-width: 0;
		max-width: 100%;
	}
}

.atrio-restore-all-app {
	cursor: pointer;

	input {
		flex: none;
	}

	&.is-disabled {
		cursor: default;

		img,
		strong {
			opacity: 0.6;
		}
	}
}

.atrio-restore-all-key {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem 0.75rem;
	align-items: center;
	margin: 0.75rem 0;
	padding: 0.75rem;
	border-radius: 0.75rem;
	background: rgba(245, 158, 11, 0.12);
	color: #fde68a;
	font-size: 0.8125rem;

	p {
		flex: 1 1 14rem;
		min-width: 0;
	}
}

.atrio-restore-all-go {
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
	align-items: flex-start;
	margin-top: 1rem;
}

.atrio-restore-all-progress {
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
	padding: 1rem;
	border-radius: 1rem;
	background: rgba(255, 255, 255, 0.05);

	strong {
		color: inherit;
		font-size: 1rem;
		word-break: break-word;
	}
}

.atrio-restore-all-bar {
	width: 100%;
	height: 0.375rem;
	margin: 0.5rem 0 0.25rem;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.08);

	span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--atrio-accent);
		transition: width 0.6s ease;
	}

	&.is-failed span {
		background: #fbbf24;
	}
}

.atrio-restore-all-items {
	margin-top: 0.75rem !important;

	> li {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
		padding: 0.625rem 0.25rem;
		border-bottom: 1px solid rgba(255, 255, 255, 0.08);

		> .icon {
			flex: none;
			margin-top: 0.125rem;
		}

		&.is-ok > .icon {
			color: #86efac;
		}

		&.is-error > .icon {
			color: #fecaca;
		}

		&.is-foreign > .icon {
			color: #fcd34d;
		}

		&.is-waiting,
		&.is-skipped {
			opacity: 0.7;
		}
	}
}

.atrio-restore-all-end {
	flex-wrap: wrap;
	margin-top: 1rem;
}
</style>
