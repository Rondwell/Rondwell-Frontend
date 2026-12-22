<!-- src/routes/event/+page.svelte -->
<script lang="ts">
import { afterNavigate, goto } from '$app/navigation';
import { page } from '$app/stores';
import { getEventAttendees, updateEvent, uploadEventPhoto } from '$lib/services/event.services';
import { getEventSalesSummary } from '$lib/services/wallet.services';
import type { EventEmailSettings, FeedbackSummary } from '$lib/services/eventEmailSettings.services';
import {
	getEventCache,
	invalidateEventCache,
	refreshEventCache,
	updateEventCache
} from '$lib/stores/eventCache.store';
import { toast } from '$lib/stores/toast.store';
import { clickOutside } from '$lib/utils/constant';
import { cleanErrorMessage } from '$lib/utils/errorMessage';
import {
	describeTimeZone,
	formatDateInZone,
	formatInZone,
	wallClockDateInZone
} from '$lib/utils/eventTime';
import { formatMoney } from '$lib/utils/money';
import InlineRetry from '$lib/components/InlineRetry.svelte';
import { reportNonFatal } from '$lib/utils/reportNonFatal';
import Icon from '@iconify/svelte';
import { onDestroy, onMount } from 'svelte';
import InviteGuestsModal from './components/InviteGuestsModal.svelte';
import SendPostModal from './components/SendPostModal.svelte';
import TransferEventModal from './settings/components/TransferEventModal.svelte';

$: eventId = $page.params.id ?? '';

let rawEvent: any = null;
let collections: any[] = [];
let loading = true;
let error = '';

let boundEventId = '';
let unsubCache: Array<() => void> = [];

function unbindEventCache() {
	for (const u of unsubCache) u();
	unsubCache = [];
}

/**
 * Subscribe explicitly to the event cache stores.
 * Svelte's writable stores notify subscribers synchronously on subscribe,
 * avoiding Svelte 5 legacy `$:` topological hoisting issues on back-navigation.
 */
function bindEventCache(id: string) {
	if (!id || id === boundEventId) return;
	boundEventId = id;
	unbindEventCache();

	const stores = getEventCache(id);
	unsubCache = [
		stores.event.subscribe((v) => {
			rawEvent = v;
		}),
		stores.collections.subscribe((v) => {
			collections = v;
		}),
		stores.loading.subscribe((v) => {
			loading = v;
		}),
		stores.error.subscribe((v) => {
			error = v;
		})
	];
}

let uploadingPhoto = false;
let photoInput: HTMLInputElement;
let attendeesLoading = true;
let fetchedAttendees: any[] = [];
let earningsTotal = 0;
let earningsLoading = true;
/**
 * P1-10 — per-tile failure flags. A failed rollup used to render as a real
 * zero ("N0", "0 photos"), which reads as data. Each flag swaps its tile's
 * figures for "Unavailable — Retry"; the rest of the Overview is untouched.
 */
let earningsError = false;
let registryError = false;
let budgetError = false;
let promoterError = false;
let memoriesError = false;
let feedbackError = false;

// ── Celebration-layer Overview tiles ──────────────────────────────────
// Each tile is additive and degrades to hidden when its feature is off, so
// an organizer running a plain conference sees the same page as before.
let contributionsNetKobo = 0;
let contributionsCount = 0;
let contributionsCurrency = 'NGN';
/** Gift registry rollup — loaded lazily, zeroes on failure. */
let registryRaisedKobo = 0;
let registryItemCount = 0;
let registryCurrency = 'NGN';
/** Budget rollup. */
let budgetPaidKobo = 0;
let budgetEstimatedKobo = 0;
let budgetCurrency = 'NGN';
/** Promoter rollup. */
let promoterPendingCount = 0;
let promoterOwedKobo = 0;
let promoterCurrency = 'NGN';
/** Memories rollup — drives the Overview tile and the post-event card. */
let memoriesPhotoCount = 0;
let memoriesPendingCount = 0;
let memoriesContributorCount = 0;
/**
 * P0-5 — post-event feedback status.
 *
 * Read from `EventEmailSettings.feedback`, NOT from the event's own
 * `postEventFeedbackEnabled`: that flag has no readers in any service, while
 * the sweep that actually sends the email (`event-emails.scheduler.ts:656`)
 * reads this document. This card used to hardcode "You are not collecting
 * feedback", so an organizer who had already scheduled the email was told the
 * opposite.
 */
let feedbackSettings: EventEmailSettings['feedback'] | null = null;
let feedbackSummary: FeedbackSummary | null = null;

$: if (eventId) {
	bindEventCache(eventId);
}

$: giftRegistryOn = rawEvent?.giftRegistry?.enabled === true;
$: contributionsOn =
	rawEvent?.donationsEnabled === true && rawEvent?.guestContributions?.enabled === true;
$: budgetOn = rawEvent?.budget?.enabled === true;
$: promoterOn = rawEvent?.promoter?.enabled === true;
$: memoriesOn = rawEvent?.memories?.enabled === true;

// P0-5 — Feedback card, driven by the live email-settings document.
$: feedbackResponseCount = feedbackSummary?.total ?? 0;
$: feedbackCollecting = Boolean(feedbackSettings?.enabled || feedbackSettings?.sentAt);
$: feedbackAverageLabel =
	feedbackSummary?.averageRating != null
		? `${feedbackSummary.averageRating.toFixed(1)} out of 5 on average`
		: 'Open the feedback email to read them.';

$: showSkeleton = loading || (!rawEvent && !error);

// Track last rollups key so toggling a feature in Settings/Planning and returning
// to Overview triggers the corresponding rollup fetch too.
let lastRollupKey = '';
$: {
	const rollupKey =
		eventId && rawEvent
			? `${eventId}:${giftRegistryOn}:${budgetOn}:${promoterOn}:${memoriesOn}`
			: '';
	if (rollupKey && rollupKey !== lastRollupKey) {
		lastRollupKey = rollupKey;
		void fetchFeatureRollups(eventId);
	}
}

function triggerOverviewRefresh(eid: string) {
	if (!eid) return;
	bindEventCache(eid);
	// Stale-while-revalidate fast refresh: keeps cached event visible while
	// pulling fresh data from API in the background, or shows skeleton if empty.
	void refreshEventCache(eid, { silent: Boolean(rawEvent) });
	void fetchAttendees(eid);
	void fetchEarnings(eid);
	if (rawEvent) {
		void fetchFeatureRollups(eid);
	}
}

onMount(() => {
	if (eventId) {
		triggerOverviewRefresh(eventId);
	}
});

afterNavigate(({ from }) => {
	// Skip duplicating the initial mount fetch when `from === null`,
	// otherwise always fast-refresh on every return navigation to Overview.
	if (from && eventId) {
		triggerOverviewRefresh(eventId);
	}
});

onDestroy(() => {
	unbindEventCache();
});

async function fetchEarnings(eid: string) {
	earningsLoading = true;
	earningsError = false;
	try {
		// Show NET earnings (after platform fee) — what actually lands in the
		// wallet — not gross ticket sales. The sales summary returns integer
		// kobo; convert to naira for the pill.
		//
		// `totals.net` spans EVERY revenue source (tickets + gifts + guest
		// contributions). Using the ticket-only `net` here would under-report
		// the organizer's earnings the moment a single gift lands, and would
		// disagree with the earnings page's own headline.
		const summary = await getEventSalesSummary(eid);
		earningsTotal = (summary?.totals?.net ?? summary?.net ?? 0) / 100;

		// The RSVP-contribution slice powers its own Overview tile. Reading it
		// off the summary we already fetched avoids a second round-trip.
		const rsvp = summary?.contributions?.bySource?.find(
			(s: any) => s.source === 'RSVP_CONTRIBUTION'
		);
		contributionsNetKobo = rsvp?.net ?? 0;
		contributionsCount = rsvp?.count ?? 0;
		contributionsCurrency = summary?.currency ?? 'NGN';

		const wishlist = summary?.contributions?.bySource?.find((s: any) => s.source === 'WISHLIST');
		registryRaisedKobo = wishlist?.net ?? 0;
		registryCurrency = summary?.currency ?? 'NGN';
	} catch (e) {
		// Drives the Earnings AND Contributions tiles; "N0" would read as real.
		earningsError = true;
		reportNonFatal('event-overview:earnings', e, { eventId: eid });
	} finally {
		earningsLoading = false;
	}
}

/**
 * Feature rollups for the Overview tiles.
 *
 * Every one is best-effort and independently caught: an Overview page that
 * 500s because the budget service hiccuped would be a far worse bug. A
 * failure marks only its own tile "Unavailable" with a retry.
 *
 * Note: these service helpers mostly turn HTTP/network failures into empty
 * values themselves, so the catches below see import failures and throws;
 * where a sentinel is unambiguous (a registry the event points at but that
 * did not load, a missing payout summary) it is treated as a failure too.
 */
function fetchFeatureRollups(eid: string) {
	if (giftRegistryOn) void loadRegistryRollup(eid);
	if (budgetOn) void loadBudgetRollup(eid);
	if (promoterOn) void loadPromoterRollup(eid);
	if (memoriesOn) void loadMemoriesRollup(eid);
	// Not feature-gated: the Feedback card has to tell "not collecting" apart
	// from "scheduled", and the event document carries no usable flag for that.
	void loadFeedbackStatus(eid);
}

function loadRegistryRollup(eid: string) {
	registryError = false;
	return import('$lib/services/wishlist.services')
		.then(({ getEventWishlist }) => getEventWishlist(eid))
		.then((w) => {
			if (!w) {
				// No registry created yet is a real empty state; a registry the
				// event points at that did not come back is a failed load.
				if (rawEvent?.giftRegistry?.wishlistId) throw new Error('Gift registry did not load');
				return;
			}
			registryItemCount = w.totals?.itemCount ?? 0;
			registryRaisedKobo = w.totals?.raisedAmountKobo ?? registryRaisedKobo;
			registryCurrency = w.currency ?? registryCurrency;
		})
		.catch((e) => {
			registryError = true;
			reportNonFatal('event-overview:gift-registry', e, { eventId: eid });
		});
}

function loadBudgetRollup(eid: string) {
	budgetError = false;
	return import('$lib/services/budget.services')
		.then(({ getEventBudget }) => getEventBudget(eid))
		.then((b) => {
			if (!b?.budget) return;
			budgetPaidKobo = b.budget.totals?.paidKobo ?? 0;
			budgetEstimatedKobo = b.budget.totals?.estimatedKobo ?? 0;
			budgetCurrency = b.budget.currency ?? 'NGN';
		})
		.catch((e) => {
			budgetError = true;
			reportNonFatal('event-overview:budget', e, { eventId: eid });
		});
}

function loadPromoterRollup(eid: string) {
	promoterError = false;
	return import('$lib/services/promoter.services')
		.then(({ getPromoters, getPromoterPayoutSummary }) =>
			Promise.all([getPromoters(eid, { status: 'PENDING' }), getPromoterPayoutSummary(eid)])
		)
		.then(([p, s]) => {
			// With promoter mode on, the summary always exists; `null` is the
			// helper's way of reporting a failed request.
			if (!s) throw new Error('Promoter payout summary did not load');
			promoterPendingCount = p?.pagination?.total ?? p?.data?.length ?? 0;
			promoterOwedKobo = s.eligibleKobo ?? 0;
			promoterCurrency = s.currency ?? 'NGN';
		})
		.catch((e) => {
			promoterError = true;
			reportNonFatal('event-overview:promoters', e, { eventId: eid });
		});
}

function loadMemoriesRollup(eid: string) {
	memoriesError = false;
	return import('$lib/services/memories.services')
		.then(({ getMemoriesStats }) => getMemoriesStats(eid))
		.then((s) => {
			memoriesPhotoCount = s?.photoCount ?? 0;
			memoriesPendingCount = s?.pendingCount ?? 0;
			memoriesContributorCount = s?.contributorCount ?? 0;
		})
		.catch((e) => {
			memoriesError = true;
			reportNonFatal('event-overview:memories', e, { eventId: eid });
		});
}

function loadFeedbackStatus(eid: string) {
	feedbackError = false;
	return import('$lib/services/eventEmailSettings.services')
		.then(({ getEventEmailSettings }) => getEventEmailSettings(eid))
		.then((d) => {
			feedbackSettings = d.settings?.feedback ?? null;
			feedbackSummary = d.feedbackSummary ?? null;
		})
		.catch((e) => {
			// "Not collecting feedback" on a failed load is the exact wrong claim:
			// the organizer may well have scheduled it already.
			feedbackError = true;
			reportNonFatal('event-overview:feedback', e, { eventId: eid });
		});
}

async function fetchAttendees(eid: string) {
	attendeesLoading = true;
	try {
		const attendees = await getEventAttendees(eid);
		fetchedAttendees = attendees.map((a: any) => ({
			name: [a.firstName, a.lastName].filter(Boolean).join(' ') || a.email?.split('@')[0] || 'Unknown',
			email: a.email ?? '',
			status: a.attendeeStatus === 'ATTENDING' ? 'Attending' : a.attendeeStatus === 'PENDING' ? 'Pending' : a.attendeeStatus ?? 'Pending',
			time: a.createdAt ? timeAgo(a.createdAt) : '',
		}));
	} catch {
		fetchedAttendees = [];
	} finally {
		attendeesLoading = false;
	}
}

function timeAgo(dateStr: string): string {
	if (!dateStr) return '';
	const now = new Date();
	const date = new Date(dateStr);
	const diffMs = now.getTime() - date.getTime();
	const diffMins = Math.floor(diffMs / 60000);
	if (diffMins < 1) return 'Just now';
	if (diffMins < 60) return `${diffMins} Minutes Ago`;
	const diffHours = Math.floor(diffMins / 60);
	if (diffHours < 24) return `${diffHours} Hours Ago`;
	const diffDays = Math.floor(diffHours / 24);
	if (diffDays < 7) return `${diffDays} Days Ago`;
	return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

$: collectionName = collections.find((c: any) => c._id === rawEvent?.collectionId || c.id === rawEvent?.collectionId)?.name ?? 'My Collection';
$: collectionImage = collections.find((c: any) => c._id === rawEvent?.collectionId || c.id === rawEvent?.collectionId)?.profilePictureUrl ?? '';

let showVisibilityDropdown = false;
let showTransferModal = false;
let visibilityUpdating = false;

$: eventData = rawEvent ? {
id: rawEvent._id ?? rawEvent.id,
title: rawEvent.title ?? 'Untitled Event',
collection: collectionName,
collectionId: rawEvent.collectionId ?? '',
date: formatEventDate(rawEvent.startDateTime, rawEvent.timeZone),
time: formatEventTime(rawEvent.startDateTime, rawEvent.endDateTime, rawEvent.timeZone),
location: getLocationLabel(rawEvent),
description: rawEvent.description ?? '',
organizer: rawEvent.eventOrganizerName ?? '',
approvalRequired: false,
displayPictureUrl: rawEvent.displayPictureUrl ?? null,
coverPictureUrl: rawEvent.coverPictureUrl ?? null,
eventStatus: rawEvent.eventStatus ?? 'DRAFT',
timeZone: rawEvent.timeZone ?? '',
visibility: {
collection: collectionName,
status: rawEvent.visibility === 'PUBLIC' ? 'Public' : 'Private'
},
invites: { accepted: 0, opened: 0, declined: 0 },
attendees: fetchedAttendees,
admins: [] as any[],
customLinkSlug: rawEvent.customLinkSlug ?? '',
startDateTime: rawEvent.startDateTime,
endDateTime: rawEvent.endDateTime,
meetingLink: rawEvent.locationDetails?.virtual?.meetingLink ?? null,
venueAddress: rawEvent.locationDetails?.physical?.venueAddress ?? rawEvent.locationDetails?.physical?.venueName ?? null,
socialLinks: rawEvent.socialLinks ?? {},
} : null;

function formatEventDate(dt: string, tz?: string): string {
if (!dt) return 'Date TBD';
if (tz) {
	return formatDateInZone(dt, tz, { weekday: 'long', month: 'short', day: 'numeric' }) || 'Date TBD';
}
const d = new Date(dt);
return Number.isNaN(d.getTime())
	? 'Date TBD'
	: d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function formatEventTime(start: string, end: string, tz?: string): string {
if (!start) return '';
const zone = tz || 'UTC';
const s = tz
	? formatInZone(start, zone, { hour: 'numeric', minute: '2-digit', hour12: true })
	: new Date(start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const tzDisplay = tz ? describeTimeZone(tz, start).offset : '';
const tzLabel = tzDisplay ? ` ${tzDisplay}` : '';
if (!end) return `${s}${tzLabel}`;
const e = tz
	? formatInZone(end, zone, { hour: 'numeric', minute: '2-digit', hour12: true })
	: new Date(end).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const sCal = tz ? wallClockDateInZone(start, zone) : new Date(start);
const eCal = tz ? wallClockDateInZone(end, zone) : new Date(end);
const sameDay =
	sCal.getFullYear() === eCal.getFullYear() &&
	sCal.getMonth() === eCal.getMonth() &&
	sCal.getDate() === eCal.getDate();
if (sameDay) {
	return `${s} – ${e}${tzLabel}`;
}
const endDateStr = tz
	? formatDateInZone(end, zone, { month: 'short', day: 'numeric' })
	: eCal.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
return `${s} – ${endDateStr}, ${e}${tzLabel}`;
}

function getLocationLabel(event: any): string {
if (event.eventType === 'VIRTUAL' && event.locationDetails?.virtual?.platform) {
return event.locationDetails.virtual.platform;
}
if (event.locationDetails?.physical?.venueName) {
return event.locationDetails.physical.venueName;
}
return 'Location Missing';
}

function getEventMonth(dt: string, tz?: string): string {
if (!dt) return 'Jan';
if (tz) {
	return formatInZone(dt, tz, { month: 'short' }) || 'Jan';
}
const d = new Date(dt);
return Number.isNaN(d.getTime()) ? 'Jan' : d.toLocaleDateString('en-US', { month: 'short' });
}

function getEventDay(dt: string, tz?: string): string {
if (!dt) return '--';
if (tz) {
	return String(wallClockDateInZone(dt, tz).getDate());
}
const d = new Date(dt);
return Number.isNaN(d.getTime()) ? '--' : d.getDate().toString();
}

function isFutureEvent(event: any) {
if (!event?.endDateTime) return true;
if (event.eventStatus === 'ENDED' || event.eventStatus === 'CANCELLED') return false;
return new Date(event.endDateTime).getTime() > Date.now();
}

$: eventIsFuture = eventData ? isFutureEvent(eventData) : true;
$: value = eventData?.attendees?.length ? (rawEvent?.maxAttendees > 0 ? Math.min((eventData.attendees.length / rawEvent.maxAttendees) * 100, 100) : 100) : 0;
let showInviteGuestsModal = false;
	let showSendPostModal = false;

async function handleChangePhoto() {
photoInput?.click();
}

async function onPhotoSelected(e: Event) {
const input = e.target as HTMLInputElement;
const file = input.files?.[0];
if (!file || !eventData) return;
uploadingPhoto = true;
try {
const url = await uploadEventPhoto(eventId!, file, 'DISPLAY');
updateEventCache(eventId!, (cur) => ({ ...cur, displayPictureUrl: url }));
} catch (err: any) {
toast.error(cleanErrorMessage(err.message ?? 'Failed to upload photo'));
} finally {
uploadingPhoto = false;
input.value = '';
}
}

$: eventImageSrc = eventData?.coverPictureUrl || eventData?.displayPictureUrl || '/events.png';
$: eventLink = eventData?.customLinkSlug
? `rondwell.com/e/${eventData.customLinkSlug}`
: `rondwell.com/event-page/${eventId}`;

let linkCopied = false;
async function copyEventLink() {
	try {
		await navigator.clipboard.writeText(`https://${eventLink}`);
		linkCopied = true;
		toast.success('Event link copied!');
		setTimeout(() => (linkCopied = false), 2000);
	} catch {
		toast.error('Could not copy the link. Please copy it manually.');
	}
}

async function handleVisibilityChange(newVisibility: string) {
	visibilityUpdating = true;
	showVisibilityDropdown = false;
	try {
		await updateEvent(eventId!, { visibility: newVisibility === 'Private' ? 'PRIVATE' : 'PUBLIC' } as any);
		updateEventCache(eventId!, (cur) => ({
			...cur,
			visibility: newVisibility === 'Private' ? 'PRIVATE' : 'PUBLIC'
		}));
		invalidateEventCache(eventId!);
		toast.success(`Event visibility changed to ${newVisibility}.`);
	} catch (e: any) {
		toast.error(cleanErrorMessage(e.message || 'Failed to update visibility'));
	} finally {
		visibilityUpdating = false;
	}
}
</script>

<input
	type="file"
	accept="image/*"
	class="hidden"
	bind:this={photoInput}
	on:change={onPhotoSelected}
/>

<div class="max-w-6xl">
	<!-- Event Header -->
	<div class="mb-6">
		<div class="mb-2 flex items-center justify-between">
			{#if showSkeleton}
				<div class="h-4 w-32 animate-pulse rounded bg-gray-200"></div>
			{:else if eventData}
				<a href="/collection/{eventData.collectionId}/events" class="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-[#83808D] transition-colors hover:bg-[#F0EFF1]">
					<span class="flex-shrink-0">In</span>
					<span class="hidden sm:inline">{eventData.collection}</span>
					<span class="inline sm:hidden">{eventData.collection.length > 20 ? eventData.collection.slice(0, 20) + '...' : eventData.collection}</span>
				</a>
			{/if}
			<a
				class="flex items-center gap-1.5 rounded-md bg-[#F0EFF1] px-3 py-1.5 text-sm font-medium text-[#5D646F] transition-colors hover:bg-[#E4E3E6]"
				href={eventData?.customLinkSlug ? `/e/${eventData.customLinkSlug}` : `/event-page/${eventId}`}
				target="_blank"
				rel="noopener noreferrer"
			>
				Event Page
				<Icon icon="mdi:open-in-new" class="h-3.5 w-3.5 text-[#8A8D90]" />
			</a>
		</div>
		{#if showSkeleton}
			<div class="mb-4 h-9 w-3/4 animate-pulse rounded bg-gray-200"></div>
		{:else if eventData}
			<h1 class="mb-4 text-3xl font-bold md:text-4xl">{eventData.title}</h1>
		{/if}
	</div>

	{#if error}
		<div class="mb-4 flex items-center justify-between rounded-lg bg-red-50 px-4 py-3">
			<p class="text-sm text-red-600">{error}</p>
			<button on:click={() => (error = '')} class="text-red-400 hover:text-red-600"><Icon icon="mdi:close" class="text-lg" /></button>
		</div>
	{/if}

	{#if showSkeleton}
		<!-- Action button skeletons -->
		<div class="mb-4 flex flex-wrap gap-3">
			<div class="h-[60px] w-full animate-pulse rounded-[12.75px] bg-gray-200 sm:w-[200px]"></div>
			<div class="h-[60px] w-full animate-pulse rounded-[12.75px] bg-gray-200 sm:w-[200px]"></div>
			<div class="h-[60px] w-full animate-pulse rounded-[12.75px] bg-gray-200 sm:w-[200px]"></div>
		</div>

		<!-- Event details card skeleton -->
		<div class="mb-12 animate-pulse rounded-lg bg-[#FDFDFD] p-4 shadow-md">
			<div class="flex flex-col gap-6 lg:flex-row">
				<div class="w-full lg:w-1/2">
					<div class="mb-4 h-70 w-full rounded-lg bg-gray-200"></div>
					<div class="flex items-center justify-between">
						<div class="h-4 w-20 rounded bg-gray-200"></div>
						<div class="flex gap-2">
							<div class="h-5 w-5 rounded bg-gray-200"></div>
							<div class="h-5 w-5 rounded bg-gray-200"></div>
							<div class="h-5 w-5 rounded bg-gray-200"></div>
							<div class="h-5 w-5 rounded bg-gray-200"></div>
						</div>
					</div>
				</div>
				<div class="flex w-full flex-col gap-4 rounded-md md:p-4 lg:w-1/2">
					<div class="h-5 w-32 rounded bg-gray-200"></div>
					<div class="flex items-center gap-3">
						<div class="h-[49px] w-[49px] rounded-md bg-gray-200"></div>
						<div class="flex flex-col gap-2">
							<div class="h-4 w-40 rounded bg-gray-200"></div>
							<div class="h-3 w-28 rounded bg-gray-200"></div>
						</div>
					</div>
					<div class="flex items-center gap-3">
						<div class="h-[49px] w-[49px] rounded-md bg-gray-200"></div>
						<div class="flex flex-col gap-2">
							<div class="h-4 w-36 rounded bg-gray-200"></div>
							<div class="h-3 w-52 rounded bg-gray-200"></div>
						</div>
					</div>
					<div class="mt-4 flex gap-2">
						<div class="h-9 w-28 rounded-md bg-gray-200"></div>
						<div class="h-9 w-28 rounded-md bg-gray-200"></div>
					</div>
				</div>
			</div>
		</div>

		<!-- Invites section skeleton -->
		<div class="mb-12 animate-pulse">
			<div class="mb-4 flex items-center justify-between">
				<div class="h-5 w-20 rounded bg-gray-200"></div>
				<div class="h-8 w-32 rounded-md bg-gray-200"></div>
			</div>
			<div class="flex flex-col gap-4 lg:flex-row">
				<div class="h-32 w-full rounded-md bg-gray-200 lg:max-w-[284px]"></div>
				<div class="h-32 w-full rounded-md bg-gray-200"></div>
			</div>
		</div>

		<!-- Attendees section skeleton -->
		<div class="mb-12 animate-pulse border-t pt-12">
			<div class="mb-3 h-5 w-24 rounded bg-gray-200"></div>
			<div class="mb-6 h-8 w-full max-w-2xl rounded-full bg-gray-200"></div>
			<div class="flex flex-col gap-3 rounded-md bg-[#FDFDFD] p-3">
				{#each [1, 2, 3] as _}
					<div class="flex items-center justify-between border-b py-3 last:border-b-0">
						<div class="flex items-center gap-2">
							<div class="h-6 w-6 rounded-full bg-gray-200"></div>
							<div class="h-4 w-32 rounded bg-gray-200"></div>
						</div>
						<div class="h-6 w-20 rounded-full bg-gray-200"></div>
					</div>
				{/each}
			</div>
		</div>
	{:else if eventData}

		{#if eventIsFuture}
			<!-- Action Buttons -->
			<div class="mb-4 flex w-full flex-wrap gap-3">
				<div
					class="relative w-full md:w-fit"
					use:clickOutside={() => {
						showInviteGuestsModal = false;
					}}
				>
					<button
						on:click={() => goto(`/events/${eventId}/planning`)}
						class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
					>
						<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E2E8FC]">
							<svg
								width="20"
								height="22"
								viewBox="0 0 20 22"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M17.2196 10.4232C16.5968 10.2593 15.8647 10.1719 14.9906 10.1719C13.7778 10.1719 13.3299 10.4669 12.7071 10.9367C12.6743 10.9586 12.6415 10.9913 12.6087 11.0241L11.5708 12.1277C10.6967 13.0454 9.12331 13.0564 8.24922 12.1167L7.21124 11.0241C7.17846 10.9913 7.14568 10.9586 7.1129 10.9367C6.49011 10.4669 6.04214 10.1719 4.82934 10.1719C3.95526 10.1719 3.22321 10.2593 2.60042 10.4232C-2.60499e-07 11.1224 0 13.1875 0 15.0012V16.0173C0 18.7598 -5.20998e-07 21.8628 5.84547 21.8628H13.9745C17.8533 21.8628 19.82 19.8961 19.82 16.0173V15.0012C19.82 13.1875 19.82 11.1224 17.2196 10.4232ZM12.4558 17.9294H7.3642C6.94901 17.9294 6.6103 17.5907 6.6103 17.1646C6.6103 16.7385 6.94901 16.3998 7.3642 16.3998H12.4558C12.871 16.3998 13.2097 16.7385 13.2097 17.1646C13.2097 17.5907 12.871 17.9294 12.4558 17.9294Z"
									fill="#146AEB"
								/>
								<path
									d="M17.7867 4.82934V8.87201C17.743 8.85016 17.6884 8.83923 17.6447 8.8283C16.8798 8.62071 16.0167 8.52237 14.9896 8.52237C13.307 8.52237 12.5203 9.01405 11.7118 9.62591C11.6025 9.70239 11.5042 9.80073 11.4168 9.88814L10.3679 10.9917C10.2695 11.1009 10.0947 11.1665 9.90898 11.1665C9.72324 11.1665 9.54842 11.1009 9.43916 10.9808L8.4121 9.89906C8.31377 9.7898 8.20451 9.69147 8.09525 9.61499C7.30857 9.01405 6.51096 8.52237 4.82834 8.52237C3.80128 8.52237 2.93812 8.62071 2.17329 8.8283C2.12959 8.83923 2.07495 8.85016 2.03125 8.87201V4.82934C2.03125 2.56764 2.03125 0 6.86059 0H12.9574C17.7867 0 17.7867 2.56764 17.7867 4.82934Z"
									fill="#146AEB"
								/>
							</svg>
						</div>
						Plan Event / Community
					</button>
				</div>

				<button
					on:click={() => goto(`/events/${eventId}/registration?tab=email_blasts`)}
					class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium sm:min-w-70 md:w-fit"
				>
					<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#F2E4F8]">
						<svg
							width="27"
							height="27"
							viewBox="0 0 27 27"
							fill="none"
							xmlns="http://www.w3.org/2000/svg"
						>
							<path
								d="M17.6353 3.23798L7.76904 6.51582C1.13688 8.73382 1.13688 12.3504 7.76904 14.5574L10.6972 15.5299L11.6697 18.4581C13.8767 25.0902 17.5042 25.0902 19.7113 18.4581L23 8.6027C24.4641 4.17763 22.0604 1.76295 17.6353 3.23798ZM17.985 9.11623L13.833 13.29C13.6691 13.4539 13.4615 13.5304 13.2539 13.5304C13.0464 13.5304 12.8388 13.4539 12.6749 13.29C12.358 12.9732 12.358 12.4487 12.6749 12.1318L16.8268 7.95806C17.1436 7.64121 17.6681 7.64121 17.985 7.95806C18.3018 8.27492 18.3018 8.79937 17.985 9.11623Z"
								fill="#AB46DD"
							/>
						</svg>
					</div>
					Send a Blast
				</button>

				<!--
					P1-10 — a tile whose figures failed to load renders as a plain
					container (link + retry chip) rather than the navigation
					button, because a retry button cannot live inside a button.
				-->
				{#if earningsError}
					<div class="flex w-full flex-wrap items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit">
						<a href="/events/{eventId}/earnings" class="flex items-center gap-2">
							<svg width="44" height="44" viewBox="0 0 47 47" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
								<rect width="46.713" height="46.713" rx="8.99063" fill="#F2E4F8"/>
								<path opacity="0.4" d="M33.0463 24.247C33.4891 24.247 33.8411 23.8837 33.8411 23.4295V22.4304C33.8411 17.9683 32.4786 16.6172 28.0279 16.6172H20.875V19.3762C21.3178 19.3762 21.6811 19.7395 21.6811 20.1823V23.2251C21.6811 23.6679 21.3178 24.0313 20.875 24.0313V26.8811C21.3178 26.8811 21.6811 27.2444 21.6811 27.6872V30.73C21.6811 31.1728 21.3178 31.5362 20.875 31.5362V34.2724H28.0279C32.4786 34.2724 33.8411 32.91 33.8411 28.4593C33.8411 28.0165 33.4891 27.6531 33.0463 27.6531C32.0926 27.6531 31.3319 26.8924 31.3319 25.9501C31.3319 25.0077 32.0926 24.247 33.0463 24.247Z" fill="#AB46DD"/>
								<path opacity="0.4" d="M26.5848 16.9033H19.5078L21.789 14.6221C23.6497 12.7614 24.584 12.7614 26.4447 14.6221L26.9118 15.0892C26.4213 15.5797 26.3046 16.3038 26.5848 16.9033Z" stroke="#AB46DD" stroke-width="1.12383" stroke-linecap="round" stroke-linejoin="round"/>
								<path d="M20.0706 20.2803V23.3232C20.0706 23.766 20.4339 24.1293 20.8767 24.1293V26.9791C20.4339 26.9791 20.0706 27.3424 20.0706 27.7852V30.8281C20.0706 31.2709 20.4339 31.6342 20.8767 31.6342V34.3705H17.9929C13.5422 34.3705 12.1797 33.008 12.1797 28.5573V28.0691C12.1797 27.6149 12.5317 27.2629 12.9745 27.2629C13.9282 27.2629 14.6889 26.4909 14.6889 25.5485C14.6889 24.6061 13.9282 23.8341 12.9745 23.8341C12.5317 23.8341 12.1797 23.4821 12.1797 23.028V22.5397C12.1797 18.0777 13.5422 16.7266 17.9929 16.7266H20.8654V19.4856C20.4339 19.4856 20.0706 19.8489 20.0706 20.2803Z" fill="#AB46DD"/>
							</svg>
							Earnings
						</a>
						<span class="text-[#838485]">|</span>
						<InlineRetry compact message="Unavailable" onRetry={() => fetchEarnings(eventId)} />
					</div>
				{:else}
				<button
					on:click={() => goto(`/events/${eventId}/earnings`)}
					class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
				>
					<svg width="44" height="44" viewBox="0 0 47 47" fill="none" xmlns="http://www.w3.org/2000/svg">
						<rect width="46.713" height="46.713" rx="8.99063" fill="#F2E4F8"/>
						<path opacity="0.4" d="M33.0463 24.247C33.4891 24.247 33.8411 23.8837 33.8411 23.4295V22.4304C33.8411 17.9683 32.4786 16.6172 28.0279 16.6172H20.875V19.3762C21.3178 19.3762 21.6811 19.7395 21.6811 20.1823V23.2251C21.6811 23.6679 21.3178 24.0313 20.875 24.0313V26.8811C21.3178 26.8811 21.6811 27.2444 21.6811 27.6872V30.73C21.6811 31.1728 21.3178 31.5362 20.875 31.5362V34.2724H28.0279C32.4786 34.2724 33.8411 32.91 33.8411 28.4593C33.8411 28.0165 33.4891 27.6531 33.0463 27.6531C32.0926 27.6531 31.3319 26.8924 31.3319 25.9501C31.3319 25.0077 32.0926 24.247 33.0463 24.247Z" fill="#AB46DD"/>
						<path opacity="0.4" d="M26.5848 16.9033H19.5078L21.789 14.6221C23.6497 12.7614 24.584 12.7614 26.4447 14.6221L26.9118 15.0892C26.4213 15.5797 26.3046 16.3038 26.5848 16.9033Z" stroke="#AB46DD" stroke-width="1.12383" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M20.0706 20.2803V23.3232C20.0706 23.766 20.4339 24.1293 20.8767 24.1293V26.9791C20.4339 26.9791 20.0706 27.3424 20.0706 27.7852V30.8281C20.0706 31.2709 20.4339 31.6342 20.8767 31.6342V34.3705H17.9929C13.5422 34.3705 12.1797 33.008 12.1797 28.5573V28.0691C12.1797 27.6149 12.5317 27.2629 12.9745 27.2629C13.9282 27.2629 14.6889 26.4909 14.6889 25.5485C14.6889 24.6061 13.9282 23.8341 12.9745 23.8341C12.5317 23.8341 12.1797 23.4821 12.1797 23.028V22.5397C12.1797 18.0777 13.5422 16.7266 17.9929 16.7266H20.8654V19.4856C20.4339 19.4856 20.0706 19.8489 20.0706 20.2803Z" fill="#AB46DD"/>
					</svg>
					Earnings <span class="text-[#838485]">|</span>
					{#if earningsLoading}
						<span class="inline-block h-4 w-16 animate-pulse rounded bg-gray-200"></span>
					{:else}
						<span class="font-semibold">N{earningsTotal.toLocaleString()}</span>
					{/if}
				</button>
				{/if}

				<!--
					Celebration-layer tiles. Each is hidden when its feature is off,
					so an organizer who never turned any of them on sees exactly the
					page they saw before.
				-->
				{#if contributionsOn && earningsError}
					<div class="flex w-full flex-wrap items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit">
						<a href="/events/{eventId}/registration?tab=contributions" class="flex items-center gap-2">
							<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E3F4E1] text-xl" aria-hidden="true">
								🎁
							</div>
							Contributions
						</a>
						<span class="text-[#838485]">|</span>
						<InlineRetry compact message="Unavailable" onRetry={() => fetchEarnings(eventId)} />
					</div>
				{:else if contributionsOn}
					<button
						on:click={() => goto(`/events/${eventId}/registration?tab=contributions`)}
						class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
					>
						<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E3F4E1] text-xl">
							🎁
						</div>
						Contributions <span class="text-[#838485]">|</span>
						{#if earningsLoading}
							<span class="inline-block h-4 w-16 animate-pulse rounded bg-gray-200"></span>
						{:else}
							<span class="font-semibold">{formatMoney(contributionsNetKobo, contributionsCurrency, { minimumFractionDigits: 0 })}</span>
							<span class="text-xs text-[#83808D]">· {contributionsCount}</span>
						{/if}
					</button>
				{/if}

				{#if giftRegistryOn && registryError}
					<div class="flex w-full flex-wrap items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit">
						<a href="/events/{eventId}/gifts" class="flex items-center gap-2">
							<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#F2E4F8] text-xl" aria-hidden="true">
								🎀
							</div>
							Gift Registry
						</a>
						<span class="text-[#838485]">|</span>
						<InlineRetry compact message="Unavailable" onRetry={() => loadRegistryRollup(eventId)} />
					</div>
				{:else if giftRegistryOn}
					<button
						on:click={() => goto(`/events/${eventId}/gifts`)}
						class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
					>
						<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#F2E4F8] text-xl">
							🎀
						</div>
						Gift Registry <span class="text-[#838485]">|</span>
						<span class="font-semibold">{formatMoney(registryRaisedKobo, registryCurrency, { minimumFractionDigits: 0 })}</span>
						<span class="text-xs text-[#83808D]">· {registryItemCount} item{registryItemCount === 1 ? '' : 's'}</span>
					</button>
				{/if}

				{#if budgetOn && budgetError}
					<div class="flex w-full flex-wrap items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit">
						<a href="/events/{eventId}/planning?tab=budget" class="flex items-center gap-2">
							<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E2F4F4] text-xl" aria-hidden="true">
								💰
							</div>
							Budget
						</a>
						<span class="text-[#838485]">|</span>
						<InlineRetry compact message="Unavailable" onRetry={() => loadBudgetRollup(eventId)} />
					</div>
				{:else if budgetOn}
					<button
						on:click={() => goto(`/events/${eventId}/planning?tab=budget`)}
						class="flex w-full flex-col gap-1 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
					>
						<div class="flex w-full items-center gap-2">
							<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E2F4F4] text-xl">
								💰
							</div>
							Budget <span class="text-[#838485]">|</span>
							<span class="font-semibold">{formatMoney(budgetPaidKobo, budgetCurrency, { minimumFractionDigits: 0 })}</span>
							<span class="text-xs text-[#83808D]">of {formatMoney(budgetEstimatedKobo, budgetCurrency, { minimumFractionDigits: 0 })}</span>
						</div>
						<div class="h-1 w-full overflow-hidden rounded-full bg-[#EBECED]">
							<div
								class="h-full rounded-full {budgetEstimatedKobo > 0 && budgetPaidKobo > budgetEstimatedKobo ? 'bg-red-500' : 'bg-[#3CBD2C]'}"
								style="width: {budgetEstimatedKobo > 0 ? Math.min(100, (budgetPaidKobo / budgetEstimatedKobo) * 100) : 0}%"
							></div>
						</div>
					</button>
				{/if}

				{#if promoterOn && promoterError}
					<div class="flex w-full flex-wrap items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit">
						<a href="/events/{eventId}/planning?tab=promoters" class="flex items-center gap-2">
							<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#FFF0E0] text-xl" aria-hidden="true">
								📣
							</div>
							Promoters
						</a>
						<span class="text-[#838485]">|</span>
						<InlineRetry compact message="Unavailable" onRetry={() => loadPromoterRollup(eventId)} />
					</div>
				{:else if promoterOn}
					<button
						on:click={() => goto(`/events/${eventId}/planning?tab=promoters`)}
						class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
					>
						<div class="relative flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#FFF0E0] text-xl">
							📣
							{#if promoterPendingCount > 0}
								<span class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F31A7C] px-1 text-[10px] font-semibold text-white">
									{promoterPendingCount}
								</span>
							{/if}
						</div>
						Promoters <span class="text-[#838485]">|</span>
						<span class="font-semibold">{formatMoney(promoterOwedKobo, promoterCurrency, { minimumFractionDigits: 0 })}</span>
						<span class="text-xs text-[#83808D]">owed</span>
					</button>
				{/if}

				{#if memoriesOn && memoriesError}
					<div class="flex w-full flex-wrap items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit">
						<a href="/events/{eventId}/planning?tab=media" class="flex items-center gap-2">
							<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E8F0FE] text-xl" aria-hidden="true">
								📸
							</div>
							Memories
						</a>
						<span class="text-[#838485]">|</span>
						<InlineRetry compact message="Unavailable" onRetry={() => loadMemoriesRollup(eventId)} />
					</div>
				{:else if memoriesOn}
					<button
						on:click={() => goto(`/events/${eventId}/planning?tab=media`)}
						class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
					>
						<div class="relative flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#E8F0FE] text-xl">
							📸
							<!-- The badge is the whole reason this tile is on Overview:
							     unreviewed guest photos are the thing that must not sit
							     unnoticed. -->
							{#if memoriesPendingCount > 0}
								<span class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F31A7C] px-1 text-[10px] font-semibold text-white">
									{memoriesPendingCount}
								</span>
							{/if}
						</div>
						Memories <span class="text-[#838485]">|</span>
						<span class="font-semibold">{memoriesPhotoCount}</span>
						<span class="text-xs text-[#83808D]">
							photo{memoriesPhotoCount === 1 ? '' : 's'} · {memoriesContributorCount} guest{memoriesContributorCount === 1 ? '' : 's'}
						</span>
					</button>
				{/if}
			</div>
		{/if}

	<!-- Event Details Section -->
	{#if eventIsFuture}
		<div class="mb-12 overflow-hidden rounded-xl bg-[#FDFDFD] shadow-md">
			<!-- Two-column layout -->
			<div class="flex flex-col lg:flex-row lg:items-stretch">
				<!-- Left Column: Event Image + Share -->
				<div class="w-full p-4 lg:w-1/2">
					<!-- Image container -->
					<div class="relative w-full overflow-hidden rounded-xl">
						<img
							src={eventImageSrc}
							alt="Event"
							class="h-72 w-full object-cover"
						/>

						<!-- Copy link pill overlay -->
						<div
							class="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 rounded-full bg-black/60 px-4 py-2 backdrop-blur-sm"
						>
							<span class="truncate text-xs text-white/80">{eventLink}</span>
							<button
								class="flex-shrink-0 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-white/30"
								on:click={copyEventLink}
							>
								{linkCopied ? 'Copied!' : 'Copy'}
							</button>
						</div>
					</div>

					<!-- Share section -->
					<div class="mt-4 flex w-full items-center justify-between rounded-lg bg-[#F4F4F4]/60 px-4 py-3">
						<p class="text-sm font-medium text-[#616265]">Share event</p>
						<div class="flex items-center gap-3 text-lg text-[#83808D]">
							{#if eventData?.socialLinks?.instagram}
								<a href="https://instagram.com/{eventData.socialLinks.instagram}" target="_blank" rel="noopener noreferrer" class="rounded-full p-1 transition-colors hover:bg-[#EBECED] hover:text-[#E1306C]">
									<Icon icon="mdi:instagram" />
								</a>
							{:else}
								<span class="rounded-full p-1 opacity-30"><Icon icon="mdi:instagram" /></span>
							{/if}
							{#if eventData?.socialLinks?.x}
								<a href="https://x.com/{eventData.socialLinks.x}" target="_blank" rel="noopener noreferrer" class="rounded-full p-1 transition-colors hover:bg-[#EBECED] hover:text-black">
									<Icon icon="mdi:twitter" />
								</a>
							{:else}
								<span class="rounded-full p-1 opacity-30"><Icon icon="mdi:twitter" /></span>
							{/if}
							{#if eventData?.socialLinks?.linkedin}
								<a href="https://linkedin.com/in/{eventData.socialLinks.linkedin}" target="_blank" rel="noopener noreferrer" class="rounded-full p-1 transition-colors hover:bg-[#EBECED] hover:text-[#0A66C2]">
									<Icon icon="mdi:linkedin" />
								</a>
							{:else}
								<span class="rounded-full p-1 opacity-30"><Icon icon="mdi:linkedin" /></span>
							{/if}
							{#if eventData?.socialLinks?.tiktok}
								<a href="https://tiktok.com/@{eventData.socialLinks.tiktok}" target="_blank" rel="noopener noreferrer" class="rounded-full p-1 transition-colors hover:bg-[#EBECED] hover:text-black">
									<Icon icon="simple-icons:tiktok" />
								</a>
							{:else}
								<span class="rounded-full p-1 opacity-30"><Icon icon="simple-icons:tiktok" /></span>
							{/if}
						</div>
					</div>
				</div>

				<!-- Right Column: When & Where -->
				<div class="flex w-full flex-col justify-between border-t p-5 lg:w-1/2 lg:border-l lg:border-t-0">
					<div class="w-full">
						<h3 class="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-800">
							<Icon icon="mdi:calendar-clock-outline" class="text-[#83808D]" />
							When & Where
						</h3>

						<!-- Date and Location Blocks -->
						<div class="mb-4 space-y-3">
							<!-- Date Block -->
							<div class="flex items-center gap-3 rounded-lg bg-[#F4F4F4]/70 p-3">
								<div class="flex h-12 w-12 flex-col overflow-hidden rounded-lg border border-[#EBECED] bg-white">
									<p class="bg-[#EBECED] py-0.5 text-center text-[10px] font-medium uppercase text-[#83808D]">{getEventMonth(eventData.startDateTime, eventData.timeZone)}</p>
									<div class="flex flex-1 items-center justify-center">
										<p class="text-sm font-semibold text-gray-700">{getEventDay(eventData.startDateTime, eventData.timeZone)}</p>
									</div>
								</div>

								<div>
									<div class="text-base font-medium text-gray-800">{eventData.date}</div>
									<div class="text-sm text-[#83808D]">{eventData.time}</div>
								</div>
							</div>

							<!-- Location Block -->
							<div class="flex items-center gap-3 rounded-lg bg-[#F4F4F4]/70 p-3">
								<div
									class="flex h-12 w-12 items-center justify-center rounded-lg border border-[#EBECED] bg-white"
								>
									<Icon icon="mdi:map-marker-outline" class="text-xl text-[#B9BABA]" />
								</div>

								<div class="min-w-0 flex-1">
									<div class="text-base font-medium text-[#D79917]">
										{eventData.location}
									</div>
									<div class="max-w-50 text-sm text-[#83808D] sm:max-w-full">
										{#if eventData.meetingLink}
											<a href={eventData.meetingLink} target="_blank" rel="noopener noreferrer" class="block truncate text-blue-500 hover:underline">{eventData.meetingLink}</a>
										{:else if eventData.venueAddress}
											{eventData.venueAddress}
										{:else}
											Add location details
										{/if}
									</div>
								</div>
							</div>
						</div>
					</div>

					<!-- Buttons -->
					<div class="mt-4 flex w-full items-center gap-3">
						<button
							on:click={() => goto(`/events/${eventId}/edit`)}
							class="flex items-center gap-2 rounded-lg border border-[#EBECED] bg-white px-4 py-2.5 text-sm font-medium text-[#616265] shadow-sm transition-colors hover:bg-[#F4F4F4]"
						>
							<Icon icon="mdi:pencil-outline" class="text-base" />
							Edit Event
						</button>
						<button
							class="flex items-center gap-2 rounded-lg border border-[#EBECED] bg-white px-4 py-2.5 text-sm font-medium text-[#616265] shadow-sm transition-colors hover:bg-[#F4F4F4] disabled:opacity-50"
							on:click={handleChangePhoto}
							disabled={uploadingPhoto}
						>
							<Icon icon="mdi:camera-outline" class="text-base" />
							{uploadingPhoto ? 'Uploading...' : 'Change Photo'}
						</button>
					</div>
				</div>
			</div>
		</div>
	{:else}
		<div class="mb-6 w-full">
			<!-- Event Ended Banner -->
			<div class="mb-4 flex w-full items-center justify-between rounded-xl bg-[#F4F4F4] px-5 py-4">
				<div class="flex items-center gap-3">
					<div class="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBECED]">
						<Icon icon="mdi:calendar-check" class="text-lg text-[#83808D]" />
					</div>
					<div>
						<h4 class="text-base font-semibold text-[#616265]">This Event Has Ended</h4>
						<p class="text-xs text-[#83808D] lg:text-sm">
							Thank you for organizing. We trust it was a huge success!
						</p>
					</div>
				</div>
				<button
					class="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-medium text-[#616265] shadow-sm transition-colors hover:bg-[#EBECED]"
				>
					<Icon icon="mdi:chart-line" class="text-base" />
					<p>Insights</p>
				</button>
			</div>

			<div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
				<!-- Event Recap -->
				<div class="overflow-hidden rounded-xl bg-[#FDFDFD] shadow-md">
					<!-- Event image thumbnail -->
					<div class="relative h-32 w-full">
						<img
							src={eventImageSrc}
							alt="Event recap"
							class="h-full w-full object-cover"
						/>
						<div class="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent"></div>
						<div class="absolute bottom-3 left-4 flex items-center gap-2">
							<span class="rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">Recap</span>
						</div>
					</div>

					<div class="p-4">
						<div class="mb-3 flex items-center justify-between">
							<p class="text-xs font-medium uppercase tracking-wide text-[#83808D]">Event Recap</p>
							<button
								on:click={() => goto(`/events/${eventId}/edit`)}
								class="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[#83808D] transition-colors hover:bg-[#F0F0F2] hover:text-[#414245]"
								aria-label="Edit event"
							>
								<Icon icon="mdi:pencil-outline" class="text-lg" />
								<span class="text-xs font-medium">Edit</span>
							</button>
						</div>

						<div class="space-y-2.5">
							<div class="flex items-center gap-3 rounded-lg bg-[#F4F4F4]/60 px-3 py-2">
								<Icon icon="mdi:calendar-outline" class="flex-shrink-0 text-lg text-[#B9BABA]" />
								<div class="text-sm text-[#616265]">{eventData.date}</div>
							</div>

							<div class="flex items-center gap-3 rounded-lg bg-[#F4F4F4]/60 px-3 py-2">
								<Icon icon="mdi:clock-outline" class="flex-shrink-0 text-lg text-[#B9BABA]" />
								<p class="text-sm text-[#616265]">{eventData.time}</p>
							</div>

							<div class="flex items-center gap-3 rounded-lg bg-[#F4F4F4]/60 px-3 py-2">
								<Icon icon="mdi:map-marker-outline" class="flex-shrink-0 text-lg text-[#B9BABA]" />
								<div class="text-sm text-[#616265]">{eventData.location}</div>
							</div>

							<div class="flex items-center gap-3 rounded-lg bg-[#F4F4F4]/60 px-3 py-2">
								<Icon icon="mdi:account-group-outline" class="flex-shrink-0 text-lg text-[#B9BABA]" />
								<div class="text-sm text-[#616265]">{eventData?.attendees?.length} Attendee{eventData?.attendees?.length !== 1 ? 's' : ''}</div>
							</div>
						</div>
					</div>
				</div>

				<!-- Feedback Section -->
				<div class="flex flex-col rounded-xl bg-[#FDFDFD] p-5 shadow-md">
					<div class="mb-4 flex items-center gap-2">
						<Icon icon="mdi:message-text-outline" class="text-lg text-[#83808D]" />
						<h3 class="text-xs font-medium uppercase tracking-wide text-[#83808D]">Feedback</h3>
					</div>

					{#if feedbackError}
						<!-- Not "not collecting feedback": the state is unknown, and the
						     organizer may already have a send date booked. -->
						<InlineRetry
							message="Feedback status couldn't be loaded."
							onRetry={() => loadFeedbackStatus(eventId)}
						/>
					{:else}
						<div class="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg bg-[#F4F4F4]/40 p-6">
							<div class="flex h-14 w-14 items-center justify-center rounded-full bg-[#EBECED]">
								<Icon icon="mdi:message-reply-text-outline" class="text-2xl text-[#B9BABA]" />
							</div>
							<div class="text-center">
								{#if feedbackResponseCount > 0}
									<div class="text-sm font-medium text-[#616265]">
										{feedbackResponseCount} Response{feedbackResponseCount === 1 ? '' : 's'}
									</div>
									<div class="mt-1 text-xs text-[#B9BABA]">{feedbackAverageLabel}</div>
								{:else if feedbackSettings?.sentAt}
									<div class="text-sm font-medium text-[#616265]">Feedback Email Sent</div>
									<div class="mt-1 text-xs text-[#B9BABA]">
										Waiting on replies from your attendees.
									</div>
								{:else if feedbackCollecting}
									<div class="text-sm font-medium text-[#616265]">Feedback Email Scheduled</div>
									<div class="mt-1 text-xs text-[#B9BABA]">
										{feedbackSettings?.scheduledAt
											? `Sends ${formatEventDate(feedbackSettings.scheduledAt)}`
											: 'Sends once the event has ended.'}
									</div>
								{:else}
									<div class="text-sm font-medium text-[#616265]">No Feedback Collected</div>
									<div class="mt-1 text-xs text-[#B9BABA]">
										Pick a send date for the feedback email to start collecting. It has
										to be set before the event's feedback window closes.
									</div>
								{/if}
							</div>
							<button
								type="button"
								class="mt-2 rounded-lg bg-[#F31A7C]/10 px-4 py-2 text-sm font-medium text-[#F31A7C] transition-colors hover:bg-[#F31A7C]/20"
								on:click={() => goto(`/events/${eventId}/registration?tab=email_blasts`)}
							>
								{feedbackCollecting ? 'Manage Feedback Email' : 'Schedule Feedback Email'}
							</button>
						</div>
					{/if}
				</div>

				<!--
					GAP 10 — Memories, after the event.

					This is exactly where an organizer looks once it's over, which is
					why it sits beside Recap and Feedback rather than being buried in
					Planning. The pending-moderation badge is the point: guest photos
					arriving with nobody reviewing them is how unmoderated content
					reaches a public page.
				-->
				{#if memoriesOn}
					<div class="flex flex-col rounded-xl bg-[#FDFDFD] p-5 shadow-md">
						<div class="mb-4 flex items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								<Icon icon="mdi:camera-outline" class="text-lg text-[#83808D]" />
								<h3 class="text-xs font-medium uppercase tracking-wide text-[#83808D]">Memories</h3>
							</div>
							{#if memoriesPendingCount > 0}
								<span class="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[10px] font-medium text-[#B26A00]">
									{memoriesPendingCount} to review
								</span>
							{/if}
						</div>

						{#if memoriesError}
							<!-- Not "No guest photos yet": the count is unknown, not zero. -->
							<InlineRetry
								message="Guest photo counts couldn't be loaded."
								onRetry={() => loadMemoriesRollup(eventId)}
							/>
						{:else if memoriesPhotoCount === 0 && memoriesPendingCount === 0}
							<div class="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg bg-[#F4F4F4]/40 p-6">
								<div class="flex h-14 w-14 items-center justify-center rounded-full bg-[#EBECED]">
									<Icon icon="mdi:image-multiple-outline" class="text-2xl text-[#B9BABA]" />
								</div>
								<div class="text-center">
									<div class="text-sm font-medium text-[#616265]">No guest photos yet</div>
									<div class="mt-1 text-xs text-[#B9BABA]">
										Your attendees get a reminder to share theirs a day after the event.
									</div>
								</div>
							</div>
						{:else}
							<div class="flex flex-1 flex-col justify-center gap-4 rounded-lg bg-[#F4F4F4]/40 p-6">
								<div class="grid grid-cols-2 gap-4 text-center">
									<div>
										<p class="text-2xl font-semibold text-[#131517]">{memoriesPhotoCount}</p>
										<p class="text-xs text-[#83808D]">photos shared</p>
									</div>
									<div>
										<p class="text-2xl font-semibold text-[#131517]">{memoriesContributorCount}</p>
										<p class="text-xs text-[#83808D]">contributors</p>
									</div>
								</div>
								<button
									on:click={() => goto(`/events/${eventId}/planning?tab=media`)}
									class="rounded-lg bg-[#F31A7C]/10 px-4 py-2 text-sm font-medium text-[#F31A7C] transition-colors hover:bg-[#F31A7C]/20"
								>
									{memoriesPendingCount > 0 ? 'Review photos' : 'View photos'}
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/if}
	<!-- Invites Section -->
	<div class="mb-12">
		<div class="flex w-full flex-col">
			<span class="flex w-full items-center justify-between">
				<h3 class="mb-1 text-lg font-medium">Invites</h3>
				<button
					class="flex w-fit items-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265] transition-colors hover:bg-gray-200 md:text-sm"
				>
					<Icon icon="mdi:plus" class="text-xl" />
					Invite Attendee
				</button>
			</span>
			<p class="mb-4 text-sm text-gray-600">
				Invite subscribers, contacts and past attendee via email or SMS.
			</p>
		</div>

		<div class="flex h-full flex-col gap-4 lg:flex-row">
			<div class="w-full rounded-md bg-[#FDFDFD] md:max-w-[284.7px]">
				<div class="flex w-full flex-col gap-5 p-3">
					<div class="text-sm font-medium text-[#B6B7B7]">
						<div class="flex items-center">
							<p class="text-3xl font-bold text-black">{eventData?.invites?.accepted}</p>
							/{eventData?.attendees.length}
						</div>
						<div class="">Invite Accepted</div>
					</div>
					<div class="text-sm font-medium text-[#B6B7B7]">
						<div class="flex gap-1">
							<p>{eventData?.invites.opened} Email Opened</p>
							<img src="/information.svg" alt="" />
						</div>
						<div class="">{eventData?.invites.declined} Declined</div>
					</div>
				</div>
			</div>

			<!-- Invite List -->
			<div class="w-full rounded-md bg-[#FDFDFD]">
				<div class="w-full rounded-lg">
					<p class="w-full border-b p-3 text-[#A9AAAA]">RECENTLY ACCEPTED</p>
					<div class="w-full px-3">
						{#each eventData.attendees as attendee}
							<div class="flex items-start gap-2 border-b py-3 last:border-b-0">
								<img src={attendee.profilePicture || '/rondwell-attendee.png'} alt="profile icon" class="h-6 w-6 rounded-full object-cover" />
								<div class="flex flex-col items-start gap-1 md:flex-row">
									<div class="flex items-center gap-1">
										<div class="font-medium">{attendee.name}</div>
										<span class="h-2 w-2 rounded-full bg-[#EAAB26]"></span>
									</div>
									<div class="text-sm text-gray-500">{attendee.email}</div>
								</div>
							</div>
						{/each}
					</div>
				</div>
			</div>
		</div>
	</div>

	<!-- Attendees Section -->
	<div class="mb-12 border-t pt-12">
		<h3 class="mb-3 text-lg font-medium">Attendees</h3>

		<!-- Tabs -->
		<div class="mb-6 w-full max-w-2xl text-xs font-medium text-green-600">
			<!-- Top label -->
			<p class="mb-1">Attendee</p>

			<!-- Progress bar -->
			<div class="mb-2 h-2 w-full overflow-hidden rounded-full bg-gray-200">
				<div
					class="h-full rounded-full bg-green-500 transition-all duration-500"
					style="width: {value}%;"
				></div>
			</div>

			<!-- Sub label -->
			<div class="flex gap-1">
				{#if !eventIsFuture}
					<div class="flex items-center space-x-1 text-blue-600">
						<span class="h-2 w-2 rounded-full bg-green-500"></span>
						<span>1 Invited</span>
					</div>
				{/if}
				<div class="flex items-center space-x-1 text-green-600">
					<span class="h-2 w-2 rounded-full bg-green-500"></span>
					<span>{eventData?.attendees.length} Attending</span>
				</div>
			</div>
		</div>

		<!-- Recent Registrations -->
		<div class="mb-4">
			<div class="mb-3 flex items-center justify-between">
				<h4 class="text-lg font-medium">Recent Registrations</h4>
				<button
					on:click={() => goto(`/events/${eventId}/attendees`)}
					class="flex w-32 items-center gap-1 rounded-sm bg-[#EBECED] px-3 py-2 text-sm font-medium text-[#616265]"
				>
					<p>All Attendee</p>
					<img src="/arrow-left.svg" alt="arrow icon" class="h-3 w-3" />
				</button>
			</div>

			<div class="flex flex-col rounded-md bg-[#FDFDFD] px-3">
				{#each eventData.attendees as attendee}
					<div class="flex items-center justify-between rounded-md border-b py-3 last:border-b-0">
						<div class="flex items-start gap-2">
							<img src={attendee.profilePicture || '/rondwell-attendee.png'} alt="profile icon" class="h-6 w-6 rounded-full object-cover" />
							<div class="flex flex-col items-start gap-1 lg:flex-row lg:items-center">
								<span class="flex items-center gap-1">
									<p class="font-medium">{attendee.name}</p>
									<span class="h-2 w-2 rounded-full bg-[#EAAB26]"></span>
								</span>
								<p class="text-xs text-gray-500 md:text-sm">{attendee.email}</p>
							</div>
						</div>
						<div class="flex flex-col items-center gap-1 lg:flex-row lg:gap-4">
							<div
								class="flex items-center justify-center rounded-full px-2 py-1 text-xs {attendee.status ===
								'Attending'
									? 'bg-[#E3F4E1] text-[#3CBD2C]'
									: 'bg-[#EBECED] text-[#616265]'}"
							>
								{attendee.status}
							</div>
							<div class="text-xs text-gray-500">{attendee.time}</div>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</div>

	<div class="mb-12 border-t pt-12">
		<!-- Admins Section -->
		<div>
			<div class="mb-3 flex items-center justify-between">
				<span>
					<span class="flex items-center gap-1">
						<h4 class="text-lg font-medium">Admins</h4>
						<p
							class="hidden h-[22px] w-[22px] items-center justify-center rounded-full bg-[#EBECED] lg:flex"
						>
							{eventData?.admins?.length}
						</p>
					</span>
					<p class="hidden text-sm text-[#737577] lg:block">
						Add hosts, special guests, and event managers.
					</p>
				</span>
				<div class="flex gap-2">
					<button
						class="flex w-fit items-center gap-1 rounded-sm bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265] md:text-sm"
					>
						<p>All Admins</p>
						<img src="/arrow-left.svg" alt="arrow icon" class="h-3 w-3" />
					</button>
					<button
						class="flex w-fit items-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265] transition-colors hover:bg-gray-200 md:text-sm"
					>
						<Icon icon="mdi:plus" class="text-xl" />
						Add Admin
					</button>
				</div>
			</div>

			<div class="flex flex-col rounded-md bg-[#FDFDFD] px-3">
				{#each eventData.admins as admin}
					<div class="flex items-center justify-between rounded-md border-b py-3 last:border-b-0">
						<div class="flex items-start gap-2">
							<img src="/rondwell-attendee.png" alt="profile icon" class="h-6 w-6 rounded-full" />
							<div class="flex flex-col items-start gap-1 lg:flex-row lg:items-center">
								<span class="flex items-center gap-1">
									<p class="font-medium">{admin.name}</p>
									<span class="h-2 w-2 rounded-full bg-[#EAAB26]"></span>
								</span>
								<p class="text-sm text-gray-500">{admin.email}</p>
							</div>
							<div
								class="hidden items-center justify-center rounded-full px-2 py-1 text-xs {admin.role ===
								'Creator'
									? 'bg-[#E3F4E1] text-[#3CBD2C]'
									: 'bg-[#F8EFDD] text-[#D69712]'} lg:flex"
							>
								{admin.role}
							</div>
						</div>
						<div class="flex flex-col items-center gap-1 lg:flex-row lg:justify-between">
							<div
								class="flex items-center justify-center rounded-full px-2 py-1 text-xs {admin.role ===
								'Creator'
									? 'bg-[#E3F4E1] text-[#3CBD2C]'
									: 'bg-[#F8EFDD] text-[#D69712]'} lg:hidden"
							>
								{admin.role}
							</div>
							<div class="flex items-center gap-1">
								<img src="/edit.svg" alt="edit icon" class="h-4 w-4" />

								<p class="text-sm text-gray-400 lg:hidden">Edit</p>
							</div>
						</div>
					</div>
				{/each}
			</div>

			<div class="mt-3 flex items-center gap-1 text-xs text-gray-500">
				<p>Learn more about adding hosts / managers</p>
				<svg width="9" height="9" viewBox="0 0 9 9" fill="none" xmlns="http://www.w3.org/2000/svg">
					<rect
						x="2.9625"
						y="0.37461"
						width="4.49532"
						height="0.74922"
						fill="#D9D9D9"
						stroke="#B3B5B7"
						stroke-width="0.74922"
					/>
					<rect
						x="7.45664"
						y="5.62539"
						width="5.24454"
						height="0.74922"
						transform="rotate(-90 7.45664 5.62539)"
						fill="#D9D9D9"
						stroke="#B3B5B7"
						stroke-width="0.74922"
					/>
					<rect
						x="0.529778"
						y="7.57812"
						width="8.89866"
						height="0.74922"
						transform="rotate(-45 0.529778 7.57812)"
						fill="#D9D9D9"
						stroke="#B3B5B7"
						stroke-width="0.74922"
					/>
				</svg>
			</div>
		</div>
	</div>

	<!-- Visibility & Discovery Section -->
	<div class="mb-12 border-t pt-12">
		<div class="">
			<h3 class="mb-1 text-lg font-medium">Visibility & Discovery</h3>
			<p class="mb-4 text-sm text-[#737577]">Control how people can find your event.</p>

			<!-- Managing Calendar -->
			<div class="mb-4 rounded-md bg-[#FDFDFD] p-3">
				<div class="flex flex-col items-start gap-3 lg:flex-row">
					<div class="flex gap-3">
						{#if collectionImage}
							<img src={collectionImage} alt="collection" class="h-10 w-10 rounded-lg object-cover" />
						{:else}
							<div class="flex h-10 w-10 items-center justify-center rounded-lg bg-gray-100 text-lg">🎪</div>
						{/if}
						<span class="lg:hidden">
							<div class="text-xs font-medium text-[#ABADAD]">Managing Collection</div>
							<div class="text-sm text-gray-500">{eventData.visibility.collection}</div>
						</span>
					</div>
					<div>
						<span class="hidden lg:inline">
							<div class="text-xs font-medium text-[#ABADAD]">Managing Collection</div>
							<div class="text-sm text-gray-500">{eventData.visibility.collection}</div>
						</span>
						<div class="mt-1 mb-3 flex flex-col items-start gap-1 lg:flex-row lg:items-center">
							<span class="flex items-center {eventData.visibility.status === 'Public' ? 'text-[#46C036]' : 'text-[#D69712]'}">
								<Icon icon={eventData.visibility.status === 'Public' ? 'mdi:web' : 'mdi:lock-outline'} class="rounded-full text-xl" />
								<p>{eventData.visibility.status}</p>
							</span>
							<p class="hidden lg:flex">—</p>
							<p class="text-sm text-gray-500">
								{eventData.visibility.status === 'Public'
									? 'This event is listed on the collection page. Collection admins have manage access to the event.'
									: 'This event is unlisted. Only people with the link can register.'}
							</p>
						</div>
						<div class="relative flex flex-col gap-2 sm:flex-row">
							<button
								on:click={() => (showVisibilityDropdown = !showVisibilityDropdown)}
								disabled={visibilityUpdating}
								class="flex items-center justify-center gap-1 rounded-sm bg-[#EBECED] px-3 py-2 text-sm font-medium text-[#616265] transition-colors hover:bg-gray-200 disabled:opacity-50"
							>
								<Icon icon="mdi:eye-outline" class="text-lg" />
								{visibilityUpdating ? 'Updating...' : 'Change Visibility'}
							</button>

							{#if showVisibilityDropdown}
							<div class="absolute top-full left-0 z-50 mt-1 w-64 rounded-lg border bg-white p-2 shadow-lg">
								<button
									on:click={() => handleVisibilityChange('Public')}
									class="flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-gray-50 {eventData.visibility.status === 'Public' ? 'bg-gray-50' : ''}"
								>
									<Icon icon="mdi:web" class="mt-0.5 text-base text-gray-500" />
									<div>
										<p class="text-sm font-medium">Public</p>
										<p class="text-xs text-gray-400">Shown on your collection and eligible to be featured.</p>
									</div>
									{#if eventData.visibility.status === 'Public'}<Icon icon="mdi:check" class="ml-auto text-base" />{/if}
								</button>
								<button
									on:click={() => handleVisibilityChange('Private')}
									class="flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-gray-50 {eventData.visibility.status === 'Private' ? 'bg-gray-50' : ''}"
								>
									<Icon icon="mdi:lock-outline" class="mt-0.5 text-base text-gray-500" />
									<div>
										<p class="text-sm font-medium">Private</p>
										<p class="text-xs text-gray-400">Unlisted. Only people with the link can register.</p>
									</div>
									{#if eventData.visibility.status === 'Private'}<Icon icon="mdi:check" class="ml-auto text-base" />{/if}
								</button>
							</div>
							{/if}

							<button
								on:click={() => (showTransferModal = true)}
								class="flex items-center justify-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-sm font-medium text-[#616265] transition-colors hover:bg-gray-200"
							>
								<Icon icon="mdi:swap-horizontal" class="text-lg" />
								Transfer Collection
							</button>
						</div>
					</div>
				</div>
			</div>

			<!-- Additional Information -->
			<div class="flex items-start gap-1 text-xs text-gray-500">
				<Icon icon="mdi:star-outline" class="mt-0.5 shrink-0 text-base text-gray-300" />
				<p>
					You can submit the event to a relevant Rondwell discovery page or other community
					Collection for a chance to be featured, such as the discover more page.
				</p>
			</div>
		</div>
	</div>

	<TransferEventModal
		bind:open={showTransferModal}
		eventId={eventId ?? ''}
		currentCollectionName={eventData.visibility.collection}
	/>
{/if}
</div>
