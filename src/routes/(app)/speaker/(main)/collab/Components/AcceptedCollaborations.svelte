<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getSpeakerCollaboration, getSpeakerCollaborations, sendSpeakerMessage, sendSpeakerQuote, updateSpeakerCollaborationStatus } from '$lib/services/speaker.services';
	import { downloadInvoice, downloadReceipt } from '$lib/services/invoice.services';
	import { toast } from '$lib/stores/toast.store';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	let loading = true;
	let loadError = false;
	let events: any[] = [];
	let searchQuery = '';
	let statusFilter = '';
	let searchTimeout: ReturnType<typeof setTimeout>;
	let showStatusDropdown = false;
	let statusTrigger: HTMLButtonElement;
	let currentPage = 1;
	let totalPages = 1;
	const limit = 20;

	// Detail modal state
	let showDetailModal = false;
	let selectedId = '';
	let selectedCollab: any = null;
	let detailLoading = false;
	let detailError = false;
	let messageText = '';
	let messageSending = false;
	let actionLoading = '';
	// Cancelling is irreversible (CANCELLED has no way back), so it is confirmed first.
	let showCancelConfirm = false;
	let cancelError = '';

	// Invoice form — the speaker bills the organizer (organizer pays the speaker).
	let showInvoiceForm = false;
	let invoiceAmount: number | string = '';
	let invoiceCurrency = 'NGN';
	let invoiceMessage = '';
	let invoiceSending = false;
	let invoiceError = '';
	let invoiceSuccess = false;

	async function handleSendInvoice() {
		const amount = Number(invoiceAmount);
		if (!amount || amount <= 0) { invoiceError = 'Enter a valid amount greater than 0'; return; }
		invoiceSending = true;
		invoiceError = '';
		try {
			await sendSpeakerQuote(selectedId, {
				quotedAmount: amount,
				quotedCurrency: invoiceCurrency || 'NGN',
				message: invoiceMessage || `Invoice for ${selectedCollab?.title || 'speaking engagement'} — ${selectedCollab?.eventName || 'event'}`,
			});
			showInvoiceForm = false;
			invoiceSuccess = true;
			setTimeout(() => { invoiceSuccess = false; }, 4000);
			fetchEvents();
			await loadDetail();
		} catch (e: any) { invoiceError = e?.message || 'Failed to send invoice'; }
		finally { invoiceSending = false; }
	}

	const statusOptions = [
		{ label: 'Accepted', value: 'ACCEPTED' },
		{ label: 'Awaiting Payment', value: 'PAYMENT_PENDING' },
		{ label: 'Confirmed (Paid)', value: 'CONFIRMED' },
	];

	async function fetchEvents() {
		loading = true;
		loadError = false;
		try {
			const filters: any = { page: currentPage, limit, sortBy: 'createdAt', sortOrder: 'desc', status: statusFilter || 'ACCEPTED' };
			if (searchQuery) filters.search = searchQuery;
			if (statusFilter) filters.status = statusFilter;
			const result = await getSpeakerCollaborations(filters);
			events = result?.collaborations || result?.data || [];
			if (!Array.isArray(events)) events = [];
			const pg = result?.pagination;
			if (pg) totalPages = pg.totalPages || 1;
		} catch (e) {
			// Render a retry state, not "No accepted collaborations yet".
			events = [];
			loadError = true;
			reportNonFatal('speaker-collab:accepted-list', e);
		}
		finally { loading = false; }
	}

	onMount(() => { fetchEvents(); });
	function handleSearch() { clearTimeout(searchTimeout); searchTimeout = setTimeout(() => { currentPage = 1; fetchEvents(); }, 300); }
	function selectStatus(v: string) { statusFilter = v; showStatusDropdown = false; currentPage = 1; fetchEvents(); statusTrigger?.focus(); }
	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && showStatusDropdown) {
			showStatusDropdown = false;
			statusTrigger?.focus();
		}
	}
	function goToPage(p: number) { if (p >= 1 && p <= totalPages) { currentPage = p; fetchEvents(); } }

	// Requests in flight keep the drawer open (Escape, backdrop and close button).
	$: busy = messageSending || invoiceSending || !!actionLoading;
	function closeDetail() { if (!busy) showDetailModal = false; }

	function openDetail(c: any) { selectedId = c._id; selectedCollab = c; showDetailModal = true; loadDetail(); }
	async function loadDetail() {
		detailLoading = true;
		detailError = false;
		try { selectedCollab = await getSpeakerCollaboration(selectedId); }
		catch (e) {
			// Keep showing the list-row data we already have, but say it may be stale.
			detailError = true;
			reportNonFatal('speaker-collab:accepted-detail', e, { collaborationId: selectedId });
		}
		finally { detailLoading = false; }
	}

	async function handleSendMessage() {
		if (!messageText.trim()) return;
		messageSending = true;
		try { await sendSpeakerMessage(selectedId, messageText.trim()); messageText = ''; await loadDetail(); }
		catch (e: any) {
			// Keep the typed message so the user can resend it.
			toast.error(e?.message || "Couldn't send your message. Please try again.");
		}
		finally { messageSending = false; }
	}

	function requestCancel() {
		cancelError = '';
		showCancelConfirm = true;
	}

	async function confirmCancel() {
		actionLoading = 'CANCELLED';
		cancelError = '';
		try {
			await updateSpeakerCollaborationStatus(selectedId, 'CANCELLED');
			showCancelConfirm = false;
			toast.success('Collaboration cancelled.');
			fetchEvents();
			showDetailModal = false;
		} catch (e: any) {
			// Keep the confirmation open so the user sees why and can retry.
			cancelError = e?.message || "Couldn't cancel this collaboration. Please try again.";
		}
		finally { actionLoading = ''; }
	}

	function formatDate(d: string) { return d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' }) : ''; }
	function formatDateLong(d: string) { return d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
	function formatDateTime(d: string) {
		if (!d) return '';
		const dt = new Date(d);
		return dt.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + ' · ' + dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}
	function getStatusClass(s: string) {
		switch (s) {
			case 'ACCEPTED': return 'text-[#3CBD2C]';
			case 'CONFIRMED': return 'text-[#3CBD2C]';
			case 'PAYMENT_PENDING': return 'text-[#EAAB26]';
			case 'CANCELLED': return 'text-[#E53935]';
			default: return 'text-[#616265]';
		}
	}
	function getStatusLabel(s: string) {
		switch (s) {
			case 'ACCEPTED': return 'Accepted';
			case 'PAYMENT_PENDING': return 'Awaiting Payment';
			case 'CONFIRMED': return 'Paid & Confirmed';
			case 'CANCELLED': return 'Cancelled';
			default: return s;
		}
	}
	function getStatusBadgeClass(s: string) {
		switch (s) {
			case 'ACCEPTED': case 'CONFIRMED': return 'bg-[#E3F4E1] text-[#3CBD2C]';
			case 'PAYMENT_PENDING': return 'bg-orange-100 text-orange-600';
			case 'CANCELLED': return 'bg-[#FDEAEA] text-[#E53935]';
			default: return 'bg-[#EBECED] text-[#616265]';
		}
	}
	function getTypeLabel(t: string) {
		switch (t) {
			case 'INVITATION': return 'Inbound';
			case 'SENT_REQUEST': return 'Sent';
			case 'APPLICATION': return 'Applied';
			default: return t;
		}
	}
	function getTypeBadgeClass(t: string) {
		switch (t) {
			case 'INVITATION': return 'bg-blue-50 text-blue-600';
			case 'SENT_REQUEST': return 'bg-orange-50 text-orange-600';
			default: return 'bg-gray-100 text-gray-600';
		}
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

<div>
	<div class="mb-5">
		<h2 class="flex items-center gap-2 text-base font-bold text-gray-900 sm:text-lg">Accepted Collaborations <Icon icon="mdi:information-outline" class="h-4 w-4 text-gray-400" aria-hidden="true" /></h2>
		<p class="mt-0.5 text-xs text-gray-400 sm:text-sm">All collaborations that have been accepted — both invitations you accepted and requests organizers approved.</p>
	</div>

	<div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<div class="relative w-full sm:max-w-sm">
			<img src="/search-favorite.svg" alt="" class="absolute left-3 top-2.5 h-4 w-4" />
			<input type="text" bind:value={searchQuery} on:input={handleSearch} placeholder="Search collaborations..." aria-label="Search accepted collaborations" class="h-10 w-full rounded-lg bg-white py-2 pl-10 pr-3 text-sm text-gray-600 placeholder:text-gray-400 focus:outline-none" />
		</div>
		<div class="relative">
			<button
				type="button"
				bind:this={statusTrigger}
				on:click={() => (showStatusDropdown = !showStatusDropdown)}
				aria-expanded={showStatusDropdown}
				aria-controls="speaker-accepted-status-options"
				class="flex items-center gap-2 rounded-lg bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265]"
			>
				Status <Icon icon="mdi:chevron-down" class="h-3 w-3" aria-hidden="true" />
			</button>
			{#if showStatusDropdown}
				<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showStatusDropdown = false)} aria-label="Close status filter"></button>
				<div id="speaker-accepted-status-options" class="absolute right-0 z-20 mt-1 w-40 rounded-lg border bg-white p-1 shadow-lg">
					{#each statusOptions as opt}
						<button type="button" aria-pressed={statusFilter === opt.value} on:click={() => selectStatus(opt.value)} class="flex w-full items-center rounded-md px-3 py-2 text-left text-xs hover:bg-gray-50 {statusFilter === opt.value ? 'bg-gray-50 font-medium' : ''}">{opt.label}</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	{#if loading}
		<div class="rounded-lg bg-white">
			{#each Array(5) as _}
				<div class="flex animate-pulse items-center gap-4 border-b px-4 py-3 last:border-b-0">
					<div class="h-8 w-8 rounded-full bg-gray-200"></div><div class="h-4 w-28 rounded bg-gray-200"></div><div class="h-4 w-36 rounded bg-gray-100"></div><div class="ml-auto h-4 w-16 rounded bg-gray-200"></div>
				</div>
			{/each}
		</div>
	{:else if loadError}
		<InlineRetry
			message="Couldn't load your accepted collaborations."
			detail="Nothing has changed on your side. Check your connection and try again."
			onRetry={fetchEvents}
		/>
	{:else if events.length > 0}
		<div class="hidden rounded-lg bg-white sm:block">
			{#each events as ev (ev._id)}
				<div class="grid grid-cols-12 items-center gap-2 border-b px-4 py-3 text-sm last:border-b-0 hover:bg-gray-50">
					<div class="col-span-3 flex items-center gap-2 min-w-0">
						<img src={ev.organizerProfilePicture || '/rondwell-attendee.png'} alt="" class="h-7 w-7 shrink-0 rounded-full object-cover" />
						<span class="truncate font-medium text-gray-900">{ev.organizerName || 'Organizer'}</span>
					</div>
					<div class="col-span-3 truncate text-gray-600">{ev.eventName || ev.title || '—'}</div>
					<div class="col-span-1"><span class="rounded px-1.5 py-0.5 text-[10px] font-medium {getTypeBadgeClass(ev.type)}">{getTypeLabel(ev.type)}</span></div>
					<div class="col-span-2 truncate text-gray-400">{ev.trackName || ev.category || '—'}</div>
					<div class="col-span-1 text-xs text-gray-400">{formatDate(ev.createdAt)}</div>
					<div class="col-span-2 flex items-center justify-end gap-2">
						<span class="text-xs font-medium {getStatusClass(ev.status)}">{getStatusLabel(ev.status)}</span>
						<button type="button" on:click={() => openDetail(ev)} class="rounded-md bg-[#EBECED] px-2.5 py-1 text-[10px] font-medium text-[#616265] hover:bg-gray-300">View</button>
					</div>
				</div>
			{/each}
		</div>
		<div class="space-y-2 sm:hidden">
			{#each events as ev (ev._id)}
				<button type="button" on:click={() => openDetail(ev)} class="flex w-full items-center justify-between rounded-lg bg-white p-3 text-left">
					<div class="flex items-center gap-2.5 min-w-0">
						<img src={ev.organizerProfilePicture || '/rondwell-attendee.png'} alt="" class="h-8 w-8 shrink-0 rounded-full object-cover" />
						<div class="min-w-0">
							<p class="truncate text-sm font-medium text-gray-900">{ev.organizerName || 'Organizer'}</p>
							<p class="truncate text-xs text-gray-400">{ev.eventName || ev.title || '—'}</p>
						</div>
					</div>
					<div class="flex flex-col items-end gap-0.5 shrink-0">
						<span class="rounded px-1.5 py-0.5 text-[10px] font-medium {getTypeBadgeClass(ev.type)}">{getTypeLabel(ev.type)}</span>
						<span class="text-[10px] font-medium {getStatusClass(ev.status)}">{getStatusLabel(ev.status)}</span>
						<span class="text-[10px] text-gray-400">{formatDate(ev.createdAt)}</span>
					</div>
				</button>
			{/each}
		</div>
		{#if totalPages > 1}
			<nav class="mt-4 flex items-center justify-center gap-2" aria-label="Accepted collaborations pages">
				<button type="button" on:click={() => goToPage(currentPage - 1)} disabled={currentPage === 1} class="rounded-md px-3 py-1 text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-40">Previous</button>
				{#each Array(Math.min(totalPages, 5)) as _, i}
					{@const pg = totalPages <= 5 ? i + 1 : Math.max(1, Math.min(currentPage - 2, totalPages - 4)) + i}
					<button type="button" on:click={() => goToPage(pg)} aria-label="Page {pg}" aria-current={currentPage === pg ? 'page' : undefined} class="h-8 w-8 rounded-md text-sm {currentPage === pg ? 'bg-[#7C3AED] text-white' : 'text-gray-500 hover:bg-gray-100'}">{pg}</button>
				{/each}
				<button type="button" on:click={() => goToPage(currentPage + 1)} disabled={currentPage === totalPages} class="rounded-md px-3 py-1 text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-40">Next</button>
			</nav>
		{/if}
	{:else}
		<div class="flex flex-col items-center justify-center rounded-2xl border border-gray-100 bg-white py-16 text-center">
			<Icon icon="mdi:check-decagram-outline" class="mb-3 h-16 w-16 text-gray-200" aria-hidden="true" />
			<p class="text-sm font-medium text-gray-500">No accepted collaborations yet</p>
			<p class="mt-1 text-xs text-gray-400">Collaborations you've accepted or that organizers have approved will appear here.</p>
		</div>
	{/if}
</div>

<!-- Accepted Detail Side Modal -->
{#if showDetailModal}
<div
	use:modal={{ onClose: closeDetail, closeOnEscape: !busy, disabled: busy }}
	class="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5 lg:justify-end lg:p-0 lg:pr-10"
	role="dialog"
	aria-modal="true"
	aria-labelledby={selectedCollab ? 'speaker-accepted-detail-title' : undefined}
	aria-label={selectedCollab ? undefined : 'Accepted collaboration details'}
>
	<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={busy} on:click={closeDetail}></button>
	<div class="relative z-10 flex h-full w-full max-w-xl flex-col rounded-xl bg-[#F4F5F6] shadow-xl lg:max-w-lg lg:rounded-none">

		<!-- Header -->
		<div class="flex items-center justify-between border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<button type="button" aria-label="Close" disabled={busy} class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center disabled:opacity-50" on:click={closeDetail}><Icon icon="mdi:chevron-double-right" class="text-lg text-gray-500" aria-hidden="true" /></button>
		</div>

		<!-- Content -->
		<div class="custom-scrollbar flex-1 overflow-y-auto px-4 pt-4 pb-6 sm:px-6 sm:pt-5">
			{#if detailLoading && !selectedCollab}
				<div class="animate-pulse space-y-4"><div class="h-44 w-full rounded-xl bg-gray-200"></div><div class="h-6 w-48 rounded bg-gray-200"></div><div class="h-32 w-full rounded-lg bg-gray-100"></div></div>
			{:else if detailError && !selectedCollab}
				<InlineRetry
					message="Couldn't load this collaboration."
					detail="Check your connection and try again."
					onRetry={loadDetail}
				/>
			{:else if selectedCollab}
				{#if detailError}
					<InlineRetry
						compact
						class="mb-3"
						message="Showing saved details; the latest invoice and payment details couldn't be loaded."
						onRetry={loadDetail}
					/>
				{/if}

				<!-- Hero -->
				<div class="mb-5 flex h-44 w-full items-center justify-center rounded-xl bg-gradient-to-br from-green-100 to-teal-100 sm:h-52">
					<Icon icon="mdi:check-decagram" class="h-20 w-20 text-green-300" aria-hidden="true" />
				</div>

				<div class="mb-1 flex items-center gap-2">
					<span class="rounded bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-500">Speaking Engagement</span>
					<span class="rounded-full px-2 py-0.5 text-[10px] font-medium {getStatusBadgeClass(selectedCollab.status)}">{getStatusLabel(selectedCollab.status)}</span>
				</div>
				<h2 id="speaker-accepted-detail-title" class="text-lg font-bold text-gray-900 leading-tight sm:text-xl">{selectedCollab.title || selectedCollab.eventName || 'Collaboration'}</h2>

				<!-- Status & Event Info -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Organizer & Event Info</h3>
					<div class="space-y-3">
						<div class="flex items-center gap-3">
							<img src={selectedCollab.organizerProfilePicture || '/rondwell-attendee.png'} alt="" class="h-9 w-9 rounded-full object-cover" />
							<div>
								<div class="flex items-center gap-1.5">
									<span class="text-sm font-medium text-gray-900">{selectedCollab.organizerName || 'Organizer'}</span>
									<span class="rounded bg-green-100 px-1.5 py-0.5 text-[9px] font-medium text-green-600">Organizer</span>
								</div>
								<p class="text-xs text-gray-400">{selectedCollab.organizerEmail || ''}</p>
							</div>
						</div>
						<div class="grid grid-cols-2 gap-3">
							<div class="flex items-start gap-2">
								<Icon icon="mdi:calendar-star" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Event</p><p class="text-xs font-medium text-gray-800">{selectedCollab.eventName || '—'}</p></div>
							</div>
							<div class="flex items-start gap-2">
								<Icon icon="mdi:map-marker-outline" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
								<div><p class="text-[10px] text-gray-400">Location</p><p class="text-xs font-medium text-gray-800">{selectedCollab.eventLocation || selectedCollab.venue || '—'}</p></div>
							</div>
						</div>
						{#if selectedCollab.startDate}
							<div class="flex items-start gap-2">
								<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[9px] font-bold text-blue-600">
									{new Date(selectedCollab.startDate).toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}<br/>{new Date(selectedCollab.startDate).getDate()}
								</div>
								<p class="text-xs font-medium text-gray-800">{formatDateTime(selectedCollab.startDate)}</p>
							</div>
						{/if}
					</div>
				</div>

				<!-- Attached Portfolios -->
				{#if selectedCollab.portfolios?.length > 0}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">
							<span class="flex items-center gap-1.5">
								<Icon icon="mdi:briefcase-outline" class="h-4 w-4 text-purple-500" aria-hidden="true" />
								Speaker Portfolio ({selectedCollab.portfolios.length})
							</span>
						</h3>
						<div class="space-y-2">
							{#each selectedCollab.portfolios as p}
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
									</div>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Quote / Payment Info -->
				{#if selectedCollab.quote?.invoiceNumber}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">Payment Details</h3>
						<div class="space-y-2">
							<div class="flex items-center justify-between">
								<span class="text-xs text-gray-400">Invoice #</span>
								<span class="text-xs font-medium text-gray-800">{selectedCollab.quote.invoiceNumber}</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-xs text-gray-400">Amount</span>
								<span class="text-sm font-bold text-gray-900">{formatMoney(majorToKobo(Number(selectedCollab.quote.quotedAmount), selectedCollab.quote.quotedCurrency || 'NGN'), selectedCollab.quote.quotedCurrency || 'NGN')}</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-xs text-gray-400">Payment Status</span>
								<span class="rounded px-2 py-0.5 text-[10px] font-medium {selectedCollab.quote.quoteStatus === 'PAID' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-600'}">{selectedCollab.quote.quoteStatus === 'PAID' ? 'Paid' : 'Awaiting Payment'}</span>
							</div>
						</div>
						<div class="mt-3 flex flex-wrap gap-2">
							<button type="button" on:click={() => downloadInvoice(selectedId, selectedCollab.quote.invoiceNumber)} class="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1.5 text-[10px] font-medium text-gray-700 hover:bg-gray-50">
								<Icon icon="mdi:download-outline" class="h-3 w-3" aria-hidden="true" /> Download Invoice
							</button>
							{#if selectedCollab.quote.quoteStatus === 'PAID' && selectedCollab.quote.paymentReference}
								<button type="button" on:click={() => downloadReceipt(String(selectedCollab.quote.paymentReference))} class="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1.5 text-[10px] font-medium text-green-700 hover:bg-green-50">
									<Icon icon="mdi:receipt-text-check-outline" class="h-3 w-3" aria-hidden="true" /> Download Receipt
								</button>
							{/if}
						</div>
					</div>
				{/if}

				<!-- Invoice / Billing (speaker bills the organizer) -->
				{#if !selectedCollab.quote?.invoiceNumber && selectedCollab.status === 'ACCEPTED'}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						{#if invoiceSuccess}
							<div role="status" class="mb-3 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-700">Invoice sent! The organizer will receive an email with payment details.</div>
						{/if}
						{#if !showInvoiceForm}
							<div class="flex items-center justify-between gap-3">
								<div>
									<h3 class="text-sm font-bold text-gray-900">Billing</h3>
									<p class="text-xs text-gray-400">Send an invoice to the organizer for this engagement.</p>
								</div>
								<button type="button" on:click={() => { showInvoiceForm = true; invoiceError = ''; }} class="flex shrink-0 items-center gap-1.5 rounded-lg bg-black px-3 py-2 text-xs font-bold text-white hover:bg-gray-800">
									<Icon icon="mdi:receipt-text-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Issue Invoice
								</button>
							</div>
						{:else}
							<h3 class="mb-3 text-sm font-bold text-gray-900">Issue Invoice</h3>
							{#if invoiceError}<p role="alert" class="mb-2 text-xs text-red-500">{invoiceError}</p>{/if}
							<div class="space-y-3">
								<div class="flex gap-2">
									<div class="w-28">
										<label for="spk-inv-ccy" class="mb-1 block text-[10px] font-medium text-gray-500">Currency</label>
										<select id="spk-inv-ccy" bind:value={invoiceCurrency} class="w-full rounded-md border border-gray-200 px-2 py-2 text-xs focus:outline-none">
											<option value="NGN">NGN ₦</option>
											<option value="USD">USD $</option>
											<option value="GBP">GBP £</option>
										</select>
									</div>
									<div class="flex-1">
										<label for="spk-inv-amt" class="mb-1 block text-[10px] font-medium text-gray-500">Amount <span class="text-[#DB3EC6]">*</span></label>
										<input id="spk-inv-amt" type="number" min="0" step="0.01" bind:value={invoiceAmount} placeholder="0.00" class="w-full rounded-md border border-gray-200 px-3 py-2 text-sm font-semibold focus:outline-none" />
									</div>
								</div>
								<div>
									<label for="spk-inv-msg" class="mb-1 block text-[10px] font-medium text-gray-500">Message <span class="text-gray-400">(Optional)</span></label>
									<textarea id="spk-inv-msg" bind:value={invoiceMessage} rows="2" maxlength="500" placeholder="Add a note for the organizer..." class="w-full resize-none rounded-md border border-gray-200 px-3 py-2 text-xs focus:outline-none"></textarea>
								</div>
								<div class="flex gap-2">
									<button type="button" on:click={() => { showInvoiceForm = false; invoiceError = ''; }} disabled={invoiceSending} class="flex-1 rounded-lg border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
									<button type="button" on:click={handleSendInvoice} disabled={invoiceSending} class="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#131517] px-4 py-2 text-xs font-bold text-white hover:bg-gray-800 disabled:opacity-50">
										{#if invoiceSending}<div class="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true"></div> Sending...{:else}<Icon icon="mdi:send" class="h-3 w-3" aria-hidden="true" /> Send Invoice{/if}
									</button>
								</div>
							</div>
						{/if}
					</div>
				{/if}

				<!-- Conversation -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Direct Message Organizer</h3>
					{#if selectedCollab.messages?.length > 0}
						<div class="mb-3 max-h-40 space-y-2 overflow-y-auto">
							{#each selectedCollab.messages as msg}
								<div class="rounded-lg bg-gray-50 p-2">
									<p class="text-xs font-medium text-gray-700">{msg.senderId}</p>
									<p class="text-xs text-gray-600">{msg.content}</p>
									<p class="mt-0.5 text-[9px] text-gray-400">{formatDateLong(msg.timestamp)}</p>
								</div>
							{/each}
						</div>
					{/if}
					<div>
						<label for="acc-msg" class="mb-1 block text-xs font-medium text-gray-700">Message <span class="text-gray-400">(Optional)</span></label>
						<div class="relative">
							<textarea id="acc-msg" bind:value={messageText} maxlength="200" rows="2" placeholder="Send a message to the organizer..." class="w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 pr-14 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none"></textarea>
							<span class="pointer-events-none absolute right-3 bottom-2 text-[9px] text-gray-400">{messageText.length}/200</span>
						</div>
						{#if messageText.trim()}
							<button type="button" on:click={handleSendMessage} disabled={messageSending} class="mt-2 rounded-lg bg-black px-4 py-1.5 text-xs font-bold text-white hover:bg-gray-800 disabled:opacity-50">
								{messageSending ? 'Sending...' : 'Send Message'}
							</button>
						{/if}
					</div>
				</div>
			{/if}
		</div>

		<!-- Footer -->
		<div class="flex items-center justify-between border-t border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<span class="text-[10px] text-gray-400 sm:text-xs">{selectedCollab?.updatedAt ? `Updated ${formatDateLong(selectedCollab.updatedAt)}` : ''}</span>
			<div class="flex items-center gap-2">
				{#if selectedCollab && selectedCollab.status !== 'CANCELLED' && selectedCollab.status !== 'CONFIRMED'}
					<button type="button" on:click={requestCancel} disabled={!!actionLoading} aria-label="Cancel collaboration" class="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
						<Icon icon="mdi:close" class="h-3.5 w-3.5" aria-hidden="true" /> Cancel
					</button>
				{/if}
				{#if selectedCollab?.status === 'CONFIRMED'}
					<span class="flex items-center gap-1.5 rounded-lg bg-green-100 px-4 py-2 text-xs font-bold text-green-700">
						<Icon icon="mdi:check" class="h-3.5 w-3.5" aria-hidden="true" /> Confirmed
					</span>
				{:else if selectedCollab?.status === 'PAYMENT_PENDING'}
					<span class="flex items-center gap-1.5 rounded-lg bg-orange-100 px-4 py-2 text-xs font-medium text-orange-700">
						<Icon icon="mdi:clock-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Awaiting Payment
					</span>
				{/if}
			</div>
		</div>
	</div>
</div>
{/if}

<!-- Status goes to CANCELLED, which has no transitions out; for organizer
     invitations the event's participant list is also updated to "declined". -->
<ConfirmModal
	open={showCancelConfirm}
	title="Cancel this collaboration?"
	message={selectedCollab?.title || selectedCollab?.eventName
		? `“${selectedCollab.title || selectedCollab.eventName}” will be marked as cancelled. This can't be undone.`
		: "This collaboration will be marked as cancelled. This can't be undone."}
	detail={selectedCollab?.type === 'INVITATION' && selectedCollab?.eventId ? "The organizer's event will list you as declined." : ''}
	confirmLabel="Cancel collaboration"
	cancelLabel="Keep it"
	danger
	busy={actionLoading === 'CANCELLED'}
	errorMessage={cancelError}
	onConfirm={confirmCancel}
	onCancel={() => { showCancelConfirm = false; cancelError = ''; }}
/>

<style>
	.custom-scrollbar::-webkit-scrollbar { width: 4px; }
	.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
	.custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 9999px; }
</style>
