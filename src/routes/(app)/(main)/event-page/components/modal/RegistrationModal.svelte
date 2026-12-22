<script module lang="ts">
	/** Per-instance prefix so label `for` / input `id` pairs never collide. */
	let instanceCount = 0;
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { sanitizeHtml } from '$lib/security/sanitizeHtml';
	import { safeHref } from '$lib/security/safeUrl';
	import { page } from '$app/stores';
	import {
		getPublicEventPage,
		getPublicSeats,
		getGroupRegistrationMembers,
		uploadRegistrationAttachment
	} from '$lib/services/event.services';
	import {
		attendeePaymentInitiate,
		verifyAndSettleTicketPayment,
	} from '$lib/services/payment.services';
	import { applyCouponPreview, type CouponPreview } from '$lib/services/coupon.services';
	import {
		initiateContribution,
		verifyAndSettleContribution,
		contributionErrorCopy,
	} from '$lib/services/contribution.services';
	import { authState, getToken, isAuthenticated } from '$lib/stores/auth.store';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { getEventTheme } from '$lib/stores/eventTheme';
	import type { Color } from '$lib/utils/colors';
	import { colors } from '$lib/utils/colors';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import AddToCalendarMenu from '$lib/components/AddToCalendarMenu.svelte';
	import Dropdown from '../Dropdown.svelte';
	import SeatMapViewer from '$lib/seating/SeatMapViewer.svelte';

	export let open = false;
	export let eventData: any = null;
	export let selectedTicketId: string = '';
	export let ticketTypes: any[] = [];
	export let registrationFields: any[] = [];
	export let ticketQuantity: number = 1;
	export let isGroupRegistration: boolean = false;
	export let eventIdOverride: string = '';
	export let embedMode: boolean = false;
	export let themeOverride: Color | null = null;
	export let onRegistrationSuccess: ((payload: any) => void) | null = null;
	/**
	 * P0-2 — raised when the server rejects the submission because the EVENT is
	 * full. The public page cannot derive capacity itself when the organizer hid
	 * the attendee count (`attendeeCount` arrives null by design), so this
	 * rejection is the only signal that can surface the waitlist.
	 */
	export let onEventFull: (() => void) | null = null;
	export let resumeRegistration: {
		registrationId: string;
		ticketTypeId?: string;
		registrationToken?: string | null;
		isGroupLead?: boolean;
		groupId?: string | null;
	} | null = null;
	/**
	 * Celebration-layer flags RESOLVED by the server (`/public` → `features`).
	 *
	 * Passed in rather than re-derived here: `guestContributions.enabled` is the
	 * AND of the legacy `donationsEnabled` master switch and the config block,
	 * and getting that wrong in either direction is a money bug.
	 */
	export let features: any = null;

	$: eventId = eventIdOverride || $page.params.id || eventData?._id || '';
	$: themeColor = themeOverride ?? (eventId ? getEventTheme(eventId) : colors[0]);

	const uid = `reg-modal-${++instanceCount}`;
	const formId = `${uid}-form`;

	function emitRegistrationSuccess(reg: any) {
		if (!onRegistrationSuccess || !reg) return;
		onRegistrationSuccess({
			registrationId: reg.registration_id,
			attendeeId: reg.attendeeId,
			eventId,
			ticketTypeId: selectedTicketId || reg.ticketTypeId,
			seatId: reg.registration_data?.linked_seat_id || undefined,
			status: reg.attendee_status || 'ATTENDING',
			email: reg.attendee_details?.email || email.trim().toLowerCase(),
			firstName: reg.attendee_details?.firstName || firstName.trim(),
			lastName: reg.attendee_details?.lastName || lastName.trim(),
		});
	}

	/**
	 * GAP 9 — the promoter code this visitor arrived with, if any.
	 *
	 * Read from sessionStorage (written by the event page when it saw `?ref=`)
	 * rather than from the URL: the code has to survive the modal being opened
	 * after a navigation that dropped the query string. Session-scoped and
	 * keyed per event so a code never bleeds into a different event's sale.
	 *
	 * Returns `undefined` rather than an empty string — an empty `refCode` in
	 * the body is a field the server would have to defend against, and there
	 * is no reason to send one.
	 */
	function promoterRefCode(): string | undefined {
		try {
			return sessionStorage.getItem(`rondwell_ref_${eventId}`) || undefined;
		} catch {
			// Private-browsing modes can throw on storage access. A missing
			// referral must never block somebody's registration.
			return undefined;
		}
	}
	$: selectedTicket = ticketTypes.find((t: any) => t._id === selectedTicketId) ?? null;

	// Filter registration fields for the selected ticket type
	$: filteredFields = registrationFields
		.filter((f: any) => {
			if (!f.ticketTypeIds || f.ticketTypeIds.length === 0) return true;
			return f.ticketTypeIds.includes(selectedTicketId);
		})
		.sort((a: any, b: any) => a.order - b.order);

	// Form state
	let firstName = '';
	let lastName = '';
	let email = '';
	let phone = '';
	let ethAddress = '';
	let solAddress = '';
	let answers: Record<string, any> = {};
	let errors: Record<string, string> = {};
	let uploadingFields: Record<string, boolean> = {};
	let uploadedFileNames: Record<string, string> = {};
	let uploadErrors: Record<string, string> = {};
	$: anyUploading = Object.values(uploadingFields).some(Boolean);
	let submitting = false;
	/**
	 * True while the Paystack ticket popup is open. The popup is an iframe on
	 * <body>, outside this dialog, so the focus trap must stand down or it would
	 * pull focus out of the card form.
	 */
	let paystackOpen = false;

	/**
	 * P1-8 — while a registration or payment request (or a Paystack popup) is in
	 * flight the dialog cannot be dismissed: closing mid-request would hide the
	 * result the guest is waiting for.
	 */
	$: modalBusy = submitting || contributionSubmitting || paystackOpen;

	function closeModal() {
		if (modalBusy) return;
		open = false;
	}

	/** Step-1 CTA state, shared by the in-form button and the mobile sticky bar. */
	$: step1Disabled = submitting || anyUploading;
	$: step1Label = selectedTicket?.requiresApproval ? 'Request to Get In' : 'Register';
	/** Measured height of the mobile sticky bar (0 on `sm+`, where it is hidden). */
	let mobileCtaHeight = 0;
	/** Same total the summary card shows, for the mobile sticky bar. */
	$: summaryTotalLabel =
		couponPreview && appliedCouponCode
			? formatMoney(couponPreview.finalPrice, selectedTicket?.currency ?? 'NGN', { minimumFractionDigits: 0 })
			: formatTicketTotalForQty(selectedTicket, isGroupRegistration ? ticketQuantity : 1);

	/** Control id for each `errors` key, so a failed submit can show the first problem. */
	function errorControlId(key: string): string {
		const fixed: Record<string, string> = {
			firstName: 'first-name',
			email: 'email',
			dateOfBirth: 'dob',
			phone: 'phone',
			ethAddress: 'eth-address',
			solAddress: 'sol-address',
		};
		return fixed[key] ? `${uid}-${fixed[key]}` : `${uid}-field-${key}`;
	}

	/**
	 * The sticky mobile CTA can be tapped from anywhere in the form, so a
	 * validation failure has to bring the first invalid field into view —
	 * centred, so it is not left behind the bar.
	 */
	async function revealFirstError() {
		const firstKey = Object.keys(errors)[0];
		if (!firstKey) return;
		await tick();
		const el = document.getElementById(errorControlId(firstKey));
		if (!el) return;
		el.scrollIntoView({ block: 'center', behavior: 'smooth' });
		el.focus({ preventScroll: true });
	}

	/**
	 * Parse a JSON response body, or `null` when it is empty or not JSON. The
	 * failure is reported rather than swallowed, and callers treat `null` as
	 * "unknown" — never as success.
	 */
	async function readJsonBody(res: Response, scope: string): Promise<any | null> {
		try {
			return await res.json();
		} catch (err) {
			reportNonFatal(scope, err, { status: res.status, eventId });
			return null;
		}
	}

	function authJsonHeaders(): Record<string, string> {
		const token = getToken();
		return token
			? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
			: { 'Content-Type': 'application/json' };
	}

	async function handleFileFieldChange(fid: string, file: File | undefined) {
		if (!file || !eventId) return;
		uploadErrors = { ...uploadErrors, [fid]: '' };
		if (file.size > 5 * 1024 * 1024) {
			uploadErrors = { ...uploadErrors, [fid]: 'File size must be 5 MB or smaller.' };
			return;
		}
		uploadingFields = { ...uploadingFields, [fid]: true };
		try {
			const uploaded = await uploadRegistrationAttachment(eventId, file);
			answers = { ...answers, [fid]: uploaded.url };
			uploadedFileNames = { ...uploadedFileNames, [fid]: uploaded.fileName || file.name };
		} catch (err: any) {
			uploadErrors = { ...uploadErrors, [fid]: err?.message || 'File upload failed. Please try again.' };
		} finally {
			uploadingFields = { ...uploadingFields, [fid]: false };
		}
	}
	let submitError = '';
	/**
	 * True when the payment went through but the seat has not been confirmed
	 * back to us yet. The confirmation screen says so instead of asserting a
	 * confirmation we have not actually observed — settlement completes
	 * server-side (webhook, or the payment service's recovery sweep) and the
	 * ticket email follows, so this is "not yet", never "lost".
	 */
	let pendingConfirmation = false;
	let selectedGateway: 'PAYSTACK' = 'PAYSTACK';

	// ── Coupon / discount code ─────────────────────────────────────────────
	let couponInput = '';
	let appliedCouponCode = '';
	let couponPreview: CouponPreview | null = null;
	let couponError = '';
	let couponLoading = false;

	async function applyCoupon() {
		couponError = '';
		const codeStr = couponInput.trim().toUpperCase();
		if (!codeStr) {
			couponError = 'Enter a code first.';
			return;
		}
		const qty = isGroupRegistration ? ticketQuantity : 1;
		const currency = selectedTicket?.currency ?? 'NGN';
		const unitKobo = selectedTicket?.price ? majorToKobo(selectedTicket.price, currency) : 0;
		couponLoading = true;
		try {
			const preview = await applyCouponPreview({
				quantity: qty,
				originalPrice: unitKobo,
				couponCode: codeStr,
				eventId,
				ticketTypeId: selectedTicketId,
				currency
			});
			couponPreview = preview;
			appliedCouponCode = codeStr;
		} catch (e: any) {
			couponPreview = null;
			appliedCouponCode = '';
			couponError = e?.message ?? 'This code could not be applied.';
		} finally {
			couponLoading = false;
		}
	}

	function clearCoupon() {
		couponInput = '';
		appliedCouponCode = '';
		couponPreview = null;
		couponError = '';
	}

	// Terms expand/collapse state per field
	let termsExpanded: Record<string, boolean> = {};

	// Registration form settings from event
	$: phoneEnabled = eventData?.registrationFormSettings?.phoneEnabled ?? 'OFF';
	$: ethAddressEnabled = eventData?.registrationFormSettings?.ethAddressEnabled ?? 'OFF';
	$: solAddressEnabled = eventData?.registrationFormSettings?.solAddressEnabled ?? 'OFF';

	// ── GAP 7 — age restriction ───────────────────────────────────────────
	//
	// The server is the authority: it recomputes the age against the event's
	// START (not "now"), and for ID_REQUIRED events it also demands verified
	// KYC. Everything here is UX — catching an obvious problem before the
	// round-trip and rendering the right recovery action afterwards.
	$: ageRestriction = features?.ageRestriction ?? eventData?.ageRestriction ?? null;
	$: ageGateOn = ageRestriction?.enabled === true;
	$: minimumAge = ageRestriction?.minimumAge ?? 18;
	$: idVerificationRequired = ageRestriction?.verificationMethod === 'ID_REQUIRED';
	let dateOfBirth = '';
	/** Set when the failure was specifically the age gate, so we can show a CTA. */
	let ageErrorCode = '';

	/** Latest date of birth that satisfies the gate, for the input's `max`. */
	$: maxDobForAge = (() => {
		const start = eventData?.startDateTime ? new Date(eventData.startDateTime) : new Date();
		const d = new Date(start);
		d.setFullYear(d.getFullYear() - minimumAge);
		return d.toISOString().slice(0, 10);
	})();

	// ── GAP 6 — guest cash contributions ──────────────────────────────────
	//
	// The contribution is a SEPARATE Paystack charge from the ticket. Bundling
	// them into one would break TicketPayment reconciliation, the payout-reserve
	// maths and per-ticket refunds — so this step runs only once the
	// registration itself is already complete.
	$: contributionConfig = contributionPrompt ?? features?.guestContributions ?? null;
	$: contributionsOn = contributionConfig?.enabled === true;
	/** Echoed by the registration response, so it reflects the event at RSVP time. */
	let contributionPrompt: any = null;
	let contributionAmountKobo = 0;
	let contributionCustomMajor = '';
	let contributionMessage = '';
	let contributionAnonymous = false;
	let contributionSubmitting = false;
	let contributionError = '';
	let contributionDone = false;

	// Steps: 'form' | 'group-members' | 'seats' | 'payment' | 'contribute' | 'confirmation'
	let step: 'form' | 'group-members' | 'seats' | 'payment' | 'contribute' | 'confirmation' = 'form';
	let registrationResult: any = null;
	let selectedSeatId = '';
	let selectedSeatNumber = '';
	/**
	 * The hold token for the chosen seat.
	 *
	 * Held seats are `RESERVED` until payment succeeds, at which point the
	 * cascade converts the hold to `OCCUPIED`. Keeping the token here means
	 * an abandoned registration can release the seat instead of leaving it
	 * reserved for the full window.
	 */
	let selectedSeatHoldToken = '';
	let hasSeatLayout = false;

	/**
	 * FE-P1-13 (FA-3.5) — FX preview state.
	 *
	 * Populated after `attendeePaymentInitiate` returns. The backend already
	 * locks the rate at checkout and persists it on the transaction; this is
	 * a display-only echo so the user knows exactly how much will be charged
	 * before opening the Paystack popup. Pre-flight FX preview will move to a
	 * dedicated `/payment/fx/preview` endpoint when it lands.
	 */
	type FxPreview = {
		sourceCurrency: string;
		sourceAmountKobo: number;
		targetCurrency: string;
		targetAmountKobo: number;
		formattedSource: string;
		formattedTarget: string;
		rateLabel: string;
	};
	let fxPreview: FxPreview | null = null;

	/**
	 * FE-P3-05 (FA-3.1, NEW-1.2, NEW-10.2) — Group purchase per-member
	 * registrations. The backend pre-creates N placeholders on the group
	 * register call and finalizes each on payment success with its own QR.
	 * After payment confirmation we fetch them so the modal can show
	 * every member's QR / passcode instead of only the lead's.
	 */
	let groupMemberRegistrations: any[] = [];
	let loadingGroupMembers = false;
	let groupMembersFetchAttempted = false;
	/** P1-10 — the member tickets could not be loaded; shown as Retry, not hidden. */
	let groupMembersError = false;
	let groupQrIndex = 0;

	// Group members state
	interface GroupMember {
		firstName: string;
		lastName: string;
		email: string;
	}
	let groupMembers: GroupMember[] = [];
	let editingMemberIndex: number = -1;
	let memberFirstName = '';
	let memberLastName = '';
	let memberEmail = '';
	let memberErrors: Record<string, string> = {};

	$: groupMemberCount = isGroupRegistration ? ticketQuantity - 1 : 0;

	// Initialize group members array when quantity changes
	$: if (isGroupRegistration && groupMembers.length !== groupMemberCount) {
		const existing = [...groupMembers];
		groupMembers = Array.from({ length: groupMemberCount }, (_, i) => existing[i] ?? { firstName: '', lastName: '', email: '' });
	}

	function resetForm() {
		firstName = '';
		lastName = '';
		email = '';
		phone = '';
		ethAddress = '';
		solAddress = '';
		answers = {};
		errors = {};
		uploadingFields = {};
		uploadedFileNames = {};
		uploadErrors = {};
		couponInput = '';
		appliedCouponCode = '';
		couponPreview = null;
		couponError = '';
		couponLoading = false;
		submitting = false;
		submitError = '';
		dateOfBirth = '';
		ageErrorCode = '';
		contributionPrompt = null;
		contributionAmountKobo = 0;
		contributionCustomMajor = '';
		contributionMessage = '';
		contributionAnonymous = false;
		contributionSubmitting = false;
		contributionError = '';
		contributionDone = false;
		step = 'form';
		registrationResult = null;
		selectedSeatId = '';
		selectedSeatNumber = '';
		selectedSeatHoldToken = '';
		hasSeatLayout = false;
		groupMembers = [];
		editingMemberIndex = -1;
		memberFirstName = '';
		memberLastName = '';
		memberEmail = '';
		memberErrors = {};
		fxPreview = null;
		groupMemberRegistrations = [];
		loadingGroupMembers = false;
		groupMembersFetchAttempted = false;
		groupMembersError = false;
		groupQrIndex = 0;
		paystackOpen = false;
	}

	let prevOpen = false;
	$: if (open && !prevOpen) {
		resetForm();
		if ($isAuthenticated && $authState.user) {
			const u = $authState.user;
			const fullName = ($authState.activeProfile?.name || '').trim();
			const parts = fullName.split(/\s+/).filter(Boolean);
			firstName = parts[0] || '';
			lastName = parts.slice(1).join(' ') || '';
			email = (u.email || '').trim();
			phone = (u.phoneNumber || '').trim();
		}
		if (resumeRegistration?.registrationId) {
			registrationResult = {
				registration_id: resumeRegistration.registrationId,
				registrationToken: resumeRegistration.registrationToken ?? undefined,
				ticketTypeId: resumeRegistration.ticketTypeId ?? selectedTicketId,
				group_id: resumeRegistration.groupId ?? undefined,
			};
			if (resumeRegistration.registrationToken) {
				step = 'payment';
			}
		} else if (eventId && selectedTicketId) {
			// Check if this ticket type has a seat layout
			getPublicSeats(eventId, selectedTicketId).then(data => {
				hasSeatLayout = !!(data.layout && data.layout.elements?.length > 0);
			}).catch((err) => {
				// Seat choice is optional (the seat step offers "Skip"), so a failed
				// layout lookup falls back to registering without one.
				reportNonFatal('registration:seat-layout', err, { eventId, ticketTypeId: selectedTicketId });
				hasSeatLayout = false;
			});
		}
	}
	$: prevOpen = open;

	/**
	 * FE-P3-05 — load every member registration for a group purchase.
	 *
	 * Runs once automatically (see the reactive trigger at the end of the
	 * script); after that only the inline Retry calls it, so a failing endpoint
	 * cannot loop. The service resolves `[]` on any failure, and a group
	 * purchase always has member rows, so an empty answer is a failed load.
	 */
	async function loadGroupMemberRegistrations() {
		if (!isGroupRegistration || !registrationResult) return;
		const groupId =
			registrationResult.groupId ??
			registrationResult.group_id ??
			registrationResult.registration_group_id ??
			registrationResult.registrationId ??
			registrationResult.registration_id;
		if (!groupId) return;
		loadingGroupMembers = true;
		groupMembersFetchAttempted = true;
		groupMembersError = false;
		try {
			const members = await getGroupRegistrationMembers(eventId, groupId);
			if (Array.isArray(members) && members.length > 0) {
				groupMemberRegistrations = members;
			} else {
				groupMembersError = true;
				reportNonFatal('registration:group-members', 'no member registrations returned', { eventId, groupId });
			}
		} catch (err) {
			groupMembersError = true;
			reportNonFatal('registration:group-members', err, { eventId, groupId });
		} finally {
			loadingGroupMembers = false;
		}
	}

	function isValidEmail(e: string) {
		return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
	}

	/**
	 * Whole years old at the event's START, not today.
	 *
	 * Mirrors `computeAgeAt` on the server. Measuring "now" would wrongly turn
	 * away a guest who turns {minimumAge} the day before the event — the exact
	 * case organizers complain about.
	 */
	function computeAgeAtEventStart(dob: Date): number {
		const asOf = eventData?.startDateTime ? new Date(eventData.startDateTime) : new Date();
		let age = asOf.getUTCFullYear() - dob.getUTCFullYear();
		const monthDelta = asOf.getUTCMonth() - dob.getUTCMonth();
		if (monthDelta < 0 || (monthDelta === 0 && asOf.getUTCDate() < dob.getUTCDate())) age -= 1;
		return age;
	}

	function validate(): boolean {
		errors = {};
		if (!firstName.trim()) errors['firstName'] = 'First name is required.';
		if (!email.trim()) errors['email'] = 'Email is required.';
		else if (!isValidEmail(email)) errors['email'] = 'Please enter a valid email.';

		// GAP 7 — date of birth. Client-side is a courtesy only: the server
		// recomputes the age against the event's START and re-runs the KYC check,
		// so a tampered payload gains nothing.
		if (ageGateOn) {
			if (!dateOfBirth) {
				errors['dateOfBirth'] = 'Please enter your date of birth.';
			} else {
				const dob = new Date(dateOfBirth);
				if (Number.isNaN(dob.getTime()) || dob.getTime() > Date.now()) {
					errors['dateOfBirth'] = 'Please enter a valid date of birth.';
				} else if (computeAgeAtEventStart(dob) < minimumAge) {
					errors['dateOfBirth'] = `You must be at least ${minimumAge} to attend this event.`;
				}
			}
		}

		if (phoneEnabled === 'REQUIRED' && !phone.trim()) errors['phone'] = 'Phone number is required.';
		if (ethAddressEnabled === 'REQUIRED' && !ethAddress.trim()) errors['ethAddress'] = 'Ethereum address is required.';
		if (solAddressEnabled === 'REQUIRED' && !solAddress.trim()) errors['solAddress'] = 'Solana address is required.';

		for (const field of filteredFields) {
			if (field.isRequired) {
				const val = answers[field._id ?? field.formId];
				if (!val || (typeof val === 'string' && !val.trim())) {
					errors[field._id ?? field.formId] = `${field.fieldName} is required.`;
				}
				if (Array.isArray(val) && val.length === 0) {
					errors[field._id ?? field.formId] = `${field.fieldName} is required.`;
				}
			}
		}
		return Object.keys(errors).length === 0;
	}

	function formatTicketTotalForQty(ticket: any, qty: number): string {
		// FE-P0-01 / FE-P1-16: route every ticket-price string through the
		// currency-aware `formatMoney(amountKobo, currency)` helper. Until the
		// backend serves `priceKobo` directly we convert the legacy major-unit
		// `ticket.price` at the boundary exactly once via `majorToKobo`.
		if (!ticket || ticket.isFree || !ticket.price) return 'FREE';
		const currency = ticket.currency ?? 'NGN';
		const totalKobo = majorToKobo(ticket.price, currency) * Math.max(1, qty);
		return formatMoney(totalKobo, currency, { minimumFractionDigits: 0 });
	}

	function formatDate(dt: string): string {
		if (!dt) return '';
		const d = new Date(dt);
		return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
	}

	async function handleSubmit() {
		if (anyUploading) {
			submitError = 'Please wait for file uploads to finish before continuing.';
			return;
		}
		if (!validate()) {
			void revealFirstError();
			return;
		}

		// If group registration, go to group members step
		if (isGroupRegistration && step === 'form') {
			step = 'group-members';
			return;
		}

		// If seat layout exists, go to seat selection first
		if (hasSeatLayout && step === 'form') {
			step = 'seats';
			return;
		}

		await proceedToRegistration();
	}

	/**
	 * Group member validation. Dependencies are passed in explicitly so the
	 * reactive statement below tracks them — Svelte can't see inside a
	 * zero-arg function, which is why the Continue button used to stay
	 * disabled after members were filled in.
	 */
	function validateGroupMembers(
		members: GroupMember[] = groupMembers,
		leadEmail: string = email
	): boolean {
		for (const m of members) {
			if (!m.firstName.trim() || !m.email.trim()) return false;
			if (!isValidEmail(m.email)) return false;
		}
		// Every attendee in the purchase needs a unique email, lead included.
		const allEmails = [leadEmail.toLowerCase(), ...members.map((m) => m.email.toLowerCase())];
		return new Set(allEmails).size === allEmails.length;
	}

	$: groupMembersValid = validateGroupMembers(groupMembers, email);

	function validateMemberForm(): boolean {
		memberErrors = {};
		if (!memberFirstName.trim()) memberErrors['firstName'] = 'First name is required.';
		if (!memberEmail.trim()) memberErrors['email'] = 'Email is required.';
		else if (!isValidEmail(memberEmail)) memberErrors['email'] = 'Please enter a valid email.';
		else {
			// Check for duplicates
			const allEmails = [email.toLowerCase(), ...groupMembers.map((m, i) => i !== editingMemberIndex ? m.email.toLowerCase() : '')].filter(Boolean);
			if (allEmails.includes(memberEmail.trim().toLowerCase())) {
				memberErrors['email'] = 'This email is already used by another attendee.';
			}
		}
		return Object.keys(memberErrors).length === 0;
	}

	function saveMember() {
		if (!validateMemberForm()) return;
		groupMembers[editingMemberIndex] = {
			firstName: memberFirstName.trim(),
			lastName: memberLastName.trim(),
			email: memberEmail.trim().toLowerCase(),
		};
		groupMembers = groupMembers;
		editingMemberIndex = -1;
		memberFirstName = '';
		memberLastName = '';
		memberEmail = '';
		memberErrors = {};
	}

	function openMemberEditor(index: number) {
		const m = groupMembers[index];
		memberFirstName = m.firstName;
		memberLastName = m.lastName;
		memberEmail = m.email;
		editingMemberIndex = index;
		memberErrors = {};
	}

	function closeMemberEditor() {
		editingMemberIndex = -1;
		memberFirstName = '';
		memberLastName = '';
		memberEmail = '';
		memberErrors = {};
	}

	async function proceedToRegistration() {
		submitting = true;
		submitError = '';

		const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;
		const formAnswers = filteredFields.flatMap((f: any) => {
			const fid = f._id ?? f.formId;
			const val = answers[fid];

			// Skip empty answers
			if (val === undefined || val === null || val === '') return [];

			let answerValue = '';

			if (f.fieldType === 'TERMS_CHECKBOX') {
				if (!val) return [];
				const sig = answers[fid + '_signature'];
				answerValue = sig ? `Accepted (Signed: ${sig})` : 'Accepted';
			} else if (f.fieldType === 'CHECKBOX') {
				answerValue = val ? 'Yes' : 'No';
			} else if (Array.isArray(val)) {
				const items = val.map((v: any) => typeof v === 'object' ? (v.value || v.label || String(v)) : String(v));
				answerValue = items.join(', ');
			} else {
				answerValue = String(val);
			}

			if (!answerValue) return [];

			const result: Array<{ field_id: string; answer_value: string }> = [
				{ field_id: fid, answer_value: answerValue },
			];

			if (f.fieldType === 'TERMS_CHECKBOX' && answers[fid + '_signature']) {
				result.push({
					field_id: fid + '_signature',
					answer_value: answers[fid + '_signature'],
				});
			}

			return result;
		});

		const isPaid = selectedTicket && !selectedTicket.isFree && selectedTicket.price && selectedTicket.price > 0;

		try {
			// Step 1: Create attendee entry
			const attendeeRes = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/attendees/register`, {
				method: 'POST',
				headers: authJsonHeaders(),
				body: JSON.stringify({
					email: email.trim().toLowerCase(),
					firstName: firstName.trim(),
					lastName: lastName.trim(),
					ticketTypeId: selectedTicketId || undefined,
				}),
			});
			const attendeeData = await attendeeRes.json();
			if (!attendeeRes.ok) throw new Error(attendeeData.message ?? 'Failed to create attendee');

			// P1-15: capture the registration token issued by event-service. The
			// payment service trusts this token (not raw IDs) for the public
			// ticket-purchase route.
			//
			// M-72 removed the attendee record from this response, so the token is
			// now the ONLY thing carrying our attendeeId. It is forwarded to the
			// registration call below, which reads the id out of the signed claims.
			// Reading `attendeeData.data._id` here (as this used to) yielded
			// `undefined` against any current backend and broke registration.
			let registrationToken: string | undefined = attendeeData.registrationToken;
			if (!registrationToken) {
				throw new Error('Registration could not be started. Please try again.');
			}
			// Older backends still returned the record; harmless to keep reading.
			const attendeeId =
				attendeeData.data?._id ?? attendeeData.data?.id ?? attendeeData.attendeeId;

			// GROUP REGISTRATION PATH
			if (isGroupRegistration && groupMembers.length > 0) {
				const groupRegRes = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/register/group`, {
					method: 'POST',
					headers: authJsonHeaders(),
					body: JSON.stringify({
						eventId,
						// The lead's attendeeId is read from these signed claims server-side.
						registrationToken,
						ticketTypeId: selectedTicketId || undefined,
						leadDetails: {
							attendeeId,
							email: email.trim().toLowerCase(),
							firstName: firstName.trim(),
							lastName: lastName.trim(),
						},
						members: groupMembers,
						form_answers: formAnswers,
						// GAP 7 — the LEAD declares for themselves only. Each member
						// declares their own DOB when they complete their profile;
						// a lead cannot vouch for a friend's age, and one shared
						// declaration would make the door audit trail worthless.
						dateOfBirth: ageGateOn && dateOfBirth ? dateOfBirth : undefined,
						// GAP 9 — the group LEAD carries the referral. One attribution
						// per registration is enforced by a unique index server-side,
						// so a group of six credits the promoter once, not six times.
						refCode: promoterRefCode(),
					}),
				});
				const groupRegData = await groupRegRes.json();
				if (!groupRegRes.ok) throw new Error(groupRegData.error ?? groupRegData.message ?? 'Group registration failed');

				// The endpoint now returns the whole purchase: group_id, the lead's
				// registration_id and every member's registration_id. We used to
				// re-fetch the lead registration here because the response was
				// empty — which meant `group_id` was frequently missing and the
				// group payment callback silently degraded to the single-ticket
				// path, leaving members unconfirmed.
				registrationResult = {
					...groupRegData,
					attendeeId
				};
				// GAP 6 — the server echoes the contribution config it actually has,
				// with enablement already resolved. Never re-derive it here.
				if (groupRegData.contributionPrompt) contributionPrompt = groupRegData.contributionPrompt;
				// C-05 — the "defensive fallback for an older backend build" that
				// used to sit here has been REMOVED. It called
				// `GET /registrations/event/:eventId/attendee/:attendeeId`
				// anonymously, and that route was an unauthenticated dump of a
				// full registration document — name, email, custom answers and
				// both door credentials (`event_passcode`, `qr_code_data`) — for
				// any (eventId, attendeeId) pair. The route now requires
				// `ATTENDEES_VIEW` on the event, so a guest cannot call it at all.
				//
				// Nothing is lost: `register/group` has returned `registration_id`
				// (and `group_id`, and `member_registration_ids`) since the group
				// cascade fix, so this branch was already dead against any current
				// backend.
				if (!registrationResult.registration_id) {
					throw new Error(
						'Group registration did not return a registration id. Please try again.'
					);
				}

				// P1-15: attach the registrationToken so the payment step can
				// forward it to the payment service. The token was issued at
				// attendee-create time and binds (eventId, attendeeId, ticketTypeId).
				if (registrationToken) {
					registrationResult.registrationToken = registrationToken;
				}

				if (isPaid) {
					step = 'payment';
				} else {
					// Free group: the backend already activated the whole group
					// (every seat finalized, invites sent) inside register/group, so
					// there is nothing to finalize from here. Just show the ticket.
					registrationResult.attendee_status = selectedTicket?.requiresApproval ? 'UNAPPROVED' : 'ATTENDING';
					emitRegistrationSuccess(registrationResult);
					step = nextStepAfterRegistration();
				}
				return;
			}

			// SINGLE REGISTRATION PATH (unchanged)
			const regRes = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/register`, {
				method: 'POST',
				headers: authJsonHeaders(),
				body: JSON.stringify({
					eventId,
					// The attendeeId is read from these signed claims server-side.
					registrationToken,
					attendeeId,
					attendee_details: {
						email: email.trim().toLowerCase(),
						firstName: firstName.trim(),
						lastName: lastName.trim(),
					},
					ticketTypeId: selectedTicketId || undefined,
					form_answers: formAnswers,
					linked_seat_id: selectedSeatId || undefined,
					// GAP 7 — persisted on the registration as the door audit trail.
					dateOfBirth: ageGateOn && dateOfBirth ? dateOfBirth : undefined,
					// GAP 9 — echo the promoter code this visitor arrived with. The
					// server validates it belongs to THIS event and is APPROVED, and
					// refuses self-referrals, so a hand-typed code buys nothing.
					refCode: promoterRefCode(),
				}),
			});
			const regData = await regRes.json();
			if (!regRes.ok) {
				// Carry the backend's `code`/`meta`/`status` onto the Error so the
				// catch block's code-based branches (SOLD_OUT, PLAN_LIMIT_EXCEEDED,
				// …) actually fire. Throwing a bare `new Error(message)` discarded
				// all of that and forced every failure through the generic fallback.
				const err = new Error(regData.message ?? regData.error ?? 'Registration failed') as any;
				err.code = regData.code;
				err.meta = regData.meta;
				err.status = regRes.status;
				err.data = regData;
				throw err;
			}

			registrationResult = regData.registration;
			if (regData.contributionPrompt) contributionPrompt = regData.contributionPrompt;
			// P1-15: prefer the registration-time token (binds the chosen
			// ticketTypeId), fall back to the attendee-create token.
			if (regData.registrationToken) {
				registrationToken = regData.registrationToken;
			}
			if (registrationResult && registrationToken) {
				registrationResult.registrationToken = registrationToken;
			}

			if (isPaid) {
				step = 'payment';
			} else {
				const finalizeRes = await fetch(
					`${EVENT_URL}/api/v1/events/${eventId}/registrations/finalize/${registrationResult.registration_id}`,
					{ method: 'POST', headers: authJsonHeaders() }
				);
				// P1-10 — a free registration that did not finalize stays PENDING
				// (nothing else will finalize it), so it must not be shown as
				// confirmed. Submitting again is safe: the server reuses the
				// PENDING row and retries the finalize.
				const finalizeBody = await readJsonBody(finalizeRes, 'registration:finalize-free');
				if (!finalizeRes.ok || finalizeBody?.status === 'PENDING_PAYMENT_CONFIRMATION') {
					reportNonFatal(
						'registration:finalize-free',
						finalizeBody?.error ?? finalizeBody?.message ?? 'registration not finalized',
						{ eventId, status: finalizeRes.status }
					);
					throw new Error("We couldn't confirm your registration. Please try again.");
				}
				registrationResult.attendee_status = selectedTicket?.requiresApproval ? 'UNAPPROVED' : 'ATTENDING';
				emitRegistrationSuccess(registrationResult);
				step = nextStepAfterRegistration();
			}
		} catch (e: any) {
			const msg = e.message ?? '';
			const code = (e.code ?? e.data?.code ?? '').toUpperCase();
			const meta = e.meta ?? e.data?.meta ?? {};
			ageErrorCode = '';

			// GAP 7 — the age gate. These need their own branch because the
			// recovery action differs per code: fix the date, verify ID, or
			// nothing at all (genuinely too young).
			if (code.startsWith('AGE_')) {
				ageErrorCode = code;
				if (code === 'AGE_RESTRICTED') {
					submitError = meta.minimumAge
						? `You must be at least ${meta.minimumAge} years old to attend this event.`
						: msg;
				} else if (code === 'AGE_ID_REQUIRED') {
					submitError =
						'This event requires a verified ID. Sign in and complete identity verification, then try again.';
				} else if (code === 'AGE_ID_CHECK_UNAVAILABLE') {
					submitError = 'We could not verify your identity right now. Please try again in a moment.';
				} else if (code === 'AGE_DOB_REQUIRED') {
					submitError = meta.minimumAge
						? `This event is ${meta.minimumAge}+. Please provide your date of birth to continue.`
						: msg;
					errors = { ...errors, dateOfBirth: 'Please enter your date of birth.' };
				} else {
					submitError = msg || 'Please enter a valid date of birth.';
				}
			}
			// FE-P2-11-A: server-side sales-window enforcement.
			else if (code === 'SALES_NOT_OPEN') {
				const dt = meta.salesStartDate ? new Date(meta.salesStartDate).toLocaleString() : '';
				submitError = dt
					? `Sales open on ${dt}. Set a reminder?`
					: "Sales for this ticket type haven't opened yet.";
			} else if (code === 'SALES_CLOSED') {
				const dt = meta.salesEndDate ? new Date(meta.salesEndDate).toLocaleString() : '';
				submitError = dt
					? `Sales for this ticket type ended ${dt}.`
					: 'Sales for this ticket type have ended.';
			} else if (code === 'PLAN_LIMIT_EXCEEDED' || msg.toLowerCase().includes('plan limit')) {
				// The organizer's plan cap for this event has been reached. Show a
				// clean, attendee-facing message — never the raw internal text
				// ("maxParticipantsPerEvent: tier FREE allows 3").
				submitError = 'Registration for this event is full. Please check back later or contact the organizer.';
			} else if (code === 'SOLD_OUT') {
				submitError = 'This ticket type just sold out. Pick another one.';
			} else if (code === 'SEAT_UNAVAILABLE') {
				submitError = 'Someone else just picked that seat. Choose another.';
			} else if (code === 'COUPON_NOT_APPLICABLE_TO_TICKET_TYPE') {
				submitError = "This coupon doesn't apply to the selected ticket type.";
			} else if (code === 'COUPON_PER_USER_LIMIT_REACHED') {
				submitError = "You've already used this coupon the maximum number of times.";
			} else if (e.status === 409 && /coupon/i.test(msg)) {
				submitError = 'This coupon has reached its usage limit. Try another one.';
			} else if (msg.includes('already registered')) {
				submitError = "You're already registered for this event with this email address. Check your inbox for confirmation details.";
			} else if (msg.includes('blocked from registering')) {
				submitError = 'This email has been restricted from registering for events in this collection.';
			} else if (msg.includes('Registration is closed') || msg.includes('event has ended')) {
				submitError = 'Registration for this event is now closed.';
			} else if (msg.includes('Registration is currently closed')) {
				submitError = 'Registration is currently closed for this event. Please check back later.';
			} else if (msg.includes('Ticket type not found')) {
				submitError = 'This ticket type is no longer available. Please select a different ticket.';
			} else if (msg.includes('Duplicate email')) {
				submitError = msg;
			} else if (msg.includes('Not enough capacity')) {
				submitError = msg;
			} else if (msg.includes('already registered')) {
				submitError = msg;
			} else {
				submitError = msg || 'Something went wrong. Please try again.';
			}
			// Also surface the resolved, user-friendly reason on a toast so it's
			// visible even if the inline banner is scrolled out of view.
			if (submitError) toast.error(submitError);
			if (step === 'seats' || step === 'group-members') step = 'form';
			// A WHOLE-event capacity rejection (`event-registration.service.ts:430`,
			// `:914`) is handed to the page so it can offer the waitlist instead of
			// leaving the guest on an error banner. "Only N spots remaining" (`:707`)
			// is deliberately excluded — the event still has room, just not for a
			// group that size.
			if (/maximum attendees|reached capacity/i.test(msg)) onEventFull?.();
		} finally {
			submitting = false;
		}
	}

	/**
	 * Where to go once the registration itself is complete.
	 *
	 * The contribution step runs AFTER registration, never bundled into it —
	 * the guest is already registered by the time we ask, so declining costs
	 * them nothing and a failed gift can never un-register them. That
	 * separation is also what keeps TicketPayment reconciliation, the payout
	 * reserve maths and per-ticket refunds intact.
	 */
	function nextStepAfterRegistration(): 'contribute' | 'confirmation' {
		void trackUserAction('event_registered', { delayMs: 3000 });
		return contributionsOn && !contributionDone ? 'contribute' : 'confirmation';
	}

	/** Suggested chips + a custom box; `0` means nothing chosen yet. */
	$: contributionCurrency = contributionConfig?.currency ?? 'NGN';
	$: contributionMinKobo = contributionConfig?.minKobo ?? 50000;
	$: contributionMaxKobo = contributionConfig?.maxKobo ?? null;
	$: contributionSuggestions = Array.isArray(contributionConfig?.suggestedAmountsKobo)
		? contributionConfig.suggestedAmountsKobo
		: [];

	function chooseContribution(kobo: number) {
		contributionAmountKobo = kobo;
		contributionCustomMajor = '';
		contributionError = '';
	}

	function onCustomContribution() {
		contributionAmountKobo = majorToKobo(contributionCustomMajor, contributionCurrency);
		contributionError = '';
	}

	/**
	 * Start the contribution checkout.
	 *
	 * The amount is payer-chosen (that is the whole point of a gift), so it is
	 * clamped SERVER-SIDE against RPC-resolved bounds at initiate and asserted
	 * again at settlement. The checks here are only to avoid a pointless
	 * round-trip and to show a precise message.
	 */
	async function submitContribution() {
		contributionError = '';
		if (!contributionAmountKobo || contributionAmountKobo <= 0) {
			contributionError = 'Choose or enter an amount first.';
			return;
		}
		if (contributionAmountKobo < contributionMinKobo) {
			contributionError = `The minimum is ${formatMoney(contributionMinKobo, contributionCurrency)}.`;
			return;
		}
		if (contributionMaxKobo && contributionAmountKobo > contributionMaxKobo) {
			contributionError = `The maximum is ${formatMoney(contributionMaxKobo, contributionCurrency)}.`;
			return;
		}

		contributionSubmitting = true;
		try {
			const res = await initiateContribution({
				kind: 'RSVP_CONTRIBUTION',
				eventId,
				// Links the gift to this guest's registration so the organizer's
				// attendee detail can show "contributed ₦5,000".
				registrationId: registrationResult?.registration_id ?? undefined,
				amountKobo: contributionAmountKobo,
				contributorName: `${firstName.trim()} ${lastName.trim()}`.trim() || 'A well-wisher',
				contributorEmail: email.trim().toLowerCase(),
				isAnonymous: contributionAnonymous,
				message: contributionMessage.trim() || undefined,
				successCallbackUrl: `${window.location.origin}/event-page/${eventId}?gift=success`,
				failureCallbackUrl: `${window.location.origin}/event-page/${eventId}?gift=failed`,
			});

			await loadPaystackScript();
			const handler = (window as any).PaystackPop.setup({
				key: res.paystackPublicKey || import.meta.env.VITE_PAYSTACK_PUBLIC_KEY || '',
				email: email.trim().toLowerCase(),
				amount: res.totalAmount,
				currency: res.currency || contributionCurrency,
				ref: res.reference || '',
				metadata: { transactionId: res.reference || '' },
				channels: ['card', 'bank', 'ussd', 'bank_transfer'],
				callback: () => {
					// The webhook is the canonical settlement and is idempotent;
					// this call only makes the thank-you appear immediately, so a
					// failure here is NOT a payment failure and must not be shown
					// as one.
					verifyAndSettleContribution(res.reference, res.verificationToken).finally(() => {
						contributionDone = true;
						contributionSubmitting = false;
						step = 'confirmation';
						toast.success('Thank you — your gift is on its way!');
					});
				},
				onClose: () => {
					contributionError = 'Payment window was closed. You can try again, or skip.';
					contributionSubmitting = false;
				},
			});
			handler.openIframe();
		} catch (e: any) {
			contributionError = contributionErrorCopy(e, 'Could not start the gift payment.');
			contributionSubmitting = false;
		}
	}

	function getFieldInputType(fieldType: string): string {
		switch (fieldType) {
			case 'EMAIL': return 'email';
			case 'PHONE': return 'tel';
			case 'WEBSITE': return 'url';
			default: return 'text';
		}
	}

	function toggleMultiSelect(fieldId: string, option: string) {
		const current = answers[fieldId] ?? [];
		if (current.includes(option)) {
			answers[fieldId] = current.filter((o: string) => o !== option);
		} else {
			answers[fieldId] = [...current, option];
		}
	}

	async function handlePayment() {
		if (!registrationResult) return;
		submitting = true;
		submitError = '';

		const qty = isGroupRegistration ? ticketQuantity : 1;

		try {
			// FE-P0-04: typed initiate via the centralised service helper.
			// The helper enforces the FE-P0-01 contract (no client-side prices)
			// and parses the typed response, including the HMAC verification
			// token needed for `verify-and-settle`.
			const paymentData = await attendeePaymentInitiate({
				attendeeName: `${firstName.trim()} ${lastName.trim()}`.trim() || 'Attendee',
				// P1-15 (FA-10.3): registrationToken is the only trusted source for
				// the (eventId, attendeeId, ticketTypeId) trio. The legacy
				// `attendeeId` field is intentionally omitted — the server
				// rejects it under STRICT_REGISTRATION_TOKEN.
				registrationToken: registrationResult.registrationToken,
				attendeeEmail: email.trim().toLowerCase(),
				eventId,
				organizerId: eventData?.organizerId ?? '',
				ticketDetails: {
					ticketTypeId: selectedTicketId,
					quantity: qty,
					// Optional discount/coupon code. Server validates + applies it;
					// the price itself stays server-resolved (FE-P0-01).
					couponCode: appliedCouponCode || undefined,
					// P1-16 (NEW-2.2 / FA-3.3): unitPrice / price / amount /
					// discountAmount are server-side only. The server resolves the
					// canonical price from event-service.
				},
				paymentMethodDetails: {
					payment_gateway: selectedGateway,
					cardToken: '',
					currency: selectedTicket?.currency ?? 'NGN',
				},
				isGroupPurchase: isGroupRegistration,
				groupMembersEmails: isGroupRegistration ? [email.trim().toLowerCase(), ...groupMembers.map(m => m.email)] : undefined,
				successCallbackUrl: `${window.location.origin}/event-page/${eventId}?payment=success&reg=${registrationResult.registration_id}`,
				failureCallbackUrl: `${window.location.origin}/event-page/${eventId}?payment=failed&reg=${registrationResult.registration_id}`,
				returnWalletPaymentLink: false,
				// Every seat's registration id, lead first. The payment service fans
				// `ticket.purchase.completed` out over this list on settlement, so
				// sending only the lead (the old behaviour) meant a group's members
				// were never finalized by the webhook — they depended entirely on
				// this browser tab surviving the redirect.
				registrationIds: [
					registrationResult.registration_id,
					...(Array.isArray(registrationResult.member_registration_ids)
						? registrationResult.member_registration_ids
						: [])
				].filter(Boolean)
			});

			if (paymentData.checkoutUrl) {
				// FE-P1-13: capture the FX preview if the backend converted
				// the ticket currency for this gateway (e.g. USD-priced
				// ticket paid in NGN via Paystack). The rate is locked on
				// the transaction; this display block echoes it so the user
				// knows the exact amount that will hit their card.
				const ticketCcy = selectedTicket?.currency ?? 'NGN';
				const settledCcy = paymentData.currency ?? ticketCcy;
				if (settledCcy && settledCcy !== ticketCcy) {
					const sourceMajor = Number(selectedTicket?.price ?? 0) * qty;
					const sourceKobo = majorToKobo(sourceMajor, ticketCcy);
					const targetKobo = Number(paymentData.totalAmount ?? 0);
					const sourceMajorActual = sourceKobo / 100;
					const targetMajorActual = targetKobo / 100;
					const rate = sourceMajorActual > 0 ? targetMajorActual / sourceMajorActual : 0;
					fxPreview = {
						sourceCurrency: ticketCcy,
						sourceAmountKobo: sourceKobo,
						targetCurrency: settledCcy,
						targetAmountKobo: targetKobo,
						formattedSource: formatMoney(sourceKobo, ticketCcy),
						formattedTarget: formatMoney(targetKobo, settledCcy),
						rateLabel: rate > 0 ? formatMoney(majorToKobo(rate, settledCcy), settledCcy) : `1 ${settledCcy}`,
					};
				} else {
					fxPreview = null;
				}

				if (selectedGateway === 'PAYSTACK') {
					// Use Paystack inline popup instead of redirect
					await loadPaystackScript();
					// P0-04: capture the HMAC verification token issued by the
					// payment service. The follow-up `verify-and-settle` POST
					// must echo this in the `x-verification-token` header.
					const verificationToken = paymentData.verificationToken ?? '';
					const handler = (window as any).PaystackPop.setup({
						key: paymentData.paystackPublicKey || import.meta.env.VITE_PAYSTACK_PUBLIC_KEY || '',
						email: email.trim().toLowerCase(),
						amount: paymentData.totalAmount,
						currency: paymentData.currency || selectedTicket?.currency || 'NGN',
						ref: paymentData.reference || '',
						metadata: { transactionId: paymentData.reference || '' },
						channels: ['card', 'bank', 'ussd', 'bank_transfer'],
						callback: (_response: any) => {
							const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;
							// The popup is gone; settlement is now in flight, so keep the
							// dialog (and the Pay button) busy until the async block below
							// resets `submitting`.
							paystackOpen = false;
							submitting = true;

							/**
							 * The money is captured by the time this fires, so we always
							 * move the user to the confirmation step. What we must NOT do
							 * is claim their ticket is confirmed when it is not.
							 *
							 * This used to set `attendee_status = 'ATTENDING'` in BOTH the
							 * success and the failure branch, and `verifyAndSettleTicketPayment`
							 * resolves rather than rejects on an HTTP error (it returns
							 * `{ status: res.ok }`), so `.catch()` almost never ran and the
							 * `.then()` branch painted "confirmed" over a settlement that
							 * had returned 401 or 500. That is how the whole failure stayed
							 * invisible: the buyer saw a confirmation, the organizer saw
							 * nothing, and no email was ever sent.
							 *
							 * Settlement is no longer dependent on this call succeeding —
							 * the webhook settles it, and the payment service sweeps for
							 * captured-but-unsettled charges every few minutes — so a
							 * failure here means "not yet", not "lost". We say that.
							 */
							(async () => {
								let confirmed = false;
								try {
									// Step 1: Verify and settle payment (creates wallets,
									// credits organizer, etc). P0-04 / P0-05: forward the HMAC
									// verification token. The route is idempotent, so calling
									// it once per reference is safe even if the webhook wins.
									const settle = await verifyAndSettleTicketPayment(
										paymentData.reference,
										verificationToken,
									);
									if (!settle.status) {
										// Not fatal, and not a payment failure. Recorded so it
										// shows up in a session replay / bug report instead of
										// vanishing.
										console.warn('[payment] verify-and-settle did not settle:', settle.message);
									}

									// Step 2: finalize the seat(s). The event service verifies
									// settlement with the payment service before finalizing, so
									// this is safe to call even if step 1 reported a failure —
									// and it succeeds if the webhook got there first.
									const finalizeRes = isGroupRegistration
										// Group: activates the lead AND every member seat.
										? await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/payment/success`, {
											method: 'POST',
											headers: authJsonHeaders(),
											body: JSON.stringify({
												groupId: registrationResult.group_id,
												registrationId: registrationResult.registration_id,
												eventId,
												paymentReference: paymentData.reference,
											}),
										})
										: await fetch(`${EVENT_URL}/api/v1/events/${eventId}/registrations/finalize/${registrationResult.registration_id}`, {
											method: 'POST', headers: authJsonHeaders()
										});

									if (finalizeRes.ok) {
										// P1-10 — an unreadable body is "unknown", never "confirmed":
										// both routes always answer with a JSON `status`.
										const body = await readJsonBody(finalizeRes, 'registration:post-payment-finalize');
										const state = body?.status ?? body?.data?.status;
										confirmed = body !== null && state !== 'PENDING_PAYMENT_CONFIRMATION';
									}
								} catch (err) {
									console.error('[payment] post-payment settlement/finalize failed:', err);
								}

								try {
									if (confirmed) {
										registrationResult.attendee_status = selectedTicket?.requiresApproval ? 'UNAPPROVED' : 'ATTENDING';
										pendingConfirmation = false;
										emitRegistrationSuccess(registrationResult);
									} else {
										// Leave the status as the server last reported it and tell
										// the user their ticket is still being confirmed, rather
										// than showing them a confirmation that may not be true.
										pendingConfirmation = true;
									}

									// GAP 6 — offer the gift AFTER the ticket has settled.
									// Bundling it into the ticket charge would break
									// TicketPayment reconciliation and per-ticket refunds.
									step = nextStepAfterRegistration();
								} finally {
									// Released even if a parent's success callback throws, so the
									// busy dialog can never get stuck open.
									submitting = false;
								}
							})();
						},
						onClose: () => {
							paystackOpen = false;
							submitError = 'Payment window was closed. You can try again.';
							submitting = false;
						},
					});
					handler.openIframe();
					paystackOpen = true;
				} else {
					// Non-Paystack gateways — redirect to checkout URL
					window.location.href = paymentData.checkoutUrl;
				}
			} else if (
				Number(paymentData.totalAmount ?? -1) === 0 ||
				(paymentData as any).status === 'COMPLETED' ||
				couponPreview?.finalPrice === 0
			) {
				const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;
				const finalizeRes = await fetch(
					`${EVENT_URL}/api/v1/events/${eventId}/registrations/finalize/${registrationResult.registration_id}`,
					{ method: 'POST', headers: authJsonHeaders() }
				);
				const finalizeBody = await readJsonBody(finalizeRes, 'registration:finalize-zero-amount');
				if (!finalizeRes.ok) {
					throw new Error(finalizeBody?.message || 'Failed to finalize registration.');
				}
				// P1-10 — same rule as the Paystack callback: only a readable,
				// non-pending answer is shown as confirmed.
				if (finalizeBody !== null && (finalizeBody?.status ?? finalizeBody?.data?.status) !== 'PENDING_PAYMENT_CONFIRMATION') {
					registrationResult.attendee_status = selectedTicket?.requiresApproval ? 'UNAPPROVED' : 'ATTENDING';
					pendingConfirmation = false;
					emitRegistrationSuccess(registrationResult);
				} else {
					pendingConfirmation = true;
				}
				step = nextStepAfterRegistration();
			} else {
				throw new Error('No checkout URL received from payment gateway');
			}
		} catch (e: any) {
			console.error('Payment initiation error:', e);
			submitError = e.message ?? 'Payment failed. Please try again.';
		} finally {
			submitting = false;
		}
	}

	function loadPaystackScript(): Promise<void> {
		return new Promise((resolve, reject) => {
			if ((window as any).PaystackPop) { resolve(); return; }
			const script = document.createElement('script');
			script.src = 'https://js.paystack.co/v2/inline.js';
			script.onload = () => resolve();
			script.onerror = () => reject(new Error('Failed to load Paystack script'));
			document.head.appendChild(script);
		});
	}

	// FE-P3-05 — fetch the per-member registrations whenever the modal
	// reaches the confirmation step for a group purchase.
	$: if (step === 'confirmation' && isGroupRegistration && registrationResult && groupMemberRegistrations.length === 0 && !loadingGroupMembers && !groupMembersFetchAttempted) {
		loadGroupMemberRegistrations();
	}
</script>

{#snippet step1CtaContent()}
	{#if submitting}
		<span class="inline-flex items-center gap-2">
			<svg class="animate-spin h-4 w-4" viewBox="0 0 24 24" aria-hidden="true"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none"/><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
			Registering...
		</span>
	{:else}
		{step1Label}
	{/if}
{/snippet}

{#if open}
<!--
	P1-8 — `use:modal` adds Escape-to-close, the Tab focus trap, body scroll lock
	and focus restore; it stands down while `modalBusy`. This full-screen sheet
	has never closed on an outside tap (a stray tap must not discard a
	half-filled checkout), so the close button is the only pointer exit.
-->
<div
	use:modal={{ onClose: closeModal, closeOnEscape: !modalBusy, disabled: modalBusy }}
	class="fixed inset-0 z-[70] flex items-center justify-center"
	role="dialog"
	aria-modal="true"
	aria-labelledby="{uid}-title {uid}-event-title"
>
	<div class="animate-fadeIn h-full w-full flex flex-col items-center justify-start px-5 overflow-y-auto"
		style="background-color: {themeColor.bg}CC; backdrop-filter: blur(24px); padding-top: max(1rem, env(safe-area-inset-top)); padding-bottom: max(2rem, env(safe-area-inset-bottom));">

		<!-- Close button (the ::before widens the tap target to 44px without changing the look) -->
		<button
			type="button"
			class="absolute right-5 flex h-8 w-8 items-center justify-center rounded-full transition-colors before:absolute before:-inset-1.5 before:content-[''] disabled:cursor-not-allowed disabled:opacity-50"
			style="top: calc(1.25rem + env(safe-area-inset-top)); background-color: {themeColor.smallCover}; color: {themeColor.text};"
			on:click={closeModal}
			disabled={modalBusy}
			aria-label="Close registration"
		>
			<Icon icon="mdi:close" class="text-lg font-bold" aria-hidden="true" />
		</button>

		<!-- `mt-14` on phones clears the close button (incl. the notch inset) without the 77px dead band. -->
		<div class="mt-14 sm:mt-[77px] mb-13 flex flex-col md:flex-row-reverse gap-8 md:gap-11 items-start justify-start w-full max-w-[900px]">

			<!-- Ticket Summary Card -->
			<div class="max-w-[430px] w-full flex flex-col gap-[19px] rounded-[15px] p-5"
				style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};">
				<div class="flex">
					<!-- Cover first, matching the organizer Overview and the OG image. -->
					{#if eventData?.coverPictureUrl || eventData?.displayPictureUrl}
					<img src={eventData.coverPictureUrl || eventData.displayPictureUrl} class="size-16 rounded-lg mr-3 object-cover" alt="event" />
					{:else}
					<div class="size-16 rounded-lg mr-3 flex items-center justify-center text-2xl" style="background-color: {themeColor.smallCover};">🎪</div>
					{/if}
					<div class="space-y-1">
						<h2 id="{uid}-event-title" class="text-xl font-medium" style="color: {themeColor.text};">{eventData?.title ?? 'Event'}</h2>
						<p class="text-sm" style="color: {themeColor.lightText};">{formatDate(eventData?.startDateTime)}</p>
					</div>
				</div>
				<hr style="border-color: {themeColor.toggle};" />
				<div class="flex justify-between items-center">
					<p class="text-base" style="color: {themeColor.lightText};">Ticket</p>
					<p class="text-base font-medium" style="color: {themeColor.text};">{selectedTicket?.name ?? 'Standard'}</p>
				</div>
				{#if isGroupRegistration}
				<div class="flex justify-between items-center">
					<p class="text-base" style="color: {themeColor.lightText};">Quantity</p>
					<p class="text-base font-medium" style="color: {themeColor.text};">{ticketQuantity} tickets</p>
				</div>
				{/if}
				<hr style="border-color: {themeColor.toggle};" />
				{#if couponPreview && appliedCouponCode}
					<div class="flex justify-between items-center text-sm">
						<p style="color: {themeColor.lightText};">Original price</p>
						<p class="line-through" style="color: {themeColor.lightText};">
							{formatTicketTotalForQty(selectedTicket, isGroupRegistration ? ticketQuantity : 1)}
						</p>
					</div>
					<div class="flex justify-between items-center text-sm">
						<p style="color: {themeColor.lightText};">Discount ({appliedCouponCode})</p>
						<p class="font-medium text-green-600">
							− {formatMoney(couponPreview.discountAmount, selectedTicket?.currency ?? 'NGN', { minimumFractionDigits: 0 })}
						</p>
					</div>
					<div class="flex justify-between items-center">
						<p class="text-base font-medium" style="color: {themeColor.text};">Total</p>
						<p class="text-xl font-semibold" style="color: {themeColor.text};">
							{formatMoney(couponPreview.finalPrice, selectedTicket?.currency ?? 'NGN', { minimumFractionDigits: 0 })}
						</p>
					</div>
				{:else}
					<div class="flex justify-between items-center">
						<p class="text-base" style="color: {themeColor.lightText};">Total</p>
						<p class="text-xl font-semibold" style="color: {themeColor.text};">
							{formatTicketTotalForQty(selectedTicket, isGroupRegistration ? ticketQuantity : 1)}
						</p>
					</div>
				{/if}
				{#if isGroupRegistration}
				<div class="flex items-center gap-2 rounded-lg px-3 py-2" style="background-color: {themeColor.smallCover};">
					<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" stroke="{themeColor.button}" stroke-width="1.5" stroke-linecap="round"/><circle cx="9" cy="7" r="4" stroke="{themeColor.button}" stroke-width="1.5"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" stroke="{themeColor.button}" stroke-width="1.5" stroke-linecap="round"/></svg>
					<span class="text-xs" style="color: {themeColor.lightText};">Group Registration · {ticketQuantity} attendees</span>
				</div>
				{/if}
			</div>

			<!-- Form / Confirmation -->
			<div class="max-w-[430px] w-full">

			{#if step === 'form'}
				<h3 id="{uid}-title" class="mb-6 text-2xl font-normal" style="color: {themeColor.text};">Attendance Registration</h3>

				{#if submitError}
				<div class="mb-4 flex items-start gap-3 rounded-xl p-4 text-sm" style="background-color: #fef2f2; border: 1px solid #fecaca;">
					<svg class="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
						<path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
					</svg>
					<div>
						<span style="color: #991b1b;">{submitError}</span>
						<!-- GAP 7 — the only age failure with a recovery action the
						     guest can actually take from here. -->
						{#if ageErrorCode === 'AGE_ID_REQUIRED'}
							<a
								href={$isAuthenticated ? '/settings?tab=verification' : '/auth'}
								class="mt-2 inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium"
								style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							>
								{$isAuthenticated ? 'Verify my ID' : 'Sign in to verify'}
								<Icon icon="mdi:arrow-right" class="text-sm" />
							</a>
						{/if}
					</div>
				</div>
				{/if}

				<form id={formId} class="flex w-full flex-col gap-6" on:submit|preventDefault={handleSubmit}>
					<!-- First Name (always required) -->
					<div class="w-full">
						<label for="{uid}-first-name" class="text-sm" style="color: {themeColor.lightText};">First Name *</label>
						<input id="{uid}-first-name" bind:value={firstName} type="text" placeholder="John"
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {errors.firstName ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						{#if errors.firstName}<p class="mt-1 text-xs text-red-500">{errors.firstName}</p>{/if}
					</div>

					<!-- Last Name -->
					<div class="w-full">
						<label for="{uid}-last-name" class="text-sm" style="color: {themeColor.lightText};">Last Name</label>
						<input id="{uid}-last-name" bind:value={lastName} type="text" placeholder="Doe"
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
					</div>

					<!-- Email (always required) -->
					<div class="w-full">
						<label for="{uid}-email" class="text-sm" style="color: {themeColor.lightText};">Email *</label>
						<input id="{uid}-email" bind:value={email} type="email" placeholder="john@example.com"
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {errors.email ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						{#if errors.email}<p class="mt-1 text-xs text-red-500">{errors.email}</p>{/if}
					</div>

					<!-- GAP 7 — Date of birth (age-restricted events only) -->
					{#if ageGateOn}
					<div class="w-full">
						<label class="text-sm" style="color: {themeColor.lightText};" for="{uid}-dob">
							Date of Birth *
						</label>
						<input
							id="{uid}-dob"
							bind:value={dateOfBirth}
							type="date"
							max={maxDobForAge}
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {errors.dateOfBirth ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						<p class="mt-1.5 text-xs" style="color: {themeColor.lightText};">
							This event is {minimumAge}+.
							{#if idVerificationRequired}
								You'll also need a verified ID on your Rondwell account.
							{:else}
								We check your age against the event date, not today.
							{/if}
						</p>
						{#if errors.dateOfBirth}<p class="mt-1 text-xs text-red-500">{errors.dateOfBirth}</p>{/if}
					</div>
					{/if}

					<!-- Phone (from registrationFormSettings) -->
					{#if phoneEnabled !== 'OFF'}
					<div class="w-full">
						<label for="{uid}-phone" class="text-sm" style="color: {themeColor.lightText};">Phone Number {phoneEnabled === 'REQUIRED' ? '*' : ''}</label>
						<input id="{uid}-phone" bind:value={phone} type="tel" placeholder="+234..."
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {errors.phone ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						{#if errors.phone}<p class="mt-1 text-xs text-red-500">{errors.phone}</p>{/if}
					</div>
					{/if}

					<!-- Ethereum Address (from registrationFormSettings) -->
					{#if ethAddressEnabled !== 'OFF'}
					<div class="w-full">
						<label for="{uid}-eth-address" class="text-sm" style="color: {themeColor.lightText};">Ethereum Address {ethAddressEnabled === 'REQUIRED' ? '*' : ''}</label>
						<input id="{uid}-eth-address" bind:value={ethAddress} type="text" placeholder="0x..."
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {errors.ethAddress ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						{#if errors.ethAddress}<p class="mt-1 text-xs text-red-500">{errors.ethAddress}</p>{/if}
					</div>
					{/if}

					<!-- Solana Address (from registrationFormSettings) -->
					{#if solAddressEnabled !== 'OFF'}
					<div class="w-full">
						<label for="{uid}-sol-address" class="text-sm" style="color: {themeColor.lightText};">Solana Address {solAddressEnabled === 'REQUIRED' ? '*' : ''}</label>
						<input id="{uid}-sol-address" bind:value={solAddress} type="text" placeholder="Enter SOL address..."
							class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {errors.solAddress ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						{#if errors.solAddress}<p class="mt-1 text-xs text-red-500">{errors.solAddress}</p>{/if}
					</div>
					{/if}

					<!-- Dynamic Custom Fields -->
					{#each filteredFields as field (field._id ?? field.formId)}
					{@const fid = field._id ?? field.formId}
					{@const controlId = `${uid}-field-${fid}`}
					{@const captionId = `${controlId}-caption`}
					{@const isDropdownField = (field.fieldType === 'OPTIONS' && (field.selectionType === 'single' || field.selectionType === 'multiple')) || field.fieldType === 'MULTI_SELECT'}
					{@const isCheckboxField = field.fieldType === 'CHECKBOX' || field.fieldType === 'TERMS_CHECKBOX'}
					<div class="w-full">
						<!-- P1-9 — a real `<label for>` when the field is a single native
						     control. Checkbox kinds have their own wrapping label and the
						     custom dropdown is named via aria-labelledby, so their caption
						     is plain text. -->
						{#if isDropdownField || isCheckboxField}
							<span id={captionId} class="text-sm" style="color: {themeColor.lightText};">
								{field.fieldName} {field.isRequired ? '*' : ''}
							</span>
						{:else}
							<label for={controlId} id={captionId} class="text-sm" style="color: {themeColor.lightText};">
								{field.fieldName} {field.isRequired ? '*' : ''}
							</label>
						{/if}

						{#if field.fieldType === 'TEXT' || field.fieldType === 'SHORT_TEXT' || field.fieldType === 'COMPANY' || field.fieldType === 'EMAIL' || field.fieldType === 'PHONE' || field.fieldType === 'WEBSITE' || field.fieldType === 'WEB3_ETH_ADDRESS' || field.fieldType === 'WEB3_SOL_ADDRESS' || field.fieldType === 'SOCIAL_PROFILE'}
							<input
								id={controlId}
								bind:value={answers[fid]}
								type={getFieldInputType(field.fieldType)}
								placeholder={field.fieldType === 'PHONE' ? '+234...' : field.fieldType === 'WEB3_ETH_ADDRESS' ? '0x...' : field.fieldType === 'SOCIAL_PROFILE' ? `Enter your ${field.platform || 'profile'} URL` : ''}
								class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
								style="background-color: {themeColor.cover}; border-color: {errors[fid] ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />

						{:else if field.fieldType === 'LONG_TEXT' || field.fieldType === 'CUSTOM_TEXT'}
							<textarea
								id={controlId}
								bind:value={answers[fid]}
								rows="3"
								class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm resize-none transition-all focus:outline-none focus:ring-2"
								style="background-color: {themeColor.cover}; border-color: {errors[fid] ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;">
							</textarea>

						{:else if field.fieldType === 'CHECKBOX'}
							<label class="mt-2 flex items-center gap-3 cursor-pointer select-none rounded-lg px-3 py-2.5 transition-colors hover:opacity-80"
								style="background-color: {themeColor.cover};">
								<input id={controlId} type="checkbox" bind:checked={answers[fid]}
									class="h-5 w-5 rounded border-2 transition-colors cursor-pointer"
									style="accent-color: {themeColor.button};" />
								<span class="text-sm" style="color: {themeColor.text};">{field.fieldName}</span>
							</label>

						{:else if field.fieldType === 'TERMS_CHECKBOX'}
							<!--
								H-24 — organizer-authored terms are sanitised before `{@html}`.

								`termsContent` is written through `createRegistrationField` and was
								sanitised on **neither write nor read**. It renders inside the
								registration modal — the highest-intent moment in the funnel,
								immediately before payment — so a payload here can overlay a fake
								card form, or rewrite the `email` field before submit, on a page
								the attendee has every reason to trust.

								Unlike C-14 this sink has **no plain-text fallback**: terms
								legitimately need formatting (lists, emphasis, links), so escaping
								everything would break the feature. It needs a real allow-list
								sanitiser, which is what `sanitizeHtml` is — the same shared
								DOMPurify wrapper C-09 introduced, configured to strip `on*`
								handlers and every scheme except http/https/mailto.

								The event service sanitises on write as well. Both halves are
								needed: the write-side guard stops the payload being stored, and
								this one covers every row already in the database.
							-->
							{@const termsText = sanitizeHtml(field.termsContent || '')}
							{@const isLong = termsText.replace(/<[^>]*>/g, '').split(/\s+/).length > 200}
							{@const isExpanded = termsExpanded[fid] ?? false}
							<div class="mt-2 space-y-3">
								{#if field.contentType === 'link' && field.termsLink}
									<div class="rounded-lg p-3" style="background-color: {themeColor.cover};">
										<!-- H-72 — `termsLink` is organizer-supplied and reaches a raw href. -->
										<a href={safeHref(field.termsLink)} target="_blank" rel="noopener" class="text-sm underline" style="color: {themeColor.button};">
											View Terms and Conditions
										</a>
									</div>
								{:else if termsText}
									<div class="terms-content rounded-lg border p-3 text-sm transition-all"
										style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text}; {isLong && !isExpanded ? 'max-height: 120px; overflow: hidden;' : ''}">
										{@html termsText}
									</div>
									{#if isLong}
										<button
											type="button"
											on:click={() => { termsExpanded[fid] = !isExpanded; termsExpanded = termsExpanded; }}
											class="text-xs font-medium transition-colors hover:opacity-80"
											style="color: {themeColor.button};"
										>
											{isExpanded ? 'See less' : 'See more'}
										</button>
									{/if}
								{/if}
								<label class="flex items-center gap-3 cursor-pointer select-none rounded-lg px-3 py-2.5 transition-colors hover:opacity-80"
									style="background-color: {themeColor.cover};">
									<input id={controlId} type="checkbox" bind:checked={answers[fid]}
										aria-describedby={captionId}
										class="h-5 w-5 rounded border-2 cursor-pointer"
										style="accent-color: {themeColor.button};" />
									<span class="text-sm" style="color: {themeColor.text};">I accept the terms and conditions</span>
								</label>
								{#if field.collectSignature && answers[fid]}
									<div class="mt-2">
										<label for="{controlId}-signature" class="text-xs" style="color: {themeColor.lightText};">Type your name as signature</label>
										<input
											id="{controlId}-signature"
											bind:value={answers[fid + '_signature']}
											type="text"
											placeholder="Type your full name"
											class="mt-1 w-full rounded-[9px] border px-4 py-3 text-lg italic transition-all focus:outline-none focus:ring-2"
											style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text}; font-family: 'Dancing Script', 'Brush Script MT', 'Segoe Script', cursive; --tw-ring-color: {themeColor.button}40;" />
									</div>
								{/if}
							</div>

						{:else if field.fieldType === 'OPTIONS' && field.selectionType === 'single'}
							<div class="mt-2">
								<Dropdown
									id={controlId}
									labelledBy={captionId}
									options={(field.options ?? []).map((o: string) => ({ value: o, label: o }))}
									value={answers[fid] ?? null}
									placeholder="Select an option"
									{themeColor}
									on:change={(e) => answers[fid] = e.detail.value ?? ''}
								/>
							</div>

						{:else if (field.fieldType === 'OPTIONS' && field.selectionType === 'multiple') || field.fieldType === 'MULTI_SELECT'}
							<div class="mt-2">
								<Dropdown
									id={controlId}
									labelledBy={captionId}
									options={(field.options ?? []).map((o: string) => ({ value: o, label: o }))}
									value={answers[fid] ?? []}
									placeholder="Select options"
									multiple={true}
									{themeColor}
									on:change={(e) => answers[fid] = e.detail.value ?? []}
								/>
							</div>

						{:else if field.fieldType === 'UPLOAD'}
							<div class="mt-2">
								<input
									id={controlId}
									type="file"
									accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
									class="w-full text-sm"
									style="color: {themeColor.lightText};"
									disabled={uploadingFields[fid]}
									on:change={(e) => handleFileFieldChange(fid, e.currentTarget?.files?.[0])}
								/>
								{#if uploadingFields[fid]}
									<p class="mt-1 text-xs" style="color: {themeColor.lightText};">Uploading file...</p>
								{:else if uploadedFileNames[fid] && answers[fid]}
									<p class="mt-1 text-xs text-emerald-600">Uploaded: {uploadedFileNames[fid]}</p>
								{/if}
								{#if uploadErrors[fid]}
									<p class="mt-1 text-xs text-red-500">{uploadErrors[fid]}</p>
								{/if}
							</div>

						{:else if field.fieldType === 'SIGNATURE'}
							<input id={controlId} bind:value={answers[fid]} type="text" placeholder="Type your signature"
								class="mt-2 w-full rounded-[9px] border px-4 py-3 text-lg italic transition-all focus:outline-none focus:ring-2"
								style="background-color: {themeColor.cover}; border-color: {errors[fid] ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; font-family: 'Dancing Script', 'Brush Script MT', 'Segoe Script', cursive; --tw-ring-color: {themeColor.button}40;" />

						{:else}
							<input id={controlId} bind:value={answers[fid]} type="text"
								class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
								style="background-color: {themeColor.cover}; border-color: {errors[fid] ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
						{/if}

						{#if errors[fid]}<p class="mt-1 text-xs text-red-500">{errors[fid]}</p>{/if}
					</div>
					{/each}

					<!-- Submit. On phones the sticky bar below is the only CTA; it submits
					     this same form, so validation and disabled state are shared. -->
					<button type="submit" disabled={step1Disabled}
						class="hidden w-full rounded-lg py-3 text-base font-medium transition-all disabled:opacity-60 sm:block"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};">
						{@render step1CtaContent()}
					</button>
				</form>

			{:else if step === 'group-members'}
				<!-- Group Members Step -->
				<div class="flex flex-col gap-5">
					<div>
						<h3 id="{uid}-title" class="text-2xl font-normal" style="color: {themeColor.text};">Group Members</h3>
						<p class="mt-1 text-sm" style="color: {themeColor.lightText};">
							Add details for the {groupMemberCount} additional attendee{groupMemberCount > 1 ? 's' : ''} in your group.
						</p>
					</div>

					{#if submitError}
					<div class="flex items-start gap-3 rounded-xl p-4 text-sm" style="background-color: #fef2f2; border: 1px solid #fecaca;">
						<svg class="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
							<path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
						</svg>
						<span style="color: #991b1b;">{submitError}</span>
					</div>
					{/if}

					<!-- Lead info summary -->
					<div class="flex items-center gap-3 rounded-lg p-3" style="background-color: {themeColor.smallCover};">
						<div class="flex h-9 w-9 items-center justify-center rounded-full" style="background-color: {themeColor.button}; color: {themeColor.buttonText};">
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="7" r="4" stroke="currentColor" stroke-width="2"/></svg>
						</div>
						<div>
							<p class="text-sm font-medium" style="color: {themeColor.text};">{firstName} {lastName} <span class="text-xs font-normal" style="color: {themeColor.lightText};">(You - Group Lead)</span></p>
							<p class="text-xs" style="color: {themeColor.lightText};">{email}</p>
						</div>
						<svg class="ml-auto h-5 w-5" viewBox="0 0 24 24" fill="none"><path d="M9 12l2 2 4-4" stroke="{themeColor.button}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</div>

					<!-- Member cards -->
					<div class="flex flex-col gap-3">
						{#each groupMembers as member, i}
						{@const isFilled = member.firstName && member.email}
						{@const isEditing = editingMemberIndex === i}

						{#if isEditing}
						<!-- Inline editor -->
						<div class="rounded-xl border-2 p-4" style="border-color: {themeColor.button}; background-color: {themeColor.cover};">
							<div class="mb-3 flex items-center justify-between">
								<p class="text-sm font-medium" style="color: {themeColor.text};">Attendee {i + 2}</p>
								<button type="button" class="text-xs underline" style="color: {themeColor.lightText};" on:click={closeMemberEditor}>Cancel</button>
							</div>
							<div class="flex flex-col gap-3">
								<div>
									<label for="{uid}-member-first-name" class="text-xs" style="color: {themeColor.lightText};">First Name *</label>
									<input id="{uid}-member-first-name" bind:value={memberFirstName} type="text" placeholder="First name"
										class="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-2"
										style="background-color: {themeColor.bg}; border-color: {memberErrors.firstName ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
									{#if memberErrors.firstName}<p class="mt-1 text-xs text-red-500">{memberErrors.firstName}</p>{/if}
								</div>
								<div>
									<label for="{uid}-member-last-name" class="text-xs" style="color: {themeColor.lightText};">Last Name</label>
									<input id="{uid}-member-last-name" bind:value={memberLastName} type="text" placeholder="Last name"
										class="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-2"
										style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
								</div>
								<div>
									<label for="{uid}-member-email" class="text-xs" style="color: {themeColor.lightText};">Email *</label>
									<input id="{uid}-member-email" bind:value={memberEmail} type="email" placeholder="email@example.com"
										class="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-2"
										style="background-color: {themeColor.bg}; border-color: {memberErrors.email ? '#ef4444' : themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
									{#if memberErrors.email}<p class="mt-1 text-xs text-red-500">{memberErrors.email}</p>{/if}
								</div>
								<button
									type="button"
									class="w-full rounded-lg py-2.5 text-sm font-medium transition-all"
									style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
									on:click={saveMember}
								>
									Save
								</button>
							</div>
						</div>
						{:else}
						<!-- Member card (clickable) -->
						<button
							type="button"
							class="flex items-center gap-3 rounded-xl border p-3 text-left transition-all hover:opacity-90"
							style="border-color: {isFilled ? themeColor.button + '40' : themeColor.toggle}; background-color: {themeColor.cover};"
							on:click={() => openMemberEditor(i)}
						>
							<div class="flex h-9 w-9 items-center justify-center rounded-full"
								style="background-color: {isFilled ? themeColor.button + '20' : themeColor.smallCover};">
								{#if isFilled}
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M9 12l2 2 4-4" stroke="{themeColor.button}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
								{:else}
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="7" r="4" stroke="{themeColor.lightText}" stroke-width="1.5"/></svg>
								{/if}
							</div>
							<div class="flex-1">
								{#if isFilled}
								<p class="text-sm font-medium" style="color: {themeColor.text};">{member.firstName} {member.lastName}</p>
								<p class="text-xs" style="color: {themeColor.lightText};">{member.email}</p>
								{:else}
								<p class="text-sm" style="color: {themeColor.lightText};">Attendee {i + 2} — Click to add details</p>
								{/if}
							</div>
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M9 18l6-6-6-6" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
						</button>
						{/if}
						{/each}
					</div>

					<!-- Continue button -->
					<button
						type="button"
						class="w-full rounded-lg py-3 text-base font-medium transition-all disabled:opacity-60"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						disabled={!groupMembersValid || submitting}
						on:click={() => {
							if (hasSeatLayout) { step = 'seats'; }
							else { proceedToRegistration(); }
						}}
					>
						{#if submitting}
							<span class="inline-flex items-center gap-2">
								<svg class="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none"/><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
								Processing...
							</span>
						{:else}
							Continue
						{/if}
					</button>

					<button type="button" class="text-sm underline" style="color: {themeColor.lightText};" on:click={() => { step = 'form'; submitError = ''; }}>
						Back to form
					</button>
				</div>

			{:else if step === 'seats'}
				<!-- Seat Selection Step -->
				<div class="flex flex-col gap-4">
					<h3 id="{uid}-title" class="text-xl font-normal" style="color: {themeColor.text};">Choose Your Seat</h3>
					<p class="text-sm" style="color: {themeColor.lightText};">
						Select a seat from the layout below. Available seats are highlighted.
					</p>

					{#if submitError}
					<div class="flex items-start gap-3 rounded-xl p-4 text-sm" style="background-color: #fef2f2; border: 1px solid #fecaca;">
						<svg class="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
							<path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
						</svg>
						<span style="color: #991b1b;">{submitError}</span>
					</div>
					{/if}

					<!--
						FE-P3-04 — the picker now reports a *set* of held seats, so
						one component serves both single and party selection. This
						modal registers one attendee, so it takes the first and
						keeps `linked_seat_id` unchanged.

						`holdToken` is carried through: the hold is what reserves
						the seat during checkout, and the payment-success cascade
						converts it to OCCUPIED.
					-->
					<SeatMapViewer
						{eventId}
						ticketTypeId={selectedTicketId}
						quantity={1}
						{themeColor}
						on:select={(e) => {
							const first = e.detail.seats[0];
							selectedSeatId = first?.seatId ?? '';
							selectedSeatNumber = first?.seatNumber ?? '';
							selectedSeatHoldToken = first?.holdToken ?? '';
							if (selectedSeatId) submitError = '';
						}}
						on:clear={() => {
							selectedSeatId = '';
							selectedSeatNumber = '';
							selectedSeatHoldToken = '';
						}}
						on:unavailable={(e) => { submitError = e.detail.message; }}
					/>

					<div class="flex gap-3">
						<button
							type="button"
							class="flex-1 rounded-lg py-3 text-base font-medium transition-all disabled:opacity-60"
							style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							disabled={submitting || !selectedSeatId}
							on:click={proceedToRegistration}
						>
							{#if submitting}
								<span class="inline-flex items-center gap-2 justify-center">
									<svg class="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none"/><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
									Processing...
								</span>
							{:else}
								Continue with Seat {selectedSeatNumber || ''}
							{/if}
						</button>
					</div>

					<button type="button" class="text-sm underline" style="color: {themeColor.lightText};" on:click={() => { step = 'form'; submitError = ''; }}>
						Back to form
					</button>

					<!--
						Skip seat selection.

						M-35 — disabled while a submission is in flight. It stayed
						live during `proceedToRegistration`, so a second click
						double-submitted the registration.
					-->
					<button type="button" class="text-xs disabled:opacity-50" style="color: {themeColor.lightText};"
						disabled={submitting}
						on:click={() => { selectedSeatId = ''; selectedSeatNumber = ''; selectedSeatHoldToken = ''; proceedToRegistration(); }}>
						Skip seat selection
					</button>
				</div>

			{:else if step === 'payment'}
				<!-- Payment Gateway Selection -->
				<div class="flex flex-col items-center gap-6">
					<h3 id="{uid}-title" class="text-2xl font-normal" style="color: {themeColor.text};">Choose Payment Method</h3>
					<p class="text-sm" style="color: {themeColor.lightText};">
						Select your preferred payment gateway to complete your ticket purchase.
					</p>

					{#if submitError}
					<div class="w-full flex items-start gap-3 rounded-xl p-4 text-sm" style="background-color: #fef2f2; border: 1px solid #fecaca;">
						<svg class="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
							<path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
						</svg>
						<span style="color: #991b1b;">{submitError}</span>
					</div>
					{/if}

					<div class="w-full flex flex-col gap-3">
						<button
							type="button"
							class="flex items-center gap-4 w-full rounded-xl p-4 border-2 transition-all"
							style="background-color: {themeColor.cover}; border-color: {selectedGateway === 'PAYSTACK' ? themeColor.button : themeColor.toggle};"
							on:click={() => selectedGateway = 'PAYSTACK'}
						>
							<div class="flex h-12 w-12 items-center justify-center rounded-lg" style="background-color: {themeColor.smallCover};">
								<span class="text-lg font-bold" style="color: {themeColor.button};">P</span>
							</div>
							<div class="text-left">
								<p class="text-sm font-medium" style="color: {themeColor.text};">Paystack</p>
								<p class="text-xs" style="color: {themeColor.lightText};">Pay with card, bank transfer, or USSD</p>
							</div>
						</button>
					</div>

					<div class="w-full rounded-xl p-4" style="background-color: {themeColor.smallCover};">
						<div class="flex justify-between mb-2">
							<span class="text-sm" style="color: {themeColor.lightText};">Ticket</span>
							<span class="text-sm font-medium" style="color: {themeColor.text};">{selectedTicket?.name}</span>
						</div>
						{#if isGroupRegistration}
						<div class="flex justify-between mb-2">
							<span class="text-sm" style="color: {themeColor.lightText};">Quantity</span>
							<span class="text-sm font-medium" style="color: {themeColor.text};">{ticketQuantity} tickets</span>
						</div>
						{/if}
						<div class="flex justify-between">
							<span class="text-sm" style="color: {themeColor.lightText};">Ticket price</span>
							<span class="text-lg font-bold" style="color: {themeColor.text};">
								{formatTicketTotalForQty(selectedTicket, isGroupRegistration ? ticketQuantity : 1)}
							</span>
						</div>

						<!-- Coupon / discount code -->
						<div class="mt-3 border-t pt-3" style="border-color: {themeColor.toggle};">
							{#if couponPreview && appliedCouponCode}
								<div class="flex items-center justify-between">
									<span class="text-sm" style="color: {themeColor.lightText};">
										Discount ({appliedCouponCode})
									</span>
									<span class="text-sm font-medium text-green-600">
										− {formatMoney(couponPreview.discountAmount, selectedTicket?.currency ?? 'NGN', { minimumFractionDigits: 0 })}
									</span>
								</div>
								<div class="mt-2 flex items-center justify-between">
									<span class="text-sm font-semibold" style="color: {themeColor.text};">New total</span>
									<span class="text-lg font-bold" style="color: {themeColor.text};">
										{formatMoney(couponPreview.finalPrice, selectedTicket?.currency ?? 'NGN', { minimumFractionDigits: 0 })}
									</span>
								</div>
								<button type="button" class="mt-2 text-xs underline" style="color: {themeColor.lightText};" on:click={clearCoupon}>
									Remove code
								</button>
							{:else}
								<div class="flex items-stretch gap-2">
									<input
										bind:value={couponInput}
										placeholder="Discount code"
										aria-label="Discount code"
										class="flex-1 rounded-lg border px-3 py-2 text-sm uppercase focus:outline-none"
										style="border-color: {themeColor.toggle}; background-color: {themeColor.cover}; color: {themeColor.text};"
										on:keydown={(e) => e.key === 'Enter' && applyCoupon()}
									/>
									<button
										type="button"
										class="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
										style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
										disabled={couponLoading}
										on:click={applyCoupon}
									>
										{couponLoading ? '…' : 'Apply'}
									</button>
								</div>
								{#if couponError}
									<p class="mt-1 text-xs text-red-500">{couponError}</p>
								{/if}
							{/if}
						</div>
						<!-- FE-P1-13 (FA-3.5) — FX preview. Until the dedicated
						     `/payment/fx/preview` endpoint ships we render the
						     locked rate from `paymentData.fxLockedRate` AFTER
						     initiate (set in handlePayment). The rate is
						     locked at checkout — the user pays the exact
						     converted amount even if the market moves. -->
						{#if fxPreview && fxPreview.targetCurrency !== fxPreview.sourceCurrency}
							<div class="mt-3 border-t pt-3" style="border-color: {themeColor.toggle};">
								<div class="flex justify-between">
									<span class="text-sm" style="color: {themeColor.lightText};">You'll be charged</span>
									<span class="text-base font-semibold" style="color: {themeColor.text};">≈ {fxPreview.formattedTarget}</span>
								</div>
								<p class="mt-1 text-[11px]" style="color: {themeColor.lightText};">
									Rate locked at checkout: 1 {fxPreview.sourceCurrency} = {fxPreview.rateLabel}. You pay exactly this amount even if the market moves.
								</p>
							</div>
						{/if}
					</div>

					<button
						type="button"
						class="w-full rounded-lg py-3 text-base font-medium transition-all disabled:opacity-60"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						disabled={submitting}
						on:click={handlePayment}
					>
						{#if submitting}
							<span class="inline-flex items-center gap-2">
								<svg class="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none"/><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
								Processing...
							</span>
						{:else}
							Pay {fxPreview?.formattedTarget ?? (couponPreview ? formatMoney(couponPreview.finalPrice, selectedTicket?.currency ?? 'NGN', { minimumFractionDigits: 0 }) : formatTicketTotalForQty(selectedTicket, isGroupRegistration ? ticketQuantity : 1))}
						{/if}
					</button>

					<button type="button" class="text-sm underline" style="color: {themeColor.lightText};" on:click={() => step = 'form'}>
						Back to form
					</button>
				</div>

			{:else if step === 'contribute'}
				<!--
					GAP 6 — the guest cash contribution step.

					Reached only AFTER the registration (and any ticket payment) is
					already complete, so "Skip" is genuinely free and a failed gift
					can never cost someone their place. The charge is a SEPARATE
					Paystack transaction linked by registrationId — deliberately not
					bundled into the ticket.
				-->
				<div class="flex flex-col gap-5">
					<div class="text-center">
						<div class="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full" style="background-color: {themeColor.smallCover};">
							<Icon icon="mdi:gift-outline" class="text-2xl" style="color: {themeColor.button};" />
						</div>
						<h3 id="{uid}-title" class="text-2xl font-normal" style="color: {themeColor.text};">You're in! Add a gift?</h3>
						<p class="mt-2 text-sm" style="color: {themeColor.lightText};">
							{contributionConfig?.message
								? contributionConfig.message
								: `Completely optional — ${eventData?.title ?? 'the host'} will see your name and note.`}
						</p>
					</div>

					{#if contributionError}
						<div class="flex items-start gap-3 rounded-xl p-4 text-sm" style="background-color: #fef2f2; border: 1px solid #fecaca;">
							<svg class="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
								<path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
							</svg>
							<span style="color: #991b1b;">{contributionError}</span>
						</div>
					{/if}

					{#if contributionSuggestions.length > 0}
						<div class="grid grid-cols-3 gap-2">
							{#each contributionSuggestions as amt}
								<button
									type="button"
									on:click={() => chooseContribution(amt)}
									class="rounded-lg border-2 py-3 text-sm font-medium transition-all"
									style="border-color: {contributionAmountKobo === amt ? themeColor.button : themeColor.toggle}; background-color: {contributionAmountKobo === amt ? themeColor.button : themeColor.cover}; color: {contributionAmountKobo === amt ? themeColor.buttonText : themeColor.text};"
								>
									{formatMoney(amt, contributionCurrency, { minimumFractionDigits: 0 })}
								</button>
							{/each}
						</div>
					{/if}

					{#if contributionConfig?.allowCustom !== false}
						<div class="w-full">
							<label class="text-sm" style="color: {themeColor.lightText};" for="gift-custom">Or enter an amount</label>
							<input
								id="gift-custom"
								type="number"
								min="0"
								step="any"
								inputmode="decimal"
								bind:value={contributionCustomMajor}
								on:input={onCustomContribution}
								placeholder={String(Math.round(contributionMinKobo / 100))}
								class="mt-2 w-full rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
								style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;" />
							<p class="mt-1 text-xs" style="color: {themeColor.lightText};">
								Minimum {formatMoney(contributionMinKobo, contributionCurrency, { minimumFractionDigits: 0 })}{#if contributionMaxKobo} · maximum {formatMoney(contributionMaxKobo, contributionCurrency, { minimumFractionDigits: 0 })}{/if}
							</p>
						</div>
					{/if}

					<div class="w-full">
						<label class="text-sm" style="color: {themeColor.lightText};" for="gift-note">Add a note (optional)</label>
						<textarea
							id="gift-note"
							rows="2"
							maxlength="500"
							bind:value={contributionMessage}
							placeholder="Congratulations! 🎉"
							class="mt-2 w-full resize-none rounded-[9px] border px-4 py-3 text-sm transition-all focus:outline-none focus:ring-2"
							style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text}; --tw-ring-color: {themeColor.button}40;"
						></textarea>
					</div>

					<label class="flex items-start gap-3 cursor-pointer select-none rounded-lg px-3 py-2.5" style="background-color: {themeColor.cover};">
						<input type="checkbox" bind:checked={contributionAnonymous} class="mt-0.5 h-5 w-5 rounded" style="accent-color: {themeColor.button};" />
						<span class="text-sm" style="color: {themeColor.text};">
							Hide my name publicly
							<span class="mt-0.5 block text-xs" style="color: {themeColor.lightText};">
								Your name still reaches the host, so they can thank you — it just won't appear on the public page.
							</span>
						</span>
					</label>

					<button
						type="button"
						on:click={submitContribution}
						disabled={contributionSubmitting || !contributionAmountKobo}
						class="w-full rounded-lg py-3 text-base font-medium transition-all disabled:opacity-60"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						{#if contributionSubmitting}
							Opening payment…
						{:else if contributionAmountKobo}
							Send {formatMoney(contributionAmountKobo, contributionCurrency, { minimumFractionDigits: 0 })}
						{:else}
							Choose an amount
						{/if}
					</button>

					<button
						type="button"
						on:click={() => (step = 'confirmation')}
						class="w-full py-1 text-center text-sm underline"
						style="color: {themeColor.lightText};"
					>
						Skip — just show my ticket
					</button>
				</div>

			{:else if step === 'confirmation'}
				<!-- Confirmation Page -->
				<div class="flex flex-col items-center text-center gap-6">
					<div class="flex h-20 w-20 items-center justify-center rounded-full" style="background-color: {themeColor.smallCover};">
						<svg width="40" height="40" viewBox="0 0 24 24" fill="none"><path d="M9 12l2 2 4-4" stroke="{themeColor.button}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="10" stroke="{themeColor.button}" stroke-width="2"/></svg>
					</div>

					<h2 id="{uid}-title" class="text-2xl font-semibold" style="color: {themeColor.text};">
						{#if pendingConfirmation}
							Payment Received
						{:else}
							{selectedTicket?.requiresApproval ? 'Request Submitted' : 'Registration Confirmed'}
						{/if}
					</h2>
					{#if pendingConfirmation}
						<p class="text-sm leading-relaxed" style="color: {themeColor.lightText};">
							Your payment went through. We're still confirming your
							{isGroupRegistration ? 'tickets' : 'ticket'} with the organizer — this
							usually takes a moment. Your ticket email will arrive as soon as it's
							confirmed, and you don't need to pay again or do anything else.
						</p>
					{:else}
					<p class="text-sm leading-relaxed" style="color: {themeColor.lightText};">
						{#if isGroupRegistration}
							{selectedTicket?.requiresApproval
								? `Your group request for ${ticketQuantity} tickets has been submitted. The organizer will review and approve your registration.`
								: `You've registered ${ticketQuantity} attendees for ${eventData?.title ?? 'this event'}. All ${ticketQuantity} members will receive their own ticket email at the address you provided.`}
						{:else}
							{selectedTicket?.requiresApproval
								? 'Your request has been submitted. The organizer will review and approve your registration.'
								: `You're registered for ${eventData?.title ?? 'this event'}. Check your email for confirmation details.`}
						{/if}
					</p>
					{/if}

					<!--
						Add to calendar, at the moment it is most likely to be used.
						The confirmation email carries an `.ics` attachment too, but this
						is the point where someone has just committed to attending and
						still has the page in front of them — asking them to go and find
						an email instead is how an event gets forgotten.

						Hidden for an approval-pending registration: they do not have a
						place yet, and a calendar entry would imply otherwise.
					-->
					{#if !selectedTicket?.requiresApproval && eventId}
						<AddToCalendarMenu
							{eventId}
							eventTitle={eventData?.title ?? 'Event'}
							{themeColor}
							variant="solid"
							fullWidth
							label="Add to my calendar"
						/>
					{/if}

					<!-- GAP 6 — a second chance to gift, for anyone who skipped. -->
					{#if contributionsOn && !contributionDone}
						<button
							type="button"
							on:click={() => (step = 'contribute')}
							class="flex w-full items-center justify-center gap-2 rounded-lg border-2 py-2.5 text-sm font-medium transition-all"
							style="border-color: {themeColor.toggle}; color: {themeColor.text};"
						>
							<Icon icon="mdi:gift-outline" class="text-base" />
							Add a gift
						</button>
					{:else if contributionDone}
						<div class="w-full rounded-lg px-3 py-2.5 text-sm" style="background-color: {themeColor.smallCover}; color: {themeColor.text};">
							🎁 Your gift is on its way — thank you!
						</div>
					{/if}

					<!-- FE-P3-05 — multi-QR carousel for group purchases. -->
					{#if isGroupRegistration && (groupMemberRegistrations.length > 0 || loadingGroupMembers)}
						<div class="w-full rounded-xl border p-4 text-left" style="border-color: {themeColor.toggle}; background-color: {themeColor.cover};">
							{#if loadingGroupMembers}
								<div class="flex h-32 items-center justify-center">
									<span class="text-sm" style="color: {themeColor.lightText};">Loading member tickets…</span>
								</div>
							{:else}
								{@const total = groupMemberRegistrations.length}
								{@const idx = Math.min(groupQrIndex, Math.max(0, total - 1))}
								{@const current = groupMemberRegistrations[idx] ?? {}}
								{@const memberName = (current.firstName || current.attendee_details?.firstName || current.metaData?.firstName || `Attendee ${idx + 1}`).toString()}
								{@const memberEmailAddr = (current.email || current.attendee_details?.email || current.metaData?.email || '').toString()}
								{@const passcode = current.passcode || current.qrPasscode || current.checkInPasscode || current.registration_id || ''}
								{@const memberQr = current.qr_code_data || current.qr_code_url || ''}
								<div class="flex items-center justify-between">
									<button
										type="button"
										class="rounded-full p-1.5 disabled:opacity-30"
										style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
										on:click={() => (groupQrIndex = Math.max(0, idx - 1))}
										disabled={idx === 0}
										aria-label="Previous member"
									>
										<Icon icon="mdi:chevron-left" class="text-lg" />
									</button>
									<div class="flex-1 text-center">
										<p class="text-xs" style="color: {themeColor.lightText};">Ticket {idx + 1} of {total}</p>
										<p class="mt-0.5 text-sm font-medium" style="color: {themeColor.text};">{memberName}</p>
										{#if memberEmailAddr}
											<p class="text-[11px]" style="color: {themeColor.lightText};">{memberEmailAddr}</p>
										{/if}
									</div>
									<button
										type="button"
										class="rounded-full p-1.5 disabled:opacity-30"
										style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
										on:click={() => (groupQrIndex = Math.min(total - 1, idx + 1))}
										disabled={idx >= total - 1}
										aria-label="Next member"
									>
										<Icon icon="mdi:chevron-right" class="text-lg" />
									</button>
								</div>
								<!--
									H-23 — the QR is the server-rendered data URI. The external
									call is gone.

									This used to be:

									  src={`https://api.qrserver.com/v1/create-qr-code/?…&data=${encodeURIComponent(passcode)}`}

									`passcode` is a BEARER CREDENTIAL — `event.services.ts` posts
									`{eventId, passcode}` to `/api/v1/checkin/passcode` and that
									checks the holder in. So a group lead buying six tickets caused
									six GET requests to `api.qrserver.com`, each carrying a live
									door credential in the query string, plus a `Referer` naming the
									event (no `referrerpolicy` was set). Those passcodes landed in a
									third party's access logs, in any TLS-terminating corporate
									proxy on the path, and in browser history.

									`qr_code_data` is a data: URI the event service already returns
									for CONFIRMED members — the same field the single-registration
									branch below has always used. Nothing leaves the browser.

									The passcode text is still shown: it is the manual fallback when
									a scanner fails, and it is already on this screen for the person
									it belongs to. What changed is that it is no longer transmitted
									to anyone else.
								-->
								{#if memberQr}
									<div class="mt-3 flex items-center justify-center">
										<div class="rounded-lg bg-white p-3" style="border: 1px solid {themeColor.toggle};">
											<img alt="Ticket QR" src={memberQr} width="180" height="180" />
										</div>
									</div>
								{/if}
								{#if passcode}
									<p class="mt-2 text-center text-[11px]" style="color: {themeColor.lightText};">Passcode · <span class="font-mono">{passcode}</span></p>
								{/if}
							{/if}
						</div>
					{:else if isGroupRegistration && groupMembersError}
						<!-- P1-10 — say the member tickets failed to load instead of hiding the panel. -->
						<InlineRetry
							class="w-full text-left"
							message="Your group's tickets couldn't be loaded here."
							detail="Each member still gets their own ticket email."
							onRetry={loadGroupMemberRegistrations}
							{themeColor}
						/>
					{/if}

					{#if registrationResult}
					<div class="w-full rounded-xl p-4 text-left space-y-3" style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};">
						<div class="flex justify-between">
							<span class="text-sm" style="color: {themeColor.lightText};">Name</span>
							<span class="text-sm font-medium" style="color: {themeColor.text};">{firstName} {lastName}</span>
						</div>
						<div class="flex justify-between">
							<span class="text-sm" style="color: {themeColor.lightText};">Email</span>
							<span class="text-sm font-medium" style="color: {themeColor.text};">{email}</span>
						</div>
						<div class="flex justify-between">
							<span class="text-sm" style="color: {themeColor.lightText};">Ticket</span>
							<span class="text-sm font-medium" style="color: {themeColor.text};">{selectedTicket?.name}</span>
						</div>
						{#if selectedSeatNumber}
						<div class="flex justify-between">
							<span class="text-sm" style="color: {themeColor.lightText};">Seat</span>
							<span class="text-sm font-medium" style="color: {themeColor.button};">{selectedSeatNumber}</span>
						</div>
						{/if}
						{#if registrationResult.event_passcode}
						<div class="flex justify-between">
							<span class="text-sm" style="color: {themeColor.lightText};">Passcode</span>
							<span class="text-sm font-mono font-bold tracking-wider" style="color: {themeColor.button};">{registrationResult.event_passcode}</span>
						</div>
						{/if}
					</div>

					{#if registrationResult.qr_code_data}
					<div class="flex flex-col items-center gap-2">
						<p class="text-xs" style="color: {themeColor.lightText};">Your QR Code</p>
						<img src={registrationResult.qr_code_data} alt="QR Code" class="h-32 w-32 rounded-lg" />
					</div>
					{/if}

					{#if isGroupRegistration && groupMembers.length > 0}
					<div class="w-full rounded-xl p-4 text-left space-y-2" style="background-color: {themeColor.smallCover};">
						<p class="text-xs font-medium uppercase tracking-wider" style="color: {themeColor.lightText};">Group Members</p>
						{#each groupMembers as member, i}
						<div class="flex items-center gap-2">
							<div class="flex h-6 w-6 items-center justify-center rounded-full text-xs" style="background-color: {themeColor.button}20; color: {themeColor.button};">
								{i + 1}
							</div>
							<div>
								<p class="text-sm" style="color: {themeColor.text};">{member.firstName} {member.lastName}</p>
								<p class="text-xs" style="color: {themeColor.lightText};">{member.email} · Invitation sent</p>
							</div>
						</div>
						{/each}
					</div>
					{/if}
					{/if}

					<!-- CTA -->
					{#if !$isAuthenticated}
					<div class="w-full rounded-xl p-4" style="background-color: {themeColor.smallCover};">
						<p class="text-sm mb-3" style="color: {themeColor.text};">Verify your email to access the event page and manage your registration.</p>
						<button type="button" class="w-full rounded-lg py-2.5 text-sm font-medium"
							style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							on:click={() => goto(`/auth?email=${encodeURIComponent(email.trim().toLowerCase())}`)}>
							Verify Email & Create Account
						</button>
					</div>
					{:else}
					<button type="button" class="w-full rounded-lg py-2.5 text-sm font-medium"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						on:click={() => { open = false; goto(`/event-page/${eventId}`); }}>
						Go to Event Page
					</button>
					{/if}

					<button type="button" class="text-sm underline" style="color: {themeColor.lightText};" on:click={() => (open = false)}>
						Close
					</button>
				</div>
			{/if}
			</div>
		</div>

		{#if step === 'form'}
			<!-- Lets the last field scroll clear of the mobile sticky bar (0px on sm+, where the bar is hidden). -->
			<div class="w-full shrink-0" style="height: {mobileCtaHeight}px;" aria-hidden="true"></div>
		{/if}
	</div>

	{#if step === 'form'}
		<!--
			P1-8 — mobile sticky summary + step-1 CTA. It submits the same form via
			`form=`, so the handler, validation and disabled state are exactly the
			in-form button's (which is hidden below `sm`). Outside the scroll
			container so it stays put while the form scrolls.
		-->
		<div
			bind:clientHeight={mobileCtaHeight}
			class="absolute inset-x-0 bottom-0 z-10 border-t px-5 pt-3 sm:hidden"
			style="padding-bottom: max(0.75rem, env(safe-area-inset-bottom)); background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
		>
			<div class="mx-auto flex w-full max-w-[430px] items-center gap-3">
				<div class="min-w-0 flex-1">
					<p class="truncate text-xs" style="color: {themeColor.lightText};">
						{selectedTicket?.name ?? 'Standard'}{#if isGroupRegistration} · {ticketQuantity} tickets{/if}
					</p>
					<p class="truncate text-base font-semibold" style="color: {themeColor.text};">{summaryTotalLabel}</p>
				</div>
				<button
					type="submit"
					form={formId}
					disabled={step1Disabled}
					class="min-h-[48px] shrink-0 whitespace-nowrap rounded-lg px-5 text-base font-medium transition-all disabled:opacity-60"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				>
					{@render step1CtaContent()}
				</button>
			</div>
		</div>
	{/if}
</div>
{/if}

<style>
	.animate-fadeIn {
		animation: fade 0.15s ease-out;
	}
	@keyframes fade {
		from { opacity: 0; transform: scale(0.97); }
		to { opacity: 1; transform: scale(1); }
	}
	/* Rich text terms content styling */
	.terms-content :global(h1) { font-size: 1.25rem; font-weight: 600; margin-bottom: 0.5rem; }
	.terms-content :global(h2) { font-size: 1.125rem; font-weight: 600; margin-bottom: 0.5rem; }
	.terms-content :global(h3) { font-size: 1rem; font-weight: 600; margin-bottom: 0.375rem; }
	.terms-content :global(p) { margin-bottom: 0.5rem; line-height: 1.6; font-weight: 400; }
	.terms-content :global(ul) { list-style: disc; padding-left: 1.25rem; margin-bottom: 0.5rem; font-weight: 400; }
	.terms-content :global(ol) { list-style: decimal; padding-left: 1.25rem; margin-bottom: 0.5rem; font-weight: 400; }
	.terms-content :global(li) { margin-bottom: 0.25rem; font-weight: 400; }
	.terms-content :global(strong) { font-weight: 700; }
	.terms-content :global(em) { font-style: italic; }
	.terms-content :global(a) { color: #7c3aed; text-decoration: underline; }
</style>
