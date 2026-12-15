import { browser } from '$app/environment';

/**
 * Anonymous visitor beacon for the public marketing surfaces.
 *
 * Everything in here is best-effort telemetry: it must never throw, never
 * block a navigation and never run during SSR. The server hashes the session
 * id together with the IP and user-agent — no raw identifiers are stored.
 */
const BASE = `${import.meta.env.VITE_API_URL || ''}/api/v1/admin`;

const SESSION_KEY = 'rw_sid';
const MAX_QUEUE = 20;
const FLUSH_DELAY_MS = 800;

export type VisitorEventType = 'PAGE_VIEW' | 'CTA_CLICK';

interface QueuedVisitorEvent {
	type: VisitorEventType;
	name?: string;
	path: string;
	referrer?: string;
	utm?: {
		source?: string;
		medium?: string;
		campaign?: string;
		term?: string;
		content?: string;
	};
	sessionId: string;
}

let queue: QueuedVisitorEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleBound = false;

function randomId(): string {
	try {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
	} catch {
		// fall through to the non-crypto id below
	}
	return `rw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * A per-tab anonymous id held in sessionStorage. Returns an empty string when
 * storage is unavailable (private mode, blocked cookies, SSR) — callers treat
 * that as "do not track".
 */
export function getSessionId(): string {
	if (!browser) return '';
	try {
		let sid = sessionStorage.getItem(SESSION_KEY);
		if (!sid) {
			sid = randomId();
			sessionStorage.setItem(SESSION_KEY, sid);
		}
		return sid;
	} catch {
		return '';
	}
}

function readUtm(): QueuedVisitorEvent['utm'] {
	try {
		const params = new URLSearchParams(window.location.search);
		const read = (key: string): string | undefined => {
			const value = String(params.get(key) ?? '').trim();
			return value ? value.slice(0, 200) : undefined;
		};
		return {
			source: read('utm_source'),
			medium: read('utm_medium'),
			campaign: read('utm_campaign'),
			term: read('utm_term'),
			content: read('utm_content')
		};
	} catch {
		return undefined;
	}
}

function readReferrer(): string | undefined {
	try {
		const ref = String(document.referrer || '').trim();
		return ref ? ref.slice(0, 500) : undefined;
	} catch {
		return undefined;
	}
}

function send(events: QueuedVisitorEvent[]): void {
	if (!events.length) return;
	const url = `${BASE}/track`;
	// `sessionId` must be TOP-LEVEL: the backend reads req.body.sessionId once
	// and applies it to the whole batch. Sending it only per-event meant every
	// row was stored with an empty sessionId, so the HQ "Sessions" figure could
	// never exceed 1.
	const body = JSON.stringify({ events, sessionId: events[0]?.sessionId ?? getSessionId() });

	try {
		if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
			const blob = new Blob([body], { type: 'application/json' });
			if (navigator.sendBeacon(url, blob)) return;
		}
	} catch {
		// fall through to keepalive fetch
	}

	try {
		void fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body,
			keepalive: true
		}).catch(() => {
			// telemetry is non-critical
		});
	} catch {
		// telemetry is non-critical
	}
}

function flush(): void {
	if (flushTimer) {
		clearTimeout(flushTimer);
		flushTimer = null;
	}
	if (!queue.length) return;
	const batch = queue.slice(0, MAX_QUEUE);
	queue = [];
	send(batch);
}

function bindLifecycle(): void {
	if (lifecycleBound || !browser) return;
	lifecycleBound = true;
	try {
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'hidden') flush();
		});
		window.addEventListener('pagehide', () => flush());
	} catch {
		// listeners are optional
	}
}

function enqueue(event: QueuedVisitorEvent): void {
	if (!browser) return;
	try {
		bindLifecycle();
		queue.push(event);
		if (queue.length >= MAX_QUEUE) {
			flush();
			return;
		}
		if (flushTimer) clearTimeout(flushTimer);
		flushTimer = setTimeout(flush, FLUSH_DELAY_MS);
	} catch {
		// never let telemetry break a page
	}
}

export function trackPageView(path: string): void {
	if (!browser) return;
	try {
		const sessionId = getSessionId();
		if (!sessionId) return;
		enqueue({
			type: 'PAGE_VIEW',
			path: String(path ?? '').slice(0, 300),
			referrer: readReferrer(),
			utm: readUtm(),
			sessionId
		});
	} catch {
		// no-op
	}
}

export function trackCta(name: string, path: string): void {
	if (!browser) return;
	try {
		const sessionId = getSessionId();
		if (!sessionId) return;
		enqueue({
			type: 'CTA_CLICK',
			name: String(name ?? '').slice(0, 120),
			path: String(path ?? '').slice(0, 300),
			referrer: readReferrer(),
			utm: readUtm(),
			sessionId
		});
	} catch {
		// no-op
	}
}

/** Force the pending queue out now (used right before a full page unload). */
export function flushTrackingQueue(): void {
	if (!browser) return;
	try {
		flush();
	} catch {
		// no-op
	}
}
