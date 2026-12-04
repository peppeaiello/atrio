<script>
// Settings → Storage: mounting USB drives on their own, unused images, and what fills the disk (its own panel).
import UnusedImages from '@/components/settings/UnusedImages.vue'

export default {
	name: 'SettingsStorage',
	compatConfig: { MODE: 3 },
	components: { UnusedImages },
	props: {
		// From the hardware info TopBar.vue reads once: automount can stop a Raspberry Pi booting from USB
		raspberryPi: { type: Boolean, default: false },
	},
	emits: ['leave'],
	data() {
		return { autoUsbMount: false }
	},
	mounted() {
		this.$api.sys.getUsbStatus().then((res) => {
			if (res.data.success == 200) this.autoUsbMount = res.data.data === 'True'
		})
	},
	methods: {
		usbAutoMount(value) {
			this.autoUsbMount = value
			this.$messageBus('dashboardsetting_automountusb', String(value))
			this.$api.sys.toggleUsbAutoMount({ state: value ? 'on' : 'off' })
			if (value && this.raspberryPi) {
				this.$buefy.snackbar.open({
					message: this.$t('Enabling this function may cause boot failures when the Raspberry Pi device is booted from USB'),
					type: 'is-warning',
					position: 'is-top',
				})
			}
		},
		openDiskUsage() {
			this.$emit('leave')
			this.$EventBus.$emit('atrio:open-disk-usage')
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('Storage') }}</h3>
		<div class="atrio-setting-row">
			<b-icon icon="usb-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">
				{{ $t('Automount USB Drive') }}
				<small v-if="raspberryPi" class="atrio-setting-note">
					{{ $t('Enabling this function may cause boot failures when the Raspberry Pi device is booted from USB') }}
				</small>
			</span>
			<b-switch :model-value="autoUsbMount" class="mr-0" @update:model-value="usbAutoMount" />
		</div>
		<UnusedImages />
		<div class="atrio-setting-row">
			<b-icon icon="chart-donut" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">
				{{ $t('What fills the disk') }}
				<small class="atrio-setting-note">{{ $t('What takes the space on each disk, and what can be cleaned up safely') }}</small>
			</span>
			<button class="atrio-button is-small" type="button" @click="openDiskUsage">
				{{ $t('Open') }}
			</button>
		</div>
	</section>
</template>
