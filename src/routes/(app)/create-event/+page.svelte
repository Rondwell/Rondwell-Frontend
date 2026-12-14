<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { bulkReplaceEventDays, createEvent, getMyCollections, uploadEventPhoto, type EventDayPayload } from '$lib/services/event.services';
	import { authState, isAuthenticated } from '$lib/stores/auth.store';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { stockImageToFile, triggerStockImageDownload } from '$lib/services/stockImages.services';
	import { setEventTheme } from '$lib/stores/eventTheme';
	import { applyThemeColor } from '$lib/stores/themeColor';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, findTheme, themeSwatch, type Color } from '$lib/utils/colors';
	import {
		DEFAULT_FONT,
		ensureThemeFontLoaded,
		resolveThemeFont,
		themeFontStyle,
		type ThemeFont
	} from '$lib/utils/themeFonts';
	import ThemeBackdrop from '$lib/components/ThemeBackdrop.svelte';
	// P0-5 — the two halves of "don't lose the organizer's work": the guard
	// intercepts the navigation, the autosaver keeps the work recoverable even
	// when the navigation cannot be intercepted (tab close, crash, OS kill).
	import UnsavedChangesGuard from '$lib/components/UnsavedChangesGuard.svelte';
	import {
		createDraftAutosaver,
		describeDraftAge,
		loadDraft,
		type DraftOptions
	} from '$lib/utils/formDraft';
	import { clickOutside } from '$lib/utils/constant';
	import { detectMeetingPlatform } from '$lib/utils/meetingPlatform';
	import { majorToKobo } from '$lib/utils/money';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onDestroy, onMount, tick } from 'svelte';
	import Sidebar from '../components/Sidebar.svelte';
	import AILoadingOverlay from './components/AILoadingOverlay.svelte';
	import AIModal from './components/AIModal.svelte';
	import AuthModal from './components/AuthModal.svelte';
	import CapacityModal from './components/CapacityModal.svelte';
	import CategoryModal from './components/CategoryModal.svelte';
	import CollectionModal from './components/CollectionModal.svelte';
	import DatePickerModal from './components/DatePickerModal.svelte';
	import DescriptionModal from './components/DescriptionModal.svelte';
	import EventLocationModal from './components/EventLocationModal.svelte';
	import EventTypeModal from './components/EventTypeModal.svelte';
	import ImageSelectorModal from './components/ImageSelectorModal.svelte';
	import SettingsModal from './components/SettingsModal.svelte';
	import ThemeModal from './components/ThemeModal.svelte';
	import TicketModal from './components/TicketModal.svelte';
	import TimeModal from './components/TimeModal.svelte';
	import TimezoneModal from './components/TimezoneModal.svelte';
	import VisibilityModal from './components/VisibilityModal.svelte';
	// C-13 — one representation of visibility, shared by the modal and this page.
	import {
		DEFAULT_VISIBILITY,
		toEventVisibility,
		visibilityIcon,
		visibilityLabel,
		type EventVisibility
	} from '$lib/constants/event-visibility';

	let showImageSelectorModal = false;
	let eventImageUrl = '/events.png';
	// The actual file the organizer picked for the event image (if any). Preset
	// gallery selections are plain string paths and are not uploaded.
	let selectedImageFile: File | null = null;
	// When the organizer picks an Unsplash photo we remember its download-tracking
	// URL. The download endpoint is pinged only once the event is actually created
	// (Unsplash "on use" guideline + rate-limit friendly).
	let pendingStockDownloadLocation: string | null = null;
	let showThemeModal = false;
	let showSettingsModal = false;
	let showAIModalMobile = false;
	let showAIModal = false;
	let openCollectionModal = false;
	let selectedCollectionId = '';
	let selectedCollectionName = 'Personal Collection';
	let openVisibilityModal = false;
	let openStartDatePickerModal = false;
	let openEndDatePickerModal = false;
	let openStartTimeModal = false;
	let openEndTimeModal = false;
	let showCategoryModal = false;
	let showEventTypeModal = false;
	let openEventLocationModal = false;
	let openDescriptionModal = false;
	let openTicketModal = false;
	let openCapacityModal = false;
	let showAuthModal = false;
	let openTimezoneModal = false;

	// Multi-day state
	let isMultiDay = false;
	let eventDays: Array<{
		dayNumber: number;
		label: string;
		date: Date;
		startTime: string;
		endTime: string;
	}> = [];
	let activeDayDatePicker = -1;
	let activeDayStartTime = -1;
	let activeDayEndTime = -1;

	// Form state
	// C-13 — this is the WIRE ENUM, not a display string. All three writers of
	// this variable (here, the AI prefill below, and VisibilityModal) now agree
	// on that one representation, and the display label is derived from it —
	// which is what makes "the picker says Public, the payload says PRIVATE"
	// unrepresentable rather than merely fixed.
	let visibility: EventVisibility = DEFAULT_VISIBILITY;
	let eventName = '';
	/**
	 * The date/time row seeds from the clock, not from a constant.
	 *
	 * These were hardcoded (`new Date(2025, 10, 25)` at 1:30 AM), so the picker
	 * always opened on **November 2025** regardless of when the organizer
	 * arrived: they had to page the calendar back to the month they were
	 * actually in, and from 2026 on the default event was already in the past.
	 * Seeding from `new Date()` lands the calendar on the current month with
	 * today ringed, which is the day most new events are scheduled from.
	 *
	 * The component script re-runs on the client during hydration, so these are
	 * the *browser's* clock even though the page is server-rendered.
	 */
	function nextHalfHourSlot(from: Date): Date {
		const d = new Date(from);
		d.setSeconds(0, 0);
		// Round strictly up, so the default start is never a slot that has
		// already passed. Rolling past 11:30 PM carries the date into tomorrow,
		// which is what an organizer creating an event at that hour means.
		d.setMinutes(d.getMinutes() + (30 - (d.getMinutes() % 30)));
		return d;
	}

	const defaultStart = nextHalfHourSlot(new Date());
	const defaultEnd = new Date(defaultStart.getTime() + 60 * 60 * 1000);

	// `formatTimeLabel` emits exactly the labels TimeModal lists, so these
	// defaults show up highlighted as the selected slot rather than as a value
	// the organizer can see but never re-pick.
	let startTime = formatTimeLabel(defaultStart);
	let endTime = formatTimeLabel(defaultEnd);
	// Single-day by default — the same calendar day, one hour long. The old
	// defaults spanned five days for an event whose multi-day toggle was off.
	let startDate = defaultStart;
	let endDate = defaultEnd;
	let locationName = '...';
	let timezone = '';
	let eventType: 'Virtual' | 'Physical' | 'Hybrid' = 'Virtual';
	let eventCategories: string[] = [];
	let location = '';
	let physicalAddress = '';
	let description = '';	let registrationType: 'FREE' | 'PAID' = 'FREE';
	let maxAttendees: number | null = null;
	let waitlistEnabled = false;
	/**
	 * GAP 5 — planning estimates from the capacity step. Distinct from
	 * `maxAttendees`: that is an enforcement cap, these are what the organizer
	 * expects and expects to spend, and they seed the Budget tab.
	 */
	let expectedGuestCount: number | null = null;
	let roughBudget: number | null = null;
	let showAttendeeCount = true;
	let publicGuestListEnabled = false;
	let postEventFeedbackEnabled = false;
	let donationsEnabled = false;
	// ── Celebration layer toggles ────────────────────────────────────────
	// Create-time is on/off only; the detail lives on the event's Settings
	// page. Each maps to a named sub-document on the event, matching the
	// convention the model already uses (checkinSettings, pageSettings, …).
	let ageRestrictionEnabled = false;
	let ageRestrictionMinimumAge = 18;
	let giftRegistryEnabled = false;
	let memoriesEnabled = false;
	let promoterEnabled = false;
	let budgetEnabled = false;
	let communityEnabled = false;
	// The custom event link is set after creation from the event's Settings page
	// (see events/[id]/settings). New events get an auto-generated slug.

	// Submission state
	let submitting = false;
	let submitError = '';

	// AI generation state
	let aiLoading = false;
	let aiError = '';

	import type { AIGeneratedEvent } from '$lib/services/ai.services';
	import { buildZonedInstant, describeTimeZone } from '$lib/utils/eventTime';

	function parseISODate(iso: string): Date {
		// Guard against malformed values from the model — `new Date('nonsense')`
		// yields an Invalid Date (not a throw), which would silently corrupt the
		// form and produce "NaN" times. Fall back to a sensible default instead.
		const d = new Date(iso);
		if (isNaN(d.getTime())) {
			const fallback = new Date();
			fallback.setDate(fallback.getDate() + 14);
			fallback.setHours(9, 0, 0, 0);
			return fallback;
		}
		return d;
	}

	// The AI service and the category picker use different vocabularies. Map the
	// AI's category onto the closest picker option so the selection stays
	// consistent (and highlights correctly when the organizer opens the picker).
	function normalizeAICategory(raw: string): string {
		const c = raw.toLowerCase();
		const rules: Array<[RegExp, string]> = [
			[/tech|software|ai|developer|startup/, '💡 Technology'],
			[/business|corporate|finance|entrepreneur/, '💼 Business'],
			[/health|wellness|fitness|yoga|medical/, '🌿 Wellness'],
			[/sport|game|match|tournament|athletic|esport/, '🏅 Sports'],
			[/gaming|gamer/, '🎮 Gaming'],
			[/education|training|learning|academic|workshop/, '🎓 Education'],
			[/music|concert|festival|dj|band/, '🎵 Concert'],
			[/art|culture|exhibition|gallery/, '🎨 Art'],
			[/network|mixer|meetup/, '🤝 Networking'],
			[/charity|cause|fundrais|nonprofit/, '🎗 Charity'],
			[/community|social/, '🤝 Community'],
			[/film|media|screening|movie|cinema/, '🎬 Film'],
			[/science|research/, '🔬 Science'],
			[/travel|outdoor|adventure|tour/, '🧳 Travel'],
			[/religion|spiritual|faith|worship/, '🛐 Religion'],
			[/family|kids|children/, '👨‍👩‍👧‍👦 Family'],
			[/party|celebration|gala/, '🎊 Party']
		];
		for (const [re, label] of rules) {
			if (re.test(c)) return label;
		}
		return raw;
	}

	/** A wall-clock label in TimeModal's vocabulary, e.g. `9:00 AM`. */
	function formatTimeLabel(d: Date): string {
		let hours = d.getHours();
		const minutes = d.getMinutes();
		const meridiem = hours >= 12 ? 'PM' : 'AM';
		hours = hours % 12 || 12;
		return `${hours}:${String(minutes).padStart(2, '0')} ${meridiem}`;
	}

	function formatTimeFromISO(iso: string): string {
		const d = new Date(iso);
		// `new Date('nonsense')` yields an Invalid Date rather than throwing, so
		// the catch below never fired for the case it was written for — the
		// getters returned NaN and the field read "NaN:NaN AM".
		if (isNaN(d.getTime())) return '9:00 AM';
		try {
			return formatTimeLabel(d);
		} catch { return '9:00 AM'; }
	}

	function prefillFromAI(data: AIGeneratedEvent) {
		// Title
		eventName = data.title || eventName;

		// Description
		if (data.description) {
			description = data.description
				.split(/\n\n+/)
				.filter((p) => p.trim())
				.map((p) => `<p>${p.trim()}</p>`)
				.join('');
		}

		// Category
		if (data.category) {
			eventCategories = [normalizeAICategory(data.category)];
		}

		// Event type
		if (data.eventType) {
			const typeMap: Record<string, 'Virtual' | 'Physical' | 'Hybrid'> = {
				VIRTUAL: 'Virtual', PHYSICAL: 'Physical', HYBRID: 'Hybrid'
			};
			eventType = typeMap[data.eventType] || eventType;
		}

		// Registration type
		if (data.registrationType) {
			registrationType = data.registrationType;
		}

		// Visibility
		// C-13 — normalise once, through the shared coercion, then derive the
		// icon. This used to map the wire value back down to a lowercase
		// display string, which is the conversion that made the modal's
		// capitalised label look like a plausible third representation.
		if (data.visibility) {
			visibility = toEventVisibility(data.visibility);
			visibility_icon = visibilityIcon(visibility);
		}

		// Dates & times
		if (data.startDateTime) {
			startDate = parseISODate(data.startDateTime);
			startTime = formatTimeFromISO(data.startDateTime);
		}
		if (data.endDateTime) {
			endDate = parseISODate(data.endDateTime);
			endTime = formatTimeFromISO(data.endDateTime);
		}

		// Sanity: never let the AI hand us an end that precedes the start. If it
		// does, default the end to 2 hours after the start on the same day.
		if (data.startDateTime && data.endDateTime) {
			const start = new Date(data.startDateTime);
			const end = new Date(data.endDateTime);
			if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end <= start) {
				const fixed = new Date(start.getTime() + 2 * 60 * 60 * 1000);
				endDate = fixed;
				endTime = formatTimeFromISO(fixed.toISOString());
			}
		}

		// Timezone
		if (data.timeZone) {
			timezone = data.timeZone;
		}

		// Capacity
		if (data.maxAttendees) {
			maxAttendees = data.maxAttendees;
		}

		// Location
		if (data.locationDetails) {
			if (data.locationDetails.virtual?.meetingLink) {
				location = data.locationDetails.virtual.meetingLink;
			}
			if (data.locationDetails.physical?.venueAddress) {
				physicalAddress = data.locationDetails.physical.venueAddress;
			}
		}

		// Theme colour + font (both validated server-side against the same lists)
		if (data.themeColor) {
			const match = findTheme(data.themeColor);
			if (match) {
				selectedColor = match;
				setEventTheme('pending', selectedColor);
			}
		}
		if (data.themeFont) {
			selectedFont = resolveThemeFont(data.themeFont);
		}

		// Boolean settings
		waitlistEnabled = data.waitlistEnabled ?? waitlistEnabled;
		donationsEnabled = data.donationsEnabled ?? donationsEnabled;
		publicGuestListEnabled = data.publicAttendeeListEnabled ?? publicGuestListEnabled;
		postEventFeedbackEnabled = data.postEventFeedbackEnabled ?? postEventFeedbackEnabled;
	}

	function handleAIGenerate(e: CustomEvent<AIGeneratedEvent>) {
		prefillFromAI(e.detail);
		aiError = '';
	}

	// AI event generation requires an account (the request is authenticated and
	// counts against the user's plan). Tell the user up front instead of letting
	// them type a prompt only to hit an auth error on submit.
	async function openAIAssistant(which: 'desktop' | 'mobile') {
		if (!$isAuthenticated) {
			toast.info('Sign in or create a free account to generate events with AI.');
			// Same reason as `handleCreateEvent` — sign-in can navigate away.
			draftAutosaver.flush();
			showAuthModal = true;
			return;
		}
		if (which === 'desktop') showAIModal = !showAIModal;
		else showAIModalMobile = !showAIModalMobile;
		await tick();
		scrollToId('aiModal');
	}

	function handleAILoading(e: CustomEvent<boolean>) {
		aiLoading = e.detail;
	}

	function handleAIError(e: CustomEvent<string>) {
		aiError = e.detail;
	}

	function scrollToId(id: string, options?: { behavior?: ScrollBehavior }) {
		const el = document.getElementById(id);
		if (!el) return;

		const isMobile = window.innerWidth <= 768;
		const rect = el.getBoundingClientRect();
		const viewHeight = window.innerHeight - (isMobile ? 100 : 0);

		let scrollAmount = 0;

		// If top of element is above the viewport
		if (rect.top < 0) {
			scrollAmount = rect.top - 16; // add small padding
		}
		// If bottom of element is below the viewport
		else if (rect.bottom > viewHeight) {
			scrollAmount = rect.bottom - viewHeight + 16; // add small padding
		}

		if (scrollAmount !== 0) {
			window.scrollBy({
				top: scrollAmount,
				left: 0,
				behavior: options?.behavior ?? 'smooth'
			});
		}
	}

	// C-13 — derived from the wire value, never set independently.
	let visibility_icon = visibilityIcon(DEFAULT_VISIBILITY);

	function formatDate(date: Date) {
		return date.toLocaleDateString('en-US', {
			weekday: 'short', // "Sat"
			month: 'short', // "Sep"
			day: 'numeric' // "14"
		});
	}

	let selectedFont: ThemeFont = DEFAULT_FONT;
	let selectedColor: Color = DEFAULT_THEME;

	// Persist theme to store whenever organizer changes it
	$: setEventTheme('pending', selectedColor);
	$: if (browser) applyThemeColor(selectedColor);
	// Load the chosen pairing so the live preview renders in the real faces.
	$: ensureThemeFontLoaded(selectedFont);

	// ──────────────────────────────────────────────────────────────────────
	// P0-5 — unsaved work on this screen used to vanish without a word.
	//
	// This is the longest form in the product and it had neither draft storage
	// nor a navigation guard. One stray tap on the fixed mobile nav bar, one
	// back gesture, one accidental reload, and the title, schedule, location,
	// description, tickets and theme the organizer had just spent minutes on
	// were gone — with no warning before and no way back after.
	//
	// Three pieces, all of them local to the browser:
	//
	//   1. `draftSnapshot` — the serialisable form state. It is built as an
	//      object LITERAL inside a `$:` statement on purpose. Svelte 4
	//      reactivity tracks what a statement REFERENCES, not what a function
	//      it calls reads, so a `buildSnapshot()` call here would be recorded
	//      as depending on nothing and the autosave would quietly stop firing
	//      after the first render. Every field must be named here.
	//
	//   2. `draftBaseline` — the form as it looked before the organizer
	//      touched it. `isDirty` is the comparison against it, which is what
	//      lets programmatic hydration (default collection, browser timezone,
	//      reverse-geocoded city) and a restored draft be folded in via
	//      `acceptHydration`/`rebaseDraft` instead of being mistaken for
	//      typing and nagging someone who never edited anything.
	//
	//   3. `draftAutosaver` + `<UnsavedChangesGuard>` — the persistence and
	//      the "leave without saving?" interception.
	//
	// Nothing here touches the backend. The draft is localStorage only, and
	// the event still does not exist until Create Event succeeds.
	// ──────────────────────────────────────────────────────────────────────

	/** A day of a multi-day event, with `Date` flattened for JSON. */
	type DraftDay = {
		dayNumber: number;
		label: string;
		/** ISO string — a `Date` does not survive `JSON.parse`. */
		date: string;
		startTime: string;
		endTime: string;
	};

	/**
	 * Exactly what is written to disk.
	 *
	 * Deliberately absent: `selectedImageFile` (a `File`), `eventImageUrl`
	 * when it is a `blob:`/remote URL, `pendingStockDownloadLocation`, every
	 * modal-open flag, `submitting`/`submitError`, `aiLoading`/`aiError`,
	 * `activeDay*` picker indices and `visibility_icon` (derived from
	 * `visibility`). See the field notes on `draftSnapshot` below.
	 */
	type EventDraft = {
		eventName: string;
		description: string;
		visibility: EventVisibility;
		eventType: 'Virtual' | 'Physical' | 'Hybrid';
		eventCategories: string[];
		location: string;
		physicalAddress: string;
		timezone: string;
		locationName: string;
		startDate: string;
		endDate: string;
		startTime: string;
		endTime: string;
		isMultiDay: boolean;
		eventDays: DraftDay[];
		registrationType: 'FREE' | 'PAID';
		maxAttendees: number | null;
		waitlistEnabled: boolean;
		expectedGuestCount: number | null;
		roughBudget: number | null;
		showAttendeeCount: boolean;
		publicGuestListEnabled: boolean;
		postEventFeedbackEnabled: boolean;
		donationsEnabled: boolean;
		ageRestrictionEnabled: boolean;
		ageRestrictionMinimumAge: number;
		giftRegistryEnabled: boolean;
		memoriesEnabled: boolean;
		promoterEnabled: boolean;
		budgetEnabled: boolean;
		communityEnabled: boolean;
		selectedCollectionId: string;
		selectedCollectionName: string;
		/** Theme is stored by NAME and re-resolved through `findTheme`. */
		themeColorName: string;
		/** Font is stored by ID and re-resolved through `resolveThemeFont`. */
		themeFontId: string;
		/** A same-origin preset path only (`/events.png`). Never a blob/remote URL. */
		coverPreset: string;
		/** The organizer had picked an upload/stock cover we cannot persist. */
		hadCustomCover: boolean;
	};

	const DRAFT_ID = 'create-event';
	const DRAFT_OPTIONS = {
		version: 1,
		// `local`, not `session`: the whole point is surviving a tab close.
		storage: 'local',
		/**
		 * Belt and braces. `formDraft` already drops `File`/`Blob`/functions
		 * and oversized data URIs, and none of these names appear in
		 * `draftSnapshot` — they are listed so that adding one of them to the
		 * snapshot later cannot silently put bytes or credentials on disk.
		 */
		stripKeys: [
			'selectedImageFile',
			'eventImageUrl',
			'pendingStockDownloadLocation',
			'accessToken',
			'refreshToken'
		]
	} satisfies DraftOptions;

	const draftAutosaver = createDraftAutosaver<EventDraft>(DRAFT_ID, {
		...DRAFT_OPTIONS,
		debounceMs: 700
	});

	/** `Date` → ISO, tolerating the Invalid Date that `new Date('x')` returns. */
	function draftISO(value: Date): string {
		const t = value instanceof Date ? value.getTime() : NaN;
		return isNaN(t) ? '' : new Date(t).toISOString();
	}

	/** ISO → `Date`, falling back rather than poisoning the form with NaN. */
	function draftDate(value: unknown, fallback: Date): Date {
		const d = new Date(String(value ?? ''));
		return isNaN(d.getTime()) ? fallback : d;
	}

	/**
	 * Only a same-origin preset path is restorable.
	 *
	 * `blob:` URLs are dead after a reload and remote stock URLs have no bytes
	 * behind them once `selectedImageFile` is gone — restoring either would
	 * show a cover that silently fails to save, which is the same trap the
	 * stock-photo handler above already refuses to set. The leading `[^/]` is
	 * what keeps a tampered `//evil.example` out of `<img src>`.
	 */
	function safeCoverPath(value: unknown): string {
		const s = typeof value === 'string' ? value : '';
		return /^\/[^/]/.test(s) ? s : '';
	}

	/** Pristine form state. `null` until the first paint, so SSR never nags. */
	let draftBaseline: EventDraft | null = null;
	/** A draft found in storage on mount — offered, never auto-applied. */
	let draftOffer: { data: Partial<EventDraft>; savedAt: number } | null = null;
	/** Stops late async hydration from undoing a draft the organizer restored. */
	let draftRestored = false;
	/** True once the event exists server-side: the guard must stand down. */
	let eventCreated = false;

	$: draftSnapshot = {
		eventName,
		description,
		visibility,
		eventType,
		eventCategories: [...eventCategories],
		location,
		physicalAddress,
		timezone,
		locationName,
		startDate: draftISO(startDate),
		endDate: draftISO(endDate),
		startTime,
		endTime,
		isMultiDay,
		eventDays: eventDays.map((d) => ({
			dayNumber: d.dayNumber,
			label: d.label,
			date: draftISO(d.date),
			startTime: d.startTime,
			endTime: d.endTime
		})),
		registrationType,
		maxAttendees,
		waitlistEnabled,
		expectedGuestCount,
		roughBudget,
		showAttendeeCount,
		publicGuestListEnabled,
		postEventFeedbackEnabled,
		donationsEnabled,
		ageRestrictionEnabled,
		ageRestrictionMinimumAge,
		giftRegistryEnabled,
		memoriesEnabled,
		promoterEnabled,
		budgetEnabled,
		communityEnabled,
		selectedCollectionId,
		selectedCollectionName,
		themeColorName: selectedColor.name,
		themeFontId: selectedFont.id,
		// An upload/stock pick has no restorable path; record only that one
		// was made, so the restore banner can say the cover needs re-picking
		// instead of quietly dropping it.
		coverPreset: selectedImageFile ? '' : safeCoverPath(eventImageUrl),
		hadCustomCover: selectedImageFile !== null
	} satisfies EventDraft;

	$: isDirty =
		!eventCreated &&
		draftBaseline !== null &&
		JSON.stringify(draftSnapshot) !== JSON.stringify(draftBaseline);

	// Reads state, writes storage. No reactive assignment here, so it cannot
	// feed itself; `schedule` debounces so typing does not hammer the disk.
	$: if (browser && isDirty) draftAutosaver.schedule(draftSnapshot);

	/** Treat the values currently on screen as pristine. */
	async function rebaseDraft() {
		await tick();
		draftBaseline = { ...draftSnapshot };
	}

	/**
	 * Fold a write the ORGANIZER did not make into the baseline.
	 *
	 * The default collection, the browser's timezone and the reverse-geocoded
	 * city all land in form state without anyone touching the form. Counting
	 * them as edits would put a "leave without saving?" modal in front of
	 * someone who opened the page and immediately tapped away.
	 */
	function acceptHydration(patch: Partial<EventDraft>) {
		if (draftBaseline) draftBaseline = { ...draftBaseline, ...patch };
	}

	/**
	 * Put a stored draft back into form state.
	 *
	 * Every field is re-validated on the way in: this data came from
	 * localStorage, which the page does not control and cannot trust.
	 */
	function applyDraft(d: Partial<EventDraft>) {
		if (typeof d.eventName === 'string') eventName = d.eventName;
		if (typeof d.description === 'string') description = d.description;
		// C-13 — coerce through the shared helper and derive the icon, exactly
		// as the AI prefill does. A legacy lowercase draft normalises here.
		visibility = toEventVisibility(d.visibility);
		visibility_icon = visibilityIcon(visibility);
		eventType = d.eventType === 'Physical' || d.eventType === 'Hybrid' ? d.eventType : 'Virtual';
		eventCategories = Array.isArray(d.eventCategories)
			? d.eventCategories.filter((c) => typeof c === 'string')
			: [];
		location = typeof d.location === 'string' ? d.location : '';
		physicalAddress = typeof d.physicalAddress === 'string' ? d.physicalAddress : '';
		if (d.timezone) timezone = d.timezone;
		if (d.locationName) locationName = d.locationName;
		startDate = draftDate(d.startDate, startDate);
		endDate = draftDate(d.endDate, endDate);
		if (d.startTime) startTime = d.startTime;
		if (d.endTime) endTime = d.endTime;
		isMultiDay = d.isMultiDay === true;
		eventDays = Array.isArray(d.eventDays)
			? d.eventDays.map((day, i) => ({
				dayNumber: typeof day?.dayNumber === 'number' ? day.dayNumber : i + 1,
				label: typeof day?.label === 'string' ? day.label : `Day ${i + 1}`,
				date: draftDate(day?.date, new Date(startDate.getTime() + i * 86400000)),
				startTime: typeof day?.startTime === 'string' ? day.startTime : '9:00 AM',
				endTime: typeof day?.endTime === 'string' ? day.endTime : '5:00 PM'
			}))
			: [];
		registrationType = d.registrationType === 'PAID' ? 'PAID' : 'FREE';
		maxAttendees = typeof d.maxAttendees === 'number' ? d.maxAttendees : null;
		waitlistEnabled = d.waitlistEnabled === true;
		expectedGuestCount = typeof d.expectedGuestCount === 'number' ? d.expectedGuestCount : null;
		roughBudget = typeof d.roughBudget === 'number' ? d.roughBudget : null;
		showAttendeeCount = d.showAttendeeCount !== false;
		publicGuestListEnabled = d.publicGuestListEnabled === true;
		postEventFeedbackEnabled = d.postEventFeedbackEnabled === true;
		donationsEnabled = d.donationsEnabled === true;
		ageRestrictionEnabled = d.ageRestrictionEnabled === true;
		ageRestrictionMinimumAge =
			typeof d.ageRestrictionMinimumAge === 'number' ? d.ageRestrictionMinimumAge : 18;
		giftRegistryEnabled = d.giftRegistryEnabled === true;
		memoriesEnabled = d.memoriesEnabled === true;
		promoterEnabled = d.promoterEnabled === true;
		budgetEnabled = d.budgetEnabled === true;
		communityEnabled = d.communityEnabled === true;
		if (typeof d.selectedCollectionId === 'string') selectedCollectionId = d.selectedCollectionId;
		if (d.selectedCollectionName) selectedCollectionName = d.selectedCollectionName;
		// A theme that no longer exists resolves to null — keep the current one
		// rather than rendering an event with no colour tokens at all.
		const theme = findTheme(d.themeColorName);
		if (theme) selectedColor = theme;
		selectedFont = resolveThemeFont(d.themeFontId);
		const cover = safeCoverPath(d.coverPreset);
		if (cover) {
			eventImageUrl = cover;
			selectedImageFile = null;
			pendingStockDownloadLocation = null;
		}
	}

	async function restoreDraft() {
		const saved = draftOffer;
		if (!saved) return;
		applyDraft(saved.data);
		draftOffer = null;
		draftRestored = true;
		// Getting your own work back is not an edit. Re-baselining here is what
		// keeps the guard quiet until the organizer changes something NEW.
		await rebaseDraft();
		toast.success('Your saved draft is back.');
	}

	function discardDraft() {
		draftOffer = null;
		draftAutosaver.clear();
		// Local only — nothing was sent anywhere, and the copy says so.
		toast.info('Saved draft discarded.');
	}

	onDestroy(() => {
		// A debounced write may still be in flight; land it before letting go.
		// After `clear()` this is a no-op, and on the server `saveDraft` is too.
		draftAutosaver.flush();
		draftAutosaver.dispose();
	});

	onMount(async () => {
		// P0-5 — everything on screen right now is the untouched form. Anything
		// that differs from this from here on is work worth warning about.
		draftBaseline = { ...draftSnapshot };

		// Offer, never auto-apply. Silently overwriting a form the organizer
		// may have opened deliberately fresh is its own kind of data loss, so
		// this only raises a banner and waits.
		const saved = loadDraft<Partial<EventDraft>>(DRAFT_ID, DRAFT_OPTIONS);
		if (saved) draftOffer = saved;

		// Pre-load collections and check for pre-selected collectionId from query params
		try {
			const collections = await getMyCollections();
			const preselectedId = $page.url.searchParams.get('collectionId');
			if (preselectedId && collections.length > 0) {
				const match = collections.find((c: any) => (c._id ?? c.id) === preselectedId);
				if (match) {
					selectedCollectionId = match._id ?? match.id ?? '';
					selectedCollectionName = match.name ?? 'Personal Collection';
				}
			} else if (collections.length > 0 && !draftRestored) {
				// `?collectionId=` is an explicit instruction and still wins; this
				// branch is only a guess, so it must not overwrite a restored draft
				// if the request happened to resolve after the organizer restored.
				const latest = collections[collections.length - 1];
				selectedCollectionId = latest._id ?? latest.id ?? '';
				selectedCollectionName = latest.name ?? 'Personal Collection';
			}
			acceptHydration({ selectedCollectionId, selectedCollectionName });
		} catch (err) {
			// Keep the "Personal Collection" default; the collection menu loads its
			// own list. An explicit `?collectionId=` that couldn't be applied must
			// not be dropped silently, or the event lands in the wrong collection.
			reportNonFatal('create-event:collections-preload', err);
			if ($page.url.searchParams.get('collectionId')) {
				toast.warning("Couldn't load your collections. Choose one from the collection menu before publishing.");
			}
		}

		// Default to browser's canonical IANA timezone immediately (rather than waiting for geolocation)
		if (!timezone) {
			try {
				timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
				if (!locationName || locationName === '...') {
					locationName = describeTimeZone(timezone).city || 'UTC';
				}
			} catch {
				timezone = 'UTC';
			}
			acceptHydration({ timezone, locationName });
		}

		// Get user’s location
		if (navigator.geolocation) {
			navigator.geolocation.getCurrentPosition(async (position) => {
				// P0-5 — a restored draft carries the organizer's own zone and city.
				// This callback can land many seconds later (the permission prompt
				// is modal); it must not quietly undo what they just got back.
				if (draftRestored) return;

				const { latitude, longitude } = position.coords;

				// Only fall back to fixed offset if browser did not report an IANA timezone
				if (!timezone) {
					const offsetMin = new Date().getTimezoneOffset();
					const offsetHours = -(offsetMin / 60);
					const sign = offsetHours >= 0 ? '+' : '-';
					timezone = `GMT${sign}${String(Math.abs(offsetHours)).padStart(2, '0')}:00`;
				}

				// Get city name using reverse geocoding (OpenStreetMap API)
				let city = 'Unknown';
				try {
					const res = await fetch(
						`https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json`
					);
					const data = await res.json();
					city =
						data.address.city ||
						data.address.town ||
						data.address.village ||
						data.address.state ||
						'Unknown';
				} catch (e) {
					city = 'Unknown';
				}
				// Re-checked AFTER the round trip: the organizer may have restored
				// a draft while the reverse lookup was in flight.
				if (draftRestored) return;
				locationName = city;
				acceptHydration({ timezone, locationName });
			});
		} else {
			locationName = 'Unavailable';
			timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
			acceptHydration({ timezone, locationName });
		}
	});

	type StockSelection = { stock: true; url: string; downloadLocation: string | null; author: string; authorUrl: string };

	async function handleImageSelect(e: CustomEvent<File | string | StockSelection>) {
		const val = e.detail;

		// Reset any previous stock selection metadata.
		pendingStockDownloadLocation = null;

		if (val instanceof File) {
			// Organizer uploaded their own file.
			selectedImageFile = val;
			eventImageUrl = URL.createObjectURL(val);
		} else if (typeof val === 'object' && val?.stock) {
			// Unsplash stock photo — import the bytes into our own S3 bucket so we
			// never hotlink at serve time. Remember the download-tracking URL; the
			// download endpoint is pinged after the event is created.
			const previousUrl = eventImageUrl;
			const previousFile = selectedImageFile;
			eventImageUrl = val.url; // instant preview while we fetch the bytes
			pendingStockDownloadLocation = val.downloadLocation;
			selectedImageFile = await stockImageToFile(val.url, 'event-cover');
			if (!selectedImageFile) {
				// Without the bytes the cover cannot be saved; showing a preview
				// that silently won't persist is worse than saying so.
				eventImageUrl = previousUrl;
				selectedImageFile = previousFile;
				pendingStockDownloadLocation = null;
				toast.error("Couldn't import that photo. Please pick another one or upload your own.");
			}
		} else if (typeof val === 'string') {
			// Local preset path (e.g. "/events.png") — shown as-is, not uploaded.
			selectedImageFile = null;
			eventImageUrl = val;
		}
		showImageSelectorModal = false;
	}

	/**
	 * H-75 — the event's timezone is now USED, not just stored.
	 *
	 * This function assembled `"YYYY-MM-DDTHH:mm:00"` and handed it to
	 * `new Date(...)`, which parses a string with no offset as **browser-local**.
	 * So a Lagos-based organizer creating a New York event, selecting
	 * `America/New_York` and typing 7:00 PM, stored `19:00 WAT` = `18:00 UTC`.
	 * The correct instant is `23:00 UTC` — **five hours wrong, at creation.**
	 *
	 * The old body contradicted itself in three lines: one comment said *"Build
	 * a date string in the event's timezone context"* and the next said *"Use
	 * the browser's local timezone (which matches the user's intent)"*. Only the
	 * second was true, and it is the bug.
	 *
	 * `buildZonedInstant` takes the zone as a **required** argument — see
	 * `$lib/utils/eventTime.ts` for why, and for how the offset is derived
	 * without shipping a timezone database.
	 */
	function buildDateTime(date: Date, timeStr: string): string {
		return buildZonedInstant(date, timeStr, resolveEventTimeZone());
	}

	/**
	 * The zone this form is authoring in.
	 *
	 * Falls back to the browser zone only when the form has no explicit zone —
	 * which is the pre-existing behaviour for forms that do not offer a zone
	 * picker, and is correct for them: an organizer editing a session on their
	 * own event means their own clock.
	 */
	function resolveEventTimeZone(): string {
		// H-75 — `timezone` is the zone the organizer PICKED in this form. It
		// was sent to the server and never used to compute the instant; that is
		// the whole finding.
		const explicit = timezone;
		if (explicit) return String(explicit);
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
		} catch {
			return 'UTC';
		}
	}

	function mapEventType(type: string): 'VIRTUAL' | 'PHYSICAL' | 'HYBRID' {
		if (type === 'Physical') return 'PHYSICAL';
		if (type === 'Hybrid') return 'HYBRID';
		return 'VIRTUAL';
	}

	// Returns plain text from rich HTML — used only to detect whether the
	// editor actually contains content (empty editors emit "<p></p>").
	function stripHtmlToText(html: string): string {
		return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
	}

	async function doCreateEvent() {
		submitting = true;
		submitError = '';

		// Validate required fields
		if (!eventName.trim()) {
			submitError = 'Event name is required.';
			submitting = false;
			return;
		}

		try {
			// For multi-day events, compute overall start/end from the days
			let finalStartDateTime = buildDateTime(startDate, startTime);
			let finalEndDateTime = buildDateTime(endDate, endTime);

			if (isMultiDay && eventDays.length > 0) {
				const sortedDays = [...eventDays].sort((a, b) => a.date.getTime() - b.date.getTime());
				finalStartDateTime = buildDateTime(sortedDays[0].date, sortedDays[0].startTime);
				finalEndDateTime = buildDateTime(sortedDays[sortedDays.length - 1].date, sortedDays[sortedDays.length - 1].endTime);
			}

			const payload = {
				title: eventName.trim(),
				description: description && stripHtmlToText(description) ? description.trim() : undefined,
				category: eventCategories[0] ?? 'General',
				eventOrganizerName: $authState.activeProfile?.name ?? $authState.user?.email ?? 'Organizer',
				startDateTime: finalStartDateTime,
				endDateTime: finalEndDateTime,
				timeZone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
				eventType: mapEventType(eventType),
				registrationType,
				// C-13 — `visibility` IS the wire value now. The comparison that
				// used to live here (`=== 'public' ? 'PUBLIC' : 'PRIVATE'`) was the
				// silent failure point: any writer that did not produce exactly the
				// lowercase string fell through to PRIVATE.
				visibility,
				themeColor: selectedColor.name,
				themeFont: selectedFont.id,
				locationDetails: location || physicalAddress ? {
					/**
					 * Platform recognition, from the parsed URL.
					 *
					 * This was `location.includes('zoom.us') ? 'Zoom' :
					 * includes('meet.google.com') ? 'Google Meet' : 'Other'`, which
					 * matched on the raw string — so `evil.com/?x=zoom.us` was
					 * "Zoom" — and knew nothing of Teams or Webex.
					 * `detectMeetingPlatform` keys off `URL.hostname` and covers
					 * both. The backend runs the same check on write and remains the
					 * authority; this is what makes the label correct in the UI
					 * before the round trip.
					 */
					virtual: (eventType === 'Virtual' || eventType === 'Hybrid') && location
						? (() => {
							const detected = detectMeetingPlatform(location);
							return {
								platform: detected?.label ?? 'Online',
								platformKey: detected?.platform ?? 'OTHER',
								meetingLink: detected?.joinUrl ?? location
							};
						})()
						: undefined,
					physical: (eventType === 'Physical' || eventType === 'Hybrid') && physicalAddress
						? { venueName: physicalAddress, venueAddress: physicalAddress, resolvedAddress: { lat: 0, lng: 0, formatted_address: physicalAddress } }
						: undefined,
				} : undefined,
				maxAttendees: maxAttendees ?? undefined,
				waitlistEnabled,
				donationsEnabled,
				publicGuestListEnabled,
				pageSettings: {
					showAttendeeCount,
					showAttendeeNames: publicGuestListEnabled,
					showCoOrganizers: true,
				},
				postEventFeedbackEnabled,
				collectionId: selectedCollectionId || undefined,
				isMultiDay,

				// ── Celebration layer ────────────────────────────────────
				// `guestContributions.enabled` is sent ALONGSIDE the master
				// `donationsEnabled` flag: the server requires both to be true
				// before it will take a guest's money, so flipping only one
				// here would produce a toggle that looks on and does nothing.
				guestContributions: { enabled: donationsEnabled },
				ageRestriction: {
					enabled: ageRestrictionEnabled,
					minimumAge: Math.max(13, Math.min(99, Math.round(ageRestrictionMinimumAge || 18))),
					verificationMethod: 'SELF_DECLARED' as const,
				},
				giftRegistry: { enabled: giftRegistryEnabled, showOnPublicPage: true },
				memories: { enabled: memoriesEnabled },
				budget: {
					// GAP 5 — typing a budget in the capacity step IS turning
					// budgeting on. Making them tick a second box elsewhere to see
					// the number they just entered would be busywork.
					enabled: budgetEnabled || roughBudget !== null || expectedGuestCount !== null,
					expectedGuestCount: expectedGuestCount ?? undefined,
					// Major units in the UI, integer kobo on the wire — the same
					// contract as every other amount on the platform.
					estimatedTotalKobo: roughBudget !== null ? majorToKobo(roughBudget) : undefined,
				},
				promoter: { enabled: promoterEnabled },
				communityEnabled,
			};

			const result = await createEvent(payload);
			const eventId = result.eventId;

			// P0-5 — the work is on the server now, so the local copy is the
			// stale one. Dropping it and standing the guard down HERE, before
			// the photo upload and the redirect, is what stops a successful
			// creation from ending in "Leave without saving?" — and stops the
			// next visit from offering to restore an event that already exists.
			eventCreated = true;
			draftAutosaver.clear();

			void trackUserAction('event_created', { delayMs: 2500 });

			if (communityEnabled) {
				try {
					const { enableEventCommunity } = await import('$lib/services/event.services');
					await enableEventCommunity(eventId);
				} catch (e) {
					console.warn('Failed to enable event community:', e);
				}
			}

			// Upload the chosen event image (display picture) now that we have an
			// eventId. Preset gallery picks (string paths) are skipped.
			if (selectedImageFile) {
				try {
					await uploadEventPhoto(eventId, selectedImageFile, 'DISPLAY');
					// The photo is now genuinely "used", so this is the correct moment
					// to notify Unsplash (guideline compliance). Fires at most once per
					// created event — never while the organizer browses thumbnails.
					if (pendingStockDownloadLocation) {
						triggerStockImageDownload(pendingStockDownloadLocation);
					}
				} catch (e) {
					console.warn('Failed to upload event image:', e);
					// Non-critical — event was still created; image can be added later.
				}
			}

			// GAP 3 — an enabled registry with nothing in it is a dead tab, so
			// create the registry itself here rather than making the organizer
			// find a second "create" button. Best-effort: the event is already
			// created, and the Gifts tab offers the same action if this fails.
			if (giftRegistryEnabled) {
				try {
					const { createWishlist } = await import('$lib/services/wishlist.services');
					await createWishlist({
						eventId,
						scopeType: 'EVENT',
						title: `${eventName.trim()} Registry`
					});
				} catch (e) {
					console.warn('Failed to create the gift registry:', e);
				}
			}

			// If multi-day, create the event days
			if (isMultiDay && eventDays.length > 0) {
				try {
					const dayPayloads: EventDayPayload[] = eventDays.map((d) => ({
						dayNumber: d.dayNumber,
						label: d.label,
						date: d.date.toISOString(),
						startTime: buildDateTime(d.date, d.startTime),
						endTime: buildDateTime(d.date, d.endTime),
						checkinEnabled: true,
					}));
					await bulkReplaceEventDays(eventId, dayPayloads);
				} catch (e) {
					console.warn('Failed to create event days:', e);
					// Non-critical — event was still created
				}
			}

			setEventTheme(eventId, selectedColor);

			const params = new URLSearchParams({
				from: 'event',
				eventName: eventName.trim(),
				redirect: `/events/${eventId}`,
			});
			goto(`/welcome?${params.toString()}`);
		} catch (e: any) {
			submitError = e.message ?? 'Failed to create event';
			submitting = false;
		}
	}

	async function handleCreateEvent() {
		// Validate required fields before proceeding (for both logged-in and non-logged-in users)
		submitError = '';
		if (!eventName.trim()) {
			submitError = 'Event name is required.';
			return;
		}

		if ($isAuthenticated) {
			await doCreateEvent();
		} else {
			// Signing in can bounce through /auth/2fa, which unmounts this page
			// before the debounce timer fires. Put the draft on disk first so
			// the form is waiting for them when they come back.
			draftAutosaver.flush();
			showAuthModal = true;
		}
	}

	async function onAuthenticated() {
		showAuthModal = false;
		await doCreateEvent();
	}

	const arrowDown = `<svg width="12" height="11" viewBox="0 0 12 11" fill="none" xmlns="http://www.w3.org/2000/svg">
		<path d="M10.375 1.45312C11.025 2.11929 11.1698 3.08309 10.7324 3.91016L7.76367 9.55273V9.55176C7.40021 10.2466 6.68362 10.6797 5.89844 10.6797C5.1133 10.6797 4.39768 10.2465 4.03418 9.55176L4.0332 9.55273L1.06348 3.91016L1.06445 3.90918C0.894635 3.59018 0.813477 3.25368 0.813477 2.91699C0.813602 2.38016 1.02379 1.86187 1.42188 1.45312C2.07284 0.78615 3.03705 0.625109 3.86914 1.04102L5.44629 1.83008C5.68943 1.95165 5.97862 1.96677 6.2373 1.875L6.3457 1.8291L7.92773 1.04102C8.7598 0.625179 9.72406 0.786179 10.375 1.45312ZM9.87793 2.92188C9.87779 2.64494 9.749 2.39777 9.58105 2.22559H9.58008C9.33125 1.96847 8.89638 1.79125 8.41602 2.0293V2.02832L6.83887 2.81738C6.32024 3.07436 5.71969 3.10672 5.18066 2.91406L4.95312 2.81738L3.37598 2.02832H3.375C2.89624 1.78694 2.46182 1.96735 2.21191 2.22559C1.96027 2.48567 1.78887 2.92017 2.03809 3.39453L5.00781 9.03711L5.08105 9.15723C5.2681 9.4218 5.56282 9.57422 5.89355 9.57422C6.22429 9.5742 6.51902 9.42182 6.70605 9.15723L6.7793 9.03711L9.75781 3.39551C9.84523 3.229 9.87793 3.06831 9.87793 2.92188Z" fill="currentColor" stroke="currentColor" stroke-width="0.375"/>
		<rect x="5.31348" y="5.6875" width="3.375" height="1.125" rx="0.5625" transform="rotate(-90 5.31348 5.6875)" fill="currentColor" stroke="currentColor" stroke-width="0.375"/>
		</svg>`;
</script>

<AILoadingOverlay visible={aiLoading} message={aiLoading ? 'Generating your event with AI...' : ''} />

<div
	class="theme-scope relative flex flex-col md:flex-row min-h-screen overflow-auto"
	style="background-color: {selectedColor.bg}; color: {selectedColor.text}; {themeFontStyle(selectedFont)}"
>
	<!-- Premium theme artwork (Default light rays, brand glows) — live preview -->
	<ThemeBackdrop theme={selectedColor} />

	<!-- One image picker for both layouts: two instances meant two Unsplash
	     requests per open (against a 50/hr limit) and duplicate input ids. -->
	<ImageSelectorModal bind:open={showImageSelectorModal} on:select={handleImageSelect} />

	<!-- Sidebar -->

	<div class="relative z-30 md:w-[117px]">
		<Sidebar background_color={selectedColor.bg} />
	</div>

	<!-- Main Content -->
	<main class="relative mb-[106px] flex-1 md:mb-0 md:p-5 lg:flex lg:gap-15 lg:p-15">
		<!-- Left Panel -->
		<div class="hidden w-full max-w-[450px] space-y-6 lg:block">
			<!-- Image -->
			<div class="relative w-full overflow-hidden rounded-xl">
				<button
					class="group relative block w-full cursor-pointer"
					on:click={() => (showImageSelectorModal = !showImageSelectorModal)}
					aria-label="Change event cover image"
				>
					<img src={eventImageUrl} alt="" class="w-full" />
					<!-- Always-visible affordance so organizers know the cover is editable -->
					<span
						class="pointer-events-none absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm"
					>
						<Icon icon="mdi:image-edit-outline" class="text-sm" />
						Change image
					</span>
					<!-- Richer hint on hover -->
					<span
						class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-white opacity-0 transition-all duration-200 group-hover:bg-black/35 group-hover:opacity-100"
					>
						<Icon icon="mdi:tray-arrow-up" class="text-3xl" />
						<span class="text-sm font-medium">Upload or choose a cover</span>
					</span>
				</button>
			</div>

			<div class="space-y-4">
				<!-- Theme -->
				<div
					class="relative"
					use:clickOutside={() => {
						showThemeModal = false;
					}}
				>
					<button
						class="flex w-full items-center justify-between rounded-[9px] px-4 py-3"
						style="background-color: {selectedColor.cover};"
						on:click={() => (showThemeModal = !showThemeModal)}
					>
						<div class="flex items-center gap-2">
							<span
								class="mb-1 flex h-[36.75px] w-[54px] items-center justify-center rounded-md text-base font-semibold ring-1 ring-black/10"
								style="background: {themeSwatch(selectedColor)}; color: {selectedColor.text}; font-family: {selectedFont.display}; font-synthesis: none;"
								aria-hidden="true"
							>
								Ag
							</span>
							<div class="text-left">
								<div class="text-xs" style="color: {selectedColor.lightText};">Theme</div>
								<div class="font-semibold capitalize">{selectedColor.name} · {selectedFont.label}</div>
							</div>
						</div>
						<div aria-label="change theme" style="color: {selectedColor.lightText}">
							<svg
								width="14"
								height="14"
								viewBox="0 0 14 14"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M7.49329 2.20342L1.58329 8.11342C1.35829 8.33842 1.13329 8.78092 1.08829 9.10342L0.765788 11.3609C0.645788 12.1784 1.22329 12.7484 2.04079 12.6359L4.29829 12.3134C4.61329 12.2684 5.05579 12.0434 5.28829 11.8184L11.1983 5.90842C12.2183 4.88842 12.6983 3.70342 11.1983 2.20342C9.69829 0.703422 8.51329 1.18342 7.49329 2.20342Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M7.49329 2.20342L1.58329 8.11342C1.35829 8.33842 1.13329 8.78092 1.08829 9.10342L0.765788 11.3609C0.645788 12.1784 1.22329 12.7484 2.04079 12.6359L4.29829 12.3134C4.61329 12.2684 5.05579 12.0434 5.28829 11.8184L11.1983 5.90842C12.2183 4.88842 12.6983 3.70342 11.1983 2.20342C9.69829 0.703422 8.51329 1.18342 7.49329 2.20342Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M7.49329 2.20342L1.58329 8.11342C1.35829 8.33842 1.13329 8.78092 1.08829 9.10342L0.765788 11.3609C0.645788 12.1784 1.22329 12.7484 2.04079 12.6359L4.29829 12.3134C4.61329 12.2684 5.05579 12.0434 5.28829 11.8184L11.1983 5.90842C12.2183 4.88842 12.6983 3.70342 11.1983 2.20342C9.69829 0.703422 8.51329 1.18342 7.49329 2.20342Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M6.64453 3.05469C7.14703 4.84719 8.54953 6.24969 10.3495 6.75969"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M6.64453 3.05469C7.14703 4.84719 8.54953 6.24969 10.3495 6.75969"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M6.64453 3.05469C7.14703 4.84719 8.54953 6.24969 10.3495 6.75969"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<rect x="8.625" y="12.125" width="4.5" height="0.75" fill="currentColor" />
								<rect
									x="8.625"
									y="12.125"
									width="4.5"
									height="0.75"
									stroke="currentColor"
									stroke-width="0.75"
								/>
								<rect
									x="8.625"
									y="12.125"
									width="4.5"
									height="0.75"
									stroke="currentColor"
									stroke-width="0.75"
								/>
								<rect
									x="8.625"
									y="12.125"
									width="4.5"
									height="0.75"
									stroke="currentColor"
									stroke-width="0.75"
								/>
							</svg>
						</div>
					</button>
					<ThemeModal
						bind:open={showThemeModal}
						bind:selectedFont
						bind:selectedColor
					/>
				</div>

				<!-- AI & Settings -->
				<div
					class="relative"
					use:clickOutside={() => {
						showAIModal = false;
					}}
				>
					<button
						class="flex w-full items-center gap-2 rounded-[9px] px-4 py-3 text-left"
						style="background-color: {selectedColor.cover};"
						on:click={() => openAIAssistant('desktop')}
					>
						<div
							class="flex h-[34.75px] w-[54px] items-center justify-center rounded-[3.75px]"
							style="background-color: {selectedColor.smallCover}; color: {selectedColor.text}"
						>
							<svg
								width="22"
								height="22"
								viewBox="0 0 22 22"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M20.3271 1.90412C20.4297 2.12656 20.6033 2.30297 20.8321 2.40268L21.7869 2.81687C22.071 2.94727 22.071 3.33844 21.7869 3.46883L20.84 3.88302C20.6112 3.98273 20.4297 4.15915 20.335 4.38159L19.5853 6.08437C19.4512 6.35281 19.0488 6.35281 18.9147 6.08437L18.165 4.38159C18.0624 4.15915 17.8888 3.98273 17.6599 3.88302L16.7131 3.46883C16.429 3.33844 16.429 2.94727 16.7131 2.81687L17.6599 2.40268C17.8888 2.30297 18.0703 2.12656 18.165 1.90412L18.9147 0.201341C19.0488 -0.0671137 19.4512 -0.0671137 19.5853 0.201341L20.3271 1.90412ZM10.987 2.48647C11.0605 2.63944 11.1832 2.76182 11.3467 2.83066L12.0253 3.11365C12.2296 3.20543 12.2296 3.47314 12.0253 3.56492L11.3467 3.84791C11.1832 3.91675 11.0523 4.03913 10.987 4.1921L10.4555 5.36232C10.3574 5.54589 10.0712 5.54589 9.97307 5.36232L9.44169 4.1921C9.36807 4.03913 9.24542 3.91675 9.08191 3.84791L8.40329 3.56492C8.19893 3.47314 8.19893 3.20543 8.40329 3.11365L9.08191 2.83066C9.24542 2.76182 9.37624 2.63944 9.44169 2.48647L9.97307 1.31624C10.0712 1.13268 10.3574 1.13268 10.4555 1.31624L10.987 2.48647ZM1.57143 18.8571L0.265179 20.1356C-0.0883929 20.4901 -0.0883929 21.0574 0.265179 21.4119L0.587321 21.735C0.933036 22.0896 1.50661 22.0896 1.85232 21.7272L3.14286 20.4329L3.14066 20.4307L14.1429 9.42856L15.4582 8.11854C15.7996 7.76898 15.7996 7.14489 15.4582 6.80271L15.1985 6.54232C14.8497 6.20016 14.1429 6.28571 13.75 6.67856L1.57143 18.8571ZM18.8184 11.2338C18.6586 11.1568 18.5324 11.0285 18.4567 10.8574L17.9183 9.58256C17.8174 9.37725 17.5313 9.37725 17.4389 9.58256L16.9004 10.8574C16.8331 11.0199 16.6985 11.1568 16.5387 11.2338L15.8657 11.5419C15.6638 11.6445 15.6638 11.9355 15.8657 12.0295L16.5387 12.3376C16.6985 12.4146 16.8247 12.5429 16.9004 12.714L17.4389 13.9888C17.5397 14.1941 17.8258 14.1941 17.9183 13.9888L18.4567 12.714C18.524 12.5515 18.6586 12.4146 18.8184 12.3376L19.4914 12.0295C19.6933 11.9269 19.6933 11.6359 19.4914 11.5419L18.8184 11.2338ZM7.85714 9.42856C8.29109 9.42856 8.64286 9.0768 8.64286 8.64285C8.64286 8.2089 8.29109 7.85713 7.85714 7.85713C7.42319 7.85713 7.07143 8.2089 7.07143 8.64285C7.07143 9.0768 7.42319 9.42856 7.85714 9.42856ZM22 8.64285C22 9.0768 21.6482 9.42856 21.2143 9.42856C20.7803 9.42856 20.4286 9.0768 20.4286 8.64285C20.4286 8.2089 20.7803 7.85713 21.2143 7.85713C21.6482 7.85713 22 8.2089 22 8.64285ZM13.3571 1.57143C13.7911 1.57143 14.1429 1.21966 14.1429 0.785715C14.1429 0.351774 13.7911 2.04305e-06 13.3571 2.04305e-06C12.9232 2.04305e-06 12.5714 0.351774 12.5714 0.785715C12.5714 1.21966 12.9232 1.57143 13.3571 1.57143ZM14.1429 14.9286C14.1429 15.3625 13.7911 15.7143 13.3571 15.7143C12.9232 15.7143 12.5714 15.3625 12.5714 14.9286C12.5714 14.4946 12.9232 14.1428 13.3571 14.1428C13.7911 14.1428 14.1429 14.4946 14.1429 14.9286Z"
									fill="currentColor"
								/>
							</svg>
						</div>
						<div>
							<div class="text-xs" style="color: {selectedColor.lightText};">Create Event</div>
							<div class="font-semibold">Generate with AI</div>
						</div>
					</button>
					<AIModal open={showAIModal} on:generate={handleAIGenerate} on:loading={handleAILoading} on:error={handleAIError} />
				</div>

				<div
					class="relative"
					use:clickOutside={() => {
						showSettingsModal = false;
					}}
				>
					<button
						class="flex w-full items-center gap-2 rounded-[9px] px-4 py-3 text-left"
						style="background-color: {selectedColor.cover};"
						on:click={() => (showSettingsModal = !showSettingsModal)}
					>
						<div
							class="flex h-[34.75px] w-[54px] items-center justify-center rounded-[3.75px]"
							style="background-color: {selectedColor.smallCover}; color: {selectedColor.lightText}"
						>
							<svg
								width="22"
								height="24"
								viewBox="0 0 22 24"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M4.93237 5.38691L4.75001 6.1144L4.93237 5.38691ZM8.30692 3.43861L7.58572 3.23279L8.30692 3.43861ZM2.23886 10.0522L2.77771 9.53053L2.23886 10.0522ZM2.23886 13.9488L1.70001 13.4271H1.70001L2.23886 13.9488ZM4.93237 18.6141L5.11472 19.3416L4.93237 18.6141ZM8.30692 20.5624L7.58572 20.7682L8.30692 20.5624ZM13.6939 20.5624L14.4151 20.7682L13.6939 20.5624ZM17.0685 18.6141L17.2509 17.8866L17.0685 18.6141ZM19.762 13.9488L19.2232 14.4705V14.4705L19.762 13.9488ZM19.762 10.0522L19.2232 9.53053V9.53053L19.762 10.0522ZM17.0685 5.38691L16.8861 4.65942L17.0685 5.38691ZM13.6939 3.43861L14.4151 3.23279L13.6939 3.43861ZM4.93237 5.38691L4.75001 6.1144C6.60892 6.58036 8.50221 5.48727 9.02813 3.64443L8.30692 3.43861L7.58572 3.23279C7.28195 4.29719 6.18841 4.92855 5.11472 4.65942L4.93237 5.38691ZM2.23886 10.0522L2.77771 9.53053C1.34244 8.048 2.74847 5.61269 4.75001 6.1144L4.93237 5.38691L5.11472 4.65942C1.64939 3.79079 -0.784913 8.00712 1.70001 10.5739L2.23886 10.0522ZM2.23886 13.9488L2.77771 14.4705C4.11069 13.0936 4.11069 10.9074 2.77771 9.53053L2.23886 10.0522L1.70001 10.5739C2.46993 11.3691 2.46992 12.6319 1.70001 13.4271L2.23886 13.9488ZM4.93237 18.6141L4.75001 17.8866C2.74847 18.3883 1.34244 15.953 2.77771 14.4705L2.23886 13.9488L1.70001 13.4271C-0.784914 15.9939 1.64939 20.2102 5.11472 19.3416L4.93237 18.6141ZM8.30692 20.5624L9.02813 20.3566C8.50221 18.5137 6.60892 17.4207 4.75001 17.8866L4.93237 18.6141L5.11472 19.3416C6.18841 19.0725 7.28195 19.7038 7.58572 20.7682L8.30692 20.5624ZM13.6939 20.5624L12.9727 20.3566C12.4065 22.3408 9.59441 22.3408 9.02813 20.3566L8.30692 20.5624L7.58572 20.7682C8.56613 24.2036 13.4347 24.2036 14.4151 20.7682L13.6939 20.5624ZM17.0685 18.6141L17.2509 17.8866C15.3919 17.4207 13.4987 18.5137 12.9727 20.3566L13.6939 20.5624L14.4151 20.7682C14.7189 19.7038 15.8125 19.0725 16.8861 19.3416L17.0685 18.6141ZM19.762 13.9488L19.2232 14.4705C20.6584 15.953 19.2524 18.3883 17.2509 17.8866L17.0685 18.6141L16.8861 19.3416C20.3515 20.2102 22.7858 15.9939 20.3009 13.4271L19.762 13.9488ZM19.762 10.0522L19.2232 9.53053C17.8902 10.9074 17.8902 13.0936 19.2232 14.4705L19.762 13.9488L20.3009 13.4271C19.5309 12.6319 19.5309 11.3691 20.3009 10.5739L19.762 10.0522ZM17.0685 5.38691L17.2509 6.1144C19.2524 5.61269 20.6584 8.048 19.2232 9.53053L19.762 10.0522L20.3009 10.5739C22.7858 8.00712 20.3515 3.79079 16.8861 4.65942L17.0685 5.38691ZM13.6939 3.43861L12.9727 3.64443C13.4987 5.48727 15.3919 6.58036 17.2509 6.1144L17.0685 5.38691L16.8861 4.65942C15.8125 4.92855 14.7189 4.29719 14.4151 3.23279L13.6939 3.43861ZM13.6939 3.43861L14.4151 3.23279C13.4347 -0.202596 8.56613 -0.202595 7.58572 3.23279L8.30692 3.43861L9.02813 3.64443C9.59441 1.66019 12.4065 1.66019 12.9727 3.64443L13.6939 3.43861ZM8.00043 12.0005H7.25043C7.25043 14.0716 8.92937 15.7505 11.0004 15.7505V15.0005V14.2505C9.75779 14.2505 8.75043 13.2431 8.75043 12.0005H8.00043ZM11.0004 15.0005V15.7505C13.0715 15.7505 14.7504 14.0716 14.7504 12.0005H14.0004H13.2504C13.2504 13.2431 12.2431 14.2505 11.0004 14.2505V15.0005ZM14.0004 12.0005H14.7504C14.7504 9.92944 13.0715 8.2505 11.0004 8.2505V9.0005V9.7505C12.2431 9.7505 13.2504 10.7579 13.2504 12.0005H14.0004ZM11.0004 9.0005V8.2505C8.92937 8.2505 7.25043 9.92944 7.25043 12.0005H8.00043H8.75043C8.75043 10.7579 9.75779 9.7505 11.0004 9.7505V9.0005Z"
									fill="currentColor"
								/>
							</svg>
						</div>
						<div>
							<div class="text-xs" style="color: {selectedColor.lightText};">Action</div>
							<div class="font-semibold">Quick Settings</div>
						</div>
					</button>
					<SettingsModal
						open={showSettingsModal}
						bind:showAttendeeCount
						bind:publicGuestListEnabled
						bind:postEventFeedbackEnabled
						bind:waitlistEnabled
						bind:donationsEnabled
						bind:ageRestrictionEnabled
						bind:ageRestrictionMinimumAge
						bind:giftRegistryEnabled
						bind:memoriesEnabled
						bind:promoterEnabled
						bind:budgetEnabled
						bind:communityEnabled
					/>
				</div>
			</div>
		</div>

		<!-- Right Panel: Create Event Form -->
		<div class="w-full space-y-5 p-6 lg:max-w-2xl lg:p-0">
			<!--
				P0-5 — the restore offer is a BANNER, not a dialog.
				A modal on load would be the second thing in a row that takes the
				page away from the organizer, and it would block the one case we
				must support: opening this screen to start something genuinely
				new. This sits in the flow and can simply be ignored.
			-->
			{#if draftOffer}
				<div
					class="flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
					style="background-color: {selectedColor.cover}; border: 1px solid {selectedColor.toggle};"
					role="status"
					aria-live="polite"
				>
					<div class="flex items-start gap-3">
						<Icon
							icon="mdi:history"
							width="22"
							class="mt-0.5 flex-shrink-0"
							style="color: {selectedColor.lightText};"
							aria-hidden="true"
						/>
						<div class="min-w-0">
							<p class="text-sm font-semibold">
								We saved your progress from {describeDraftAge(draftOffer.savedAt)}
							</p>
							<p class="mt-0.5 text-xs leading-relaxed" style="color: {selectedColor.lightText};">
								{#if draftOffer.data.hadCustomCover}
									Restore it to pick up where you left off. Cover photos aren't part of a
									draft, so you'll need to choose yours again.
								{:else}
									Restore it to pick up where you left off, or discard it and start fresh.
								{/if}
							</p>
						</div>
					</div>
					<div class="flex flex-shrink-0 items-center gap-2">
						<button
							type="button"
							class="min-h-[44px] flex-1 rounded-xl px-4 text-sm font-medium transition-opacity hover:opacity-80 sm:flex-none"
							style="background-color: {selectedColor.smallCover}; color: {selectedColor.text};"
							on:click={discardDraft}
						>
							Discard
						</button>
						<button
							type="button"
							class="min-h-[44px] flex-1 rounded-xl px-4 text-sm font-semibold transition-opacity hover:opacity-90 sm:flex-none"
							style="background-color: {selectedColor.button}; color: {selectedColor.buttonText};"
							on:click={restoreDraft}
						>
							Restore draft
						</button>
					</div>
				</div>
			{/if}

			<!-- Collection & Visibility -->
			<div class="flex items-center justify-between text-sm">
				<div
					class="relative"
					use:clickOutside={() => {
						openCollectionModal = false;
					}}
				>
					<button
						class="flex items-center gap-1 rounded-[9.75px] px-3 py-2 font-medium"
						style="background-color: {selectedColor.cover};"
						on:click={() => (openCollectionModal = !openCollectionModal)}
					>
						<img src="/rondwell-attendee.png" alt="profile icon" class="inline h-5 w-5 rounded-full" />
						<span class="">{selectedCollectionName}</span>
						<span>{@html arrowDown}</span>
					</button>
					<CollectionModal
						open={openCollectionModal}
						on:select={(e) => {
							selectedCollectionId = e.detail.id;
							selectedCollectionName = e.detail.label;
							openCollectionModal = false;
						}}
					/>
				</div>
				<div
					class="relative"
					use:clickOutside={() => {
						openVisibilityModal = false;
					}}
				>
					<button
						class="flex items-center gap-1 rounded-[9.75px] px-3 py-2 font-medium"
						style="background-color: {selectedColor.cover};"
						on:click={() => (openVisibilityModal = !openVisibilityModal)}
					>
						<Icon
							icon={visibility_icon}
							class="text-xl font-light"
							style="color: {selectedColor.lightText}"
						/>
						<!-- C-13 — the pill renders a DERIVED label. -->
					<div class="">{visibilityLabel(visibility)}</div>
						<span>{@html arrowDown}</span>
					</button>
					<VisibilityModal bind:open={openVisibilityModal} bind:visibility bind:visibility_icon />
				</div>
			</div>

			<!-- Event Name -->
			<input
				type="text"
				bind:value={eventName}
				placeholder="Event Name *"
				required
				class="theme-display w-full bg-transparent py-1.5 text-4xl font-semibold focus:outline-none"
				style="--placeholder-color: {selectedColor.lightText}; color: {selectedColor.lightText}"
			/>
			{#if submitError && !eventName.trim()}
				<p class="text-sm text-red-500">Event name is required</p>
			{/if}

			<div class="relative h-[360px] w-full overflow-hidden rounded-xl lg:hidden">
				<button
					class="group relative block h-full w-full cursor-pointer"
					on:click={() => (showImageSelectorModal = !showImageSelectorModal)}
					aria-label="Change event cover image"
				>
					<img src={eventImageUrl} alt="" class="h-full w-full object-cover" />
					<!-- Always-visible affordance so organizers know the cover is editable -->
					<span
						class="pointer-events-none absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm"
					>
						<Icon icon="mdi:image-edit-outline" class="text-sm" />
						Change image
					</span>
					<!-- Richer hint on hover/tap -->
					<span
						class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-white opacity-0 transition-all duration-200 group-hover:bg-black/35 group-hover:opacity-100"
					>
						<Icon icon="mdi:tray-arrow-up" class="text-3xl" />
						<span class="text-sm font-medium">Upload or choose a cover</span>
					</span>
				</button>
			</div>

			<!-- Date & Time -->
			<div class="flex w-full flex-col gap-4">
				<div
					class="w-full rounded-[9.75px] px-4 py-3"
					style="background-color: {selectedColor.cover}; overflow: visible;"
				>
					<!-- Multi-Day Toggle Row -->
					<div class="mb-3 flex items-center justify-between">
						<div class="flex items-center gap-2">
							<Icon icon="mdi:calendar-multiple" class="text-lg" style="color: {selectedColor.lightText}" />
							<span class="text-sm font-medium">Multi-Day Event</span>
						</div>
						<label class="inline-flex cursor-pointer items-center">
							<input type="checkbox" class="peer sr-only" bind:checked={isMultiDay}
								on:change={() => {
									if (isMultiDay && eventDays.length === 0) {
										eventDays = [
											{ dayNumber: 1, label: 'Day 1', date: new Date(startDate), startTime, endTime },
											{ dayNumber: 2, label: 'Day 2', date: new Date(startDate.getTime() + 86400000), startTime: '9:00 AM', endTime: '5:00 PM' },
										];
									} else if (!isMultiDay) {
										// When turning off, use Day 1's values as the single-day values
										if (eventDays.length > 0) {
											startDate = eventDays[0].date;
											startTime = eventDays[0].startTime;
											endDate = eventDays[0].date;
											endTime = eventDays[0].endTime;
										}
										eventDays = [];
									}
								}}
							/>
							<div
								class="peer relative h-5 w-9 rounded-full peer-focus:outline-none after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-4"
								style="background-color: {isMultiDay ? selectedColor.text : selectedColor.toggle}"
							></div>
						</label>
					</div>

					{#if !isMultiDay}
					<!-- Single-Day: Start/End Pickers -->
					<div class="flex justify-between">
						<div class="flex w-full max-w-[70px] flex-col items-start">
							<div class="flex items-center space-x-2">
								<span class="h-[11.25px] w-[11.25px] rounded-full" style="background-color: {selectedColor.smallCover};"></span>
								<span class="font-medium">Start</span>
							</div>
							<div class="ml-1 h-8 border-2 border-dashed" style="border-color: {selectedColor.smallCover};"></div>
							<div class="flex items-center space-x-2">
								<span class="h-[11.25px] w-[11.25px] rounded-full border" style="border-color: {selectedColor.smallCover};"></span>
								<span class="font-medium">End</span>
							</div>
						</div>
						<div class="flex w-full max-w-[243px] flex-col items-center space-x-4">
							<div class="grid w-full grid-cols-2 items-center gap-2">
								<div class="relative w-full" use:clickOutside={() => (openStartDatePickerModal = false)}>
									<button on:click={async () => { openStartDatePickerModal = !openStartDatePickerModal; await tick(); scrollToId('date'); }}
										class="rounded-t-r w-full p-2 text-sm font-semibold"
										style="background-color: {selectedColor.smallCover}; border-top-left-radius: 9.75px;"
									><p class="mr-auto w-fit">{formatDate(startDate)}</p></button>
									<DatePickerModal open={openStartDatePickerModal} bind:selectedDate={startDate} />
								</div>
								<div class="relative w-full" use:clickOutside={() => (openStartTimeModal = false)}>
									<button on:click={async () => { openStartTimeModal = !openStartTimeModal; await tick(); scrollToId('time'); }}
										class="w-full p-2 text-sm font-semibold"
										style="background-color: {selectedColor.smallCover}; border-top-right-radius: 9.75px;"
									><p class="ml-auto w-fit">{startTime}</p></button>
									<TimeModal open={openStartTimeModal} bind:selectedTime={startTime} />
								</div>
								<div class="relative w-full" use:clickOutside={() => (openEndDatePickerModal = false)}>
									<button on:click={async () => { openEndDatePickerModal = !openEndDatePickerModal; await tick(); scrollToId('date'); }}
										class="w-full p-2 text-sm font-semibold"
										style="background-color: {selectedColor.smallCover}; border-bottom-left-radius: 9.75px;"
									><p class="mr-auto w-fit">{formatDate(endDate)}</p></button>
									<DatePickerModal open={openEndDatePickerModal} bind:selectedDate={endDate} {startDate} />
								</div>
								<div class="relative w-full" use:clickOutside={() => (openEndTimeModal = false)}>
									<button on:click={async () => { openEndTimeModal = !openEndTimeModal; await tick(); scrollToId('time'); }}
										class="w-full p-2 text-sm font-semibold"
										style="background-color: {selectedColor.smallCover}; border-bottom-right-radius: 9.75px;"
									><p class="ml-auto w-fit">{endTime}</p></button>
									<TimeModal open={openEndTimeModal} bind:selectedTime={endTime} referenceTime={startTime} />
								</div>
							</div>
						</div>
					</div>

					{:else}
					<!-- Multi-Day: Inline Day Builder -->
					<div class="space-y-2" style="overflow: visible;">
						{#each eventDays as day, i}
						<div class="rounded-lg p-3" style="background-color: {selectedColor.smallCover}; overflow: visible; position: relative; z-index: {eventDays.length - i};">
							<div class="mb-2 flex items-center justify-between">
								<input
									type="text"
									bind:value={day.label}
									class="w-[140px] rounded border px-2 py-1 text-sm font-medium focus:outline-none"
									style="background-color: {selectedColor.bg}; border-color: {selectedColor.toggle}; color: {selectedColor.text};"
									placeholder="Day {day.dayNumber}"
								/>
								{#if eventDays.length > 2}
								<button class="rounded p-1 hover:opacity-70" style="color: {selectedColor.lightText};" on:click={() => {
									eventDays = eventDays.filter((_, idx) => idx !== i).map((d, idx) => ({ ...d, dayNumber: idx + 1 }));
								}}>
									<Icon icon="mdi:close" class="text-base" />
								</button>
								{/if}
							</div>
							<div class="grid grid-cols-3 gap-1.5" style="overflow: visible;">
								<!-- Date picker -->
								<div class="relative" use:clickOutside={() => { if (activeDayDatePicker === i) activeDayDatePicker = -1; }}>
									<button
										class="w-full rounded px-2 py-1.5 text-xs font-semibold"
										style="background-color: {selectedColor.bg}; color: {selectedColor.text};"
										on:click={() => (activeDayDatePicker = activeDayDatePicker === i ? -1 : i)}
									>{formatDate(day.date)}</button>
									{#if activeDayDatePicker === i}
										<DatePickerModal open={true} bind:selectedDate={eventDays[i].date} />
									{/if}
								</div>
								<!-- Start time picker -->
								<div class="relative" use:clickOutside={() => { if (activeDayStartTime === i) activeDayStartTime = -1; }}>
									<button
										class="w-full rounded px-2 py-1.5 text-xs font-semibold"
										style="background-color: {selectedColor.bg}; color: {selectedColor.text};"
										on:click={() => (activeDayStartTime = activeDayStartTime === i ? -1 : i)}
									>{day.startTime}</button>
									{#if activeDayStartTime === i}
										<TimeModal open={true} bind:selectedTime={eventDays[i].startTime} />
									{/if}
								</div>
								<!-- End time picker -->
								<div class="relative" use:clickOutside={() => { if (activeDayEndTime === i) activeDayEndTime = -1; }}>
									<button
										class="w-full rounded px-2 py-1.5 text-xs font-semibold"
										style="background-color: {selectedColor.bg}; color: {selectedColor.text};"
										on:click={() => (activeDayEndTime = activeDayEndTime === i ? -1 : i)}
									>{day.endTime}</button>
									{#if activeDayEndTime === i}
										<TimeModal open={true} bind:selectedTime={eventDays[i].endTime} referenceTime={eventDays[i].startTime} />
									{/if}
								</div>
							</div>
						</div>
						{/each}

						{#if eventDays.length < 14}
						<button
							class="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed py-2 text-sm"
							style="border-color: {selectedColor.toggle}; color: {selectedColor.lightText};"
							on:click={() => {
								const last = eventDays[eventDays.length - 1];
								const nextDate = last ? new Date(last.date.getTime() + 86400000) : new Date();
								eventDays = [...eventDays, { dayNumber: eventDays.length + 1, label: `Day ${eventDays.length + 1}`, date: nextDate, startTime: '9:00 AM', endTime: '5:00 PM' }];
							}}
						>
							<Icon icon="mdi:plus" class="text-base" /> Add Day
						</button>
						{/if}
					</div>
					{/if}
				</div>

				<!-- Timezone (below date/time) -->
				<div
					class="relative flex items-center gap-3 rounded-[9.75px] p-3 font-medium cursor-pointer"
					style="background-color: {selectedColor.cover};"
					use:clickOutside={() => (openTimezoneModal = false)}
				>
					<button
						class="flex items-center gap-3 w-full text-left"
						on:click={async () => {
							openTimezoneModal = !openTimezoneModal;
							await tick();
							scrollToId('timezone');
						}}
					>
						<img src="/globe-icon.svg" alt="timezone" class="h-5 w-5 opacity-60" />
						<div class="min-w-0 flex-1">
							<span class="text-sm">{describeTimeZone(timezone).offset}</span>
							<span class="ml-2 truncate text-sm" style="color: {selectedColor.lightText};">{locationName && locationName !== '...' ? locationName : describeTimeZone(timezone).city || timezone}</span>
						</div>
					</button>
					<TimezoneModal
						bind:open={openTimezoneModal}
						bind:selectedTimezone={timezone}
						bind:selectedLocationName={locationName}
					/>
				</div>
			</div>

			<!-- Event Type & Category -->
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div class="relative w-full" use:clickOutside={() => (showEventTypeModal = false)}>
					<button
						class="flex h-[44px] w-full items-center justify-between rounded-[9.75px] px-3 py-2"
						style="background-color: {selectedColor.cover};"
						on:click={async () => {
							showEventTypeModal = !showEventTypeModal;
							await tick();
							scrollToId('eventType');
						}}
					>
						<div class="flex items-center gap-1" style="color: {selectedColor.lightText}">
							<svg
								width="20"
								height="21"
								viewBox="0 0 20 21"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M1.66699 7.78964C1.66699 5.74414 3.3252 4.08594 5.3707 4.08594H14.63C16.6755 4.08594 18.3337 5.74414 18.3337 7.78964C18.3337 8.24238 18.074 8.65501 17.6659 8.85092L17.2597 9.04587C15.8278 9.73319 15.8278 11.772 17.2597 12.4593L17.6659 12.6543C18.074 12.8502 18.3337 13.2628 18.3337 13.7156C18.3337 15.7611 16.6755 17.4193 14.63 17.4193H5.3707C3.3252 17.4193 1.66699 15.7611 1.66699 13.7156C1.66699 13.2628 1.92663 12.8502 2.33479 12.6543L2.74093 12.4593C4.17284 11.772 4.17284 9.73319 2.74093 9.04587L2.33479 8.85092C1.92663 8.65501 1.66699 8.24238 1.66699 7.78964Z"
									stroke="currentColor"
									stroke-width="1.5"
								/>
								<path
									d="M9.18159 8.86708C9.43929 8.04778 10.5614 8.04778 10.8191 8.86708C10.9343 9.23348 11.2649 9.48155 11.6378 9.48155C12.4718 9.48155 12.8185 10.5839 12.1438 11.0903C11.8421 11.3167 11.7158 11.7181 11.8311 12.0845C12.0888 12.9038 11.181 13.5851 10.5063 13.0787C10.2046 12.8523 9.79604 12.8523 9.49432 13.0787C8.81964 13.5851 7.91187 12.9038 8.16957 12.0845C8.28482 11.7181 8.15857 11.3167 7.85684 11.0903C7.18216 10.5839 7.5289 9.48155 8.36285 9.48155C8.7358 9.48155 9.06634 9.23348 9.18159 8.86708Z"
									stroke="currentColor"
									stroke-width="1.5"
								/>
							</svg>

							<p>{eventType}</p>
						</div>
						<span>{@html arrowDown}</span>
					</button>
					<EventTypeModal open={showEventTypeModal} bind:selected={eventType} />
				</div>
				<div class="relative w-full">
					<button
						class="flex h-[44px] w-full items-center justify-between rounded-[9.75px] px-3 py-2"
						style="background-color: {selectedColor.cover};"
						on:click={() => (showCategoryModal = !showCategoryModal)}
					>
						<div class="flex items-center gap-1" style="color: {selectedColor.lightText}">
							<svg
								width="20"
								height="20"
								viewBox="0 0 20 20"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M6.66699 3.33594L6.66699 16.6693"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-linecap="round"
									stroke-dasharray="2 3"
								/>
								<path
									d="M1.66699 7.03964C1.66699 4.99414 3.3252 3.33594 5.3707 3.33594H14.63C16.6755 3.33594 18.3337 4.99414 18.3337 7.03964C18.3337 7.49238 18.074 7.90501 17.6659 8.10092L17.2597 8.29587C15.8278 8.98319 15.8278 11.022 17.2597 11.7093L17.6659 11.9043C18.074 12.1002 18.3337 12.5128 18.3337 12.9656C18.3337 15.0111 16.6755 16.6693 14.63 16.6693H5.3707C3.3252 16.6693 1.66699 15.0111 1.66699 12.9656C1.66699 12.5128 1.92663 12.1002 2.33479 11.9043L2.74093 11.7093C4.17284 11.022 4.17284 8.98319 2.74093 8.29587L2.33479 8.10092C1.92663 7.90501 1.66699 7.49238 1.66699 7.03964Z"
									stroke="currentColor"
									stroke-width="1.5"
								/>
								<path
									d="M10.8483 8.11708C11.106 7.29778 12.228 7.29778 12.4857 8.11708C12.601 8.48348 12.9315 8.73155 13.3045 8.73155C14.1384 8.73155 14.4852 9.83391 13.8105 10.3403C13.5088 10.5667 13.3825 10.9681 13.4977 11.3345C13.7555 12.1538 12.8477 12.8351 12.173 12.3287C11.8713 12.1023 11.4627 12.1023 11.161 12.3287C10.4863 12.8351 9.57853 12.1538 9.83624 11.3345C9.95149 10.9681 9.82523 10.5667 9.52351 10.3403C8.84883 9.83391 9.19557 8.73155 10.0295 8.73155C10.4025 8.73155 10.733 8.48348 10.8483 8.11708Z"
									stroke="currentColor"
									stroke-width="1.5"
								/>
							</svg>

							<p>{eventCategories.length > 0 ? eventCategories[0] + (eventCategories.length > 1 ? ` +${eventCategories.length - 1}` : '') : 'Event Category'}</p>
						</div>
						<span>{@html arrowDown}</span>
					</button>
					<CategoryModal bind:open={showCategoryModal} bind:selected={eventCategories} />
				</div>
			</div>

			<!-- Location -->
			<div
				class="relative"
				use:clickOutside={() => {
					openEventLocationModal = false;
				}}
			>
				<button
					class="w-full rounded-[9.75px] p-3 text-left"
					style="background-color: {selectedColor.cover};"
					on:click={async () => {
						openEventLocationModal = !openEventLocationModal;
						await tick();
						scrollToId('location');
					}}
				>
					<div class="flex items-center gap-1" style="color: {selectedColor.lightText}">
						<svg
							width="18"
							height="19"
							viewBox="0 0 18 19"
							fill="none"
							xmlns="http://www.w3.org/2000/svg"
						>
							<path
								d="M11.0625 8.25C11.4736 8.25 11.8125 8.58895 11.8125 9C11.8125 9.41105 11.4736 9.75 11.0625 9.75H6.9375C6.52645 9.75 6.1875 9.41105 6.1875 9C6.1875 8.58895 6.52645 8.25 6.9375 8.25H11.0625Z"
								fill="currentColor"
								stroke="currentColor"
								stroke-width="0.375"
							/>
							<path
								d="M9 6.1875C9.41105 6.1875 9.75 6.52645 9.75 6.9375V11.0625C9.75 11.4736 9.41105 11.8125 9 11.8125C8.58895 11.8125 8.25 11.4736 8.25 11.0625V6.9375C8.25 6.52645 8.58895 6.1875 9 6.1875Z"
								fill="currentColor"
								stroke="currentColor"
								stroke-width="0.375"
							/>
							<path
								d="M9.00684 1.5C11.8694 1.50002 15.166 3.18327 16.0225 6.96387C16.9602 11.1074 14.45 14.5616 12.2266 16.7021V16.7031C11.3209 17.5697 10.1563 18.0078 8.99902 18.0078C7.84198 18.0077 6.67802 17.5695 5.77246 16.7031L5.77148 16.7021C3.54798 14.5614 1.03891 11.0996 1.98438 6.95605C2.84085 3.18304 6.13666 1.5001 8.99902 1.5H9.00684ZM8.99902 3C6.87258 3.00009 4.16913 4.12935 3.45215 7.28613V7.28711C2.71515 10.5016 4.56012 13.3211 6.44238 15.2422L6.81934 15.6143V15.6152C8.04416 16.7976 9.96167 16.7975 11.1865 15.6152C13.1801 13.6963 15.3328 10.7164 14.5615 7.28711L14.4883 6.99707C13.669 4.06002 11.0594 3 8.99902 3Z"
								fill="currentColor"
								stroke="currentColor"
								stroke-width="0.375"
							/>
						</svg>
						<p>Add Event Location</p>
					</div>
					<p
						class="custom-scrollbar block max-w-sm overflow-x-auto px-3 md:max-w-md lg:max-w-full"
						style="color: {selectedColor.lightText}"
					>
						{location || physicalAddress ? [location, physicalAddress].filter(Boolean).join(' · ') : 'Offline location or virtual link'}
					</p>
				</button>
				<EventLocationModal open={openEventLocationModal} bind:link={location} bind:address={physicalAddress} {eventType} />
			</div>

			<!-- Description -->
			<div
				class="relative"
				use:clickOutside={() => {
					openDescriptionModal = false;
				}}
			>
				<button
					class="custom-scrollbar relative w-full"
					on:click={async () => {
						openDescriptionModal = !openDescriptionModal;
						await tick();
						scrollToId('description');
					}}
				>
					<div
						class="pointer-events-none absolute top-2 left-3 text-gray-400"
						style="color: {selectedColor.lightText}"
					>
						<svg
							width="18"
							height="19"
							viewBox="0 0 18 19"
							fill="none"
							xmlns="http://www.w3.org/2000/svg"
						>
							<path
								d="M15.75 6V13.5C15.75 15.75 14.625 17.25 12 17.25H6C3.375 17.25 2.25 15.75 2.25 13.5V6C2.25 3.75 3.375 2.25 6 2.25H12C14.625 2.25 15.75 3.75 15.75 6Z"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-miterlimit="10"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
							<path
								d="M10.875 4.125V5.625C10.875 6.45 11.55 7.125 12.375 7.125H13.875"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-miterlimit="10"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
							<path
								d="M6 10.5H9"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-miterlimit="10"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
							<path
								d="M6 13.5H12"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-miterlimit="10"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</div>

					<!-- Textarea -->
					<p
						class="h-10 w-full resize-none rounded-md py-2 pr-3 pl-9 text-left focus:outline-none truncate"
						style="background-color: {selectedColor.cover}; color: {selectedColor.lightText}"
					>
						{#if description}
							{description.replace(/<[^>]*>/g, '').slice(0, 60)}{description.replace(/<[^>]*>/g, '').length > 60 ? '…' : ''}
						{:else}
							Add Description
						{/if}
					</p>
				</button>
				<DescriptionModal open={openDescriptionModal} bind:description />
			</div>

			<!-- Event Options -->
			<div class="space-y-2">
				<p>Event Options</p>

				<div style="background-color: {selectedColor.cover};" class="space-y-4 p-3">
					<!-- Tickets -->
					<div class="flex items-center justify-between">
						<div class="flex items-center gap-1">
							<div style="color: {selectedColor.lightText}">
								<svg
									width="18"
									height="19"
									viewBox="0 0 18 19"
									fill="none"
									xmlns="http://www.w3.org/2000/svg"
								>
									<path
										d="M7.5 7.31V5.1875C7.1925 5.1875 6.9375 4.9325 6.9375 4.625V2.9375H5.25C1.9425 2.9375 0.9375 3.9425 0.9375 7.25V7.625C0.9375 7.9325 1.1925 8.1875 1.5 8.1875C2.22 8.1875 2.8125 8.78 2.8125 9.5C2.8125 10.22 2.22 10.8125 1.5 10.8125C1.1925 10.8125 0.9375 11.0675 0.9375 11.375V11.75C0.9375 15.0575 1.9425 16.0625 5.25 16.0625H6.9375V14.375C6.9375 14.0675 7.1925 13.8125 7.5 13.8125V11.69C7.1925 11.69 6.9375 11.435 6.9375 11.1275V7.8725C6.9375 7.565 7.1925 7.31 7.5 7.31Z"
										fill="currentColor"
									/>
									<path
										opacity="0.4"
										d="M15.1875 9.875C15.1875 10.595 15.78 11.1875 16.5 11.1875C16.8075 11.1875 17.0625 11.4425 17.0625 11.75C17.0625 15.0575 16.0575 16.0625 12.75 16.0625H8.0625V14.375C8.0625 14.0675 7.8075 13.8125 7.5 13.8125V11.69C7.8075 11.69 8.0625 11.435 8.0625 11.1275V7.8725C8.0625 7.565 7.8075 7.31 7.5 7.31V5.1875C7.8075 5.1875 8.0625 4.9325 8.0625 4.625V2.9375H12.75C16.0575 2.9375 17.0625 3.9425 17.0625 7.25V8C17.0625 8.3075 16.8075 8.5625 16.5 8.5625C15.78 8.5625 15.1875 9.155 15.1875 9.875Z"
										fill="currentColor"
									/>
								</svg>
							</div>
							<span>Tickets</span>
						</div>
						<div class="relative" use:clickOutside={() => (openTicketModal = false)}>
							<div class="flex items-center gap-1">
								<span class="" style="color: {selectedColor.lightText};">{registrationType === 'PAID' ? 'Paid' : 'Free'}</span>
								<button
									aria-label="edit"
									class="flex items-center gap-1"
									style="color: {selectedColor.lightText}"
									on:click={async () => {
										openTicketModal = !openTicketModal;
										await tick();
										scrollToId('ticket');
									}}
								>
									<svg
										width="19"
										height="19"
										viewBox="0 0 19 19"
										fill="none"
										xmlns="http://www.w3.org/2000/svg"
									>
										<path
											d="M8.75 2H7.25C3.5 2 2 3.5 2 7.25V11.75C2 15.5 3.5 17 7.25 17H11.75C15.5 17 17 15.5 17 11.75V10.25"
											stroke="currentColor"
											stroke-width="1.125"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
										<path
											d="M12.5304 2.76592L6.6204 8.67592C6.3954 8.90092 6.1704 9.34342 6.1254 9.66592L5.8029 11.9234C5.6829 12.7409 6.2604 13.3109 7.0779 13.1984L9.3354 12.8759C9.6504 12.8309 10.0929 12.6059 10.3254 12.3809L16.2354 6.47092C17.2554 5.45092 17.7354 4.26592 16.2354 2.76592C14.7354 1.26592 13.5504 1.74592 12.5304 2.76592Z"
											stroke="currentColor"
											stroke-width="1.125"
											stroke-miterlimit="10"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
										<path
											d="M11.6826 3.60938C12.1851 5.40188 13.5876 6.80438 15.3876 7.31438"
											stroke="currentColor"
											stroke-width="1.125"
											stroke-miterlimit="10"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
									</svg>
								</button>
							</div>
							<TicketModal open={openTicketModal} bind:registrationType />
						</div>
					</div>

				<!--
					H-25 — the "Request Approval" toggle was REMOVED, not wired up.

					A repo-wide search found `approvalRequired` in exactly two places:
					the `let` on this page and the checkbox that bound to it. **It never
					appeared in the create payload**, and `CreateEventPayload` has no
					such field — so an organizer running an invite-vetted event switched
					Approval on, saw the toggle move, created the event, and got an event
					with no approval gate. `RegistrationModal` reads approval state from
					`selectedTicket.requiresApproval`, which was `false`, so it rendered
					"Register" instead of "Request to Get In" and finalised straight to
					`ATTENDING`. **Strangers were admitted to an event the organizer
					believed was gated.**

					It could not simply be mapped, either. Approval is a property of a
					TICKET TYPE (`requiresApproval`), and this page does not create one —
					`TicketModal` here is only a FREE/PAID switch, and ticket types are
					created afterwards on the event's manage page. There was no ticket in
					existence at this point for the flag to attach to.

					So the control is gone rather than left lying: shipping a switch that
					silently discards an access-control decision is worse than not
					offering it, because the organizer has no way to discover it did
					nothing until strangers are already inside.

					**Approval is set per ticket type**, on the event's Tickets tab,
					where `requiresApproval` is a real field the registration flow reads.
					Re-adding it here means threading it into ticket creation — not
					restoring the checkbox.
				-->

					<!-- Capacity -->
					<div class="flex items-center justify-between">
						<div class="flex items-center gap-1">
							<div style="color: {selectedColor.lightText}">
								<svg
									width="18"
									height="18"
									viewBox="0 0 18 18"
									fill="none"
									xmlns="http://www.w3.org/2000/svg"
								>
									<path
										d="M8.81949 3.74731C10.402 3.74731 11.992 4.0023 13.4995 4.5048C13.792 4.6023 13.9495 4.9248 13.852 5.2173C13.7545 5.5098 13.432 5.6748 13.1395 5.5698C10.3495 4.6398 7.28199 4.6398 4.49199 5.5698C4.19949 5.6673 3.87699 5.5098 3.77949 5.2173C3.68199 4.9248 3.83949 4.6023 4.13199 4.5048C5.64699 3.9948 7.23699 3.74731 8.81949 3.74731Z"
										fill="currentColor"
									/>
									<path
										d="M11.25 17.0625H6.75C2.6775 17.0625 0.9375 15.3225 0.9375 11.25V6.75C0.9375 2.6775 2.6775 0.9375 6.75 0.9375H11.25C15.3225 0.9375 17.0625 2.6775 17.0625 6.75V11.25C17.0625 15.3225 15.3225 17.0625 11.25 17.0625ZM6.75 2.0625C3.2925 2.0625 2.0625 3.2925 2.0625 6.75V11.25C2.0625 14.7075 3.2925 15.9375 6.75 15.9375H11.25C14.7075 15.9375 15.9375 14.7075 15.9375 11.25V6.75C15.9375 3.2925 14.7075 2.0625 11.25 2.0625H6.75Z"
										fill="currentColor"
									/>
									<path
										d="M11.6476 12.1613C11.5051 12.1613 11.3626 12.1088 11.2501 11.9963L9.00012 9.74625L6.75012 11.9963C6.53262 12.2138 6.17262 12.2138 5.95512 11.9963C5.73762 11.7788 5.73762 11.4188 5.95512 11.2013L8.60262 8.55375C8.82012 8.33625 9.18012 8.33625 9.39762 8.55375L12.0451 11.2013C12.2626 11.4188 12.2626 11.7788 12.0451 11.9963C11.9326 12.1088 11.7901 12.1613 11.6476 12.1613Z"
										fill="currentColor"
									/>
								</svg>
							</div>
							<span>Capacity</span>
						</div>
						<div class="relative" use:clickOutside={() => (openCapacityModal = false)}>
							<div class="flex items-center gap-1">
								<span class="" style="color: {selectedColor.lightText};">{maxAttendees ?? 'Unlimited'}</span>
								<button
									aria-label="edit"
									class="flex items-center gap-1"
									style="color: {selectedColor.lightText}"
									on:click={async () => {
										openCapacityModal = !openCapacityModal;
										await tick();
										scrollToId('capacity');
									}}
								>
									<svg
										width="14"
										height="15"
										viewBox="0 0 14 15"
										fill="none"
										xmlns="http://www.w3.org/2000/svg"
									>
										<path
											d="M6.6875 1.875H5.5625C2.75 1.875 1.625 3 1.625 5.8125V9.1875C1.625 12 2.75 13.125 5.5625 13.125H8.9375C11.75 13.125 12.875 12 12.875 9.1875V8.0625"
											stroke="currentColor"
											stroke-width="0.84375"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
										<path
											d="M9.52231 2.44944L5.08981 6.88194C4.92106 7.05069 4.75231 7.38257 4.71856 7.62444L4.47668 9.31757C4.38668 9.93069 4.81981 10.3582 5.43293 10.2738L7.12606 10.0319C7.36231 9.99819 7.69419 9.82944 7.86856 9.66069L12.3011 5.22819C13.0661 4.46319 13.4261 3.57444 12.3011 2.44944C11.1761 1.32444 10.2873 1.68444 9.52231 2.44944Z"
											stroke="currentColor"
											stroke-width="0.84375"
											stroke-miterlimit="10"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
										<path
											d="M8.88672 3.07812C9.26359 4.4225 10.3155 5.47438 11.6655 5.85688"
											stroke="currentColor"
											stroke-width="0.84375"
											stroke-miterlimit="10"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
									</svg>
								</button>
							</div>
							<CapacityModal
							open={openCapacityModal}
							bind:maxAttendees
							bind:waitlistEnabled
							bind:expectedGuestCount
							bind:roughBudget
						/>
						</div>
					</div>
				</div>
			</div>

			<div class="space-y-4 lg:hidden">
				<!-- Theme -->
				<div
					class="relative"
					use:clickOutside={() => {
						showThemeModal = false;
					}}
				>
					<button
						class="flex w-full items-center justify-between rounded-[9px] px-4 py-3"
						style="background-color: {selectedColor.cover};"
						on:click={() => (showThemeModal = !showThemeModal)}
					>
						<div class="flex items-center gap-2">
							<span
								class="mb-1 flex h-[36.75px] w-[54px] items-center justify-center rounded-md text-base font-semibold ring-1 ring-black/10"
								style="background: {themeSwatch(selectedColor)}; color: {selectedColor.text}; font-family: {selectedFont.display}; font-synthesis: none;"
								aria-hidden="true"
							>
								Ag
							</span>
							<div class="text-left">
								<div class="text-xs" style="color: {selectedColor.lightText};">Theme</div>
								<div class="font-semibold capitalize">{selectedColor.name} · {selectedFont.label}</div>
							</div>
						</div>
						<div aria-label="change theme" style="color: {selectedColor.lightText}">
							<svg
								width="14"
								height="14"
								viewBox="0 0 14 14"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M7.49329 2.20342L1.58329 8.11342C1.35829 8.33842 1.13329 8.78092 1.08829 9.10342L0.765788 11.3609C0.645788 12.1784 1.22329 12.7484 2.04079 12.6359L4.29829 12.3134C4.61329 12.2684 5.05579 12.0434 5.28829 11.8184L11.1983 5.90842C12.2183 4.88842 12.6983 3.70342 11.1983 2.20342C9.69829 0.703422 8.51329 1.18342 7.49329 2.20342Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M7.49329 2.20342L1.58329 8.11342C1.35829 8.33842 1.13329 8.78092 1.08829 9.10342L0.765788 11.3609C0.645788 12.1784 1.22329 12.7484 2.04079 12.6359L4.29829 12.3134C4.61329 12.2684 5.05579 12.0434 5.28829 11.8184L11.1983 5.90842C12.2183 4.88842 12.6983 3.70342 11.1983 2.20342C9.69829 0.703422 8.51329 1.18342 7.49329 2.20342Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M7.49329 2.20342L1.58329 8.11342C1.35829 8.33842 1.13329 8.78092 1.08829 9.10342L0.765788 11.3609C0.645788 12.1784 1.22329 12.7484 2.04079 12.6359L4.29829 12.3134C4.61329 12.2684 5.05579 12.0434 5.28829 11.8184L11.1983 5.90842C12.2183 4.88842 12.6983 3.70342 11.1983 2.20342C9.69829 0.703422 8.51329 1.18342 7.49329 2.20342Z"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M6.64453 3.05469C7.14703 4.84719 8.54953 6.24969 10.3495 6.75969"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M6.64453 3.05469C7.14703 4.84719 8.54953 6.24969 10.3495 6.75969"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<path
									d="M6.64453 3.05469C7.14703 4.84719 8.54953 6.24969 10.3495 6.75969"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-miterlimit="10"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								<rect x="8.625" y="12.125" width="4.5" height="0.75" fill="currentColor" />
								<rect
									x="8.625"
									y="12.125"
									width="4.5"
									height="0.75"
									stroke="currentColor"
									stroke-width="0.75"
								/>
								<rect
									x="8.625"
									y="12.125"
									width="4.5"
									height="0.75"
									stroke="currentColor"
									stroke-width="0.75"
								/>
								<rect
									x="8.625"
									y="12.125"
									width="4.5"
									height="0.75"
									stroke="currentColor"
									stroke-width="0.75"
								/>
							</svg>
						</div>
					</button>
					<ThemeModal
						bind:open={showThemeModal}
						bind:selectedFont
						bind:selectedColor
					/>
				</div>

				<!-- AI & Settings -->
				<div
					class="relative"
					use:clickOutside={() => {
						showAIModalMobile = false;
					}}
				>
					<button
						class="flex w-full items-center gap-2 rounded-[9px] px-4 py-3 text-left"
						style="background-color: {selectedColor.cover};"
						on:click={() => openAIAssistant('mobile')}
					>
						<div
							class="flex h-[34.75px] w-[54px] items-center justify-center rounded-[3.75px]"
							style="background-color: {selectedColor.smallCover}; color: {selectedColor.text}"
						>
							<svg
								width="22"
								height="22"
								viewBox="0 0 22 22"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M20.3271 1.90412C20.4297 2.12656 20.6033 2.30297 20.8321 2.40268L21.7869 2.81687C22.071 2.94727 22.071 3.33844 21.7869 3.46883L20.84 3.88302C20.6112 3.98273 20.4297 4.15915 20.335 4.38159L19.5853 6.08437C19.4512 6.35281 19.0488 6.35281 18.9147 6.08437L18.165 4.38159C18.0624 4.15915 17.8888 3.98273 17.6599 3.88302L16.7131 3.46883C16.429 3.33844 16.429 2.94727 16.7131 2.81687L17.6599 2.40268C17.8888 2.30297 18.0703 2.12656 18.165 1.90412L18.9147 0.201341C19.0488 -0.0671137 19.4512 -0.0671137 19.5853 0.201341L20.3271 1.90412ZM10.987 2.48647C11.0605 2.63944 11.1832 2.76182 11.3467 2.83066L12.0253 3.11365C12.2296 3.20543 12.2296 3.47314 12.0253 3.56492L11.3467 3.84791C11.1832 3.91675 11.0523 4.03913 10.987 4.1921L10.4555 5.36232C10.3574 5.54589 10.0712 5.54589 9.97307 5.36232L9.44169 4.1921C9.36807 4.03913 9.24542 3.91675 9.08191 3.84791L8.40329 3.56492C8.19893 3.47314 8.19893 3.20543 8.40329 3.11365L9.08191 2.83066C9.24542 2.76182 9.37624 2.63944 9.44169 2.48647L9.97307 1.31624C10.0712 1.13268 10.3574 1.13268 10.4555 1.31624L10.987 2.48647ZM1.57143 18.8571L0.265179 20.1356C-0.0883929 20.4901 -0.0883929 21.0574 0.265179 21.4119L0.587321 21.735C0.933036 22.0896 1.50661 22.0896 1.85232 21.7272L3.14286 20.4329L3.14066 20.4307L14.1429 9.42856L15.4582 8.11854C15.7996 7.76898 15.7996 7.14489 15.4582 6.80271L15.1985 6.54232C14.8497 6.20016 14.1429 6.28571 13.75 6.67856L1.57143 18.8571ZM18.8184 11.2338C18.6586 11.1568 18.5324 11.0285 18.4567 10.8574L17.9183 9.58256C17.8174 9.37725 17.5313 9.37725 17.4389 9.58256L16.9004 10.8574C16.8331 11.0199 16.6985 11.1568 16.5387 11.2338L15.8657 11.5419C15.6638 11.6445 15.6638 11.9355 15.8657 12.0295L16.5387 12.3376C16.6985 12.4146 16.8247 12.5429 16.9004 12.714L17.4389 13.9888C17.5397 14.1941 17.8258 14.1941 17.9183 13.9888L18.4567 12.714C18.524 12.5515 18.6586 12.4146 18.8184 12.3376L19.4914 12.0295C19.6933 11.9269 19.6933 11.6359 19.4914 11.5419L18.8184 11.2338ZM7.85714 9.42856C8.29109 9.42856 8.64286 9.0768 8.64286 8.64285C8.64286 8.2089 8.29109 7.85713 7.85714 7.85713C7.42319 7.85713 7.07143 8.2089 7.07143 8.64285C7.07143 9.0768 7.42319 9.42856 7.85714 9.42856ZM22 8.64285C22 9.0768 21.6482 9.42856 21.2143 9.42856C20.7803 9.42856 20.4286 9.0768 20.4286 8.64285C20.4286 8.2089 20.7803 7.85713 21.2143 7.85713C21.6482 7.85713 22 8.2089 22 8.64285ZM13.3571 1.57143C13.7911 1.57143 14.1429 1.21966 14.1429 0.785715C14.1429 0.351774 13.7911 2.04305e-06 13.3571 2.04305e-06C12.9232 2.04305e-06 12.5714 0.351774 12.5714 0.785715C12.5714 1.21966 12.9232 1.57143 13.3571 1.57143ZM14.1429 14.9286C14.1429 15.3625 13.7911 15.7143 13.3571 15.7143C12.9232 15.7143 12.5714 15.3625 12.5714 14.9286C12.5714 14.4946 12.9232 14.1428 13.3571 14.1428C13.7911 14.1428 14.1429 14.4946 14.1429 14.9286Z"
									fill="currentColor"
								/>
							</svg>
						</div>
						<div>
							<div class="text-xs" style="color: {selectedColor.lightText};">Create Event</div>
							<div class="font-semibold">Generate with AI</div>
						</div>
					</button>
					<AIModal open={showAIModalMobile} on:generate={handleAIGenerate} on:loading={handleAILoading} on:error={handleAIError} />
				</div>

				<div
					class="relative"
					use:clickOutside={() => {
						showSettingsModal = false;
					}}
				>
					<button
						class="flex w-full items-center gap-2 rounded-[9px] px-4 py-3 text-left"
						style="background-color: {selectedColor.cover};"
						on:click={() => (showSettingsModal = !showSettingsModal)}
					>
						<div
							class="flex h-[34.75px] w-[54px] items-center justify-center rounded-[3.75px]"
							style="background-color: {selectedColor.smallCover}; color: {selectedColor.lightText}"
						>
							<svg
								width="22"
								height="24"
								viewBox="0 0 22 24"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M4.93237 5.38691L4.75001 6.1144L4.93237 5.38691ZM8.30692 3.43861L7.58572 3.23279L8.30692 3.43861ZM2.23886 10.0522L2.77771 9.53053L2.23886 10.0522ZM2.23886 13.9488L1.70001 13.4271H1.70001L2.23886 13.9488ZM4.93237 18.6141L5.11472 19.3416L4.93237 18.6141ZM8.30692 20.5624L7.58572 20.7682L8.30692 20.5624ZM13.6939 20.5624L14.4151 20.7682L13.6939 20.5624ZM17.0685 18.6141L17.2509 17.8866L17.0685 18.6141ZM19.762 13.9488L19.2232 14.4705V14.4705L19.762 13.9488ZM19.762 10.0522L19.2232 9.53053V9.53053L19.762 10.0522ZM17.0685 5.38691L16.8861 4.65942L17.0685 5.38691ZM13.6939 3.43861L14.4151 3.23279L13.6939 3.43861ZM4.93237 5.38691L4.75001 6.1144C6.60892 6.58036 8.50221 5.48727 9.02813 3.64443L8.30692 3.43861L7.58572 3.23279C7.28195 4.29719 6.18841 4.92855 5.11472 4.65942L4.93237 5.38691ZM2.23886 10.0522L2.77771 9.53053C1.34244 8.048 2.74847 5.61269 4.75001 6.1144L4.93237 5.38691L5.11472 4.65942C1.64939 3.79079 -0.784913 8.00712 1.70001 10.5739L2.23886 10.0522ZM2.23886 13.9488L2.77771 14.4705C4.11069 13.0936 4.11069 10.9074 2.77771 9.53053L2.23886 10.0522L1.70001 10.5739C2.46993 11.3691 2.46992 12.6319 1.70001 13.4271L2.23886 13.9488ZM4.93237 18.6141L4.75001 17.8866C2.74847 18.3883 1.34244 15.953 2.77771 14.4705L2.23886 13.9488L1.70001 13.4271C-0.784914 15.9939 1.64939 20.2102 5.11472 19.3416L4.93237 18.6141ZM8.30692 20.5624L9.02813 20.3566C8.50221 18.5137 6.60892 17.4207 4.75001 17.8866L4.93237 18.6141L5.11472 19.3416C6.18841 19.0725 7.28195 19.7038 7.58572 20.7682L8.30692 20.5624ZM13.6939 20.5624L12.9727 20.3566C12.4065 22.3408 9.59441 22.3408 9.02813 20.3566L8.30692 20.5624L7.58572 20.7682C8.56613 24.2036 13.4347 24.2036 14.4151 20.7682L13.6939 20.5624ZM17.0685 18.6141L17.2509 17.8866C15.3919 17.4207 13.4987 18.5137 12.9727 20.3566L13.6939 20.5624L14.4151 20.7682C14.7189 19.7038 15.8125 19.0725 16.8861 19.3416L17.0685 18.6141ZM19.762 13.9488L19.2232 14.4705C20.6584 15.953 19.2524 18.3883 17.2509 17.8866L17.0685 18.6141L16.8861 19.3416C20.3515 20.2102 22.7858 15.9939 20.3009 13.4271L19.762 13.9488ZM19.762 10.0522L19.2232 9.53053C17.8902 10.9074 17.8902 13.0936 19.2232 14.4705L19.762 13.9488L20.3009 13.4271C19.5309 12.6319 19.5309 11.3691 20.3009 10.5739L19.762 10.0522ZM17.0685 5.38691L17.2509 6.1144C19.2524 5.61269 20.6584 8.048 19.2232 9.53053L19.762 10.0522L20.3009 10.5739C22.7858 8.00712 20.3515 3.79079 16.8861 4.65942L17.0685 5.38691ZM13.6939 3.43861L12.9727 3.64443C13.4987 5.48727 15.3919 6.58036 17.2509 6.1144L17.0685 5.38691L16.8861 4.65942C15.8125 4.92855 14.7189 4.29719 14.4151 3.23279L13.6939 3.43861ZM13.6939 3.43861L14.4151 3.23279C13.4347 -0.202596 8.56613 -0.202595 7.58572 3.23279L8.30692 3.43861L9.02813 3.64443C9.59441 1.66019 12.4065 1.66019 12.9727 3.64443L13.6939 3.43861ZM8.00043 12.0005H7.25043C7.25043 14.0716 8.92937 15.7505 11.0004 15.7505V15.0005V14.2505C9.75779 14.2505 8.75043 13.2431 8.75043 12.0005H8.00043ZM11.0004 15.0005V15.7505C13.0715 15.7505 14.7504 14.0716 14.7504 12.0005H14.0004H13.2504C13.2504 13.2431 12.2431 14.2505 11.0004 14.2505V15.0005ZM14.0004 12.0005H14.7504C14.7504 9.92944 13.0715 8.2505 11.0004 8.2505V9.0005V9.7505C12.2431 9.7505 13.2504 10.7579 13.2504 12.0005H14.0004ZM11.0004 9.0005V8.2505C8.92937 8.2505 7.25043 9.92944 7.25043 12.0005H8.00043H8.75043C8.75043 10.7579 9.75779 9.7505 11.0004 9.7505V9.0005Z"
									fill="currentColor"
								/>
							</svg>
						</div>
						<div>
							<div class="text-xs" style="color: {selectedColor.lightText};">Action</div>
							<div class="font-semibold">Quick Settings</div>
						</div>
					</button>
					<SettingsModal
						open={showSettingsModal}
						bind:showAttendeeCount
						bind:publicGuestListEnabled
						bind:postEventFeedbackEnabled
						bind:waitlistEnabled
						bind:donationsEnabled
						bind:ageRestrictionEnabled
						bind:ageRestrictionMinimumAge
						bind:giftRegistryEnabled
						bind:memoriesEnabled
						bind:promoterEnabled
						bind:budgetEnabled
						bind:communityEnabled
					/>
				</div>
			</div>

			<!-- Submit -->
			{#if submitError}
				<p class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{submitError}</p>
			{/if}
			<button
				on:click={handleCreateEvent}
				disabled={submitting}
				class="h-[49.5px] w-full rounded-[9.75px] py-2 font-semibold transition disabled:opacity-60"
				style="background-color: {selectedColor.button}; color: {selectedColor.buttonText}"
			>
				{submitting ? 'Creating...' : 'Create Event'}
			</button>
		</div>
	</main>
</div>

<!-- Auth modal for unauthenticated users -->
<AuthModal bind:open={showAuthModal} on:authenticated={onAuthenticated} />

<!--
	P0-5 — the navigation guard half of draft protection.

	`isDirty` already stands down once the event exists (`eventCreated`), so the
	post-create redirect to /welcome is never intercepted. It is also disabled
	while the sign-in modal is open: that modal can `goto('/auth/2fa')` on the
	organizer's behalf, and the draft has been flushed to disk just before it
	opens, so nothing is at risk on that hop.

	Leaving keeps the draft (it is flushed, not cleared), so the copy promises a
	restore rather than threatening a loss — the restore banner at the top of
	this form is where the organizer can discard it.
-->
<UnsavedChangesGuard
	dirty={isDirty}
	enabled={!showAuthModal}
	themeColor={selectedColor}
	title="Leave Create Event?"
	message="Your progress is saved as a draft on this device. Open Create Event again to restore it, or stay and finish now."
	stayLabel="Keep editing"
	leaveLabel="Leave for now"
	onDiscard={() => draftAutosaver.flush()}
/>
