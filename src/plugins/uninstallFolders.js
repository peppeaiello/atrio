// What CasaOS deletes when an app is uninstalled with "Delete userdata" ticked (CasaOS-AppManagement 0.4.16,
// ComposeApp.Uninstall): for every volume whose host path contains the app's name anywhere, the path cut right
// after that name, removed with everything inside. For the official Immich that is /DATA/Gallery/immich, the
// photo library, not a config folder. Atrio shows the list before asking. No I/O here, so the tests run it
// with Node.

// filepath.Join of Go for an absolute path: one slash between parts, no trailing slash, no "." parts
function joinClean(prefix, name) {
	return `/${`${prefix}/${name}`.split('/').filter((part) => part && part !== '.').join('/')}`
}

function volumeSource(volume) {
	if (typeof volume === 'string') {
		// "source:target[:mode]"; a volume with no source is a target only
		const parts = volume.split(':')
		return parts.length > 1 ? parts[0] : ''
	}
	return volume && typeof volume.source === 'string' ? volume.source : ''
}

/** The folders CasaOS removes for `name` with this compose file (parsed), sorted, each once. */
export function foldersDeletedOnUninstall(compose, name) {
	if (!name || !compose || typeof compose !== 'object') return []
	const found = new Set()
	for (const service of Object.values(compose.services || {})) {
		for (const volume of service?.volumes || []) {
			// The App Store writes the app's name as $AppID, which CasaOS fills in
			const source = volumeSource(volume).replace(/\$\{AppID\}|\$AppID\b/g, () => name)
			// A volume Docker keeps by name ("immich_data") is not a folder: CasaOS finds nothing to remove there
			if (!source.startsWith('/') || !source.includes(name)) continue
			found.add(joinClean(source.split(name)[0], name))
		}
	}
	return [...found].sort()
}

/** The ones outside the apps' own folder: someone's photos, media or documents may be there. */
export function outsideAppData(folders, appData = '/DATA/AppData') {
	return folders.filter((folder) => folder !== appData && !folder.startsWith(`${appData}/`))
}
