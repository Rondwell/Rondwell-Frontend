import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/**
 * P0-1 — `/vendor/bookings` is retired.
 *
 * This route was an early prototype of "the events a vendor is booked for".
 * It was never wired to the platform: its page rendered a literal
 * `Loading bookings…` paragraph forever, and the only data source it could
 * have used (`api.getBookingDetail` in `$lib/utils/api.ts`) is an in-memory
 * mock object with two hardcoded rows — no backend behind it at all.
 *
 * The real, API-backed version of this job is `/vendor/collab`, which reads
 * `GET /vendor/collaborations` via `$lib/services/vendor.services.ts` and
 * covers inbound requests, accepted collaborations and sent requests.
 *
 * So rather than leave a dead screen reachable, we redirect permanently.
 * 308 (rather than 302) because the move is permanent and we want the old
 * URL's SEO/bookmarks transferred to the collaborations page.
 *
 * There is deliberately no `+page.svelte` here: this `load` always throws, so
 * SvelteKit issues the redirect before it ever tries to render a component.
 */
export const load: PageLoad = () => {
	redirect(308, '/vendor/collab');
};
