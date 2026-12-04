// The order of the apps on the dashboard, as AppSection.vue keeps it in the user's custom storage.
// Pure, tested with Node (pnpm test:ui).

/**
 * The saved order brought up to date with the apps there are now (`names`, in their natural order):
 * apps no longer there are dropped, a new built-in app (`isBuiltIn`) goes right after the built-in apps
 * already placed, any other new app at the end. With no built-in app placed yet, the new ones go first.
 */
export function mergeAppOrder(saved, names, isBuiltIn) {
	const list = Array.isArray(saved) ? saved : []
	const existing = list.filter((name) => names.includes(name))
	const future = names.filter((name) => !list.includes(name))
	const after = existing.reduce((last, name, index) => (isBuiltIn(name) ? index + 1 : last), 0)
	return [
		...existing.slice(0, after),
		...future.filter(isBuiltIn),
		...existing.slice(after),
		...future.filter((name) => !isBuiltIn(name)),
	]
}
