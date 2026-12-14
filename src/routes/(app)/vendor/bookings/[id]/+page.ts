import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/**
 * P0-1 — `/vendor/bookings/[id]` is retired.
 *
 * The page this `load` used to feed crashed on sight: its `load` had been
 * commented out, so `data.booking` was `undefined` and the component's first
 * statement (`[...data.booking.supplies]`) threw
 * `TypeError: Cannot read properties of undefined (reading 'supplies')` for
 * anyone who reached the URL. It was also the source of 9 `svelte-check`
 * errors ("Property 'booking' does not exist on type '{ user: ... }'").
 *
 * It could not be repaired in place, because there is no booking API to repair
 * it against: `api.getBookingDetail()` is a hardcoded two-row mock in
 * `$lib/utils/api.ts`, and its `updateLogistics()` writes to that same
 * in-memory object. Reviving the screen would have meant shipping fake data.
 *
 * The real model is a *collaboration*: `getCollaboration(id)` →
 * `GET /vendor/collaborations/:id`, surfaced by `/vendor/collab`. A "booking"
 * in the old prototype — an event the vendor is committed to, with an amount
 * and a payment state — is exactly an ACCEPTED/PAYMENT_PENDING/CONFIRMED
 * collaboration, which `AcceptedDetailModal` already renders (amount, payment
 * status, messaging, deliverables, invoice).
 *
 * The old `[id]` cannot be carried across: collaborations have no detail
 * *route*, only a modal opened from the list, and the old ids were mock ids
 * (`b1`, `b2`) that no collaboration record would match anyway. So we land on
 * the collaborations index, pre-selecting the "Accepted Collaborations" tab —
 * the closest equivalent of a booking — via the `tab` query param that
 * `$lib/utils/tabPersistence` already reads.
 */
export const load: PageLoad = () => {
	redirect(308, '/vendor/collab?tab=accepted');
};
