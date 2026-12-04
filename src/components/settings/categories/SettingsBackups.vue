<script>
// Settings → Backup, top of the page: the one backup folder of this server (for apps and folders alike, also
// chosen in the backup panels) and the way to the backup panels. The settings file and the backup key follow
// it on the same page (SettingsBackup.vue, BackupKey.vue).
import BackupFolderPicker from '@/components/home/BackupFolderPicker.vue'
import InstallCommand from '@/components/InstallCommand.vue'
import { renderSize } from '@/mixins/file_utils'
import { backupRun, backupsInstalled, loadFolderIndex, saveDestination, scanFolders } from '@/plugins/appBackup'
import { openWithReturn } from '@/plugins/panelReturn'

const PANELS = [
	{ id: 'center', icon: 'shield-check-outline', title: 'Backup center', note: 'Every app and folder, what is protected and the space the backups use', open: ['atrio:open-backup-center'] },
	{ id: 'folders', icon: 'folder-sync-outline', title: 'Folder backups', note: 'Documents, photos and other folders, by hand or on a schedule', open: ['atrio:open-folder-backups'] },
	{ id: 'restore', icon: 'backup-restore', title: 'Restore all apps', note: 'On a new machine, every app back with its settings and its data', open: ['atrio:open-restore-all'] },
]

export default {
	name: 'SettingsBackups',
	compatConfig: { MODE: 3 },
	components: { BackupFolderPicker, InstallCommand },
	emits: ['leave'],
	data() {
		return { installed: null, index: null, picking: false, error: '', run: backupRun, panels: PANELS }
	},
	computed: {
		busy() {
			return Boolean(this.run.app)
		},
		connected() {
			return this.index?.connected !== false
		},
		isDefaultDest() {
			return this.index?.dest === this.index?.default_dest
		},
	},
	async mounted() {
		this.installed = await backupsInstalled()
		if (!this.installed) return
		// What the server listed last; listed once now if it never has
		this.index = await loadFolderIndex()
		if (!this.index && !this.busy) {
			try {
				this.index = await scanFolders()
			}
			catch (e) {
				this.error = this.message(e)
			}
		}
	},
	methods: {
		renderSize,
		message(e) {
			// A service older than this version does not know these requests
			return e.message === 'Unknown request'
				? this.$t('This needs the latest version of the service on the server. Run the install command once more.')
				: this.$t(e.message)
		},
		async setDest(path) {
			this.error = ''
			try {
				await saveDestination('atrio', path)
				this.picking = false
				this.$buefy.toast.open({ message: this.$t('From now on, backups go to the new folder. The ones already saved stay where they are, and stay on this list.'), type: 'is-success', duration: 8000 })
			}
			catch (e) {
				this.error = this.message(e)
			}
			this.index = await loadFolderIndex()
		},
		// The panels have a way back to this page (plugins/panelReturn.js)
		open(panel) {
			this.$emit('leave')
			openWithReturn(this.$EventBus, panel.open, ['atrio:open-settings', 'backup'], 'Settings')
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section atrio-settings-backups">
		<h3>{{ $t('Backup') }}</h3>

		<p v-if="installed === null" class="atrio-config-empty">{{ $t('Loading…') }}</p>
		<template v-else-if="!installed">
			<p class="atrio-backups-note">{{ $t('Backups need a small service on the server. Run this once on the machine with CasaOS, then reload the page:') }}</p>
			<InstallCommand />
		</template>
		<template v-else>
			<div class="atrio-setting-row">
				<b-icon icon="folder-outline" pack="mdi" size="is-20" />
				<span class="atrio-setting-label">
					{{ $t('Backup folder') }}
					<small class="atrio-setting-note">{{ $t('For the backups of apps and of folders alike. It can also be changed in their panels.') }}</small>
					<small v-if="index" class="atrio-setting-note is-mono atrio-settings-backups-dest">{{ index.dest }}</small>
				</span>
				<button v-if="index && !picking" :disabled="busy" class="atrio-button is-small" type="button" @click="picking = true; error = ''">{{ $t('Change') }}</button>
				<button v-if="index && !picking && !isDefaultDest" :disabled="busy" class="atrio-button is-small" type="button" @click="setDest('')">{{ $t('Use the default') }}</button>
			</div>
			<p v-if="index && !connected" class="atrio-backups-error" role="alert">{{ $t('This folder is not connected right now: plug in the disk or reconnect the folder, or choose another one.') }}</p>
			<p v-if="error" class="atrio-backups-error" role="alert">{{ error }}</p>
			<p v-if="busy && !picking" class="atrio-backups-note">{{ $t('Another backup is in progress') }}</p>
			<BackupFolderPicker
				v-if="picking" :busy="busy" :note="$t('Atrio creates a folder called atrio-backups in here.')"
				:start="connected && !isDefaultDest ? index.dest : '/DATA'" @cancel="picking = false" @pick="setDest"
			/>
			<p v-if="index?.remote" class="atrio-backups-note">{{ index.incremental === false ? $t('Network folder or cloud drive: each backup is made on this server first and sent afterwards, so it needs the same space free here for a while.') : $t('Network folder or cloud drive: folder backups are written there directly. App backups are made on this server first and sent afterwards, so they need the same space free here for a while.') }}</p>
			<p v-if="index && connected" class="atrio-backups-note">{{ $t('Free space: {size}', { size: renderSize(index.free) }) }}</p>
		</template>

		<div v-for="panel in panels" :key="panel.id" class="atrio-setting-row">
			<b-icon :icon="panel.icon" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">
				{{ $t(panel.title) }}
				<small class="atrio-setting-note">{{ $t(panel.note) }}</small>
			</span>
			<button class="atrio-button is-small" type="button" @click="open(panel)">
				{{ $t('Open') }}
			</button>
		</div>
	</section>
</template>

<style lang="scss">
.atrio-settings-backups {
	.atrio-backups-note,
	.atrio-backups-error {
		margin: 0 0.5rem;
	}

	.atrio-settings-backups-dest {
		overflow-wrap: anywhere;
	}

	.atrio-backups-picker {
		margin: 0 0.5rem;
	}
}
</style>
