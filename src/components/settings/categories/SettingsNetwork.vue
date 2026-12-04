<script>
// Settings → Network: the port of the web UI, and remote access with Tailscale (its own panel).
import PortPanel from '@/components/settings/PortPanel.vue'

export default {
	name: 'SettingsNetwork',
	compatConfig: { MODE: 3 },
	emits: ['leave'],
	data() {
		return { port: '' }
	},
	mounted() {
		this.$api.sys.getServerPort().then((res) => {
			if (res.data.success == 200) this.port = res.data.data
		})
	},
	methods: {
		showPortPanel() {
			this.$emit('leave')
			this.$buefy.modal.open({
				component: PortPanel,
				hasModalCard: true,
				customClass: 'account-modal',
				trapFocus: true,
				canCancel: ['escape'],
				scroll: 'keep',
				animation: 'zoom-in',
				props: { initPort: this.port },
			})
		},
		openTailscale() {
			this.$emit('leave')
			this.$EventBus.$emit('atrio:open-tailscale')
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('Network') }}</h3>
		<div class="atrio-setting-row">
			<b-icon icon="port-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('WebUI Port') }}</span>
			<span class="atrio-setting-value">{{ port }}</span>
			<button class="atrio-button is-small" type="button" @click="showPortPanel">
				{{ $t('Change') }}
			</button>
		</div>
		<div class="atrio-setting-row">
			<b-icon icon="vpn" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">
				{{ $t('Remote access') }}
				<small class="atrio-setting-note">{{ $t('Reach this server from anywhere with Tailscale') }}</small>
			</span>
			<button class="atrio-button is-small" type="button" @click="openTailscale">
				{{ $t('Open') }}
			</button>
		</div>
	</section>
</template>
