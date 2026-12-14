<script lang="ts">
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getCollaborations, type CollaborationFilters } from '$lib/services/vendor.services';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import AcceptedDetailModal from './AcceptedDetailModal.svelte';

	// FE-P1-01: render the budget through the canonical money helper so
	// non-NGN collaborations don't render with `₦`. Carries the inbound
	// `currency` if present, falls back to NGN for legacy rows.
	function formatBudget(c: any): string {
		const amount = Number(c?.budget ?? 0);
		if (!amount) return '—';
		const ccy = c?.currency || c?.budgetCurrency || 'NGN';
		return formatMoney(majorToKobo(amount, ccy), ccy);
	}

	let loading = true;
	let loadError = false;
	let collabs: any[] = [];
	let searchQuery = '';
	let statusFilter = 'ACCEPTED';
	let searchTimeout: ReturnType<typeof setTimeout>;
	let showStatusDropdown = false;
	let statusTrigger: HTMLButtonElement;
	let currentPage = 1;
	let totalPages = 1;
	const limit = 20;

	let showDetailModal = false;
	let selectedId = '';
	let selectedCollab: any = null;

	const statusOptions = [
		{ label: 'All Active', value: 'ACCEPTED' },
		{ label: 'Awaiting Payment', value: 'PAYMENT_PENDING' },
		{ label: 'Confirmed (Paid)', value: 'CONFIRMED' },
		{ label: 'Cancelled', value: 'CANCELLED' },
	];

	async function fetchCollabs() {
		loading = true;
		loadError = false;
		try {
			const filters: CollaborationFilters = { page: currentPage, limit, sortBy: 'createdAt', sortOrder: 'desc' };
			// Show ACCEPTED, PAYMENT_PENDING, and CONFIRMED collaborations
			if (statusFilter === 'ACCEPTED') {
				// Default view: show all active accepted collaborations (including those with invoices sent)
			} else if (statusFilter) {
				filters.status = statusFilter;
			}
			if (searchQuery) filters.search = searchQuery;

			// Fetch multiple statuses for the default "All Accepted" view
			if (!statusFilter || statusFilter === 'ACCEPTED') {
				// We need to fetch ACCEPTED + PAYMENT_PENDING + CONFIRMED
				// The backend supports array status filter, but let's fetch without status filter
				// and filter client-side, or make multiple calls
				delete filters.status;
			}

			const result = await getCollaborations(filters);
			let allCollabs = result?.collaborations || result?.data || [];
			if (!Array.isArray(allCollabs)) allCollabs = [];

			// Client-side filter: only show accepted/payment_pending/confirmed (not pending/declined/cancelled)
			if (!statusFilter || statusFilter === 'ACCEPTED') {
				collabs = allCollabs.filter((c: any) => ['ACCEPTED', 'PAYMENT_PENDING', 'CONFIRMED'].includes(c.status));
			} else {
				collabs = allCollabs;
			}

			const pg = result?.pagination;
			if (pg) totalPages = pg.totalPages || 1;
		} catch (e) {
			// Render a retry state, not "No accepted collaborations yet".
			collabs = [];
			loadError = true;
			reportNonFatal('vendor-collab:accepted-list', e);
		}
		finally { loading = false; }
	}

	onMount(() => { fetchCollabs(); });
	function handleSearch() { clearTimeout(searchTimeout); searchTimeout = setTimeout(() => { currentPage = 1; fetchCollabs(); }, 300); }
	function selectStatus(v: string) { statusFilter = v; showStatusDropdown = false; currentPage = 1; fetchCollabs(); }
	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && showStatusDropdown) {
			showStatusDropdown = false;
			statusTrigger?.focus();
		}
	}
	function goToPage(p: number) { if (p >= 1 && p <= totalPages) { currentPage = p; fetchCollabs(); } }
	function openDetail(c: any) { selectedId = c._id; selectedCollab = c; showDetailModal = true; }

	function formatDate(d: string) { return d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' }) : ''; }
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
			case 'CONFIRMED': return 'Paid';
			case 'CANCELLED': return 'Cancelled';
			default: return s;
		}
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

<div>
	<div class="mb-5">
		<h2 class="flex items-center gap-2 text-base font-bold text-gray-900 sm:text-lg">Accepted Collaborations <Icon icon="mdi:information-outline" class="h-4 w-4 text-gray-400" aria-hidden="true" /></h2>
		<p class="mt-0.5 text-xs text-gray-400 sm:text-sm">Manage your confirmed bookings and ongoing projects.</p>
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
				aria-controls="accepted-collabs-status-options"
				class="flex items-center gap-2 rounded-lg bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265]"
			>
				Status <Icon icon="mdi:chevron-down" class="h-3 w-3" aria-hidden="true" />
			</button>
			{#if showStatusDropdown}
				<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showStatusDropdown = false)} aria-label="Close status filter"></button>
				<div id="accepted-collabs-status-options" class="absolute right-0 z-20 mt-1 w-40 rounded-lg border bg-white p-1 shadow-lg">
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
			onRetry={fetchCollabs}
		/>
	{:else if collabs.length > 0}
		<div class="hidden rounded-lg bg-white sm:block">
			{#each collabs as c (c._id)}
				<div class="grid grid-cols-12 items-center gap-2 border-b px-4 py-3 text-sm last:border-b-0 hover:bg-gray-50">
					<div class="col-span-3 flex items-center gap-2 min-w-0">
						<img src={c.creatorId?.avatar || '/rondwell-attendee.png'} alt="" class="h-7 w-7 shrink-0 rounded-full object-cover" />
						<span class="truncate font-medium text-gray-900">{c.organizerName || c.creatorId?.username || 'Organizer'}</span>
					</div>
					<div class="col-span-2 truncate text-gray-600">{c.eventName || c.title || '—'}</div>
					<div class="col-span-2 truncate text-gray-400">{c.category || c.description?.slice(0, 20) || '—'}</div>
					<div class="col-span-1 text-xs font-medium text-green-600">{formatBudget(c)}</div>
					<div class="col-span-1 text-xs text-gray-400">{formatDate(c.startDate || c.createdAt)}</div>
					<div class="col-span-1 text-xs font-medium {getStatusClass(c.status)}">{getStatusLabel(c.status)}</div>
					<div class="col-span-2 flex items-center justify-end gap-1.5">
						<button type="button" on:click={() => openDetail(c)} class="rounded-md bg-[#EBECED] px-2.5 py-1 text-[10px] font-medium text-[#616265] hover:bg-gray-300">View Details</button>
					</div>
				</div>
			{/each}
		</div>
		<div class="space-y-2 sm:hidden">
			{#each collabs as c (c._id)}
				<button type="button" on:click={() => openDetail(c)} class="flex w-full items-center justify-between rounded-lg bg-white p-3 text-left">
					<div class="flex items-center gap-2.5 min-w-0">
						<img src={c.creatorId?.avatar || '/rondwell-attendee.png'} alt="" class="h-8 w-8 shrink-0 rounded-full object-cover" />
						<div class="min-w-0"><p class="truncate text-sm font-medium text-gray-900">{c.organizerName || c.creatorId?.username || 'Organizer'}</p><p class="truncate text-xs text-gray-400">{c.eventName || c.title || '—'}</p></div>
					</div>
					<div class="flex flex-col items-end gap-0.5 shrink-0">
						<span class="text-[10px] font-medium {getStatusClass(c.status)}">{getStatusLabel(c.status)}</span>
						<span class="text-[10px] text-green-600">{c.budget ? formatBudget(c) : ''}</span>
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
			<Icon icon="mdi:handshake-outline" class="mb-3 h-16 w-16 text-gray-200" aria-hidden="true" />
			<p class="text-sm font-medium text-gray-500">No accepted collaborations yet</p>
			<p class="mt-1 text-xs text-gray-400">Accepted collaborations will appear here.</p>
		</div>
	{/if}
</div>

<AcceptedDetailModal bind:open={showDetailModal} collaborationId={selectedId} initialData={selectedCollab} onStatusChanged={() => fetchCollabs()} />
