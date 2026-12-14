<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { searchProfiles } from '$lib/services/profile.services';
	import { deleteSpeakerCollaboration, discoverEvents, getSpeakerCollaboration, getSpeakerPortfolios, resendSpeakerCollaborationEmail, sendSpeakerCollaborationRequest, withdrawSpeakerCollaboration } from '$lib/services/speaker.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import DatePickerModal from '../../../../create-event/components/DatePickerModal.svelte';

	export let open = false;
	export let collaborationId = '';
	export let initialData: any = null;
	export let mode: 'view' | 'create' = 'view';
	export let speakerName = '';
	export let speakerProfilePictureUrl = '';
	export let onStatusChanged: () => void = () => {};

	const uid = `speaker-sent-request-${++instanceCount}`;

	let loading = true;
	let loadError = false;
	let collab: any = null;
	let actionLoading = '';
	let resendLoading = false;
	let resendMessage = '';
	let showDeleteConfirm = false;
	let deleteLoading = false;
	let deleteError = '';

	// ─── Organizer Search ─────────────────────────────────────────────────
	let organizerSearch = '';
	let organizerResults: any[] = [];
	let selectedOrganizer: any = null;
	let organizerSearching = false;
	let organizerSearchError = '';
	let showOrganizerDropdown = false;
	let orgSearchTimeout: ReturnType<typeof setTimeout>;

	// ─── Event Search ─────────────────────────────────────────────────────
	let eventSearch = '';
	let eventResults: any[] = [];
	let selectedEvent: any = null;
	let eventSearching = false;
	let eventSearchError = '';
	let showEventDropdown = false;
	let eventSearchTimeout: ReturnType<typeof setTimeout>;

	// ─── Date Picker ──────────────────────────────────────────────────────
	let showDatePicker = false;
	let selectedDate: Date | null = null;

	// ─── Topic & Proposal ─────────────────────────────────────────────────
	let topicTitle = '';
	let proposalText = '';
	let categoryText = '';
	let creating = false;

	// ─── Portfolio Selection ───────────────────────────────────────────────
	let portfolioSearch = '';
	let portfolioResults: any[] = [];
	let selectedPortfolios: any[] = [];
	let portfolioSearching = false;
	let showPortfolioDropdown = false;
	let portfolioSearchTimeout: ReturnType<typeof setTimeout>;
	let allPortfoliosLoaded = false;
	let allPortfolios: any[] = [];
	let portfoliosLoading = false;
	let portfoliosError = false;

	// While a request is in flight the drawer can't be dismissed.
	$: busy = !!actionLoading || creating || deleteLoading;

	$: if (open && collaborationId && mode === 'view') loadDetail();
	$: if (open && mode === 'create') { loading = false; collab = null; loadPortfoliosOnce(); }
	$: if (!open) { resetForm(); showDeleteConfirm = false; deleteError = ''; resendMessage = ''; }

	function close() {
		if (busy) return;
		open = false;
	}

	async function loadPortfoliosOnce() {
		if (allPortfoliosLoaded || portfoliosLoading) return;
		portfoliosLoading = true;
		portfoliosError = false;
		try {
			const result = await getSpeakerPortfolios({ limit: 100 });
			allPortfolios = result?.data || [];
			if (!Array.isArray(allPortfolios)) allPortfolios = [];
			// Filter out archived ones client-side
			allPortfolios = allPortfolios.filter((p: any) => p.status !== 'ARCHIVED' && !p.archived);
			allPortfoliosLoaded = true;
		} catch (e) {
			// Don't claim "No portfolio entries found" when the list simply failed to load.
			allPortfolios = [];
			portfoliosError = true;
			reportNonFatal('speaker-collab:request-portfolios', e);
		}
		finally { portfoliosLoading = false; }
	}

	function handlePortfolioSearch() {
		clearTimeout(portfolioSearchTimeout);
		portfolioSearchTimeout = setTimeout(() => {
			const q = portfolioSearch.trim().toLowerCase();
			if (q.length < 1) { portfolioResults = allPortfolios.filter((p: any) => !selectedPortfolios.some((s: any) => s._id === p._id)); showPortfolioDropdown = portfolioResults.length > 0; return; }
			portfolioResults = allPortfolios.filter((p: any) =>
				!selectedPortfolios.some((s: any) => s._id === p._id) &&
				((p.title || '').toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q))
			);
			showPortfolioDropdown = portfolioResults.length > 0;
		}, 150);
	}

	function openPortfolioDropdown() {
		portfolioResults = allPortfolios.filter((p: any) => !selectedPortfolios.some((s: any) => s._id === p._id));
		showPortfolioDropdown = portfolioResults.length > 0;
	}

	function selectPortfolio(p: any) {
		if (!selectedPortfolios.some((s: any) => s._id === p._id)) {
			selectedPortfolios = [...selectedPortfolios, p];
		}
		portfolioSearch = '';
		showPortfolioDropdown = false;
	}

	function removePortfolio(id: string) {
		selectedPortfolios = selectedPortfolios.filter((p: any) => p._id !== id);
	}
	$: formattedDate = selectedDate ? selectedDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';

	async function loadDetail() {
		collab = initialData; loading = true; loadError = false;
		try {
			collab = await getSpeakerCollaboration(collaborationId);
		} catch (e) {
			// Keep showing the list-row data we already have, but say it may be stale.
			loadError = true;
			reportNonFatal('speaker-collab:sent-detail', e, { collaborationId });
		} finally {
			loading = false;
		}
	}

	// ─── Organizer Search ─────────────────────────────────────────────────
	function handleOrganizerSearch() {
		clearTimeout(orgSearchTimeout);
		organizerSearchError = '';
		if (organizerSearch.trim().length < 2) { organizerResults = []; showOrganizerDropdown = false; return; }
		orgSearchTimeout = setTimeout(async () => {
			organizerSearching = true;
			try {
				organizerResults = await searchProfiles(organizerSearch.trim(), 'ORGANIZER', 10);
				showOrganizerDropdown = organizerResults.length > 0;
			} catch (e) {
				organizerResults = [];
				organizerSearchError = "Couldn't search organizers. Check your connection and try again.";
				reportNonFatal('speaker-collab:organizer-search', e);
			}
			finally { organizerSearching = false; }
		}, 300);
	}
	function selectOrganizer(org: any) {
		selectedOrganizer = org;
		organizerSearch = org.name || org.username || org.email;
		showOrganizerDropdown = false;
		selectedEvent = null; eventSearch = '';
	}

	// ─── Event Search ─────────────────────────────────────────────────────
	function handleEventSearch() {
		clearTimeout(eventSearchTimeout);
		eventSearchError = '';
		if (eventSearch.trim().length < 2) { eventResults = []; showEventDropdown = false; return; }
		eventSearchTimeout = setTimeout(async () => {
			eventSearching = true;
			try {
				const organizerId = selectedOrganizer?.userId || selectedOrganizer?._id || '';
				eventResults = await discoverEvents({ search: eventSearch.trim(), limit: 10, organizerId });
				if (!Array.isArray(eventResults)) eventResults = [];
				showEventDropdown = eventResults.length > 0;
			} catch (e) {
				eventResults = [];
				eventSearchError = "Couldn't search events. Check your connection and try again.";
				reportNonFatal('speaker-collab:event-search', e);
			}
			finally { eventSearching = false; }
		}, 300);
	}
	function selectEvent(evt: any) {
		selectedEvent = evt;
		eventSearch = evt.title || evt.name;
		showEventDropdown = false;
	}

	// Escape closes an open picker inside the form first; only the next Escape
	// closes the drawer. Capture phase, so this runs before use:modal's
	// document listener, which ignores events that are already handled.
	function handleDocumentKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !open) return;
		if (showOrganizerDropdown || showEventDropdown || showPortfolioDropdown || showDatePicker) {
			e.preventDefault();
			showOrganizerDropdown = false;
			showEventDropdown = false;
			showPortfolioDropdown = false;
			showDatePicker = false;
		}
	}

	// ─── Actions ──────────────────────────────────────────────────────────
	async function handleWithdraw() {
		actionLoading = 'withdraw';
		try {
			await withdrawSpeakerCollaboration(collaborationId);
			onStatusChanged();
			toast.success('Request withdrawn.');
			open = false;
		} catch (e: any) {
			toast.error(e?.message || "Couldn't withdraw this request. Please try again.");
		}
		finally { actionLoading = ''; }
	}

	async function handleResendEmail() {
		if (resendLoading) return;
		resendLoading = true; resendMessage = '';
		try {
			const result = await resendSpeakerCollaborationEmail(collaborationId);
			resendMessage = result.message || 'Email resent!';
			setTimeout(() => (resendMessage = ''), 4000);
		} catch (e: any) {
			resendMessage = e.message || 'Failed to resend';
			setTimeout(() => (resendMessage = ''), 4000);
		} finally { resendLoading = false; }
	}

	function openDeleteConfirm() {
		deleteError = '';
		showDeleteConfirm = true;
	}

	function cancelDelete() {
		if (deleteLoading) return;
		showDeleteConfirm = false;
		deleteError = '';
	}

	async function handleDelete() {
		deleteLoading = true;
		deleteError = '';
		try {
			await deleteSpeakerCollaboration(collaborationId);
			showDeleteConfirm = false;
			onStatusChanged();
			toast.success('Request deleted.');
			open = false;
		} catch (e: any) {
			// Keep the confirmation open so the user sees why and can retry.
			deleteError = e?.message || "Couldn't delete this request. Please try again.";
		}
		finally { deleteLoading = false; }
	}

	async function handleSendRequest() {
		if (!selectedOrganizer || !selectedEvent) return;
		creating = true;
		try {
			let fullDate: string | undefined;
			if (selectedDate) {
				const d = new Date(selectedDate);
				fullDate = d.toISOString();
			}
			await sendSpeakerCollaborationRequest({
				organizerId: selectedOrganizer._id || selectedOrganizer.userId,
				organizerName: selectedOrganizer.name || selectedOrganizer.username || '',
				organizerEmail: selectedOrganizer.email || '',
				organizerProfilePicture: selectedOrganizer.profilePictureUrl || '',
				speakerName: speakerName || '',
				speakerProfilePictureUrl: speakerProfilePictureUrl || '',
				eventId: selectedEvent._id || selectedEvent.id,
				eventName: selectedEvent.title || selectedEvent.name || '',
				eventLocation: selectedEvent.locationDetails?.address || selectedEvent.eventType || '',
				title: topicTitle || selectedEvent.title || 'Speaking Engagement',
				description: proposalText,
				proposal: proposalText,
				category: categoryText || undefined,
				startDate: fullDate || selectedEvent.startDateTime || undefined,
				portfolios: selectedPortfolios.map((p: any) => ({
					portfolioId: p._id,
					title: p.title || '',
					category: p.category || '',
					description: (p.description || '').replace(/<[^>]*>/g, '').slice(0, 200),
					mediaUrl: p.media?.[0]?.url || '',
				})),
			});
			onStatusChanged();
			toast.success('Collaboration request sent.');
			open = false;
		} catch (e: any) {
			// Keep the drawer and the filled-in form so the user can retry.
			toast.error(e?.message || "Couldn't send your request. Please try again.");
		}
		finally { creating = false; }
	}

	function resetForm() {
		organizerSearch = ''; selectedOrganizer = null; organizerResults = []; showOrganizerDropdown = false; organizerSearchError = '';
		eventSearch = ''; selectedEvent = null; eventResults = []; showEventDropdown = false; eventSearchError = '';
		selectedDate = null; showDatePicker = false; topicTitle = ''; proposalText = ''; categoryText = '';
		portfolioSearch = ''; selectedPortfolios = []; portfolioResults = []; showPortfolioDropdown = false;
	}

	function formatDateShort(d: string) { return d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
	function formatDateTime(d: string) {
		if (!d) return '';
		const dt = new Date(d);
		return dt.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + ' · ' + dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}
	function getStatusClass(s: string) {
		switch (s) {
			case 'ACCEPTED': case 'CONFIRMED': return 'bg-[#E3F4E1] text-[#3CBD2C]';
			case 'PENDING': return 'bg-[#FFF8E1] text-[#EAAB26]';
			case 'DECLINED': case 'CANCELLED': return 'bg-[#FDEAEA] text-[#E53935]';
			default: return 'bg-[#EBECED] text-[#616265]';
		}
	}
</script>

<svelte:document on:keydown|capture={handleDocumentKeydown} />

{#if open}
<div
	use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy }}
	class="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5 lg:justify-end lg:p-0 lg:pr-10"
	role="dialog"
	aria-modal="true"
	aria-labelledby={mode === 'create' || collab ? `${uid}-title` : undefined}
	aria-label={mode === 'create' || collab ? undefined : 'Collaboration request details'}
>
	<button
		type="button"
		data-modal-backdrop
		tabindex="-1"
		aria-label="Close dialog"
		class="fixed inset-0 cursor-default"
		disabled={busy}
		on:click={close}
	></button>
	<div class="relative z-10 flex h-full w-full max-w-xl flex-col rounded-xl bg-[#F4F5F6] shadow-xl lg:max-w-lg lg:rounded-none">

		<!-- Header -->
		<div class="flex items-center justify-between border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<button type="button" aria-label="Close" disabled={busy} class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center disabled:opacity-50" on:click={close}><Icon icon="mdi:chevron-double-right" class="text-lg text-gray-500" aria-hidden="true" /></button>
			<div class="flex items-center gap-1.5 sm:gap-2">
				{#if mode === 'create'}
					<button type="button" on:click={handleSendRequest} disabled={creating || !selectedOrganizer || !selectedEvent} class="flex items-center gap-1 rounded-md bg-black px-3 py-1.5 text-[10px] font-bold text-white hover:bg-gray-800 sm:text-xs disabled:opacity-50">
						<Icon icon="mdi:send" class="h-3 w-3" aria-hidden="true" /> {creating ? 'Sending...' : 'Send Request'}
					</button>
					<button type="button" on:click={close} disabled={creating} class="rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 sm:text-xs disabled:opacity-50">Cancel</button>
				{:else if collab?.status === 'PENDING'}
					<button type="button" on:click={handleResendEmail} disabled={resendLoading} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-blue-600 shadow-sm hover:bg-blue-50 sm:text-xs disabled:opacity-50">
						<Icon icon="mdi:email-fast-outline" class="h-3 w-3" aria-hidden="true" /> {resendLoading ? 'Sending...' : 'Resend Email'}
					</button>
					<button type="button" on:click={handleWithdraw} disabled={!!actionLoading} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-red-500 shadow-sm hover:bg-red-50 sm:text-xs disabled:opacity-50">
						<Icon icon="mdi:close-circle-outline" class="h-3 w-3" aria-hidden="true" /> Withdraw
					</button>
				{/if}
				{#if mode === 'view' && collab && collab?.status !== 'CONFIRMED'}
					<button type="button" on:click={openDeleteConfirm} disabled={deleteLoading} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-red-500 shadow-sm hover:bg-red-50 sm:text-xs disabled:opacity-50" title="Delete this request permanently" aria-label="Delete this request">
						<Icon icon="mdi:trash-can-outline" class="h-3 w-3" aria-hidden="true" />
					</button>
				{/if}
			</div>
		</div>

		<!-- Content -->
		<div class="custom-scrollbar flex-1 overflow-y-auto px-4 pt-4 pb-6 sm:px-6 sm:pt-5">
			{#if mode === 'create'}
				<div class="mb-4 flex h-32 w-full items-center justify-center rounded-xl bg-gradient-to-br from-orange-100 to-pink-100 sm:h-40">
					<Icon icon="mdi:microphone-outline" class="h-14 w-14 text-orange-300" aria-hidden="true" />
				</div>
				<div class="mb-1"><span class="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-400">New Request</span></div>
				<h2 id="{uid}-title" class="mb-5 text-lg font-bold text-gray-900 sm:text-xl">Send Speaker Collaboration Request</h2>

				<div class="space-y-4">
					<!-- 1. Target Organizer -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="org-s" class="mb-1.5 block text-xs font-medium text-gray-700">Target Organizer <span class="text-red-400">*</span></label>
						{#if selectedOrganizer}
							<div class="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-3 py-2">
								<div class="flex items-center gap-2">
									<img src={selectedOrganizer.profilePictureUrl || '/rondwell-attendee.png'} alt="" class="h-7 w-7 rounded-full object-cover" />
									<div><p class="text-xs font-medium text-gray-900">{selectedOrganizer.name || selectedOrganizer.username}</p><p class="text-[10px] text-gray-400">{selectedOrganizer.email || ''}</p></div>
								</div>
								<button type="button" aria-label="Clear selected organizer" on:click={() => { selectedOrganizer = null; organizerSearch = ''; selectedEvent = null; eventSearch = ''; }} class="text-gray-400 hover:text-red-500"><Icon icon="mdi:close" class="h-4 w-4" aria-hidden="true" /></button>
							</div>
						{:else}
							<div class="relative">
								<input id="org-s" type="text" bind:value={organizerSearch} on:input={handleOrganizerSearch} placeholder="Search by organizer name or email..." aria-describedby={organizerSearchError ? `${uid}-org-error` : undefined} class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none" />
								{#if organizerSearching}<Icon icon="mdi:loading" class="absolute right-3 top-2.5 h-4 w-4 animate-spin text-gray-400" aria-hidden="true" />{/if}
								{#if showOrganizerDropdown}
									<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showOrganizerDropdown = false)} aria-label="Close organizer results"></button>
									<div class="absolute left-0 z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">
										{#each organizerResults as org}
											<button type="button" on:click={() => selectOrganizer(org)} class="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50">
												<img src={org.profilePictureUrl || '/rondwell-attendee.png'} alt="" class="h-6 w-6 rounded-full object-cover" />
												<div class="min-w-0"><p class="truncate text-xs font-medium text-gray-900">{org.name || org.username}</p><p class="truncate text-[10px] text-gray-400">{org.email || ''}</p></div>
											</button>
										{/each}
									</div>
								{/if}
							</div>
							{#if organizerSearchError}
								<p id="{uid}-org-error" role="alert" class="mt-1.5 text-[10px] font-medium text-red-500">{organizerSearchError}</p>
							{/if}
						{/if}
					</div>

					<!-- 2. Event -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="evt-s" class="mb-1.5 block text-xs font-medium text-gray-700">Event <span class="text-red-400">*</span></label>
						{#if selectedEvent}
							<div class="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
								<div class="flex items-center gap-2">
									{#if selectedEvent.displayPictureUrl || selectedEvent.coverPictureUrl}
										<img src={selectedEvent.displayPictureUrl || selectedEvent.coverPictureUrl} alt="" class="h-7 w-7 rounded object-cover" />
									{:else}
										<div class="flex h-7 w-7 items-center justify-center rounded bg-blue-100"><Icon icon="mdi:calendar-star" class="h-3.5 w-3.5 text-blue-500" aria-hidden="true" /></div>
									{/if}
									<div><p class="text-xs font-medium text-gray-900">{selectedEvent.title || selectedEvent.name}</p><p class="text-[10px] text-gray-400">{selectedEvent.startDateTime ? formatDateShort(selectedEvent.startDateTime) : ''}</p></div>
								</div>
								<button type="button" aria-label="Clear selected event" on:click={() => { selectedEvent = null; eventSearch = ''; }} class="text-gray-400 hover:text-red-500"><Icon icon="mdi:close" class="h-4 w-4" aria-hidden="true" /></button>
							</div>
						{:else}
							<div class="relative">
								<input id="evt-s" type="text" bind:value={eventSearch} on:input={handleEventSearch} placeholder="Search for an event..." aria-describedby={eventSearchError ? `${uid}-evt-error` : undefined} class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none" />
								{#if eventSearching}<Icon icon="mdi:loading" class="absolute right-3 top-2.5 h-4 w-4 animate-spin text-gray-400" aria-hidden="true" />{/if}
								{#if showEventDropdown}
									<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showEventDropdown = false)} aria-label="Close event results"></button>
									<div class="absolute left-0 z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">
										{#each eventResults as evt}
											<button type="button" on:click={() => selectEvent(evt)} class="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50">
												<div class="flex h-6 w-6 items-center justify-center rounded bg-blue-50"><Icon icon="mdi:calendar-star" class="h-3 w-3 text-blue-500" aria-hidden="true" /></div>
												<div class="min-w-0"><p class="truncate text-xs font-medium text-gray-900">{evt.title || evt.name}</p><p class="truncate text-[10px] text-gray-400">{evt.startDateTime ? formatDateShort(evt.startDateTime) : ''} · {evt.locationDetails?.address || evt.eventType || 'Event'}</p></div>
											</button>
										{/each}
									</div>
								{/if}
							</div>
							{#if eventSearchError}
								<p id="{uid}-evt-error" role="alert" class="mt-1.5 text-[10px] font-medium text-red-500">{eventSearchError}</p>
							{/if}
						{/if}
					</div>

					<!-- 3. Topic Title -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="topic-title" class="mb-1.5 block text-xs font-medium text-gray-700">Proposed Topic <span class="text-gray-400">(Optional)</span></label>
						<input id="topic-title" type="text" bind:value={topicTitle} placeholder="e.g. The Future of AI in Business" class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none" />
					</div>

					<!-- 4. Category -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="spk-cat" class="mb-1.5 block text-xs font-medium text-gray-700">Category / Expertise <span class="text-gray-400">(Optional)</span></label>
						<input id="spk-cat" type="text" bind:value={categoryText} placeholder="e.g. Technology, Leadership, Marketing" class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none" />
					</div>

					<!-- 5. Proposed Date -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<p id="{uid}-date-label" class="mb-1.5 block text-xs font-medium text-gray-700">Proposed Date <span class="text-gray-400">(Optional)</span></p>
						<div class="relative">
							<button type="button" on:click={() => (showDatePicker = !showDatePicker)} aria-labelledby="{uid}-date-label {uid}-date-value" aria-expanded={showDatePicker} class="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left text-xs text-gray-900 focus:border-gray-400 focus:outline-none">
								<span id="{uid}-date-value" class={formattedDate ? 'text-gray-900' : 'text-gray-400'}>{formattedDate || 'Select a date'}</span>
								<Icon icon="mdi:calendar" class="h-4 w-4 text-gray-400" aria-hidden="true" />
							</button>
							<DatePickerModal bind:open={showDatePicker} bind:selectedDate minDate={new Date()} />
						</div>
					</div>

					<!-- 6. Attach Portfolio -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<p id="{uid}-portfolio-label" class="mb-1.5 block text-xs font-medium text-gray-700">
							<span class="flex items-center gap-1.5">
								<Icon icon="mdi:briefcase-outline" class="h-4 w-4 text-purple-500" aria-hidden="true" />
								Attach Portfolio Entries <span class="text-gray-400">(Optional)</span>
							</span>
						</p>
						<p class="mb-2.5 text-[10px] text-gray-400">Showcase your past speaking engagements to strengthen your proposal.</p>

						<!-- Selected Portfolios -->
						{#if selectedPortfolios.length > 0}
							<div class="mb-3 space-y-2">
								{#each selectedPortfolios as p (p._id)}
									<div class="flex items-center justify-between rounded-lg border border-purple-200 bg-purple-50 px-3 py-2">
										<div class="flex items-center gap-2.5 min-w-0">
											{#if p.media?.[0]?.url}
												<img src={p.media[0].url} alt="" class="h-9 w-9 rounded-lg object-cover shrink-0" />
											{:else}
												<div class="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-100 shrink-0">
													<Icon icon="mdi:microphone-variant" class="h-4 w-4 text-purple-500" aria-hidden="true" />
												</div>
											{/if}
											<div class="min-w-0">
												<p class="truncate text-xs font-medium text-gray-900">{p.title}</p>
												<p class="truncate text-[10px] text-gray-400">{p.category || 'General'}</p>
											</div>
										</div>
										<button type="button" aria-label="Remove {p.title || 'portfolio entry'}" on:click={() => removePortfolio(p._id)} class="shrink-0 text-gray-400 hover:text-red-500">
											<Icon icon="mdi:close" class="h-4 w-4" aria-hidden="true" />
										</button>
									</div>
								{/each}
							</div>
						{/if}

						{#if portfoliosError}
							<InlineRetry compact message="Couldn't load your portfolio entries." onRetry={loadPortfoliosOnce} />
						{:else}
							<!-- Search / Dropdown -->
							<div class="relative">
								<div class="flex items-center gap-2">
									<input type="text" bind:value={portfolioSearch} on:input={handlePortfolioSearch} on:focus={openPortfolioDropdown} placeholder={portfoliosLoading ? 'Loading portfolios...' : 'Search your portfolio entries...'} disabled={portfoliosLoading} aria-labelledby="{uid}-portfolio-label" class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none disabled:bg-gray-50 disabled:cursor-wait" />
									{#if portfoliosLoading}<Icon icon="mdi:loading" class="absolute right-3 top-2.5 h-4 w-4 animate-spin text-gray-400" aria-hidden="true" />{/if}
								</div>
								{#if showPortfolioDropdown && portfolioResults.length > 0}
									<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showPortfolioDropdown = false)} aria-label="Close portfolio results"></button>
									<div class="absolute left-0 z-20 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">
										{#each portfolioResults as p}
											<button type="button" on:click={() => selectPortfolio(p)} class="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50">
												{#if p.media?.[0]?.url}
													<img src={p.media[0].url} alt="" class="h-8 w-8 rounded-lg object-cover" />
												{:else}
													<div class="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100">
														<Icon icon="mdi:microphone-variant" class="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
													</div>
												{/if}
												<div class="min-w-0">
													<p class="truncate text-xs font-medium text-gray-900">{p.title}</p>
													<p class="truncate text-[10px] text-gray-400">{p.category || 'General'}{p.originalEventName ? ` · ${p.originalEventName}` : ''}{p.status === 'DRAFT' ? ' · Draft' : ''}</p>
												</div>
											</button>
										{/each}
									</div>
								{/if}
								{#if showPortfolioDropdown && portfolioResults.length === 0 && !portfoliosLoading && portfolioSearch.length > 0}
									<div class="absolute left-0 z-20 mt-1 w-full rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
										<p class="text-center text-[10px] text-gray-400">No matching portfolios found.</p>
									</div>
								{/if}
							</div>
							{#if allPortfoliosLoaded && allPortfolios.length === 0 && !portfoliosLoading}
								<p class="mt-1.5 text-[10px] text-gray-400">No portfolio entries found. <a href="/speaker/portfolio" class="text-purple-500 underline">Create one first</a>.</p>
							{/if}
						{/if}
					</div>

					<!-- 7. Proposal / Pitch -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="spk-proposal" class="mb-1.5 block text-xs font-medium text-gray-700">Your Pitch / Proposal <span class="text-gray-400">(Optional)</span></label>
						<div class="relative">
							<textarea id="spk-proposal" bind:value={proposalText} maxlength="500" rows="4" placeholder="Describe your expertise, what you'll speak about, and why you'd be a great fit..." class="w-full resize-none rounded-lg border border-gray-200 px-3 py-2.5 pr-14 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none"></textarea>
							<span class="pointer-events-none absolute right-3 bottom-2 text-[9px] text-gray-400">{proposalText.length}/500</span>
						</div>
					</div>
				</div>
			{:else if loading && !collab}
				<div class="animate-pulse space-y-4"><div class="h-44 w-full rounded-xl bg-gray-200"></div><div class="h-6 w-48 rounded bg-gray-200"></div><div class="h-32 w-full rounded-lg bg-gray-100"></div></div>
			{:else if !collab && loadError}
				<InlineRetry
					message="Couldn't load this request."
					detail="Check your connection and try again."
					onRetry={loadDetail}
				/>
			{:else if collab}
				<!-- View Mode -->
				{#if loadError}
					<InlineRetry
						compact
						class="mb-3"
						message="Showing saved details; the latest updates couldn't be loaded."
						onRetry={loadDetail}
					/>
				{/if}
				{#if resendMessage}
					<div role="status" class="mb-4 flex items-center gap-2 rounded-lg px-4 py-3 text-sm {resendMessage.includes('Failed') || resendMessage.includes('limit') ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}">
						{resendMessage}
					</div>
				{/if}

				<div class="mb-5 flex h-44 w-full items-center justify-center rounded-xl bg-gradient-to-br from-orange-100 to-pink-100 sm:h-52">
					<Icon icon="mdi:microphone-outline" class="h-20 w-20 text-orange-300" aria-hidden="true" />
				</div>

				<div class="mb-1 flex items-center gap-2">
					<span class="rounded bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-500">Speaker Request</span>
					<span class="rounded-full px-2 py-0.5 text-[10px] font-medium {getStatusClass(collab.status)}">{collab.status}</span>
				</div>
				<h2 id="{uid}-title" class="text-lg font-bold text-gray-900 leading-tight sm:text-xl">{collab.title || 'Speaker Collaboration Request'}</h2>

				<!-- Organizer & Event Info -->
				<div class="mt-6 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Organizer & Event Info</h3>
					<div class="space-y-3">
						<div class="flex items-center gap-3">
							<img src={collab.organizerProfilePicture || '/rondwell-attendee.png'} alt="" class="h-9 w-9 rounded-full object-cover" />
							<div>
								<div class="flex items-center gap-1.5">
									<span class="text-sm font-medium text-gray-900">{collab.organizerName || 'Organizer'}</span>
									<span class="rounded bg-green-100 px-1.5 py-0.5 text-[9px] font-medium text-green-600">Organizer</span>
								</div>
								<p class="text-xs text-gray-400">{collab.organizerEmail || ''}</p>
							</div>
						</div>
						<div class="grid grid-cols-2 gap-3">
							<div class="flex items-start gap-2">
								<Icon icon="mdi:calendar-star" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Event</p><p class="text-xs font-medium text-gray-800">{collab.eventName || '—'}</p></div>
							</div>
							<div class="flex items-start gap-2">
								<Icon icon="mdi:map-marker-outline" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Location</p><p class="text-xs font-medium text-gray-800">{collab.eventLocation || collab.venue || '—'}</p></div>
							</div>
						</div>
					</div>
				</div>

				<!-- Speaking Details -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Speaking Details</h3>
					<div class="space-y-3">
						{#if collab.category}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:shape-outline" class="mt-0.5 h-4 w-4 shrink-0 text-purple-500" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Category / Expertise</p><p class="text-xs font-medium text-gray-800">{collab.category}</p></div>
							</div>
						{/if}
						{#if collab.startDate}
							<div class="flex items-start gap-2">
								<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[9px] font-bold text-blue-600">
									{new Date(collab.startDate).toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}<br/>{new Date(collab.startDate).getDate()}
								</div>
								<div><p class="text-xs font-medium text-gray-800">{formatDateTime(collab.startDate)}</p></div>
							</div>
						{/if}
						{#if collab.proposal || collab.description}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:note-text-outline" class="mt-0.5 h-4 w-4 shrink-0 text-blue-500" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Your Pitch</p><p class="text-xs font-medium text-gray-800">{collab.proposal || collab.description}</p></div>
							</div>
						{/if}
					</div>
				</div>

				<!-- Attached Portfolios -->
				{#if collab.portfolios?.length > 0}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">
							<span class="flex items-center gap-1.5">
								<Icon icon="mdi:briefcase-outline" class="h-4 w-4 text-purple-500" aria-hidden="true" />
								Attached Portfolio ({collab.portfolios.length})
							</span>
						</h3>
						<div class="space-y-2">
							{#each collab.portfolios as p}
								<div class="flex items-center gap-2.5 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5">
									{#if p.mediaUrl}
										<img src={p.mediaUrl} alt="" class="h-10 w-10 rounded-lg object-cover shrink-0" />
									{:else}
										<div class="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-50 shrink-0">
											<Icon icon="mdi:microphone-variant" class="h-4 w-4 text-purple-400" aria-hidden="true" />
										</div>
									{/if}
									<div class="min-w-0">
										<p class="truncate text-xs font-medium text-gray-900">{p.title}</p>
										{#if p.category}
											<span class="rounded-full bg-blue-50 px-1.5 py-0.5 text-[9px] font-medium text-blue-600">{p.category}</span>
										{/if}
										{#if p.description}
											<p class="mt-0.5 truncate text-[10px] text-gray-400">{p.description}</p>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Status History -->
				{#if collab.statusHistory?.length > 0}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">Status History</h3>
						<div class="space-y-2">
							{#each collab.statusHistory as entry}
								<div class="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
									<span class="rounded px-2 py-0.5 text-[10px] font-medium {getStatusClass(entry.status)}">{entry.status}</span>
									<span class="text-[10px] text-gray-400">{formatDateShort(entry.changedAt)}</span>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Messages -->
				{#if collab.messages?.length > 0}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">Messages</h3>
						<div class="max-h-40 space-y-2 overflow-y-auto">
							{#each collab.messages as msg}
								<div class="rounded-lg bg-gray-50 p-2">
									<p class="text-xs font-medium text-gray-700">{msg.senderId}</p>
									<p class="text-xs text-gray-600">{msg.content}</p>
									<p class="mt-0.5 text-[9px] text-gray-400">{formatDateShort(msg.timestamp)}</p>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			{/if}
		</div>

		<!-- Footer -->
		<div class="flex items-center justify-between border-t border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<span class="text-[10px] text-gray-400 sm:text-xs">{collab?.createdAt ? `Sent ${formatDateShort(collab.createdAt)}` : mode === 'create' ? 'New speaker request' : ''}</span>
			{#if mode === 'create'}
				<button type="button" on:click={handleSendRequest} disabled={creating || !selectedOrganizer || !selectedEvent} class="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-black px-4 py-2 text-xs font-bold text-white hover:bg-gray-800 disabled:opacity-50">
					<Icon icon="mdi:send" class="h-3.5 w-3.5" aria-hidden="true" /> {creating ? 'Sending...' : 'Send Request'}
				</button>
			{:else if collab?.status === 'PENDING'}
				<div class="flex items-center gap-2">
					<button type="button" on:click={handleResendEmail} disabled={resendLoading} class="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-blue-200 px-4 py-2 text-xs font-bold text-blue-600 hover:bg-blue-50 disabled:opacity-50">
						<Icon icon="mdi:email-fast-outline" class="h-3.5 w-3.5" aria-hidden="true" /> {resendLoading ? 'Sending...' : 'Resend Email'}
					</button>
					<button type="button" on:click={handleWithdraw} disabled={!!actionLoading} class="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 px-4 py-2 text-xs font-bold text-red-500 hover:bg-red-50 disabled:opacity-50">
						<Icon icon="mdi:close-circle-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Withdraw
					</button>
				</div>
			{:else if mode === 'view' && collab && collab?.status !== 'CONFIRMED'}
				<button type="button" on:click={openDeleteConfirm} disabled={deleteLoading} class="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 px-4 py-2 text-xs font-bold text-red-500 hover:bg-red-50 disabled:opacity-50">
					<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Delete Request
				</button>
			{:else if mode === 'view' && collab?.status === 'CONFIRMED'}
				<span class="flex items-center gap-1.5 rounded-lg bg-green-100 px-4 py-2 text-xs font-bold text-green-700">
					<Icon icon="mdi:check" class="h-3.5 w-3.5" aria-hidden="true" /> Confirmed
				</span>
			{/if}
		</div>
	</div>
</div>

<!-- Delete confirmation, stacked above the drawer (use:modal: Escape closes this one first). -->
{#if showDeleteConfirm}
<div
	use:modal={{ onClose: cancelDelete, closeOnEscape: !deleteLoading, disabled: deleteLoading, initialFocus: '[data-confirm-cancel]' }}
	class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
	role="alertdialog"
	aria-modal="true"
	aria-labelledby="{uid}-delete-title"
	aria-describedby="{uid}-delete-message"
>
	<button
		type="button"
		data-modal-backdrop
		tabindex="-1"
		aria-label="Close dialog"
		class="fixed inset-0 cursor-default"
		disabled={deleteLoading}
		on:click={cancelDelete}
	></button>
	<div class="relative z-10 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
		<div class="mb-4 flex items-center justify-center">
			<div class="flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
				<Icon icon="mdi:trash-can-outline" class="h-6 w-6 text-red-600" aria-hidden="true" />
			</div>
		</div>
		<h3 id="{uid}-delete-title" class="mb-2 text-center text-base font-bold text-gray-900">Delete this request?</h3>
		<p id="{uid}-delete-message" class="mb-4 text-center text-xs text-gray-500">
			This will permanently delete this speaker collaboration request and remove you from the organizer's participant list for this event. This cannot be undone.
		</p>
		{#if deleteError}
			<p role="alert" class="mb-4 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-600">{deleteError}</p>
		{/if}
		<div class="flex gap-3">
			<button type="button" data-confirm-cancel on:click={cancelDelete} disabled={deleteLoading} class="min-h-[44px] flex-1 rounded-lg border border-gray-200 px-4 py-2.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
			<button type="button" on:click={handleDelete} disabled={deleteLoading} class="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
				{#if deleteLoading}<div class="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true"></div>{/if}
				{deleteLoading ? 'Deleting...' : 'Delete'}
			</button>
		</div>
	</div>
</div>
{/if}
{/if}

<style>
	.custom-scrollbar::-webkit-scrollbar { width: 4px; }
	.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
	.custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 9999px; }
</style>
