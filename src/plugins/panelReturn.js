// One step back from a panel to the window that opened it (Server → Hardware → back to Server).
// The opener calls openWithReturn(); the panel takes the way back in its show() with takeReturn() and keeps it
// while it is open, so closing it any other way simply forgets it. No I/O here, so the tests run it with Node.
let pending = null

function emitWith(bus, open, way) {
	pending = way
	try {
		bus.$emit(...open)
	}
	finally {
		// A panel that did not take it (not there, or already open on its own) must not pass it to the next one
		pending = null
	}
}

/**
 * Opens a panel with `open` (an EventBus event and its arguments) and leaves it the way back: `back` (the event
 * that reopens the opener, with its arguments) and `label`, the opener's name to translate. `then` is the
 * opener's own way back, if it has one, which it gets again when it reopens (Server → Backup center → Folder backups).
 */
export function openWithReturn(bus, open, back, label, then = null) {
	emitWith(bus, open, { open: back, label, then })
}

/** Goes back: reopens the opener, with its own way back if it had one. */
export function goBack(bus, way) {
	emitWith(bus, way.open, way.then || null)
}

/** The way back left for the panel that is opening, or null; only the first to ask gets it. */
export function takeReturn() {
	const way = pending
	pending = null
	return way
}
