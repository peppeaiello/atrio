import 'intersection-observer'
import { configureCompat, createApp, watch } from 'vue'
import App from '@/App.vue'
import router from '@/router'
import store from '@/store'
import i18n from '@/plugins/i18n'
import { pageLang } from '@/plugins/pageLang'
import api from '@/service/api.js'
import openAPI from '@/service/index.js'
import Buefy from 'buefy'
import VueFullscreen from 'vue-fullscreen'
import VueSocialSharing from 'vue-social-sharing'
import messageBus from '@/events/index.js'
import createEventBus from '@/events/bus.js'
import { buildVueDompurifyHTMLDirective } from 'vue-dompurify-html'
import io from 'socket.io-client'
import Asset from '@/plugins/asset'
import Socket from '@/plugins/socket'
import Animate from '@/plugins/animate'
import { reloadFresh } from '@/plugins/reloadFresh'

// Import Styles
import '@fontsource/manrope/400.css'
import '@fontsource/manrope/500.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
import '@fontsource/manrope/800.css'
import '@/assets/scss/app.scss'

const isDev = process.env.NODE_ENV === 'dev';
const protocol = document.location.protocol
const wsProtocol = protocol === 'https:' ? 'wss:' : 'ws:'
const devIp = process.env.VUE_APP_DEV_IP
const devPort = process.env.VUE_APP_DEV_PORT
const localhost = document.location.host
const localhostName = document.location.hostname
const baseIp = isDev ? `${devIp}` : `${localhostName}`
const baseURL = isDev ? `${devIp}:${devPort}` : `${localhost}`

// The message bus of CasaOS forks such as ReCasaOS only answers a signed-in user. A browser cannot
// set a header on a WebSocket, so the token goes in the `token` query, which CasaOS ignores.
const busToken = () => store.state.access_token || localStorage.getItem('access_token') || ''
const socket = io( {
	transports: ['websocket', 'polling'],
	path: '/v2/message_bus/socket.io/',
	query: { token: busToken() },
});
// A reconnection would otherwise reuse the token the socket first opened with
socket.io.on('reconnect_attempt', () => {
	socket.io.opts.query = { token: busToken() }
})
// Signing in (or a refreshed token) while the bus refused us: connect again with the new token
store.watch(state => state.access_token, (token) => {
	if (!token || socket.connected) return
	socket.io.opts.query = { token }
	socket.close()
	socket.open()
})

// Vue 3 behaviour where nothing in the app relies on Vue 2's, so Vue 3 libraries
// (Buefy 3, vuedraggable, ...) work; the rest stays in compat mode while code is migrated.
configureCompat({
	RENDER_FUNCTION: false,
	INSTANCE_SCOPED_SLOTS: false,
	COMPONENT_V_MODEL: false,
})

const app = createApp(App)

app.use(router)
app.use(store)
app.use(i18n)
// vue-i18n takes a component's $t away when it unmounts, so text made after an await (an error that comes
// back once its panel is closed) threw "this.$t is not a function". Give it back, from the global messages.
app.mixin({
	unmounted() {
		this.$t = (...args) => i18n.global.t(...args)
		this.$tc = (...args) => i18n.global.tc(...args)
		this.$te = (...args) => i18n.global.te(...args)
	},
})
// The page says its language, so Chrome does not translate a page that is already in the reader's one
watch(() => i18n.global.locale, (locale) => {
	document.documentElement.lang = pageLang(locale, i18n.global.availableLocales)
}, { immediate: true })
app.use(Buefy)
// Buefy 3 is written for Vue 3: run its components without the Vue 2 compat behaviours
for (const [name, component] of Object.entries(app._context.components)) {
	if (name.startsWith('B')) component.compatConfig = { MODE: 3 }
}
app.use(Asset)
app.use(Animate)
app.use(VueFullscreen)
app.use(Socket, socket)
app.use(VueSocialSharing)
app.directive('dompurify-html', buildVueDompurifyHTMLDirective({
	default: {
		ALLOWED_ATTR: ['target', 'href']
	}
}))

Object.assign(app.config.globalProperties, {
	$api: api,
	$openAPI: openAPI,
	$baseIp: baseIp,
	$baseURL: baseURL,
	$protocol: protocol,
	$wsProtocol: wsProtocol,
	$EventBus: createEventBus(),
	$messageBus: messageBus,
})

app.mount('#app')

// A lazy chunk of an older build was removed by an update: load the current build
window.addEventListener('vite:preloadError', (event) => {
	try {
		// Once a minute at most, in case the chunk is really missing
		const last = Number(sessionStorage.getItem('atrio:preload-reload')) || 0
		if (Date.now() - last < 60000) return
		sessionStorage.setItem('atrio:preload-reload', String(Date.now()))
	} catch {
		return
	}
	event.preventDefault()
	reloadFresh()
})

// Atrio 0.1.1 reloaded after an update with ?v=<version> in the address: drop it
if (new URLSearchParams(window.location.search).has('v')) {
	window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
}

// The browser may still run a cached build after an update (see plugins/reloadFresh.js).
// When the server has another version, reload once with a fresh copy.
/* global __ATRIO_VERSION__ */
if (!import.meta.env.DEV) {
	fetch(`/atrio-version.json?t=${Date.now()}`, { cache: 'no-store' })
		.then((res) => (res.ok ? res.json() : null))
		.then((server) => {
			if (!server || server.version === __ATRIO_VERSION__) return
			const key = 'atrio:reloaded-for'
			try {
				if (sessionStorage.getItem(key) === server.version) return
				sessionStorage.setItem(key, server.version)
			} catch {
				return
			}
			reloadFresh()
		})
		.catch(() => {})
}
