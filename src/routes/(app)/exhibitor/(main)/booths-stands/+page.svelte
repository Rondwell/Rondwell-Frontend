<script lang="ts">
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { deleteBooth, duplicateBooth, getMyBooths, type BoothFilters } from '$lib/services/exhibitor.services';
	import { getActiveProfile } from '$lib/services/profile.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import AddBoothModal from '../../components/AddBoothModal.svelte';
	import ConfirmActionModal from '../../components/ConfirmActionModal.svelte';
	import ViewBoothModal from '../../components/ViewBoothModal.svelte';

	let loading = true;
	let loadError = '';
	let exhibitorName = '';
	let logoUrl = '';
	let exhibitorProfileSlug = '';
	let profileError = false;
	let booths: any[] = [];
	let showModal = false;
	let editingBooth: any = null;
	let viewMode: 'grid' | 'list' = 'grid';
	let searchQuery = '';
	let statusFilter = '';
	let showStatusDropdown = false;
	let statusTrigger: HTMLButtonElement;
	let showActionMenu: string | null = null;
	let actionMenuTrigger: HTMLElement | null = null;

	// Delete confirmation state
	let showDeleteConfirm = false;
	let deleteTargetBooth: any = null;
	let deleting = false;
	let deleteError = '';

	// Duplicate confirmation state
	let showDuplicateConfirm = false;
	let duplicateTargetBooth: any = null;
	let duplicating = false;
	let duplicateError = '';

	// View modal state
	let showViewModal = false;
	let viewingBooth: any = null;

	const statusStyles: Record<string, string> = {
		PUBLISHED: 'bg-green-100 text-green-700',
		DRAFT: 'bg-purple-100 text-purple-700',
		ARCHIVED: 'bg-pink-100 text-pink-700',
	};

	const statusOptions = [
		{ value: '', label: 'All Statuses' },
		{ value: 'PUBLISHED', label: 'Published' },
		{ value: 'DRAFT', label: 'Draft' },
		{ value: 'ARCHIVED', label: 'Archived' },
	];

	async function loadBooths() {
		loading = true;
		loadError = '';
		try {
			const filters: BoothFilters = { limit: 100 };
			if (statusFilter) filters.status = statusFilter;
			if (searchQuery) filters.search = searchQuery;
			const result = await getMyBooths(filters);
			booths = result?.data || result?.booths || result || [];
			if (!Array.isArray(booths)) booths = [];
		} catch (e: any) {
			// Show a retry instead of "No Booths or Stands yet" when the request failed.
			reportNonFatal('exhibitor-booths:list', e);
			booths = [];
			loadError = e?.message || 'Please try again.';
		} finally {
			loading = false;
		}
	}

	async function loadProfile() {
		profileError = false;
		try {
			const profile = await getActiveProfile();
			const ed = (profile as any)?.exhibitorDetails;
			exhibitorName = ed?.companyName || profile?.name || 'Exhibitor';
			logoUrl = ed?.logoUrl || profile?.profilePictureUrl || '';
			exhibitorProfileSlug = profile?.publicProfileSlug || '';
		} catch (e) {
			// Only the header and the public-page links depend on this; the booth list loads on its own.
			profileError = true;
			reportNonFatal('exhibitor-booths:profile', e);
		}
	}

	onMount(async () => {
		await Promise.all([loadProfile(), loadBooths()]);
	});

	function handleSearch() {
		loadBooths();
	}

	function selectStatus(value: string) {
		statusFilter = value;
		showStatusDropdown = false;
		loadBooths();
	}

	function toggleActionMenu(boothId: string, event: MouseEvent) {
		actionMenuTrigger = event.currentTarget as HTMLElement;
		showActionMenu = showActionMenu === boothId ? null : boothId;
	}

	// Escape closes whichever anchored menu is open and returns focus to its trigger.
	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		if (showStatusDropdown) {
			showStatusDropdown = false;
			statusTrigger?.focus();
		} else if (showActionMenu) {
			showActionMenu = null;
			actionMenuTrigger?.focus();
		}
	}

	// ─── View / Edit ──────────────────────────────────────────────────────
	function handleView(booth: any) {
		viewingBooth = booth;
		showViewModal = true;
		showActionMenu = null;
	}

	function handleEdit(booth: any) {
		editingBooth = booth;
		showModal = true;
		showActionMenu = null;
	}

	function handleBoothSuccess() {
		showModal = false;
		editingBooth = null;
		loadBooths();
	}

	$: if (!showModal) editingBooth = null;

	// ─── Delete ───────────────────────────────────────────────────────────
	function promptDelete(booth: any) {
		deleteTargetBooth = booth;
		deleteError = '';
		showDeleteConfirm = true;
		showActionMenu = null;
	}

	async function confirmDelete() {
		if (!deleteTargetBooth) return;
		deleting = true;
		deleteError = '';
		try {
			await deleteBooth(deleteTargetBooth._id);
			booths = booths.filter((b) => b._id !== deleteTargetBooth._id);
			showDeleteConfirm = false;
			deleteTargetBooth = null;
			toast.success('Booth deleted.');
		} catch (e: any) {
			// Keep the dialog open so the user sees why and can retry.
			deleteError = e?.message || "Couldn't delete this booth. Please try again.";
		} finally {
			deleting = false;
		}
	}

	// ─── Duplicate ────────────────────────────────────────────────────────
	function promptDuplicate(booth: any) {
		duplicateTargetBooth = booth;
		duplicateError = '';
		showDuplicateConfirm = true;
		showActionMenu = null;
	}

	async function confirmDuplicate() {
		if (!duplicateTargetBooth) return;
		duplicating = true;
		duplicateError = '';
		try {
			await duplicateBooth(duplicateTargetBooth._id);
			showDuplicateConfirm = false;
			duplicateTargetBooth = null;
			toast.success('Booth duplicated as a draft.');
			await loadBooths();
		} catch (e: any) {
			duplicateError = e?.message || "Couldn't duplicate this booth. Please try again.";
		} finally {
			duplicating = false;
		}
	}

	function timeAgo(dateStr: string) {
		const diff = Date.now() - new Date(dateStr).getTime();
		const mins = Math.floor(diff / 60000);
		if (mins < 60) return `${mins}m ago`;
		const hrs = Math.floor(mins / 60);
		if (hrs < 24) return `${hrs}h ago`;
		const days = Math.floor(hrs / 24);
		return `${days}d ago`;
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

<div class="w-full text-[#101828]">
	<!-- Header -->
	<div class="mb-6 flex flex-col gap-4 rounded-2xl border border-white/85 bg-white/80 p-4 shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:px-5">
		<div class="flex items-center gap-3.5">
			{#if logoUrl}
				<img src={logoUrl} alt="" class="h-10 w-10 rounded-2xl object-cover ring-1 ring-black/8 shadow-xs" />
			{:else}
				<div class="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0EA5E9] to-[#6366F1] text-white shadow-xs ring-1 ring-white/40">
					<Icon icon="solar:buildings-2-bold-duotone" class="h-5 w-5" aria-hidden="true" />
				</div>
			{/if}
			<div>
				<p class="text-[11px] font-semibold tracking-wider text-[#6E6B7B] uppercase">Showcase</p>
				{#if profileError}
					<h1 class="sr-only">Booths and Stands</h1>
					<InlineRetry compact message="Couldn't load your business profile." onRetry={loadProfile} />
				{:else}
					<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">{exhibitorName}</h1>
				{/if}
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2.5">
			<button
				type="button"
				on:click={() => { editingBooth = null; showModal = true; }}
				class="inline-flex items-center gap-2 rounded-full bg-[#17161E] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#2A2836] active:scale-[0.98]"
			>
				<Icon icon="mdi:plus" class="h-4 w-4" aria-hidden="true" />
				Add New Booth
			</button>
			<div class="inline-flex rounded-full border border-black/8 bg-white/75 p-0.5 backdrop-blur-sm">
				<button
					type="button"
					class="rounded-full p-2 transition-all {viewMode === 'grid' ? 'bg-[#17161E] text-white shadow-xs' : 'text-[#6E6B7B] hover:text-[#17161E]'}"
					on:click={() => (viewMode = 'grid')}
					aria-label="Grid view"
					aria-pressed={viewMode === 'grid'}
				>
					<Icon icon="mdi:view-grid-outline" class="h-4 w-4" aria-hidden="true" />
				</button>
				<button
					type="button"
					class="rounded-full p-2 transition-all {viewMode === 'list' ? 'bg-[#17161E] text-white shadow-xs' : 'text-[#6E6B7B] hover:text-[#17161E]'}"
					on:click={() => (viewMode = 'list')}
					aria-label="List view"
					aria-pressed={viewMode === 'list'}
				>
					<Icon icon="mdi:view-list-outline" class="h-4 w-4" aria-hidden="true" />
				</button>
			</div>
		</div>
	</div>

	<!-- Title + Filters -->
	<div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<h2 class="text-lg font-bold tracking-tight text-[#17161E]">My Digital Booths</h2>
		<div class="flex flex-wrap items-center gap-2">
			<!-- Search -->
			<div class="relative flex h-9 w-full items-center rounded-full border border-black/8 bg-white/85 shadow-[0_1px_2px_rgba(19,21,23,0.03)] backdrop-blur-sm transition focus-within:border-black/20 sm:w-60">
				<img class="absolute left-3.5 h-3.5 w-3.5 opacity-60" alt="" src="/search.svg" />
				<input
					type="text"
					placeholder="Search booths..."
					aria-label="Search booths"
					bind:value={searchQuery}
					on:input={handleSearch}
					class="w-full bg-transparent py-2 pr-3.5 pl-9 text-xs text-[#17161E] placeholder:text-[#8E8B99] focus:outline-none"
				/>
			</div>
			<!-- Status Filter -->
			<div class="relative">
				<button
					type="button"
					bind:this={statusTrigger}
					on:click={() => (showStatusDropdown = !showStatusDropdown)}
					aria-expanded={showStatusDropdown}
					aria-controls="exhibitor-booths-status-options"
					class="flex h-9 items-center gap-2 rounded-full border border-black/8 bg-white/85 px-3.5 text-xs font-medium text-[#3B3846] shadow-[0_1px_2px_rgba(19,21,23,0.03)] backdrop-blur-sm transition hover:bg-white"
				>
					<Icon icon="mdi:filter-variant" class="h-3.5 w-3.5 text-[#6E6B7B]" aria-hidden="true" />
					{statusFilter ? statusOptions.find(s => s.value === statusFilter)?.label : 'Status'}
					<Icon icon="mdi:chevron-down" class="h-3.5 w-3.5 text-[#6E6B7B]" aria-hidden="true" />
				</button>
				{#if showStatusDropdown}
					<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showStatusDropdown = false)} aria-label="Close status filter"></button>
					<div id="exhibitor-booths-status-options" class="absolute left-0 z-50 mt-1.5 w-44 rounded-2xl border border-white/90 bg-white/95 p-1.5 shadow-xl backdrop-blur-xl sm:left-auto sm:right-0">
						{#each statusOptions as opt}
							<button
								type="button"
								aria-pressed={statusFilter === opt.value}
								on:click={() => selectStatus(opt.value)}
								class="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs transition hover:bg-black/5 {statusFilter === opt.value ? 'bg-black/5 font-semibold text-[#17161E]' : 'text-[#3B3846]'}"
							>
								{#if opt.value}
									<span class="h-2 w-2 rounded-full {statusStyles[opt.value]?.split(' ')[0] || 'bg-gray-200'}" aria-hidden="true"></span>
								{/if}
								{opt.label}
								{#if statusFilter === opt.value}
									<Icon icon="mdi:check" class="ml-auto h-3.5 w-3.5 text-[#17161E]" aria-hidden="true" />
								{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Content -->
	{#if loading}
		<!-- Skeleton Loader -->
		<div class="animate-pulse">
			{#if viewMode === 'grid'}
				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
					{#each [1, 2, 3, 4, 5, 6] as _}
						<div class="rounded-2xl border border-white/85 bg-white/75 p-3.5 backdrop-blur-md">
							<div class="mb-3 h-[180px] rounded-xl bg-black/8"></div>
							<div class="mb-2 h-4 w-3/4 rounded bg-black/8"></div>
							<div class="mb-2 h-3 w-1/2 rounded bg-black/5"></div>
							<div class="h-3 w-1/3 rounded bg-black/5"></div>
							<div class="mt-3 flex gap-2">
								<div class="h-7 w-16 rounded-full bg-black/8"></div>
								<div class="h-7 w-14 rounded-full bg-black/8"></div>
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<div class="space-y-3">
					{#each [1, 2, 3, 4] as _}
						<div class="flex items-center gap-4 rounded-2xl border border-white/85 bg-white/75 p-4 backdrop-blur-md">
							<div class="h-20 w-20 shrink-0 rounded-xl bg-black/8"></div>
							<div class="flex-1">
								<div class="mb-2 h-4 w-1/2 rounded bg-black/8"></div>
								<div class="mb-2 h-3 w-1/3 rounded bg-black/5"></div>
								<div class="h-3 w-1/4 rounded bg-black/5"></div>
							</div>
							<div class="h-7 w-20 rounded-full bg-black/8"></div>
						</div>
					{/each}
				</div>
			{/if}
		</div>

	{:else if loadError}
		<InlineRetry
			message="Couldn't load your booths."
			detail="Your booths are safe. Check your connection and try again."
			onRetry={loadBooths}
		/>

	{:else if booths.length === 0}
		<!-- Empty State -->
		<div class="flex flex-col items-center justify-center rounded-3xl border border-white/85 bg-white/80 py-16 text-center shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md">
			<div class="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0EA5E9]/10 text-[#0284C7]">
				<Icon icon="mdi:store-plus-outline" class="h-8 w-8" aria-hidden="true" />
			</div>
			<h3 class="mb-1 text-base font-bold text-[#17161E]">No Booths or Stands yet</h3>
			<p class="mb-6 max-w-[280px] text-xs leading-relaxed text-[#6E6B7B]">
				Start showcasing your brand to event attendees. Add your first booth or stand to get discovered.
			</p>
			<button
				type="button"
				on:click={() => { editingBooth = null; showModal = true; }}
				class="inline-flex items-center gap-2 rounded-full bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#2A2836] active:scale-[0.98]"
			>
				<Icon icon="mdi:plus" class="h-4 w-4" aria-hidden="true" />
				Add Your First Booth
			</button>
		</div>

	{:else}
		<!-- Grid View -->
		{#if viewMode === 'grid'}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each booths as booth (booth._id)}
					<div class="group relative rounded-2xl border border-white/85 bg-white/88 p-3.5 shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md transition-all hover:shadow-md">
						<!-- Image -->
						<div class="relative mb-3 h-[180px] overflow-hidden rounded-xl bg-black/5">
							{#if booth.media?.[0]?.url}
								<img src={booth.media[0].url} alt={booth.title} class="h-full w-full object-cover" />
							{:else if booth.bannerUrl}
								<img src={booth.bannerUrl} alt={booth.title} class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center">
									<Icon icon="mdi:image-outline" class="h-12 w-12 text-gray-300" aria-hidden="true" />
								</div>
							{/if}
							<span class="absolute right-2 top-2 rounded-full px-2 py-0.5 text-xs font-medium {statusStyles[booth.status] || 'bg-gray-100 text-gray-600'}">
								{booth.status}
							</span>
						</div>

						<!-- Text -->
						<h3 class="text-sm font-semibold leading-tight text-gray-900 line-clamp-2">{booth.title}</h3>
						<p class="mt-1 text-xs text-gray-500 line-clamp-1">{booth.description || ''}</p>
						<div class="mt-1 flex items-center gap-2">
							{#if booth.media?.length}
								<span class="text-[10px] text-gray-400">{booth.media.length} media</span>
							{/if}
							{#if booth.resources?.length}
								<span class="text-[10px] text-gray-400">· {booth.resources.length} resources</span>
							{/if}
							{#if booth.createdAt}
								<span class="text-[10px] text-gray-400">· {timeAgo(booth.createdAt)}</span>
							{/if}
						</div>

						<!-- Actions -->
						<div class="mt-3 flex items-center gap-2">
							<button type="button" on:click={() => handleView(booth)} class="flex items-center gap-1 rounded-md bg-black px-3 py-1.5 text-[10px] font-bold text-white">
								<Icon icon="mdi:eye-outline" class="h-3 w-3" aria-hidden="true" /> View
							</button>
							<button type="button" on:click={() => handleEdit(booth)} class="flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-[10px] font-bold text-gray-600 hover:bg-gray-50">
								<Icon icon="mdi:pencil-outline" class="h-3 w-3" aria-hidden="true" /> Edit
							</button>
							{#if exhibitorProfileSlug && booth.slug && booth.status === 'PUBLISHED'}
								<a href="/x/{exhibitorProfileSlug}/{booth.slug}" target="_blank" rel="noopener noreferrer"
									aria-label="Open the public page for {booth.title} in a new tab"
									class="flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1.5 text-[10px] font-bold text-[#5D646F] hover:bg-gray-50">
									<Icon icon="mdi:open-in-new" class="h-3 w-3" aria-hidden="true" />
								</a>
							{/if}
							<div class="relative ml-auto">
								<button
									type="button"
									on:click={(e) => toggleActionMenu(booth._id, e)}
									aria-label="More actions for {booth.title}"
									aria-expanded={showActionMenu === booth._id}
									aria-controls="exhibitor-booth-actions-{booth._id}"
									class="rounded p-1 hover:bg-gray-100"
								>
									<Icon icon="mdi:dots-horizontal" class="h-4 w-4 text-gray-400" aria-hidden="true" />
								</button>
								{#if showActionMenu === booth._id}
									<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showActionMenu = null)} aria-label="Close menu"></button>
									<div id="exhibitor-booth-actions-{booth._id}" class="absolute right-0 bottom-full z-50 mb-1 w-36 rounded-lg border bg-white p-1 shadow-lg">
										<button type="button" on:click={() => promptDuplicate(booth)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs hover:bg-gray-50">
											<Icon icon="mdi:content-duplicate" class="h-3.5 w-3.5 text-gray-500" aria-hidden="true" /> Duplicate
										</button>
										<button type="button" on:click={() => promptDelete(booth)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs text-red-500 hover:bg-red-50">
											<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Delete
										</button>
									</div>
								{/if}
							</div>
						</div>
					</div>
				{/each}
			</div>

		{:else}
			<!-- List View -->
			<div class="space-y-3">
				{#each booths as booth (booth._id)}
					<div class="flex flex-col gap-3 rounded-xl border border-gray-100 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
						<!-- Image -->
						<div class="relative h-24 w-full shrink-0 overflow-hidden rounded-lg bg-gray-100 sm:h-20 sm:w-20">
							{#if booth.media?.[0]?.url}
								<img src={booth.media[0].url} alt={booth.title} class="h-full w-full object-cover" />
							{:else if booth.bannerUrl}
								<img src={booth.bannerUrl} alt={booth.title} class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center">
									<Icon icon="mdi:image-outline" class="h-8 w-8 text-gray-300" aria-hidden="true" />
								</div>
							{/if}
							<span class="absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-medium sm:hidden {statusStyles[booth.status] || 'bg-gray-100 text-gray-600'}">
								{booth.status}
							</span>
						</div>

						<!-- Info -->
						<div class="flex-1 min-w-0">
							<h3 class="text-sm font-semibold text-gray-900 truncate">{booth.title}</h3>
							<p class="text-xs text-gray-500 truncate">{booth.description || ''}</p>
							<div class="mt-1 flex items-center gap-2">
								<span class="hidden rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline {statusStyles[booth.status] || 'bg-gray-100 text-gray-600'}">
									{booth.status}
								</span>
								{#if booth.createdAt}
									<span class="text-[10px] text-gray-400">{timeAgo(booth.createdAt)}</span>
								{/if}
							</div>
						</div>

						<!-- Actions -->
						<div class="flex items-center gap-2 shrink-0">
							<button type="button" on:click={() => handleView(booth)} class="flex items-center gap-1 rounded-md bg-black px-3 py-1.5 text-[10px] font-bold text-white">
								<Icon icon="mdi:eye-outline" class="h-3 w-3" aria-hidden="true" /> View
							</button>
							<button type="button" on:click={() => handleEdit(booth)} class="flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-[10px] font-bold text-gray-600 hover:bg-gray-50">
								<Icon icon="mdi:pencil-outline" class="h-3 w-3" aria-hidden="true" /> Edit
							</button>
							<div class="relative">
								<button
									type="button"
									on:click={(e) => toggleActionMenu(booth._id, e)}
									aria-label="More actions for {booth.title}"
									aria-expanded={showActionMenu === booth._id}
									aria-controls="exhibitor-booth-actions-{booth._id}"
									class="rounded p-1 hover:bg-gray-100"
								>
									<Icon icon="mdi:dots-horizontal" class="h-4 w-4 text-gray-400" aria-hidden="true" />
								</button>
								{#if showActionMenu === booth._id}
									<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showActionMenu = null)} aria-label="Close menu"></button>
									<div id="exhibitor-booth-actions-{booth._id}" class="absolute right-0 bottom-full z-50 mb-1 w-36 rounded-lg border bg-white p-1 shadow-lg">
										<button type="button" on:click={() => promptDuplicate(booth)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs hover:bg-gray-50">
											<Icon icon="mdi:content-duplicate" class="h-3.5 w-3.5 text-gray-500" aria-hidden="true" /> Duplicate
										</button>
										<button type="button" on:click={() => promptDelete(booth)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs text-red-500 hover:bg-red-50">
											<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Delete
										</button>
									</div>
								{/if}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<!-- Add/Edit Booth Modal -->
<AddBoothModal bind:show={showModal} editBooth={editingBooth} onSuccess={handleBoothSuccess} />

<!-- View Booth Modal -->
<ViewBoothModal bind:open={showViewModal} booth={viewingBooth} onEdit={handleEdit} />

<!-- Delete Confirmation Modal. The server soft-deletes: the booth leaves the
     list and public pages, and there is no restore. -->
<ConfirmActionModal
	bind:show={showDeleteConfirm}
	title="Delete Booth"
	message="&quot;{deleteTargetBooth?.title || 'This booth'}&quot; will be removed from your booths and will no longer be visible to attendees. This can't be undone."
	confirmLabel={deleting ? 'Deleting...' : 'Delete Booth'}
	confirmColor="red"
	icon="mdi:trash-can-outline"
	iconColor="text-red-500"
	loading={deleting}
	errorMessage={deleteError}
	onConfirm={confirmDelete}
	onCancel={() => { deleteTargetBooth = null; deleteError = ''; }}
/>

<!-- Duplicate Confirmation Modal -->
<ConfirmActionModal
	bind:show={showDuplicateConfirm}
	title="Duplicate Booth"
	message="This will create a copy of &quot;{duplicateTargetBooth?.title || 'this booth'}&quot; with all basic information. The duplicate will be created as a draft."
	confirmLabel={duplicating ? 'Duplicating...' : 'Duplicate Booth'}
	confirmColor="black"
	icon="mdi:content-duplicate"
	iconColor="text-gray-600"
	loading={duplicating}
	errorMessage={duplicateError}
	onConfirm={confirmDuplicate}
	onCancel={() => { duplicateTargetBooth = null; duplicateError = ''; }}
/>
