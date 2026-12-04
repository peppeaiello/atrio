<script>
// Settings → Web search: whether the search offers the web, and with which engine (in `barData`, saved by TopBar.vue).
const SEARCH_ENGINES = [
	{ url: 'https://duckduckgo.com/?q=', name: 'DuckDuckGo' },
	{ url: 'https://www.google.com/search?q=', name: 'Google' },
	{ url: 'https://www.bing.com/search?q=', name: 'Bing' },
	{ url: 'https://www.startpage.com/do/search?cat=web&pl=chrome&query=', name: 'StartPage' },
	{ url: 'https://search.brave.com/search?source=web&q=', name: 'Brave' },
]

export default {
	name: 'SettingsSearch',
	compatConfig: { MODE: 3 },
	props: {
		barData: { type: Object, required: true },
	},
	emits: ['save'],
	data() {
		return { searchEngines: SEARCH_ENGINES }
	},
}
</script>

<template>
	<section class="atrio-settings-section">
		<h3>{{ $t('Web search') }}</h3>
		<div class="atrio-setting-row">
			<b-icon icon="show-search-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Web search in the search') }}</span>
			<b-switch :model-value="barData.search_switch" class="mr-0" @update:model-value="$emit('save', { search_switch: $event })" />
		</div>
		<div v-if="barData.search_switch" class="atrio-setting-row">
			<b-icon icon="search-outline" pack="casa" size="is-20" />
			<span class="atrio-setting-label">{{ $t('Search Engine') }}</span>
			<b-select :model-value="barData.search_engine" class="set-select" size="is-small" @update:model-value="$emit('save', { search_engine: $event })">
				<option v-for="item in searchEngines" :key="item.name" :value="item.url">
					{{ item.name }}
				</option>
			</b-select>
		</div>
	</section>
</template>
