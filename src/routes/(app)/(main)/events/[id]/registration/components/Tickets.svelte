<script lang="ts">
	import {
		deleteTicketType as deleteTicketTypeApi,
		getTicketTypes,
		updateEvent,
		updateEventCapacity,
		updateGroupRegistration,
		updateRegistrationOpen,
		updateTicketType
	} from '$lib/services/event.services';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { toast } from '$lib/stores/toast.store';
	import { clickOutside } from '$lib/utils/constant';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import CapacityModal from './modal/CapacityModal.svelte';
	import CreateTicketModal from './modal/CreateTicketModal.svelte';
	import DeleteTicket from './modal/DeleteTicket.svelte';
	import EmailTemplate from './modal/EmailTemplate.svelte';
	import GroupRegistrationModal from './modal/GroupRegistrationModal.svelte';
	import RegistrationStatusModal from './modal/RegistrationStatusModal.svelte';

	export let eventId: string;
	export let eventData: any;

	let tickets: any[] = [];
	let ticketsLoading = true;
	/** A failed fetch is shown as such, never as "No Tickets Created". */
	let ticketsError = '';
	let showSellingBanner = true;

	// Registration status
	$: registrationOpen = eventData?.registrationOpen ?? true;
	$: maxAttendees = eventData?.maxAttendees ?? 0;
	$: waitlistEnabled = eventData?.waitlistEnabled ?? false;
	$: groupRegistrationEnabled = eventData?.groupRegistrationEnabled ?? false;
	$: maxGroupSize = eventData?.maxGroupSize ?? 10;

	let showCapacityModal = false;
	let showGroupRegisterModal = false;
	let showRegistrationStatusModal = false;
	let showCreateTicketModal = false;
	let editingTicket: any = null;
	let showDeleteTicket: string | null = null;
	let showEmailTemplate: number | null = null;
	/**
	 * Derived from the prop rather than seeded once at init. The field was absent
	 * from the event serializer until recently, so the `?? true` fallback was the
	 * only value this ever held and the row claimed "Active" while the server held
	 * `false`. `notifyChoice` keeps the organizer's own click from being snapped
	 * back by a parent refetch that lands before the save does.
	 */
	let notifyChoice: boolean | null = null;
	$: notifyOrganizerOnRegistration =
		notifyChoice ?? eventData?.notifyOrganizerOnRegistration ?? true;
	let togglingNotification = false;

	let layout: 'grid' | 'list' = 'grid';
	let menuOpen: string | null = null;

	// Reactive, not `const`: `status` is derived from a flag the organizer can
	// change, and a one-shot literal froze it at whatever was true on first paint.
	// The row this feeds now lives on the Email / Blasts tab, which writes the
	// same event flag — keep the two in step if either is reworked.
	$: registrationEmails = [
		{
			id: 1,
			type: 'Attendee Registration Notification',
			status: notifyOrganizerOnRegistration ? 'Active' : 'Inactive',
			icon: 'toggle',
			title: 'Attendee Registration Notification',
			description: 'This email is sent to you (the organizer) when an attendee registers for your event. It includes the attendee\'s name, email, registration time, ticket type, amount paid, and status.',
			subject: `New attendee registered for ${eventData?.title ?? 'Event'}`
		}
	];

	async function handleToggleOrganizerNotification() {
		const next = !notifyOrganizerOnRegistration;
		togglingNotification = true;
		notifyChoice = next;
		try {
			await updateEvent(eventId, { notifyOrganizerOnRegistration: next });
			if (eventData) eventData.notifyOrganizerOnRegistration = next;
		} catch (e: any) {
			// Drop back to whatever the server still holds rather than leave the
			// switch claiming a change that did not land.
			notifyChoice = null;
			toast.error(e?.message || 'Could not update the registration notification.');
		} finally {
			togglingNotification = false;
		}
	}

	onMount(async () => {
		await fetchTickets();
	});

	async function fetchTickets() {
		ticketsLoading = true;
		ticketsError = '';
		try {
			tickets = await getTicketTypes(eventId);
		} catch (e: any) {
			console.error('Failed to fetch tickets:', e.message);
			ticketsError = e?.message || 'Could not load your ticket types.';
			tickets = [];
		} finally {
			ticketsLoading = false;
		}
	}

	// Mutation failures used to reach only the console; the popovers stayed
	// open with no explanation. The server's message now reaches the organizer.
	async function handleToggleRequireApproval(ticket: any) {
		const newVal = !ticket.requiresApproval;
		try {
			await updateTicketType(eventId, ticket.id, { requiresApproval: newVal });
			ticket.requiresApproval = newVal;
			tickets = [...tickets];
		} catch (e: any) {
			console.error('Failed to toggle approval:', e.message);
			toast.error(e?.message || 'Could not change approval for this ticket.');
		}
	}

	async function handleDeleteTicket(ticketId: string) {
		try {
			await deleteTicketTypeApi(eventId, ticketId);
			tickets = tickets.filter((t) => t.id !== ticketId);
			showDeleteTicket = null;
			menuOpen = null;
		} catch (e: any) {
			console.error('Failed to delete ticket:', e.message);
			toast.error(e?.message || 'Could not delete this ticket type.');
		}
	}

	async function handleRegistrationStatusChange(isOpen: boolean) {
		try {
			const updated = await updateRegistrationOpen(eventId, isOpen);
			registrationOpen = isOpen;
			eventData.registrationOpen = isOpen;
			showRegistrationStatusModal = false;
		} catch (e: any) {
			console.error('Failed to update registration status:', e.message);
			toast.error(e?.message || 'Could not update registration status.');
		}
	}

	async function handleCapacityUpdate(capacity: number | null, waitlist: boolean) {
		try {
			await updateEventCapacity(eventId, capacity, waitlist);
			maxAttendees = capacity ?? 0;
			waitlistEnabled = waitlist;
			eventData.maxAttendees = capacity;
			eventData.waitlistEnabled = waitlist;
			showCapacityModal = false;
		} catch (e: any) {
			console.error('Failed to update capacity:', e.message);
			toast.error(e?.message || 'Could not update the event capacity.');
		}
	}

	async function handleGroupRegistrationChange(enabled: boolean, newMaxGroupSize: number) {
		try {
			await updateGroupRegistration(eventId, enabled, newMaxGroupSize);
			groupRegistrationEnabled = enabled;
			maxGroupSize = newMaxGroupSize;
			eventData.groupRegistrationEnabled = enabled;
			eventData.maxGroupSize = newMaxGroupSize;
			showGroupRegisterModal = false;
		} catch (e: any) {
			console.error('Failed to update group registration:', e.message);
			toast.error(e?.message || 'Could not update group registration.');
		}
	}

	// Escape closes an open ticket "…" menu. Dialogs stop the key before it gets here.
	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && menuOpen !== null && !e.defaultPrevented) menuOpen = null;
	}

	function handleTicketCreated() {
		showCreateTicketModal = false;
		editingTicket = null;
		fetchTickets();
	}

	function openEditTicket(ticket: any) {
		editingTicket = ticket;
		showCreateTicketModal = true;
		menuOpen = null;
	}

	const toggleLayout = () => {
		layout = layout === 'grid' ? 'list' : 'grid';
	};

	const toggleMenu = (id: string) => {
		menuOpen = menuOpen === id ? null : id;
	};

	function getTicketPriceLabel(ticket: any): string {
		if (ticket.isFree || !ticket.price || ticket.price === 0) return 'Free';
		return `${ticket.currency ?? 'USD'} ${ticket.price.toLocaleString()}`;
	}

	function getTicketStatusLabel(ticket: any): string {
		const now = new Date();
		if (ticket.salesEndDate && new Date(ticket.salesEndDate) < now) return 'Ended';
		if (ticket.salesStartDate && new Date(ticket.salesStartDate) > now) return 'Upcoming';
		return 'Available';
	}

	function getTicketStatusColor(ticket: any): string {
		const status = getTicketStatusLabel(ticket);
		if (status === 'Ended') return 'bg-red-500';
		if (status === 'Upcoming') return 'bg-yellow-500';
		return 'bg-green-500';
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

<div class="">
	<!-- Action Buttons -->
	<div class="mb-6 flex w-full flex-wrap gap-3">
		<!-- Registration Status Button -->
		<div class="relative w-full md:w-fit" use:clickOutside={() => { showRegistrationStatusModal = false; }}>
			<button
				type="button"
				aria-haspopup="dialog"
				aria-expanded={showRegistrationStatusModal}
				aria-controls="registration-status"
				on:click={() => (showRegistrationStatusModal = !showRegistrationStatusModal)}
				class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
			>
				<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#DBF4DA]">
					<svg width="29" height="27" viewBox="0 0 29 27" fill="none" xmlns="http://www.w3.org/2000/svg">
						<path d="M8.33203 3.92188H10.6357V6.00488C10.6357 6.55688 11.0281 6.99464 11.5283 7.14355V9.59668C11.0279 9.7455 10.6357 10.1842 10.6357 10.7363V15.4785C10.6359 16.0304 11.0281 16.4684 11.5283 16.6172V19.0693C11.0279 19.2181 10.6358 19.6569 10.6357 20.209V22.293H8.33203C5.71655 22.2929 4.13765 21.9216 3.19629 21.0576C2.26522 20.2028 1.86426 18.7754 1.86426 16.3848V15.8389C1.86426 15.6273 2.07001 15.3936 2.38184 15.3936C3.70036 15.3935 4.83875 14.3926 4.83887 13.1074C4.83887 11.8221 3.70043 10.8203 2.38184 10.8203C2.07015 10.8203 1.86444 10.5875 1.86426 10.376V9.8291C1.86429 7.43867 2.26526 6.01199 3.19629 5.15723C4.13763 4.29309 5.71637 3.9219 8.33203 3.92188Z" fill="#3CBD2C" stroke="#3CBD2C" stroke-width="0.74922"/>
						<path d="M8.26367 4.74219H9.72559V6.61523C9.72573 7.03471 9.9524 7.47639 10.3369 7.65527V9.89941C9.95217 10.0783 9.72559 10.5208 9.72559 10.9404V15.2754C9.72559 15.6949 9.95247 16.1364 10.3369 16.3154V18.5605C9.9522 18.7394 9.72559 19.1819 9.72559 19.6016V21.4746H8.26367C6.49252 21.4746 5.47041 21.1408 4.8584 20.3916C4.22592 19.6173 3.94629 18.3039 3.94629 16.1045V15.6055C3.94629 15.4837 3.98763 15.381 4.04199 15.3145C4.09634 15.2479 4.14957 15.2305 4.18359 15.2305C5.24093 15.2303 5.98618 14.1997 5.98633 13.1084C5.98633 12.017 5.24103 10.9855 4.18359 10.9854C4.14962 10.9854 4.09625 10.9686 4.04199 10.9023C3.98759 10.8358 3.94629 10.7322 3.94629 10.6104V10.1113C3.94629 7.91188 4.22589 6.59848 4.8584 5.82422C5.47042 5.07515 6.49264 4.74219 8.26367 4.74219Z" fill="#3CBD2C" stroke="#3CBD2C" stroke-width="0.74922"/>
						<path opacity="0.4" d="M20.2305 3.92188C22.8461 3.92191 24.4249 4.29305 25.3662 5.15723C26.2972 6.01199 26.6982 7.43867 26.6982 9.8291V10.9219C26.6982 11.1334 26.4924 11.3671 26.1807 11.3672C24.8621 11.3672 23.7238 12.3681 23.7236 13.6533C23.7236 14.9386 24.8621 15.9404 26.1807 15.9404C26.4923 15.9405 26.698 16.1733 26.6982 16.3848C26.6982 18.7754 26.2973 20.2028 25.3662 21.0576C24.4249 21.9217 22.8459 22.2929 20.2305 22.293H13.167V20.209C13.1669 19.6573 12.7743 19.2194 12.2744 19.0703V16.6162C12.7742 16.4671 13.1668 16.0301 13.167 15.4785V10.7363C13.167 10.1846 12.7744 9.74675 12.2744 9.59766V7.14355C12.7743 6.99443 13.167 6.55662 13.167 6.00488V3.92188H20.2305Z" fill="#3CBD2C" stroke="#3CBD2C" stroke-width="0.74922"/>
						<path d="M15.4766 8.71819L17.8572 10.9038L22.9791 6.55469" stroke="white" stroke-width="1.49844" stroke-linecap="round" stroke-linejoin="round"/>
					</svg>
				</div>
				<div>
					<p>Registration</p>
					<p class="text-left text-xs text-[#B8BABA]">{registrationOpen ? 'Open' : 'Closed'}</p>
				</div>
			</button>
			<RegistrationStatusModal
				bind:open={showRegistrationStatusModal}
				{registrationOpen}
				onConfirm={handleRegistrationStatusChange}
			/>
		</div>

		<!-- Event Capacity Button -->
		<div class="relative w-full md:w-fit" use:clickOutside={() => { showCapacityModal = false; }}>
			<button
				type="button"
				aria-haspopup="dialog"
				aria-expanded={showCapacityModal}
				aria-controls="capacity-popover"
				on:click={() => (showCapacityModal = !showCapacityModal)}
				class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium sm:min-w-70 md:w-fit"
			>
				<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#F8E8E0]">
					<svg width="28" height="27" viewBox="0 0 28 27" fill="none" xmlns="http://www.w3.org/2000/svg">
						<rect y="4.49219" width="4.49532" height="27.7461" rx="2.24766" transform="rotate(-90 0 4.49219)" fill="#F87937"/>
						<rect x="11.4258" y="14.2344" width="4.89637" height="12.7367" rx="2.44819" fill="#F87937"/>
						<path d="M13.3 5.92689C13.5994 5.56977 14.1488 5.56977 14.4482 5.92689L22.7365 15.8118C23.1453 16.2994 22.7987 17.0424 22.1624 17.0424H5.58581C4.94953 17.0424 4.60288 16.2994 5.01169 15.8118L13.3 5.92689Z" fill="#F87937"/>
					</svg>
				</div>
				<div>
					<p>Event Capacity</p>
					<!-- The waitlist is set in the same popover, so report it here too:
					     reading only the number hid the flag being changed alongside it. -->
					<p class="text-left text-xs text-[#B8BABA]">
						{maxAttendees > 0 ? maxAttendees : 'Unlimited'}{waitlistEnabled ? ' · Waitlist on' : ''}
					</p>
				</div>
			</button>
			<CapacityModal
				bind:open={showCapacityModal}
				currentCapacity={maxAttendees}
				currentWaitlist={waitlistEnabled}
				onSetLimit={handleCapacityUpdate}
			/>
		</div>

		<!-- Group Registration Button -->
		<div class="relative w-full md:w-fit" use:clickOutside={() => { showGroupRegisterModal = false; }}>
			<button
				type="button"
				aria-haspopup="dialog"
				aria-expanded={showGroupRegisterModal}
				aria-controls="group-registration-popover"
				on:click={() => (showGroupRegisterModal = !showGroupRegisterModal)}
				class="flex w-full items-center gap-2 rounded-[12.75px] bg-[#FDFDFD] p-2 text-sm font-medium shadow-sm sm:min-w-70 md:w-fit"
			>
				<div class="flex h-[44px] w-[44px] items-center justify-center rounded-sm bg-[#F2E4F8]">
					<svg width="29" height="27" viewBox="0 0 29 27" fill="none" xmlns="http://www.w3.org/2000/svg">
						<path opacity="0.4" d="M24.8037 14.3892C25.2678 14.3892 25.6367 14.0396 25.6367 13.6025V12.641C25.6367 8.34708 24.2086 7.04688 19.5435 7.04688H12.0459V9.70192C12.51 9.70192 12.8909 10.0516 12.8909 10.4777V13.4059C12.8909 13.832 12.51 14.1816 12.0459 14.1816V16.9241C12.51 16.9241 12.8909 17.2737 12.8909 17.6998V20.628C12.8909 21.0542 12.51 21.4038 12.0459 21.4038V24.037H19.5435C24.2086 24.037 25.6367 22.7259 25.6367 18.4428C25.6367 18.0167 25.2678 17.6671 24.8037 17.6671C23.804 17.6671 23.0066 16.935 23.0066 16.0281C23.0066 15.1213 23.804 14.3892 24.8037 14.3892Z" fill="#AB46DD"/>
						<path opacity="0.4" d="M18.127 7.28819H10.709L13.1 5.09298C15.0504 3.30234 16.0297 3.30234 17.9801 5.09298L18.4697 5.54251C17.9556 6.01452 17.8332 6.71129 18.127 7.28819Z" stroke="#AB46DD" stroke-width="1.12383" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M11.1998 10.4746V13.4028C11.1998 13.8289 11.5807 14.1785 12.0448 14.1785V16.921C11.5807 16.921 11.1998 17.2706 11.1998 17.6967V20.6249C11.1998 21.051 11.5807 21.4007 12.0448 21.4007V24.0339H9.02197C4.35682 24.0339 2.92871 22.7227 2.92871 18.4397V17.9699C2.92871 17.5328 3.29764 17.1941 3.76177 17.1941C4.76145 17.1941 5.55881 16.4511 5.55881 15.5443C5.55881 14.6374 4.76145 13.8944 3.76177 13.8944C3.29764 13.8944 2.92871 13.5557 2.92871 13.1187V12.6489C2.92871 8.3549 4.35682 7.05469 9.02197 7.05469H12.0329V9.70973C11.5807 9.70973 11.1998 10.0594 11.1998 10.4746Z" fill="#AB46DD"/>
					</svg>
				</div>
				<div>
					<p>Group Registration</p>
					<p class="text-left text-xs text-[#B8BABA]">{groupRegistrationEnabled ? `On · Max ${maxGroupSize}` : 'Off'}</p>
				</div>
			</button>
			<GroupRegistrationModal
				bind:open={showGroupRegisterModal}
				enabled={groupRegistrationEnabled}
				currentMaxGroupSize={maxGroupSize}
				onConfirm={handleGroupRegistrationChange}
			/>
		</div>
	</div>

	<!-- Tickets Section -->
	<div class="mb-6">
		<div class="mb-4 flex items-center justify-between">
			<h2 class="text-lg font-semibold">Tickets</h2>
			<div class="flex items-center gap-2">
				<button
					type="button"
					aria-haspopup="dialog"
					on:click={() => { editingTicket = null; showCreateTicketModal = true; }}
					class="flex w-fit items-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265] transition-colors hover:bg-gray-200 md:text-sm"
				>
					<Icon icon="mdi:plus" class="text-xl" />
					New Ticket Type
				</button>
				<button
					type="button"
					aria-label={layout === 'grid' ? 'Show tickets as a list' : 'Show tickets as a grid'}
					class="relative rounded bg-[#EBECED] p-2 after:absolute after:-inset-1.5"
					on:click={toggleLayout}
				>
					{#if layout !== 'grid'}
						<svg width="17" height="17" viewBox="0 0 17 17" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
							<path d="M3.4334 6.86928H4.80697C6.18054 6.86928 6.86732 6.18249 6.86732 4.80892V3.43535C6.86732 2.06178 6.18054 1.375 4.80697 1.375H3.4334C2.05983 1.375 1.37305 2.06178 1.37305 3.43535V4.80892C1.37305 6.18249 2.05983 6.86928 3.4334 6.86928Z" stroke="#626265" stroke-width="1.12383" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
							<path d="M11.6746 6.86928H13.0482C14.4218 6.86928 15.1085 6.18249 15.1085 4.80892V3.43535C15.1085 2.06178 14.4218 1.375 13.0482 1.375H11.6746C10.301 1.375 9.61426 2.06178 9.61426 3.43535V4.80892C9.61426 6.18249 10.301 6.86928 11.6746 6.86928Z" stroke="#626265" stroke-width="1.12383" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
							<path d="M11.6746 15.1115H13.0482C14.4218 15.1115 15.1085 14.4247 15.1085 13.0511V11.6775C15.1085 10.304 14.4218 9.61719 13.0482 9.61719H11.6746C10.301 9.61719 9.61426 10.304 9.61426 11.6775V13.0511C9.61426 14.4247 10.301 15.1115 11.6746 15.1115Z" stroke="#626265" stroke-width="1.12383" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
							<path d="M3.4334 15.1115H4.80697C6.18054 15.1115 6.86732 14.4247 6.86732 13.0511V11.6775C6.86732 10.304 6.18054 9.61719 4.80697 9.61719H3.4334C2.05983 9.61719 1.37305 10.304 1.37305 11.6775V13.0511C1.37305 14.4247 2.05983 15.1115 3.4334 15.1115Z" stroke="#626265" stroke-width="1.12383" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
						</svg>
					{:else}
						<svg width="17" height="12" viewBox="0 0 18 12" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
							<rect x="1.5" y="10.5" width="13.5" height="1.5" fill="#626265" />
							<rect x="1.5" width="13.5" height="1.5" fill="#626265" />
							<rect x="7.5" y="5.25" width="9.75" height="1.5" fill="#626265" />
							<path d="M6 6L1.5 8.59808V3.40192L6 6Z" fill="#626265" />
						</svg>
					{/if}
				</button>
			</div>
		</div>

		<!-- Start Selling Banner. "Get Started" had no href and the close button no
		     handler; the copy also promised a Stripe account. Payouts go to a bank
		     account added under Settings → Payments, so that is where it links. -->
		{#if showSellingBanner}
			<div class="mb-4 rounded-lg border p-4">
				<div class="flex flex-col items-start justify-between gap-3 lg:flex-row lg:items-center">
					<div class="flex flex-col items-start gap-2 lg:flex-row lg:items-center">
						<img src="/get-ticket.svg" alt="" />
						<p class="text-sm text-gray-600">
							<span class="font-medium text-black">Start Selling.</span>
							Add a bank account to receive payouts from your paid tickets.
						</p>
					</div>
					<div class="flex w-full items-center gap-2 lg:w-fit">
						<a
							href="/settings?tab=payments"
							class="flex min-h-[44px] w-full items-center justify-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265] transition-colors hover:bg-gray-200 md:w-fit md:text-sm"
						>
							Get Started
						</a>
						<button
							type="button"
							aria-label="Dismiss"
							class="flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-gray-100"
							on:click={() => (showSellingBanner = false)}
						>
							<Icon icon="mdi:close" class="h-4 w-4 text-gray-600" />
						</button>
					</div>
				</div>
			</div>
		{/if}

		{#if ticketsLoading}
			<!-- Skeleton Loader for tickets -->
			<div class="flex flex-wrap gap-4 animate-pulse">
				{#each [1, 2] as _}
					<div class="w-full rounded-lg bg-[#FDFDFD] p-4 md:max-w-[400px]">
						<div class="mb-2 flex items-center justify-between">
							<div class="h-4 w-32 rounded bg-gray-200"></div>
							<div class="h-5 w-5 rounded bg-gray-200"></div>
						</div>
						<div class="mb-3 h-7 w-16 rounded bg-gray-200"></div>
						<div class="mb-3 flex items-center justify-between">
							<div class="h-4 w-28 rounded bg-gray-200"></div>
							<div class="h-6 w-10 rounded-full bg-gray-200"></div>
						</div>
						<div class="mt-3 flex items-center justify-between border-t pt-3">
							<div class="flex items-center gap-1">
								<div class="h-2 w-2 rounded-full bg-gray-200"></div>
								<div class="h-3 w-16 rounded bg-gray-200"></div>
							</div>
							<div class="h-3 w-20 rounded bg-gray-200"></div>
						</div>
					</div>
				{/each}
			</div>
		{:else if ticketsError}
			<InlineRetry
				message="Couldn't load your ticket types"
				detail={ticketsError}
				onRetry={fetchTickets}
			/>
		{:else if tickets.length > 0}
			<!-- Grid View -->
			{#if layout === 'grid'}
				<div class="flex flex-wrap gap-4">
					{#each tickets as ticket (ticket.id)}
						<div class="w-full rounded-lg bg-[#FDFDFD] p-4 md:max-w-[400px]">
							<div class="mb-2 flex items-center justify-between text-sm">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-medium">{ticket.name}</span>
									{#if ticket.tags?.length}
										{#each ticket.tags as tag}
											<span class="rounded-full bg-[#F8EFDD] px-2 py-0.5 text-xs font-medium text-[#D69814]">{tag}</span>
										{/each}
									{/if}
								</div>
								<div class="relative" use:clickOutside={() => { if (menuOpen === ticket.id) menuOpen = null; }}>
									<button
										type="button"
										aria-label="Options for {ticket.name}"
										aria-expanded={menuOpen === ticket.id}
										on:click={() => toggleMenu(ticket.id)}
										class="relative rounded p-1 hover:bg-gray-100 after:absolute after:-inset-2"
									>
										<Icon icon="mdi:dots-horizontal" class="h-5 w-5 text-gray-500" />
									</button>
									{#if menuOpen === ticket.id}
										<div class="absolute right-0 z-50 mt-2 w-35 rounded-md border border-gray-200 bg-white p-1 shadow-md">
											<button type="button" aria-haspopup="dialog" on:click={() => openEditTicket(ticket)} class="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[#F0F0F0]">
												<Icon icon="mdi:pencil-outline" class="h-4 w-4 text-gray-500" /> Edit
											</button>
											<button type="button" aria-haspopup="dialog" on:click={() => { showDeleteTicket = ticket.id; menuOpen = null; }} class="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[#F0F0F0]">
												<Icon icon="mdi:trash-can-outline" class="h-4 w-4" /> Delete
											</button>
										</div>
									{/if}
								</div>
							</div>
							<div class="mb-2 text-2xl font-bold">{getTicketPriceLabel(ticket)}</div>

							<!-- Require Approval Toggle -->
							<div class="mb-3 flex items-center justify-between">
								<div class="flex items-center gap-1">
									<p class="text-sm">Require Approval</p>
									<img src="/information.svg" alt="" />
								</div>
								<button
									type="button"
									role="switch"
									aria-checked={!!ticket.requiresApproval}
									aria-label="Require approval for {ticket.name}"
									class="relative h-6 w-10 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5"
									class:bg-gray-300={!ticket.requiresApproval}
									class:bg-gray-800={ticket.requiresApproval}
									on:click={() => handleToggleRequireApproval(ticket)}
								>
									<span
										class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
										class:translate-x-4={ticket.requiresApproval}
									></span>
								</button>
							</div>
							<!-- Status -->
							<div class="mt-3 flex items-center justify-between border-t pt-3">
								<div class="flex items-center gap-2">
									<div class="flex items-center gap-1">
										<div class="h-2 w-2 rounded-full {getTicketStatusColor(ticket)}"></div>
										<span class="text-sm text-gray-500">{getTicketStatusLabel(ticket)}</span>
									</div>
									<span class="rounded-full bg-[#F3F0FF] px-2 py-0.5 text-xs font-medium text-[#7C3AED]">
										{ticket.quantityAvailable ? `${ticket.quantityAvailable} Total` : 'Unlimited'}
									</span>
									{#if ticket.quantityAvailable}
										<!-- FE-P3-02 (NEW-1.1, NEW-4.1) — live inventory: sold + reserved against the cap. -->
										<span class="rounded-full bg-[#E0F2FE] px-2 py-0.5 text-xs font-medium text-[#0369A1]" title="Sold tickets">
											{ticket.soldCount ?? 0} sold
										</span>
										{#if (ticket.reservedCount ?? 0) > 0}
											<span class="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-xs font-medium text-[#B45309]" title="Held during checkout">
												{ticket.reservedCount} reserved
											</span>
										{/if}
									{/if}
								</div>
								<div class="flex items-center gap-1.5">
									<div class="flex -space-x-1.5">
										<img src="/rondwell-attendee.png" alt="" class="h-5 w-5 rounded-full border border-white object-cover" />
										<img src="/rondwell-attendee.png" alt="" class="h-5 w-5 rounded-full border border-white object-cover" />
									</div>
									<span class="text-sm text-gray-500">
										{ticket.registeredCount ?? 0} Registered
									</span>
								</div>
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<!-- List View -->
				<div class="flex flex-col rounded-md bg-[#FDFDFD] px-3">
					{#each tickets as ticket (ticket.id)}
						<div class="relative flex flex-col items-center justify-between gap-3 border-b py-3 last:border-b-0 lg:flex-row lg:gap-0">
							<div class="flex w-full items-center justify-between gap-2 lg:w-fit lg:justify-center">
								<Icon icon="mdi:drag" class="h-6 w-6 text-gray-400" />
								<div class="flex w-full flex-col gap-3 lg:flex-row">
									<div class="flex items-center gap-3 lg:gap-2">
										<span class="font-medium text-gray-800">{ticket.name}</span>
										<span class="text-sm text-gray-500">{getTicketPriceLabel(ticket)}</span>
										<span class="rounded-full bg-[#F3F0FF] px-2 py-0.5 text-xs font-medium text-[#7C3AED]">
											{ticket.quantityAvailable ? `${ticket.quantityAvailable} Total` : 'Unlimited'}
										</span>
										{#if ticket.quantityAvailable}
											<span class="rounded-full bg-[#E0F2FE] px-2 py-0.5 text-xs font-medium text-[#0369A1]" title="Sold tickets">
												{ticket.soldCount ?? 0} sold
											</span>
											{#if (ticket.reservedCount ?? 0) > 0}
												<span class="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-xs font-medium text-[#B45309]" title="Held during checkout">
													{ticket.reservedCount} reserved
												</span>
											{/if}
										{/if}
										{#if ticket.requiresApproval}
											<span class="rounded-[11px] bg-[#F8EFDD] px-2 py-0.5 text-xs font-medium text-[#D69814]">Require Approval</span>
										{/if}
										{#if ticket.tags?.length}
											{#each ticket.tags as tag}
												<span class="rounded-[11px] bg-[#E8F0FE] px-2 py-0.5 text-xs font-medium text-[#1A73E8]">{tag}</span>
											{/each}
										{/if}
									</div>
									<div class="mt-1 flex items-center gap-2 text-sm text-[#88888A]">
										<span class="flex items-center gap-1">
											<span class="h-2 w-2 rounded-full {getTicketStatusColor(ticket)}"></span>
											{getTicketStatusLabel(ticket)}
										</span>
									</div>
								</div>
							</div>

							<div class="flex w-full items-center justify-between gap-3 pl-7 lg:w-fit lg:justify-center lg:pl-0">
								<div class="flex items-center gap-1.5 text-sm text-[#A9AAAA]">
									<div class="flex -space-x-1.5">
										<img src="/rondwell-attendee.png" alt="" class="h-5 w-5 rounded-full border border-white object-cover" />
										<img src="/rondwell-attendee.png" alt="" class="h-5 w-5 rounded-full border border-white object-cover" />
									</div>
									{ticket.registeredCount ?? 0} Registered
								</div>
								<div class="relative" use:clickOutside={() => { if (menuOpen === ticket.id) menuOpen = null; }}>
									<button type="button" aria-label="Options for {ticket.name}" aria-expanded={menuOpen === ticket.id} on:click={() => toggleMenu(ticket.id)} class="relative rounded p-1 hover:bg-gray-100 after:absolute after:-inset-2">
										<Icon icon="mdi:dots-horizontal" class="h-5 w-5 text-gray-500" />
									</button>
									{#if menuOpen === ticket.id}
										<div class="absolute right-0 z-50 mt-2 w-35 rounded-md border border-gray-200 bg-white p-1 shadow-md">
											<button type="button" aria-haspopup="dialog" on:click={() => openEditTicket(ticket)} class="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[#F0F0F0]">
												<Icon icon="mdi:pencil-outline" class="h-4 w-4 text-gray-500" /> Edit
											</button>
											<button type="button" aria-haspopup="dialog" on:click={() => { showDeleteTicket = ticket.id; menuOpen = null; }} class="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[#F0F0F0]">
												<Icon icon="mdi:trash-can-outline" class="h-4 w-4" /> Delete
											</button>
										</div>
									{/if}
								</div>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		{:else}
			<div class="flex h-50 flex-col items-center justify-center">
				<img src="/add.svg" alt="" />
				<p class="mt-2 font-medium text-[#A2ACB2]">No Tickets Created</p>
				<p class="text-sm text-gray-400">All free and paid tickets created will appear here</p>
			</div>
		{/if}
	</div>
</div>

<!-- Create/Edit Ticket Modal -->
<!-- H-75 — `eventTimeZone` is passed so the sales window is built in the
     EVENT's zone rather than whichever zone the organizer is sitting in. -->
<CreateTicketModal
	bind:open={showCreateTicketModal}
	{eventId}
	ticket={editingTicket}
	eventTitle={eventData?.title ?? ''}
	eventCapacity={maxAttendees}
	eventTimeZone={eventData?.timeZone ?? ''}
	waitlistEnabled={waitlistEnabled}
	existingTickets={tickets}
	isMultiDay={eventData?.isMultiDay ?? false}
	eventEndDate={eventData?.endDateTime ? new Date(eventData.endDateTime) : null}
	onSuccess={handleTicketCreated}
/>

<!-- Delete Ticket Modal -->
{#if showDeleteTicket}
	<DeleteTicket
		open={true}
		ticketName={tickets.find(t => t.id === showDeleteTicket)?.name ?? 'this ticket'}
		onDelete={() => handleDeleteTicket(showDeleteTicket ?? '')}
		onCancel={() => { showDeleteTicket = null; }}
	/>
{/if}
