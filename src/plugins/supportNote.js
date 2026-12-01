// Ko-fi, where Atrio can be supported: the "What's new" window after an update (components/home/WhatsNew.vue)
// and the icon at the bottom right (ContactBar) link to it.
export const KOFI = 'https://ko-fi.com/peppeaiello'

/**
 * Opens Ko-fi in a new tab. A new tab rather than Ko-fi's widget inside Atrio: the payment then runs
 * on Ko-fi's own HTTPS page, where the browser shows its address, even when Atrio is served over plain
 * HTTP, and nothing of Ko-fi is loaded until someone asks for it.
 */
export function openKofi() {
	window.open(KOFI, '_blank', 'noopener')
}
