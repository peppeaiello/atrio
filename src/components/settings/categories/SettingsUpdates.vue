<script>
// Settings → Updates: CasaOS and Atrio. What CasaOS says about its version (`updateInfo`) is read by TopBar.vue,
// which also puts a dot on the settings icon when there is an update.
import AtrioUpdate from '@/components/settings/AtrioUpdate.vue'
import UpdateModal from '@/components/settings/UpdateModal.vue'

export default {
	name: 'SettingsUpdates',
	compatConfig: { MODE: 3 },
	components: { AtrioUpdate },
	props: {
		updateInfo: { type: Object, required: true },
	},
	methods: {
		showUpdateModal() {
			this.$messageBus('dashboardsetting_versionupdate', 'true')
			this.$buefy.modal.open({
				component: UpdateModal,
				hasModalCard: true,
				trapFocus: true,
				canCancel: ['escape'],
				scroll: 'keep',
				animation: 'zoom-in',
				props: { changeLog: this.updateInfo.version.change_log },
			})
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('Updates') }}</h3>
		<div class="atrio-setting-row is-update">
			<b-icon icon="update-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">
				<span :class="{ 'update-text-dot': updateInfo.need_update }">CasaOS</span>
				<small class="atrio-setting-note">
					<template v-if="!updateInfo.need_update">
						{{ $t('Currently at the latest version') }}
						<b-icon custom-size="mdi-16px" icon="check" type="is-success" />
					</template>
					<template v-else>{{ $t('A new version is available!') }}</template>
				</small>
			</span>
			<span class="atrio-setting-value">v{{ updateInfo.current_version }}</span>
			<button v-if="updateInfo.need_update" class="atrio-button is-small is-primary" type="button" @click="showUpdateModal">
				{{ $t('Update') }}
			</button>
		</div>
		<AtrioUpdate />
	</section>
</template>
