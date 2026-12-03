/**
 * Event Data Cache Store
 *
 * Caches event data and collections at the event-level so tab navigation
 * (Overview, Attendees, Registration, etc.) is instant while still supporting
 * stale-while-revalidate ("fast refresh") whenever returning to Overview or
 * after mutations.
 *
 * Usage in pages:
 *   const { event, collections, loading, error } = getEventCache(eventId);
 *   // Reactive Svelte stores — subscribe or read with $event, $loading, etc.
 *
 * After mutations (update, publish, etc.):
 *   primeEventCache(eventId, updatedEvent); // optional immediate optimistic sync
 *   invalidateEventCache(eventId);          // background/next-read revalidation
 */

import { getEventById, getMyCollections } from '$lib/services/event.services';
import { get, writable, type Writable } from 'svelte/store';

const STALE_MS = 5 * 60 * 1000; // 5 minutes

interface CacheEntry {
	event: Writable<any>;
	collections: Writable<any[]>;
	loading: Writable<boolean>;
	error: Writable<string>;
	/** HTTP status from the last failed fetch (0 when no error). */
	errorStatus: Writable<number>;
	fetchedAt: number;
	requestSeq: number;
	promise: Promise<void> | null;
}

const cache = new Map<string, CacheEntry>();

function createEntry(): CacheEntry {
	return {
		event: writable(null),
		collections: writable([]),
		loading: writable(true),
		error: writable(''),
		errorStatus: writable(0),
		fetchedAt: 0,
		requestSeq: 0,
		promise: null
	};
}

function getOrCreateEntry(eventId: string): CacheEntry {
	let entry = cache.get(eventId);
	if (!entry) {
		entry = createEntry();
		cache.set(eventId, entry);
	}
	return entry;
}

function isStale(entry: CacheEntry): boolean {
	return Date.now() - entry.fetchedAt > STALE_MS;
}

async function fetchAndPopulate(
	eventId: string,
	entry: CacheEntry,
	showLoading = true
): Promise<void> {
	const seq = ++entry.requestSeq;
	if (showLoading) {
		entry.loading.set(true);
	}
	entry.error.set('');
	entry.errorStatus.set(0);

	try {
		const [event, collections] = await Promise.all([
			getEventById(eventId),
			getMyCollections().catch(() => get(entry.collections) ?? [])
		]);

		// Ignore superseded in-flight responses if a newer refresh was started
		if (seq !== entry.requestSeq) return;

		if (event) {
			entry.event.set(event);
			entry.fetchedAt = Date.now();
		} else if (get(entry.event) === null) {
			entry.error.set('Event details could not be loaded.');
			entry.fetchedAt = 0;
		}
		if (Array.isArray(collections)) {
			entry.collections.set(collections);
		}
	} catch (e: any) {
		if (seq !== entry.requestSeq) return;

		const status = typeof e?.status === 'number' ? e.status : 0;
		const hasExistingData = get(entry.event) !== null;

		// For hard auth/not-found errors, drop cached data immediately so a
		// revoked/deleted event is never shown. For transient network/5xx errors
		// during a background fast-refresh, keep existing valid cached data intact.
		if (status === 401 || status === 403 || status === 404 || !hasExistingData) {
			entry.error.set(e?.message ?? 'Failed to load event');
			entry.errorStatus.set(status);
		}
		if (status === 401 || status === 403 || status === 404) {
			entry.event.set(null);
			entry.fetchedAt = 0;
		}
	} finally {
		if (seq === entry.requestSeq) {
			entry.loading.set(false);
			entry.promise = null;
		}
	}
}

/**
 * Get cached event data stores for a given eventId.
 * Triggers a fetch only if data is missing or stale.
 * Returns reactive Svelte stores.
 */
export function getEventCache(eventId: string) {
	if (!eventId) {
		return {
			event: writable(null),
			collections: writable<any[]>([]),
			loading: writable(true),
			error: writable(''),
			errorStatus: writable(0)
		};
	}

	const entry = getOrCreateEntry(eventId);

	// Fetch if no data yet or stale
	const hasData = get(entry.event) !== null;
	if (!hasData || isStale(entry)) {
		if (!entry.promise) {
			if (hasData) {
				// Stale data: refresh in background without showing loading skeleton
				entry.loading.set(false);
				entry.promise = fetchAndPopulate(eventId, entry, false);
			} else {
				// No data: show loading skeleton
				entry.promise = fetchAndPopulate(eventId, entry, true);
			}
		}
	} else {
		entry.loading.set(false);
	}

	return {
		event: entry.event,
		collections: entry.collections,
		loading: entry.loading,
		error: entry.error,
		errorStatus: entry.errorStatus
	};
}

/**
 * Stale-while-revalidate refresh for an event.
 * When `silent` is true and cached event data already exists, keeps existing UI
 * visible (loading remains false) while fetching fresh data in the background.
 */
export function refreshEventCache(
	eventId: string,
	options: { silent?: boolean } = {}
): Promise<void> {
	if (!eventId) return Promise.resolve();

	const entry = getOrCreateEntry(eventId);
	const hasData = get(entry.event) !== null;
	const showLoading = hasData ? options.silent === false : true;

	// If an explicit non-silent refresh was asked or a silent background refresh
	// should run after a mutation/back-nav, start a fresh request if none running.
	if (!entry.promise || !options.silent) {
		if (!showLoading) {
			entry.loading.set(false);
		}
		entry.promise = fetchAndPopulate(eventId, entry, showLoading);
	}
	return entry.promise;
}

/**
 * Immediately seed the cache with a known up-to-date event object (e.g. from PUT response).
 */
export function primeEventCache(eventId: string, event: any): void {
	if (!eventId || !event) return;
	const entry = getOrCreateEntry(eventId);
	entry.event.set(event);
	entry.loading.set(false);
	entry.error.set('');
	entry.errorStatus.set(0);
	entry.fetchedAt = Date.now();
}

/**
 * Force invalidate cache for an event. Next getEventCache() call will re-fetch,
 * and if data already exists in memory it triggers a background fast refresh immediately.
 */
export function invalidateEventCache(eventId: string) {
	if (!eventId) return;
	const entry = cache.get(eventId);
	if (entry) {
		entry.fetchedAt = 0;
		entry.promise = null;
		if (typeof window !== 'undefined' && get(entry.event) !== null) {
			entry.promise = fetchAndPopulate(eventId, entry, false);
		}
	}
}

/**
 * Update the cached event data directly (optimistic update after mutations).
 * Avoids a full re-fetch when you already have the updated data.
 */
export function updateEventCache(eventId: string, updater: (event: any) => any) {
	const entry = cache.get(eventId);
	if (entry) {
		const current = get(entry.event);
		if (current) {
			entry.event.set(updater(current));
			entry.fetchedAt = Date.now(); // reset staleness
		}
	}
}

/**
 * Clear all cached event data (e.g., on logout).
 */
export function clearEventCache() {
	cache.clear();
}
