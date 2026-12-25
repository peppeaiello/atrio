<script>
// The backup key in sight: the key that encrypts and signs every backup of this server (backup.key, made with the
// first backup), shown only on request, with what losing it means and how to open a backup without Atrio.
// In Settings → Settings file, next to the file that carries it to a new machine.
import { backupKey } from '@/plugins/appBackup'
import { copyText } from '@/plugins/copyText'
import InstallCommand from '@/components/InstallCommand.vue'
import { OPEN_COMMAND, RESTIC_COMMAND } from '@/plugins/backupKey'

export default {
	name: 'BackupKey',
	compatConfig: { MODE: 3 },
	components: { InstallCommand },
	data() {
		return {
			key: '',
			// null: not read yet; false: there is no key on this server yet
			exists: null,
			howOpen: false,
			error: '',
			command: OPEN_COMMAND,
			resticCommand: RESTIC_COMMAND,
		}
	},
	async mounted() {
		// Only whether there is one: the key itself is read when asked for, and forgotten when the window closes
		this.exists = Boolean(await backupKey())
	},
	methods: {
		async toggle() {
			this.error = ''
			if (this.key) {
				this.key = ''
				return
			}
			this.key = await backupKey()
			if (!this.key) this.error = this.$t('The backup key could not be read')
		},
		copyKey() {
			copyText(this, this.key, 'Key copied')
		},
	},
}
</script>

<template>
	<section class="atrio-settings-section atrio-backup-key">
		<h3>{{ $t('Backup key') }}</h3>
		<p class="atrio-backup-key-note">
			{{ $t('Every backup of this server is encrypted and signed with this key. Without it, the backups cannot be opened on another machine: keep a copy away from this server, for example in a password manager. The settings file carries it too.') }}
		</p>

		<p v-if="exists === false" class="atrio-backup-key-note">{{ $t('No key yet: it is made with the first backup.') }}</p>

		<template v-else-if="exists">
			<div class="atrio-setting-row">
				<b-icon icon="key-outline" pack="mdi" size="is-20" />
				<span class="atrio-setting-label">
					{{ $t('Backup key') }}
					<small :class="{ 'is-mono': key }" class="atrio-setting-note atrio-backup-key-value">{{ key || '•••• •••• •••• ••••' }}</small>
				</span>
				<button class="atrio-button is-small" type="button" @click="toggle">{{ key ? $t('Hide') : $t('Show the key') }}</button>
				<button v-if="key" class="atrio-button is-small" type="button" @click="copyKey">{{ $t('Copy') }}</button>
			</div>
			<p v-if="error" class="atrio-backups-error" role="alert">{{ error }}</p>

			<button :aria-expanded="howOpen" class="atrio-backup-key-more" type="button" @click="howOpen = !howOpen">
				<b-icon :icon="howOpen ? 'chevron-down' : 'chevron-right'" pack="mdi" size="is-16" />
				{{ $t('Open a backup without Atrio') }}
			</button>
			<div v-if="howOpen" class="atrio-backup-key-how">
				<p>{{ $t('Each backup is a .tar.gz file in the backup folder, with a .info file of the same name that says when it was made. On any Linux or Mac computer with openssl:') }}</p>
				<ol>
					<li>{{ $t('Put the key, on one line, in a file named backup.key next to the backup.') }}</li>
					<li>{{ $t('In that folder, run this command, with the name of the backup in place of BACKUP:') }}</li>
				</ol>
				<InstallCommand :command="command" />
				<p>{{ $t('The files come back in the restored folder, with their full paths. Backups made before Atrio 0.1.15 are not encrypted: tar alone opens them.') }}</p>
				<p>{{ $t('Backups that save only what changed are in a folder named restic-… inside @folders (folder backups) or @apps (app backups). They open with restic (restic.net), on Linux, Mac or Windows: put backup.key in @folders or @apps, and run this command there, with the path of the folder in place of FOLDER (for an app, one of its data folders, or /var/lib/casaos/apps/ and its name for its settings). "snapshots" in place of "restore…" lists every backup.') }}</p>
				<InstallCommand :command="resticCommand" />
				<p>{{ $t('If there is more than one restic-… folder, write the name of one in place of restic-*: each opens with the key it was made with.') }}</p>
			</div>
		</template>
	</section>
</template>

<style lang="scss">
.atrio-backup-key {
	.atrio-backup-key-note,
	.atrio-backup-key-how p,
	.atrio-backup-key-how li {
		margin: 0 0.5rem;
		color: var(--atrio-text-muted);
		font-size: 0.8125rem;
		line-height: 1.45;
	}

	.atrio-backup-key-value {
		overflow-wrap: anywhere;
	}

	.atrio-backup-key-more {
		display: inline-flex;
		gap: 0.25rem;
		align-items: center;
		align-self: flex-start;
		margin: 0.25rem 0.25rem 0;
		padding: 0.25rem;
		color: var(--atrio-text-soft);
		font-size: 0.8125rem;
		cursor: pointer;
		border: 0;
		background: transparent;
	}

	.atrio-backup-key-how {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding-bottom: 0.25rem;

		ol {
			margin: 0 0.5rem 0 1.75rem;
			list-style: decimal;
		}

		.atrio-backups-install {
			margin: 0 0.5rem;
		}
	}
}
</style>
