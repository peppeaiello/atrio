<script>
// Backup center: every app and folder that can be saved on one page, with whether it is protected by a
// schedule, its last backup and result, the space the backups use and the jobs running now. It changes
// nothing itself: a row opens the panel that already exists for it (the Backup tab of the app, or Folder
// backups). Opened with `$EventBus.$emit('atrio:open-backup-center')`, from the settings and the command palette.
import { copyText } from '@/plugins/copyText'
import { renderSize } from '@/mixins/file_utils'
import { restoreFocus, trapTab } from '@/plugins/focusTrap'
import { ice_i18n } from '@/mixins/base/common-i18n'
import { backupRun, backupsInstalled, loadFolderIndex, loadOverview, loadStatus, scanOverview } from '@/plugins/appBackup'
import InstallCommand from '@/components/InstallCommand.vue'
import PanelBack from '@/components/PanelBack.vue'
import { openWithReturn, takeReturn } from '@/plugins/panelReturn'

const POLL_MS = 3000
const STEPS = {
	scanning: 'Measuring the folders…',
	preparing: 'Getting ready…',
	compose: 'Downloading Docker Compose…',
	checking: 'Checking…',
	stopping: 'Stopping the app…',
	archiving: 'Saving the files…',
	uploading: 'Sending the backup to its folder…',
	downloading: 'Getting the backup from its folder…',
	restoring: 'Putting the files back…',
	starting: 'Starting the app…',
	waiting: 'Waiting for an automatic backup to finish…',
	pulling: 'Downloading the new version…',
	recreating: 'Starting the new version…',
	verifying: 'Checking the backups…',
	fetching: 'Downloading restic, the backup program…',
	removing: 'Deleting the backup…',
	cleaning: 'Freeing the space of old backups…',
}
// What a job is called; the others (looking around the server) are not jobs
const JOBS = { backup: 'Backup', 'folder-backup': 'Backup', restore: 'Restore', 'folder-restore': 'Restore', 'update-app': 'Update', 'restore-all': 'Restore all apps' }
const STATE_ORDER = { failed: 0, never: 1, hand: 2, protected: 3 }

export default {
	name: 'BackupCenter',
	compatConfig: { MODE: 3 },
	components: { PanelBack, InstallCommand },
	data() {
		return {
			backTo: null,
			open: false,
			installed: null,
			overview: null,
			folderIndex: null,
			// The apps of the dashboard: their title, icon and state, to open their panel
			grid: [],
			status: null,
			error: '',
			run: backupRun,
		}
	},
	computed: {
		busy() {
			return Boolean(this.run.app)
		},
		// The job running now: one at a time on the server, started here or by a schedule
		job() {
			const now = this.run.app ? { app: this.run.app, action: this.run.action, step: this.run.step } : (this.status?.state === 'running' ? this.status : null)
			return now && JOBS[now.action] ? now : null
		},
		jobText() {
			if (!this.job) return ''
			if (this.job.action === 'restore-all') return `${this.$t('Restore all apps')}: ${this.$t(STEPS[this.job.step] || 'Getting ready…')}`
			const what = this.job.app === 'atrio' ? this.$t('Folders') : this.appTitle(this.job.app)
			return `${what} · ${this.$t(JOBS[this.job.action])}: ${this.$t(STEPS[this.job.step] || 'Getting ready…')}`
		},
		connected() {
			return this.overview?.connected !== false && this.folderIndex?.connected !== false
		},
		appRows() {
			return (this.overview?.apps || []).map((item) => {
				const listed = this.grid.find((app) => app.name === item.app)
				return this.row({
					key: `app:${item.app}`,
					name: this.appTitle(item.app),
					icon: listed?.icon || this.$asset('@/assets/img/app/default.svg'),
					schedule: item.schedule,
					count: item.count,
					bytes: item.bytes,
					last: item.last_time,
					target: listed || { name: item.app, title: item.app, status: '', icon: '' },
				})
			}).sort(this.byState)
		},
		folderRows() {
			return (this.folderIndex?.folders || []).map((folder) => {
				const backups = folder.backups || []
				return this.row({
					key: `folder:${folder.job}`,
					name: folder.path.split('/').filter(Boolean).pop() || folder.path,
					path: folder.path,
					schedule: folder.schedule,
					count: backups.length,
					bytes: backups.reduce((sum, backup) => sum + (backup.size || 0), 0),
					last: backups[0]?.time || '',
					added: folder.added,
					missing: !folder.present,
					target: folder.added ? folder.path : '',
				})
			}).sort(this.byState)
		},
		rows() {
			return [...this.appRows, ...this.folderRows]
		},
		protectedCount() {
			return this.rows.filter((row) => row.state === 'protected').length
		},
		used() {
			return this.rows.reduce((sum, row) => sum + row.bytes, 0)
		},
		free() {
			return this.overview?.free ?? this.folderIndex?.free ?? 0
		},
		loaded() {
			return Boolean(this.overview || this.folderIndex)
		},
	},
	watch: {
		// A job just ended: what the lists say has changed
		async job(now, before) {
			if (before && !now && this.open && this.installed) {
				this.overview = await loadOverview()
				this.folderIndex = await loadFolderIndex()
			}
		},
	},
	mounted() {
		this.$EventBus.$on('atrio:open-backup-center', this.show)
		window.addEventListener('keydown', this.onKey)
	},
	beforeUnmount() {
		this.$EventBus.$off('atrio:open-backup-center', this.show)
		window.removeEventListener('keydown', this.onKey)
		clearInterval(this.timer)
	},
	methods: {
		renderSize,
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
			this.installed = await backupsInstalled()
			if (!this.installed) return
			clearInterval(this.timer)
			this.timer = setInterval(async () => {
				this.status = await loadStatus()
			}, POLL_MS)
			this.status = await loadStatus()
			this.loadGrid()
			// The last known lists right away, measured again in the background
			this.overview = await loadOverview()
			this.folderIndex = await loadFolderIndex()
			if (this.busy || this.status?.state === 'running') return
			try {
				const fresh = await scanOverview()
				this.overview = fresh.overview
				this.folderIndex = fresh.folders
			}
			catch (e) {
				// Another job started in the meantime: its progress is shown, and the lists are read when it ends
				if (e.message !== 'Another backup is in progress') this.error = this.message(e)
			}
		},
		async loadGrid() {
			try {
				const res = await this.$openAPI.appGrid.getAppGrid()
				this.grid = (res.data.data || []).filter((app) => app.app_type === 'v2app').map((app) => ({
					...app,
					icon: app.icon || this.$asset('@/assets/img/app/default.svg'),
				}))
			}
			catch (e) {
				// The apps are listed by their folder name then
			}
		},
		close() {
			this.open = false
			clearInterval(this.timer)
			this.$nextTick(() => restoreFocus(this.returnFocus))
		},
		onKey(event) {
			if (!this.open) return
			// Escape closes the dialogs on top first (Buefy handles those)
			if (event.key === 'Escape' && !document.querySelector('.dialog.modal.is-active')) this.close()
			else if (event.key === 'Tab') trapTab(event, this.$refs.sheet)
		},
		message(e) {
			// A service older than this version does not know this request
			return e.message === 'Unknown request'
				? this.$t('This needs the latest version of the service on the server. Run the install command once more.')
				: this.$t(e.message)
		},
		appTitle(name) {
			const listed = this.grid.find((app) => app.name === name)
			return (listed && ice_i18n(listed.title)) || name
		},
		// One line of the list: how protected it is, and what to say about its last backup
		row(item) {
			const schedule = item.schedule
			let state = 'never'
			if (item.added === false) state = item.count ? 'hand' : 'never'
			else if (schedule?.last_error) state = 'failed'
			else if (schedule) state = 'protected'
			else if (item.count) state = 'hand'
			return { ...item, state, plan: this.planText(schedule) }
		},
		byState(a, b) {
			return STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.name.localeCompare(b.name)
		},
		planText(plan) {
			if (!plan) return ''
			const time = plan.time
			const text = plan.every === 'weekly'
				? this.$t('every {day} at {time}', { day: this.dayName(plan.day), time })
				: this.$t('every day at {time}', { time })
			return `${text.replace(/^./, (c) => c.toUpperCase())} · ${this.$t('keeps the last {count}', { count: plan.keep })}`
		},
		dayName(day) {
			return new Date(2024, 0, day).toLocaleDateString(this.$i18n.locale?.replace('_', '-'), { weekday: 'long' })
		},
		stateText(row) {
			if (row.added === false) return this.$t('No longer backed up')
			return {
				protected: this.$t('Protected by a schedule'),
				hand: this.$t('By hand only'),
				never: this.$t('Never saved'),
				failed: this.$t('Last automatic backup failed'),
			}[row.state]
		},
		when(time) {
			const date = new Date(time)
			return Number.isNaN(date.getTime()) ? time : date.toLocaleString(this.$i18n.locale?.replace('_', '-'), { dateStyle: 'medium', timeStyle: 'short' })
		},
		count(n) {
			return n === 1 ? this.$t('1 backup') : this.$t('{count} backups', { count: n })
		},
		lastText(row) {
			if (row.state === 'failed') return this.$t('The automatic backup of {time} failed: {reason}', { time: this.when(row.schedule.last_time), reason: this.$t(row.schedule.last_error) })
			if (row.last) return this.$t('Last backup: {time}', { time: this.when(row.last) })
			// "No backups" is already the badge; a schedule that has not run yet says it here
			return row.state === 'never' ? '' : this.$t('No backup yet')
		},
		// Opens the panel that already exists for it
		go(row) {
			this.close()
			if (row.key.startsWith('app:')) openWithReturn(this.$EventBus, ['atrio:open-app', row.target, 'backup'], ['atrio:open-backup-center'], 'Backup center', this.backTo)
			else openWithReturn(this.$EventBus, ['atrio:open-folder-backups', row.target || undefined], ['atrio:open-backup-center'], 'Backup center', this.backTo)
		},
		openRestoreAll() {
			this.close()
			openWithReturn(this.$EventBus, ['atrio:open-restore-all'], ['atrio:open-backup-center'], 'Backup center', this.backTo)
		},
		// The key that opens every backup, in Settings next to the settings file
		openKey() {
			this.close()
			this.$EventBus.$emit('atrio:open-settings', 'backup')
		},
	},
}
</script>

<template>
	<Teleport to="body">
		<transition name="atrio-sheet">
			<div v-if="open" class="atrio-sheet-backdrop" @click.self="close">
				<aside ref="sheet" :aria-label="$t('Backup center')" aria-modal="true" class="atrio-sheet atrio-folders atrio-backups atrio-center" role="dialog" tabindex="-1">
					<header class="atrio-sheet-head">
						<PanelBack :to="backTo" @back="close" />
						<span class="atrio-folders-icon"><b-icon icon="shield-check-outline" pack="mdi" /></span>
						<div class="atrio-sheet-title">
							<h2>{{ $t('Backup center') }}</h2>
							<p class="atrio-folders-sub">{{ $t('Every app and folder, what is protected and the space the backups use') }}</p>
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
						<p v-if="job" aria-live="polite" class="atrio-backups-step">{{ jobText }}</p>
						<p v-else-if="busy" class="atrio-backups-step">{{ $t('Measuring the folders…') }}</p>

						<p v-if="!loaded" class="atrio-config-empty">{{ $t('Loading…') }}</p>

						<template v-else>
							<dl class="atrio-center-stats">
								<div class="atrio-sheet-stat">
									<dt>{{ $t('Protected') }}</dt>
									<dd>{{ $t('{done} of {total}', { done: protectedCount, total: rows.length }) }}</dd>
								</div>
								<div class="atrio-sheet-stat">
									<dt>{{ $t('Space used') }}</dt>
									<dd>{{ renderSize(used) }}</dd>
								</div>
								<div class="atrio-sheet-stat">
									<dt>{{ $t('Free in the backup folder') }}</dt>
									<dd>{{ connected ? renderSize(free) : '—' }}</dd>
								</div>
							</dl>
							<p v-if="!connected" class="atrio-backups-error" role="alert">{{ $t('This folder is not connected right now: plug in the disk or reconnect the folder, or choose another one.') }}</p>

							<div class="atrio-center-restore">
								<span>{{ $t('Every backup opens only with this server\'s backup key: keep a copy somewhere else.') }}</span>
								<button class="atrio-button is-small" type="button" @click="openKey">
									<b-icon icon="key-outline" pack="mdi" size="is-16" />
									{{ $t('Backup key') }}
								</button>
							</div>
							<div class="atrio-center-restore">
								<span>{{ $t('New machine? Put every app back from its backups at once.') }}</span>
								<button class="atrio-button is-small" type="button" @click="openRestoreAll">
									<b-icon icon="backup-restore" pack="mdi" size="is-16" />
									{{ $t('Restore all apps') }}
								</button>
							</div>

							<p v-if="!rows.length" class="atrio-config-empty">{{ $t('Nothing to back up yet. Install an app, or add a folder in Folder backups.') }}</p>

							<template v-for="section in [{ id: 'apps', title: $t('Apps'), list: appRows }, { id: 'folders', title: $t('Folders'), list: folderRows }]" :key="section.id">
								<template v-if="section.list.length">
									<h4>{{ section.title }}</h4>
									<ul class="atrio-folders-list">
										<li v-for="row in section.list" :key="row.key">
											<button class="atrio-folders-row" type="button" @click="go(row)">
												<img v-if="row.icon" :src="row.icon" alt="" class="atrio-center-app-icon" @error="$event.target.src = $asset('@/assets/img/app/default.svg')">
												<b-icon v-else :icon="row.missing ? 'folder-alert-outline' : 'folder-outline'" pack="mdi" size="is-20" />
												<span class="atrio-folders-name">
													<strong translate="no">{{ row.name }}</strong>
													<small v-if="row.path" class="is-mono">{{ row.path }}</small>
													<small>
														<span :class="['atrio-center-state', `is-${row.state}`]">{{ stateText(row) }}</span>
														{{ [row.plan, row.count ? count(row.count) : '', row.bytes ? renderSize(row.bytes) : ''].filter(Boolean).join(' · ') }}
													</small>
													<small v-if="lastText(row)" :class="{ 'atrio-backups-damaged': row.state === 'failed' }">{{ lastText(row) }}</small>
													<small v-if="row.missing" class="atrio-backups-offline">{{ $t('Not there right now: plug in its disk or reconnect it') }}</small>
												</span>
												<b-icon icon="chevron-right" pack="mdi" size="is-20" />
											</button>
										</li>
									</ul>
								</template>
							</template>
						</template>
					</template>
				</aside>
			</div>
		</transition>
	</Teleport>
</template>

<style lang="scss">
.atrio-center-stats {
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 0.5rem;
	margin: 0.75rem 0 0.25rem;

	> .atrio-sheet-stat {
		padding: 0.75rem 0.875rem;
	}

	dt {
		color: var(--atrio-text-muted);
		font-size: 0.75rem;
	}

	// The values stay on one line when a label wraps
	dd {
		margin-top: auto;
		font-size: 1.0625rem;
		font-weight: 600;
	}
}

.atrio-center-restore {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem 0.75rem;
	align-items: center;
	justify-content: space-between;
	margin-top: 0.5rem;
	color: var(--atrio-text-muted);
	font-size: 0.8125rem;

	.atrio-button {
		display: inline-flex;
		gap: 0.375rem;
		align-items: center;
	}
}

.atrio-center-app-icon {
	flex: none;
	width: 1.5rem;
	height: 1.5rem;
	border-radius: 0.375rem;
	object-fit: cover;
}

.atrio-center-state {
	display: inline-block;
	max-width: 100%;
	margin-right: 0.25rem;
	padding: 0 0.5rem;
	overflow: hidden;
	text-overflow: ellipsis;
	vertical-align: middle;
	white-space: nowrap;
	border-radius: 999px;
	font-size: 0.75rem;
	font-weight: 600;

	&.is-protected {
		background: rgba(34, 197, 94, 0.18);
		color: #86efac;
	}

	&.is-hand {
		background: rgba(139, 92, 246, 0.18);
		color: #ddd6fe;
	}

	&.is-never {
		background: rgba(245, 158, 11, 0.18);
		color: #fcd34d;
	}

	&.is-failed {
		background: rgba(248, 113, 113, 0.18);
		color: #fecaca;
	}
}

@media (max-width: 640px) {
	.atrio-center-stats {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}
</style>
