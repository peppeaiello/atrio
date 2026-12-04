<script>
// Settings → Dashboard: the greeting, the width, what the terminal icon opens, and what the dashboard shows.
// The greeting, width and terminal preferences keep themselves (plugins/greeting, layoutWidth, consoleView);
// the rest is in `barData`, saved by TopBar.vue through `save`.
import { GREETING_DEFAULT, greeting as greetingPrefs, setGreetingSize, setGreetingText, setGreetingVisible } from '@/plugins/greeting'
import { layout as layoutPrefs, setLayoutWidth } from '@/plugins/layoutWidth'
import { consolePrefs, setConsoleView } from '@/plugins/consoleView'

export default {
	name: 'SettingsDashboard',
	compatConfig: { MODE: 3 },
	props: {
		barData: { type: Object, required: true },
	},
	emits: ['save'],
	data() {
		return {
			greetingPrefs,
			greetingDefault: GREETING_DEFAULT,
			layoutPrefs,
			consolePrefs,
			// The switch moves at once; the news feed is only turned on once its privacy note is accepted
			rss: Boolean(this.barData.rss_switch),
		}
	},
	watch: {
		'barData.rss_switch'(value) {
			this.rss = Boolean(value)
		},
	},
	methods: {
		setGreetingSize,
		setGreetingVisible,
		setGreetingText,
		setLayoutWidth,
		setConsoleView,
		rssConfirm(value) {
			this.rss = value
			if (!value) {
				this.$emit('save', { rss_switch: false })
				return
			}
			this.$buefy.dialog.confirm({
				title: this.$t('Show news feed from CasaOS Blog'),
				message: this.$t(
					'CasaOS dashboard will get the the latest news feed of https://blog.casaos.io via Internet, which might leave your visit records to the site. Do you accept?',
				),
				type: 'is-dark',
				confirmText: this.$t('Accept'),
				cancelText: this.$t('Cancel'),
				onConfirm: () => this.$emit('save', { rss_switch: true }),
				// Still off, as it was
				onCancel: () => (this.rss = false),
			})
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('Dashboard') }}</h3>
		<div class="atrio-setting-row">
			<b-icon icon="format-size" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Greeting') }}</span>
			<b-switch :model-value="greetingPrefs.visible" class="mr-0" @update:model-value="setGreetingVisible" />
		</div>
		<div v-if="greetingPrefs.visible" class="atrio-setting-row atrio-setting-slider">
			<span aria-hidden="true" class="atrio-slider-end is-small-a">a</span>
			<input
				:aria-label="$t('Greeting size')" :value="greetingPrefs.size" max="100" min="0" step="1" type="range"
				@dblclick="setGreetingSize(greetingDefault)" @input="setGreetingSize($event.target.value)"
			>
			<span aria-hidden="true" class="atrio-slider-end is-large-a">A</span>
		</div>
		<div v-if="greetingPrefs.visible" class="atrio-setting-row">
			<b-icon icon="text" pack="mdi" size="is-20" />
			<span id="atrio-greeting-text-label" class="atrio-setting-label">
				{{ $t('Greeting text') }}
				<!-- {name} stays as it is: it is what the user types, not a value to fill in -->
				<small class="atrio-setting-note">{{ $t('Greeting text hint', { name: '{name}' }) }}</small>
			</span>
		</div>
		<!-- On a row of its own, like the size slider: next to the label it would be too narrow on a phone -->
		<div v-if="greetingPrefs.visible" class="atrio-setting-row atrio-setting-slider">
			<input
				:placeholder="$t('Greeting text placeholder', { name: '{name}' })" :value="greetingPrefs.customText"
				aria-labelledby="atrio-greeting-text-label" class="atrio-setting-input" maxlength="120" type="text"
				@input="setGreetingText($event.target.value)"
			>
		</div>
		<div class="atrio-setting-row is-hidden-touch">
			<b-icon icon="arrow-expand-horizontal" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">
				{{ $t('Width') }}
				<small class="atrio-setting-note">{{ $t('On large screens') }}</small>
			</span>
		</div>
		<div class="atrio-setting-row atrio-setting-slider is-hidden-touch">
			<b-icon aria-hidden="true" class="atrio-slider-end" icon="arrow-collapse-horizontal" pack="mdi" size="is-16" />
			<input
				:aria-label="$t('Width')" :value="layoutPrefs.width" max="100" min="0" step="1" type="range"
				@dblclick="setLayoutWidth(0)" @input="setLayoutWidth($event.target.value)"
			>
			<b-icon aria-hidden="true" class="atrio-slider-end" icon="arrow-expand-horizontal" pack="mdi" size="is-20" />
		</div>
		<div class="atrio-setting-row">
			<b-icon icon="console" pack="mdi" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Terminal icon opens') }}</span>
			<b-select :model-value="consolePrefs.view" class="set-select" size="is-small" @update:model-value="setConsoleView">
				<option value="logs">{{ $t('Logs') }}</option>
				<option value="terminal">{{ $t('Terminal') }}</option>
			</b-select>
		</div>
		<div class="atrio-setting-row">
			<b-icon icon="display-applications-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Show Recommended Apps') }}</span>
			<b-switch :model-value="barData.recommend_switch" class="mr-0" @update:model-value="$emit('save', { recommend_switch: $event })" />
		</div>
		<div class="atrio-setting-row">
			<b-icon icon="news-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Show news feed from CasaOS Blog') }}</span>
			<b-switch :model-value="rss" class="mr-0" @update:model-value="rssConfirm" />
		</div>
		<div v-if="$store.state.notImportList.length > 0" class="atrio-setting-row">
			<b-icon icon="docker-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Show other Docker container app(s)') }}</span>
			<b-switch :model-value="barData.existing_apps_switch" class="mr-0" @update:model-value="$emit('save', { existing_apps_switch: $event })" />
		</div>
	</section>
</template>
