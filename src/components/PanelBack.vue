<script>
// The way back of a panel opened from another window (plugins/panelReturn.js): a button in the panel's header
// that closes it (the `back` event, which the panel answers with its own close) and reopens the opener.
import { goBack } from '@/plugins/panelReturn'

export default {
	name: 'PanelBack',
	compatConfig: { MODE: 3 },
	props: {
		// { open: [event, ...args], label, then } from takeReturn(), or null: then there is no button
		to: { type: Object, default: null },
	},
	emits: ['back'],
	methods: {
		back() {
			const way = this.to
			this.$emit('back')
			goBack(this.$EventBus, way)
		},
	},
}
</script>

<template>
	<button v-if="to" :aria-label="$t('Back to {name}', { name: $t(to.label) })" :title="$t('Back to {name}', { name: $t(to.label) })" class="atrio-icon-button atrio-panel-back" type="button" @click="back">
		<b-icon icon="chevron-left" pack="mdi" />
	</button>
</template>

<style lang="scss">
.atrio-sheet-head .atrio-panel-back {
	flex: none;
	margin-right: -0.25rem;
}
</style>
