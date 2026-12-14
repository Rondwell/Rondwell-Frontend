<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { deleteExhibitorCollaboration, discoverEvents, getExhibitorCollaboration, getMyBooths, resendExhibitorCollaborationEmail, sendExhibitorCollaborationRequest, withdrawExhibitorCollaboration } from '$lib/services/exhibitor.services';
	import { searchProfiles } from '$lib/services/profile.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';

	export let open = false;
	export let collaborationId = '';
	export let initialData: any = null;
	export let mode: 'view' | 'create' = 'view';
	export let exhibitorName = '';
	export let exhibitorProfilePictureUrl = '';
	export let onStatusChanged: () => void = () => {};

	const uid = `exhibitor-sent-request-${++instanceCount}`;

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

	// ─── Booth / Stand Selection ──────────────────────────────────────────
	let booths: any[] = [];
	let selectedBooth: any = null;
	let showBoothDropdown = false;
	let boothsLoading = false;
	let boothsError = false;

	// ─── Proposal & Category ──────────────────────────────────────────────
	let proposalText = '';
	let categoryText = '';
	let titleText = '';
	let creating = false;

	// While a request is in flight the drawer can't be dismissed.
	$: busy = !!actionLoading || creating || deleteLoading;

	$: if (open && collaborationId && mode === 'view') loadDetail();
	$: if (open && mode === 'create') { loading = false; collab = null; loadBooths(); }
	$: if (!open) { resetForm(); showDeleteConfirm = false; deleteError = ''; resendMessage = ''; }

	function close() {
		if (busy) return;
		open = false;
	}

	async function loadDetail() {
		collab = initialData; loading = true; loadError = false;
		try {
			collab = await getExhibitorCollaboration(collaborationId);
		} catch (e) {
			// Keep showing the list-row data we already have, but say it may be stale.
			loadError = true;
			reportNonFatal('exhibitor-collab:sent-detail', e, { collaborationId });
		} finally {
			loading = false;
		}
	}

	async function loadBooths() {
		if (booths.length > 0) return;
		boothsLoading = true;
		boothsError = false;
		try {
			const result = await getMyBooths({ limit: 50 });
			booths = result?.data || result?.booths || [];
			if (!Array.isArray(booths)) booths = [];
		} catch (e) {
			// Don't claim "No booths available" when the list simply failed to load.
			booths = [];
			boothsError = true;
			reportNonFatal('exhibitor-collab:request-booths', e);
		} finally {
			boothsLoading = false;
		}
	}

	function selectBooth(booth: any) {
		selectedBooth = booth;
		showBoothDropdown = false;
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
				reportNonFatal('exhibitor-collab:organizer-search', e);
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
				reportNonFatal('exhibitor-collab:event-search', e);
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
		if (showOrganizerDropdown || showEventDropdown || showBoothDropdown) {
			e.preventDefault();
			showOrganizerDropdown = false;
			showEventDropdown = false;
			showBoothDropdown = false;
		}
	}

	// ─── Actions ──────────────────────────────────────────────────────────
	async function handleWithdraw() {
		actionLoading = 'withdraw';
		try {
			await withdrawExhibitorCollaboration(collaborationId);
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
		resendLoading = true;
		resendMessage = '';
		try {
			const result = await resendExhibitorCollaborationEmail(collaborationId);
			resendMessage = result.message || 'Email resent!';
			setTimeout(() => (resendMessage = ''), 4000);
		} catch (e: any) {
			resendMessage = e.message || 'Failed to resend';
			setTimeout(() => (resendMessage = ''), 4000);
		} finally {
			resendLoading = false;
		}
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
			await deleteExhibitorCollaboration(collaborationId);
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
			await sendExhibitorCollaborationRequest({
				organizerId: selectedOrganizer._id || selectedOrganizer.userId,
				organizerName: selectedOrganizer.name || selectedOrganizer.username || '',
				organizerEmail: selectedOrganizer.email || '',
				eventId: selectedEvent._id || selectedEvent.id,
				eventName: selectedEvent.title || selectedEvent.name || '',
				title: titleText || selectedEvent.title || 'Exhibition Request',
				proposal: proposalText,
				category: categoryText || undefined,
				boothId: selectedBooth?._id || undefined,
				boothName: selectedBooth?.name || selectedBooth?.title || undefined,
				exhibitorBusinessName: exhibitorName || '',
				exhibitorProfilePictureUrl: exhibitorProfilePictureUrl || '',
			});
			onStatusChanged();
			toast.success('Exhibition request sent.');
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
		selectedBooth = null; showBoothDropdown = false;
		proposalText = ''; categoryText = ''; titleText = '';
	}

	function formatDateShort(d: string) { return d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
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
	aria-label={mode === 'create' || collab ? undefined : 'Exhibition request details'}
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
					<Icon icon="mdi:store-plus-outline" class="h-14 w-14 text-orange-300" aria-hidden="true" />
				</div>
				<div class="mb-1"><span class="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-500">New Request</span></div>
				<h2 id="{uid}-title" class="mb-5 text-lg font-bold text-gray-900 sm:text-xl">Send Exhibition Request</h2>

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

					<!-- 3. Title -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="req-title" class="mb-1.5 block text-xs font-medium text-gray-700">Request Title <span class="text-gray-400">(Optional)</span></label>
						<input id="req-title" type="text" bind:value={titleText} placeholder="e.g. Exhibition at Tech Summit 2025" class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none" />
					</div>

					<!-- 4. Booth Category Preference -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="req-cat" class="mb-1.5 block text-xs font-medium text-gray-700">Booth Package Preference <span class="text-gray-400">(Optional)</span></label>
						<input id="req-cat" type="text" bind:value={categoryText} placeholder="e.g. Premium Booth, Standard Booth" class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none" />
					</div>

					<!-- 5. Select Booth / Stand -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<p id="{uid}-booth-label" class="mb-1.5 block text-xs font-medium text-gray-700">
							<span class="flex items-center gap-1.5">
								<Icon icon="mdi:store-marker-outline" class="h-4 w-4 text-purple-500" aria-hidden="true" />
								Select Your Booth / Stand <span class="text-gray-400">(Optional)</span>
							</span>
						</p>
						<p class="mb-2.5 text-[10px] text-gray-400">Choose a booth from your inventory to showcase at this event.</p>
						{#if selectedBooth}
							<div class="flex items-center justify-between rounded-lg border border-purple-200 bg-purple-50 px-3 py-2.5">
								<div class="flex items-center gap-2.5">
									{#if selectedBooth.media?.[0]?.url || selectedBooth.coverImage}
										<img src={selectedBooth.media?.[0]?.url || selectedBooth.coverImage} alt="" class="h-9 w-9 rounded-lg object-cover" />
									{:else}
										<div class="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-100">
											<Icon icon="mdi:store-outline" class="h-4 w-4 text-purple-500" aria-hidden="true" />
										</div>
									{/if}
									<div>
										<p class="text-xs font-medium text-gray-900">{selectedBooth.name || selectedBooth.title || 'Booth'}</p>
										<p class="text-[10px] text-gray-400">{selectedBooth.description?.slice(0, 40) || selectedBooth.status || ''}{selectedBooth.description?.length > 40 ? '...' : ''}</p>
									</div>
								</div>
								<button type="button" aria-label="Clear selected booth" on:click={() => { selectedBooth = null; }} class="text-gray-400 hover:text-red-500">
									<Icon icon="mdi:close" class="h-4 w-4" aria-hidden="true" />
								</button>
							</div>
						{:else if boothsError}
							<InlineRetry compact message="Couldn't load your booths." onRetry={loadBooths} />
						{:else}
							<div class="relative">
								<button
									type="button"
									on:click={() => (showBoothDropdown = !showBoothDropdown)}
									aria-labelledby="{uid}-booth-label {uid}-booth-trigger-text"
									aria-expanded={showBoothDropdown && booths.length > 0}
									class="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left text-xs text-gray-900 hover:border-gray-300 focus:border-gray-400 focus:outline-none"
								>
									<span id="{uid}-booth-trigger-text" class="text-gray-400">{boothsLoading ? 'Loading booths...' : booths.length > 0 ? 'Select a booth or stand...' : 'No booths available — create one first'}</span>
									<Icon icon="mdi:chevron-down" class="h-4 w-4 text-gray-400" aria-hidden="true" />
								</button>
								{#if showBoothDropdown && booths.length > 0}
									<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showBoothDropdown = false)} aria-label="Close booth list"></button>
									<div class="absolute left-0 z-20 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">
										{#each booths as booth}
											<button type="button" on:click={() => selectBooth(booth)} class="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50">
												{#if booth.media?.[0]?.url || booth.coverImage}
													<img src={booth.media?.[0]?.url || booth.coverImage} alt="" class="h-8 w-8 rounded-lg object-cover" />
												{:else}
													<div class="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100">
														<Icon icon="mdi:store-outline" class="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
													</div>
												{/if}
												<div class="min-w-0">
													<p class="truncate text-xs font-medium text-gray-900">{booth.name || booth.title || 'Booth'}</p>
													<p class="truncate text-[10px] text-gray-400">{booth.description?.slice(0, 50) || booth.status || ''}</p>
												</div>
											</button>
										{/each}
									</div>
								{/if}
							</div>
						{/if}
					</div>

					<!-- 6. Proposal / Pitch -->
					<div class="rounded-xl border border-gray-200 bg-white p-4">
						<label for="req-proposal" class="mb-1.5 block text-xs font-medium text-gray-700">Your Pitch / Proposal <span class="text-gray-400">(Optional)</span></label>
						<div class="relative">
							<textarea id="req-proposal" bind:value={proposalText} maxlength="500" rows="4" placeholder="Describe what you'll showcase, why you'd be a great fit for this event..." class="w-full resize-none rounded-lg border border-gray-200 px-3 py-2.5 pr-14 text-xs text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none"></textarea>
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
				<div class="mb-5 flex h-44 w-full items-center justify-center rounded-xl bg-gradient-to-br from-orange-100 to-pink-100 sm:h-52">
					<Icon icon="mdi:store-outline" class="h-20 w-20 text-orange-300" aria-hidden="true" />
				</div>

				<div class="mb-1 flex items-center gap-2">
					<span class="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-500">Exhibition Request</span>
					<span class="rounded-full px-2 py-0.5 text-[10px] font-medium {getStatusClass(collab.status)}">{collab.status}</span>
				</div>
				<h2 id="{uid}-title" class="text-lg font-bold text-gray-900 leading-tight sm:text-xl">{collab.title || 'Exhibition Request'}</h2>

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
								<div><p class="text-[10px] text-gray-400">Location</p><p class="text-xs font-medium text-gray-800">{collab.eventLocation || '—'}</p></div>
							</div>
						</div>
					</div>
				</div>

				<!-- Exhibition Details -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Exhibition Details</h3>
					<div class="space-y-3">
						{#if collab.category}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:package-variant-closed" class="mt-0.5 h-4 w-4 shrink-0 text-purple-500" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Booth Package Preference</p><p class="text-xs font-medium text-gray-800">{collab.category}</p></div>
							</div>
						{/if}
						{#if collab.boothId || collab.boothName}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:store-marker-outline" class="mt-0.5 h-4 w-4 shrink-0 text-purple-500" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Selected Booth / Stand</p><p class="text-xs font-medium text-gray-800">{collab.boothName || collab.boothId || '—'}</p></div>
							</div>
						{/if}
						{#if collab.proposal}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:note-text-outline" class="mt-0.5 h-4 w-4 shrink-0 text-blue-500" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Your Pitch</p><p class="text-xs font-medium text-gray-800">{collab.proposal}</p></div>
							</div>
						{/if}
					</div>
				</div>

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
			<span class="text-[10px] text-gray-400 sm:text-xs">{collab?.createdAt ? `Sent ${formatDateShort(collab.createdAt)}` : mode === 'create' ? 'New exhibition request' : ''}</span>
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
			{#if resendMessage}
				<span role="status" class="text-xs font-medium {resendMessage.includes('Failed') || resendMessage.includes('limit') ? 'text-red-500' : 'text-green-600'}">{resendMessage}</span>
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
			This will permanently delete this exhibition request and remove your application from the organizer's participant list. This cannot be undone.
		</p>
		{#if collab && ['ACCEPTED', 'PAYMENT_PENDING', 'REVIEWING'].includes(collab?.status)}
			<div class="mb-4 flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2.5">
				<Icon icon="mdi:alert" class="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
				<p class="text-[11px] font-medium text-red-700">
					This collaboration is currently <strong>{collab.status === 'PAYMENT_PENDING' ? 'awaiting payment' : collab.status === 'ACCEPTED' ? 'accepted' : 'under review'}</strong>. Deleting it will cancel the process.
				</p>
			</div>
		{/if}
		{#if deleteError}
			<p role="alert" class="mb-4 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-600">{deleteError}</p>
		{/if}
		<div class="flex gap-3">
			<button type="button" data-confirm-cancel on:click={cancelDelete} disabled={deleteLoading} class="min-h-[44px] flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">
				Cancel
			</button>
			<button type="button" on:click={handleDelete} disabled={deleteLoading} class="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
				{#if deleteLoading}
					<div class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true"></div>
					Deleting...
				{:else}
					<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" aria-hidden="true" />
					Delete
				{/if}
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
