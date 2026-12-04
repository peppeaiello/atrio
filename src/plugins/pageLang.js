// The language the page declares (<html lang>), from Atrio's language: Chrome then translates the page only when it
// really is in another language than the browser's, and never "translates" a page that is already in the reader's
// language. No imports, so the tests run it with Node (tests/ui/pagelang.test.mjs).

/**
 * `locale` is Atrio's language as vue-i18n knows it ("en_us", "it_it", "zh_cn"); `available` the languages it has.
 * One it does not have falls back to English, as the texts do.
 */
export function pageLang(locale, available) {
	const known = available.includes(locale) ? locale : 'en_us'
	const [language, region = ''] = String(known).toLowerCase().split('_')
	// Chinese and Portuguese are two languages each; for the others the region changes nothing a translator cares about
	return ['zh', 'pt'].includes(language) && region ? `${language}-${region.toUpperCase()}` : language
}
