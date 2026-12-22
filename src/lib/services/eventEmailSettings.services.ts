/**
 * Automated event emails — the messages Rondwell sends on the organizer's
 * behalf without them pressing a button.
 *
 * Distinct from `event.services.ts`'s blast helpers, which are one-off
 * messages an organizer composes and sends. These are configured once and then
 * fire from a scheduler: countdown reminders before the event, a thank-you
 * after it, and a feedback request at a chosen time.
 */
import { authFetch } from '$lib/services/api.client';
import { throwApiError } from '$lib/utils/errorMessage';

const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;

export type ReminderKey = 'D7' | 'D3' | 'D1' | 'H12' | 'H1';

export interface ReminderSlot {
	key: ReminderKey;
	offsetMinutes: number;
	enabled: boolean;
	customMessage?: string;
	/** Non-null once this reminder has gone out — it can no longer be changed. */
	sentAt?: string | null;
	recipientCount?: number;
}

export interface ReminderCatalogEntry {
	key: ReminderKey;
	label: string;
	offsetMinutes: number;
	defaultEnabled: boolean;
}

/** One of the lead times the server offers for the event-day pass. */
export interface EventDayPassOffsetChoice {
	offsetMinutes: number;
	label: string;
}

export interface EventEmailSettings {
	_id: string;
	eventId: string;
	organizerId: string;
	remindersEnabled: boolean;
	reminders: ReminderSlot[];
	/**
	 * The attendee's own QR and passcode, re-sent a few hours before doors.
	 * Unlike a countdown reminder this is per-recipient, so `skippedCount`
	 * records anyone whose credentials could not be resolved.
	 */
	eventDayPass: {
		enabled: boolean;
		offsetMinutes: number;
		customMessage?: string;
		sentAt?: string | null;
		recipientCount?: number;
		skippedCount?: number;
	};
	thankYou: {
		enabled: boolean;
		customMessage?: string;
		sentAt?: string | null;
		recipientCount?: number;
	};
	feedback: {
		enabled: boolean;
		scheduledAt?: string | null;
		subject: string;
		customMessage?: string;
		question?: string;
		sentAt?: string | null;
		recipientCount?: number;
	};
}

export interface FeedbackSummary {
	total: number;
	averageRating: number | null;
	/** Count per rating, index 0 = 1 star. */
	distribution: number[];
	withComments: number;
}

export interface FeedbackResponse {
	_id: string;
	attendeeEmail: string;
	attendeeName?: string;
	rating: number;
	comment?: string;
	submittedAt: string;
}

export interface EmailSettingsPayload {
	remindersEnabled?: boolean;
	reminders?: Array<{ key: string; enabled?: boolean; customMessage?: string | null }>;
	eventDayPass?: {
		enabled?: boolean;
		offsetMinutes?: number;
		customMessage?: string | null;
	};
	thankYou?: { enabled?: boolean; customMessage?: string | null };
	feedback?: {
		enabled?: boolean;
		scheduledAt?: string | null;
		subject?: string;
		customMessage?: string | null;
		question?: string | null;
	};
}

/**
 * The five faces, worst to best. Kept here rather than in each component so
 * the composer preview, the email and the response page cannot drift apart.
 */
export const FEEDBACK_RATINGS: Array<{ value: number; emoji: string; label: string }> = [
	{ value: 1, emoji: '😠', label: 'Poor' },
	{ value: 2, emoji: '😔', label: 'Not great' },
	{ value: 3, emoji: '😐', label: 'Okay' },
	{ value: 4, emoji: '😊', label: 'Good' },
	{ value: 5, emoji: '🤩', label: 'Loved it' }
];

/**
 * Where the post-event thank-you stands, computed server-side from the event's
 * end time and the send stamp. `MISSED` means the automatic window closed
 * without a send; `canSendNow` says the organizer may still send it by hand.
 */
export type ThankYouState = 'SCHEDULED' | 'DUE' | 'SENT' | 'MISSED' | 'OFF' | 'UNAVAILABLE';

export interface ThankYouStatus {
	state: ThankYouState;
	scheduledFor: string | null;
	autoWindowClosesAt: string | null;
	manualWindowClosesAt: string | null;
	eventEndsAt: string | null;
	canSendNow: boolean;
}

/**
 * Where the event-day pass stands, computed server-side from the event's start
 * time and the send stamp. Same shape and same purpose as `ThankYouStatus`:
 * without it, a send the scheduler missed looks identical to one still
 * pending, and the organizer only finds out at the door.
 */
export type EventDayPassState = 'SCHEDULED' | 'DUE' | 'SENT' | 'MISSED' | 'OFF' | 'UNAVAILABLE';

export interface EventDayPassStatus {
	state: EventDayPassState;
	scheduledFor: string | null;
	autoWindowClosesAt: string | null;
	eventStartsAt: string | null;
	offsetMinutes: number;
	canSendNow: boolean;
	recipientCount?: number;
	skippedCount?: number;
}

export async function getEventEmailSettings(eventId: string): Promise<{
	settings: EventEmailSettings;
	reminderCatalog: ReminderCatalogEntry[];
	eventDayPassCatalog?: EventDayPassOffsetChoice[];
	feedbackSummary: FeedbackSummary;
	thankYouStatus?: ThankYouStatus;
	eventDayPassStatus?: EventDayPassStatus;
}> {
	const res = await authFetch(`${EVENT_URL}/api/v1/events/${eventId}/email-settings`);
	if (!res.ok) await throwApiError(res, 'Failed to load email settings');
	return res.json();
}

export async function updateEventEmailSettings(
	eventId: string,
	payload: EmailSettingsPayload
): Promise<EventEmailSettings> {
	const res = await authFetch(`${EVENT_URL}/api/v1/events/${eventId}/email-settings`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
	if (!res.ok) await throwApiError(res, 'Failed to update email settings');
	const data = await res.json();
	return data.settings;
}

/**
 * Send the post-event thank-you right now — the recovery path when the
 * automatic send was missed, or simply sooner than the scheduled time. The
 * optional note is saved as part of the same request.
 */
export async function sendThankYouNow(
	eventId: string,
	customMessage?: string | null
): Promise<{
	message: string;
	queued: number;
	recipients: number;
	settings: EventEmailSettings;
	thankYouStatus: ThankYouStatus;
}> {
	const res = await authFetch(
		`${EVENT_URL}/api/v1/events/${eventId}/email-settings/thank-you/send`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(customMessage === undefined ? {} : { customMessage })
		}
	);
	if (!res.ok) await throwApiError(res, 'Failed to send the thank-you email');
	return res.json();
}

/**
 * Send every attendee their pass right now.
 *
 * The recovery path when the automatic window was missed, and the only way to
 * get credentials back out to a guest list before the doors open — there is
 * no per-attendee resend endpoint. Refused with 409 once the pass has already
 * gone out, so a double click cannot mail anyone twice.
 */
export async function sendEventDayPassNow(
	eventId: string,
	customMessage?: string | null
): Promise<{
	message: string;
	queued: number;
	recipients: number;
	skipped: number;
	settings: EventEmailSettings;
	eventDayPassStatus: EventDayPassStatus;
}> {
	const res = await authFetch(
		`${EVENT_URL}/api/v1/events/${eventId}/email-settings/event-day-pass/send`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			// The arrival note travels WITH the send, as the thank-you's does.
			// The send stamps sentAt and locks the textarea, so a note the
			// organizer had typed but not saved would otherwise be discarded
			// with no way to get it back.
			body: JSON.stringify(customMessage === undefined ? {} : { customMessage })
		}
	);
	if (!res.ok) await throwApiError(res, 'Failed to send the event-day pass');
	return res.json();
}

export async function getFeedbackResponses(
	eventId: string,
	params: { page?: number; limit?: number } = {}
): Promise<{
	responses: FeedbackResponse[];
	total: number;
	page: number;
	totalPages: number;
	summary: FeedbackSummary;
}> {
	const query = new URLSearchParams(
		Object.entries(params)
			.filter(([, v]) => v !== undefined)
			.map(([k, v]) => [k, String(v)])
	).toString();
	const res = await authFetch(
		`${EVENT_URL}/api/v1/events/${eventId}/email-settings/feedback/responses?${query}`
	);
	if (!res.ok) await throwApiError(res, 'Failed to load feedback');
	return res.json();
}

// ── Public, token-authenticated (the emailed link) ───────────────────────

/**
 * One attendee's pass, as served to the public pass page.
 *
 * Dates are raw instants plus the event's own timezone, so the page can show
 * them the way the venue's clocks do rather than the way the viewer's phone
 * happens to be set.
 */
export interface PassView {
	eventId: string;
	eventName: string;
	eventImageUrl?: string;
	eventSlug?: string;
	eventType?: string;
	startDateTime?: string;
	endDateTime?: string;
	timeZone?: string;
	venueName?: string;
	venueAddress?: string;
	coordinates?: { lat: number; lng: number };
	organizerName?: string;
	attendeeName?: string;
	ticketLabel?: string;
	seatLabel?: string;
	/** The door passcode. */
	passcode?: string;
	/** A freshly minted QR, as a `data:` URL. */
	qrDataUrl?: string;
	checkedIn: boolean;
}

/**
 * Resolve the "View my pass" link from the event-day email.
 *
 * Plain `fetch`, not `authFetch`: the holder may have no Rondwell account, and
 * the signed token in the URL is the whole credential. `no-store` because the
 * response is a door pass — it must be read fresh, so that a ticket which has
 * since been refunded or transferred stops showing.
 */
export async function resolvePassLink(token: string): Promise<PassView> {
	const res = await fetch(`${EVENT_URL}/api/v1/events/pass/${encodeURIComponent(token)}`, {
		cache: 'no-store'
	});
	if (!res.ok) await throwApiError(res, 'That pass link is not valid');
	return res.json();
}

export interface FeedbackLinkContext {
	eventId: string;
	eventName: string;
	eventImageUrl?: string;
	organizerName?: string;
	question?: string;
	attendeeEmail: string;
	attendeeName?: string;
	existing?: { rating: number; comment?: string };
}

/**
 * These two use plain `fetch`, not `authFetch`: the recipient may have no
 * Rondwell account at all. The signed token in the URL is the credential.
 */
export async function resolveFeedbackLink(token: string): Promise<FeedbackLinkContext> {
	const res = await fetch(`${EVENT_URL}/api/v1/events/feedback/${encodeURIComponent(token)}`);
	if (!res.ok) await throwApiError(res, 'That feedback link is not valid');
	return res.json();
}

export async function submitFeedback(
	token: string,
	payload: { rating: number; comment?: string }
): Promise<void> {
	const res = await fetch(`${EVENT_URL}/api/v1/events/feedback/${encodeURIComponent(token)}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
	if (!res.ok) await throwApiError(res, 'Could not record your feedback');
}
