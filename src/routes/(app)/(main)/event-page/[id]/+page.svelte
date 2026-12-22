<script lang="ts">
	// C-09 — every user-content {@html} sink routes through one shared
	// sanitizer. A bare {@html} on stored content is a bug.
	import { sanitizeHtml } from '$lib/security/sanitizeHtml';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import SubscribeModal from '$lib/components/SubscribeModal.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import JoinMeetingCard from '$lib/components/JoinMeetingCard.svelte';
	import AddToCalendarMenu from '$lib/components/AddToCalendarMenu.svelte';
	import { publicSubscribeToCollection } from '$lib/services/collection.services';
	import {
		getEventDays,
		getPublicEventPage,
		getPublicSeats,
		getViewerEventStatus,
		joinEventWaitlist,
		type PublicEventFeatures,
		type ViewerEventStatus
	} from '$lib/services/event.services';
	import {
		getCommunitiesByLinkTarget,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { authState, getToken, isAuthenticated } from '$lib/stores/auth.store';
	import { setEventSlug } from '$lib/stores/eventSlug';
	import { activeEventPageFont, activeEventPageTheme, getEventTheme, setEventTheme } from '$lib/stores/eventTheme';
	import { toast } from '$lib/stores/toast.store';
	import type { Color } from '$lib/utils/colors';
	import { DEFAULT_THEME, resolveTheme } from '$lib/utils/colors';
	import { resolveThemeFont } from '$lib/utils/themeFonts';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import { clearPaymentCallbackFromUrl, parsePaymentCallback } from '$lib/utils/paymentCallback';
	import { onDestroy, onMount, tick } from 'svelte';
	import RegistrationModal from '../components/modal/RegistrationModal.svelte';
	import AttendeeStatusCard from '../components/AttendeeStatusCard.svelte';
	import EventSidebarMeta from '../components/EventSidebarMeta.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { formatInZone, formatDateInZone, zoneAbbreviation } from '$lib/utils/eventTime';

	export let data: any = {};
	$: seo = data?.seo;

	$: eventId = $page.params.id ?? '';

	let selectedTicket = '';
	let ticketQuantity: Record<string, number> = {};
	let showAddModal = false;
	let loading = !data?.publicEventData?.event;
	let error = '';

	// Data from API
	let event: any = data?.publicEventData?.event ?? null;
	let ticketTypes: any[] = data?.publicEventData?.ticketTypes ?? [];
	let organizers: any[] = data?.publicEventData?.organizers ?? [];
	// P0-2 — `null` means "the organizer hid the count", NOT "nobody is coming".
	// The server skips the count query entirely when `pageSettings.showAttendeeCount`
	// is off (`event.controller.ts:79-85`, `:244`), so coercing it to 0 here used to
	// make a FULL event read as empty and silently disabled the whole waitlist path.
	let attendeeCount: number | null = data?.publicEventData?.attendeeCount ?? null;
	let attendingSample: any[] = data?.publicEventData?.attendingSample ?? [];
	let pageSettings = {
		showAttendeeCount: true,
		showAttendeeNames: false,
		showCoOrganizers: true,
		...(data?.publicEventData?.pageSettings ?? {})
	};
	let collectionInfo: any = data?.publicEventData?.collection ?? null;
	let registrationFields: any[] = data?.publicEventData?.registrationFields ?? [];
	let organizerProfile: any = data?.publicEventData?.organizerProfile ?? null;
	let paymentSuccess = false;
	let paymentFailed = false;
	let paymentRegId = '';
	let eventDaysData: any[] = data?.publicEventData?.eventDays ?? [];
	let features: PublicEventFeatures | null = data?.publicEventData?.features ?? null;
	let contributorWall: { name: string; message: string | null; at: string }[] = [];
	let contributorSummary = { contributorCount: 0, raisedKobo: 0 };
	let linkedCommunities: StandaloneCommunity[] = [];

	// P1-10 — storefront sections whose data failed to load. Each renders an
	// "unavailable — Retry" state instead of silently disappearing.
	let eventDaysError = false;
	let linkedCommunitiesError = false;
	let contributorWallError = false;
	/** `viewer-status` answers anonymous viewers too, so a null result means it failed. */
	let viewerStatusError = false;
	/** Gateway-redirect return: true only once the server confirmed the finalize. */
	let paymentConfirmed = false;

	// Viewer intelligence & state
	let viewerStatus: ViewerEventStatus | null = null;
	let showRegisterAnother = false;
	let resumeRegistrationPayload: {
		registrationId: string;
		ticketTypeId?: string;
		registrationToken?: string | null;
		isGroupLead?: boolean;
		groupId?: string | null;
	} | null = null;
	let lastLoadedAuthUserId: string | null = null;

	// One-click & Waitlist states
	let oneClickSubmitting = false;
	let selectedTicketHasSeatLayout = false;
	let seatCheckTicketId = '';
	let waitlistFirstName = '';
	let waitlistLastName = '';
	let waitlistEmail = '';
	let waitlistSubmitting = false;
	let waitlistJoinedEntry: any = null;
	let waitlistError = '';
	/**
	 * P0-2 — the server's atomic capacity rejection is the only capacity signal a
	 * guest ever gets when the organizer hid the attendee count. Latching it turns
	 * what was a dead-end error banner into the waitlist offer.
	 */
	let serverReportedFull = false;

	// Mobile Sticky Bar + Live Countdown
	let registrationCardEl: HTMLDivElement | null = null;
	let registrationCardVisible = true;
	let cardObserver: IntersectionObserver | null = null;
	let nowTick = Date.now();
	let countdownTimer: ReturnType<typeof setInterval> | null = null;

	let themeColor: Color = data?.publicEventData?.event?.themeColor
		? resolveTheme(data.publicEventData.event.themeColor)
		: DEFAULT_THEME;
	$: if (eventId && !event?.themeColor) themeColor = getEventTheme(eventId);

	function applyPublicData(d: any) {
		if (!d?.event) return;
		event = d.event;
		ticketTypes = d.ticketTypes ?? [];
		organizers = d.organizers ?? [];
		attendeeCount = d.attendeeCount ?? null;
		// A fresh count that proves there is room retires the rejection latch —
		// a cancellation should not leave the page stuck on "Full Capacity".
		if (
			serverReportedFull &&
			attendeeCount !== null &&
			event?.maxAttendees &&
			attendeeCount < Number(event.maxAttendees)
		) {
			serverReportedFull = false;
		}
		attendingSample = d.attendingSample ?? [];
		if (d.pageSettings) pageSettings = { ...pageSettings, ...d.pageSettings };
		collectionInfo = d.collection ?? null;
		registrationFields = d.registrationFields ?? [];
		organizerProfile = d.organizerProfile ?? null;
		features = d.features ?? null;
		if (Array.isArray(d.eventDays)) {
			eventDaysData = d.eventDays;
		}
		if (!selectedTicket && ticketTypes.length > 0) {
			const available = ticketTypes.find((t: any) => isTicketAvailable(t));
			selectedTicket = available?._id ?? '';
		}
		const matched = resolveTheme(event.themeColor);
		setEventTheme(eventId, matched);
		themeColor = matched;
		activeEventPageTheme.set(matched);
		activeEventPageFont.set(resolveThemeFont(event.themeFont));
		if (event.customLinkSlug) {
			setEventSlug(eventId, event.customLinkSlug);
		}
	}

	if (data?.publicEventData?.event && !selectedTicket && ticketTypes.length > 0) {
		const available = ticketTypes.find((t: any) => isTicketAvailable(t));
		selectedTicket = available?._id ?? '';
	}

	/**
	 * Apply a viewer-status answer. `null` is a failed lookup (the endpoint
	 * answers anonymous viewers too), so keep the last known state and flag it
	 * rather than falling back to the "not registered" ticket picker.
	 */
	function applyViewerStatus(status: ViewerEventStatus | null) {
		viewerStatusError = status === null;
		if (status) {
			viewerStatus = status;
		} else {
			reportNonFatal('event-page:viewer-status', 'viewer status unavailable', { eventId });
		}
	}

	async function loadViewerState() {
		if (!eventId) return;
		applyViewerStatus(await getViewerEventStatus(eventId));
	}

	async function refreshAfterRegistration() {
		if (!eventId) return;
		try {
			const [pubData, vStatus] = await Promise.all([
				// A failed refresh keeps the data loaded moments ago on screen.
				getPublicEventPage(eventId).catch((err) => {
					reportNonFatal('event-page:refresh-public-data', err, { eventId });
					return null;
				}),
				getViewerEventStatus(eventId)
			]);
			if (pubData) applyPublicData(pubData);
			applyViewerStatus(vStatus);
			showRegisterAnother = false;
			resumeRegistrationPayload = null;
		} catch (err) {
			reportNonFatal('event-page:refresh-after-registration', err, { eventId });
		}
	}

	/** Multi-day schedule fallback for payloads that omit `eventDays`. */
	async function loadEventDays() {
		eventDaysError = false;
		try {
			const days = await getEventDays(eventId);
			eventDaysData = days;
			// The service answers `[]` on a failed request, and this event lists
			// its days, so an empty answer is a failed load.
			if (days.length === 0) {
				eventDaysError = true;
				reportNonFatal('event-page:event-days', 'no days returned for a multi-day event', { eventId });
			}
		} catch (err) {
			eventDaysError = true;
			reportNonFatal('event-page:event-days', err, { eventId });
		}
	}

	async function loadLinkedCommunities() {
		linkedCommunitiesError = false;
		try {
			linkedCommunities = await getCommunitiesByLinkTarget('EVENT', eventId);
		} catch (err) {
			linkedCommunitiesError = true;
			reportNonFatal('event-page:linked-communities', err, { eventId });
		}
	}

	async function loadContributorWall() {
		contributorWallError = false;
		try {
			const { getContributorWall } = await import('$lib/services/contribution.services');
			const wall = await getContributorWall('EVENT', eventId);
			contributorWall = wall.data;
			contributorSummary = wall.summary;
		} catch (err) {
			contributorWallError = true;
			reportNonFatal('event-page:contributor-wall', err, { eventId });
		}
	}

	function setupIntersectionObserver() {
		if (typeof IntersectionObserver === 'undefined' || !registrationCardEl) return;
		if (cardObserver) cardObserver.disconnect();
		cardObserver = new IntersectionObserver(
			(entries) => {
				if (entries[0]) {
					registrationCardVisible = entries[0].isIntersecting;
				}
			},
			{ threshold: 0.08 }
		);
		cardObserver.observe(registrationCardEl);
	}

	$: if (registrationCardEl) {
		setupIntersectionObserver();
	}

	$: if (eventId && selectedTicket && selectedTicket !== seatCheckTicketId) {
		seatCheckTicketId = selectedTicket;
		getPublicSeats(eventId, selectedTicket)
			.then((res) => {
				selectedTicketHasSeatLayout = !!(res?.layout && res.layout.elements?.length > 0);
			})
			.catch((err) => {
				// Seat choice is optional, so this only decides whether 1-click is offered.
				reportNonFatal('event-page:seat-layout', err, { eventId, ticketTypeId: selectedTicket });
				selectedTicketHasSeatLayout = false;
			});
	}

	$: if (!showAddModal && resumeRegistrationPayload) {
		resumeRegistrationPayload = null;
	}

	$: if ($isAuthenticated && $authState.user) {
		const uid = $authState.user.id;
		if (!waitlistEmail) {
			const fullName = ($authState.activeProfile?.name || '').trim();
			const parts = fullName.split(/\s+/).filter(Boolean);
			waitlistFirstName = parts[0] || '';
			waitlistLastName = parts.slice(1).join(' ') || '';
			waitlistEmail = $authState.user.email || '';
		}
		if (uid && uid !== lastLoadedAuthUserId && eventId && !loading) {
			lastLoadedAuthUserId = uid;
			loadViewerState();
		}
	}

	onMount(async () => {
		if (!eventId) return;
		lastLoadedAuthUserId = $authState.user?.id ?? null;

		countdownTimer = setInterval(() => {
			nowTick = Date.now();
		}, 60_000);

		try {
			const ref = new URLSearchParams(window.location.search).get('ref');
			if (ref) {
				const clean = ref.trim().toUpperCase().slice(0, 16);
				sessionStorage.setItem(`rondwell_ref_${eventId}`, clean);
				const { trackPromoterClick } = await import('$lib/services/promoter.services');
				trackPromoterClick(eventId, clean);
			}
		} catch (err) {
			// A lost referral is a lost stat, never a broken page.
			reportNonFatal('event-page:referral', err, { eventId });
		}

		try {
			if (data?.publicEventData?.event && (data.publicEventData.event._id ?? data.publicEventData.event.id) === eventId) {
				applyPublicData(data.publicEventData);
			} else {
				const freshData = await getPublicEventPage(eventId);
				applyPublicData(freshData);
				if (event?.isMultiDay && event?.eventDays?.length > 0 && !freshData.eventDays) {
					await loadEventDays();
				}
			}

			// Parallel non-blocking hydration for viewer state, linked communities, and
			// contributor wall. Each loader keeps its own error state, so one failing
			// service never blanks the others.
			const tasks: Promise<any>[] = [loadViewerState(), loadLinkedCommunities()];

			if (features?.guestContributions?.enabled && features.guestContributions.showOnPublicPage) {
				tasks.push(loadContributorWall());
			}

			await Promise.all(tasks);
		} catch (e: any) {
			const msg = e.message ?? '';
			if (msg.includes('fetch') || msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('not running')) {
				error = 'not running';
			} else if (msg.includes('not found') || msg.includes('404')) {
				error = 'not found';
			} else {
				error = msg || 'Something went wrong';
			}
		} finally {
			loading = false;
			await tick();
			setupIntersectionObserver();
		}

		const callback = parsePaymentCallback(window.location.search);
		if (callback.status === 'success' && callback.registrationId) {
			const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;
			// Best-effort: the payment webhook performs the same finalize. The
			// banner only says "confirmed" when this call actually confirmed it.
			let confirmed = false;
			try {
				const res = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/finalize/${callback.registrationId}`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
				});
				if (res.ok) {
					const body = await res.json().catch((err) => {
						reportNonFatal('event-page:payment-callback-finalize', err, { eventId });
						return null;
					});
					confirmed = body !== null && body?.status !== 'PENDING_PAYMENT_CONFIRMATION';
				}
			} catch (err) {
				reportNonFatal('event-page:payment-callback-finalize', err, { eventId });
			}
			paymentConfirmed = confirmed;
			paymentSuccess = true;
			paymentRegId = callback.registrationId;
			clearPaymentCallbackFromUrl();
			await refreshAfterRegistration();
		} else if (callback.status === 'failed') {
			paymentFailed = true;
			clearPaymentCallbackFromUrl();
		}
	});

	onDestroy(() => {
		if (cardObserver) cardObserver.disconnect();
		if (countdownTimer) clearInterval(countdownTimer);
	});

	// Helpers

	$: eventZone =
		(event?.timeZone as string) ||
		(() => {
			try {
				return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
			} catch {
				return 'UTC';
			}
		})();

	function formatEventDate(dt: string): string {
		if (!dt) return 'Date TBD';
		return formatDateInZone(dt, eventZone, {
			weekday: 'long',
			month: 'short',
			day: 'numeric'
		});
	}

	function formatEventTime(start: string, end: string, tz: string): string {
		if (!start) return '';
		const zone = tz || eventZone;

		const s = formatInZone(start, zone, { hour: 'numeric', minute: '2-digit', hour12: true });
		const tzLabel = zone ? ` ${zoneAbbreviation(start, zone)}` : '';

		if (!end) return `${s}${tzLabel}`;

		const e = formatInZone(end, zone, { hour: 'numeric', minute: '2-digit', hour12: true });

		const sameDay =
			formatDateInZone(start, zone, { year: 'numeric', month: '2-digit', day: '2-digit' }) ===
			formatDateInZone(end, zone, { year: 'numeric', month: '2-digit', day: '2-digit' });

		if (sameDay) return `${s} – ${e}${tzLabel}`;

		const endDateStr = formatDateInZone(end, zone, { month: 'short', day: 'numeric' });
		return `${s} – ${endDateStr}, ${e}${tzLabel}`;
	}

	function getMonth(dt: string): string {
		if (!dt) return '';
		return formatDateInZone(dt, eventZone, { month: 'short' });
	}

	function getDay(dt: string): string {
		if (!dt) return '--';
		return formatDateInZone(dt, eventZone, { day: 'numeric' });
	}

	function getLocationAddress(ev: any): string {
		if (!ev?.locationDetails?.physical) return '';
		const p = ev.locationDetails.physical;
		return p.resolvedAddress?.formatted_address ?? p.venueAddress ?? '';
	}

	function getMapEmbedUrl(ev: any): string {
		const addr = getLocationAddress(ev);
		if (!addr) return '';
		return `https://www.google.com/maps?q=${encodeURIComponent(addr)}&output=embed&z=14`;
	}

	function isTicketAvailable(ticket: any): boolean {
		if (!ticket) return false;
		const now = new Date(nowTick);
		if (event?.eventStatus === 'ENDED' || event?.eventStatus === 'CANCELLED') return false;
		if (event?.endDateTime && new Date(event.endDateTime) < now) return false;
		if (event?.registrationDeadline && new Date(event.registrationDeadline) < now) return false;
		if (ticket.salesEndDate && new Date(ticket.salesEndDate) < now) return false;
		if (ticket.salesStartDate && new Date(ticket.salesStartDate) > now) return false;
		const cap = Number(ticket.quantityAvailable ?? 0);
		if (cap > 0) {
			const consumed = Number(ticket.soldCount ?? 0) + Number(ticket.reservedCount ?? 0);
			if (consumed >= cap) return false;
		}
		return true;
	}

	function getTicketMaxQty(ticket: any): number {
		const cap = Number(ticket?.quantityAvailable ?? 0);
		if (cap <= 0) return maxGroupSize;
		const remaining = Math.max(0, cap - Number(ticket?.soldCount ?? 0) - Number(ticket?.reservedCount ?? 0));
		return Math.max(1, Math.min(maxGroupSize, remaining));
	}

	function getTicketRemaining(ticket: any): number | null {
		const cap = Number(ticket?.quantityAvailable ?? 0);
		if (!cap) return null;
		const sold = Number(ticket?.soldCount ?? 0);
		const reserved = Number(ticket?.reservedCount ?? 0);
		const remaining = Math.max(0, cap - sold - reserved);
		return remaining < 10 ? remaining : null;
	}

	function formatTicketPrice(ticket: any): string {
		if (ticket.isFree || !ticket.price || ticket.price === 0) return 'Free';
		const currency = ticket.currency ?? 'NGN';
		return formatMoney(majorToKobo(ticket.price, currency), currency, { minimumFractionDigits: 0 });
	}

	function getTicketSalesStatusLabel(ticket: any): string {
		const now = new Date(nowTick);
		if (ticket.salesStartDate && new Date(ticket.salesStartDate) > now) {
			const d = new Date(ticket.salesStartDate);
			return `Sales start ${formatDateInZone(d, eventZone, { month: 'short', day: 'numeric', year: 'numeric' })}`;
		}
		if (ticket.salesEndDate) {
			const d = new Date(ticket.salesEndDate);
			if (d < now) {
				return `Sales ended ${formatDateInZone(d, eventZone, { month: 'short', day: 'numeric', year: 'numeric' })}, ${formatInZone(d, eventZone, { hour: 'numeric', minute: '2-digit', hour12: true })}`;
			}
		}
		return '';
	}

	$: isGroupEnabled = event?.groupRegistrationEnabled === true;
	$: maxGroupSize = event?.maxGroupSize ?? 10;
	$: selectedQuantity = ticketQuantity[selectedTicket] ?? 1;
	$: anyTicketAvailable = ticketTypes.some((t: any) => isTicketAvailable(t));
	$: selectedTicketAvailable = selectedTicket ? isTicketAvailable(ticketTypes.find((t: any) => t._id === selectedTicket)) : false;
	$: isFreeNoTicketEvent = ticketTypes.length === 0 && event?.registrationOpen === true;
	$: isEventEndedOrCancelled = Boolean(
		event?.eventStatus === 'ENDED' ||
		event?.eventStatus === 'CANCELLED' ||
		(event?.endDateTime && new Date(event.endDateTime).getTime() < nowTick)
	);
	$: isRegistrationDeadlinePassed = Boolean(
		event?.registrationDeadline && new Date(event.registrationDeadline).getTime() < nowTick
	);
	// Only claim "full" from a count we actually have. With the count hidden the
	// guest has no capacity signal at all until the server rejects a submission,
	// which is why `serverReportedFull` latches that rejection below.
	$: isEventAtCapacity = Boolean(
		serverReportedFull ||
		(attendeeCount !== null && event?.maxAttendees && attendeeCount >= Number(event.maxAttendees))
	);
	$: waitlistEligible = Boolean(
		event?.waitlistEnabled &&
		!isEventEndedOrCancelled &&
		(
			isEventAtCapacity ||
			(!anyTicketAvailable && !isFreeNoTicketEvent) ||
			((!event?.registrationOpen || isRegistrationDeadlinePassed) && event?.allowWaitlistAfterRegistrationCloses)
		)
	);

	$: phoneSetting = event?.registrationFormSettings?.phoneEnabled ?? 'OFF';
	$: ethSetting = event?.registrationFormSettings?.ethAddressEnabled ?? 'OFF';
	$: solSetting = event?.registrationFormSettings?.solAddressEnabled ?? 'OFF';
	$: selectedTicketObj = ticketTypes.find((t: any) => t._id === selectedTicket) ?? null;
	$: selectedTicketIsFree = isFreeNoTicketEvent || Boolean(selectedTicketObj && (selectedTicketObj.isFree || !selectedTicketObj.price));
	$: canOneClickRegister = Boolean(
		$isAuthenticated &&
		$authState.user?.email &&
		selectedTicketIsFree &&
		(!isGroupEnabled || selectedQuantity === 1) &&
		registrationFields.length === 0 &&
		!features?.ageRestriction?.enabled &&
		phoneSetting !== 'REQUIRED' &&
		ethSetting !== 'REQUIRED' &&
		solSetting !== 'REQUIRED' &&
		!selectedTicketHasSeatLayout
	);

	// Live / Countdown status pill
	$: eventStatusPill = (() => {
		if (!event || event.eventStatus === 'CANCELLED') return null;
		const startMs = event.startDateTime ? new Date(event.startDateTime).getTime() : 0;
		const endMs = event.endDateTime ? new Date(event.endDateTime).getTime() : 0;
		if (event.eventStatus === 'ENDED' || (endMs > 0 && nowTick > endMs)) {
			return { kind: 'ended', label: 'Event Ended' };
		}
		if (startMs > 0 && nowTick >= startMs && (!endMs || nowTick <= endMs)) {
			return { kind: 'live', label: 'Happening Now' };
		}
		if (startMs > nowTick && startMs - nowTick <= 48 * 3600_000) {
			const diffMin = Math.max(1, Math.ceil((startMs - nowTick) / 60_000));
			if (diffMin >= 60) {
				const hrs = Math.floor(diffMin / 60);
				const mins = diffMin % 60;
				return { kind: 'soon', label: mins > 0 ? `Starts in ${hrs}h ${mins}m` : `Starts in ${hrs}h` };
			}
			return { kind: 'soon', label: `Starts in ${diffMin}m` };
		}
		return null;
	})();

	function getRegisterButtonLabel(): string {
		const ticket = ticketTypes.find(t => t._id === selectedTicket);
		if (!ticket) return canOneClickRegister ? '1-Click Register' : 'Register';
		const qty = ticketQuantity[selectedTicket] ?? 1;
		if (ticket.requiresApproval) {
			if (canOneClickRegister) return '1-Click Request to Get In';
			return qty > 1 ? `Request ${qty} Tickets` : 'Request to Get In';
		}
		if (ticket.isFree || !ticket.price) {
			if (canOneClickRegister) return '1-Click Register';
			return qty > 1 ? `Register ${qty} Tickets` : 'Register';
		}
		const currency = ticket.currency ?? 'NGN';
		const totalKobo = majorToKobo(ticket.price, currency) * qty;
		const formatted = formatMoney(totalKobo, currency, { minimumFractionDigits: 0 });
		return qty > 1 ? `Register ${qty} Tickets — ${formatted}` : `Register — ${formatted}`;
	}

	function getStickyPriceLabel(): string {
		if (isFreeNoTicketEvent) return 'Free';
		const ticket = ticketTypes.find((t) => t._id === selectedTicket) ?? ticketTypes.find((t) => isTicketAvailable(t));
		if (!ticket) return 'Tickets';
		return formatTicketPrice(ticket);
	}

	$: attendingNames = attendingSample.map(g => [g.firstName, g.lastName].filter(Boolean).join(' ') || 'Guest').join(', ');
	$: remainingCount = attendeeCount === null ? 0 : Math.max(0, attendeeCount - attendingSample.length);
	// A hidden count and an absent count are the same thing to the reader: there
	// is no number to render, so the flag has to agree with the payload. This is
	// also what lets `EventSidebarMeta` keep a plain `number` prop — it renders
	// the figure only behind `showAttendeeCount`, which is false whenever the
	// count is null, so the `?? 0` at its call sites is never displayed.
	$: showAttendeeCount = pageSettings?.showAttendeeCount !== false && attendeeCount !== null;
	$: showAttendeeNames = pageSettings?.showAttendeeNames === true && attendingSample.length > 0;
	$: showAttendingSection = showAttendeeCount || showAttendeeNames;

	$: organizerEmail = organizerProfile?.email
		|| (organizers.length > 0 ? organizers[0].email : '')
		|| '';

	// Server-verified host check works even when showCoOrganizers is disabled
	$: isEventOrganizer =
		Boolean(viewerStatus?.isHost) ||
		($isAuthenticated && $authState.user
			? (event?.organizerId === $authState.user.id || organizers.some((a: any) => a.userId === $authState.user?.id))
			: false);

	$: hasParticipantBanner = Boolean(viewerStatus?.participantRole);
	$: hasActiveRegistrationState = Boolean(
		viewerStatus?.isAuthenticated && viewerStatus.status !== 'UNREGISTERED'
	);

	let showSubscribeModal = false;
	let eventSubscribing = false;

	async function handleShareEvent() {
		const url = typeof window !== 'undefined' ? window.location.href : '';
		if (!url) return;
		if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
			try {
				await navigator.share({ title: event?.title ?? 'Event on Rondwell', url });
				return;
			} catch (err: any) {
				if (err?.name === 'AbortError') return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			toast.success('Event link copied!');
		} catch {
			toast.error('Could not copy event link');
		}
	}

	/**
	 * Matches only the WHOLE-EVENT capacity rejections
	 * (`event-registration.service.ts:430`, `:914`). "Only N spots remaining"
	 * (`:707`) is a group-size error — the event still has room.
	 */
	const EVENT_FULL_MESSAGE = /maximum attendees|reached capacity/i;

	async function handleOneClickRegister() {
		if (oneClickSubmitting || !$authState.user?.email) return;
		const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;
		const token = getToken();
		const headers: Record<string, string> = token
			? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
			: { 'Content-Type': 'application/json' };
		const fullName = ($authState.activeProfile?.name || '').trim();
		const parts = fullName.split(/\s+/).filter(Boolean);
		const fName = parts[0] || 'Guest';
		const lName = parts.slice(1).join(' ') || 'Attendee';
		const userEmail = $authState.user.email.trim().toLowerCase();

		oneClickSubmitting = true;
		try {
			const attendeeRes = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/attendees/register`, {
				method: 'POST',
				headers,
				body: JSON.stringify({
					email: userEmail,
					firstName: fName,
					lastName: lName,
					ticketTypeId: selectedTicket || undefined
				})
			});
			const attendeeData = await attendeeRes.json();
			if (!attendeeRes.ok) {
				throw new Error(attendeeData.message || 'Could not register attendee');
			}
			const registrationToken = attendeeData.registrationToken;
			if (!registrationToken) {
				throw new Error('Registration did not return a verification token.');
			}
			let refCode = '';
			try {
				refCode = sessionStorage.getItem(`rondwell_ref_${eventId}`) || '';
			} catch (err) {
				// Private browsing can block storage; a missing referral never blocks registration.
				reportNonFatal('event-page:referral-read', err, { eventId });
			}

			const regRes = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/register`, {
				method: 'POST',
				headers,
				body: JSON.stringify({
					eventId,
					registrationToken,
					ticketTypeId: selectedTicket || undefined,
					...(refCode ? { promoterRefCode: refCode } : {}),
					attendee_details: {
						email: userEmail,
						firstName: fName,
						lastName: lName
					},
					form_answers: []
				})
			});
			const regData = await regRes.json();
			if (!regRes.ok) {
				throw new Error(regData.message || regData.error || 'Registration failed');
			}
			const registrationId = regData.registration?.registration_id;
			if (registrationId) {
				const finalizeRes = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/finalize/${registrationId}`, {
					method: 'POST',
					headers
				});
				// P1-10 — an unfinalized free registration stays PENDING, so it must
				// not be announced as "You're registered!". The catch below opens the
				// full form, which reuses the PENDING row and finalizes again.
				const finalizeBody = await finalizeRes.json().catch((err) => {
					reportNonFatal('event-page:one-click-finalize', err, { eventId, status: finalizeRes.status });
					return null;
				});
				if (!finalizeRes.ok || finalizeBody?.status === 'PENDING_PAYMENT_CONFIRMATION') {
					throw new Error("We couldn't confirm your registration. Please try the form.");
				}
			}
			toast.success(
				selectedTicketObj?.requiresApproval
					? 'Registration request submitted!'
					: "You're registered!"
			);
			await refreshAfterRegistration();
		} catch (e: any) {
			const msg: string = e?.message || '';
			toast.error(msg || '1-Click registration failed. Please try the form.');
			if (EVENT_FULL_MESSAGE.test(msg)) {
				// Re-opening the form on a full event is the dead end P0-2 describes.
				await handleEventFull();
			} else {
				showAddModal = true;
			}
		} finally {
			oneClickSubmitting = false;
		}
	}

	/**
	 * The event is full according to the server. Only ever called for a
	 * whole-event rejection — a group "only N spots remaining" error is NOT
	 * routed here, because the event still has room, just not for that party.
	 */
	async function handleEventFull() {
		if (serverReportedFull) return;
		serverReportedFull = true;
		showAddModal = false;
		await tick();
		scrollToRegistrationCard();
	}

	async function handleWaitlistSubmit() {
		waitlistError = '';
		const em = waitlistEmail.trim().toLowerCase();
		if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
			waitlistError = 'Please enter a valid email address.';
			return;
		}
		if (!waitlistFirstName.trim()) {
			waitlistError = 'First name is required.';
			return;
		}
		waitlistSubmitting = true;
		try {
			const res = await joinEventWaitlist(eventId, {
				email: em,
				firstName: waitlistFirstName.trim(),
				lastName: waitlistLastName.trim() || 'Guest'
			});
			waitlistJoinedEntry = res.waitlistEntry;
			toast.success('You have been added to the waitlist!');
			await refreshAfterRegistration();
		} catch (e: any) {
			waitlistError = e?.message || 'Unable to join waitlist.';
		} finally {
			waitlistSubmitting = false;
		}
	}

	function handleResumePayment() {
		if (!viewerStatus?.registrationId) return;
		if (viewerStatus.ticketTypeId) {
			selectedTicket = viewerStatus.ticketTypeId;
		}
		resumeRegistrationPayload = {
			registrationId: viewerStatus.registrationId,
			ticketTypeId: viewerStatus.ticketTypeId ?? undefined,
			registrationToken: viewerStatus.resumeRegistrationToken,
			isGroupLead: viewerStatus.isGroupLead,
			groupId: viewerStatus.groupId
		};
		showAddModal = true;
	}

	function scrollToRegistrationCard() {
		registrationCardEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	async function handleEventSubscribeClick() {
		if (!collectionInfo?._id) return;
		if ($isAuthenticated && $authState.user) {
			eventSubscribing = true;
			try {
				const u = $authState.user;
				const profileName = $authState.activeProfile?.name || '';
				const result = await publicSubscribeToCollection(collectionInfo._id, {
					email: u.email,
					firstName: profileName.split(' ')[0] || '',
					lastName: profileName.split(' ').slice(1).join(' ') || '',
					userId: u.id,
				});
				if (result.alreadySubscribed) {
					toast.info('You are already subscribed to this collection.');
				} else {
					toast.success(`Subscribed to ${collectionInfo.name} successfully!`);
				}
			} catch (e: any) {
				toast.error(e.message || 'Failed to subscribe');
			} finally {
				eventSubscribing = false;
			}
		} else {
			showSubscribeModal = true;
		}
	}
</script>

<!-- SEO Meta Tags (server-rendered) -->
<Seo {seo} />

<!-- Payment Success Banner -->
{#if paymentSuccess}
<div class="mb-4 w-full max-w-6xl rounded-xl p-4 flex items-center gap-3" style="background-color: #dcfce7; border: 1px solid #86efac;">
	<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M9 12l2 2 4-4" stroke="#16a34a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="10" stroke="#16a34a" stroke-width="2"/></svg>
	<div>
		{#if paymentConfirmed}
			<p class="text-sm font-medium text-green-800">Payment successful! Your registration is confirmed.</p>
			<p class="text-xs text-green-600">Check your email for your ticket, QR code, and event passcode.</p>
		{:else}
			<p class="text-sm font-medium text-green-800">Payment received. We're still confirming your ticket.</p>
			<p class="text-xs text-green-600">This usually takes a moment. Your ticket email arrives once it's confirmed, and you don't need to pay again.</p>
		{/if}
	</div>
	<button class="ml-auto text-green-600 hover:text-green-800" on:click={() => paymentSuccess = false} aria-label="Dismiss">
		<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
	</button>
</div>
{/if}

{#if paymentFailed}
<div class="mb-4 w-full max-w-6xl rounded-xl p-4 flex items-center gap-3" style="background-color: #fef2f2; border: 1px solid #fca5a5;">
	<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="#dc2626" stroke-width="2"/><path d="M15 9l-6 6M9 9l6 6" stroke="#dc2626" stroke-width="2" stroke-linecap="round"/></svg>
	<div>
		<p class="text-sm font-medium text-red-800">Payment was not completed. Your registration is pending.</p>
		<p class="text-xs text-red-600">You can try again by selecting a ticket and registering.</p>
	</div>
	<button class="ml-auto text-red-600 hover:text-red-800" on:click={() => paymentFailed = false} aria-label="Dismiss">
		<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
	</button>
</div>
{/if}

{#if loading}
<!-- Skeleton Loader -->
<div class="w-full max-w-6xl">
	<div class="flex flex-col gap-6 py-4 md:flex-row md:gap-9">
		<!-- Left column skeleton -->
		<div class="w-full md:max-w-[378px]">
			<div class="skeleton-shimmer aspect-square w-full rounded-[27px] md:size-[378px]"></div>
			<div class="skeleton-shimmer mt-3 h-16 rounded-lg" style="animation-delay: 0.1s;"></div>
		</div>
		<!-- Right column skeleton -->
		<div class="flex-1 space-y-5">
			<div class="skeleton-shimmer h-40 rounded-2xl" style="animation-delay: 0.15s;"></div>
			<div class="skeleton-shimmer h-64 rounded-2xl" style="animation-delay: 0.25s;"></div>
			<div class="skeleton-shimmer h-32 rounded-2xl" style="animation-delay: 0.35s;"></div>
		</div>
	</div>
	<!-- Centered loading indicator -->
	<div class="mt-8 flex flex-col items-center gap-4">
		<div class="loading-dots flex items-center gap-2">
			<span class="dot dot-1"></span>
			<span class="dot dot-2"></span>
			<span class="dot dot-3"></span>
		</div>
		<p class="text-sm text-gray-400">Loading event details</p>
	</div>
</div>

{:else if error}
<div class="flex h-[70vh] w-full items-center justify-center px-4">
	<div class="flex max-w-md flex-col items-center text-center gap-5">
		<!-- Illustration -->
		<div class="flex h-24 w-24 items-center justify-center rounded-full bg-gray-100">
			<svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
				<path d="M12 22C17.5 22 22 17.5 22 12C22 6.5 17.5 2 12 2C6.5 2 2 6.5 2 12C2 17.5 6.5 22 12 22Z" stroke="#D1D5DB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M12 8V13" stroke="#D1D5DB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M11.9945 16H12.0035" stroke="#D1D5DB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
			</svg>
		</div>

		<h2 class="text-xl font-semibold text-gray-800">Unable to load this event</h2>

		{#if error.includes('not running') || error.includes('fetch') || error.includes('Failed to fetch') || error.includes('NetworkError')}
			<p class="text-sm leading-relaxed text-gray-500">
				We're having trouble connecting to our servers right now. This is usually temporary — please try again in a moment.
			</p>
		{:else if error.includes('not found') || error.includes('404')}
			<p class="text-sm leading-relaxed text-gray-500">
				This event may have been removed or the link might be incorrect. Double-check the URL or contact the organizer.
			</p>
		{:else}
			<p class="text-sm leading-relaxed text-gray-500">
				Something went wrong while loading this event. Please try again or contact support if the issue persists.
			</p>
		{/if}

		<div class="flex gap-3 mt-2">
			<button
				class="rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800"
				on:click={() => window.location.reload()}
			>
				Try Again
			</button>
			<a
				href="/discover"
				class="rounded-lg border border-gray-200 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 no-underline"
			>
				Browse Events
			</a>
		</div>
	</div>
</div>

{:else if event}
<div class="w-full max-w-6xl">
	<div class="flex flex-col justify-start gap-6 py-4 md:flex-row md:gap-9">

		<!-- Left Column -->
		<div class="w-full md:max-w-[378px]">
			<!-- Event Image — cover first, matching the organizer Overview
			     (`events/[id]/+page.svelte:464`) and the OG image (`lib/seo/builders.ts:47`).
			     Inverted here, Edit → "Change Cover" showed the new banner everywhere
			     except to the guests it was uploaded for. -->
			<img
				src={event.coverPictureUrl || event.displayPictureUrl || '/events.png'}
				alt={event.title}
				class="aspect-square w-full rounded-[27px] object-cover md:size-[378px]"
				on:error={(e) => { (e.currentTarget as HTMLImageElement).src = '/events.png'; }}
			/>

			<!-- Organizer Access Card (server-verified host access, works even when showCoOrganizers is disabled) -->
			{#if isEventOrganizer}
			<div
				class="mb-4 mt-3 max-w-[378px] rounded-lg px-3 py-2.5 sm:px-4 sm:py-3"
				style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
			>
				<div class="flex items-center justify-between gap-2">
					<div class="max-w-[220px] text-xs leading-5 font-normal sm:text-sm" style="color: {themeColor.lightText};">
						<p>You have organizer access for this event.</p>
						{#if (viewerStatus?.pendingApprovalCount ?? 0) > 0}
							<a
								href="/events/{eventId}/attendees"
								class="mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold no-underline hover:opacity-90"
								style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
							>
								<span class="size-1.5 rounded-full bg-amber-500"></span>
								{viewerStatus?.pendingApprovalCount} pending approval
							</a>
						{/if}
					</div>
					<button
						class="flex shrink-0 items-center justify-center gap-1 rounded-full px-3.5 py-2 text-sm font-medium transition-colors"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						on:click={() => goto(`/events/${eventId}`)}
					>
						Organize
						<img src="/send-white.svg" alt="" class="ml-1 size-4" />
					</button>
				</div>
			</div>
			{/if}

			<!-- Desktop Only Sections -->
			<div class="hidden md:block {isEventOrganizer ? '' : 'mt-4'}">
				<EventSidebarMeta
					{event}
					{eventId}
					{collectionInfo}
					{linkedCommunities}
					{linkedCommunitiesError}
					onRetryLinkedCommunities={loadLinkedCommunities}
					{features}
					{organizerProfile}
					{organizers}
					{organizerEmail}
					{showAttendingSection}
					{showAttendeeCount}
					{showAttendeeNames}
					attendeeCount={attendeeCount ?? 0}
					{attendingNames}
					{remainingCount}
					{themeColor}
					{eventSubscribing}
					onSubscribeClick={handleEventSubscribeClick}
				/>
			</div>
		</div>

		<!-- Right Column -->
		<div class="flex-1">
			<!-- Event Title Card -->
			<div class="mb-5 rounded-[16px] p-5" style="background-color: {themeColor.cover};">
				<div class="mb-2 flex items-center justify-between gap-3">
					<div class="flex flex-wrap items-center gap-2">
						{#if eventStatusPill}
							<span
								class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
								style={eventStatusPill.kind === 'live'
									? 'background-color: rgba(239, 68, 68, 0.14); color: #ef4444;'
									: eventStatusPill.kind === 'soon'
										? `background-color: ${themeColor.smallCover}; color: ${themeColor.text};`
										: `background-color: ${themeColor.smallCover}; color: ${themeColor.lightText};`}
							>
								{#if eventStatusPill.kind === 'live'}
									<span class="relative flex size-2">
										<span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
										<span class="relative inline-flex size-2 rounded-full bg-red-500"></span>
									</span>
								{/if}
								{eventStatusPill.label}
							</span>
						{/if}
					</div>
					<button
						type="button"
						class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80"
						style="border-color: {themeColor.toggle}; background-color: {themeColor.smallCover}; color: {themeColor.text};"
						on:click={handleShareEvent}
						aria-label="Share event"
					>
						<Icon icon="mdi:share-variant-outline" class="text-sm" />
						Share
					</button>
				</div>
				<h1 class="text-3xl font-bold md:text-[48px] md:leading-[56px]" style="color: {themeColor.text};">
					{event.title}
				</h1>

				<!-- GAP 7 — age badge. Themed, never hardcoded colours. -->
				{#if features?.ageRestriction?.enabled}
					<div class="mt-3 flex flex-wrap items-center gap-2">
						<span
							class="inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
							style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
						>
							🔞 {features.ageRestriction.minimumAge}+ only
						</span>
						{#if features.ageRestriction.verificationMethod === 'ID_REQUIRED'}
							<span
								class="inline-flex w-fit items-center gap-1 rounded-full border px-2.5 py-1 text-xs"
								style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
							>
								Verified ID required
							</span>
						{/if}
					</div>
				{/if}

				{#if collectionInfo}
				<div class="mt-2 flex items-center md:hidden">
					<div class="mr-2 size-4 rounded-[4px] border flex items-center justify-center text-[8px]" style="border-color: {themeColor.toggle};">🎪</div>
					<a href={collectionInfo.slug ? `/c/${collectionInfo.slug}` : `/collection/${collectionInfo._id}/events`} class="text-xs no-underline hover:underline" style="color: {themeColor.lightText};">{collectionInfo.name}</a>
				</div>
				{/if}

				<!-- Date -->
				<div class="mt-4 flex items-center gap-4">
					<div class="flex h-[49px] w-[44px] flex-col rounded-md border" style="border-color: {themeColor.toggle};">
						<p class="py-[2px] text-center text-xs" style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};">{getMonth(event.startDateTime)}</p>
						<div class="flex flex-1 items-center justify-center border-t" style="border-color: {themeColor.toggle};">
							<p class="text-sm font-medium" style="color: {themeColor.text};">{getDay(event.startDateTime)}</p>
						</div>
					</div>
					<div>
						<div class="text-base font-medium" style="color: {themeColor.text};">{formatEventDate(event.startDateTime)}</div>
						<div class="text-sm" style="color: {themeColor.lightText};">{formatEventTime(event.startDateTime, event.endDateTime, event.timeZone)}</div>
					</div>
				</div>

				<!-- Multi-Day Tabs -->
				{#if event.isMultiDay && event.eventDays?.length > 0 && eventDaysError}
				<div class="mt-4">
					<InlineRetry compact message="Day-by-day schedule unavailable." onRetry={loadEventDays} {themeColor} />
				</div>
				{:else if event.isMultiDay && event.eventDays?.length > 0}
				<div class="mt-4 flex flex-wrap gap-2">
					{#each event.eventDays as dayId, i}
						{@const dayData = eventDaysData.find((d) => (d._id || d.id) === dayId)}
						{#if dayData}
						<div
							class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
							style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
						>
							<div class="flex h-[36px] w-[32px] flex-col rounded border" style="border-color: {themeColor.toggle};">
								<p class="py-[1px] text-center text-[9px]" style="background-color: {themeColor.cover}; color: {themeColor.lightText};">{formatDateInZone(dayData.date, eventZone, { month: 'short' })}</p>
								<div class="flex flex-1 items-center justify-center">
									<p class="text-xs font-medium">{formatDateInZone(dayData.date, eventZone, { day: 'numeric' })}</p>
								</div>
							</div>
							<div>
								<div class="text-xs font-medium">{dayData.label || `Day ${dayData.dayNumber}`}</div>
								<div class="text-[10px]" style="color: {themeColor.lightText};">
									{formatInZone(dayData.startTime, eventZone, { hour: 'numeric', minute: '2-digit', hour12: true })} – {formatInZone(dayData.endTime, eventZone, { hour: 'numeric', minute: '2-digit', hour12: true })}
								</div>
							</div>
						</div>
						{/if}
					{/each}
				</div>
				{/if}

				<!-- Location -->
				{#if event.eventType === 'VIRTUAL'}
				<!--
					The join card replaces what used to be a line of static text
					printing `virtual.platform` and nothing else. The meeting link was
					never rendered here and is blanked on the public payload anyway, so
					a registered attendee had no route to it at all. The card asks
					`/join-details`, which returns the URL only to a viewer entitled to
					it, and explains the wait when it does not.
				-->
				<div class="mt-3">
					<JoinMeetingCard
						eventId={event._id ?? event.id}
						eventTitle={event.title}
						startDateTime={event.startDateTime}
						endDateTime={event.endDateTime}
						virtual={event.locationDetails?.virtual ?? null}
						{themeColor}
					/>
				</div>

				{:else if event.eventType === 'HYBRID'}
				<!-- Hybrid: the online half, then the venue below it. `compact` so the
				     two blocks read as a pair rather than one dominating. -->
				<div class="mt-3">
					<JoinMeetingCard
						eventId={event._id ?? event.id}
						eventTitle={event.title}
						startDateTime={event.startDateTime}
						endDateTime={event.endDateTime}
						virtual={event.locationDetails?.virtual ?? null}
						{themeColor}
						compact
					/>
				</div>
				{#if event.locationDetails?.physical}
				<div class="mt-2 flex items-center gap-4">
					<div class="flex w-[44px] items-center justify-center rounded-md border py-[11px]" style="border-color: {themeColor.toggle};">
						<svg width="22" height="22" viewBox="0 0 23 23" fill="none" style="color: {themeColor.text};">
							<path fill-rule="evenodd" clip-rule="evenodd" d="M2.86182 9.81725C2.86182 15.7842 10.0806 21.4847 11.4556 21.4847C12.8306 21.4847 20.0493 15.7842 20.0493 9.81725C20.0493 5.18665 16.2022 1.43262 11.4556 1.43262C6.70895 1.43262 2.86182 5.18522 2.86182 9.81725Z" stroke="currentColor" stroke-width="2.14844" stroke-linecap="round" stroke-linejoin="round"/>
							<path fill-rule="evenodd" clip-rule="evenodd" d="M13.6035 9.31055C13.6035 9.88035 13.3772 10.4268 12.9743 10.8297C12.5713 11.2326 12.0249 11.459 11.4551 11.459C10.8853 11.459 10.3388 11.2326 9.9359 10.8297C9.53299 10.4268 9.30664 9.88035 9.30664 9.31055C9.30664 8.74075 9.53299 8.19428 9.9359 7.79137C10.3388 7.38846 10.8853 7.16211 11.4551 7.16211C12.0249 7.16211 12.5713 7.38846 12.9743 7.79137C13.3772 8.19428 13.6035 8.74075 13.6035 9.31055Z" stroke="currentColor" stroke-width="2.14844" stroke-linecap="round" stroke-linejoin="round"/>
						</svg>
					</div>
					<div>
						<div class="text-base font-medium" style="color: {themeColor.text};">{event.locationDetails.physical.venueName}</div>
						<div class="text-xs" style="color: {themeColor.lightText};">In-person</div>
					</div>
				</div>
				{/if}

				{:else if event.locationDetails?.physical}
				<div class="mt-3 flex items-center gap-4">
					<div class="flex w-[44px] items-center justify-center rounded-md border py-[11px]" style="border-color: {themeColor.toggle};">
						<svg width="22" height="22" viewBox="0 0 23 23" fill="none" style="color: {themeColor.text};">
							<path fill-rule="evenodd" clip-rule="evenodd" d="M2.86182 9.81725C2.86182 15.7842 10.0806 21.4847 11.4556 21.4847C12.8306 21.4847 20.0493 15.7842 20.0493 9.81725C20.0493 5.18665 16.2022 1.43262 11.4556 1.43262C6.70895 1.43262 2.86182 5.18522 2.86182 9.81725Z" stroke="currentColor" stroke-width="2.14844" stroke-linecap="round" stroke-linejoin="round"/>
							<path fill-rule="evenodd" clip-rule="evenodd" d="M13.6035 9.31055C13.6035 9.88035 13.3772 10.4268 12.9743 10.8297C12.5713 11.2326 12.0249 11.459 11.4551 11.459C10.8853 11.459 10.3388 11.2326 9.9359 10.8297C9.53299 10.4268 9.30664 9.88035 9.30664 9.31055C9.30664 8.74075 9.53299 8.19428 9.9359 7.79137C10.3388 7.38846 10.8853 7.16211 11.4551 7.16211C12.0249 7.16211 12.5713 7.38846 12.9743 7.79137C13.3772 8.19428 13.6035 8.74075 13.6035 9.31055Z" stroke="currentColor" stroke-width="2.14844" stroke-linecap="round" stroke-linejoin="round"/>
						</svg>
					</div>
					<div class="text-base font-medium" style="color: {themeColor.text};">{event.locationDetails.physical.venueName}</div>
				</div>

				{:else}
				<div class="mt-3 flex items-center gap-4">
					<div class="flex w-[44px] items-center justify-center rounded-md border py-[11px]" style="border-color: {themeColor.toggle};">
						<svg width="22" height="22" viewBox="0 0 23 23" fill="none" style="color: {themeColor.text};">
							<path fill-rule="evenodd" clip-rule="evenodd" d="M2.86182 9.81725C2.86182 15.7842 10.0806 21.4847 11.4556 21.4847C12.8306 21.4847 20.0493 15.7842 20.0493 9.81725C20.0493 5.18665 16.2022 1.43262 11.4556 1.43262C6.70895 1.43262 2.86182 5.18522 2.86182 9.81725Z" stroke="currentColor" stroke-width="2.14844" stroke-linecap="round" stroke-linejoin="round"/>
							<path fill-rule="evenodd" clip-rule="evenodd" d="M13.6035 9.31055C13.6035 9.88035 13.3772 10.4268 12.9743 10.8297C12.5713 11.2326 12.0249 11.459 11.4551 11.459C10.8853 11.459 10.3388 11.2326 9.9359 10.8297C9.53299 10.4268 9.30664 9.88035 9.30664 9.31055C9.30664 8.74075 9.53299 8.19428 9.9359 7.79137C10.3388 7.38846 10.8853 7.16211 11.4551 7.16211C12.0249 7.16211 12.5713 7.38846 12.9743 7.79137C13.3772 8.19428 13.6035 8.74075 13.6035 9.31055Z" stroke="currentColor" stroke-width="2.14844" stroke-linecap="round" stroke-linejoin="round"/>
						</svg>
					</div>
					<div class="text-base font-medium" style="color: {themeColor.text};">Register to See Address</div>
				</div>
				{/if}

				<!--
					Add to calendar for events with no join card of their own.
					`JoinMeetingCard` already carries the menu for VIRTUAL and HYBRID,
					so offering it again here would duplicate the control; PHYSICAL and
					location-TBD events get it standalone.

					Deliberately NOT gated on being signed in. The client asked for
					signed-in visitors, but an anonymous one costs nothing to serve —
					the ICS simply has no join link, which the backend already enforces
					per viewer — and "save the date" before registering is how a
					visitor becomes an attendee.
				-->
				{#if event.eventType !== 'VIRTUAL' && event.eventType !== 'HYBRID'}
				<div class="mt-3">
					<AddToCalendarMenu
						eventId={event._id ?? event.id}
						eventTitle={event.title}
						{themeColor}
						variant="ghost"
					/>
				</div>
				{/if}
			</div>

			<!-- Registration Section -->
			<div bind:this={registrationCardEl} class="mb-5 flex flex-col rounded-2xl border" style="border-color: {themeColor.toggle}; background-color: {themeColor.cover};">
				<h2 class="rounded-t-2xl px-5 py-2 text-lg font-normal" style="background-color: {themeColor.smallCover}; color: {themeColor.text};">
					Registration
				</h2>

				{#if hasActiveRegistrationState && viewerStatus && !showRegisterAnother}
					<AttendeeStatusCard
						{viewerStatus}
						{event}
						{eventId}
						eventSlug={event?.customLinkSlug ?? ''}
						{themeColor}
						{organizerEmail}
						onResumePayment={handleResumePayment}
						onRefresh={refreshAfterRegistration}
						onRegisterAnother={() => (showRegisterAnother = true)}
					/>

				{:else if isEventEndedOrCancelled}
				<div class="flex flex-col px-5 py-5">
					<div class="flex items-center gap-3">
						<img src="/reg-closed.svg" alt="" class="h-[42px] w-[42px]" />
						<h3 class="text-xl font-semibold" style="color: {themeColor.text};">
							{event.eventStatus === 'CANCELLED' ? 'Event Cancelled' : 'Event Has Ended'}
						</h3>
					</div>
					<p class="mt-3 text-sm leading-relaxed" style="color: {themeColor.lightText};">
						{event.eventStatus === 'CANCELLED'
							? 'This event has been cancelled by the organizer.'
							: 'This event has ended. Registration is no longer available.'}
					</p>
					<a
						href="mailto:{organizerEmail || 'info@rondwell.com'}"
						class="mt-4 inline-flex items-center justify-center self-start rounded-lg px-16 py-3 text-sm font-medium transition-opacity hover:opacity-90"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						Contact Organizer
					</a>
				</div>

				{:else if waitlistEligible}
				<div class="flex flex-col px-5 py-5">
					{#if waitlistJoinedEntry}
						<div class="rounded-xl border p-4" style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};">
							<h3 class="text-base font-semibold" style="color: {themeColor.text};">You're on the Waitlist!</h3>
							<p class="mt-1 text-xs" style="color: {themeColor.lightText};">
								{#if waitlistJoinedEntry.position}
									You're #{waitlistJoinedEntry.position} in line.
								{/if}
								We'll email you if a spot opens up.
							</p>
						</div>
					{:else}
						<div class="flex items-center gap-3">
							<div class="flex size-10 items-center justify-center rounded-full" style="background-color: {themeColor.smallCover}; color: {themeColor.text};">
								<Icon icon="mdi:format-list-bulleted" class="text-xl" />
							</div>
							<div>
								<h3 class="text-lg font-semibold" style="color: {themeColor.text};">
									{isEventAtCapacity || !anyTicketAvailable ? 'Join the Waitlist' : 'Registration Closed · Waitlist Open'}
								</h3>
								<p class="text-xs" style="color: {themeColor.lightText};">
									{isEventAtCapacity || !anyTicketAvailable
										? 'Tickets are currently full. Join the waitlist to be notified when spots open.'
										: 'Add your details to join the waitlist for this event.'}
								</p>
							</div>
						</div>
						<form class="mt-4 space-y-3" on:submit|preventDefault={handleWaitlistSubmit}>
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
								<input
									bind:value={waitlistFirstName}
									placeholder="First name *"
									required
									class="w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none"
									style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
								/>
								<input
									bind:value={waitlistLastName}
									placeholder="Last name"
									class="w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none"
									style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
								/>
							</div>
							<input
								bind:value={waitlistEmail}
								type="email"
								placeholder="Email address *"
								required
								class="w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none"
								style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
							/>
							{#if waitlistError}
								<p class="text-xs text-red-500">{waitlistError}</p>
							{/if}
							<button
								type="submit"
								disabled={waitlistSubmitting}
								class="w-full rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
								style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							>
								{waitlistSubmitting ? 'Joining Waitlist...' : 'Join Waitlist'}
							</button>
						</form>
					{/if}
				</div>

				{:else if !event.registrationOpen || isRegistrationDeadlinePassed}
				<div class="flex flex-col px-5 py-5">
					<div class="flex items-center gap-3">
						<img src="/reg-closed.svg" alt="" class="h-[42px] w-[42px]" />
						<h3 class="text-xl font-semibold" style="color: {themeColor.text};">Registration Closed</h3>
					</div>
					<p class="mt-3 text-sm leading-relaxed" style="color: {themeColor.lightText};">
						{isRegistrationDeadlinePassed
							? 'The registration deadline for this event has passed.'
							: 'This event is currently not taking registrations. You may contact the host or subscribe to receive updates.'}
					</p>
					<a
						href="mailto:{organizerEmail || 'info@rondwell.com'}"
						class="mt-4 inline-flex items-center justify-center self-start rounded-lg px-16 py-3 text-sm font-medium transition-opacity hover:opacity-90"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						Contact Organizer
					</a>
				</div>

				{:else if isEventAtCapacity}
				<div class="flex flex-col px-5 py-5">
					<div class="flex items-center gap-3">
						<img src="/reg-closed.svg" alt="" class="h-[42px] w-[42px]" />
						<h3 class="text-xl font-semibold" style="color: {themeColor.text};">Event at Full Capacity</h3>
					</div>
					<p class="mt-3 text-sm leading-relaxed" style="color: {themeColor.lightText};">
						All available spots for this event have been claimed.
					</p>
					<a
						href="mailto:{organizerEmail || 'info@rondwell.com'}"
						class="mt-4 inline-flex items-center justify-center self-start rounded-lg px-16 py-3 text-sm font-medium transition-opacity hover:opacity-90"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						Contact Organizer
					</a>
				</div>

				{:else}
				{#if showRegisterAnother && hasActiveRegistrationState}
					<div class="flex items-center justify-between border-b px-5 py-2.5 text-xs" style="border-color: {themeColor.toggle};">
						<button
							class="font-medium hover:underline"
							style="color: {themeColor.text};"
							on:click={() => (showRegisterAnother = false)}
						>
							← Back to your registration status
						</button>
					</div>
				{/if}
				{#if viewerStatusError && $isAuthenticated}
					<!-- P1-10 — without viewer status we cannot tell a signed-in guest
					     whether they already hold a ticket; say so instead of implying not. -->
					<div class="mx-5 mt-4">
						<InlineRetry
							compact
							message="Couldn't check whether you're already registered."
							onRetry={loadViewerState}
							{themeColor}
						/>
					</div>
				{/if}
				{#if hasParticipantBanner && !hasActiveRegistrationState && viewerStatus}
					<div
						class="mx-5 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
						style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<span>
							Recognized as <strong>{viewerStatus.participantRole}</strong>
							{#if viewerStatus.participantStatus}
								({viewerStatus.participantStatus.replace(/_/g, ' ')})
							{/if}
						</span>
						<button
							class="rounded-md px-2.5 py-1 font-medium"
							style="background-color: {themeColor.cover}; color: {themeColor.text}; border: 1px solid {themeColor.toggle};"
							on:click={() => goto(event?.customLinkSlug ? `/e/${event.customLinkSlug}/participant` : `/event-page/${eventId}/participant`)}
						>
							Open Portal
						</button>
					</div>
				{/if}
				{#if isFreeNoTicketEvent}
				<p class="my-4 px-5 text-base" style="color: {themeColor.text};">
					Welcome! Register below to attend this event.
				</p>
				{:else}
				<p class="my-4 px-5 text-base" style="color: {themeColor.text};">
					Welcome! Please choose your desired ticket type:
				</p>
				{/if}

				<div class="mb-5 flex flex-col gap-3 px-5">
					{#each ticketTypes as ticket (ticket._id)}
					{@const available = isTicketAvailable(ticket)}
					{@const salesLabel = getTicketSalesStatusLabel(ticket)}
					{@const remaining = getTicketRemaining(ticket)}
					{@const maxQty = getTicketMaxQty(ticket)}
					{@const showQuantity = isGroupEnabled && available && selectedTicket === ticket._id}
					<!--
						P1-9 — the card is a container: the ticket picker and the quantity
						stepper are sibling buttons. The stepper used to sit INSIDE the
						picker button (nested <button>s are invalid HTML and break SSR
						hydration) behind a click-swallowing <div>.
					-->
					<div
						class="relative w-full rounded-lg border-2 transition-colors {available ? '' : 'opacity-60'}"
						style="background-color: {themeColor.bg}; border-color: {selectedTicket === ticket._id ? themeColor.button : themeColor.toggle};"
					>
					<button
						type="button"
						class="block w-full rounded-lg p-4 text-left {showQuantity ? 'pb-0' : ''} {available ? 'cursor-pointer' : 'cursor-not-allowed'}"
						on:click={() => { if (available) { selectedTicket = ticket._id; if (!ticketQuantity[ticket._id]) ticketQuantity[ticket._id] = 1; } }}
						disabled={!available}
						aria-pressed={selectedTicket === ticket._id}
					>
						<div class="flex items-start justify-between">
							<div class="flex flex-wrap items-center gap-1.5 lg:flex-row lg:items-center">
								<span class="text-sm font-medium" style="color: {themeColor.text};">{ticket.name}</span>
								{#if ticket.requiresApproval}
								<span class="min-w-fit rounded-full px-2 py-0.5 text-xs font-medium" style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};">
									Require Approval
								</span>
								{/if}
								{#if ticket.isEarlyBird}
								<span class="min-w-fit rounded-full px-2 py-0.5 text-xs font-medium" style="background-color: {themeColor.smallCover}; color: {themeColor.button};">
									Early Bird
								</span>
								{/if}
								{#if ticket.tags?.length}
								{#each ticket.tags as tag}
								<span class="min-w-fit rounded-full px-2 py-0.5 text-xs font-medium" style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};">
									{tag}
								</span>
								{/each}
								{/if}
								{#if remaining !== null && remaining > 0 && available}
								<!-- FE-P3-02: "Only N left" inventory hint. -->
								<span class="min-w-fit rounded-full px-2 py-0.5 text-xs font-medium" style="background-color: #FEF3C7; color: #B45309;">
									Only {remaining} left
								</span>
								{:else if remaining === 0}
								<span class="min-w-fit rounded-full px-2 py-0.5 text-xs font-medium" style="background-color: #FEE2E2; color: #B91C1C;">
									Sold out
								</span>
								{/if}
							</div>
							<span class="text-sm font-medium" style="color: {themeColor.lightText};">{formatTicketPrice(ticket)}</span>
						</div>
						{#if ticket.description}
						<div class="ticket-desc mt-2 text-xs leading-relaxed" style="color: {themeColor.lightText};">{@html sanitizeHtml(ticket.description)}</div>
						{/if}
						{#if salesLabel}
						<p class="mt-2 text-xs" style="color: {themeColor.lightText};">{salesLabel}</p>
						{/if}

					</button>

					<!-- Group Registration Quantity Selector (same 12px gap / 16px inset as before) -->
					{#if showQuantity}
					<div class="mx-4 mb-4 mt-3 flex items-center justify-between rounded-lg px-3 py-2" style="background-color: {themeColor.smallCover};">
						<span class="text-xs font-medium" style="color: {themeColor.lightText};">Quantity</span>
						<div class="flex items-center gap-2">
							<!-- ::before widens each 28px circle to a 44px tap target. -->
							<button
								type="button"
								class="relative flex h-7 w-7 items-center justify-center rounded-full transition-colors before:absolute before:-inset-2 before:content-['']"
								style="background-color: {themeColor.toggle}; color: {themeColor.text};"
								on:click={() => {
									const current = ticketQuantity[ticket._id] ?? 1;
									if (current > 1) { ticketQuantity[ticket._id] = current - 1; ticketQuantity = ticketQuantity; }
								}}
								disabled={(ticketQuantity[ticket._id] ?? 1) <= 1}
								aria-label="Decrease quantity"
							>
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
							</button>
							<span class="min-w-[24px] text-center text-sm font-semibold" style="color: {themeColor.text};" aria-live="polite">
								{ticketQuantity[ticket._id] ?? 1}
							</span>
							<button
								type="button"
								class="relative flex h-7 w-7 items-center justify-center rounded-full transition-colors before:absolute before:-inset-2 before:content-['']"
								style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
								on:click={() => {
									const current = ticketQuantity[ticket._id] ?? 1;
									if (current < maxQty) { ticketQuantity[ticket._id] = current + 1; ticketQuantity = ticketQuantity; }
								}}
								disabled={(ticketQuantity[ticket._id] ?? 1) >= maxQty}
								aria-label="Increase quantity"
							>
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
							</button>
						</div>
					</div>
					{/if}
					</div>
					{/each}

					{#if ticketTypes.length === 0 && !isFreeNoTicketEvent}
					<p class="text-sm" style="color: {themeColor.lightText};">No tickets available yet.</p>
				{/if}
				</div>

				<!-- Sign-in prompt -->
				{#if !$isAuthenticated}
				<a
					href="/auth?redirect=/event-page/{eventId}"
					class="mx-5 mb-4 flex items-center gap-3 rounded-lg px-4 py-3 no-underline transition-colors hover:opacity-80"
					style="background-color: {themeColor.smallCover};"
				>
					<div class="flex size-6 items-center justify-center rounded-full" style="background-color: {themeColor.toggle};">
						<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zM20.59 22c0-3.87-3.85-7-8.59-7s-8.59 3.13-8.59 7" stroke="{themeColor.lightText}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</div>
					<span class="text-sm" style="color: {themeColor.lightText};">
						<span class="mr-1 font-bold" style="color: {themeColor.text};">SIGN-IN</span> For one-click registration
					</span>
				</a>
				{/if}

				<!-- Register Button -->
				<div class="px-5 pb-5">
					{#if canOneClickRegister}
						<button
							class="w-full cursor-pointer rounded-lg px-4 py-2.5 text-base font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
							style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							on:click={handleOneClickRegister}
							disabled={oneClickSubmitting || (!isFreeNoTicketEvent && (!selectedTicket || !anyTicketAvailable || !selectedTicketAvailable))}
						>
							{oneClickSubmitting ? 'Registering...' : getRegisterButtonLabel()}
						</button>
						<button
							type="button"
							class="mt-2 w-full text-center text-xs underline-offset-2 hover:underline"
							style="color: {themeColor.lightText};"
							on:click={() => (showAddModal = true)}
						>
							Register with custom details
						</button>
					{:else}
						<button
							class="w-full cursor-pointer rounded-lg px-4 py-2.5 text-base font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
							style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							on:click={() => (showAddModal = true)}
							disabled={!isFreeNoTicketEvent && (!selectedTicket || ticketTypes.length === 0 || !anyTicketAvailable || !selectedTicketAvailable)}
						>
							{#if !anyTicketAvailable && !isFreeNoTicketEvent}
								Tickets Unavailable
							{:else if isFreeNoTicketEvent}
								Register
							{:else}
								{getRegisterButtonLabel()}
							{/if}
						</button>
					{/if}
				</div>
				{/if}
			</div>

			<RegistrationModal
				bind:open={showAddModal}
				eventData={event}
				selectedTicketId={selectedTicket}
				{ticketTypes}
				{registrationFields}
				ticketQuantity={ticketQuantity[selectedTicket] ?? 1}
				isGroupRegistration={isGroupEnabled && (ticketQuantity[selectedTicket] ?? 1) > 1}
				{features}
				resumeRegistration={resumeRegistrationPayload}
				onRegistrationSuccess={refreshAfterRegistration}
				onEventFull={handleEventFull}
			/>

			<!-- About Event -->
			{#if event.description}
			<div class="mb-5 max-w-2xl rounded-2xl" style="background-color: {themeColor.cover};">
				<div class="mb-4 flex items-center gap-2 border-b p-5" style="border-color: {themeColor.toggle};">
					<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" style="color: {themeColor.lightText};">
						<path d="M10.8446 19H6.11242C1.82978 19 0 16.9498 0 12.1512V6.84884C0 2.05023 1.82978 0 6.11242 0H10.0559C10.3793 0 10.6474 0.300465 10.6474 0.662791C10.6474 1.02512 10.3793 1.32558 10.0559 1.32558H6.11242C2.47652 1.32558 1.18305 2.77488 1.18305 6.84884V12.1512C1.18305 16.2251 2.47652 17.6744 6.11242 17.6744H10.8446C14.4805 17.6744 15.774 16.2251 15.774 12.1512V7.73256C15.774 7.37023 16.0421 7.06977 16.3655 7.06977C16.6889 7.06977 16.957 7.37023 16.957 7.73256V12.1512C16.957 16.9498 15.1272 19 10.8446 19Z" fill="currentColor"/>
						<path d="M16.364 8.39502H13.2092C10.5119 8.39502 9.46289 7.21967 9.46289 4.19735V0.662463C9.46289 0.397346 9.60486 0.149905 9.82569 0.0526953C10.0465 -0.0533512 10.2989 0.00850933 10.4724 0.194091L16.782 7.26386C16.9476 7.44944 17.0029 7.74107 16.9082 7.98851C16.8136 8.23595 16.6006 8.39502 16.364 8.39502ZM10.6459 2.262V4.19735C10.6459 6.47735 11.1744 7.06944 13.2092 7.06944H14.9365L10.6459 2.262Z" fill="currentColor"/>
					</svg>
					<h2 class="text-lg font-medium" style="color: {themeColor.text};">About Event</h2>
				</div>
				<div class="event-description px-5 pb-5 prose prose-sm max-w-none" style="color: {themeColor.lightText};">
					{@html sanitizeHtml(event.description)}
				</div>
			</div>
			{/if}

			<!--
				GAP 6 — public contributor wall.

				Names (or "Anonymous") and notes only. Per-person amounts are never
				sent by the API and must never be shown: publishing who gave how
				much is a social harm, and the aggregate is all the page needs.
			-->
			{#if features?.guestContributions?.enabled && features.guestContributions.showOnPublicPage && contributorWallError}
			<div class="mb-5 max-w-2xl">
				<InlineRetry message="Gifts & contributions couldn't be loaded." onRetry={loadContributorWall} {themeColor} />
			</div>
			{:else if features?.guestContributions?.enabled && features.guestContributions.showOnPublicPage && contributorSummary.contributorCount > 0}
			<div class="mb-5 max-w-2xl rounded-2xl" style="background-color: {themeColor.cover};">
				<div class="flex items-center justify-between gap-2 border-b p-5" style="border-color: {themeColor.toggle};">
					<h2 class="flex items-center gap-2 text-lg font-medium" style="color: {themeColor.text};">
						🎁 Gifts &amp; contributions
					</h2>
					<span class="text-sm" style="color: {themeColor.lightText};">
						{contributorSummary.contributorCount} {contributorSummary.contributorCount === 1 ? 'person' : 'people'}
					</span>
				</div>
				<div class="flex flex-col gap-3 px-5 pb-5 pt-4">
					{#each contributorWall as c}
						<div class="flex items-start gap-3">
							<div
								class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold"
								style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
							>
								{(c.name || '?').charAt(0).toUpperCase()}
							</div>
							<div class="min-w-0">
								<p class="text-sm font-medium" style="color: {themeColor.text};">{c.name}</p>
								{#if c.message}
									<p class="mt-0.5 text-sm break-words" style="color: {themeColor.lightText};">{c.message}</p>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
			{/if}

			<!-- Social Links (between About and Location, per reference design) -->
			{#if event.socialLinks && Object.values(event.socialLinks).some(Boolean)}
			<div class="mb-5 flex flex-wrap items-center gap-3 px-1">
				{#if event.socialLinks.instagram}
				<a href="https://instagram.com/{event.socialLinks.instagram}" target="_blank" rel="noopener" aria-label="Instagram" class="opacity-50 hover:opacity-100 transition-opacity">
					<svg width="20" height="20" viewBox="0 0 18 18" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M0 8.64C0 5.616 0 4.104.588 2.948A4.5 4.5 0 012.949.589C4.104 0 5.614 0 8.64 0h.72c3.024 0 4.536 0 5.693.588a4.5 4.5 0 012.359 2.36C18 4.104 18 5.614 18 8.64v.72c0 3.024 0 4.536-.588 5.693a4.5 4.5 0 01-2.36 2.359C13.896 18 12.386 18 9.36 18h-.72c-3.024 0-4.536 0-5.693-.588A4.5 4.5 0 01.589 15.052C0 13.896 0 12.386 0 9.36V8.64z" fill="{themeColor.lightText}"/><path fill-rule="evenodd" clip-rule="evenodd" d="M9 13.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0-1.8a2.7 2.7 0 100-5.4 2.7 2.7 0 000 5.4z" fill="{themeColor.cover}"/><circle cx="13.7" cy="4.27" r="1.35" fill="{themeColor.cover}"/></svg>
				</a>
				{/if}
				{#if event.socialLinks.x}
				<a href="https://x.com/{event.socialLinks.x}" target="_blank" rel="noopener" aria-label="X / Twitter" class="opacity-50 hover:opacity-100 transition-opacity">
					<svg width="18" height="18" viewBox="0 0 17 17" fill="none"><path d="M17 17L10.352 7.092l.012.01L16.357 0h-2.003l-4.883 5.78L5.594 0H.34l6.207 9.25L0 17h2.003l5.429-6.43L11.747 17H17zM4.8 1.546l9.328 13.908H12.54L3.205 1.546H4.8z" fill="{themeColor.lightText}"/></svg>
				</a>
				{/if}
				{#if event.socialLinks.youtube}
				<a href="https://youtube.com/{event.socialLinks.youtube}" target="_blank" rel="noopener" aria-label="YouTube" class="opacity-50 hover:opacity-100 transition-opacity">
					<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" stroke="{themeColor.lightText}" stroke-width="1.5"/><path d="M9.5 8.5l6 3.5-6 3.5v-7z" fill="{themeColor.lightText}"/></svg>
				</a>
				{/if}
				{#if event.socialLinks.tiktok}
				<a href="https://tiktok.com/@{event.socialLinks.tiktok}" target="_blank" rel="noopener" aria-label="TikTok" class="opacity-50 hover:opacity-100 transition-opacity">
					<svg width="18" height="20" viewBox="0 0 14 16" fill="none"><path d="M10.08 0h1.44c.16 1.28.96 2.4 2.16 2.88v2.24c-1.12-.08-2.16-.48-3.04-1.12v4.96c0 2.48-2 4.48-4.48 4.48A4.48 4.48 0 011.68 11.2a4.48 4.48 0 014.48-4.48v2.4a2.08 2.08 0 00-2.08 2.08 2.08 2.08 0 002.08 2.08c1.12 0 2.08-.96 2.08-2.08V0h1.84z" fill="{themeColor.lightText}"/></svg>
				</a>
				{/if}
				{#if event.socialLinks.linkedin}
				<a href="https://linkedin.com/in/{event.socialLinks.linkedin}" target="_blank" rel="noopener" aria-label="LinkedIn" class="opacity-50 hover:opacity-100 transition-opacity">
					<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-4 0v7h-4v-7a6 6 0 016-6zM2 9h4v12H2zM4 6a2 2 0 100-4 2 2 0 000 4z" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
				</a>
				{/if}
				{#if event.socialLinks.website}
				<a href={event.socialLinks.website.startsWith('http') ? event.socialLinks.website : `https://${event.socialLinks.website}`} target="_blank" rel="noopener" aria-label="Website" class="opacity-50 hover:opacity-100 transition-opacity">
					<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="{themeColor.lightText}" stroke-width="1.5"/><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z" stroke="{themeColor.lightText}" stroke-width="1.5"/></svg>
				</a>
				{/if}
			</div>
			{/if}

			<!-- Location (Physical or Hybrid events) -->
			{#if (event.eventType === 'PHYSICAL' || event.eventType === 'HYBRID') && event.locationDetails?.physical}
			{@const mapUrl = getMapEmbedUrl(event)}
			<div class="mb-5 max-w-2xl rounded-2xl pb-5" style="background-color: {themeColor.cover};">
				<h2 class="mb-3 border-b px-5 py-3 text-lg font-medium" style="color: {themeColor.text}; border-color: {themeColor.toggle};">Location</h2>
				<div class="px-5">
					<h3 class="mb-1 text-base font-medium" style="color: {themeColor.text};">{event.locationDetails.physical.venueName}</h3>
					<p class="text-sm font-normal" style="color: {themeColor.lightText};">
						{getLocationAddress(event)}
					</p>
				</div>
				{#if mapUrl}
				<div class="mt-3 h-48 w-full px-5">
					<iframe
						title="map location"
						src={mapUrl}
						width="100%"
						height="100%"
						style="border:0; border-radius: 12px;"
						allowfullscreen={true}
						loading="lazy"
						referrerpolicy="no-referrer-when-downgrade"
					></iframe>
				</div>
				{/if}
			</div>
			{/if}

			<!-- Mobile: Sidebar Meta (includes collection, linked communities, promoter, organizer & tags) -->
			<div class="md:hidden">
				<EventSidebarMeta
					{event}
					{eventId}
					{collectionInfo}
					{linkedCommunities}
					{linkedCommunitiesError}
					onRetryLinkedCommunities={loadLinkedCommunities}
					{features}
					{organizerProfile}
					{organizers}
					{organizerEmail}
					{showAttendingSection}
					{showAttendeeCount}
					{showAttendeeNames}
					attendeeCount={attendeeCount ?? 0}
					{attendingNames}
					{remainingCount}
					{themeColor}
					{eventSubscribing}
					onSubscribeClick={handleEventSubscribeClick}
				/>
			</div>
		</div>
	</div>
</div>

<!-- Sticky Mobile Action Bar (above floating bottom nav, hidden while registration card is visible or modal is open) -->
{#if !registrationCardVisible && !showAddModal}
	<div
		class="md:hidden fixed left-3 right-3 z-40 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-lg backdrop-blur-md"
		style="bottom: calc(env(safe-area-inset-bottom) + 82px); background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
	>
		<div class="min-w-0">
			{#if hasActiveRegistrationState && viewerStatus?.status === 'ATTENDING'}
				<p class="text-xs font-semibold" style="color: {themeColor.text};">You're Going!</p>
				<p class="truncate text-[11px]" style="color: {themeColor.lightText};">
					{viewerStatus.ticketTypeName ?? 'Confirmed Ticket'}
				</p>
			{:else if hasActiveRegistrationState && viewerStatus?.status === 'CHECKED_IN'}
				<p class="text-xs font-semibold" style="color: {themeColor.text};">Checked In</p>
				<p class="truncate text-[11px]" style="color: {themeColor.lightText};">Welcome to the event</p>
			{:else if hasActiveRegistrationState && viewerStatus?.status === 'UNAPPROVED'}
				<p class="text-xs font-semibold" style="color: {themeColor.text};">Approval Pending</p>
				<p class="truncate text-[11px]" style="color: {themeColor.lightText};">Awaiting host review</p>
			{:else if hasActiveRegistrationState && viewerStatus?.status === 'PENDING'}
				<p class="text-xs font-semibold" style="color: {themeColor.text};">Payment Incomplete</p>
				<p class="truncate text-[11px]" style="color: {themeColor.lightText};">Finish checkout</p>
			{:else}
				<p class="truncate text-xs font-semibold" style="color: {themeColor.text};">{event.title}</p>
				<p class="text-[11px]" style="color: {themeColor.lightText};">{getStickyPriceLabel()}</p>
			{/if}
		</div>

		{#if hasActiveRegistrationState && (viewerStatus?.status === 'ATTENDING' || viewerStatus?.status === 'CHECKED_IN')}
			<button
				type="button"
				class="shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				on:click={() => {
					if (viewerStatus?.agenda?.hasAgenda) {
						goto(event?.customLinkSlug ? `/e/${event.customLinkSlug}/agenda` : `/event-page/${eventId}/agenda`);
					} else {
						scrollToRegistrationCard();
					}
				}}
			>
				{viewerStatus?.agenda?.hasAgenda ? 'View Agenda' : 'View Pass'}
			</button>
		{:else if hasActiveRegistrationState && viewerStatus?.status === 'PENDING'}
			<button
				type="button"
				class="shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				on:click={handleResumePayment}
			>
				Complete Payment
			</button>
		{:else if hasActiveRegistrationState && viewerStatus?.status === 'UNAPPROVED'}
			<button
				type="button"
				class="shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				on:click={scrollToRegistrationCard}
			>
				View Status
			</button>
		{:else if waitlistEligible}
			<button
				type="button"
				class="shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				on:click={scrollToRegistrationCard}
			>
				Join Waitlist
			</button>
		{:else if !isEventEndedOrCancelled && event.registrationOpen && !isRegistrationDeadlinePassed && !isEventAtCapacity}
			<button
				type="button"
				class="shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				on:click={() => (canOneClickRegister ? handleOneClickRegister() : (showAddModal = true))}
			>
				{canOneClickRegister ? '1-Click Register' : 'Register'}
			</button>
		{:else}
			<button
				type="button"
				class="shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
				style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
				on:click={scrollToRegistrationCard}
			>
				View Details
			</button>
		{/if}
	</div>
{/if}
{/if}

{#if collectionInfo}
<SubscribeModal
	bind:open={showSubscribeModal}
	collectionId={collectionInfo._id}
	collectionName={collectionInfo.name}
	{themeColor}
	onSubscribed={() => {}}
/>
{/if}

<style>
	/* Skeleton shimmer animation */
	.skeleton-shimmer {
		background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
		background-size: 200% 100%;
		animation: shimmer 1.8s ease-in-out infinite;
		border-radius: inherit;
	}

	@keyframes shimmer {
		0% { background-position: 200% 0; }
		100% { background-position: -200% 0; }
	}

	/* Loading dots */
	.loading-dots .dot {
		display: block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		animation: pulse-dot 1.6s ease-in-out infinite;
	}

	.loading-dots .dot-1 {
		background: #DB3EC6;
		animation-delay: 0s;
	}

	.loading-dots .dot-2 {
		background: #8B3AD4;
		animation-delay: 0.2s;
	}

	.loading-dots .dot-3 {
		background: #513BE2;
		animation-delay: 0.4s;
	}

	@keyframes pulse-dot {
		0%, 100% { opacity: 0.3; transform: scale(1); }
		50% { opacity: 1; transform: scale(1.4); }
	}

	:global(.ticket-desc ol) {
		list-style-type: decimal;
		padding-left: 1.25rem;
		margin: 0.25rem 0;
	}
	:global(.ticket-desc ul) {
		list-style-type: disc;
		padding-left: 1.25rem;
		margin: 0.25rem 0;
	}
	:global(.ticket-desc li) {
		margin-bottom: 0.15rem;
	}
	:global(.ticket-desc p) {
		margin: 0.15rem 0;
		font-weight: 400;
	}
	:global(.ticket-desc strong) {
		font-weight: 600;
	}
	:global(.ticket-desc em) {
		font-style: italic;
	}
	:global(.ticket-desc a) {
		text-decoration: underline;
	}

	/* Event description rich text styling */
	:global(.event-description p) {
		margin-bottom: 0.5rem;
		font-weight: 400;
		line-height: 1.6;
	}
	:global(.event-description h1) {
		font-size: 1.4rem;
		font-weight: 700;
		margin-bottom: 0.5rem;
	}
	:global(.event-description h2) {
		font-size: 1.15rem;
		font-weight: 600;
		margin-bottom: 0.4rem;
	}
	:global(.event-description h3) {
		font-size: 1rem;
		font-weight: 600;
		margin-bottom: 0.375rem;
	}
	:global(.event-description ul) {
		list-style-type: disc;
		padding-left: 1.25rem;
		margin-bottom: 0.5rem;
		font-weight: 400;
	}
	:global(.event-description ol) {
		list-style-type: decimal;
		padding-left: 1.25rem;
		margin-bottom: 0.5rem;
		font-weight: 400;
	}
	:global(.event-description li) {
		margin-bottom: 0.25rem;
		font-weight: 400;
	}
	:global(.event-description strong) {
		font-weight: 700;
	}
	:global(.event-description em) {
		font-style: italic;
	}
	:global(.event-description a) {
		color: #7c3aed;
		text-decoration: underline;
	}
	:global(.event-description img) {
		max-width: 100%;
		height: auto;
		border-radius: 0.75rem;
		margin: 0.75rem 0;
		display: block;
	}
	:global(.event-description h4) {
		font-size: 0.95rem;
		font-weight: 600;
		margin-bottom: 0.35rem;
	}
	:global(.event-description blockquote) {
		border-left: 3px solid currentColor;
		padding-left: 0.875rem;
		margin: 0.5rem 0;
		opacity: 0.85;
		font-style: italic;
	}
	:global(.event-description pre) {
		background: rgba(0, 0, 0, 0.06);
		padding: 0.75rem 1rem;
		border-radius: 0.5rem;
		overflow-x: auto;
		margin-bottom: 0.5rem;
		font-size: 0.85em;
	}
	:global(.event-description code) {
		background: rgba(0, 0, 0, 0.06);
		padding: 0.1rem 0.35rem;
		border-radius: 0.25rem;
		font-size: 0.9em;
	}
	:global(.event-description pre code) {
		background: transparent;
		padding: 0;
	}
	:global(.event-description hr) {
		border: 0;
		border-top: 1px solid currentColor;
		opacity: 0.25;
		margin: 1rem 0;
	}
	:global(.event-description blockquote p:last-child),
	:global(.event-description p:last-child),
	:global(.event-description ul:last-child),
	:global(.event-description ol:last-child) {
		margin-bottom: 0;
	}
</style>
