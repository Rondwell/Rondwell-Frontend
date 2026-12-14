<script lang="ts">
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getActiveProfile } from '$lib/services/profile.services';
	import {
		archiveSpeakerPortfolio,
		duplicateSpeakerPortfolio,
		getSpeakerPortfolios,
		type PortfolioFilters
	} from '$lib/services/speaker.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import ConfirmActionModal from '../../../vendor/component/ConfirmActionModal.svelte';
	import AddPortfolioModal from '../../component/AddPortfolioModal.svelte';
	import ViewPortfolioModal from '../../component/ViewPortfolioModal.svelte';

	let loading = true;
	let loadError = false;
	let loadSeq = 0;
	let profileError = false;
	let speakerName = 'Speaker';
	let photoUrl = '';
	let speakerProfileSlug = '';
	let portfolios: any[] = [];
	let showModal = false;
	let editingPortfolio: any = null;
	let viewMode: 'grid' | 'list' = 'grid';
	let searchQuery = '';
	let statusFilter = '';
	let categoryFilter = '';
	let showStatusDropdown = false;
	let showCategoryDropdown = false;
	let showActionMenu: string | null = null;
	let statusTrigger: HTMLButtonElement;
	let categoryTrigger: HTMLButtonElement;
	let actionMenuTrigger: HTMLElement | null = null;

	// Delete confirmation
	let showDeleteConfirm = false;
	let deleteTarget: any = null;
	let deleting = false;
	let deleteError = '';

	// Duplicate confirmation
	let showDuplicateConfirm = false;
	let duplicateTarget: any = null;
	let duplicating = false;
	let duplicateError = '';

	// View modal
	let showViewModal = false;
	let viewingPortfolio: any = null;

	const statusStyles: Record<string, string> = {
		ACTIVE: 'bg-green-100 text-green-700',
		DRAFT: 'bg-purple-100 text-purple-700',
		ARCHIVED: 'bg-pink-100 text-pink-700'
	};

	const statusOptions = [
		{ value: '', label: 'All Statuses' },
		{ value: 'ACTIVE', label: 'Active' },
		{ value: 'DRAFT', label: 'Draft' },
		{ value: 'ARCHIVED', label: 'Archived' }
	];

	const categoryOptions = [
		{ value: '', label: 'All Categories' },
		{ value: 'Keynote', label: 'Keynote' },
		{ value: 'Workshop', label: 'Workshop' },
		{ value: 'Panel Discussion', label: 'Panel Discussion' },
		{ value: 'Fireside Chat', label: 'Fireside Chat' },
		{ value: 'Masterclass', label: 'Masterclass' },
		{ value: 'Webinar', label: 'Webinar' },
		{ value: 'General', label: 'General' }
	];

	async function loadPortfolios() {
		// Search fires per keystroke; only the latest request may update the page.
		const seq = ++loadSeq;
		loading = true;
		loadError = false;
		try {
			const filters: PortfolioFilters = { limit: 100 };
			if (statusFilter) filters.status = statusFilter;
			if (categoryFilter) filters.category = categoryFilter;
			if (searchQuery) filters.search = searchQuery;
			const result = await getSpeakerPortfolios(filters);
			if (seq !== loadSeq) return;
			portfolios = result?.data || [];
			if (!Array.isArray(portfolios)) portfolios = [];
		} catch (e) {
			if (seq !== loadSeq) return;
			// Render a retry state, not "No Portfolio Entries Yet".
			portfolios = [];
			loadError = true;
			reportNonFatal('speaker-portfolio:list', e);
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	async function loadProfile() {
		profileError = false;
		try {
			const profile = await getActiveProfile();
			const sd = (profile as any)?.speakerDetails;
			speakerName = sd?.fullName || profile?.name || 'Speaker';
			photoUrl = sd?.profilePhotoUrl || profile?.profilePictureUrl || '';
			speakerProfileSlug = profile?.publicProfileSlug || '';
		} catch (e) {
			// The list loads on its own; only the header and the public-page links need this.
			profileError = true;
			reportNonFatal('speaker-portfolio:profile', e);
		}
	}

	onMount(() => {
		loadProfile();
		loadPortfolios();
	});

	function handleSearch() { loadPortfolios(); }

	function selectStatus(value: string) {
		statusFilter = value;
		showStatusDropdown = false;
		statusTrigger?.focus();
		loadPortfolios();
	}

	function selectCategory(value: string) {
		categoryFilter = value;
		showCategoryDropdown = false;
		categoryTrigger?.focus();
		loadPortfolios();
	}

	function toggleActionMenu(id: string, event: MouseEvent) {
		actionMenuTrigger = event.currentTarget as HTMLElement;
		showActionMenu = showActionMenu === id ? null : id;
	}

	// Anchored menus: Escape closes the open one and returns focus to its trigger.
	// (The add/view/confirm dialogs handle their own Escape via use:modal.)
	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		if (showStatusDropdown) {
			showStatusDropdown = false;
			statusTrigger?.focus();
		} else if (showCategoryDropdown) {
			showCategoryDropdown = false;
			categoryTrigger?.focus();
		} else if (showActionMenu) {
			showActionMenu = null;
			actionMenuTrigger?.focus();
		}
	}

	function handleView(portfolio: any) {
		viewingPortfolio = portfolio;
		showViewModal = true;
		showActionMenu = null;
	}

	function handleEdit(portfolio: any) {
		editingPortfolio = portfolio;
		showModal = true;
		showActionMenu = null;
	}

	function handleSuccess() {
		showModal = false;
		editingPortfolio = null;
		loadPortfolios();
	}

	$: if (!showModal) editingPortfolio = null;

	function promptDelete(portfolio: any) {
		deleteTarget = portfolio;
		deleteError = '';
		showDeleteConfirm = true;
		showActionMenu = null;
	}

	async function confirmDelete() {
		if (!deleteTarget) return;
		deleting = true;
		deleteError = '';
		try {
			await archiveSpeakerPortfolio(deleteTarget._id);
			const title = deleteTarget.title;
			portfolios = portfolios.filter((p) => p._id !== deleteTarget._id);
			showDeleteConfirm = false;
			deleteTarget = null;
			toast.success(title ? `“${title}” archived.` : 'Entry archived.');
		} catch (e: any) {
			// Keep the dialog open so the user sees why and can retry.
			deleteError = e?.message || "Couldn't archive this entry. Please try again.";
		} finally {
			deleting = false;
		}
	}

	function promptDuplicate(portfolio: any) {
		duplicateTarget = portfolio;
		duplicateError = '';
		showDuplicateConfirm = true;
		showActionMenu = null;
	}

	async function confirmDuplicate() {
		if (!duplicateTarget) return;
		duplicating = true;
		duplicateError = '';
		try {
			await duplicateSpeakerPortfolio(duplicateTarget._id);
			showDuplicateConfirm = false;
			duplicateTarget = null;
			toast.success('Copy created as a draft.');
			await loadPortfolios();
		} catch (e: any) {
			duplicateError = e?.message || "Couldn't duplicate this entry. Please try again.";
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
			{#if photoUrl}
				<img src={photoUrl} alt="" class="h-10 w-10 rounded-2xl object-cover ring-1 ring-black/8 shadow-xs" />
			{:else}
				<div class="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#EC4899] to-[#8B5CF6] text-white shadow-xs ring-1 ring-white/40">
					<Icon icon="solar:microphone-3-bold-duotone" class="h-5 w-5" aria-hidden="true" />
				</div>
			{/if}
			<div>
				<p class="text-[11px] font-semibold tracking-wider text-[#6E6B7B] uppercase">Portfolio</p>
				{#if profileError}
					<h1 class="sr-only">Portfolio</h1>
					<InlineRetry compact message="Couldn't load your speaker profile." onRetry={loadProfile} />
				{:else}
					<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">{speakerName}</h1>
				{/if}
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2.5">
			<button
				type="button"
				on:click={() => { editingPortfolio = null; showModal = true; }}
				class="inline-flex items-center gap-2 rounded-full bg-[#17161E] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#2A2836] active:scale-[0.98]"
			>
				<Icon icon="mdi:plus" class="h-4 w-4" aria-hidden="true" />
				Add New Engagement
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
		<h2 class="text-lg font-bold tracking-tight text-[#17161E]">My Speaking Portfolio</h2>
		<div class="flex flex-wrap items-center gap-2">
			<!-- Search -->
			<div class="relative flex h-9 w-full items-center rounded-full border border-black/8 bg-white/85 shadow-[0_1px_2px_rgba(19,21,23,0.03)] backdrop-blur-sm transition focus-within:border-black/20 sm:w-60">
				<Icon icon="mdi:magnify" class="absolute left-3.5 h-4 w-4 text-[#8E8B99]" aria-hidden="true" />
				<input
					type="text"
					placeholder="Search portfolio entries..."
					aria-label="Search portfolio entries"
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
					aria-expanded={showStatusDropdown}
					aria-controls="speaker-portfolio-status-options"
					on:click={() => { showStatusDropdown = !showStatusDropdown; showCategoryDropdown = false; }}
					class="flex h-9 items-center gap-2 rounded-full border border-black/8 bg-white/85 px-3.5 text-xs font-medium text-[#3B3846] shadow-[0_1px_2px_rgba(19,21,23,0.03)] backdrop-blur-sm transition hover:bg-white"
				>
					<Icon icon="mdi:filter-variant" class="h-3.5 w-3.5 text-[#6E6B7B]" aria-hidden="true" />
					{statusFilter ? statusOptions.find(s => s.value === statusFilter)?.label : 'Status'}
					<Icon icon="mdi:chevron-down" class="h-3.5 w-3.5 text-[#6E6B7B]" aria-hidden="true" />
				</button>
				{#if showStatusDropdown}
					<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showStatusDropdown = false)} aria-label="Close status filter"></button>
					<div id="speaker-portfolio-status-options" class="absolute left-0 z-50 mt-1.5 w-44 rounded-2xl border border-white/90 bg-white/95 p-1.5 shadow-xl backdrop-blur-xl sm:left-auto sm:right-0">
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
			<!-- Category Filter -->
			<div class="relative">
				<button
					type="button"
					bind:this={categoryTrigger}
					aria-expanded={showCategoryDropdown}
					aria-controls="speaker-portfolio-category-options"
					on:click={() => { showCategoryDropdown = !showCategoryDropdown; showStatusDropdown = false; }}
					class="flex h-9 items-center gap-2 rounded-full border border-black/8 bg-white/85 px-3.5 text-xs font-medium text-[#3B3846] shadow-[0_1px_2px_rgba(19,21,23,0.03)] backdrop-blur-sm transition hover:bg-white"
				>
					{categoryFilter || 'Category'}
					<Icon icon="mdi:chevron-down" class="h-3.5 w-3.5 text-[#6E6B7B]" aria-hidden="true" />
				</button>
				{#if showCategoryDropdown}
					<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showCategoryDropdown = false)} aria-label="Close category filter"></button>
					<div id="speaker-portfolio-category-options" class="absolute right-0 z-50 mt-1.5 w-48 rounded-2xl border border-white/90 bg-white/95 p-1.5 shadow-xl backdrop-blur-xl">
						{#each categoryOptions as opt}
							<button
								type="button"
								aria-pressed={categoryFilter === opt.value}
								on:click={() => selectCategory(opt.value)}
								class="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs transition hover:bg-black/5 {categoryFilter === opt.value ? 'bg-black/5 font-semibold text-[#17161E]' : 'text-[#3B3846]'}"
							>
								{opt.label}
								{#if categoryFilter === opt.value}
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
			message="Couldn't load your portfolio entries."
			detail="Your entries are safe. Check your connection and try again."
			onRetry={loadPortfolios}
		/>

	{:else if portfolios.length === 0}
		<!-- Empty State -->
		<div class="flex flex-col items-center justify-center rounded-3xl border border-white/85 bg-white/80 py-16 text-center shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md">
			<div class="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EC4899]/10 text-[#DB2777]">
				<Icon icon="mdi:microphone-variant" class="h-8 w-8" aria-hidden="true" />
			</div>
			<h3 class="mb-1 text-base font-bold text-[#17161E]">No Portfolio Entries Yet</h3>
			<p class="mb-6 max-w-[290px] text-xs leading-relaxed text-[#6E6B7B]">
				Start showcasing your speaking engagements to event organizers. Add your first portfolio entry to get discovered.
			</p>
			<button
				type="button"
				on:click={() => { editingPortfolio = null; showModal = true; }}
				class="inline-flex items-center gap-2 rounded-full bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#2A2836] active:scale-[0.98]"
			>
				<Icon icon="mdi:plus" class="h-4 w-4" aria-hidden="true" />
				Add Your First Engagement
			</button>
		</div>

	{:else}
		<!-- Grid View -->
		{#if viewMode === 'grid'}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each portfolios as portfolio (portfolio._id)}
					<div class="group relative rounded-2xl border border-white/85 bg-white/88 p-3.5 shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md transition-all hover:shadow-md">
						<!-- Image -->
						<div class="relative mb-3 h-[180px] overflow-hidden rounded-xl bg-black/5">
							{#if portfolio.media?.[0]?.url}
								<img src={portfolio.media[0].url} alt={portfolio.title} class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center">
									<Icon icon="mdi:microphone-variant" class="h-12 w-12 text-gray-300" />
								</div>
							{/if}
							<span class="absolute right-2 top-2 rounded-full px-2 py-0.5 text-xs font-medium {statusStyles[portfolio.status] || 'bg-gray-100 text-gray-600'}">
								{portfolio.status}
							</span>
						</div>

						<!-- Text -->
						<h3 class="text-sm font-semibold leading-tight text-gray-900 line-clamp-2">{portfolio.title}</h3>
						<p class="mt-1 text-xs text-gray-500 line-clamp-1">{portfolio.description || ''}</p>
						<div class="mt-1 flex items-center gap-2">
							{#if portfolio.category}
								<span class="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-600">{portfolio.category}</span>
							{/if}
							{#if portfolio.createdAt}
								<span class="text-[10px] text-gray-400">{timeAgo(portfolio.createdAt)}</span>
							{/if}
						</div>

						<!-- Actions -->
						<div class="mt-3 flex items-center gap-2">
							<button type="button" on:click={() => handleView(portfolio)} class="flex items-center gap-1 rounded-md bg-black px-3 py-1.5 text-[10px] font-bold text-white">
								<Icon icon="mdi:eye-outline" class="h-3 w-3" aria-hidden="true" /> View
							</button>
							<button type="button" on:click={() => handleEdit(portfolio)} class="flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-[10px] font-bold text-gray-600 hover:bg-gray-50">
								<Icon icon="mdi:pencil-outline" class="h-3 w-3" aria-hidden="true" /> Edit
							</button>
							{#if speakerProfileSlug && portfolio.slug && portfolio.isPublic}
								<a href="/s/{speakerProfileSlug}/{portfolio.slug}" target="_blank" rel="noopener noreferrer"
									aria-label="Open the public page for {portfolio.title} (new tab)"
									class="flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1.5 text-[10px] font-bold text-[#5D646F] hover:bg-gray-50">
									<Icon icon="mdi:open-in-new" class="h-3 w-3" aria-hidden="true" />
								</a>
							{/if}
							<div class="relative ml-auto">
								<button
									type="button"
									aria-label="More actions for {portfolio.title}"
									aria-expanded={showActionMenu === portfolio._id}
									aria-controls="speaker-portfolio-actions-{portfolio._id}"
									on:click={(e) => toggleActionMenu(portfolio._id, e)}
									class="rounded p-1 hover:bg-gray-100"
								>
									<Icon icon="mdi:dots-horizontal" class="h-4 w-4 text-gray-400" aria-hidden="true" />
								</button>
								{#if showActionMenu === portfolio._id}
									<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showActionMenu = null)} aria-label="Close menu"></button>
									<div id="speaker-portfolio-actions-{portfolio._id}" class="absolute right-0 bottom-full z-50 mb-1 w-36 rounded-lg border bg-white p-1 shadow-lg">
										<button type="button" on:click={() => promptDuplicate(portfolio)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs hover:bg-gray-50">
											<Icon icon="mdi:content-duplicate" class="h-3.5 w-3.5 text-gray-500" aria-hidden="true" /> Duplicate
										</button>
										<button type="button" on:click={() => promptDelete(portfolio)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs text-red-500 hover:bg-red-50">
											<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Archive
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
				{#each portfolios as portfolio (portfolio._id)}
					<div class="flex flex-col gap-3 rounded-xl border border-gray-100 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
						<!-- Image -->
						<div class="relative h-24 w-full shrink-0 overflow-hidden rounded-lg bg-gray-100 sm:h-20 sm:w-20">
							{#if portfolio.media?.[0]?.url}
								<img src={portfolio.media[0].url} alt={portfolio.title} class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center">
									<Icon icon="mdi:microphone-variant" class="h-8 w-8 text-gray-300" />
								</div>
							{/if}
							<span class="absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-medium sm:hidden {statusStyles[portfolio.status] || 'bg-gray-100 text-gray-600'}">
								{portfolio.status}
							</span>
						</div>

						<!-- Info -->
						<div class="flex-1 min-w-0">
							<h3 class="text-sm font-semibold text-gray-900 truncate">{portfolio.title}</h3>
							<p class="text-xs text-gray-500 truncate">{portfolio.description || ''}</p>
							<div class="mt-1 flex items-center gap-2">
								{#if portfolio.category}
									<span class="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-600">{portfolio.category}</span>
								{/if}
								<span class="hidden rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline {statusStyles[portfolio.status] || 'bg-gray-100 text-gray-600'}">
									{portfolio.status}
								</span>
								{#if portfolio.createdAt}
									<span class="text-[10px] text-gray-400">{timeAgo(portfolio.createdAt)}</span>
								{/if}
							</div>
						</div>

						<!-- Actions -->
						<div class="flex items-center gap-2 shrink-0">
							<button type="button" on:click={() => handleView(portfolio)} class="flex items-center gap-1 rounded-md bg-black px-3 py-1.5 text-[10px] font-bold text-white">
								<Icon icon="mdi:eye-outline" class="h-3 w-3" aria-hidden="true" /> View
							</button>
							<button type="button" on:click={() => handleEdit(portfolio)} class="flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-[10px] font-bold text-gray-600 hover:bg-gray-50">
								<Icon icon="mdi:pencil-outline" class="h-3 w-3" aria-hidden="true" /> Edit
							</button>
							<div class="relative">
								<button
									type="button"
									aria-label="More actions for {portfolio.title}"
									aria-expanded={showActionMenu === portfolio._id}
									aria-controls="speaker-portfolio-list-actions-{portfolio._id}"
									on:click={(e) => toggleActionMenu(portfolio._id, e)}
									class="rounded p-1 hover:bg-gray-100"
								>
									<Icon icon="mdi:dots-horizontal" class="h-4 w-4 text-gray-400" aria-hidden="true" />
								</button>
								{#if showActionMenu === portfolio._id}
									<button type="button" tabindex="-1" class="fixed inset-0 z-40 cursor-default" on:click={() => (showActionMenu = null)} aria-label="Close menu"></button>
									<div id="speaker-portfolio-list-actions-{portfolio._id}" class="absolute right-0 bottom-full z-50 mb-1 w-36 rounded-lg border bg-white p-1 shadow-lg">
										<button type="button" on:click={() => promptDuplicate(portfolio)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs hover:bg-gray-50">
											<Icon icon="mdi:content-duplicate" class="h-3.5 w-3.5 text-gray-500" aria-hidden="true" /> Duplicate
										</button>
										<button type="button" on:click={() => promptDelete(portfolio)} class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs text-red-500 hover:bg-red-50">
											<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Archive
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

<!-- Add/Edit Portfolio Modal -->
<AddPortfolioModal bind:show={showModal} editPortfolio={editingPortfolio} onSuccess={handleSuccess} />

<!-- View Portfolio Modal -->
<ViewPortfolioModal bind:open={showViewModal} portfolio={viewingPortfolio} onEdit={handleEdit} />

<!-- Archive confirmation. DELETE /portfolio/:id sets `archived: true`; every
     products-service query then excludes the entry and there is no restore
     endpoint, so the copy must not promise one. -->
<ConfirmActionModal
	bind:show={showDeleteConfirm}
	title="Archive Engagement"
	message="Archive &quot;{deleteTarget?.title || 'this entry'}&quot;? It will be removed from your portfolio and your public speaker page. Archived entries can't be restored."
	confirmLabel={deleting ? 'Archiving...' : 'Archive Entry'}
	confirmColor="red"
	icon="mdi:trash-can-outline"
	iconColor="text-red-500"
	loading={deleting}
	errorMessage={deleteError}
	onConfirm={confirmDelete}
	onCancel={() => { deleteTarget = null; deleteError = ''; }}
/>

<!-- Duplicate Confirmation Modal -->
<ConfirmActionModal
	bind:show={showDuplicateConfirm}
	title="Duplicate Engagement"
	message="This will create a copy of &quot;{duplicateTarget?.title || 'this entry'}&quot; with all details. The duplicate will be created as a draft."
	confirmLabel={duplicating ? 'Duplicating...' : 'Duplicate Entry'}
	confirmColor="black"
	icon="mdi:content-duplicate"
	iconColor="text-gray-600"
	loading={duplicating}
	errorMessage={duplicateError}
	onConfirm={confirmDuplicate}
	onCancel={() => { duplicateTarget = null; duplicateError = ''; }}
/>
