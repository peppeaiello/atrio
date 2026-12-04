<script>
// What fills the disk: for each disk, Docker's images, the build cache, the containers' logs, the apps'
// folders, Atrio's backups and the largest folders, as the server last read them (atrio-backup, at low
// priority, network folders left out), with a guided cleanup that only does safe things after asking:
// unused images, the build cache and very large logs. Backups and folders are never removed from here:
// they link to the backup center and to Files. Opened with `$EventBus.$emit('atrio:open-disk-usage')`,
// from the Storage widget, the settings and the command palette.
import { ice_i18n } from '@/mixins/base/common-i18n'
import { renderSize } from '@/mixins/file_utils'
import { restoreFocus, trapTab } from '@/plugins/focusTrap'
import { backupRun, backupsInstalled, escapeHtml, lastUnusedImages, loadDiskUsage, pruneBuildCache, removeImages, scanDiskUsage, trimAppLogs } from '@/plugins/appBackup'
import { cleanup, groupByDisk, isOld, isScanning, networkFolders, nextFollow, share, START_POLLS } from '@/plugins/diskUsage'
import PanelBack from '@/components/PanelBack.vue'
import { takeReturn } from '@/plugins/panelReturn'

// How often the result is read again while the server reads the disks
const POLL_MS = 3000
// Folders Files can open
const BROWSABLE = /^\/(DATA|media|mnt)(\/|$)/

export default {
	name: 'DiskUsagePanel',
	compatConfig: { MODE: 3 },
	components: { PanelBack },
	inject: { homeShowFiles: { default: null } },
	data() {
		return { backTo: null, open: false, installed: null, usage: null, scanning: false, working: '', error: '', grid: {}, expanded: {}, run: backupRun }
	},
	computed: {
		disks() {
			return groupByDisk(this.usage)
		},
		network() {
			return networkFolders(this.usage)
		},
		clean() {
			return cleanup(this.usage)
		},
		busy() {
			return this.scanning || Boolean(this.working) || Boolean(this.run.app)
		},
		// The server is reading the disks: asked from here now, or still going on since earlier
		reading() {
			return (this.scanning && !this.working) || isScanning(this.usage)
		},
		old() {
			return isOld(this.usage)
		},
		// Nothing read yet in the folders: only the disks and Docker, after a cleanup without a scan
		noFolders() {
			return this.usage && !this.usage.time
		},
		hasCleanup() {
			return this.clean.images > 0 || this.clean.buildCache > 0 || this.clean.logs.length > 0
		},
	},
	mounted() {
		this.$EventBus.$on('atrio:open-disk-usage', this.show)
		window.addEventListener('keydown', this.onKey)
	},
	beforeUnmount() {
		this.$EventBus.$off('atrio:open-disk-usage', this.show)
		window.removeEventListener('keydown', this.onKey)
		clearTimeout(this.timer)
	},
	methods: {
		size(bytes) {
			return renderSize(Math.max(0, Math.round(bytes || 0))).replace(' Bytes', ' B')
		},
		share,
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
			this.loadGrid()
			// The last scan right away; a first scan only when there is none (it can take minutes)
			this.usage = await loadDiskUsage()
			if (!this.usage) this.scan()
			else this.follow()
		},
		// The full scan runs on the server by itself: its result is read again until it is over. Just asked
		// for (`pending` tries), it is waited for even while the result does not say it runs yet.
		follow(pending = 0) {
			clearTimeout(this.timer)
			const next = nextFollow(this.usage, pending)
			if (!this.open || next === null) return
			this.timer = setTimeout(async () => {
				const usage = await loadDiskUsage()
				if (usage) this.usage = usage
				this.follow(next)
			}, POLL_MS)
		},
		close() {
			this.open = false
			clearTimeout(this.timer)
			this.$nextTick(() => restoreFocus(this.returnFocus))
		},
		onKey(event) {
			if (!this.open) return
			if (event.key === 'Escape' && !document.querySelector('.dialog.modal.is-active')) this.close()
			else if (event.key === 'Tab') trapTab(event, this.$refs.sheet)
		},
		async loadGrid() {
			try {
				const grid = (await this.$openAPI.appGrid.getAppGrid()).data.data || []
				this.grid = Object.fromEntries(grid.map((app) => [app.name, { title: typeof app.title === 'object' ? ice_i18n(app.title) : app.title || app.name, icon: app.icon }]))
			}
			catch (e) {
				// The apps' own names then
			}
		},
		title(app) {
			return this.grid[app]?.title || app
		},
		icon(app) {
			return this.grid[app]?.icon || ''
		},
		message(e) {
			return e.message === 'Unknown request'
				? this.$t('This needs the latest version of the service on the server. Run the install command once more.')
				: this.$t(e.message)
		},
		async scan(quick = false) {
			if (this.busy && !quick) return
			this.scanning = true
			// The quick read follows a cleanup: why that failed stays on screen
			if (!quick) this.error = ''
			try {
				this.usage = await scanDiskUsage(quick)
				this.follow(quick ? 0 : START_POLLS)
			}
			catch (e) {
				this.error = this.message(e)
			}
			finally {
				this.scanning = false
			}
		},
		when(time) {
			const date = new Date(time)
			return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(this.$i18n.locale?.replace('_', '-'), { dateStyle: 'medium', timeStyle: 'short' })
		},
		diskName(disk) {
			return disk.system ? this.$t('System disk') : disk.mount
		},
		level(disk) {
			return disk.percent >= 90 ? 'is-full' : disk.percent >= 80 ? 'is-high' : ''
		},
		// The lines of a disk, each with its own bar against the whole disk
		rows(disk) {
			return [
				{ key: 'images', icon: 'layers-outline', label: this.$t('App images'), bytes: disk.images, note: disk.unused > 0 ? this.$t('{size} used by no app', { size: this.size(disk.unused) }) : '' },
				{ key: 'cache', icon: 'hammer-wrench', label: this.$t('Build cache'), bytes: disk.buildCache, note: '' },
				{ key: 'logs', icon: 'text-box-outline', label: this.$t('App logs'), bytes: disk.logs, note: '' },
				{ key: 'data', icon: 'folder-outline', label: this.$t('App data'), bytes: disk.appData, note: '' },
				{ key: 'backups', icon: 'archive-outline', label: this.$t('Atrio backups'), bytes: disk.backups, note: '', action: 'backups' },
			].filter((row) => row.bytes > 0)
		},
		toggle(key) {
			this.expanded = { ...this.expanded, [key]: !this.expanded[key] }
		},
		canBrowse(path) {
			return Boolean(this.homeShowFiles) && BROWSABLE.test(path)
		},
		browse(path) {
			this.close()
			this.homeShowFiles(path)
		},
		openBackups() {
			this.close()
			this.$EventBus.$emit('atrio:open-backup-center')
		},
		// Asks, does it, says how much it freed and reads Docker's part again
		confirm({ title, message, confirm, work, done }) {
			this.$buefy.dialog.confirm({
				title,
				message,
				confirmText: confirm,
				cancelText: this.$t('Cancel'),
				type: 'is-danger',
				onConfirm: async () => {
					this.working = title
					this.error = ''
					try {
						const freed = await work()
						this.$buefy.toast.open({ message: done(freed), type: 'is-success', duration: 6000 })
					}
					catch (e) {
						this.error = this.message(e)
					}
					finally {
						this.working = ''
						await this.scan(true)
					}
				},
			})
		},
		askImages() {
			this.confirm({
				title: this.$t('Remove every unused image?'),
				message: this.$t('{count} images that no app uses are removed, {size} in all. Apps are not touched; going back to one of these versions, for example by restoring an old backup, downloads it again.', { count: this.clean.imageCount, size: this.size(this.clean.images) }),
				confirm: this.$t('Remove'),
				// The images on the server's list, checked again there: one in use since is never removed
				work: async () => {
					const ids = (await lastUnusedImages()).map((image) => image.id)
					if (!ids.length) return 0
					return (await removeImages(ids)).freed
				},
				done: (freed) => (freed > 0 ? this.$t('Unused images removed, {size} freed', { size: this.size(freed) }) : this.$t('Unused images removed')),
			})
		},
		askCache() {
			this.confirm({
				title: this.$t('Clear the build cache?'),
				message: this.$t('Docker keeps it to build images again faster ({size}). Apps from the App Store never need it; an image you build yourself takes longer the next time.', { size: this.size(this.clean.buildCache) }),
				confirm: this.$t('Clear'),
				work: pruneBuildCache,
				done: (freed) => (freed > 0 ? this.$t('Build cache cleared, {size} freed', { size: this.size(freed) }) : this.$t('Build cache cleared')),
			})
		},
		askLogs(log) {
			// The dialog's title is text, its message and the toast are HTML
			const title = escapeHtml(this.title(log.app))
			this.confirm({
				title: this.$t('Clear the logs of {app}?', { app: this.title(log.app) }),
				message: this.$t('The log Docker keeps for {app} is emptied ({size}) while the app keeps running: the lines written so far are gone, also from the Logs tab, and new ones start from now. The app itself is not touched. If the logs grow this big again, the app is likely repeating an error, or its log size can be limited in Docker.', { app: title, size: this.size(log.bytes) }),
				confirm: this.$t('Clear'),
				work: () => trimAppLogs(log.app),
				done: (freed) => this.$t('Logs of {app} cleared, {size} freed', { app: title, size: this.size(freed) }),
			})
		},
	},
}
</script>

<template>
	<Teleport to="body">
		<transition name="atrio-sheet">
			<div v-if="open" class="atrio-sheet-backdrop" @click.self="close">
				<aside ref="sheet" :aria-label="$t('What fills the disk')" aria-modal="true" class="atrio-sheet atrio-space" role="dialog" tabindex="-1">
					<header class="atrio-sheet-head">
						<PanelBack :to="backTo" @back="close" />
						<span class="atrio-space-icon"><b-icon icon="chart-donut" pack="mdi" /></span>
						<div class="atrio-sheet-title">
							<h2>{{ $t('What fills the disk') }}</h2>
							<p class="atrio-space-sub">{{ $t('What takes the space on each disk, and what can be cleaned up safely') }}</p>
						</div>
						<button :aria-label="$t('Close')" class="atrio-icon-button" type="button" @click="close">
							<b-icon icon="close-outline" pack="casa" />
						</button>
					</header>

					<p v-if="installed === null" class="atrio-config-empty">{{ $t('Loading…') }}</p>
					<p v-else-if="!installed" class="atrio-config-empty">{{ $t('This needs the service on the server. Run the install command on the server.') }}</p>

					<template v-else>
						<div class="atrio-space-when">
							<span v-if="reading">{{ $t('Reading the disks at low priority… On big disks this takes a few minutes.') }}</span>
							<span v-else-if="usage?.time" :class="{ 'is-old': old }">{{ $t('Read on {time}', { time: when(usage.time) }) }}<template v-if="usage.partial"> · {{ $t('not finished in time: some folders are missing') }}</template></span>
							<span v-else-if="usage">{{ $t('The folders have not been read yet.') }}</span>
							<button :disabled="busy || reading" class="atrio-button is-small" type="button" @click="scan(false)">
								<b-icon icon="refresh" pack="mdi" size="is-16" />{{ reading ? $t('Reading…') : usage ? $t('Read again') : $t('Read the disks') }}
							</button>
						</div>
						<p v-if="error" class="atrio-space-error" role="alert">{{ error }}</p>
						<p v-if="!usage && !reading" class="atrio-config-empty">{{ $t('Nothing read yet.') }}</p>

						<section v-for="disk in disks" :key="disk.mount" class="atrio-space-disk">
							<div class="atrio-space-disk-head">
								<b-icon :icon="disk.system ? 'harddisk' : 'database-outline'" pack="mdi" size="is-20" />
								<strong :title="disk.mount">{{ diskName(disk) }}</strong>
								<span>{{ $t('{used} of {total} used · {free} free', { used: size(disk.used), total: size(disk.size), free: size(disk.avail) }) }}</span>
							</div>
							<div :aria-label="$t('{n}% used', { n: disk.percent })" :class="level(disk)" class="atrio-space-meter" role="img">
								<span :style="{ width: `${disk.percent}%` }" />
							</div>

							<ul class="atrio-space-rows">
								<li v-for="row in rows(disk)" :key="row.key">
									<b-icon :icon="row.icon" pack="mdi" size="is-16" />
									<span class="atrio-space-label">
										{{ row.label }}
										<small v-if="row.note">{{ row.note }}</small>
									</span>
									<span class="atrio-space-value">{{ size(row.bytes) }}</span>
									<span aria-hidden="true" class="atrio-space-bar"><i :style="{ width: `${Math.max(1, share(row.bytes, disk) * 100)}%` }" /></span>
									<button v-if="row.action === 'backups'" class="atrio-space-link" type="button" @click="openBackups">{{ $t('Backup center') }}</button>
								</li>
								<li v-if="!rows(disk).length && !noFolders" class="atrio-space-none">{{ $t('Nothing from the apps on this disk.') }}</li>
							</ul>

							<template v-if="disk.apps.length">
								<button :aria-expanded="!!expanded[`apps:${disk.mount}`]" class="atrio-space-more" type="button" @click="toggle(`apps:${disk.mount}`)">
									<b-icon :icon="expanded[`apps:${disk.mount}`] ? 'chevron-up' : 'chevron-down'" pack="mdi" size="is-16" />{{ $t('Each app ({count})', { count: disk.apps.length }) }}
								</button>
								<ul v-if="expanded[`apps:${disk.mount}`]" class="atrio-space-list">
									<template v-for="app in disk.apps" :key="app.app">
										<li>
											<img v-if="icon(app.app)" :src="icon(app.app)" alt="" class="atrio-space-app-icon" @error="grid[app.app].icon = ''">
											<b-icon v-else icon="application-outline" pack="mdi" size="is-16" />
											<span class="atrio-space-label" translate="no">
												{{ title(app.app) }}
												<small translate="yes">
													<template v-if="app.logs > 0">{{ $t('logs {size}', { size: size(app.logs) }) }}</template>
													<template v-if="app.shared">{{ app.logs > 0 ? ' · ' : '' }}{{ $t('shares a folder with other apps') }}</template>
												</small>
											</span>
											<span class="atrio-space-value">{{ size(app.bytes + app.logs) }}</span>
											<!-- Its folders on this disk, with their paths: what the total is made of -->
											<button
												v-if="app.folders.length" :aria-expanded="!!expanded[`app:${disk.mount}:${app.app}`]"
												:aria-label="$t('Folders of {app}', { app: title(app.app) })" :title="$t('Folders of {app}', { app: title(app.app) })"
												class="atrio-space-open" type="button" @click="toggle(`app:${disk.mount}:${app.app}`)"
											>
												<b-icon :icon="expanded[`app:${disk.mount}:${app.app}`] ? 'chevron-up' : 'chevron-down'" pack="mdi" size="is-16" />
											</button>
										</li>
										<template v-if="expanded[`app:${disk.mount}:${app.app}`]">
											<li v-for="folder in app.folders" :key="folder.path" class="is-inner">
												<span :title="folder.path" class="atrio-space-label atrio-space-path" translate="no">
													{{ folder.path }}
													<small v-if="folder.shared" translate="yes">{{ $t('also used by other apps') }}</small>
												</span>
												<span class="atrio-space-value">{{ folder.bytes >= 0 ? size(folder.bytes) : $t('not read') }}</span>
												<button v-if="canBrowse(folder.path)" :aria-label="$t('Open in Files')" :title="$t('Open in Files')" class="atrio-space-open" type="button" @click="browse(folder.path)">
													<b-icon icon="folder-open-outline" pack="mdi" size="is-16" />
												</button>
											</li>
										</template>
									</template>
								</ul>
							</template>

							<template v-if="disk.folders.length">
								<button :aria-expanded="!!expanded[`folders:${disk.mount}`]" class="atrio-space-more" type="button" @click="toggle(`folders:${disk.mount}`)">
									<b-icon :icon="expanded[`folders:${disk.mount}`] ? 'chevron-up' : 'chevron-down'" pack="mdi" size="is-16" />{{ $t('Largest folders in {folders}', { folders: disk.roots.join(', ') }) }}
								</button>
								<ul v-if="expanded[`folders:${disk.mount}`]" class="atrio-space-list">
									<template v-for="folder in disk.folders" :key="folder.path">
										<li>
											<b-icon icon="folder-outline" pack="mdi" size="is-16" />
											<span :title="folder.path" class="atrio-space-label atrio-space-path" translate="no">{{ folder.path }}</span>
											<span class="atrio-space-value">{{ size(folder.bytes) }}</span>
											<button v-if="canBrowse(folder.path)" :aria-label="$t('Open in Files')" :title="$t('Open in Files')" class="atrio-space-open" type="button" @click="browse(folder.path)">
												<b-icon icon="folder-open-outline" pack="mdi" size="is-16" />
											</button>
										</li>
										<li v-for="inner in folder.inside" :key="inner.path" class="is-inner">
											<span :title="inner.path" class="atrio-space-label atrio-space-path" translate="no">{{ inner.path.slice(folder.path.length + 1) }}</span>
											<span class="atrio-space-value">{{ size(inner.bytes) }}</span>
											<button v-if="canBrowse(inner.path)" :aria-label="$t('Open in Files')" :title="$t('Open in Files')" class="atrio-space-open" type="button" @click="browse(inner.path)">
												<b-icon icon="folder-open-outline" pack="mdi" size="is-16" />
											</button>
										</li>
									</template>
								</ul>
							</template>
							<p v-if="disk.slow.length" class="atrio-space-note">{{ $t('Too slow to read, left out: {folders}', { folders: disk.slow.join(', ') }) }}</p>
						</section>

						<p v-if="network.length" class="atrio-space-note">{{ $t('Network folders are not read, so that a share that does not answer cannot hold the scan: {folders}', { folders: network.join(', ') }) }}</p>
						<p v-if="disks.length" class="atrio-space-note">{{ $t('Some space is counted twice: the apps\' data and the backups are also inside the largest folders.') }}</p>

						<section v-if="usage" class="atrio-space-clean">
							<h3>{{ $t('Free up space') }}</h3>
							<p v-if="!hasCleanup" class="atrio-space-none">{{ $t('Nothing that can be removed safely right now.') }}</p>
							<ul class="atrio-space-steps">
								<li v-if="clean.images > 0">
									<span class="atrio-space-label">
										{{ $t('Unused app images') }}
										<small>{{ clean.imageCount === 1 ? $t('1 image, {size}: an old version left after an update or an uninstall', { size: size(clean.images) }) : $t('{count} images, {size}: old versions left after updates and uninstalls', { count: clean.imageCount, size: size(clean.images) }) }}</small>
									</span>
									<button :disabled="busy" class="atrio-button is-small" type="button" @click="askImages">{{ $t('Remove') }}</button>
								</li>
								<li v-if="clean.buildCache > 0">
									<span class="atrio-space-label">
										{{ $t('Build cache') }}
										<small>{{ $t('{size}, only used to build images again', { size: size(clean.buildCache) }) }}</small>
									</span>
									<button :disabled="busy" class="atrio-button is-small" type="button" @click="askCache">{{ $t('Clear') }}</button>
								</li>
								<li v-for="log in clean.logs" :key="log.app">
									<span class="atrio-space-label">
										{{ $t('Logs of {app}', { app: title(log.app) }) }}
										<small>{{ $t('{size}: very large for a log', { size: size(log.bytes) }) }}</small>
									</span>
									<button :disabled="busy" class="atrio-button is-small" type="button" @click="askLogs(log)">{{ $t('Clear') }}</button>
								</li>
								<li>
									<span class="atrio-space-label">
										{{ $t('Old backups') }}
										<small>{{ $t('Delete the ones you no longer need in the backup center: nothing is deleted from here.') }}</small>
									</span>
									<button class="atrio-button is-small" type="button" @click="openBackups">{{ $t('Open') }}</button>
								</li>
								<li>
									<span class="atrio-space-label">
										{{ $t('Large folders') }}
										<small>{{ $t('Open them in Files from the list above and decide what to keep.') }}</small>
									</span>
								</li>
							</ul>
						</section>
					</template>
				</aside>
			</div>
		</transition>
	</Teleport>
</template>

<style lang="scss">
.atrio-space {
	width: min(40rem, calc(100% - 2rem));

	// A fixed title: on a phone it wraps instead of being cut, like the backup panels
	.atrio-sheet-head .atrio-sheet-title h2 {
		white-space: normal;
	}

	h3 {
		margin: 0 0 0.5rem;
		color: var(--atrio-text);
		font-size: 0.9375rem;
		font-weight: 600;
	}
}

.atrio-space-icon {
	display: grid;
	place-items: center;
	width: 3.75rem;
	height: 3.75rem;
	border-radius: 1.125rem;
	background: rgba(10, 165, 196, 0.16);
	color: #a5f3fc;

	.icon {
		width: 2rem;
		height: 2rem;
		font-size: 2rem;
	}
}

.atrio-space-sub,
.atrio-space-note {
	color: var(--atrio-text-muted);
	font-size: 0.8125rem;
}

.atrio-space-note {
	font-size: 0.75rem;
	word-break: break-word;
}

.atrio-space-when {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem 0.75rem;
	align-items: center;
	justify-content: space-between;
	color: var(--atrio-text-soft);
	font-size: 0.8125rem;

	.is-old {
		color: var(--atrio-warn-text);
	}

	.atrio-button .icon {
		margin-right: 0.25rem;
	}
}

.atrio-space-error {
	padding: 0.5rem 0.75rem;
	border-radius: 0.5rem;
	background: rgba(248, 113, 113, 0.15);
	color: #fecaca;
	font-size: 0.8125rem;
}

.atrio-space-disk,
.atrio-space-clean {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	padding: 0.875rem 1rem;
	border-radius: 0.875rem;
	background: rgba(255, 255, 255, 0.05);
}

.atrio-space-disk-head {
	display: flex;
	flex-wrap: wrap;
	gap: 0.25rem 0.5rem;
	align-items: center;
	color: var(--atrio-text-soft);
	font-size: 0.8125rem;

	strong {
		min-width: 0;
		overflow: hidden;
		color: var(--atrio-text);
		font-size: 0.9375rem;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	> span {
		margin-left: auto;
		font-variant-numeric: tabular-nums;
	}
}

.atrio-space-meter {
	height: 10px;
	overflow: hidden;
	border-radius: 5px;
	background: rgba(255, 255, 255, 0.1);

	span {
		display: block;
		height: 100%;
		border-radius: 5px;
		background: var(--atrio-accent);
	}

	&.is-high span {
		background: var(--atrio-warn);
	}

	&.is-full span {
		background: #f87171;
	}
}

.atrio-space-rows,
.atrio-space-list,
.atrio-space-steps {
	margin: 0;
	padding: 0;
	list-style: none;

	li {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.625rem;
		align-items: center;
		padding: 0.4375rem 0;
		border-bottom: 1px solid rgba(255, 255, 255, 0.06);
		color: var(--atrio-text);
		font-size: 0.875rem;

		&:last-child {
			border-bottom: 0;
		}

		> .icon {
			flex: none;
			color: var(--atrio-text-soft);
		}
	}
}

.atrio-space-label {
	flex: 1;
	min-width: 0;

	small {
		display: block;
		color: var(--atrio-text-muted);
		font-size: 0.75rem;
	}
}

.atrio-space-path {
	overflow: hidden;
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 0.8125rem;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.atrio-space-value {
	flex: none;
	font-variant-numeric: tabular-nums;
	text-align: right;
}

// Each line's share of the whole disk, on its own line under the label
.atrio-space-bar {
	flex: 0 0 100%;
	height: 4px;
	overflow: hidden;
	border-radius: 2px;
	background: rgba(255, 255, 255, 0.06);

	i {
		display: block;
		height: 100%;
		border-radius: 2px;
		background: #0aa5c4;
	}
}

.atrio-space-list li.is-inner {
	padding-left: 1.625rem;
	color: var(--atrio-text-soft);
}

.atrio-space-app-icon {
	flex: none;
	width: 1.25rem;
	height: 1.25rem;
	border-radius: 0.3125rem;
	object-fit: cover;
}

.atrio-space-link,
.atrio-space-more,
.atrio-space-open {
	display: inline-flex;
	gap: 0.25rem;
	align-items: center;
	padding: 0.125rem 0;
	border: 0;
	background: none;
	color: var(--atrio-text-soft);
	font: inherit;
	font-size: 0.8125rem;
	cursor: pointer;

	&:hover {
		color: var(--atrio-text);
	}
}

.atrio-space-link {
	color: var(--atrio-accent);
}

.atrio-space-more {
	align-self: flex-start;
}

.atrio-space-open {
	flex: none;
	padding: 0.125rem;
}

.atrio-space-none {
	color: var(--atrio-text-muted) !important;
	font-size: 0.8125rem !important;
}

.atrio-space-steps li {
	flex-wrap: nowrap;

	.atrio-button {
		flex: none;
	}
}
</style>
