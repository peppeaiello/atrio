import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldersDeletedOnUninstall, outsideAppData } from '../../src/plugins/uninstallFolders.js'

test('the official Immich loses its photo library, not only a config folder', () => {
	const compose = { services: {
		'immich-server': { volumes: ['/DATA/Gallery/immich:/usr/src/app/upload', '/etc/localtime:/etc/localtime:ro'] },
		'immich-machine-learning': { volumes: [{ type: 'bind', source: '/DATA/AppData/immich/model-cache', target: '/cache' }] },
	} }
	const folders = foldersDeletedOnUninstall(compose, 'immich')
	assert.deepEqual(folders, ['/DATA/AppData/immich', '/DATA/Gallery/immich'])
	assert.deepEqual(outsideAppData(folders), ['/DATA/Gallery/immich'])
})

test('the path is cut right after the name, wherever it is', () => {
	const compose = { services: { app: { volumes: ['/media/usb/qbittorrent-downloads/done:/done', '/DATA/Downloads:/downloads'] } } }
	assert.deepEqual(foldersDeletedOnUninstall(compose, 'qbittorrent'), ['/media/usb/qbittorrent'])
})

test('nothing for volumes without the name, named volumes or a missing compose', () => {
	assert.deepEqual(foldersDeletedOnUninstall({ services: { a: { volumes: ['/DATA/Media:/media', 'data:/data', '/cache'] } } }, 'jellyfin'), [])
	assert.deepEqual(foldersDeletedOnUninstall(null, 'x'), [])
	assert.deepEqual(foldersDeletedOnUninstall({ services: {} }, ''), [])
})

test('inside the apps folder is not called outside', () => {
	assert.deepEqual(outsideAppData(['/DATA/AppData/x', '/DATA/AppDataX/y', '/DATA/AppData']), ['/DATA/AppDataX/y'])
})

test('the name written as $AppID by the App Store is filled in', () => {
	const compose = { services: { app: { volumes: ['/DATA/AppData/$AppID/config:/config', { source: '/DATA/Media/${AppID}/x', target: '/x' }, '/DATA/$AppIDs:/y'] } } }
	assert.deepEqual(foldersDeletedOnUninstall(compose, 'plex'), ['/DATA/AppData/plex', '/DATA/Media/plex'])
})

test('a volume kept by Docker is not a folder, even with the name of the app in it', () => {
	const compose = { services: { app: { volumes: ['immich_data:/data', { type: 'volume', source: 'immich-db', target: '/db' }] } } }
	assert.deepEqual(foldersDeletedOnUninstall(compose, 'immich'), [])
})
