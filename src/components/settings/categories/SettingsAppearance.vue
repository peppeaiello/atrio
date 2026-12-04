<script>
// Settings → Appearance: the language and the wallpaper. The language is in the dashboard settings that
// TopBar.vue keeps and saves (`barData`): a change goes back to it with `save`.
import events from '@/events/events'
import messages from '@/assets/lang'

export default {
	name: 'SettingsAppearance',
	compatConfig: { MODE: 3 },
	props: {
		barData: { type: Object, required: true },
	},
	emits: ['save', 'leave'],
	data() {
		return {
			languages: Object.entries(messages).map(([key, value]) => ({ lang: key, name: value.lang_name })),
		}
	},
	methods: {
		showChangeWallpaperModal() {
			this.$EventBus.$emit(events.SHOW_CHANGE_WALLPAPER_MODAL)
			this.$emit('leave')
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('Appearance') }}</h3>
		<div class="atrio-setting-row">
			<b-icon icon="language-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Language') }}</span>
			<b-select :model-value="barData.lang" class="set-select" size="is-small" @update:model-value="$emit('save', { lang: $event })">
				<option v-for="lang in languages" :key="lang.lang" :value="lang.lang">
					{{ lang.name }}
				</option>
			</b-select>
		</div>
		<div class="atrio-setting-row">
			<b-icon icon="wallpaper-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Wallpaper') }}</span>
			<button class="atrio-button is-small" type="button" @click="showChangeWallpaperModal">
				{{ $t('Change') }}
			</button>
		</div>
	</section>
</template>
