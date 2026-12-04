<script>
// Settings → System: the way to the server's panels, and restart or shut down, each asked twice.
// The restart itself and the screen that waits for the server are in TopBar.vue (`power`).
const PANELS = [
	{ id: 'hardware', icon: 'chip', title: 'Hardware details', open: ['atrio:open-hardware'] },
	{ id: 'updates', icon: 'package-up', title: 'System updates', note: 'Updates of the operating system and whether a restart is needed', open: ['atrio:open-hardware', 'updates'] },
	{ id: 'backups', icon: 'shield-check-outline', title: 'Backup center', note: 'Every app and folder, what is protected and the space the backups use', open: ['atrio:open-backup-center'] },
	{ id: 'folders', icon: 'folder-sync-outline', title: 'Folder backups', note: 'Documents, photos and other folders, by hand or on a schedule', open: ['atrio:open-folder-backups'] },
	{ id: 'activity', icon: 'history', title: 'Activity', note: 'Installs, updates, backups and restores', open: ['atrio:open-activity'] },
]

export default {
	name: 'SettingsSystem',
	compatConfig: { MODE: 3 },
	emits: ['leave', 'power'],
	data() {
		// The button's text: its name, then "Are you sure?" after the first click
		return { panels: PANELS, asking: '' }
	},
	methods: {
		open(panel) {
			this.$emit('leave')
			this.$EventBus.$emit(...panel.open)
		},
		power(key) {
			if (this.asking !== key) {
				this.asking = key
				return
			}
			this.asking = ''
			this.$emit('power', key)
		},
		label(key) {
			return this.$t(this.asking === key ? 'Are you sure?' : key)
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('System') }}</h3>
		<div v-for="panel in panels" :key="panel.id" class="atrio-setting-row">
			<b-icon :icon="panel.icon" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">
				{{ $t(panel.title) }}
				<small v-if="panel.note" class="atrio-setting-note">{{ $t(panel.note) }}</small>
			</span>
			<button class="atrio-button is-small" type="button" @click="open(panel)">
				{{ $t('Open') }}
			</button>
		</div>
		<div class="atrio-settings-power">
			<button class="atrio-button" type="button" @click="power('Restart')">
				<b-icon icon="restart-outline" pack="casa" size="is-16" />
				{{ label('Restart') }}
			</button>
			<button class="atrio-button is-danger" type="button" @click="power('Shutdown')">
				<b-icon icon="shutdown-outline" pack="casa" size="is-16" />
				{{ label('Shutdown') }}
			</button>
		</div>
	</section>
</template>
