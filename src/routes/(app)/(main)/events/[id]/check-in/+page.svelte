<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import {
		getEventAttendeesPaginated,
		getEventDays,
		getTicketTypes
	} from '$lib/services/event.services';
	import { getEventCache } from '$lib/stores/eventCache.store';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { clickOutside } from '$lib/utils/constant';
	import { downloadCsv, exportFilename, toCsv, type CsvColumn } from '$lib/utils/csv';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import CheckedInAttendeeModal from './components/CheckedInAttendeeModal.svelte';
	import ScanAttendeeModal from './components/ScanAttendeeModal.svelte';

	$: eventId = $page.params.id ?? '';

	$: ({ event: eventStore, loading: eventLoading } = getEventCache(eventId));
	$: rawEvent = $eventStore;
	$: isMultiDay = rawEvent?.isMultiDay || false;

	let searchQuery = '';
	let searchTimeout: ReturnType<typeof setTimeout>;
	let showModal = false;
	let showScanModal = false;
	let selectedAttendeeId = '';
	let selectedAttendeeData: any = null;

	let checkedInAttendees: any[] = [];
	let loading = true;
	let totalCheckedIn = 0;
	let totalRegisteredCount = 0;
	let currentPage = 1;
	let totalPages = 1;

	let exporting = false;
	let exportError = '';

	// Filter/sort
	let ticketFilter = '';
	let sortBy = 'updatedAt';
	let sortOrder: 'desc' | 'asc' = 'desc';
	let showTicketDropdown = false;
	let showSortDropdown = false;

	// Ticket types for filter
	let ticketTypes: any[] = [];

	// Multi-day support
	let eventDays: any[] = [];
	let selectedDayId = '';
	let showDayDropdown = false;

	const sortOptions = [
		{ label: 'Check-in Time', value: 'updatedAt' },
		{ label: 'Name', value: 'firstName' },
		{ label: 'Email', value: 'email' }
	];

	onMount(() => {
		fetchCheckedIn();
		loadRegisteredTotal();
		loadTicketTypes();
		getEventDays(eventId)
			.then((days) => {
				eventDays = days || [];
			})
			.catch(() => {
				eventDays = [];
			});
	});

	async function loadRegisteredTotal() {
		try {
			const res = await getEventAttendeesPaginated(eventId, { page: 1, limit: 1 });
			totalRegisteredCount = res.total ?? 0;
		} catch {
			totalRegisteredCount = 0;
		}
	}

	async function fetchCheckedIn() {
		loading = true;
		try {
			const result = await getEventAttendeesPaginated(eventId, {
				page: currentPage,
				limit: 20,
				search: searchQuery || undefined,
				attendeeStatus: 'CHECKED_IN',
				ticketTypeId: ticketFilter || undefined,
				sortBy,
				sortOrder
			});
			checkedInAttendees = result.attendees ?? [];
			totalCheckedIn = result.total ?? 0;
			totalPages = result.totalPages ?? 1;
		} catch {
			checkedInAttendees = [];
			totalCheckedIn = 0;
		} finally {
			loading = false;
		}
	}

	async function loadTicketTypes() {
		try {
			ticketTypes = await getTicketTypes(eventId);
		} catch {
			ticketTypes = [];
		}
	}

	// Client-side multi-day filter refinement when a specific day is chosen
	$: displayedAttendees = selectedDayId
		? checkedInAttendees.filter((a) => {
				const dayIds: string[] = Array.isArray(a.checkedInDays)
					? a.checkedInDays.map((d: any) => String(d?.eventDayId || d))
					: [];
				if (dayIds.length > 0) return dayIds.includes(selectedDayId);
				// Fallback by matching check-in date to the selected event day date
				const selectedDay = eventDays.find((d) => (d._id || d.id) === selectedDayId);
				if (!selectedDay?.date) return true;
				const checkTime = a.checkedInAt || a.updatedAt;
				if (!checkTime) return true;
				const dayStr = new Date(selectedDay.date).toDateString();
				return new Date(checkTime).toDateString() === dayStr;
			})
		: checkedInAttendees;

	function selectTicketFilter(id: string) {
		ticketFilter = id;
		showTicketDropdown = false;
		currentPage = 1;
		fetchCheckedIn();
	}

	function selectDayFilter(dayId: string) {
		selectedDayId = dayId;
		showDayDropdown = false;
		currentPage = 1;
		fetchCheckedIn();
	}

	function handleSearch() {
		clearTimeout(searchTimeout);
		searchTimeout = setTimeout(() => {
			currentPage = 1;
			fetchCheckedIn();
		}, 300);
	}

	function selectSort(value: string) {
		if (sortBy === value) {
			sortOrder = sortOrder === 'desc' ? 'asc' : 'desc';
		} else {
			sortBy = value;
			sortOrder = 'desc';
		}
		showSortDropdown = false;
		currentPage = 1;
		fetchCheckedIn();
	}

	async function exportCheckedInCsv() {
		if (exporting) return;
		exporting = true;
		exportError = '';
		try {
			const allRows: any[] = [];
			for (let p = 1; p <= 200; p++) {
				const res = await getEventAttendeesPaginated(eventId, {
					page: p,
					limit: 200,
					search: searchQuery || undefined,
					attendeeStatus: 'CHECKED_IN',
					ticketTypeId: ticketFilter || undefined,
					sortBy,
					sortOrder
				});
				allRows.push(...(res.attendees ?? []));
				if (!res.attendees?.length || p >= (res.totalPages ?? 1)) break;
			}
			if (allRows.length === 0) {
				exportError = 'No checked-in attendees to export yet.';
				return;
			}
			const cols: CsvColumn<any>[] = [
				{ header: 'First Name', value: (a) => a.firstName ?? '' },
				{ header: 'Last Name', value: (a) => a.lastName ?? '' },
				{ header: 'Email', value: (a) => a.email ?? '' },
				{ header: 'Ticket Type', value: (a) => a.ticketTypeName ?? a.ticketType?.name ?? '' },
				{ header: 'Status', value: (a) => a.attendeeStatus ?? 'CHECKED_IN' },
				{
					header: 'Checked In At',
					value: (a) => {
						const v = a.checkedInAt || a.updatedAt;
						if (!v) return '';
						const d = new Date(v);
						return Number.isNaN(d.getTime()) ? '' : d.toISOString();
					}
				}
			];
			const csv = toCsv(allRows, cols);
			downloadCsv(exportFilename(rawEvent?.title ?? 'event', 'checked-in-attendees'), csv);
			void trackUserAction('report_exported', { delayMs: 2000 });
		} catch (err: any) {
			exportError = err?.message ?? 'Failed to export CSV.';
		} finally {
			exporting = false;
		}
	}

	function getDisplayName(a: any): string {
		if (a.firstName || a.lastName) return `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
		return a.email?.split('@')[0] ?? 'Anonymous';
	}

	function timeAgo(dateStr: string): string {
		if (!dateStr) return '';
		const now = new Date();
		const date = new Date(dateStr);
		const diffMs = now.getTime() - date.getTime();
		const diffMins = Math.floor(diffMs / 60000);
		if (diffMins < 1) return 'Just now';
		if (diffMins < 60) return `${diffMins}m ago`;
		const diffHours = Math.floor(diffMins / 60);
		if (diffHours < 24) return `${diffHours}h ago`;
		const diffDays = Math.floor(diffHours / 24);
		return `${diffDays}d ago`;
	}

	function handleCheckinSuccess() {
		fetchCheckedIn();
		loadRegisteredTotal();
	}

	function handleUndoSuccess() {
		fetchCheckedIn();
		loadRegisteredTotal();
	}

	$: eventTitle = rawEvent?.title ?? 'Event';
	$: eventStartLabel = rawEvent?.startDateTime
		? (() => {
				const d = new Date(rawEvent.startDateTime);
				const now = new Date();
				const diffMs = d.getTime() - now.getTime();
				const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
				if (diffDays > 0) return `Starting in ${diffDays} Day${diffDays > 1 ? 's' : ''}`;
				if (diffDays === 0) return 'Starting Today';
				return 'Event Started';
			})()
		: '';
	$: selectedSortLabel = sortOptions.find((s) => s.value === sortBy)?.label ?? 'Check-in Time';
	$: selectedTicketLabel = ticketFilter
		? ticketTypes.find((t) => (t._id || t.id) === ticketFilter)?.name ?? 'Ticket'
		: 'All Tickets';
	$: selectedDayLabel = selectedDayId
		? eventDays.find((d) => (d._id || d.id) === selectedDayId)?.label || 'Selected Day'
		: 'All Days';
	$: checkinRate =
		totalRegisteredCount > 0
			? Math.min(100, Math.round((totalCheckedIn / totalRegisteredCount) * 100))
			: totalCheckedIn > 0
				? 100
				: 0;
</script>

<div class="max-w-6xl pb-20 md:pb-6">
	<!-- Top Header & Back Navigation -->
	<div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
		<div class="flex min-w-0 items-center gap-2.5">
			<button
				type="button"
				aria-label="Back to attendees"
				on:click={() => goto(`/events/${eventId}/attendees`)}
				class="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-gray-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] shadow-xs transition hover:border-gray-300 hover:bg-gray-50 active:scale-[0.98]"
			>
				<Icon icon="solar:arrow-left-linear" class="h-4 w-4 text-gray-600" />
				<span>Attendees</span>
			</button>

			<div class="flex min-w-0 items-center gap-2.5">
				<img src="/Title-icon.svg" alt="" class="hidden h-9 w-9 shrink-0 sm:block" />
				<div class="min-w-0">
					{#if $eventLoading}
						<div class="h-5 w-40 animate-pulse rounded bg-gray-200"></div>
						<div class="mt-1 h-3.5 w-28 animate-pulse rounded bg-gray-200"></div>
					{:else}
						<h1 class="truncate text-base font-bold text-[#17161E] sm:text-xl">{eventTitle}</h1>
						<p class="truncate text-xs text-gray-500">{eventStartLabel || 'Door Check-In'}</p>
					{/if}
				</div>
			</div>
		</div>

		<button
			type="button"
			on:click={exportCheckedInCsv}
			disabled={exporting || totalCheckedIn === 0}
			class="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#EBECED] px-3 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
			title="Export checked-in attendees as CSV"
		>
			{#if exporting}
				<Icon icon="mdi:loading" class="h-4 w-4 animate-spin" />
			{:else}
				<img src="/export.svg" alt="" class="h-4 w-4" />
			{/if}
			<span class="hidden sm:inline">Export CSV</span>
			<span class="sm:hidden">Export</span>
		</button>
	</div>

	<!-- Check-In Stats + Primary Scan CTA -->
	<div class="mb-6 grid grid-cols-1 gap-3 md:grid-cols-12">
		<!-- Scan Attendee CTA -->
		<button
			type="button"
			on:click={() => (showScanModal = true)}
			class="flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl bg-[#17161E] px-4 py-3 text-left text-white shadow-md transition hover:bg-[#23222e] active:scale-[0.99] md:col-span-5"
		>
			<div class="flex min-w-0 items-center gap-3">
				<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3CBD2C]/20 text-[#5EE84E]">
					<Icon icon="solar:qr-code-bold-duotone" class="h-6 w-6" />
				</div>
				<div class="min-w-0">
					<p class="text-sm font-bold sm:text-base">Scan Attendee QR</p>
					<p class="truncate text-xs text-gray-300">Open fast camera scanner or enter passcode</p>
				</div>
			</div>
			<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10">
				<Icon icon="solar:camera-bold" class="h-4.5 w-4.5 text-white" />
			</span>
		</button>

		<!-- Live Door Progress Card -->
		<div class="flex flex-col justify-center rounded-2xl border border-white/90 bg-white/85 px-4 py-3 shadow-xs md:col-span-7">
			<div class="mb-1.5 flex items-baseline justify-between gap-2">
				<span class="text-xs font-semibold uppercase tracking-wider text-gray-500">Checked-In Progress</span>
				<div class="flex items-center gap-2 text-xs font-bold text-[#17161E]">
					<span class="text-base text-[#2E9E21]">{totalCheckedIn}</span>
					{#if totalRegisteredCount > 0}
						<span class="text-gray-400">/ {totalRegisteredCount} guests · {checkinRate}%</span>
					{:else}
						<span class="text-gray-400">checked in</span>
					{/if}
				</div>
			</div>
			<div class="h-2.5 w-full overflow-hidden rounded-full bg-gray-200/80">
				<div
					class="h-full rounded-full bg-[#3CBD2C] transition-all duration-500"
					style="width: {checkinRate}%;"
				></div>
			</div>
		</div>
	</div>

	{#if exportError}
		<p class="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600">{exportError}</p>
	{/if}

	<!-- Attendee Checked-in List Section -->
	<div class="border-t border-gray-200/70 pt-5">
		<div class="mb-3 flex items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<h2 class="text-lg font-bold text-[#17161E] sm:text-xl">Checked-in List</h2>
				<span class="rounded-full bg-[#E3F4E1] px-2.5 py-0.5 text-xs font-semibold text-[#2E9E21]">
					{displayedAttendees.length}{totalCheckedIn > displayedAttendees.length ? ` of ${totalCheckedIn}` : ''}
				</span>
			</div>
		</div>

		<!-- Search -->
		<div class="relative mb-3 w-full">
			<input
				type="text"
				bind:value={searchQuery}
				on:input={handleSearch}
				placeholder="Search checked-in guests…"
				class="h-11 w-full rounded-xl border border-gray-200/80 bg-white py-2 pr-10 pl-10 text-sm text-[#17161E] placeholder:text-gray-400 focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 focus:outline-none"
			/>
			<span class="pointer-events-none absolute top-3 left-3 text-gray-400">
				<img src="/search-favorite.svg" alt="" class="h-5 w-5" />
			</span>
			{#if searchQuery}
				<button
					type="button"
					aria-label="Clear search"
					on:click={() => {
						searchQuery = '';
						currentPage = 1;
						fetchCheckedIn();
					}}
					class="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 text-xs text-gray-500 hover:bg-gray-200"
				>
					✕
				</button>
			{/if}
		</div>

		<!-- Filters -->
		<div
			class="mb-3 grid gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-between {isMultiDay && eventDays.length > 0
				? 'grid-cols-2 sm:grid-cols-3'
				: 'grid-cols-2'}"
		>
			<div class="flex flex-wrap items-center gap-2 {isMultiDay && eventDays.length > 0 ? 'col-span-2 sm:col-span-1' : ''} sm:flex-nowrap">
				<!-- Day Filter (Multi-Day Events) -->
				{#if isMultiDay && eventDays.length > 0}
					<div class="relative min-w-0 flex-1 sm:flex-initial" use:clickOutside={() => { showDayDropdown = false; }}>
						<button
							type="button"
							on:click={() => {
								showDayDropdown = !showDayDropdown;
								showTicketDropdown = false;
								showSortDropdown = false;
							}}
							class="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#47484C] hover:bg-gray-200 sm:w-auto sm:text-sm"
						>
							<span class="flex min-w-0 items-center gap-1.5">
								<Icon icon="mdi:calendar-multiple" class="h-4 w-4 shrink-0" />
								<span class="truncate">{selectedDayLabel}</span>
							</span>
							<img src="/arrow-down.svg" alt="" class="h-2 w-3 shrink-0" />
						</button>
						{#if showDayDropdown}
							<div class="absolute left-0 z-50 mt-2 w-[min(14.5rem,calc(100vw-2rem))] rounded-xl border border-white/30 bg-white/95 p-1 shadow-xl backdrop-blur-xl">
								<button
									type="button"
									on:click={() => selectDayFilter('')}
									class="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 {!selectedDayId ? 'font-semibold text-[#7C3AED]' : 'text-[#616265]'}"
								>
									All Days
									{#if !selectedDayId}<span class="text-xs text-[#7C3AED]">✓</span>{/if}
								</button>
								{#each eventDays as day}
									{@const dayId = day._id || day.id}
									<button
										type="button"
										on:click={() => selectDayFilter(dayId)}
										class="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 {selectedDayId === dayId ? 'font-semibold text-[#7C3AED]' : 'text-[#616265]'}"
									>
										<span class="truncate">{day.label || `Day ${day.dayNumber}`} — {new Date(day.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
										{#if selectedDayId === dayId}<span class="text-xs text-[#7C3AED]">✓</span>{/if}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				<!-- Ticket Filter -->
				<div class="relative min-w-0 flex-1 sm:flex-initial" use:clickOutside={() => { showTicketDropdown = false; }}>
					<button
						type="button"
						on:click={() => {
							showTicketDropdown = !showTicketDropdown;
							showDayDropdown = false;
							showSortDropdown = false;
						}}
						class="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#47484C] hover:bg-gray-200 sm:w-auto sm:text-sm"
					>
						<span class="flex min-w-0 items-center gap-1.5">
							<img src="/filter-edit.svg" alt="" class="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
							<span class="truncate">{selectedTicketLabel}</span>
						</span>
						<img src="/arrow-down.svg" alt="" class="h-2 w-3 shrink-0" />
					</button>
					{#if showTicketDropdown}
						<div class="absolute left-0 z-50 mt-2 w-[min(14.5rem,calc(100vw-2rem))] rounded-xl border border-white/30 bg-white/95 p-1 shadow-xl backdrop-blur-xl">
							<button
								type="button"
								on:click={() => selectTicketFilter('')}
								class="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 {!ticketFilter ? 'font-semibold text-[#7C3AED]' : 'text-[#616265]'}"
							>
								All Tickets
								{#if !ticketFilter}<span class="text-xs text-[#7C3AED]">✓</span>{/if}
							</button>
							{#each ticketTypes as ticket}
								{@const tid = ticket._id || ticket.id}
								<button
									type="button"
									on:click={() => selectTicketFilter(tid)}
									class="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 {ticketFilter === tid ? 'font-semibold text-[#7C3AED]' : 'text-[#616265]'}"
								>
									<span class="truncate">{ticket.name}</span>
									{#if ticketFilter === tid}<span class="text-xs text-[#7C3AED]">✓</span>{/if}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			<!-- Sort Dropdown -->
			<div class="relative {isMultiDay && eventDays.length > 0 ? 'col-span-2 sm:col-span-1' : ''}" use:clickOutside={() => { showSortDropdown = false; }}>
				<button
					type="button"
					on:click={() => {
						showSortDropdown = !showSortDropdown;
						showDayDropdown = false;
						showTicketDropdown = false;
					}}
					class="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#47484C] hover:bg-gray-200 sm:w-auto sm:text-sm"
				>
					<span class="flex min-w-0 items-center gap-1.5">
						<Icon icon="solar:sort-from-top-to-bottom-linear" class="h-4 w-4 shrink-0 text-gray-600" />
						<span class="truncate">{selectedSortLabel}</span>
						<span class="text-[10px]">{sortOrder === 'asc' ? '↑' : '↓'}</span>
					</span>
					<img src="/arrow-down.svg" alt="" class="h-2 w-3 shrink-0" />
				</button>
				{#if showSortDropdown}
					<div class="absolute right-0 z-50 mt-2 w-[min(14rem,calc(100vw-2rem))] rounded-xl border border-white/30 bg-white/95 p-1 shadow-xl backdrop-blur-xl">
						{#each sortOptions as option}
							<button
								type="button"
								on:click={() => selectSort(option.value)}
								class="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 {sortBy === option.value ? 'font-semibold text-[#7C3AED]' : 'text-[#616265]'}"
							>
								<span>{option.label}</span>
								{#if sortBy === option.value}<span class="text-xs">{sortOrder === 'asc' ? '↑' : '↓'}</span>{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		{#if ticketFilter || selectedDayId || searchQuery.trim()}
			<div class="mb-3 flex items-center justify-between rounded-xl bg-white/80 px-3 py-1.5 text-xs text-gray-600">
				<span>Filters active</span>
				<button
					type="button"
					on:click={() => {
						ticketFilter = '';
						selectedDayId = '';
						searchQuery = '';
						currentPage = 1;
						fetchCheckedIn();
					}}
					class="font-semibold text-[#513BE2] hover:underline"
				>
					Reset all
				</button>
			</div>
		{/if}

		<!-- Table Content -->
		{#if loading}
			<div class="flex flex-col rounded-2xl bg-[#FDFDFD] px-3">
				{#each Array(5) as _}
					<div class="flex animate-pulse items-center justify-between border-b border-gray-100 py-3.5 last:border-b-0">
						<div class="flex items-center gap-3">
							<div class="h-9 w-9 rounded-full bg-gray-200"></div>
							<div class="flex flex-col gap-1.5">
								<div class="h-4 w-32 rounded bg-gray-200"></div>
								<div class="h-3 w-44 rounded bg-gray-200"></div>
							</div>
						</div>
						<div class="flex items-center gap-4">
							<div class="h-6 w-20 rounded-full bg-gray-200"></div>
						</div>
					</div>
				{/each}
			</div>
		{:else if displayedAttendees.length > 0}
			<div use:clickOutside={() => (showModal = false)}>
				<div class="flex flex-col divide-y divide-gray-100 rounded-2xl border border-white/80 bg-[#FDFDFD] shadow-xs">
					{#each displayedAttendees as attendee}
						<button
							type="button"
							class="flex w-full items-center justify-between gap-3 px-3 py-3 text-left transition hover:bg-gray-50/90 first:rounded-t-2xl last:rounded-b-2xl sm:px-4"
							on:click={() => {
								selectedAttendeeId = attendee._id || attendee.id;
								selectedAttendeeData = attendee;
								showModal = true;
							}}
						>
							<div class="flex min-w-0 flex-1 items-center gap-3">
								<img
									src={attendee.profilePictureUrl || '/rondwell-attendee.png'}
									alt=""
									class="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-black/5"
									on:error={(e) => { (e.currentTarget as HTMLImageElement).src = '/rondwell-attendee.png'; }}
								/>
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-semibold text-[#17161E]">{getDisplayName(attendee)}</p>
									<p class="truncate text-xs text-gray-500">{attendee.email}</p>
									{#if attendee.ticketTypeName || attendee.ticketType?.name}
										<p class="mt-0.5 truncate text-[11px] font-medium text-gray-400">
											{attendee.ticketTypeName || attendee.ticketType?.name}
										</p>
									{/if}
								</div>
							</div>
							<div class="flex shrink-0 flex-col items-end gap-1 lg:flex-row lg:items-center lg:gap-4">
								<span
									class="inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:text-xs {attendee.attendeeStatus === 'CHECKED_IN'
										? 'bg-[#E3F4E1] text-[#2E9E21]'
										: 'bg-[#EBECED] text-[#616265]'}"
								>
									{attendee.attendeeStatus === 'CHECKED_IN' ? 'Checked-In' : attendee.attendeeStatus}
								</span>
								<span class="text-[11px] text-gray-400 sm:text-xs">{timeAgo(attendee.checkedInAt || attendee.updatedAt || attendee.createdAt)}</span>
							</div>
						</button>
					{/each}
				</div>
				<CheckedInAttendeeModal
					bind:open={showModal}
					attendeeId={selectedAttendeeId}
					{eventId}
					attendeeData={selectedAttendeeData}
					on:undone={handleUndoSuccess}
				/>
			</div>

			<!-- Pagination -->
			{#if totalPages > 1}
				<div class="mt-4 flex items-center justify-center gap-2">
					<button
						type="button"
						on:click={() => { currentPage--; fetchCheckedIn(); }}
						disabled={currentPage === 1}
						class="min-h-[36px] rounded-xl bg-white/80 px-3 py-1.5 text-xs font-medium text-[#47484C] shadow-xs transition hover:bg-white disabled:opacity-40 sm:text-sm"
					>
						Previous
					</button>
					<span class="text-xs font-medium text-gray-600 sm:text-sm">Page {currentPage} of {totalPages}</span>
					<button
						type="button"
						on:click={() => { currentPage++; fetchCheckedIn(); }}
						disabled={currentPage === totalPages}
						class="min-h-[36px] rounded-xl bg-white/80 px-3 py-1.5 text-xs font-medium text-[#47484C] shadow-xs transition hover:bg-white disabled:opacity-40 sm:text-sm"
					>
						Next
					</button>
				</div>
			{/if}
		{:else}
			<div class="flex h-56 flex-col items-center justify-center gap-2 rounded-2xl bg-white/75 px-4 text-center">
				<img src="/profile-2user.svg" alt="" class="h-16 w-16 opacity-70" />
				<p class="text-base font-semibold text-[#646568]">No Checked-in Attendees</p>
				<p class="text-xs text-gray-400 sm:text-sm">Tap Scan Attendee QR above to start checking guests in</p>
			</div>
		{/if}
	</div>
</div>

<!-- Sticky Mobile Quick-Scan Pill (visible above bottom navbar on mobile) -->
<button
	type="button"
	on:click={() => (showScanModal = true)}
	class="fixed right-4 bottom-[96px] z-30 flex items-center gap-2 rounded-full bg-[#17161E] px-4 py-3 text-xs font-bold text-white shadow-xl ring-2 ring-white/80 transition active:scale-95 md:hidden"
	aria-label="Open QR scanner"
>
	<Icon icon="solar:qr-code-bold-duotone" class="h-4.5 w-4.5 text-[#5EE84E]" />
	<span>Scan QR</span>
</button>

<ScanAttendeeModal bind:open={showScanModal} {eventId} on:checkedIn={handleCheckinSuccess} />
