/**
 * Form draft persistence — survives accidental navigation, tab closes and
 * browser crashes on long multi-step forms (Create Event, Edit Event).
 *
 * Deliberately conservative about what it writes:
 *   - Storage is namespaced and versioned, so a shape change invalidates old
 *     drafts instead of restoring garbage into a new form.
 *   - Drafts expire (default 7 days) so a stale half-filled event doesn't
 *     resurrect months later.
 *   - `stripKeys` lets callers drop sensitive or huge fields (card data, File
 *     objects, base64 image blobs) before anything touches disk.
 */

const NAMESPACE = 'rondwell:draft';

export interface DraftEnvelope<T> {
	v: number;
	savedAt: number;
	data: T;
}

export interface DraftOptions {
	/** Bump when the form's shape changes to invalidate older drafts. */
	version?: number;
	/** How long a draft stays restorable. Default 7 days. */
	maxAgeMs?: number;
	/** `local` survives a browser restart; `session` dies with the tab. */
	storage?: 'local' | 'session';
	/** Top-level keys to omit before persisting (secrets, files, blobs). */
	stripKeys?: string[];
}

const DEFAULTS: Required<Omit<DraftOptions, 'stripKeys'>> & { stripKeys: string[] } = {
	version: 1,
	maxAgeMs: 7 * 24 * 60 * 60 * 1000,
	storage: 'local',
	stripKeys: [],
};

function backend(kind: 'local' | 'session'): Storage | null {
	if (typeof window === 'undefined') return null;
	try {
		const s = kind === 'session' ? window.sessionStorage : window.localStorage;
		// Safari private mode throws only on write — probe it.
		const probe = `${NAMESPACE}:probe`;
		s.setItem(probe, '1');
		s.removeItem(probe);
		return s;
	} catch {
		return null;
	}
}

function keyFor(id: string) {
	return `${NAMESPACE}:${id}`;
}

/** Drop keys that must never be written, plus values JSON can't round-trip. */
function sanitize<T>(data: T, stripKeys: string[]): unknown {
	if (data === null || typeof data !== 'object') return data;
	if (Array.isArray(data)) return data.map((v) => sanitize(v, stripKeys));

	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
		if (stripKeys.includes(k)) continue;
		if (typeof v === 'function') continue;
		if (typeof File !== 'undefined' && v instanceof File) continue;
		if (typeof Blob !== 'undefined' && v instanceof Blob) continue;
		if (typeof v === 'string' && v.startsWith('data:') && v.length > 50_000) continue;
		out[k] = sanitize(v, stripKeys);
	}
	return out;
}

/** Write a draft. Silently no-ops when storage is unavailable or full. */
export function saveDraft<T>(id: string, data: T, options: DraftOptions = {}): boolean {
	const o = { ...DEFAULTS, ...options };
	const store = backend(o.storage);
	if (!store) return false;
	try {
		const envelope: DraftEnvelope<unknown> = {
			v: o.version,
			savedAt: Date.now(),
			data: sanitize(data, o.stripKeys),
		};
		store.setItem(keyFor(id), JSON.stringify(envelope));
		return true;
	} catch {
		// Quota exceeded — drop the stale draft rather than wedging the form.
		try {
			store.removeItem(keyFor(id));
		} catch {
			/* storage is gone entirely; nothing useful left to do */
		}
		return false;
	}
}

/** Read a draft, or `null` if missing, expired, or from an older version. */
export function loadDraft<T>(id: string, options: DraftOptions = {}): { data: T; savedAt: number } | null {
	const o = { ...DEFAULTS, ...options };
	const store = backend(o.storage);
	if (!store) return null;
	try {
		const raw = store.getItem(keyFor(id));
		if (!raw) return null;
		const envelope = JSON.parse(raw) as DraftEnvelope<T>;
		if (!envelope || typeof envelope !== 'object') return null;
		if (envelope.v !== o.version) {
			store.removeItem(keyFor(id));
			return null;
		}
		if (Date.now() - envelope.savedAt > o.maxAgeMs) {
			store.removeItem(keyFor(id));
			return null;
		}
		return { data: envelope.data, savedAt: envelope.savedAt };
	} catch {
		return null;
	}
}

export function clearDraft(id: string, options: DraftOptions = {}): void {
	const o = { ...DEFAULTS, ...options };
	try {
		backend(o.storage)?.removeItem(keyFor(id));
	} catch {
		/* nothing to clear */
	}
}

export function hasDraft(id: string, options: DraftOptions = {}): boolean {
	return loadDraft(id, options) !== null;
}

/** "2 hours ago" style label for the restore prompt. */
export function describeDraftAge(savedAt: number): string {
	const diff = Math.max(0, Date.now() - savedAt);
	const mins = Math.floor(diff / 60_000);
	if (mins < 1) return 'just now';
	if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
	const days = Math.floor(hours / 24);
	return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * Debounced autosave bound to a form id. Call `schedule(data)` on every change;
 * it coalesces writes so typing doesn't hammer storage. Call `flush()` before
 * an intentional navigation and `dispose()` on unmount.
 */
export function createDraftAutosaver<T>(id: string, options: DraftOptions & { debounceMs?: number } = {}) {
	const { debounceMs = 800, ...draftOptions } = options;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: T | null = null;

	function flush() {
		if (timer) {
			clearTimeout(timer);
			timer = null;
		}
		if (pending !== null) {
			saveDraft(id, pending, draftOptions);
			pending = null;
		}
	}

	return {
		schedule(data: T) {
			pending = data;
			if (timer) clearTimeout(timer);
			timer = setTimeout(flush, debounceMs);
		},
		flush,
		clear() {
			if (timer) clearTimeout(timer);
			timer = null;
			pending = null;
			clearDraft(id, draftOptions);
		},
		dispose() {
			if (timer) clearTimeout(timer);
			timer = null;
			pending = null;
		},
	};
}
