<!-- src/routes/event/more/+page.svelte -->
<script lang="ts">
	import { page } from '$app/stores';
	import { getEventCache } from '$lib/stores/eventCache.store';
	import { toast } from '$lib/stores/toast.store';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { koboToMajor, majorToKobo } from '$lib/utils/money';
	import Icon from '@iconify/svelte';
	import Nav from '../../../../components/Nav.svelte';
	import CancelEventModal from './components/CancelEventModal.svelte';
	import CloneEventModal from './components/CloneEventModal.svelte';
	import DeleteEventModal from './components/DeleteEventModal.svelte';
	import TransferEventModal from './components/TransferEventModal.svelte';
	import EventDeveloperStudio from './components/EventDeveloperStudio.svelte';

	$: eventId = $page.params.id;

	// Use cached event data
	$: ({ event: eventStore, collections: collectionsStore, loading: loadingStore, error: errorStore } = getEventCache(eventId!));
	$: rawEvent = $eventStore;
	$: cachedCollections = $collectionsStore;
	$: loading = $loadingStore;
	$: error = $errorStore;

	$: collectionName = cachedCollections.find(
		(c: any) => c._id === rawEvent?.collectionId || c.id === rawEvent?.collectionId
	)?.name ?? 'My Collection';

	$: eventData = rawEvent ? (() => {
		const eid = rawEvent._id ?? rawEvent.id;
		return {
			id: eid,
			title: rawEvent.title ?? 'Untitled Event',
			collection: collectionName,
			collectionId: rawEvent.collectionId ?? '',
			publicUrl: rawEvent.customLinkSlug ?? '',
			// csp-ignore-next-line — checkout embed snippet the organizer pastes on
			// THEIR site; this app never loads embed.rondwell.com itself.
						embedCode: `\n<a\n  href="https://rondwell.com/event/${eid}"\n  class="rondwell-checkout--button"\n  data-rondwell-action="checkout"\n  data-rondwell-event-id="${eid}"\n>\n  Register for Event\n</a>\n\n<script id="rondwell-checkout" src="https://embed.rondwell.com/checkout-button.js"><\/script>\n`
		};
	})() : null;
	let activeTab = 'event-settings';

	const tabs = [
		{
			id: 'event-settings',
			label: 'Event Settings',
			icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12.4993 18.9557H7.49935C2.97435 18.9557 1.04102 17.0224 1.04102 12.4974V7.4974C1.04102 2.9724 2.97435 1.03906 7.49935 1.03906H12.4993C17.0243 1.03906 18.9577 2.9724 18.9577 7.4974V12.4974C18.9577 17.0224 17.0243 18.9557 12.4993 18.9557ZM7.49935 2.28906C3.65768 2.28906 2.29102 3.65573 2.29102 7.4974V12.4974C2.29102 16.3391 3.65768 17.7057 7.49935 17.7057H12.4993C16.341 17.7057 17.7077 16.3391 17.7077 12.4974V7.4974C17.7077 3.65573 16.341 2.28906 12.4993 2.28906H7.49935Z" fill="currentColor"/><path d="M12.9824 16.0391C12.6408 16.0391 12.3574 15.7557 12.3574 15.4141V12.1641C12.3574 11.8224 12.6408 11.5391 12.9824 11.5391C13.3241 11.5391 13.6074 11.8224 13.6074 12.1641V15.4141C13.6074 15.7557 13.3241 16.0391 12.9824 16.0391Z" fill="currentColor"/><path d="M12.9824 6.83594C12.6408 6.83594 12.3574 6.5526 12.3574 6.21094V4.58594C12.3574 4.24427 12.6408 3.96094 12.9824 3.96094C13.3241 3.96094 13.6074 4.24427 13.6074 4.58594V6.21094C13.6074 6.5526 13.3241 6.83594 12.9824 6.83594Z" fill="currentColor"/><path d="M12.9831 11.1693C11.4414 11.1693 10.1914 9.91927 10.1914 8.3776C10.1914 6.83594 11.4414 5.58594 12.9831 5.58594C14.5247 5.58594 15.7747 6.83594 15.7747 8.3776C15.7747 9.91927 14.5164 11.1693 12.9831 11.1693Z" fill="currentColor"/><path d="M7.01758 16.0391C6.67591 16.0391 6.39258 15.7557 6.39258 15.4141V13.7891C6.39258 13.4474 6.67591 13.1641 7.01758 13.1641C7.35924 13.1641 7.64258 13.4474 7.64258 13.7891V15.4141C7.64258 15.7557 7.36758 16.0391 7.01758 16.0391Z" fill="currentColor"/><path d="M7.01758 8.46094C6.67591 8.46094 6.39258 8.1776 6.39258 7.83594V4.58594C6.39258 4.24427 6.67591 3.96094 7.01758 3.96094C7.35924 3.96094 7.64258 4.24427 7.64258 4.58594V7.83594C7.64258 8.1776 7.36758 8.46094 7.01758 8.46094Z" fill="currentColor"/><path d="M7.01628 14.4193C5.47461 14.4193 4.22461 13.1693 4.22461 11.6276C4.22461 10.0859 5.47461 8.83594 7.01628 8.83594C8.55794 8.83594 9.80794 10.0859 9.80794 11.6276C9.80794 13.1693 8.55794 14.4193 7.01628 14.4193Z" fill="currentColor"/></svg>`
		},
		{
			id: 'event-page',
			label: 'Event Page',
			icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M2.5 6.667h15M6.667 2.5v3.333M2.5 5.833v8.334c0 2.5 1.25 3.333 3.75 3.333h7.5c2.5 0 3.75-.833 3.75-3.333V5.833c0-2.5-1.25-3.333-3.75-3.333h-7.5c-2.5 0-3.75.833-3.75 3.333z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.667 11.25h6.666M6.667 14.167h4.166" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`
		},
		{
			id: 'developer-tools',
			label: 'Developer Tools',
			icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.66667 7.5L3.33333 10L6.66667 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.3333 7.5L16.6667 10L13.3333 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.6667 5L8.33333 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`
		}
	];

	const embedAs = [
		{
			name: 'Embed as Button',
			svg: `<svg width="27" height="30" viewBox="0 0 27 30" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect width="25.4735" height="16.4828" rx="3.7461" fill="#F31A7C"/>
                <path d="M7.57626 12.4795C7.17085 11.2996 8.30046 10.17 9.4803 10.5754L19.6875 14.0827C20.7353 14.4428 21.0435 15.776 20.2601 16.5594L13.5602 23.2593C12.7768 24.0427 11.4436 23.7345 11.0836 22.6867L7.57626 12.4795Z" fill="url(#paint0_linear_3940_40212)"/>
                <rect x="14.9871" y="20.1016" width="2.99688" height="7.63574" rx="1.49844" transform="rotate(-45 14.9871 20.1016)" fill="#F31A7C"/>
                <defs>
                <linearGradient id="paint0_linear_3940_40212" x1="12.7395" y1="7.1224" x2="13.1141" y2="23.9798" gradientUnits="userSpaceOnUse">
                <stop offset="0.42" stop-color="white"/>
                <stop offset="0.455" stop-color="#F31A7C"/>
                </linearGradient>
                </defs>
                </svg>`
		},
		{
			name: 'Embed Event Page',
			svg: `<svg width="21" height="26" viewBox="0 0 21 26" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect width="20.9781" height="25.4735" rx="3.7461" fill="#F21A7C"/>
                <path d="M2.9978 5.9961C2.9978 3.92719 4.67499 2.25 6.7439 2.25H14.2361C16.305 2.25 17.9822 3.92718 17.9822 5.9961V10.4914H2.9978V5.9961Z" fill="#FBDEEC"/>
                <rect x="3.74707" y="14.2344" width="5.24454" height="2.24766" rx="1.12383" fill="#FBDEEC"/>
                <rect x="3.74707" y="18.7344" width="8.99063" height="2.24766" rx="1.12383" fill="#FBDEEC"/>
                </svg>`
		}
	];

	$: selectedEmbed = embedAs[0].name;

	function escapeHtml(str: any) {
		return str
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#039;');
	}

	const copyToClipboard = (text: string) => {
		navigator.clipboard
			.writeText(text)
			.then(() => {
				console.log('Copied to clipboard');
			})
			.catch((err) => {
				console.error('Failed to copy: ', err);
			});
	};

	// ── Per-event seed reset ──────────────────────────────────────────────
	// `events/[id]/+layout.svelte` renders a bare `<slot />` with no `{#key}`
	// remount, so navigating from one event's settings to another's keeps THIS
	// component instance alive. Every "seeded once" flag has to be cleared
	// together: a flag left `true` holds the previous event's values in the
	// form, and the next Save writes them onto the event now in the URL.
	//
	// This block sits ABOVE every seed block on purpose. Reactive statements run
	// in source order, and one that has already run in the current pass does not
	// re-run inside the same pass — so a flag cleared below its own seed block
	// would not be picked up until the next time the event document changed.
	let lastSeededEventId: string | null = null;
	let policySeeded = false;
	let pageSettingsSeeded = false;
	let celebrationSeeded = false;

	$: if ((eventId ?? null) !== lastSeededEventId) {
		lastSeededEventId = eventId ?? null;
		policySeeded = false;
		pageSettingsSeeded = false;
		celebrationSeeded = false;
		// The slug editor carries its own availability verdict. Leaving an
		// "available" status behind would arm Update with the previous event's
		// slug on this event.
		slugLoaded = false;
		slugStatus = 'idle';
		slugMessage = '';
	}

	// ── Custom event link (slug) editor ──────────────────────────────────
	let urlUpdating = false;
	let slugInput = '';
	let slugLoaded = false;
	let slugStatus: 'idle' | 'current' | 'checking' | 'available' | 'taken' | 'invalid' = 'idle';
	let slugMessage = '';
	let slugCheckTimer: ReturnType<typeof setTimeout>;

	// Seed the input once the event has loaded.
	$: if (rawEvent && !slugLoaded) {
		slugInput = rawEvent.customLinkSlug ?? '';
		slugLoaded = true;
	}

	// Client-side mirror of the server normalizer (lowercase, [a-z0-9-] only).
	function normalizeSlugClient(raw: string): string {
		let s = (raw || '').trim().toLowerCase().replace(/^https?:\/\//, '');
		if (s.includes('/')) s = s.split('/').filter(Boolean).pop() ?? '';
		return s
			.replace(/[\s_]+/g, '-')
			.replace(/[^a-z0-9-]/g, '')
			.replace(/-+/g, '-')
			.replace(/^-+|-+$/g, '');
	}

	$: currentSlug = rawEvent?.customLinkSlug ?? '';
	$: normalizedSlug = normalizeSlugClient(slugInput);
	$: canUpdateSlug =
		!urlUpdating &&
		slugStatus === 'available' &&
		normalizedSlug.length >= 3 &&
		normalizedSlug !== currentSlug;

	async function runSlugCheck(value: string) {
		const normalized = normalizeSlugClient(value);
		if (normalized === currentSlug) {
			slugStatus = 'current';
			slugMessage = 'This is your current link.';
			return;
		}
		if (normalized.length < 3) {
			slugStatus = 'invalid';
			slugMessage = 'Link must be at least 3 characters.';
			return;
		}
		slugStatus = 'checking';
		slugMessage = 'Checking availability…';
		const { checkEventSlugAvailability } = await import('$lib/services/event.services');
		const r = await checkEventSlugAvailability(normalized, eventId!);
		// Ignore stale responses if the user kept typing.
		if (normalizeSlugClient(slugInput) !== normalized) return;
		if (!r.valid) {
			slugStatus = 'invalid';
			slugMessage = r.error || 'That link isn’t valid.';
		} else if (r.available) {
			slugStatus = 'available';
			slugMessage = 'Available.';
		} else {
			slugStatus = 'taken';
			slugMessage = r.error || 'That link is already taken.';
		}
	}

	function onSlugInput() {
		clearTimeout(slugCheckTimer);
		slugCheckTimer = setTimeout(() => runSlugCheck(slugInput), 400);
	}

	const copyPublicUrl = () => {
		const s = normalizedSlug || currentSlug;
		if (!s) return;
		navigator.clipboard.writeText(`https://rondwell.com/e/${s}`);
		toast.success('Event URL copied!');
	};

	const updatePublicUrl = async () => {
		if (!rawEvent || !canUpdateSlug) return;
		urlUpdating = true;
		try {
			const { updateEvent } = await import('$lib/services/event.services');
			const updated = await updateEvent(eventId!, { customLinkSlug: normalizedSlug } as any);
			slugInput = updated?.customLinkSlug ?? normalizedSlug;
			slugStatus = 'current';
			slugMessage = 'This is your current link.';
			toast.success('Event link updated. Old links redirect here automatically.');
		} catch (e: any) {
			toast.error(cleanErrorMessage(e.message || 'Failed to update link'));
		} finally {
			urlUpdating = false;
		}
	};

	const cloneEvent = () => {
		showCloneModal = true;
	};

	const transferEvent = () => {
		showTransferModal = true;
	};

	const cancelEvent = () => {
		showCancelModal = true;
	};

	let showCloneModal = false;
	let showTransferModal = false;
	let showCancelModal = false;
	let showDeleteModal = false;

	// FE-P2-01-C / FE-P2-03-C — refund policy + vendor escrow window editors.
	type RefundPolicyWindow = 'BEFORE_START' | 'WITHIN_X_HOURS_AFTER' | 'NEVER';
	let refundPolicyWindow: RefundPolicyWindow = 'WITHIN_X_HOURS_AFTER';
	let refundPolicyHoursAfter: number = 24;
	let vendorEscrowDays: number = 7;
	// FE-P3-08 (NEW-10.3) — ticket transfer / resale guardrails.
	let allowResale: boolean = false;
	let resalePlatformFeePercent: number = 1000; // basis points (10%)
	let transferCutoffHoursBeforeStart: number = 6;
	let policySaving = false;
	let policySaved = '';
	let policyError = '';

	// One button writes all five policies together, so each one has to come back
	// from the server or the next save destroys it. The serializer returns all
	// five now; every branch below assigns unconditionally (falling back to the
	// platform default, not to whatever is in the form) so a field the server
	// omits can never inherit the previous event's value.
	$: if (rawEvent && !policySeeded) {
		const rp = rawEvent.refundPolicy;
		refundPolicyWindow = rp?.window ?? 'WITHIN_X_HOURS_AFTER';
		refundPolicyHoursAfter = typeof rp?.hoursAfter === 'number' ? rp.hoursAfter : 24;
		vendorEscrowDays = typeof rawEvent.vendorEscrowDays === 'number' ? rawEvent.vendorEscrowDays : 7;
		allowResale = rawEvent.allowResale === true;
		resalePlatformFeePercent =
			typeof rawEvent.resalePlatformFeePercent === 'number' ? rawEvent.resalePlatformFeePercent : 1000;
		transferCutoffHoursBeforeStart =
			typeof rawEvent.transferCutoffHoursBeforeStart === 'number'
				? rawEvent.transferCutoffHoursBeforeStart
				: 6;
		policySeeded = true;
	}

	async function savePolicies() {
		policySaving = true;
		policySaved = '';
		policyError = '';
		try {
			const { updateEvent } = await import('$lib/services/event.services');
			await updateEvent(eventId!, {
				refundPolicy: {
					window: refundPolicyWindow,
					hoursAfter: refundPolicyWindow === 'WITHIN_X_HOURS_AFTER' ? Math.max(1, Math.min(168, refundPolicyHoursAfter)) : 0,
				},
				vendorEscrowDays: Math.max(1, Math.min(14, vendorEscrowDays)),
				// FE-P3-08 — clamp resale fee to 0..50% (5000 bps), cutoff to 0..168h.
				allowResale,
				resalePlatformFeePercent: Math.max(0, Math.min(5000, Math.round(resalePlatformFeePercent))),
				transferCutoffHoursBeforeStart: Math.max(0, Math.min(168, Math.round(transferCutoffHoursBeforeStart))),
			} as any);
			// `updateEvent` primes the cache from the PUT response; re-seed so the
			// form shows what the server actually stored.
			policySeeded = false;
			policySaved = 'Saved.';
			toast.success('Policies updated.');
		} catch (e: any) {
			policyError = cleanErrorMessage(e.message || 'Failed to save policies');
			toast.error(policyError);
		} finally {
			policySaving = false;
		}
	}

	// ── Event Page display settings (attendee privacy) ─────────────────────
	// Privacy-first: names are OFF by default. Count and co-organizers ON.
	let showAttendeeCount = true;
	let showAttendeeNames = false;
	let showCoOrganizers = true;
	let pageSettingsSaving = false;

	$: if (rawEvent && !pageSettingsSeeded) {
		const psd = rawEvent.pageSettings ?? {};
		showAttendeeCount = psd.showAttendeeCount !== false;
		showAttendeeNames = psd.showAttendeeNames === true;
		showCoOrganizers = psd.showCoOrganizers !== false;
		pageSettingsSeeded = true;
	}

	async function savePageSettings() {
		pageSettingsSaving = true;
		try {
			const { updateEvent } = await import('$lib/services/event.services');
			// `pageSettings.showAttendeeNames` is the only field with read-side
			// gates. The old top-level `publicAttendeeListEnabled` mirror has zero
			// readers in any service, so writing it only created a second,
			// disagreeing source of truth for one privacy decision.
			await updateEvent(eventId!, {
				pageSettings: { showAttendeeCount, showAttendeeNames, showCoOrganizers },
			} as any);
			toast.success('Event page settings saved.');
			void trackUserAction('event_updated', { delayMs: 2000 });
		} catch (e: any) {
			toast.error(cleanErrorMessage(e.message || 'Failed to save event page settings'));
		} finally {
			pageSettingsSaving = false;
		}
	}

	// ── Celebration layer ─────────────────────────────────────────────────
	// One named sub-document per feature (the convention the event model
	// already uses). Seeded ONCE from the cached event so a save-then-rerender
	// doesn't clobber unsaved edits; every bound value is re-clamped
	// server-side, so these clamps are UX, not the security boundary.
	let ageEnabled = false;
	let ageMinimum = 18;
	let ageVerification: 'SELF_DECLARED' | 'ID_REQUIRED' = 'SELF_DECLARED';

	let giftRegistryEnabled = false;
	let giftRegistryPublic = true;

	let memoriesEnabled = false;
	let memoriesVisibility: 'ATTENDEES_ONLY' | 'PUBLIC' = 'ATTENDEES_ONLY';
	let memoriesRequireApproval = false;
	let memoriesAllowedFrom: 'ANY_TIME' | 'AFTER_CHECKIN' | 'AFTER_EVENT_START' = 'AFTER_EVENT_START';
	let memoriesMaxUploads = 20;
	let memoriesAllowDownload = true;
	/** `datetime-local` string. Blank means "leave the stored date alone". */
	let memoriesClosesAt = '';

	let budgetEnabled = false;
	let budgetCurrency: 'NGN' | 'USD' = 'NGN';
	let budgetGuestCount: number | null = null;
	/** Major units in the UI, integer kobo on the wire — the platform contract. */
	let budgetEstimateMajor: number | null = null;

	let promoterEnabled = false;
	let promoterCommissionPercent = 10; // shown as %, stored as basis points
	let promoterAutoApprove = false;
	let promoterTerms = '';
	/** Blank = unlimited. The server keeps a positive integer and nothing else. */
	let promoterMaxPromoters: number | null = null;

	let communityEnabled = false;

	// All three waitlist flags live here, not just the master: the companions
	// have no other editor in the product, and auto-promotion cannot fire while
	// `autoPromoteWaitlist` stays false.
	let waitlistEnabled = false;
	let autoPromoteWaitlist = false;
	let allowWaitlistAfterRegistrationCloses = false;

	let celebrationSaving = false;

	/**
	 * `Date` → the `YYYY-MM-DDTHH:mm` a `datetime-local` input wants, in the
	 * reader's own timezone. Going through `toISOString()` instead would show a
	 * UTC wall-clock, which is the wrong time for everyone outside UTC.
	 */
	function toLocalInput(value: string | Date | null | undefined): string {
		if (!value) return '';
		const d = new Date(value);
		if (Number.isNaN(d.getTime())) return '';
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	/** The reverse: a local wall-clock back to an absolute instant for the API. */
	function localInputToIso(value: string): string | null {
		if (!value) return null;
		const d = new Date(value);
		return Number.isNaN(d.getTime()) ? null : d.toISOString();
	}

	/** Mirror of the server's own default so the date is visible before first save. */
	function defaultMemoriesClose(endDateTime: string | Date | null | undefined): Date | null {
		if (!endDateTime) return null;
		const end = new Date(endDateTime);
		if (Number.isNaN(end.getTime())) return null;
		return new Date(end.getTime() + 30 * 24 * 60 * 60 * 1000);
	}

	$: if (rawEvent && !celebrationSeeded) {
		const ar = rawEvent.ageRestriction ?? {};
		ageEnabled = ar.enabled === true;
		ageMinimum = ar.minimumAge ?? 18;
		ageVerification = ar.verificationMethod === 'ID_REQUIRED' ? 'ID_REQUIRED' : 'SELF_DECLARED';

		const gr = rawEvent.giftRegistry ?? {};
		giftRegistryEnabled = gr.enabled === true;
		giftRegistryPublic = gr.showOnPublicPage !== false;

		const mem = rawEvent.memories ?? {};
		memoriesEnabled = mem.enabled === true;
		memoriesVisibility = mem.visibility === 'PUBLIC' ? 'PUBLIC' : 'ATTENDEES_ONLY';
		memoriesRequireApproval = mem.requireApproval === true;
		memoriesAllowedFrom = mem.allowedFrom ?? 'AFTER_EVENT_START';
		memoriesMaxUploads = mem.maxUploadsPerAttendee ?? 20;
		memoriesAllowDownload = mem.allowGuestDownload !== false;
		// The server picks this date the first time Memories is enabled
		// (`endDateTime + 30 days`). Before that first save it is absent, so the
		// same default is mirrored here — the organizer should SEE the window
		// that was chosen for them rather than an empty box.
		memoriesClosesAt = toLocalInput(mem.closesAt ?? defaultMemoriesClose(rawEvent.endDateTime));

		const bg = rawEvent.budget ?? {};
		budgetEnabled = bg.enabled === true;
		budgetCurrency = bg.currency === 'USD' ? 'USD' : 'NGN';
		budgetGuestCount = typeof bg.expectedGuestCount === 'number' ? bg.expectedGuestCount : null;
		// 0 and "never set" both read as no figure, so both render blank.
		budgetEstimateMajor =
			typeof bg.estimatedTotalKobo === 'number' && bg.estimatedTotalKobo > 0
				? koboToMajor(bg.estimatedTotalKobo, bg.currency === 'USD' ? 'USD' : 'NGN')
				: null;

		const pr = rawEvent.promoter ?? {};
		promoterEnabled = pr.enabled === true;
		promoterCommissionPercent = (pr.defaultCommissionPercent ?? 1000) / 100;
		promoterAutoApprove = pr.autoApprove === true;
		promoterTerms = pr.terms ?? '';
		promoterMaxPromoters =
			typeof pr.maxPromoters === 'number' && pr.maxPromoters > 0 ? pr.maxPromoters : null;

		communityEnabled = rawEvent.communityEnabled === true;

		waitlistEnabled = rawEvent.waitlistEnabled === true;
		autoPromoteWaitlist = rawEvent.autoPromoteWaitlist === true;
		allowWaitlistAfterRegistrationCloses = rawEvent.allowWaitlistAfterRegistrationCloses === true;

		celebrationSeeded = true;
	}

	async function saveCelebrationSettings() {
		celebrationSaving = true;
		try {
			const previousCommunity = rawEvent?.communityEnabled === true;
			const memoriesClosesAtIso = localInputToIso(memoriesClosesAt);
			const { updateEvent, enableEventCommunity } = await import('$lib/services/event.services');
			const { setCommunityEnabled } = await import('$lib/services/community.services');
			await updateEvent(eventId!, {
				communityEnabled,
				// Seeded from the server above, so re-sending all three is safe —
				// and necessary, since this is the only editor the two companions
				// have.
				waitlistEnabled,
				autoPromoteWaitlist,
				allowWaitlistAfterRegistrationCloses,
				ageRestriction: {
					enabled: ageEnabled,
					minimumAge: Math.max(13, Math.min(99, Math.round(ageMinimum || 18))),
					verificationMethod: ageVerification,
				},
				giftRegistry: { enabled: giftRegistryEnabled, showOnPublicPage: giftRegistryPublic },
				memories: {
					enabled: memoriesEnabled,
					visibility: memoriesVisibility,
					requireApproval: memoriesRequireApproval,
					allowedFrom: memoriesAllowedFrom,
					maxUploadsPerAttendee: Math.max(1, Math.min(200, Math.round(memoriesMaxUploads || 20))),
					allowGuestDownload: memoriesAllowDownload,
					// Omitted when blank: the server merges onto the stored block, so
					// an absent key keeps the current date while a falsy one would be
					// re-derived as `endDateTime + 30 days`.
					...(memoriesClosesAtIso ? { closesAt: memoriesClosesAtIso } : {}),
				},
				budget: {
					enabled: budgetEnabled,
					currency: budgetCurrency,
					expectedGuestCount: budgetGuestCount ?? undefined,
					// Sole input to analytics `budgetPlanned` / `budgetVariance`.
					// 0 is a real value ("no figure"), which is how clearing works.
					estimatedTotalKobo:
						budgetEstimateMajor !== null && budgetEstimateMajor > 0
							? majorToKobo(budgetEstimateMajor, budgetCurrency)
							: 0,
				},
				promoter: {
					enabled: promoterEnabled,
					// Basis points. The server caps at 3000 (30%) regardless of
					// what is sent — this clamp only keeps the UI honest.
					defaultCommissionPercent: Math.max(
						0,
						Math.min(3000, Math.round((promoterCommissionPercent || 0) * 100))
					),
					autoApprove: promoterAutoApprove,
					terms: promoterTerms.slice(0, 1000),
					// Omitted when blank. `normalizePromoter` merges onto the stored
					// block and keeps only a positive integer, so neither `null` nor
					// `0` can remove a cap that is already saved — sending one would
					// look like a clear and silently do nothing. A blank box
					// therefore means "don't touch it", which the row says plainly.
					...(promoterMaxPromoters !== null && promoterMaxPromoters > 0
						? { maxPromoters: Math.round(promoterMaxPromoters) }
						: {}),
				},
			});
			if (communityEnabled) {
				// Provisioning is best-effort (it also fails when the community
				// already exists); the toggle below is the call that must succeed,
				// and its failure still reaches the error toast.
				await enableEventCommunity(eventId!).catch((err) =>
					reportNonFatal('event-settings:enable-community', err, { eventId })
				);
				await setCommunityEnabled(eventId!, true);
			} else if (previousCommunity) {
				await setCommunityEnabled(eventId!, false);
			}
			// `updateEvent` already calls invalidateEventCache; re-seed so the
			// next render reflects whatever the server normalised.
			celebrationSeeded = false;
			toast.success('Event features saved.');
			void trackUserAction('event_updated', { delayMs: 2000 });
		} catch (e: any) {
			toast.error(cleanErrorMessage(e.message || 'Failed to save event features'));
		} finally {
			celebrationSaving = false;
		}
	}

	$: refundPolicyPreview = (() => {
		if (refundPolicyWindow === 'BEFORE_START') {
			return 'Refunds will be allowed up until the event starts.';
		}
		if (refundPolicyWindow === 'NEVER') {
			return 'No refunds will be allowed for this event.';
		}
		return `Refunds will be allowed up to ${refundPolicyHoursAfter} hour${refundPolicyHoursAfter === 1 ? '' : 's'} after the event starts.`;
	})();
</script>

{#if error}
	<div class="max-w-6xl">
		<div class="mb-6 sm:mb-8">
			<div class="mb-2 flex items-center justify-between">
				<div class="h-4 w-32 animate-pulse rounded bg-gray-200"></div>
				<div class="h-8 w-24 rounded-md bg-gray-200"></div>
			</div>
			<div class="mb-10 h-9 w-3/4 animate-pulse rounded bg-gray-200"></div>
			<Nav {tabs} bind:activeTab />
		</div>
		<div class="space-y-6">
			<div class="h-6 w-32 animate-pulse rounded bg-gray-200"></div>
			<div class="h-4 w-full max-w-lg animate-pulse rounded bg-gray-200"></div>
			<div class="h-10 w-36 animate-pulse rounded bg-gray-200"></div>
			<div class="mt-6 border-t pt-6">
				<div class="h-6 w-28 animate-pulse rounded bg-gray-200"></div>
				<div class="mt-3 h-4 w-full max-w-lg animate-pulse rounded bg-gray-200"></div>
				<div class="mt-3 h-12 w-full max-w-sm animate-pulse rounded bg-gray-200"></div>
			</div>
		</div>
	</div>
{:else if loading}
	<div class="max-w-6xl">
		<div class="mb-6 sm:mb-8">
			<div class="mb-2 h-4 w-32 animate-pulse rounded bg-gray-200"></div>
			<div class="mb-8 h-9 w-3/4 animate-pulse rounded bg-gray-200 sm:mb-10"></div>
		</div>
	</div>
{:else if eventData}
<div class="max-w-6xl">
	<!-- Event Header -->
	<div class="mb-6 sm:mb-8">
		<div class="mb-2 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
			<a href="/collection/{eventData.collectionId}/events" class="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-[#83808D] transition-colors hover:bg-[#F0EFF1]">
				<span class="flex-shrink-0">In</span>
				<span class="hidden sm:inline">{eventData.collection}</span>
				<span class="inline sm:hidden">{eventData.collection.length > 20 ? eventData.collection.slice(0, 20) + '...' : eventData.collection}</span>
			</a>
			<a
				href={rawEvent?.customLinkSlug ? `/e/${rawEvent.customLinkSlug}` : `/event-page/${eventId}`}
				target="_blank"
				rel="noopener noreferrer"
				class="flex items-center gap-1.5 rounded-md bg-[#F0EFF1] px-3 py-1.5 text-sm font-medium text-[#5D646F] transition-colors hover:bg-[#E4E3E6]"
			>
				Event Page
				<Icon icon="mdi:open-in-new" class="h-3.5 w-3.5 text-[#8A8D90]" />
			</a>
		</div>
		<h1 class="mb-8 text-2xl leading-tight font-bold sm:mb-10 sm:text-3xl md:text-4xl">
			{eventData.title}
		</h1>
	</div>

	<!-- Tabs -->
	<Nav {tabs} bind:activeTab />

	{#if activeTab === 'event-settings'}
	<!-- Clone Event Section -->
	<div class="mb-6 flex flex-col sm:mb-8">
		<div class="mb-2 flex flex-col items-start justify-between gap-3 sm:mb-4 sm:flex-row sm:items-center">
			<h2 class="text-lg font-semibold sm:text-xl">Clone Event</h2>
			<button class="flex w-full items-center justify-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#5D646F] transition-colors hover:bg-gray-200 sm:w-auto sm:justify-start sm:text-sm">
				Learn More
				<img src="/send-icon.png" alt="icon" class="h-3 w-3" />
			</button>
		</div>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm">
			Create a new event with the same information as this one. Everything except the guest list and
			event Marketing will be copied over.
		</p>
		<button
			on:click={cloneEvent}
			class="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 sm:w-fit sm:py-2"
		>
			<svg width="17" height="17" viewBox="0 0 17 17" fill="none" xmlns="http://www.w3.org/2000/svg">
				<rect x="0.936525" y="0.936525" width="10.1145" height="10.1145" rx="1.31113" stroke="white" stroke-width="1.87305"/>
				<rect x="5.43189" y="5.43652" width="10.1145" height="10.1145" rx="1.31113" fill="#333537" stroke="white" stroke-width="1.87305"/>
			</svg>
			Clone Event
		</button>
	</div>

	<!-- Event Page URL Section -->
	<div class="mt-6 mb-6 border-t pt-6 sm:mt-8 sm:mb-8 sm:pt-8">
		<div class="mb-2 flex items-center justify-between">
			<h2 class="text-lg font-semibold sm:text-xl">Event Page Link</h2>
			<button
				type="button"
				on:click={copyPublicUrl}
				class="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-gray-500 transition-colors hover:bg-gray-100"
			>
				<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
				Copy URL
			</button>
		</div>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm">
			Set a custom link for your event. When you change it, your old links, emails and QR codes keep
			working — they redirect to the new one automatically.
		</p>
		<div class="w-full sm:max-w-md">
			<label for="url" class="mb-2 block text-xs font-medium text-gray-700 sm:text-sm">Public URL</label>
			<div class="flex items-center overflow-hidden rounded-md border border-gray-300 focus-within:border-pink-500">
				<span class="shrink-0 bg-[#EBECED] px-3 py-2.5 text-xs text-gray-600 sm:text-sm">rondwell.com/e/</span>
				<input
					id="url"
					type="text"
					placeholder="my-event"
					bind:value={slugInput}
					on:input={onSlugInput}
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					class="min-w-0 flex-1 bg-[#F4F5F6] px-3 py-2 text-xs focus:ring-0 focus:outline-none sm:text-sm"
				/>
				<button
					on:click={updatePublicUrl}
					disabled={!canUpdateSlug}
					class="ml-1 w-fit rounded-md px-3 py-2 text-xs font-medium text-white transition-colors sm:w-auto sm:text-sm {canUpdateSlug
						? 'bg-gray-900 hover:bg-gray-800'
						: 'cursor-not-allowed bg-[#939596] opacity-50'}"
				>
					{urlUpdating ? 'Saving…' : 'Update'}
				</button>
			</div>
			{#if slugMessage}
				<p
					class="mt-1.5 flex items-center gap-1 text-xs {slugStatus === 'available'
						? 'text-green-600'
						: slugStatus === 'taken' || slugStatus === 'invalid'
							? 'text-red-600'
							: 'text-gray-500'}"
				>
					{#if slugStatus === 'checking'}
						<Icon icon="mdi:loading" class="animate-spin text-sm" />
					{:else if slugStatus === 'available'}
						<Icon icon="mdi:check-circle-outline" class="text-sm" />
					{:else if slugStatus === 'taken' || slugStatus === 'invalid'}
						<Icon icon="mdi:alert-circle-outline" class="text-sm" />
					{:else}
						<Icon icon="mdi:information-outline" class="text-sm" />
					{/if}
					{slugMessage}
				</p>
			{:else}
				<p class="mt-1 text-xs text-gray-400">Lowercase letters, numbers and hyphens only.</p>
			{/if}
		</div>
	</div>

	<!-- Transfer Event Section -->
	<div class="mt-6 mb-6 border-t pt-6 sm:mt-8 sm:mb-8 sm:pt-8">
		<h2 class="mb-2 text-lg font-semibold sm:mb-3 sm:text-xl">Transfer Event</h2>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm lg:max-w-[70%]">
			This event is managed by <span class="font-medium text-pink-600">{eventData.collection}</span>, with
			the admins of the collection having manage access to the event. You can move it to a different
			collection if you want.
		</p>
		<button
			on:click={transferEvent}
			class="flex w-full items-center justify-center gap-2 rounded-md border border-gray-300 bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 sm:w-auto sm:py-2"
		>
			<svg width="21" height="20" viewBox="0 0 21 20" fill="none" xmlns="http://www.w3.org/2000/svg">
				<path d="M5.9646 1.625V4.05996" stroke="white" stroke-width="1.49844" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M14.2644 1.625V4.05996" stroke="white" stroke-width="1.49844" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M2.94995 8.125H17.2788" stroke="white" stroke-width="1.49844" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M10.1144 17.8594H6.74292C3.79287 17.8594 2.52856 16.236 2.52856 13.8011V6.90202C2.52856 4.46706 3.79287 2.84375 6.74292 2.84375H13.4859C16.436 2.84375 17.7003 4.46706 17.7003 6.90202V9.74281" stroke="white" stroke-width="1.49844" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M11.2461 12.7375L14.6176 10.1421V15.3329L11.2461 12.7375Z" fill="white"/>
				<rect x="14.0557" y="13.4844" width="1.49844" height="3.9334" transform="rotate(-90 14.0557 13.4844)" fill="white"/>
				<path d="M18.7383 16.4813L15.3668 19.0766V13.8859L18.7383 16.4813Z" fill="white"/>
				<rect x="15.9287" y="15.7344" width="1.49844" height="3.9334" transform="rotate(90 15.9287 15.7344)" fill="white"/>
			</svg>
			Move to Another Collection
		</button>
	</div>

	<!-- FE-P2-01-C / FE-P2-03-C: Refund policy + vendor escrow window -->
	<div class="mt-6 mb-6 border-t pt-6 sm:mt-8 sm:mb-8 sm:pt-8">
		<h2 class="mb-2 text-lg font-semibold sm:text-xl">Refund policy</h2>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm lg:max-w-[70%]">
			Decide when attendees can be refunded. Refunds are blocked server-side once the window closes.
			Super-admins can still issue refunds outside the window.
		</p>
		<div class="space-y-2">
			<label class="flex items-start gap-2 rounded-md border border-gray-200 bg-white p-3 text-sm">
				<input
					type="radio"
					name="refund-policy"
					value="BEFORE_START"
					bind:group={refundPolicyWindow}
					class="mt-0.5 h-4 w-4"
				/>
				<div>
					<p class="font-medium">Before event start</p>
					<p class="text-xs text-gray-500">Refunds blocked once the event begins.</p>
				</div>
			</label>
			<label class="flex items-start gap-2 rounded-md border border-gray-200 bg-white p-3 text-sm">
				<input
					type="radio"
					name="refund-policy"
					value="WITHIN_X_HOURS_AFTER"
					bind:group={refundPolicyWindow}
					class="mt-0.5 h-4 w-4"
				/>
				<div class="flex-1">
					<p class="font-medium">Within N hours after start</p>
					<p class="text-xs text-gray-500">Allow refunds for a grace window after the event begins.</p>
					{#if refundPolicyWindow === 'WITHIN_X_HOURS_AFTER'}
						<div class="mt-2 flex items-center gap-2">
							<input
								type="number"
								min="1"
								max="168"
								bind:value={refundPolicyHoursAfter}
								class="w-24 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none"
							/>
							<span class="text-xs text-gray-500">hours (1–168)</span>
						</div>
					{/if}
				</div>
			</label>
			<label class="flex items-start gap-2 rounded-md border border-gray-200 bg-white p-3 text-sm">
				<input
					type="radio"
					name="refund-policy"
					value="NEVER"
					bind:group={refundPolicyWindow}
					class="mt-0.5 h-4 w-4"
				/>
				<div>
					<p class="font-medium">Never</p>
					<p class="text-xs text-gray-500">No refunds at all (no surprise refunds either).</p>
				</div>
			</label>
		</div>
		<p class="mt-2 text-xs italic text-gray-500">{refundPolicyPreview}</p>

		<h2 class="mt-8 mb-2 text-lg font-semibold sm:text-xl">Vendor escrow window</h2>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm lg:max-w-[70%]">
			After a vendor invoice is paid, funds are held for this many days before automatic release. Use the window to
			raise a dispute if the vendor doesn't deliver. Allowed: 1–14 days.
		</p>
		<div class="flex items-center gap-2">
			<input
				type="number"
				min="1"
				max="14"
				bind:value={vendorEscrowDays}
				class="w-24 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none"
			/>
			<span class="text-xs text-gray-500">days</span>
		</div>

		<!-- FE-P3-08 (NEW-10.3) — Ticket transfer / resale guardrails. -->
		<h2 class="mt-8 mb-2 text-lg font-semibold sm:text-xl">Ticket transfer &amp; resale</h2>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm lg:max-w-[70%]">
			Allow attendees to transfer or resell tickets ahead of the event. The platform takes a fee on every resale; you
			can also block transfers in the final hours so day-of attendance stays predictable.
		</p>

		<label class="mb-3 flex items-center gap-3 text-sm">
			<button
				type="button"
				on:click={() => (allowResale = !allowResale)}
				aria-pressed={allowResale}
				aria-label="Allow attendees to resell tickets"
				class="relative h-6 w-11 rounded-full transition-colors {allowResale ? 'bg-pink-600' : 'bg-gray-300'}"
			>
				<span
					class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {allowResale
						? 'translate-x-5'
						: ''}"
				></span>
			</button>
			Allow attendees to resell tickets
		</label>

		{#if allowResale}
			<div class="mb-3">
				<label class="mb-1 block text-xs font-medium text-gray-700" for="resale-fee">Platform fee on resales</label>
				<div class="flex items-center gap-2">
					<input
						id="resale-fee"
						type="number"
						min="0"
						max="50"
						step="0.5"
						value={(resalePlatformFeePercent / 100).toFixed(2)}
						on:input={(e) => {
							const v = parseFloat((e.currentTarget as HTMLInputElement).value);
							if (Number.isFinite(v)) resalePlatformFeePercent = Math.round(v * 100);
						}}
						class="w-24 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none"
					/>
					<span class="text-xs text-gray-500">% of resale price (default 10%)</span>
				</div>
			</div>
		{/if}

		<div class="mb-2">
			<label class="mb-1 block text-xs font-medium text-gray-700" for="transfer-cutoff">Transfer cutoff</label>
			<div class="flex items-center gap-2">
				<input
					id="transfer-cutoff"
					type="number"
					min="0"
					max="168"
					bind:value={transferCutoffHoursBeforeStart}
					class="w-24 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none"
				/>
				<span class="text-xs text-gray-500">hours before event start (transfers blocked after this)</span>
			</div>
		</div>

		{#if policyError}
			<p class="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-600">{policyError}</p>
		{/if}
		{#if policySaved}
			<p class="mt-3 rounded-md bg-green-50 p-2 text-xs text-green-700">{policySaved}</p>
		{/if}

		<button
			on:click={savePolicies}
			disabled={policySaving}
			class="mt-4 flex w-fit items-center justify-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-50 sm:py-2"
		>
			{policySaving ? 'Saving…' : 'Save policies'}
		</button>
	</div>

	<!-- Celebration layer — age gate, registry, memories, budget, promoters -->
	<div class="mt-6 mb-6 border-t pt-6 sm:mt-8 sm:mb-8 sm:pt-8">
		<h2 class="mb-2 text-lg font-semibold sm:text-xl">Event features</h2>
		<p class="mb-5 text-xs text-gray-600 sm:text-sm lg:max-w-[70%]">
			Turn on the parts of Rondwell your event actually needs. Everything here is off by default,
			and turning a feature off hides its tab without deleting anything you have already collected.
		</p>

		<div class="space-y-3">
			<!-- Age restriction -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-gray-900">Age restriction</p>
						<p class="mt-0.5 text-xs text-gray-500">
							Guests must declare a date of birth before they can register. Age is checked against
							the event's start date, so someone who turns {ageMinimum} the day before still gets in.
						</p>
					</div>
					<button
						type="button"
						on:click={() => (ageEnabled = !ageEnabled)}
						aria-pressed={ageEnabled}
						aria-label="Toggle age restriction"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {ageEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {ageEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>

				{#if ageEnabled}
					<div class="mt-4 space-y-3 border-t border-gray-100 pt-4">
						<div class="flex items-center gap-2">
							<label class="text-xs font-medium text-gray-700" for="min-age">Minimum age</label>
							<input
								id="min-age"
								type="number"
								min="13"
								max="99"
								bind:value={ageMinimum}
								class="w-20 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none"
							/>
							<span class="text-xs text-gray-500">years (13–99)</span>
						</div>

						<div class="space-y-2">
							<label class="flex items-start gap-2 rounded-md border border-gray-200 p-3 text-sm">
								<input type="radio" name="age-verification" value="SELF_DECLARED" bind:group={ageVerification} class="mt-0.5 h-4 w-4" />
								<div>
									<p class="font-medium">Self-declared</p>
									<p class="text-xs text-gray-500">
										The guest enters their date of birth. We store the declaration on their
										registration so you have a record at the door.
									</p>
								</div>
							</label>
							<label class="flex items-start gap-2 rounded-md border border-gray-200 p-3 text-sm">
								<input type="radio" name="age-verification" value="ID_REQUIRED" bind:group={ageVerification} class="mt-0.5 h-4 w-4" />
								<div>
									<p class="font-medium">Verified ID required</p>
									<p class="text-xs text-gray-500">
										The guest must also have completed identity verification on Rondwell. Stricter,
										and the right choice for alcohol-serving events — but it will turn some guests away.
									</p>
								</div>
							</label>
						</div>
					</div>
				{/if}
			</div>

			<!-- Guest contributions — configured elsewhere, looked for here -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<p class="text-sm font-medium text-gray-900">Guest contributions</p>
							<!-- The server reports this as the AND of the master switch and
							     the config block, which is also how the RSVP modal decides
							     whether to show the step. -->
							{#if rawEvent?.guestContributions?.enabled === true}
								<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
									<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span> On
								</span>
							{/if}
						</div>
						<p class="mt-1 text-xs text-gray-500">
							Let guests chip in cash when they RSVP, with suggested amounts and a limit. This one is
							set up with the rest of the registration flow, on the
							<a href="/events/{eventId}/registration?tab=contributions" class="font-medium text-pink-600 hover:underline">Contributions</a>
							tab.
						</p>
					</div>
					<a
						href="/events/{eventId}/registration?tab=contributions"
						class="mt-0.5 flex-shrink-0 rounded-md bg-[#F0EFF1] px-3 py-1.5 text-xs font-medium text-[#5D646F] transition-colors hover:bg-[#E4E3E6]"
					>
						Open
					</a>
				</div>
			</div>

			<!-- Gift registry -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-gray-900">Gift registry</p>
						<p class="mt-0.5 text-xs text-gray-500">
							A wishlist guests can shop from, or chip in towards in cash. Manage it from the
							<a href="/events/{eventId}/gifts" class="font-medium text-pink-600 hover:underline">Gifts</a> tab.
						</p>
					</div>
					<button
						type="button"
						on:click={() => (giftRegistryEnabled = !giftRegistryEnabled)}
						aria-pressed={giftRegistryEnabled}
						aria-label="Toggle gift registry"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {giftRegistryEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {giftRegistryEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>
				{#if giftRegistryEnabled}
					<label class="mt-4 flex items-center gap-2 border-t border-gray-100 pt-4 text-sm">
						<input type="checkbox" bind:checked={giftRegistryPublic} class="h-4 w-4 rounded" />
						Show the registry on the public event page
					</label>
				{/if}
			</div>

			<!-- Memories -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-gray-900">Memories</p>
						<p class="mt-0.5 text-xs text-gray-500">
							Let guests upload their own photos and videos. Yours stay in the official gallery —
							theirs land in a separate, moderatable feed.
						</p>
					</div>
					<button
						type="button"
						on:click={() => (memoriesEnabled = !memoriesEnabled)}
						aria-pressed={memoriesEnabled}
						aria-label="Toggle memories"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {memoriesEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {memoriesEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>

				{#if memoriesEnabled}
					<div class="mt-4 space-y-3 border-t border-gray-100 pt-4">
						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="mem-visibility">Who can see guest uploads</label>
							<select id="mem-visibility" bind:value={memoriesVisibility} class="w-full max-w-xs rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none">
								<option value="ATTENDEES_ONLY">Attendees only (recommended)</option>
								<option value="PUBLIC">Anyone with the event link</option>
							</select>
							{#if memoriesVisibility === 'PUBLIC'}
								<p class="mt-1.5 rounded-md bg-amber-50 p-2 text-xs text-amber-700">
									Guest photos will appear on your public event page. Turn on approval below unless you
									are certain about who is attending.
								</p>
							{/if}
						</div>

						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="mem-from">Guests can upload</label>
							<select id="mem-from" bind:value={memoriesAllowedFrom} class="w-full max-w-xs rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none">
								<option value="AFTER_EVENT_START">From when the event starts</option>
								<option value="AFTER_CHECKIN">Only after they check in</option>
								<option value="ANY_TIME">Any time</option>
							</select>
						</div>

						<div class="flex items-center gap-2">
							<label class="text-xs font-medium text-gray-700" for="mem-max">Uploads per guest</label>
							<input id="mem-max" type="number" min="1" max="200" bind:value={memoriesMaxUploads} class="w-20 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none" />
						</div>

						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="mem-closes">Uploads close on</label>
							<input
								id="mem-closes"
								type="datetime-local"
								bind:value={memoriesClosesAt}
								class="w-full max-w-xs rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none"
							/>
							<p class="mt-1 text-xs text-gray-400">
								We suggest 30 days after your event ends. Bring it forward to close the album sooner,
								or push it back to keep it open — once it passes, guests can still see the album but
								cannot add anything new.
							</p>
						</div>

						<label class="flex items-center gap-2 text-sm">
							<input type="checkbox" bind:checked={memoriesRequireApproval} class="h-4 w-4 rounded" />
							Review guest uploads before they appear
						</label>
						<label class="flex items-center gap-2 text-sm">
							<input type="checkbox" bind:checked={memoriesAllowDownload} class="h-4 w-4 rounded" />
							Let guests download the photos
						</label>
					</div>
				{/if}
			</div>

			<!-- Budget -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-gray-900">Budget tracking</p>
						<p class="mt-0.5 text-xs text-gray-500">
							Plan your spend by category. Anything you book and pay through Rondwell reconciles
							itself — no re-typing invoices.
						</p>
					</div>
					<button
						type="button"
						on:click={() => (budgetEnabled = !budgetEnabled)}
						aria-pressed={budgetEnabled}
						aria-label="Toggle budget"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {budgetEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {budgetEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>
				{#if budgetEnabled}
					<div class="mt-4 flex flex-wrap items-end gap-4 border-t border-gray-100 pt-4">
						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="budget-ccy">Currency</label>
							<select id="budget-ccy" bind:value={budgetCurrency} class="rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none">
								<option value="NGN">NGN (₦)</option>
								<option value="USD">USD ($)</option>
							</select>
						</div>
						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="budget-guests">Expected guests</label>
							<input id="budget-guests" type="number" min="1" bind:value={budgetGuestCount} placeholder="—" class="w-28 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none" />
							<p class="mt-1 text-xs text-gray-400">Used for cost-per-guest.</p>
						</div>
						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="budget-estimate">
								Rough total budget ({budgetCurrency === 'USD' ? '$' : '₦'})
							</label>
							<input
								id="budget-estimate"
								type="number"
								min="0"
								step="1000"
								bind:value={budgetEstimateMajor}
								placeholder="e.g. 2,000,000"
								class="w-40 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none"
							/>
							<p class="mt-1 text-xs text-gray-400">
								What you plan to spend in total. Insights compares it against what you actually
								spend; clear it to drop the target.
							</p>
						</div>
					</div>
				{/if}
			</div>

			<!-- Promoters -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-gray-900">Promoters</p>
						<p class="mt-0.5 text-xs text-gray-500">
							Let people apply to promote your event with a referral link, and pay them a commission
							on the sales they bring. Commission is only payable once the refund window has closed.
						</p>
					</div>
					<button
						type="button"
						on:click={() => (promoterEnabled = !promoterEnabled)}
						aria-pressed={promoterEnabled}
						aria-label="Toggle promoters"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {promoterEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {promoterEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>
				{#if promoterEnabled}
					<div class="mt-4 space-y-3 border-t border-gray-100 pt-4">
						<div class="flex items-center gap-2">
							<label class="text-xs font-medium text-gray-700" for="promoter-pct">Default commission</label>
							<input id="promoter-pct" type="number" min="0" max="30" step="0.5" bind:value={promoterCommissionPercent} class="w-20 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none" />
							<span class="text-xs text-gray-500">% of ticket sales (max 30%)</span>
						</div>
						<div class="flex flex-wrap items-center gap-2">
							<label class="text-xs font-medium text-gray-700" for="promoter-max">Maximum promoters</label>
							<input
								id="promoter-max"
								type="number"
								min="1"
								step="1"
								bind:value={promoterMaxPromoters}
								placeholder="No limit"
								class="w-28 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:outline-none"
							/>
							<span class="text-xs text-gray-500">approved promoters, then applications are refused</span>
							{#if promoterMaxPromoters === null && typeof rawEvent?.promoter?.maxPromoters === 'number' && rawEvent.promoter.maxPromoters > 0}
								<!-- The server keeps the last positive number, so a blank box is
								     "leave it alone" rather than "remove the limit". -->
								<p class="w-full text-xs text-amber-700">
									Saving with this blank keeps the current limit of {rawEvent.promoter.maxPromoters}. Type a
									new number to change it.
								</p>
							{/if}
						</div>
						<label class="flex items-center gap-2 text-sm">
							<input type="checkbox" bind:checked={promoterAutoApprove} class="h-4 w-4 rounded" />
							Approve applicants automatically
						</label>
						<div>
							<label class="mb-1 block text-xs font-medium text-gray-700" for="promoter-terms">Terms shown to applicants</label>
							<textarea id="promoter-terms" rows="3" maxlength="1000" bind:value={promoterTerms} placeholder="e.g. Commission is paid 48 hours after the event." class="w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none"></textarea>
						</div>
					</div>
				{/if}
			</div>

			<!-- Event community -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<p class="text-sm font-semibold text-gray-900">Event Community</p>
							{#if communityEnabled}
								<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
									<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span> Live on Event Page
								</span>
							{/if}
						</div>
						<p class="mt-1 text-xs text-gray-500">
							Give attendees discussion spaces, live polls, and real-time chat on the event page.
						</p>
						<div class="mt-2.5 flex flex-wrap items-center gap-3">
							<a
								href="/events/{eventId}/planning?tab=community"
								class="inline-flex items-center gap-1 text-xs font-semibold text-[#513BE2] hover:underline"
							>
								Configure Rooms &amp; Moderation →
							</a>
							{#if communityEnabled}
								<a
									href="/event-page/{eventId}/community"
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900 hover:underline"
								>
									Preview on Event Page ↗
								</a>
							{/if}
						</div>
					</div>
					<button
						type="button"
						on:click={() => (communityEnabled = !communityEnabled)}
						aria-pressed={communityEnabled}
						aria-label="Toggle event community"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {communityEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {communityEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>
			</div>

			<!-- Waitlist — the master flag is also the "Over-Capacity Waitlist"
			     switch on Registration → Ticket → Event Capacity. Both writers
			     seed from the event document, so they cannot disagree. -->
			<div class="rounded-xl border border-gray-200 bg-white p-4">
				<div class="flex items-start justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-gray-900">Waitlist</p>
						<p class="mt-0.5 text-xs text-gray-500">
							When the event is full, keep taking names instead of turning people away. Also called
							<span class="font-medium">Over-Capacity Waitlist</span> on the
							<a href="/events/{eventId}/registration?tab=ticket" class="font-medium text-pink-600 hover:underline">Registration</a>
							tab, where you set the capacity it watches.
						</p>
					</div>
					<button
						type="button"
						on:click={() => (waitlistEnabled = !waitlistEnabled)}
						aria-pressed={waitlistEnabled}
						aria-label="Toggle waitlist"
						class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {waitlistEnabled ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {waitlistEnabled ? 'translate-x-5' : ''}"></span>
					</button>
				</div>

				{#if waitlistEnabled}
					<div class="mt-4 space-y-3 border-t border-gray-100 pt-4">
						<label class="flex items-start gap-2 text-sm">
							<input type="checkbox" bind:checked={autoPromoteWaitlist} class="mt-0.5 h-4 w-4 rounded" />
							<span>
								Automatically promote the next person when a spot opens
								<span class="mt-0.5 block text-xs text-gray-500">
									Spots are offered in the order people joined the list.
								</span>
							</span>
						</label>
						{#if autoPromoteWaitlist}
							<!-- Honest about the gap: the promotion routine exists but is
							     wired to no trigger, while this flag already changes what a
							     waitlisted guest is told (`AttendeeStatusCard.svelte:522`). -->
							<p class="rounded-md bg-amber-50 p-2 text-xs text-amber-700">
								Rondwell does not fill spots on its own yet — you still move people in from the
								<a href="/events/{eventId}/attendees" class="font-semibold underline">Attendees</a>
								tab. While this is on, guests on the list are told their place is filled
								automatically.
							</p>
						{/if}
						<label class="flex items-start gap-2 text-sm">
							<input type="checkbox" bind:checked={allowWaitlistAfterRegistrationCloses} class="mt-0.5 h-4 w-4 rounded" />
							<span>
								Keep the waitlist open after registration closes
								<span class="mt-0.5 block text-xs text-gray-500">
									Useful when you expect drop-outs: people can still join the list once registration
									has shut, and you can let them in by hand.
								</span>
							</span>
						</label>
					</div>
				{/if}
			</div>
		</div>

		<button
			on:click={saveCelebrationSettings}
			disabled={celebrationSaving}
			class="mt-5 flex w-fit items-center justify-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-50 sm:py-2"
		>
			{celebrationSaving ? 'Saving…' : 'Save event features'}
		</button>
	</div>

	<!-- Cancel Event Section -->
	<div class="mt-6 mb-6 border-t pt-6 sm:mt-8 sm:pt-8">
		<h2 class="mb-2 text-lg font-semibold sm:mb-3 sm:text-xl">Cancel Event</h2>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm lg:max-w-[70%]">
			Cancel this event. If there are any registered guests, we will notify them that the event has been canceled.
		</p>
		<button
			on:click={cancelEvent}
			class="flex w-full items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-700 sm:w-auto sm:py-2"
		>
			<svg width="17" height="17" viewBox="0 0 17 17" fill="none" xmlns="http://www.w3.org/2000/svg">
				<path d="M10.4877 10.4875L5.99243 5.99219" stroke="white" stroke-width="1.49844" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
				<path d="M10.4877 5.99219L5.99243 10.4875" stroke="white" stroke-width="1.49844" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
				<circle cx="8.24142" cy="8.24142" r="7.4922" stroke="white" stroke-width="1.49844"/>
			</svg>
			Cancel Event
		</button>
	</div>

	<!-- Delete Event Section -->
	<div class="mt-6 mb-6 border-t pt-6 sm:mt-8 sm:pt-8">
		<h2 class="mb-2 text-lg font-semibold text-[#D92D20] sm:mb-3 sm:text-xl">Delete Event</h2>
		<p class="mb-3 text-xs text-gray-600 sm:mb-4 sm:text-sm lg:max-w-[70%]">
			Permanently delete this event and all associated data including registrations, tickets, and analytics. This operation cannot be undone.
		</p>
		<button
			on:click={() => (showDeleteModal = true)}
			class="flex w-full items-center justify-center gap-2 rounded-md border-2 border-red-600 bg-white px-4 py-2.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 sm:w-auto sm:py-2"
		>
			<Icon icon="mdi:delete-forever-outline" class="text-lg" />
			Delete Event Permanently
		</button>
	</div>

	{:else if activeTab === 'event-page'}

	<!-- Event Page — public display / privacy controls -->
	<div class="mb-6 sm:mb-8">
		<h2 class="mb-2 text-lg font-semibold sm:text-xl">Public event page</h2>
		<p class="mb-6 text-xs text-gray-600 sm:text-sm lg:max-w-[70%]">
			Control what visitors see on your public event page. For privacy, attendee names are hidden by
			default — turn them on only if your guests are happy to be listed publicly.
		</p>

		<div class="space-y-3">
			<!-- Show attendee count -->
			<div class="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4">
				<div>
					<p class="text-sm font-medium text-gray-900">Show attendee count</p>
					<p class="mt-0.5 text-xs text-gray-500">
						Display “{showAttendeeCount ? 'N Attending' : 'Attending'}” with the number of people going. Turn off (with attendee names off) to hide the Attending section completely.
					</p>
				</div>
				<button
					type="button"
					on:click={() => (showAttendeeCount = !showAttendeeCount)}
					aria-pressed={showAttendeeCount}
					aria-label="Toggle attendee count"
					class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {showAttendeeCount ? 'bg-pink-600' : 'bg-gray-300'}"
				>
					<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {showAttendeeCount ? 'translate-x-5' : ''}"></span>
				</button>
			</div>

			<!-- Show attendee names -->
			<div class="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4">
				<div>
					<!-- Named for both: "Public Guest List" is what this switch is
					     called while you are creating the event, and it is what
					     organizers search for afterwards. -->
					<p class="text-sm font-medium text-gray-900">Public guest list (show attendee names)</p>
					<p class="mt-0.5 text-xs text-gray-500">
						Show a few names publicly, like “Ada, Bola, Chidi and 82 others”. Off by default for privacy.
					</p>
				</div>
				<button
					type="button"
					on:click={() => (showAttendeeNames = !showAttendeeNames)}
					aria-pressed={showAttendeeNames}
					aria-label="Toggle attendee names"
					class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {showAttendeeNames ? 'bg-pink-600' : 'bg-gray-300'}"
				>
					<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {showAttendeeNames ? 'translate-x-5' : ''}"></span>
				</button>
			</div>

			<!-- Show co-organizers -->
			<div class="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4">
				<div>
					<p class="text-sm font-medium text-gray-900">Show co-organizers</p>
					<p class="mt-0.5 text-xs text-gray-500">
						List your accepted co-organizers on the event page. Individual co-organizers can still be
						hidden from the Team settings.
					</p>
				</div>
				<button
					type="button"
					on:click={() => (showCoOrganizers = !showCoOrganizers)}
					aria-pressed={showCoOrganizers}
					aria-label="Toggle co-organizers"
					class="relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors {showCoOrganizers ? 'bg-pink-600' : 'bg-gray-300'}"
				>
					<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {showCoOrganizers ? 'translate-x-5' : ''}"></span>
				</button>
			</div>
		</div>

		<!-- Live preview -->
		<div class="mt-6 rounded-xl border border-gray-100 bg-[#FAFAFB] p-4">
			<p class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Preview</p>
			{#if !showAttendeeCount && !showAttendeeNames}
				<p class="text-sm text-gray-400 italic">The attending section will be hidden from your event page.</p>
			{:else}
				<p class="text-sm font-normal text-gray-500">
					{#if showAttendeeCount}42 Attending{:else}Attending{/if}
				</p>
				{#if showAttendeeNames}
					<p class="mt-1 text-sm text-gray-500">Ada Obi, Bola Ade, Chidi Eze{#if showAttendeeCount} and 39 others{/if}</p>
				{/if}
			{/if}
		</div>

		<button
			on:click={savePageSettings}
			disabled={pageSettingsSaving}
			class="mt-5 flex w-fit items-center justify-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-50 sm:py-2"
		>
			{pageSettingsSaving ? 'Saving…' : 'Save event page settings'}
		</button>
	</div>

	{:else if activeTab === 'developer-tools'}
	<EventDeveloperStudio event={rawEvent} eventId={eventId ?? ''} />
	{/if}
</div>
{/if}

<CloneEventModal bind:open={showCloneModal} {eventId} eventTitle={eventData?.title || ''} />
<TransferEventModal bind:open={showTransferModal} {eventId} currentCollectionName={eventData?.collection || ''} />
<CancelEventModal bind:open={showCancelModal} {eventId} eventTitle={eventData?.title || ''} />
<DeleteEventModal bind:open={showDeleteModal} {eventId} eventTitle={eventData?.title || ''} />
