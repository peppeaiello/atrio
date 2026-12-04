<script>
// A command to run on the server, with a Copy button: by default the install command of Atrio's services,
// which the backup panels, push alerts, the settings file, the Server app and Atrio's own update ask for.
import { copyText } from '@/plugins/copyText'
import { INSTALL_COMMAND } from '@/plugins/atrioRelease'

export default {
	name: 'InstallCommand',
	compatConfig: { MODE: 3 },
	props: {
		command: { type: String, default: INSTALL_COMMAND },
	},
	methods: {
		copy() {
			copyText(this, this.command)
		},
	},
}
</script>

<template>
	<div class="atrio-backups-install">
		<code>{{ command }}</code>
		<button class="atrio-button is-small" type="button" @click="copy">{{ $t('Copy') }}</button>
	</div>
</template>

<style lang="scss">
.atrio-backups-install {
	display: flex;
	gap: 0.5rem;
	align-items: center;
	margin-top: 0.75rem;

	code {
		flex: 1;
		min-width: 0;
		padding: 0.5rem;
		border-radius: 0.5rem;
		background: rgba(0, 0, 0, 0.3);
		color: inherit;
		font-size: 0.75rem;
		word-break: break-all;
	}
}
</style>
