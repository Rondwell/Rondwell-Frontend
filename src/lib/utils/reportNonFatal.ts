/**
 * Non-fatal failure reporting — the replacement for `.catch(() => {})`.
 *
 * Audit P1-10: dozens of call sites swallowed errors outright, so a failing
 * microservice left a tile at `0`, a list empty, or a profile unset with no
 * trace anywhere. Use this wherever a failure is genuinely survivable (a
 * secondary tile, a best-effort prefetch) but still worth knowing about:
 *
 *   getBudget(id).catch((e) => reportNonFatal('event-overview:budget', e));
 *
 * If the user would otherwise be shown wrong or empty data, ALSO render an
 * honest state (see `$lib/components/InlineRetry.svelte`) — logging alone is
 * not a UI.
 *
 * Repeats of the same scope + message inside a short window are collapsed so
 * pollers (unread counts, settlement checks) cannot flood the console.
 */

const DEDUPE_WINDOW_MS = 10_000;
const lastSeen = new Map<string, number>();

function describe(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === 'string') return error;
	try {
		return JSON.stringify(error);
	} catch {
		return String(error);
	}
}

export function reportNonFatal(
	scope: string,
	error: unknown,
	context?: Record<string, unknown>
): void {
	const message = describe(error);
	const key = `${scope}::${message}`;
	const now = Date.now();
	const previous = lastSeen.get(key);
	if (previous !== undefined && now - previous < DEDUPE_WINDOW_MS) return;
	lastSeen.set(key, now);

	// Keep the map bounded on long-lived tabs.
	if (lastSeen.size > 200) {
		for (const [k, t] of lastSeen) {
			if (now - t >= DEDUPE_WINDOW_MS) lastSeen.delete(k);
		}
	}

	if (context) console.warn(`[non-fatal] ${scope}: ${message}`, context, error);
	else console.warn(`[non-fatal] ${scope}: ${message}`, error);
}
