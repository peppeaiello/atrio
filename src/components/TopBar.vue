<script>
import PushAlerts from '@/components/settings/PushAlerts.vue'
import SettingsBackup from '@/components/settings/SettingsBackup.vue'
import BackupKey from '@/components/settings/BackupKey.vue'
import SettingsBackups from '@/components/settings/categories/SettingsBackups.vue'
import SettingsAppearance from '@/components/settings/categories/SettingsAppearance.vue'
import SettingsDashboard from '@/components/settings/categories/SettingsDashboard.vue'
import SettingsNetwork from '@/components/settings/categories/SettingsNetwork.vue'
import SettingsSearch from '@/components/settings/categories/SettingsSearch.vue'
import SettingsStorage from '@/components/settings/categories/SettingsStorage.vue'
import SettingsSystem from '@/components/settings/categories/SettingsSystem.vue'
import SettingsUpdates from '@/components/settings/categories/SettingsUpdates.vue'
import { startRechecking, updateAvailable as atrioUpdateAvailable } from '@/plugins/atrioRelease'
import { restoreFocus, trapTab } from '@/plugins/focusTrap'
import { unreadCount } from '@/plugins/notifications'
import AccountPanel from './account/AccountPanel.vue'
import ConsolePanel from './logsAndTerminal/ConsolePanel.vue'
import PowerScreen from './settings/PowerScreen.vue'
import { mixin } from '@/mixins/mixin'

// The settings, by category: the window shows one at a time (a sidebar on wide screens, a list then a page on phones)
const SETTINGS_CATEGORIES = [
  { id: 'appearance', icon: 'palette-outline', title: 'Appearance' },
  { id: 'dashboard', icon: 'view-dashboard-outline', title: 'Dashboard' },
  { id: 'search', icon: 'magnify', title: 'Web search' },
  { id: 'network', icon: 'lan', title: 'Network' },
  { id: 'storage', icon: 'harddisk', title: 'Storage' },
  { id: 'backup', icon: 'shield-check-outline', title: 'Backup' },
  { id: 'updates', icon: 'update', title: 'Updates' },
  { id: 'alerts', icon: 'bell-ring-outline', title: 'Push notifications' },
  { id: 'system', icon: 'server', title: 'System' },
]

// The last category seen, kept for the browser tab's session: the window reopens where it was left
const LAST_CATEGORY_KEY = 'atrio:settings-category'
// Older names of a category, still asked for by links and kept in a tab's session: the settings file is under Backup
const RENAMED = { file: 'backup' }
const categoryOf = (id) => (typeof id === 'string' ? RENAMED[id] || id : '')
const isCategory = (id) => SETTINGS_CATEGORIES.some((item) => item.id === categoryOf(id))

function lastCategory() {
  try {
    const id = sessionStorage.getItem(LAST_CATEGORY_KEY)
    return isCategory(id) ? categoryOf(id) : ''
  }
  catch (e) {
    return ''
  }
}

function rememberCategory(id) {
  try {
    sessionStorage.setItem(LAST_CATEGORY_KEY, id)
  }
  catch (e) {
    // Private windows or blocked storage: the window simply opens on the first category
  }
}

// Phones show one page at a time: the list of categories, then one category
const isPhoneLayout = () => Boolean(window.matchMedia?.('(max-width: 768px)').matches)

const systemConfigName = 'system'

export default {
  name: 'TopBar',
  components: {
    PushAlerts,
    SettingsBackup,
    BackupKey,
    SettingsAppearance,
    SettingsBackups,
    SettingsDashboard,
    SettingsNetwork,
    SettingsSearch,
    SettingsStorage,
    SettingsSystem,
    SettingsUpdates,
    AccountPanel,
    PowerScreen,
  },
  mixins: [mixin],
  props: {
    initBarData: {
      type: Object,
    },
  },
  data() {
    return {
      timer: 0,
      // Atrio settings and account panels
      settingsOpen: false,
      // The category shown; none on phones, where the list of categories is the first page
      settingsCategory: '',
      settingsCategories: SETTINGS_CATEGORIES,
      accountOpen: false,
      // User
      userInfo: this.$store.state.user,
      // System
      barData: {
        lang: this.getInitLang(),
        search_engine: 'https://duckduckgo.com/?q=',
        search_switch: true,
        recommend_switch: true,
        shortcuts_switch: false, // Not used
        widgets_switch: false, // Not used
        existing_apps_switch: true,
        rss_switch: false,
      },
      updateInfo: {
        current_version: '0',
        need_update: false,
        version: Object,
      },
      deviceModel: '',
      showPower: false,
      powerKind: 'restart',
    }
  },
  computed: {
    // CasaOS or Atrio has an update: the dot on the settings icon says there is something inside
    unreadNotifications() {
      return unreadCount()
    },
    hasUpdate() {
      return this.updateInfo.need_update || atrioUpdateAvailable()
    },
    // The open category, for the title on phones
    settingsCurrent() {
      return SETTINGS_CATEGORIES.find((item) => item.id === this.settingsCategory) || null
    },
    // Categories that need a look, from what the bar already knows: a dot in the list, and the reason for screen readers
    settingsAttention() {
      return { updates: this.hasUpdate ? 'A new version is available!' : '' }
    },
    sidebarIcon() {
      return this.$store.state.sidebarOpen ? 'close-outline' : 'menu-outline'
    },
    sidebarIconLabel() {
      return this.$store.state.sidebarOpen ? 'Hide Sidebar' : 'Show SideBar'
    },
    isRaspberryPi() {
      return this.deviceModel.toLowerCase().includes('raspberry')
    },
  },
  watch: {
    'barData.lang': {
      handler(val, oldValue) {
        if (val === oldValue) {
          return
        }
        const lang = val.includes('_') ? val : 'en_us'
        this.$messageBus('dashboardsetting_language', lang)
        this.setLang(lang)
      },
      deep: true,
    },
    'barData.search_engine': {
      handler(val, oldValue) {
        if (val === oldValue) {
          return
        }
        this.$messageBus('dashboardsetting_searchengine', val.toString())
        this.$store.commit('SET_SEARCH_ENGINE', val)
      },
      deep: true,
    },
    'barData.search_switch': {
      handler(val, oldValue) {
        if (val === oldValue) {
          return
        }
        this.$messageBus('dashboardsetting_showsearchbar', val.toString())
        this.$store.commit('SET_SEARCH_ENGINE_SWITCH', val)
      },
      deep: true,
    },

    'barData.recommend_switch': {
      handler(val) {
        this.$store.commit('SET_RECOMMEND_SWITCH', val)
      },
      deep: true,
    },
    'barData.rss_switch': {
      handler(val, oldValue) {
        this.$store.commit('SET_RSS_SWITCH', val)
        if (val === oldValue || val === undefined) {
          return
        }
        this.$messageBus('dashboardsetting_news', val.toString())
      },
      deep: true,
    },
    initBarData(val) {
      this.barData = val
    },
    // Each category starts at its top, and the window reopens on the last one seen
    settingsCategory(id) {
      if (!id) return
      rememberCategory(id)
      this.$nextTick(() => {
        if (this.$refs.settingsContent) this.$refs.settingsContent.scrollTop = 0
      })
    },
  },
  created() {
    this.barData = this.initBarData
  },
  mounted() {
    this.checkVersion()
    this.atrioTimer = startRechecking()
    this.$EventBus.$on('atrio:open-settings', this.openSettings)
    window.addEventListener('keydown', this.onSettingsKey)
    this.getUserInfo()
    this.getHardwareInfo()
  },

  beforeUnmount() {
    clearInterval(this.powerTimer)
    clearInterval(this.atrioTimer)
    this.$EventBus.$off('atrio:open-settings', this.openSettings)
    window.removeEventListener('keydown', this.onSettingsKey)
  },
  methods: {
    /*************************************************
		 * PART 0  Common
		 **************************************************/
    /**
     * @description: Save CasaOs Configs
     * @param {*}
     * @return {*}
     */
    async saveData() {
      const saveRes = await this.$api.users.setCustomStorage(systemConfigName, this.barData)
      if (saveRes.data.success === 200) {
        this.barData = saveRes.data.data
      }
    },
    // A change from a category (settings/categories/): the watchers above pass it on, then it is saved
    saveBar(patch) {
      Object.assign(this.barData, patch)
      this.saveData()
    },

    /**
     * @description: Handle Dropmenu state
     * @param {boolean} isOpen
     * @return {*}
     */
    // Atrio: settings live in a side panel, opened from the icon or the command palette
    openSettings(category) {
      // A category asked for (from the command palette, or another panel) opens there; else phones start
      // from the list, and wide screens from the last category seen
      const asked = isCategory(category)
      if (asked) this.chooseSettingsCategory(categoryOf(category))
      else if (!this.settingsOpen) this.settingsCategory = isPhoneLayout() ? '' : (lastCategory() || 'appearance')
      if (this.settingsOpen) return
      this.$messageBus('dashboardsetting')
      this.settingsReturnFocus = document.activeElement
      this.accountOpen = false
      this.settingsOpen = true
      this.$store.commit('SET_SIDEBAR_CLOSE')
      this.checkVersion()
      this.$nextTick(() => {
        if (asked && isPhoneLayout()) this.focusSettingsContent()
        else this.$refs.settingsSheet?.focus()
      })
    },
    // A category picked in the list: on phones the list goes away, so focus follows to the category
    chooseSettingsCategory(id) {
      this.settingsCategory = id
      if (this.settingsOpen && isPhoneLayout()) this.$nextTick(() => this.focusSettingsContent())
    },
    // Phones: back to the list, with focus on the category just left
    backToSettingsList() {
      const left = this.settingsCategory
      this.settingsCategory = ''
      this.$nextTick(() => this.$refs.settingsSheet?.querySelector(`[data-category="${left}"]`)?.focus())
    },
    // The heading of the category shown, so a screen reader says where we are; the back button if it has none
    focusSettingsContent() {
      const content = this.$refs.settingsContent
      if (!content) return
      const back = content.querySelector('.atrio-settings-back')
      const section = [...content.children].find((el) => el !== back && el.offsetParent !== null)
      const heading = section?.querySelector('h3')
      if (heading) {
        heading.setAttribute('tabindex', '-1')
        heading.focus()
      }
      else back?.focus()
    },
    closeSettings(giveFocusBack = true) {
      if (!this.settingsOpen) return
      this.settingsOpen = false
      if (giveFocusBack !== false) this.$nextTick(() => restoreFocus(this.settingsReturnFocus))
    },
    onSettingsKey(event) {
      // A modal opened from the panel (port, wallpaper, update) handles its own keys
      if (document.querySelector('.modal.is-active')) return
      if (this.settingsOpen) {
        // On phones Escape steps back from a category to the list first, like the back button
        if (event.key === 'Escape') {
          if (this.settingsCategory && isPhoneLayout()) this.backToSettingsList()
          else this.closeSettings()
        }
        else trapTab(event, this.$refs.settingsSheet)
      }
      else if (this.accountOpen) {
        if (event.key === 'Escape') this.closeAccount()
        else trapTab(event, this.$refs.accountSheet)
      }
    },
    openAccount() {
      if (this.accountOpen) return
      this.$messageBus('account_setting')
      this.closeSettings(false)
      this.accountReturnFocus = document.activeElement
      this.accountOpen = true
      this.getUserInfo()
      this.$nextTick(() => this.$refs.accountSheet?.focus())
    },
    closeAccount() {
      if (!this.accountOpen) return
      this.accountOpen = false
      this.$nextTick(() => restoreFocus(this.accountReturnFocus))
    },
    openNotifications() {
      this.closeSettings(false)
      this.closeAccount()
      this.$EventBus.$emit('atrio:open-notifications')
    },
    /**
     * @description: Show SideBar
     * @param {*}
     * @return {*}
     */
    showSideBar() {
      this.$store.commit('TOOGLE_SIDEBAR_STATE')
    },

    /*************************************************
		 * PART 1-2  Dashboard Setting - Language
		 **************************************************/

    /**
     * @description: Get Initnal Language
     * @param {*}
     * @return {string} lang
     */
    getInitLang() {
      let lang = localStorage.getItem('lang') ? localStorage.getItem('lang') : this.getLangFromBrowser()
      lang = lang.includes('_') ? lang : 'en_us'
      return lang
    },

    /**
     * @description: Get Hardware Info etc. Board Info
     * @param {*}
     * @return {*}
     */
    getHardwareInfo() {
      this.$api.sys.hardwareInfo().then((res) => {
        if (res.data.success == 200) {
          this.deviceModel = res.data.data?.drive_model || ''
          localStorage.setItem('arch', res.data.data?.arch || '')
        }
      })
    },

    /*************************************************
		 * PART 1-5  Dashboard Setting - Update
		 **************************************************/

    /**
     * @description: Get Version info
     * @return {*} void
     */
    checkVersion() {
      this.$api.sys.getVersion().then((res) => {
        if (res.data.success === 200) {
          this.updateInfo = res.data.data
          if (res.data.data.need_update) {
            this.$messageBus('dashboardsetting_versionavailable_show', true.toString())
          }
        }
      })
    },

    /*************************************************
		 * PART 2  Userinfo
		 **************************************************/
    /**
     * @description: Get user info
     * @return {*} void
     */
    async getUserInfo() {
      this.userInfo = this.$store.state.user
      this.$store.commit('SET_SIDEBAR_CLOSE')
      if (this.$store.state.user.id == 0) {
        try {
          const userRes = await this.$api.users.getUserInfo()
          this.userInfo = userRes.data.data
          this.$store.commit('SET_USER', this.userInfo)
        }
        catch (error) {
          console.error(error)
        }
      }
    },
    /*************************************************
		 * PART 3  Terminal
		 **************************************************/

    /**
     * @description: Show Terminal panel
     * @return {*} void
     */
    showTerminalPanel() {
      this.$messageBus('terminallogs')
      this.$store.commit('SET_SIDEBAR_CLOSE')
      this.$buefy.modal.open({
        component: ConsolePanel,
        hasModalCard: true,
        customClass: 'terminal-modal atrio-console-modal',
        trapFocus: true,
        canCancel: [],
        scroll: 'keep',
        animation: 'zoom-in',
      })
    },

    // Confirmed in Settings → System (SettingsSystem.vue)
    power(key) {
      this.closeSettings(false)
      // The screen watches the server go down and come back, and reloads the page after a restart
      this.powerKind = key === 'Shutdown' ? 'shutdown' : 'restart'
      this.showPower = true
      this.$messageBus(key === 'Shutdown' ? 'dashboardsetting_shutdown' : 'dashboardsetting_reboot')
      this.$api.sys.power(key === 'Shutdown' ? 'off' : 'restart').then((res) => {
        if (res.data.success !== 200)
          throw new Error('power')
      }).catch(() => {
        this.resetPower()
        this.$buefy.toast.open({ message: this.$t('the action failed'), type: 'is-danger' })
      })
    },
    resetPower() {
      clearInterval(this.powerTimer)
      this.showPower = false
    },
  },
}
</script>

<template>
  <div class="atrio-header-wrap">
  <div class="navbar top-bar atrio-header container is-flex is-align-items-center">
    <a class="atrio-brand" href="#/" aria-label="Atrio">
      <img :src="$asset('@/assets/img/logo/atrio-mark.svg')" alt="">
      <span>atrio</span>
    </a>

    <!-- Search / command palette -->
    <button :aria-label="$t('Search apps, actions and settings…')" class="atrio-search" type="button" @click="$EventBus.$emit('atrio:open-palette')">
      <b-icon icon="search-outline" pack="casa" size="is-20" />
      <span class="atrio-search-label">{{ $t('Search apps, actions and settings…') }}</span>
      <kbd>Ctrl K</kbd>
    </button>

    <div class="navbar-brand atrio-actions _fixed-height">
      <!-- SideBar Button Start -->
      <div id="sidebar-btn" class="is-flex is-align-items-center navbar-item">
        <b-tooltip
          :active="!$store.state.isMobile"
          :label="sidebarIconLabel"
          position="is-right"
          type="is-dark"
        >
          <button :aria-label="sidebarIconLabel" class="atrio-header-icon" type="button" @click="showSideBar">
            <b-icon :icon="sidebarIcon" class="picon" pack="casa" size="is-20" />
          </button>
        </b-tooltip>
      </div>
      <!-- SideBar Button Start -->

      <!-- Notifications Start: the bell opens the notification centre -->
      <div class="is-flex is-align-items-center navbar-item">
        <b-tooltip :active="!$store.state.isMobile" :label="$t('Notifications')" position="is-right" type="is-dark">
          <button
            :aria-label="unreadNotifications ? $t('Notifications, {count} new', { count: unreadNotifications }) : $t('Notifications')"
            class="atrio-header-icon atrio-bell" type="button" @click="openNotifications"
          >
            <b-icon class="picon" icon="bell-outline" pack="mdi" size="is-20" />
            <span v-if="unreadNotifications" class="atrio-bell-badge">{{ unreadNotifications > 9 ? '9+' : unreadNotifications }}</span>
          </button>
        </b-tooltip>
      </div>
      <!-- Notifications End -->

      <!-- Account Start: the icon opens the account panel -->
      <div class="is-flex is-align-items-center navbar-item">
        <b-tooltip :active="!$store.state.isMobile" :label="$t('Account')" position="is-right" type="is-dark">
          <button :aria-label="$t('Account')" class="atrio-header-icon" type="button" @click="openAccount">
            <b-icon class="picon" icon="account-outline" pack="casa" size="is-20" />
          </button>
        </b-tooltip>
      </div>
      <Teleport to="body">
        <transition name="atrio-sheet">
          <div v-if="accountOpen" class="atrio-sheet-backdrop" @click.self="closeAccount">
            <aside ref="accountSheet" :aria-label="$t('Account')" aria-modal="true" class="atrio-sheet atrio-settings" role="dialog" tabindex="-1">
              <AccountPanel @close="closeAccount" />
            </aside>
          </div>
        </transition>
      </Teleport>
      <!-- Account End -->

      <!-- Settings Start: the icon opens the settings panel -->
      <div class="is-flex is-align-items-center navbar-item">
        <b-tooltip :active="!$store.state.isMobile" :label="$t('Settings')" position="is-right" type="is-dark">
          <button :aria-label="$t('Settings')" class="atrio-header-icon" type="button" @click="openSettings">
            <b-icon :class="{ 'update-icon-dot': hasUpdate }" class="picon" icon="control-outline" pack="casa" size="is-20" />
          </button>
        </b-tooltip>
      </div>

      <Teleport to="body">
        <transition name="atrio-window">
          <div v-if="settingsOpen" class="atrio-sheet-backdrop atrio-window-backdrop" @click.self="closeSettings">
            <aside ref="settingsSheet" :aria-label="$t('Settings')" :class="{ 'is-browsing': !settingsCategory }" aria-modal="true" class="atrio-sheet atrio-settings atrio-settings-window" role="dialog" tabindex="-1">
              <header class="atrio-sheet-head">
                <span class="atrio-settings-icon">
                  <b-icon icon="control-outline" pack="casa" />
                </span>
                <div class="atrio-sheet-title">
                  <!-- Phones name the open category here (the back button below leads to the list); wide screens keep Settings -->
                  <h2>
                    <span class="atrio-settings-title">{{ $t('Settings') }}</span>
                    <span v-if="settingsCurrent" class="atrio-settings-title-category">{{ $t(settingsCurrent.title) }}</span>
                  </h2>
                </div>
                <button :aria-label="$t('Close')" class="atrio-icon-button" type="button" @click="closeSettings">
                  <b-icon icon="close-outline" pack="casa" />
                </button>
              </header>

              <div class="atrio-settings-layout">
              <!-- The categories: a sidebar on wide screens, the first page on phones -->
              <nav :aria-label="$t('Settings')" class="atrio-settings-nav">
                <button
                  v-for="category in settingsCategories" :key="category.id" :aria-current="settingsCategory === category.id ? 'page' : undefined"
                  :class="{ 'is-active': settingsCategory === category.id }" :data-category="category.id" class="atrio-settings-nav-item" type="button"
                  @click="chooseSettingsCategory(category.id)"
                >
                  <b-icon :icon="category.icon" pack="mdi" size="is-20" />
                  <span>{{ $t(category.title) }}</span>
                  <span v-if="settingsAttention[category.id]" class="atrio-settings-nav-dot">
                    <span class="is-sr-only">{{ $t(settingsAttention[category.id]) }}</span>
                  </span>
                  <b-icon class="atrio-settings-nav-chevron" icon="chevron-right" pack="mdi" size="is-20" />
                </button>
              </nav>
              <div ref="settingsContent" class="atrio-settings-content">
              <button class="atrio-settings-back" type="button" @click="backToSettingsList">
                <b-icon icon="chevron-left" pack="mdi" size="is-20" />
                {{ $t('Settings') }}
              </button>

              <!-- One component per category (settings/categories/): `leave` closes the window for a panel they open -->
              <SettingsAppearance v-show="settingsCategory === 'appearance'" :bar-data="barData" @leave="closeSettings(false)" @save="saveBar" />
              <SettingsSearch v-show="settingsCategory === 'search'" :bar-data="barData" @save="saveBar" />
              <SettingsDashboard v-show="settingsCategory === 'dashboard'" :bar-data="barData" @save="saveBar" />
              <SettingsNetwork v-show="settingsCategory === 'network'" @leave="closeSettings(false)" />
              <SettingsStorage v-show="settingsCategory === 'storage'" :raspberry-pi="isRaspberryPi" @leave="closeSettings(false)" />
              <!-- Backup: the backup folder and the backup panels, the settings file, the backup key -->
              <SettingsBackups v-show="settingsCategory === 'backup'" @leave="closeSettings(false)" />
              <SettingsBackup v-show="settingsCategory === 'backup'" />
              <BackupKey v-show="settingsCategory === 'backup'" />
              <SettingsUpdates v-show="settingsCategory === 'updates'" :update-info="updateInfo" />

              <PushAlerts v-show="settingsCategory === 'alerts'" />

              <SettingsSystem v-show="settingsCategory === 'system'" @leave="closeSettings(false)" @power="power" />
              </div>
              </div>
            </aside>
          </div>
        </transition>
      </Teleport>
      <!-- Settings End -->

      <!-- Terminal  Start -->
      <div class="is-flex is-align-items-center navbar-item">
        <b-tooltip
          :active="!$store.state.isMobile"
          :label="$t('Terminal & Logs')"
          position="is-right"
          type="is-dark"
        >
          <button :aria-label="$t('Terminal & Logs')" class="atrio-header-icon" type="button" @click="showTerminalPanel">
            <b-icon class="picon" icon="terminal-outline" pack="casa" size="is-20" />
          </button>
        </b-tooltip>
      </div>
      <!-- Terminal  End -->
    </div>


    <PowerScreen v-if="showPower" :kind="powerKind" @close="resetPower" />
  </div>
  </div>
</template>

<style lang="scss">
._is-large {
	// bulma 3rem;
	//height: 2.5rem;
	padding-bottom: 0.625rem;
	padding-top: 0.625rem;
}

._box {
	height: 2.5rem;
}

._footer {
	height: 3.5rem;
	border-top: 1px solid rgb(228 233 237);
}

._title {
	font-family: $family-sans-serif;
	font-size: 1rem;
	font-weight: 500;
	line-height: 1.5rem;
	letter-spacing: 0em;
	text-align: left;
	padding: 1.25rem 1.25rem 0.5rem 1.5rem;
	border-bottom: 1px solid rgb(228 233 237);
}

._is-normal {
	font-family: $family-sans-serif;
	font-size: 0.875rem;
	font-weight: 400;
	line-height: 1.25rem;
	letter-spacing: 0em;
	text-align: left;
}

._has-text-attention {
	color: hsla(18, 98%, 55%, 1);
}

._has-text-gray {
	color: hsla(208, 14%, 58%, 1);
}

._fixed-height {
	height: 2.75rem;
	min-height: 2.75rem;
}

.top-bar {
	position: relative;
	z-index: 20;
	height: 2.75rem;
	background: rgba(255, 255, 255, 1);

	.navbar-brand {
		margin-left: 1.25rem;

		.picon {
			cursor: pointer;
		}

		.navbar-item {
			height: 2.75rem;
			padding: 0.75rem 0.75rem 0.5rem;

			.icon {
				&:only-child {
					margin-left: 0;
					margin-right: 0;
				}
			}
		}

		.dropdown + .dropdown {
			margin-left: 0;
		}

		.dropdown-trigger,
		.tooltip-trigger {
			height: 1.5rem;
		}

		.dropdown-menu {
			margin-top: 0.5rem;
			min-width: 22.5rem;

			.dropdown-content {
				background: rgba(255, 255, 255, 1);
				border-radius: 10px;

				.dropdown-item {
					padding: 0.875rem 1.25rem;
					text-align: left;

					.item {
						height: 2rem;
					}
				}
			}
		}
	}

	.set-select {
		.select {
			&::after {
				border-color: #000 !important;
			}
		}

		select {
			background-color: transparent !important;
			border-color: #000 !important;
		}
	}

	.field {
		line-height: 1rem;
	}

	.switch {
		&.is-flex-direction-row-reverse {
			.control-label {
				padding-left: 0;
				padding-right: calc(0.75em - 1px);
			}
		}

		// TODO: remove this when the switch to be component.
		&._small input[type="checkbox"] {
			& + .check {
				width: 2.286em;
				height: 1.429em;
				padding: 0;

				&::before {
					width: 1.143em;
					height: 1.143em;
					margin-left: 2px;
					margin-right: 2px;
				}
			}

			&:checked + .check {
				&::before {
					transform: translate3d(80%, 0, 0);
				}
			}
		}
	}

	.update-container {
		.button.is-rounded {
			padding-left: calc(1em + 0.25em);
			padding-right: calc(1em + 0.25em);
			border-radius: 9999px !important;
		}
	}

	.button {
		&.is-small {
			height: 2em;
		}
	}

	.icon {
		color: rgb(74, 74, 74);
	}
}

.update-text-dot {
	position: relative;

	&::after {
		content: "";
		position: absolute;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background-color: $danger;
		right: -0.5rem;
		top: 0rem;
	}
}

.update-icon-dot {
	position: relative;

	&::after {
		content: "";
		position: absolute;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background-color: $danger;
		right: 0;
		top: 0;
	}
}

#sidebar-btn {
	display: none !important;
}

@media screen and (max-width: 480px) {
	#sidebar-btn {
		display: flex !important;
	}
}

@media (prefers-color-scheme: dark) {
	.top-bar {
		background: rgba(53, 54, 58, 1);

		.picon {
			color: #fff;
		}
	}
}

// TODO
._is-normal {
	/* Text 400Regular/Text03 */
	font-family: $family-sans-serif;
	font-style: normal;
	font-weight: 400;
	font-size: 0.875rem;
	line-height: 1.25rem;
	/* or 143% */
	font-feature-settings: "pnum" on, "lnum" on;
}

._has-background-blue {
	background: hsla(208, 100%, 75%, 1);
}

._modal {
	.modal-content {
		border-radius: 0.625rem;

		.message {
			margin-bottom: 0rem;
			border-radius: 0rem;

			.message-header {
				background: hsla(0, 0%, 100%, 1);
				border-bottom: 1px solid hsla(208, 16%, 94%, 1);
				//margin-top: 1.25rem;
				//margin-left: 1.5rem;
				padding: 1.25rem 1.5rem 0.75rem 1.5rem;

				> div {
					display: flex;
					//align-items: center;
					justify-content: center;
					vertical-align: middle;

					color: hsla(208, 20%, 20%, 1);

					font-family: $family-sans-serif;
					font-size: 1rem;
					font-weight: 500;
					line-height: 1.5rem;
					letter-spacing: 0em;
					text-align: left;
					font-feature-settings: "pnum" on, "lnum" on;

					.is-24x24 {
						width: 1.5rem;
						height: 1.5rem;
					}
				}

				> button {
					width: 1.5rem;
					height: 1.5rem;
					max-height: 1.5rem;
					max-width: 1.5rem;
					min-height: 1.5rem;
					min-width: 1.5rem;
					display: none;
				}
			}

			.message-body {
				background: hsla(0, 0%, 100%, 1);
				padding-top: 1rem;
				padding-bottom: 1rem;
			}
		}

		footer {
			border: 1px solid hsla(208, 16%, 94%, 1);

			button {
				border-radius: 0.875rem;
				border: none;
				color: hsla(0, 0%, 100%, 1);
				height: 2rem;

				img {
					width: 1.25rem;
					height: 1.25rem;
				}
			}
		}
	}
}

// Atrio header (Calm glass)
.atrio-header-wrap {
	position: relative;
	z-index: 20;
	padding: 1rem 0 0;
}

.top-bar.atrio-header {
	height: auto;
	min-height: 3.75rem;
	padding: 0.5rem 0.75rem 0.5rem 1rem;
	gap: 1rem;
	background: var(--atrio-glass-bg);
	backdrop-filter: var(--atrio-glass-blur);
	-webkit-backdrop-filter: var(--atrio-glass-blur);
	border-radius: 20px;
	box-shadow: inset 0 0 0 1px var(--atrio-glass-border);
	color: var(--atrio-text);

	.navbar-brand.atrio-actions {
		order: 3;
		margin-left: 0;
		align-items: center;

		.picon,
		.icon {
			color: var(--atrio-text);
		}

		.navbar-item {
			border-radius: var(--atrio-radius-sm);
			transition: background 0.2s;

			&:hover {
				background: var(--atrio-glass-hover);
			}
		}
	}
}

.atrio-brand {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	gap: 0.625rem;
	color: var(--atrio-text);
	font-size: 1.25rem;
	font-weight: 800;
	letter-spacing: -0.02em;

	img {
		width: 1.875rem;
		height: 1.875rem;
	}

	&:hover {
		color: var(--atrio-text);
	}
}

.atrio-header-icon {
	display: inline-flex;
	align-items: center;
	padding: 0;
	border: 0;
	background: none;
	color: inherit;
	cursor: pointer;
	border-radius: 0.375rem;

	&:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}
}

.atrio-search {
	flex: 1 1 18rem;
	max-width: 32rem;
	margin: 0 auto;
	display: flex;
	align-items: center;
	gap: 0.625rem;
	height: 2.75rem;
	padding: 0 0.5rem 0 0.875rem;
	border: 1px solid rgba(255, 255, 255, 0.1);
	border-radius: var(--atrio-radius-sm);
	background: rgba(255, 255, 255, 0.06);
	color: var(--atrio-text-soft);
	font: inherit;
	font-size: 0.875rem;
	cursor: pointer;
	transition: background 0.2s;

	&:hover {
		background: rgba(255, 255, 255, 0.1);
	}

	.atrio-search-label {
		flex: 1;
		overflow: hidden;
		text-align: left;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	kbd {
		padding: 0.1875rem 0.5rem;
		border-radius: 0.5rem;
		background: rgba(255, 255, 255, 0.08);
		color: var(--atrio-text);
		font: inherit;
		font-size: 0.75rem;
	}
}

@media screen and (max-width: 768px) {
	.atrio-search {
		flex: 0 0 2.75rem;
		justify-content: center;
		padding: 0;

		.atrio-search-label,
		kbd {
			display: none;
		}
	}
}

// Phones: the mark alone, and icons with comfortable tap areas that still fit in one row
@media screen and (max-width: 480px) {
	.top-bar.atrio-header {
		gap: 0.375rem;
		padding: 0.375rem 0.375rem 0.375rem 0.625rem;

		.navbar-brand.atrio-actions .navbar-item {
			justify-content: center;
			height: 2.75rem;
			padding: 0;
		}

		// The whole 40 x 44 area answers the tap, not only the 20 px icon
		.atrio-header-icon {
			justify-content: center;
			width: 2.5rem;
			height: 2.75rem;
		}

		// The tooltip wrappers are 24 px tall: the taller button would hang below the logo
		.navbar-brand.atrio-actions .b-tooltip,
		.navbar-brand.atrio-actions .tooltip-trigger {
			display: flex;
			align-items: center;
			height: 100%;
		}
	}

	.atrio-brand span {
		display: none;
	}

	.atrio-search {
		flex-basis: 2.5rem;
		margin: 0 auto 0 0;
	}
}
</style>

<style lang="scss">
// Atrio settings panel (shares the sheet styles of the app details panel)
.atrio-settings {
	width: min(32rem, calc(100% - 2rem));
	gap: 1rem;
}

// Prototype: the settings as a window in the middle, opened like the App Store, with the categories on the left
.atrio-window-backdrop {
	display: grid;
	place-items: center;
	padding: 1.25rem;
}

.atrio-settings.atrio-settings-window {
	position: relative;
	inset: auto;
	width: min(60rem, 100%);
	height: min(44rem, calc(100vh - 2.5rem));
	overflow: hidden;
}

.atrio-settings-layout {
	display: grid;
	flex: 1;
	grid-template-columns: 15rem minmax(0, 1fr);
	gap: 1.25rem;
	min-height: 0;
}

.atrio-settings-nav {
	display: flex;
	flex-direction: column;
	gap: 0.125rem;
	overflow-y: auto;
}

.atrio-settings-nav-item {
	display: flex;
	gap: 0.75rem;
	align-items: center;
	width: 100%;
	padding: 0.625rem 0.75rem;
	color: var(--atrio-text-soft);
	font-size: 0.9375rem;
	text-align: left;
	cursor: pointer;
	border: 0;
	border-radius: 0.75rem;
	background: transparent;

	> span:not(.icon) {
		flex: 1;
	}

	&:hover,
	&:focus-visible {
		background: rgba(255, 255, 255, 0.06);
		color: var(--atrio-text);
	}

	&.is-active {
		background: rgba(255, 255, 255, 0.1);
		color: var(--atrio-text);
		font-weight: 600;
	}
}

// A category that needs a look (an update waiting): a small dot after its name, which keeps its size
.atrio-settings-nav-item > span.atrio-settings-nav-dot {
	position: relative;
	flex: none;
	width: 0.5rem;
	height: 0.5rem;
	border-radius: 50%;
	background: #f87171;
}

// The category's name in the title is for phones only
.atrio-settings-title-category,
.atrio-settings-nav-chevron,
.atrio-settings-back {
	display: none !important;
}

// Focus moves to a category's heading on phones so screen readers announce it: no ring on a heading
.atrio-settings-content .atrio-settings-section > h3:focus {
	outline: none;
}

.atrio-settings-content {
	display: flex;
	flex-direction: column;
	gap: 1rem;
	min-height: 0;
	overflow-y: auto;
	padding-right: 0.25rem;
	scrollbar-color: rgba(255, 255, 255, 0.2) transparent;
	scrollbar-width: thin;
}

.atrio-window-enter-active,
.atrio-window-leave-active {
	transition: opacity 0.2s ease;

	.atrio-settings-window {
		transition: transform 0.2s ease;
	}
}

.atrio-window-enter-from,
.atrio-window-leave-to {
	opacity: 0;

	.atrio-settings-window {
		transform: scale(0.94);
	}
}

// Without motion the window only fades
@media (prefers-reduced-motion: reduce) {
	.atrio-window-enter-from .atrio-settings-window,
	.atrio-window-leave-to .atrio-settings-window {
		transform: none;
	}
}

// Phones: the list of categories first, then one category with a way back
@media (max-width: 768px) {
	.atrio-window-backdrop {
		padding: 0;
	}

	.atrio-settings.atrio-settings-window {
		width: 100%;
		height: 100%;
		max-height: none;
		border-radius: 0;
	}

	.atrio-settings-layout {
		grid-template-columns: minmax(0, 1fr);
	}

	.atrio-settings-nav-chevron {
		display: inline-flex !important;
		opacity: 0.5;
	}

	.atrio-settings-nav-item.is-active {
		background: transparent;
		font-weight: 400;
	}

	.atrio-settings-window.is-browsing .atrio-settings-content,
	.atrio-settings-window:not(.is-browsing) .atrio-settings-nav {
		display: none;
	}

	// The open category's name replaces Settings in the title
	.atrio-settings-title-category {
		display: inline !important;
	}

	.atrio-settings-title:not(:last-child) {
		display: none;
	}

	.atrio-settings-back {
		display: inline-flex !important;
		gap: 0.25rem;
		align-items: center;
		align-self: flex-start;
		padding: 0.25rem 0.5rem 0.25rem 0;
		color: var(--atrio-text-soft);
		cursor: pointer;
		border: 0;
		background: transparent;
	}
}

.atrio-settings-icon {
	display: grid;
	place-items: center;
	width: 3rem;
	height: 3rem;
	border-radius: 1rem;
	background: rgba(255, 255, 255, 0.08);
	color: var(--atrio-text);
}

.atrio-settings-section {
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
	padding: 0.75rem;
	border-radius: var(--atrio-radius-md, 20px);
	background: rgba(255, 255, 255, 0.04);
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);

	> h3 {
		margin: 0.125rem 0.5rem 0.375rem;
		color: var(--atrio-text-muted);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	// The Atrio update row comes from the old menu: fit it to the panel
	> ._is-large {
		margin: 0 !important;
		padding: 0.625rem 0.5rem !important;
		border-radius: 0.75rem;
		color: var(--atrio-text);

		._has-text-gray,
		.is-size-7 {
			color: var(--atrio-text-soft);
		}

		.pl-55 {
			padding-left: 2rem !important;
		}

		// Logo in the same column as the other rows' icons
		.atrio-update-logo {
			margin: 0 0.75rem 0 0 !important;
		}

		a {
			color: #67e8f9;
		}

		.button.is-dark {
			background: var(--atrio-text);
			color: #0b1120;
			font-weight: 700;
		}
	}
}

.atrio-setting-input {
	flex: 1;
	min-width: 0;
	height: 2.25rem;
	padding: 0 0.75rem;
	border: 1px solid rgba(255, 255, 255, 0.12);
	border-radius: 0.75rem;
	background: rgba(255, 255, 255, 0.06);
	color: var(--atrio-text);
	font: inherit;
	font-size: 0.875rem;
	outline: none;

	&::placeholder {
		color: var(--atrio-text-muted);
	}

	&:focus-visible {
		border-color: var(--atrio-accent);
	}
}

.atrio-setting-slider {
	min-height: 2.25rem;
	padding-top: 0;
	padding-left: 2.75rem;

	input[type='range'] {
		flex: 1;
		min-width: 0;
		accent-color: var(--atrio-accent);
		cursor: pointer;
	}

	.atrio-slider-end {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: 1.25rem;
		color: var(--atrio-text-soft);
		font-weight: 700;
		line-height: 1;
	}

	.is-small-a {
		font-size: 0.75rem;
	}

	.is-large-a {
		font-size: 1.25rem;
	}
}

.atrio-setting-row {
	display: flex;
	gap: 0.75rem;
	align-items: center;
	min-height: 3rem;
	padding: 0.375rem 0.5rem;
	border-radius: 0.75rem;
	color: var(--atrio-text);

	&:hover {
		background: rgba(255, 255, 255, 0.04);
	}

	> .icon {
		flex-shrink: 0;
		color: var(--atrio-text-soft);
	}

	.field {
		margin: 0;
	}

	.select select {
		border-color: rgba(255, 255, 255, 0.12);
		background: rgba(255, 255, 255, 0.06);
		color: var(--atrio-text);

		option {
			background: #111a2e;
		}
	}

	.select:not(.is-multiple):not(.is-loading)::after {
		border-color: var(--atrio-text-soft);
	}

	.switch input[type='checkbox'] + .check {
		background: rgba(255, 255, 255, 0.18);
	}

	.switch input[type='checkbox']:checked + .check {
		background: var(--atrio-accent);
	}
}

.atrio-setting-label {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 0.125rem;
	min-width: 0;
	font-size: 0.9375rem;
	font-weight: 600;
}

.atrio-setting-note {
	display: inline-flex;
	align-items: center;
	gap: 0.25rem;
	color: var(--atrio-text-muted);
	font-size: 0.75rem;
	font-weight: 500;
}

.atrio-setting-value {
	color: var(--atrio-text-soft);
	font-size: 0.875rem;
	font-variant-numeric: tabular-nums;
}

.atrio-bell {
	position: relative;
}

.atrio-bell-badge {
	position: absolute;
	top: -0.375rem;
	right: -0.5rem;
	min-width: 1.125rem;
	height: 1.125rem;
	padding: 0 0.3125rem;
	border-radius: 999px;
	background: #f87171;
	color: #fff;
	font-size: 0.6875rem;
	font-weight: 700;
	line-height: 1.125rem;
	text-align: center;
}

.atrio-settings-power {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 0.5rem;
	margin-top: 0.5rem;

	.atrio-button {
		justify-content: center;
	}

	.atrio-button.is-danger {
		border-color: rgba(248, 113, 113, 0.35);
		color: #fca5a5;

		&:hover {
			background: rgba(248, 113, 113, 0.12);
		}
	}
}
</style>
