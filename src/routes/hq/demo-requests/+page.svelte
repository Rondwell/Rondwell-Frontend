<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		addDemoNote,
		assignDemo,
		exportDemoRequestsCsv,
		getDemoOverview,
		getDemoRequest,
		getDemoRequests,
		getVisitorOverview,
		updateDemoStatus,
		type DemoDateRange,
		type DemoOverview,
		type DemoRequestItem,
		type DemoRequestsPage,
		type DemoRequestStatus,
		type VisitorOverview
	} from '$lib/services/adminDemoRequests.services';
	import { adminRbac, hasAdminPermission } from '$lib/stores/adminRbac.store';
	import { toast } from '$lib/stores/toast.store';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import { modal } from '$lib/actions/modal';
	import { rowClick } from '$lib/actions/rowClick';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import PromptModal from '$lib/components/PromptModal.svelte';
	import ModuleGuard from '$lib/components/hq/ModuleGuard.svelte';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';

	type TabKey = 'overview' | 'requests' | 'traffic';

	const STATUS_OPTIONS: DemoRequestStatus[] = [
		'NEW',
		'CONTACTED',
		'QUALIFIED',
		'SCHEDULED',
		'WON',
		'LOST',
		'SPAM'
	];

	const SOURCE_OPTIONS = [
		{ id: 'REQUEST_DEMO_PAGE', label: 'Request a Demo page' },
		{ id: 'CONTACT_PAGE', label: 'Contact page' },
		{ id: 'PRICING_PAGE', label: 'Pricing page' },
		{ id: 'EDGE_PANEL', label: 'Edge panel' },
		{ id: 'FOOTER', label: 'Footer' },
		{ id: 'OTHER', label: 'Other' }
	];

	const RANGE_OPTIONS: Array<{ id: DemoDateRange; label: string }> = [
		{ id: '7d', label: '7D' },
		{ id: '30d', label: '30D' },
		{ id: '90d', label: '90D' },
		{ id: '6m', label: '6M' },
		{ id: '12m', label: '12M' },
		{ id: 'all', label: 'All' }
	];

	// Option lists for CustomSelect. Built from the same source arrays as the
	// labels above so a new status/source never has to be added in two places.
	const typeSelectOptions: SelectOption[] = [
		{ value: 'ALL', label: 'All types' },
		{ value: 'DEMO', label: 'Demo request' },
		{ value: 'CONTACT', label: 'Contact message' }
	];

	const statusFilterOptions: SelectOption[] = [
		{ value: 'ALL', label: 'All statuses' },
		...STATUS_OPTIONS.map((st) => ({ value: st, label: statusLabel(st) }))
	];

	const statusChangeOptions: SelectOption[] = STATUS_OPTIONS.map((st) => ({
		value: st,
		label: statusLabel(st)
	}));

	const sourceFilterOptions: SelectOption[] = [
		{ value: 'ALL', label: 'All sources' },
		...SOURCE_OPTIONS.map((src) => ({ value: src.id, label: src.label }))
	];

	const LOST_REASON_PRESETS = [
		'Budget / pricing',
		'Chose a competitor',
		'No response after follow-ups',
		'Not a fit for Rondwell',
		'Timing — revisit later'
	];

	let activeTab: TabKey = 'overview';

	// ── Overview tab ───────────────────────────────────────────────────────
	let range: DemoDateRange = '30d';
	let overview: DemoOverview | null = null;
	let overviewLoading = true;
	let overviewError = '';
	let hoveredTrendIndex: number | null = null;

	// ── Requests tab ───────────────────────────────────────────────────────
	let requestsPage: DemoRequestsPage | null = null;
	let requestsLoading = false;
	let requestsError = '';
	let requestsLoaded = false;
	let currentPage = 1;

	let searchQuery = '';
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let filterType = 'ALL';
	let filterStatus = 'ALL';
	let filterSource = 'ALL';
	let dateFrom = '';
	let dateTo = '';

	// ── Traffic tab ────────────────────────────────────────────────────────
	let visitors: VisitorOverview | null = null;
	let visitorsLoading = false;
	let visitorsError = '';
	let visitorsLoaded = false;
	let hoveredVisitorIndex: number | null = null;

	// ── Detail drawer ──────────────────────────────────────────────────────
	let selected: DemoRequestItem | null = null;
	let drawerLoading = false;
	let draftStatus: DemoRequestStatus = 'NEW';
	let statusNote = '';
	let lostReason = '';
	let statusSaving = false;
	let statusFieldError = '';

	let notePromptOpen = false;
	let noteSaving = false;
	let noteError = '';

	let assignConfirmOpen = false;
	let assignSaving = false;
	let assignError = '';

	let exporting = false;

	$: canManage = hasAdminPermission($adminRbac, 'demos.manage');
	$: canExport = hasAdminPermission($adminRbac, 'demos.export');
	$: currentAdmin = $adminRbac.admin;
	$: busyDrawer = statusSaving || noteSaving || assignSaving;

	// Trend geometry (hand-rolled SVG — HQ has no chart library and must not get one).
	$: demoTrend = overview?.trend ?? [];
	$: demoTrendMax = Math.max(1, ...demoTrend.map((p) => Number(p.total) || 0));
	$: visitorTrend = visitors?.trend ?? [];
	$: visitorTrendMax = Math.max(1, ...visitorTrend.map((p) => Number(p.pageViews) || 0));
	$: statusBreakdown = overview?.byStatus ?? [];
	$: statusBreakdownTotal = statusBreakdown.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
	$: sourceBreakdown = overview?.bySource ?? [];
	$: sourceBreakdownMax = Math.max(1, ...sourceBreakdown.map((s) => Number(s.count) || 0));
	$: deviceSplit = visitors?.byDevice ?? [];
	$: deviceSplitTotal = deviceSplit.reduce((sum, d) => sum + (Number(d.count) || 0), 0);

	onMount(() => {
		void loadOverview();
		const deepLinkId = $page.url.searchParams.get('id');
		if (deepLinkId) {
			activeTab = 'requests';
			void loadRequests(1);
			void openDrawerById(deepLinkId);
		}
	});

	/* ── Loaders ───────────────────────────────────────────────────────── */

	async function loadOverview() {
		overviewLoading = true;
		overviewError = '';
		try {
			overview = await getDemoOverview(range);
		} catch (e: any) {
			overviewError = cleanErrorMessage(e?.message || 'Failed to load demo analytics');
			overview = null;
		} finally {
			overviewLoading = false;
		}
	}

	async function loadRequests(pageNum = 1) {
		requestsLoading = true;
		requestsError = '';
		currentPage = pageNum;
		try {
			requestsPage = await getDemoRequests({
				page: currentPage,
				limit: 20,
				search: searchQuery,
				requestType: filterType,
				status: filterStatus,
				source: filterSource,
				from: dateFrom || undefined,
				to: dateTo || undefined
			});
			requestsLoaded = true;
		} catch (e: any) {
			requestsError = cleanErrorMessage(e?.message || 'Failed to load demo requests');
			requestsPage = null;
		} finally {
			requestsLoading = false;
		}
	}

	async function loadVisitors() {
		visitorsLoading = true;
		visitorsError = '';
		try {
			visitors = await getVisitorOverview(range);
			visitorsLoaded = true;
		} catch (e: any) {
			visitorsError = cleanErrorMessage(e?.message || 'Failed to load visitor analytics');
			visitors = null;
		} finally {
			visitorsLoading = false;
		}
	}

	function retryRequests() {
		return loadRequests(currentPage);
	}

	/* ── Tab / filter plumbing ─────────────────────────────────────────── */

	function switchTab(tab: TabKey) {
		activeTab = tab;
		if (tab === 'requests' && !requestsLoaded && !requestsLoading) {
			void loadRequests(1);
		} else if (tab === 'traffic' && !visitorsLoaded && !visitorsLoading) {
			void loadVisitors();
		}
	}

	function handleRangeChange(next: DemoDateRange) {
		range = next;
		hoveredTrendIndex = null;
		hoveredVisitorIndex = null;
		if (activeTab === 'traffic') {
			void loadVisitors();
		} else {
			void loadOverview();
			if (visitorsLoaded) visitorsLoaded = false;
		}
	}

	function handleSearchInput() {
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			void loadRequests(1);
		}, 300);
	}

	function resetFilters() {
		searchQuery = '';
		filterType = 'ALL';
		filterStatus = 'ALL';
		filterSource = 'ALL';
		dateFrom = '';
		dateTo = '';
		void loadRequests(1);
	}

	function jumpToStatus(status: string) {
		filterStatus = status;
		filterType = 'ALL';
		activeTab = 'requests';
		void loadRequests(1);
	}

	/* ── Drawer ────────────────────────────────────────────────────────── */

	function openDrawer(item: DemoRequestItem) {
		selected = item;
		draftStatus = item.status;
		statusNote = '';
		lostReason = item.lostReason || '';
		statusFieldError = '';
		noteError = '';
		assignError = '';
	}

	async function openDrawerById(id: string) {
		drawerLoading = true;
		try {
			const item = await getDemoRequest(id);
			openDrawer(item);
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Could not open that demo request'));
		} finally {
			drawerLoading = false;
		}
	}

	function closeDrawer() {
		if (busyDrawer) return;
		selected = null;
		statusFieldError = '';
	}

	function applyUpdated(updated: DemoRequestItem) {
		selected = updated;
		draftStatus = updated.status;
		lostReason = updated.lostReason || '';
		if (requestsPage) {
			requestsPage = {
				...requestsPage,
				items: requestsPage.items.map((r) => (r._id === updated._id ? updated : r))
			};
		}
	}

	async function saveStatus() {
		if (!selected || !canManage || statusSaving) return;
		statusFieldError = '';

		if (draftStatus === 'LOST' && !lostReason.trim()) {
			statusFieldError = 'A lost reason is required before marking this request lost.';
			return;
		}

		statusSaving = true;
		try {
			const updated = await updateDemoStatus(selected._id, {
				status: draftStatus,
				note: statusNote.trim() || undefined,
				lostReason: draftStatus === 'LOST' ? lostReason.trim() : undefined
			});
			applyUpdated(updated);
			statusNote = '';
			toast.success(`Status updated to ${statusLabel(updated.status)}.`);
			void loadOverview();
		} catch (e: any) {
			const msg = cleanErrorMessage(e?.message || 'Failed to update status');
			statusFieldError = msg;
			toast.error(msg);
		} finally {
			statusSaving = false;
		}
	}

	async function submitNote(note: string) {
		if (!selected || !canManage) return;
		noteSaving = true;
		noteError = '';
		try {
			const updated = await addDemoNote(selected._id, note);
			applyUpdated(updated);
			notePromptOpen = false;
			toast.success('Note added.');
		} catch (e: any) {
			noteError = cleanErrorMessage(e?.message || 'Failed to add note');
		} finally {
			noteSaving = false;
		}
	}

	async function confirmAssignToMe() {
		if (!selected || !canManage) return;
		assignSaving = true;
		assignError = '';
		try {
			const updated = await assignDemo(selected._id, {
				adminId: currentAdmin?.id,
				name: currentAdmin?.name,
				email: currentAdmin?.email
			});
			applyUpdated(updated);
			assignConfirmOpen = false;
			toast.success('Assigned to you.');
		} catch (e: any) {
			assignError = cleanErrorMessage(e?.message || 'Failed to assign request');
		} finally {
			assignSaving = false;
		}
	}

	async function handleExportCsv() {
		if (!canExport || exporting) return;
		exporting = true;
		try {
			await exportDemoRequestsCsv({
				search: searchQuery,
				requestType: filterType,
				status: filterStatus,
				source: filterSource,
				from: dateFrom || undefined,
				to: dateTo || undefined,
				range: activeTab === 'overview' ? range : undefined
			});
			toast.success('CSV export downloaded.');
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Export failed'));
		} finally {
			exporting = false;
		}
	}

	/* ── Formatting helpers ────────────────────────────────────────────── */

	function statusLabel(status: string): string {
		switch (status) {
			case 'NEW':
				return 'New';
			case 'CONTACTED':
				return 'Contacted';
			case 'QUALIFIED':
				return 'Qualified';
			case 'SCHEDULED':
				return 'Scheduled';
			case 'WON':
				return 'Won';
			case 'LOST':
				return 'Lost';
			case 'SPAM':
				return 'Spam';
			default:
				return status || '—';
		}
	}

	function statusPillClass(status: string): string {
		switch (status) {
			case 'NEW':
				return 'bg-indigo-50 text-indigo-700';
			case 'CONTACTED':
				return 'bg-sky-50 text-sky-700';
			case 'QUALIFIED':
				return 'bg-amber-50 text-amber-800';
			case 'SCHEDULED':
				return 'bg-purple-50 text-purple-700';
			case 'WON':
				return 'bg-emerald-50 text-emerald-700';
			case 'LOST':
				return 'bg-rose-50 text-rose-700';
			case 'SPAM':
				return 'bg-gray-100 text-gray-500';
			default:
				return 'bg-gray-100 text-gray-600';
		}
	}

	function statusBarColor(status: string): string {
		switch (status) {
			case 'NEW':
				return '#513BE2';
			case 'CONTACTED':
				return '#0EA5E9';
			case 'QUALIFIED':
				return '#F59E0B';
			case 'SCHEDULED':
				return '#DB3EC6';
			case 'WON':
				return '#059669';
			case 'LOST':
				return '#DB3E6C';
			default:
				return '#9CA3AF';
		}
	}

	function sourceLabel(source: string): string {
		const hit = SOURCE_OPTIONS.find((s) => s.id === source);
		if (hit) return hit.label;
		return (source || 'Other').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
	}

	function formatDate(iso?: string | null): string {
		if (!iso) return '—';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function formatDateTime(iso?: string | null): string {
		if (!iso) return '—';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		return d.toLocaleString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}

	function formatRelative(iso?: string | null): string {
		if (!iso) return '—';
		const t = new Date(iso).getTime();
		if (Number.isNaN(t)) return '—';
		const mins = Math.floor((Date.now() - t) / 60000);
		if (mins < 1) return 'Just now';
		if (mins < 60) return `${mins}m ago`;
		const hours = Math.floor(mins / 60);
		if (hours < 24) return `${hours}h ago`;
		const days = Math.floor(hours / 24);
		if (days < 14) return `${days}d ago`;
		return formatDate(iso);
	}

	function formatResponseTime(hours: number | null | undefined): string {
		if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
		const h = Number(hours);
		if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
		if (h < 48) return `${h.toFixed(1)}h`;
		return `${(h / 24).toFixed(1)}d`;
	}

	function pct(part: number, whole: number): number {
		if (!whole) return 0;
		return Math.round((part / whole) * 100);
	}
</script>

<svelte:head>
	<title>Demo Requests | Rondwell HQ</title>
</svelte:head>

<ModuleGuard currentPath={$page.url.pathname}>
	<div class="w-full min-w-0 space-y-6">
		<!-- Header -->
		<div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
			<div>
				<h1 class="text-2xl font-semibold text-[#17161E] sm:text-3xl">Demo Requests</h1>
				<p class="mt-1 text-xs text-[#5F5C6D] sm:text-sm">
					Inbound demo and contact enquiries, pipeline status, and cookieless marketing-site traffic.
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<div class="flex items-center rounded-xl border border-gray-200 bg-white p-1">
					{#each RANGE_OPTIONS as opt}
						<button
							type="button"
							on:click={() => handleRangeChange(opt.id)}
							class="min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-medium transition
								{range === opt.id ? 'bg-[#17161E] text-white' : 'text-[#5F5C6D] hover:text-[#17161E]'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>

				{#if canExport}
					<button
						type="button"
						disabled={exporting}
						on:click={handleExportCsv}
						class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#3D3A49] shadow-2xs transition hover:bg-gray-50 disabled:opacity-50"
					>
						<svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
							<path
								d="M10 3v10m0 0l-3.5-3.5M10 13l3.5-3.5M4 15.5h12"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
						{exporting ? 'Exporting…' : 'Export CSV'}
					</button>
				{/if}
			</div>
		</div>

		<!-- Tabs -->
		<div class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-gray-200 pb-px">
			<button
				type="button"
				on:click={() => switchTab('overview')}
				class="min-h-[44px] flex-shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition
					{activeTab === 'overview'
					? 'border-[#513BE2] text-[#17161E]'
					: 'border-transparent text-[#5F5C6D] hover:text-[#17161E]'}"
			>
				Overview
			</button>
			<button
				type="button"
				on:click={() => switchTab('requests')}
				class="flex min-h-[44px] flex-shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition
					{activeTab === 'requests'
					? 'border-[#513BE2] text-[#17161E]'
					: 'border-transparent text-[#5F5C6D] hover:text-[#17161E]'}"
			>
				<span>Requests</span>
				{#if (overview?.newCount ?? 0) > 0}
					<span class="rounded-full bg-[#DB3E6C]/10 px-2 py-0.5 text-[11px] font-semibold text-[#DB3E6C]">
						{overview?.newCount}
					</span>
				{/if}
			</button>
			<button
				type="button"
				on:click={() => switchTab('traffic')}
				class="min-h-[44px] flex-shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition
					{activeTab === 'traffic'
					? 'border-[#513BE2] text-[#17161E]'
					: 'border-transparent text-[#5F5C6D] hover:text-[#17161E]'}"
			>
				Traffic
			</button>
		</div>

		{#if activeTab === 'overview'}
			<!-- ─────────────── TAB 1: OVERVIEW ─────────────── -->
			{#if overviewLoading}
				<div class="space-y-4">
					<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
						{#each Array(6) as _unused}
							<div class="h-24 animate-pulse rounded-2xl bg-white"></div>
						{/each}
					</div>
					<div class="h-64 animate-pulse rounded-2xl bg-white"></div>
					<div class="h-56 animate-pulse rounded-2xl bg-white"></div>
				</div>
			{:else if !overview}
				<InlineRetry
					message="Demo analytics unavailable"
					detail={overviewError}
					onRetry={loadOverview}
				/>
			{:else}
				<!-- KPI cards -->
				<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
					<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
						<p class="text-xs text-[#5F5C6D]">Total requests</p>
						<p class="mt-1 text-2xl font-bold text-[#17161E]">{overview.total.toLocaleString()}</p>
						<p class="mt-1 text-[11px] text-[#7A7787]">
							{overview.demoCount} demo · {overview.contactCount} contact
						</p>
					</div>

					<button
						type="button"
						on:click={() => jumpToStatus('NEW')}
						class="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 text-left transition hover:bg-indigo-50"
					>
						<p class="text-xs font-medium text-[#513BE2]">New</p>
						<p class="mt-1 text-2xl font-bold text-[#513BE2]">{overview.newCount.toLocaleString()}</p>
						<p class="mt-1 text-[11px] font-medium text-[#513BE2]/80">Triage inbox →</p>
					</button>

					<button
						type="button"
						on:click={() => jumpToStatus('SCHEDULED')}
						class="rounded-2xl border border-gray-100 bg-white p-4 text-left transition hover:bg-gray-50"
					>
						<p class="text-xs text-[#5F5C6D]">Scheduled</p>
						<p class="mt-1 text-2xl font-bold text-[#17161E]">
							{overview.scheduledCount.toLocaleString()}
						</p>
						<p class="mt-1 text-[11px] text-[#7A7787]">Demos booked</p>
					</button>

					<button
						type="button"
						on:click={() => jumpToStatus('WON')}
						class="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 text-left transition hover:bg-emerald-50"
					>
						<p class="text-xs font-medium text-emerald-700">Won</p>
						<p class="mt-1 text-2xl font-bold text-emerald-700">
							{overview.wonCount.toLocaleString()}
						</p>
						<p class="mt-1 text-[11px] text-emerald-600/80">{overview.lostCount} lost</p>
					</button>

					<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
						<p class="text-xs text-[#5F5C6D]">Conversion rate</p>
						<p class="mt-1 text-2xl font-bold text-[#17161E]">{overview.conversionRatePct}%</p>
						<p class="mt-1 text-[11px] text-[#7A7787]">Requests → won</p>
					</div>

					<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
						<p class="text-xs text-[#5F5C6D]">Avg response time</p>
						<p class="mt-1 text-2xl font-bold text-[#17161E]">
							{formatResponseTime(overview.avgResponseHours)}
						</p>
						<p class="mt-1 text-[11px] text-[#7A7787]">
							{overview.unassignedCount} unassigned
						</p>
					</div>
				</div>

				<!-- Funnel / status breakdown -->
				<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 class="text-sm font-semibold text-[#17161E]">Pipeline by status</h2>
							<p class="text-xs text-[#7A7787]">
								New → Contacted → Qualified → Scheduled → Won / Lost
							</p>
						</div>
						<span class="text-xs text-[#7A7787]">{statusBreakdownTotal.toLocaleString()} records</span>
					</div>

					{#if statusBreakdownTotal > 0}
						<div class="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-gray-100">
							{#each statusBreakdown as seg}
								{#if seg.count > 0}
									<div
										class="h-full"
										style="width: {pct(seg.count, statusBreakdownTotal)}%; background-color: {statusBarColor(String(seg.status))};"
										title="{statusLabel(String(seg.status))}: {seg.count}"
									></div>
								{/if}
							{/each}
						</div>

						<div class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
							{#each statusBreakdown as seg}
								<button
									type="button"
									on:click={() => jumpToStatus(String(seg.status))}
									class="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-gray-100 px-3 py-2 text-left transition hover:bg-gray-50"
								>
									<span class="flex min-w-0 items-center gap-1.5">
										<span
											class="h-2 w-2 flex-shrink-0 rounded-full"
											style="background-color: {statusBarColor(String(seg.status))};"
										></span>
										<span class="truncate text-[11px] font-medium text-[#3D3A49]">
											{statusLabel(String(seg.status))}
										</span>
									</span>
									<span class="text-xs font-bold text-[#17161E]">{seg.count}</span>
								</button>
							{/each}
						</div>
					{:else}
						<p class="py-10 text-center text-xs text-[#7A7787]">
							No demo or contact requests in this date range yet.
						</p>
					{/if}
				</div>

				<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
					<!-- Trend sparkline -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs lg:col-span-8">
						<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
							<div>
								<h2 class="text-sm font-semibold text-[#17161E]">Request volume trend</h2>
								<p class="text-xs text-[#7A7787]">Submissions per period, split by demo and contact</p>
							</div>
							{#if hoveredTrendIndex !== null && demoTrend[hoveredTrendIndex]}
								<div class="rounded-lg bg-[#17161E] px-3 py-1.5 text-xs text-white">
									<span class="font-semibold">{demoTrend[hoveredTrendIndex].period}</span>
									· {demoTrend[hoveredTrendIndex].total} total ({demoTrend[hoveredTrendIndex].demos} demo
									/ {demoTrend[hoveredTrendIndex].contacts} contact)
								</div>
							{/if}
						</div>

						{#if demoTrend.length > 0}
							{@const w = 640}
							{@const h = 200}
							{@const padX = 34}
							{@const padY = 18}
							{@const plotW = w - padX * 2}
							{@const plotH = h - padY * 2 - 16}
							{@const yFor = (v: number) => padY + (1 - (Number(v) || 0) / demoTrendMax) * plotH}
							{@const xFor = (i: number) =>
								demoTrend.length === 1
									? padX + plotW / 2
									: padX + (i / (demoTrend.length - 1)) * plotW}
							{@const linePoints = demoTrend
								.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.total).toFixed(1)}`)
								.join(' ')}
							{@const areaPoints = `${padX},${(padY + plotH).toFixed(1)} ${linePoints} ${(demoTrend.length === 1 ? padX + plotW / 2 : padX + plotW).toFixed(1)},${(padY + plotH).toFixed(1)}`}

							<div class="w-full overflow-x-auto">
								<svg viewBox="0 0 {w} {h}" class="h-[200px] w-full min-w-[420px]">
									<defs>
										<linearGradient id="demoTrendFill" x1="0" y1="0" x2="0" y2="1">
											<stop offset="0%" stop-color="#513BE2" stop-opacity="0.22" />
											<stop offset="100%" stop-color="#513BE2" stop-opacity="0" />
										</linearGradient>
									</defs>

									{#each [0, 0.5, 1] as frac}
										{@const tickValue = Math.round(demoTrendMax * (1 - frac))}
										<line
											x1={padX}
											y1={padY + frac * plotH}
											x2={w - padX}
											y2={padY + frac * plotH}
											stroke="#F1F5F9"
											stroke-width="1"
										/>
										<text x="2" y={padY + frac * plotH + 3} class="fill-gray-400 text-[10px]">
											{tickValue}
										</text>
									{/each}

									{#if demoTrend.length > 1}
										<polygon fill="url(#demoTrendFill)" points={areaPoints} />
										<polyline
											fill="none"
											stroke="#513BE2"
											stroke-width="2.5"
											stroke-linecap="round"
											stroke-linejoin="round"
											points={linePoints}
										/>
									{/if}

									{#each demoTrend as pt, i}
										<!-- Hover drives only the visual tooltip; the label carries the same data for assistive tech. -->
										<g
											role="img"
											aria-label="{pt.period}: {pt.total} requests, {pt.demos} demo, {pt.contacts} contact"
											on:mouseenter={() => (hoveredTrendIndex = i)}
											on:mouseleave={() => (hoveredTrendIndex = null)}
											class="cursor-pointer"
										>
											<circle
												cx={xFor(i)}
												cy={yFor(pt.total)}
												r={hoveredTrendIndex === i ? 6 : 4}
												fill="#FFFFFF"
												stroke="#513BE2"
												stroke-width="2.5"
											/>
											{#if demoTrend.length <= 10 || i === 0 || i === demoTrend.length - 1 || i % Math.ceil(demoTrend.length / 6) === 0}
												<text
													x={xFor(i)}
													y={h - 4}
													text-anchor="middle"
													class="fill-gray-400 text-[9px]"
												>
													{pt.period}
												</text>
											{/if}
										</g>
									{/each}
								</svg>
							</div>
						{:else}
							<div class="flex h-[200px] items-center justify-center text-xs text-[#7A7787]">
								The trend line appears once requests start arriving.
							</div>
						{/if}
					</div>

					<!-- Source breakdown -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs lg:col-span-4">
						<h2 class="text-sm font-semibold text-[#17161E]">Where requests come from</h2>
						<p class="mb-4 text-xs text-[#7A7787]">Submission source across the marketing site</p>

						{#if sourceBreakdown.length > 0}
							<ul class="space-y-3">
								{#each sourceBreakdown as src}
									<li>
										<div class="flex items-center justify-between gap-2 text-xs">
											<span class="truncate font-medium text-[#3D3A49]">
												{sourceLabel(String(src.source))}
											</span>
											<span class="flex-shrink-0 font-bold text-[#17161E]">{src.count}</span>
										</div>
										<div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
											<div
												class="h-full rounded-full bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2]"
												style="width: {pct(Number(src.count) || 0, sourceBreakdownMax)}%;"
											></div>
										</div>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="py-8 text-center text-xs text-[#7A7787]">No source attribution yet</p>
						{/if}
					</div>
				</div>
			{/if}
		{:else if activeTab === 'requests'}
			<!-- ─────────────── TAB 2: REQUESTS ─────────────── -->
			<div class="space-y-4">
				<!-- Filter bar -->
				<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
					<div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
						<div class="w-full lg:max-w-sm">
							<label for="demo-search" class="block text-xs font-medium text-[#3D3A49]">Search</label>
							<input
								id="demo-search"
								type="search"
								bind:value={searchQuery}
								on:input={handleSearchInput}
								placeholder="Name, email, company or reference…"
								class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 bg-[#FAF9FC] px-3.5 py-2 text-base text-[#17161E] placeholder-[#7A7787] focus:border-[#513BE2] focus:bg-white focus:outline-none md:text-sm"
							/>
						</div>

						<button
							type="button"
							on:click={resetFilters}
							class="min-h-[44px] self-start rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50 lg:self-auto"
						>
							Reset filters
						</button>
					</div>

					<div class="mt-3 grid grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2 lg:grid-cols-5">
						<div>
							<span class="block text-xs font-medium text-[#3D3A49]">Type</span>
							<div class="mt-1">
								<CustomSelect
									id="demo-filter-type"
									bind:value={filterType}
									options={typeSelectOptions}
									ariaLabel="Filter by request type"
									triggerClass="w-full"
									on:change={() => void loadRequests(1)}
								/>
							</div>
						</div>

						<div>
							<span class="block text-xs font-medium text-[#3D3A49]">Status</span>
							<div class="mt-1">
								<CustomSelect
									id="demo-filter-status"
									bind:value={filterStatus}
									options={statusFilterOptions}
									ariaLabel="Filter by status"
									triggerClass="w-full"
									on:change={() => void loadRequests(1)}
								/>
							</div>
						</div>

						<div>
							<span class="block text-xs font-medium text-[#3D3A49]">Source</span>
							<div class="mt-1">
								<CustomSelect
									id="demo-filter-source"
									bind:value={filterSource}
									options={sourceFilterOptions}
									ariaLabel="Filter by source"
									triggerClass="w-full"
									on:change={() => void loadRequests(1)}
								/>
							</div>
						</div>

						<div>
							<label for="demo-filter-from" class="block text-xs font-medium text-[#3D3A49]">From</label>
							<input
								id="demo-filter-from"
								type="date"
								bind:value={dateFrom}
								on:change={() => void loadRequests(1)}
								class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-base text-[#3D3A49] focus:border-[#513BE2] focus:outline-none md:text-sm"
							/>
						</div>

						<div>
							<label for="demo-filter-to" class="block text-xs font-medium text-[#3D3A49]">To</label>
							<input
								id="demo-filter-to"
								type="date"
								bind:value={dateTo}
								on:change={() => void loadRequests(1)}
								class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-base text-[#3D3A49] focus:border-[#513BE2] focus:outline-none md:text-sm"
							/>
						</div>
					</div>
				</div>

				<!-- Results -->
				{#if requestsLoading}
					<div class="space-y-3 rounded-2xl bg-white p-6">
						{#each Array(6) as _unused}
							<div class="h-14 animate-pulse rounded-xl bg-gray-100"></div>
						{/each}
					</div>
				{:else if requestsError}
					<InlineRetry
						message="Demo requests unavailable"
						detail={requestsError}
						onRetry={retryRequests}
					/>
				{:else if requestsPage && requestsPage.items.length > 0}
					<!-- Desktop table -->
					<div class="hidden overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xs sm:block">
						<div class="overflow-x-auto">
							<table class="w-full text-left text-xs">
								<thead
									class="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold tracking-wider text-[#5F5C6D] uppercase"
								>
									<tr>
										<th class="px-4 py-3">Reference</th>
										<th class="px-4 py-3">Contact</th>
										<th class="px-4 py-3">Type</th>
										<th class="px-4 py-3">Source</th>
										<th class="px-4 py-3">Status</th>
										<th class="px-4 py-3">Owner</th>
										<th class="px-4 py-3 text-right">Submitted</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-gray-100">
									{#each requestsPage.items as item (item._id)}
										<!-- Row click is a mouse shortcut; the reference button is the accessible control. -->
										<tr use:rowClick={() => openDrawer(item)} class="transition hover:bg-gray-50/80">
											<td class="px-4 py-3.5 align-top">
												<button
													type="button"
													on:click={() => openDrawer(item)}
													aria-label="Open demo request {item.reference} from {item.name || item.email}"
													class="block text-left font-mono text-[11px] font-semibold text-[#513BE2] hover:underline"
												>
													{item.reference}
												</button>
												{#if item.company}
													<p class="mt-0.5 truncate text-[11px] text-[#7A7787]">{item.company}</p>
												{/if}
											</td>
											<td class="px-4 py-3.5 align-top">
												<p class="font-semibold text-[#17161E]">{item.name || '—'}</p>
												<p class="text-[11px] text-[#7A7787]">{item.email}</p>
											</td>
											<td class="px-4 py-3.5 align-top">
												<span
													class="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold
														{item.requestType === 'DEMO'
														? 'bg-[#513BE2]/10 text-[#513BE2]'
														: 'bg-[#DB3EC6]/10 text-[#DB3EC6]'}"
												>
													{item.requestType === 'DEMO' ? 'Demo' : 'Contact'}
												</span>
												{#if item.estimatedAttendees}
													<p class="mt-1 text-[11px] text-[#7A7787]">
														~{item.estimatedAttendees.toLocaleString()} attendees
													</p>
												{/if}
											</td>
											<td class="px-4 py-3.5 align-top">
												<p class="text-[#3D3A49]">{sourceLabel(item.source)}</p>
												{#if item.utm?.source}
													<p class="truncate text-[11px] text-[#7A7787]">utm: {item.utm.source}</p>
												{/if}
											</td>
											<td class="px-4 py-3.5 align-top">
												<span
													class="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold {statusPillClass(item.status)}"
												>
													{statusLabel(item.status)}
												</span>
											</td>
											<td class="px-4 py-3.5 align-top text-[#3D3A49]">
												{item.assignedToName || item.assignedToEmail || 'Unassigned'}
											</td>
											<td class="px-4 py-3.5 text-right align-top text-[#7A7787]">
												{formatRelative(item.createdAt)}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</div>

					<!-- Mobile cards -->
					<div class="space-y-3 sm:hidden">
						{#each requestsPage.items as item (item._id)}
							<button
								type="button"
								on:click={() => openDrawer(item)}
								class="w-full rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-2xs transition active:scale-[0.99]"
							>
								<div class="flex items-start justify-between gap-3">
									<div class="min-w-0">
										<p class="truncate text-sm font-semibold text-[#17161E]">{item.name || item.email}</p>
										<p class="truncate text-[11px] text-[#7A7787]">{item.email}</p>
									</div>
									<span
										class="flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold {statusPillClass(item.status)}"
									>
										{statusLabel(item.status)}
									</span>
								</div>

								{#if item.company || item.eventType}
									<p class="mt-2 text-xs text-[#3D3A49]">
										{item.company || '—'}{item.eventType ? ` · ${item.eventType}` : ''}
									</p>
								{/if}

								{#if item.message}
									<p class="mt-2 line-clamp-2 text-xs text-[#3D3A49]">{item.message}</p>
								{/if}

								<div
									class="mt-3 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-[#7A7787]"
								>
									<span class="font-mono">{item.reference}</span>
									<span>{formatRelative(item.createdAt)}</span>
								</div>
							</button>
						{/each}
					</div>

					<!-- Pagination -->
					{#if requestsPage.totalPages > 1}
						<div
							class="flex flex-col gap-3 rounded-xl bg-white px-4 py-3 text-xs text-[#5F5C6D] sm:flex-row sm:items-center sm:justify-between"
						>
							<span>
								Page {requestsPage.page} of {requestsPage.totalPages} ({requestsPage.total.toLocaleString()} total)
							</span>
							<div class="flex items-center gap-2">
								<button
									type="button"
									disabled={currentPage <= 1}
									on:click={() => void loadRequests(currentPage - 1)}
									class="min-h-[44px] rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-[#3D3A49] disabled:opacity-40"
								>
									Previous
								</button>
								<button
									type="button"
									disabled={currentPage >= requestsPage.totalPages}
									on:click={() => void loadRequests(currentPage + 1)}
									class="min-h-[44px] rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-[#3D3A49] disabled:opacity-40"
								>
									Next
								</button>
							</div>
						</div>
					{/if}
				{:else}
					<div class="rounded-2xl border border-gray-100 bg-white py-14 text-center">
						<p class="text-sm font-medium text-[#3D3A49]">No matching requests</p>
						<p class="mt-1 text-xs text-[#7A7787]">
							Try clearing the filters, or wait for the next inbound enquiry.
						</p>
					</div>
				{/if}
			</div>
		{:else}
			<!-- ─────────────── TAB 3: TRAFFIC ─────────────── -->
			{#if visitorsLoading}
				<div class="space-y-4">
					<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
						{#each Array(5) as _unused}
							<div class="h-24 animate-pulse rounded-2xl bg-white"></div>
						{/each}
					</div>
					<div class="h-64 animate-pulse rounded-2xl bg-white"></div>
				</div>
			{:else if !visitors}
				<InlineRetry
					message="Visitor analytics unavailable"
					detail={visitorsError}
					onRetry={loadVisitors}
				/>
			{:else}
				<div class="space-y-4">
					<p class="text-xs leading-relaxed text-[#7A7787]">
						Cookieless measurement: visitors are counted with a daily rotating hash, never a cookie or a
						raw IP address. Visitors with JavaScript disabled are not counted, so these totals read lower
						than raw server logs. Events are retained for {visitors.retentionDays || 180} days and then deleted
						automatically.
					</p>

					<!-- Visitor KPIs -->
					<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs text-[#5F5C6D]">Page views</p>
							<p class="mt-1 text-2xl font-bold text-[#17161E]">
								{visitors.pageViews.toLocaleString()}
							</p>
						</div>
						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs text-[#5F5C6D]">Unique visitors</p>
							<p class="mt-1 text-2xl font-bold text-[#17161E]">
								{visitors.uniqueVisitors.toLocaleString()}
							</p>
						</div>
						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs text-[#5F5C6D]">Sessions</p>
							<p class="mt-1 text-2xl font-bold text-[#17161E]">
								{visitors.sessions.toLocaleString()}
							</p>
						</div>
						<div class="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
							<p class="text-xs font-medium text-[#513BE2]">"Request Demo" clicks</p>
							<p class="mt-1 text-2xl font-bold text-[#513BE2]">
								{visitors.requestDemoClicks.toLocaleString()}
							</p>
							<p class="mt-1 text-[11px] text-[#513BE2]/80">
								{visitors.ctaClicks.toLocaleString()} CTA clicks total
							</p>
						</div>
						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs text-[#5F5C6D]">Click-through rate</p>
							<p class="mt-1 text-2xl font-bold text-[#17161E]">{visitors.clickThroughRatePct}%</p>
							<p class="mt-1 text-[11px] text-[#7A7787]">Views → demo CTA</p>
						</div>
					</div>

					<!-- Visitor trend -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
						<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
							<div>
								<h2 class="text-sm font-semibold text-[#17161E]">Traffic trend</h2>
								<p class="text-xs text-[#7A7787]">Page views and demo CTA clicks per period</p>
							</div>
							{#if hoveredVisitorIndex !== null && visitorTrend[hoveredVisitorIndex]}
								<div class="rounded-lg bg-[#17161E] px-3 py-1.5 text-xs text-white">
									<span class="font-semibold">{visitorTrend[hoveredVisitorIndex].period}</span>
									· {visitorTrend[hoveredVisitorIndex].pageViews} views ·
									{visitorTrend[hoveredVisitorIndex].ctaClicks} clicks
								</div>
							{/if}
						</div>

						{#if visitorTrend.length > 0}
							{@const w = 640}
							{@const h = 200}
							{@const padX = 34}
							{@const padY = 18}
							{@const plotW = w - padX * 2}
							{@const plotH = h - padY * 2 - 16}
							{@const yFor = (v: number) => padY + (1 - (Number(v) || 0) / visitorTrendMax) * plotH}
							{@const xFor = (i: number) =>
								visitorTrend.length === 1
									? padX + plotW / 2
									: padX + (i / (visitorTrend.length - 1)) * plotW}
							{@const viewsLine = visitorTrend
								.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.pageViews).toFixed(1)}`)
								.join(' ')}
							{@const clicksLine = visitorTrend
								.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.ctaClicks).toFixed(1)}`)
								.join(' ')}

							<div class="w-full overflow-x-auto">
								<svg viewBox="0 0 {w} {h}" class="h-[200px] w-full min-w-[420px]">
									{#each [0, 0.5, 1] as frac}
										{@const tickValue = Math.round(visitorTrendMax * (1 - frac))}
										<line
											x1={padX}
											y1={padY + frac * plotH}
											x2={w - padX}
											y2={padY + frac * plotH}
											stroke="#F1F5F9"
											stroke-width="1"
										/>
										<text x="2" y={padY + frac * plotH + 3} class="fill-gray-400 text-[10px]">
											{tickValue}
										</text>
									{/each}

									{#if visitorTrend.length > 1}
										<polyline
											fill="none"
											stroke="#513BE2"
											stroke-width="2.5"
											stroke-linecap="round"
											stroke-linejoin="round"
											points={viewsLine}
										/>
										<polyline
											fill="none"
											stroke="#DB3E6C"
											stroke-width="2"
											stroke-dasharray="5 4"
											stroke-linecap="round"
											stroke-linejoin="round"
											points={clicksLine}
										/>
									{/if}

									{#each visitorTrend as pt, i}
										<!-- Hover drives only the visual tooltip; the label carries the same data for assistive tech. -->
										<g
											role="img"
											aria-label="{pt.period}: {pt.pageViews} page views, {pt.uniqueVisitors} unique visitors, {pt.ctaClicks} demo CTA clicks"
											on:mouseenter={() => (hoveredVisitorIndex = i)}
											on:mouseleave={() => (hoveredVisitorIndex = null)}
											class="cursor-pointer"
										>
											<circle
												cx={xFor(i)}
												cy={yFor(pt.pageViews)}
												r={hoveredVisitorIndex === i ? 6 : 4}
												fill="#FFFFFF"
												stroke="#513BE2"
												stroke-width="2.5"
											/>
											{#if visitorTrend.length <= 10 || i === 0 || i === visitorTrend.length - 1 || i % Math.ceil(visitorTrend.length / 6) === 0}
												<text
													x={xFor(i)}
													y={h - 4}
													text-anchor="middle"
													class="fill-gray-400 text-[9px]"
												>
													{pt.period}
												</text>
											{/if}
										</g>
									{/each}
								</svg>
							</div>

							<div class="mt-2 flex items-center gap-4 text-[11px] text-[#7A7787]">
								<span class="flex items-center gap-1.5">
									<span class="h-2 w-2 rounded-full bg-[#513BE2]"></span> Page views
								</span>
								<span class="flex items-center gap-1.5">
									<span class="h-2 w-2 rounded-full bg-[#DB3E6C]"></span> Demo CTA clicks
								</span>
							</div>
						{:else}
							<div class="flex h-[200px] items-center justify-center text-xs text-[#7A7787]">
								Traffic data appears once the marketing site starts reporting events.
							</div>
						{/if}
					</div>

					<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
						<!-- Top pages -->
						<div class="rounded-2xl border border-gray-100 bg-white shadow-2xs lg:col-span-7">
							<div class="border-b border-gray-100 px-5 py-4">
								<h2 class="text-sm font-semibold text-[#17161E]">Top pages</h2>
								<p class="text-xs text-[#7A7787]">Most-viewed marketing paths in this range</p>
							</div>
							{#if visitors.topPages.length > 0}
								<div class="overflow-x-auto">
									<table class="w-full text-left text-xs">
										<thead
											class="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold tracking-wider text-[#5F5C6D] uppercase"
										>
											<tr>
												<th class="px-5 py-3">Path</th>
												<th class="px-5 py-3 text-right">Views</th>
												<th class="px-5 py-3 text-right">Unique</th>
											</tr>
										</thead>
										<tbody class="divide-y divide-gray-100">
											{#each visitors.topPages as row}
												<tr>
													<td class="max-w-[320px] truncate px-5 py-3 font-mono text-[11px] text-[#3D3A49]">
														{row.path || '/'}
													</td>
													<td class="px-5 py-3 text-right font-semibold text-[#17161E]">
														{row.views.toLocaleString()}
													</td>
													<td class="px-5 py-3 text-right text-[#5F5C6D]">
														{row.uniqueVisitors.toLocaleString()}
													</td>
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{:else}
								<p class="py-10 text-center text-xs text-[#7A7787]">No page views recorded yet</p>
							{/if}
						</div>

						<div class="space-y-4 lg:col-span-5">
							<!-- Top sources -->
							<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
								<h2 class="text-sm font-semibold text-[#17161E]">Top referral sources</h2>
								<p class="mb-4 text-xs text-[#7A7787]">Referrer host or UTM source</p>
								{#if visitors.topSources.length > 0}
									<ul class="space-y-2.5">
										{#each visitors.topSources as src}
											<li
												class="flex items-center justify-between rounded-xl border border-gray-100 px-3 py-2.5"
											>
												<span class="truncate text-xs font-medium text-[#3D3A49]">
													{src.source || 'Direct'}
												</span>
												<span class="flex-shrink-0 text-xs font-bold text-[#17161E]">
													{src.visits.toLocaleString()}
												</span>
											</li>
										{/each}
									</ul>
								{:else}
									<p class="py-6 text-center text-xs text-[#7A7787]">No referral data yet</p>
								{/if}
							</div>

							<!-- Device split -->
							<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
								<h2 class="text-sm font-semibold text-[#17161E]">Device split</h2>
								<p class="mb-4 text-xs text-[#7A7787]">Share of visits by device class</p>
								{#if deviceSplitTotal > 0}
									<div class="flex h-3 w-full overflow-hidden rounded-full bg-gray-100">
										{#each deviceSplit as dev, i}
											{#if dev.count > 0}
												<div
													class="h-full"
													style="width: {pct(Number(dev.count) || 0, deviceSplitTotal)}%; background-color: {['#513BE2', '#DB3EC6', '#DB3E6C'][i % 3]};"
													title="{dev.deviceType}: {dev.count}"
												></div>
											{/if}
										{/each}
									</div>
									<ul class="mt-3 space-y-2">
										{#each deviceSplit as dev, i}
											<li class="flex items-center justify-between text-xs">
												<span class="flex items-center gap-1.5 text-[#3D3A49] capitalize">
													<span
														class="h-2 w-2 rounded-full"
														style="background-color: {['#513BE2', '#DB3EC6', '#DB3E6C'][i % 3]};"
													></span>
													{dev.deviceType}
												</span>
												<span class="font-semibold text-[#17161E]">
													{pct(Number(dev.count) || 0, deviceSplitTotal)}%
													<span class="ml-1 font-normal text-[#7A7787]">({dev.count})</span>
												</span>
											</li>
										{/each}
									</ul>
								{:else}
									<p class="py-6 text-center text-xs text-[#7A7787]">No device data yet</p>
								{/if}
							</div>
						</div>
					</div>
				</div>
			{/if}
		{/if}
	</div>

	<!-- ─────────────── DETAIL DRAWER ─────────────── -->
	{#if selected}
		<div
			use:modal={{ onClose: closeDrawer, closeOnEscape: !busyDrawer, disabled: busyDrawer }}
			role="dialog"
			aria-modal="true"
			aria-labelledby="demo-drawer-title"
			class="fixed inset-0 z-50 flex items-end justify-end bg-black/40 backdrop-blur-xs sm:items-stretch"
		>
			<button
				type="button"
				data-modal-backdrop
				tabindex="-1"
				aria-label="Close demo request drawer"
				class="fixed inset-0 cursor-default"
				disabled={busyDrawer}
				on:click={closeDrawer}
			></button>

			<div
				class="relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-full sm:w-[520px] sm:rounded-none"
			>
				<!-- Drawer header -->
				<div class="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-2">
							<h2 id="demo-drawer-title" class="text-sm font-semibold text-[#17161E]">
								{selected.name || selected.email}
							</h2>
							<span
								class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold {statusPillClass(selected.status)}"
							>
								{statusLabel(selected.status)}
							</span>
						</div>
						<p class="mt-0.5 font-mono text-[11px] text-[#7A7787]">{selected.reference}</p>
					</div>
					<button
						type="button"
						on:click={closeDrawer}
						disabled={busyDrawer}
						aria-label="Close demo request drawer"
						class="flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded-lg text-[#7A7787] transition hover:bg-gray-100 hover:text-[#17161E] disabled:opacity-50"
					>
						<svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
							<path
								d="M5 5l10 10M15 5L5 15"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
							/>
						</svg>
					</button>
				</div>

				<div class="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
					<!-- Core fields -->
					<section>
						<h3 class="text-[11px] font-semibold tracking-wider text-[#7A7787] uppercase">
							Enquiry details
						</h3>
						<dl class="mt-2 grid grid-cols-2 gap-3 rounded-xl bg-[#FAF9FC] p-3.5">
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Type</dt>
								<dd class="mt-0.5 font-semibold text-[#17161E]">
									{selected.requestType === 'DEMO' ? 'Demo request' : 'Contact message'}
								</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Submitted</dt>
								<dd class="mt-0.5 font-medium text-[#3D3A49]">{formatDateTime(selected.createdAt)}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Email</dt>
								<dd class="mt-0.5 truncate font-medium text-[#3D3A49]">
									<a href="mailto:{selected.email}" class="text-[#513BE2] hover:underline">
										{selected.email}
									</a>
								</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Phone</dt>
								<dd class="mt-0.5 truncate font-medium text-[#3D3A49]">
									{#if selected.phone}
										<a href="tel:{selected.phone}" class="text-[#513BE2] hover:underline">
											{selected.phone}
										</a>
									{:else}
										—
									{/if}
								</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Company</dt>
								<dd class="mt-0.5 truncate font-medium text-[#3D3A49]">{selected.company || '—'}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Job role</dt>
								<dd class="mt-0.5 truncate font-medium text-[#3D3A49]">{selected.jobRole || '—'}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Team size</dt>
								<dd class="mt-0.5 font-medium text-[#3D3A49]">{selected.teamSize || '—'}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Event type</dt>
								<dd class="mt-0.5 truncate font-medium text-[#3D3A49]">{selected.eventType || '—'}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Estimated attendees</dt>
								<dd class="mt-0.5 font-medium text-[#3D3A49]">
									{selected.estimatedAttendees ? selected.estimatedAttendees.toLocaleString() : '—'}
								</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Preferred date</dt>
								<dd class="mt-0.5 font-medium text-[#3D3A49]">
									{formatDate(selected.preferredDate)}
									{#if selected.timezone}
										<span class="text-[#7A7787]"> ({selected.timezone})</span>
									{/if}
								</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Wants an account</dt>
								<dd class="mt-0.5 font-medium text-[#3D3A49]">
									{selected.wantsAccount ? 'Yes' : 'No'}
								</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-[#7A7787]">Country</dt>
								<dd class="mt-0.5 font-medium text-[#3D3A49]">{selected.country || '—'}</dd>
							</div>
						</dl>
					</section>

					<!-- Message -->
					<section>
						<h3 class="text-[11px] font-semibold tracking-wider text-[#7A7787] uppercase">Message</h3>
						<div class="mt-2 rounded-xl border border-gray-100 bg-white p-3.5 text-sm whitespace-pre-wrap text-[#3D3A49]">
							{selected.message || 'No message was submitted with this request.'}
						</div>
					</section>

					<!-- Attribution -->
					<section>
						<h3 class="text-[11px] font-semibold tracking-wider text-[#7A7787] uppercase">
							Source &amp; attribution
						</h3>
						<dl class="mt-2 space-y-2 rounded-xl border border-gray-100 p-3.5">
							<div class="flex items-start justify-between gap-3">
								<dt class="text-[#7A7787]">Source</dt>
								<dd class="text-right font-medium text-[#3D3A49]">{sourceLabel(selected.source)}</dd>
							</div>
							<div class="flex items-start justify-between gap-3">
								<dt class="text-[#7A7787]">Page path</dt>
								<dd class="min-w-0 truncate text-right font-mono text-[11px] text-[#3D3A49]">
									{selected.pagePath || '—'}
								</dd>
							</div>
							<div class="flex items-start justify-between gap-3">
								<dt class="text-[#7A7787]">Landing path</dt>
								<dd class="min-w-0 truncate text-right font-mono text-[11px] text-[#3D3A49]">
									{selected.landingPath || '—'}
								</dd>
							</div>
							<div class="flex items-start justify-between gap-3">
								<dt class="text-[#7A7787]">Referrer</dt>
								<dd class="min-w-0 truncate text-right font-mono text-[11px] text-[#3D3A49]">
									{selected.referrer || 'Direct'}
								</dd>
							</div>
							<div class="flex items-start justify-between gap-3">
								<dt class="text-[#7A7787]">Device</dt>
								<dd class="text-right font-medium text-[#3D3A49] capitalize">{selected.deviceType}</dd>
							</div>
							<div class="flex items-start justify-between gap-3">
								<dt class="text-[#7A7787]">UTM</dt>
								<dd class="min-w-0 text-right">
									{#if selected.utm && (selected.utm.source || selected.utm.medium || selected.utm.campaign || selected.utm.term || selected.utm.content)}
										<div class="flex flex-wrap justify-end gap-1">
											{#if selected.utm.source}
												<span class="rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-medium text-[#513BE2]">
													source: {selected.utm.source}
												</span>
											{/if}
											{#if selected.utm.medium}
												<span class="rounded-full bg-[#AB46DD]/10 px-2 py-0.5 text-[10px] font-medium text-[#AB46DD]">
													medium: {selected.utm.medium}
												</span>
											{/if}
											{#if selected.utm.campaign}
												<span class="rounded-full bg-[#DB3EC6]/10 px-2 py-0.5 text-[10px] font-medium text-[#DB3EC6]">
													campaign: {selected.utm.campaign}
												</span>
											{/if}
											{#if selected.utm.term}
												<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-[#5F5C6D]">
													term: {selected.utm.term}
												</span>
											{/if}
											{#if selected.utm.content}
												<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-[#5F5C6D]">
													content: {selected.utm.content}
												</span>
											{/if}
										</div>
									{:else}
										<span class="font-medium text-[#3D3A49]">No campaign tags</span>
									{/if}
								</dd>
							</div>
						</dl>
					</section>

					<!-- Ownership -->
					<section>
						<h3 class="text-[11px] font-semibold tracking-wider text-[#7A7787] uppercase">Ownership</h3>
						<div class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF9FC] p-3.5">
							<div class="min-w-0">
								<p class="font-semibold text-[#17161E]">
									{selected.assignedToName || selected.assignedToEmail || 'Unassigned'}
								</p>
								{#if selected.assignedToName && selected.assignedToEmail}
									<p class="truncate text-[11px] text-[#7A7787]">{selected.assignedToEmail}</p>
								{/if}
							</div>
							{#if canManage}
								<button
									type="button"
									on:click={() => {
										assignError = '';
										assignConfirmOpen = true;
									}}
									disabled={busyDrawer}
									class="min-h-[44px] rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#3D3A49] transition hover:bg-gray-50 disabled:opacity-50"
								>
									Assign to me
								</button>
							{/if}
						</div>
					</section>

					<!-- Notes thread -->
					<section>
						<div class="flex items-center justify-between gap-2">
							<h3 class="text-[11px] font-semibold tracking-wider text-[#7A7787] uppercase">
								Notes ({selected.notes?.length || 0})
							</h3>
							{#if canManage}
								<button
									type="button"
									on:click={() => {
										noteError = '';
										notePromptOpen = true;
									}}
									disabled={busyDrawer}
									class="min-h-[36px] rounded-lg px-2 text-xs font-semibold text-[#513BE2] transition hover:underline disabled:opacity-50"
								>
									Add note
								</button>
							{/if}
						</div>

						{#if selected.notes?.length}
							<div class="mt-2 space-y-2">
								{#each selected.notes as n, i (n._id || i)}
									<div class="rounded-xl border border-gray-100 bg-white p-3">
										<div class="flex items-center justify-between gap-2 text-[11px] text-[#7A7787]">
											<span class="truncate font-semibold text-[#3D3A49]">
												{n.adminName || n.adminEmail || 'Admin'}
											</span>
											<span class="flex-shrink-0">{formatRelative(n.createdAt)}</span>
										</div>
										<p class="mt-1 whitespace-pre-wrap text-xs text-[#3D3A49]">{n.note}</p>
									</div>
								{/each}
							</div>
						{:else}
							<p class="mt-2 rounded-xl border border-dashed border-gray-200 py-5 text-center text-xs text-[#7A7787]">
								No notes yet.
							</p>
						{/if}
					</section>

					<!-- Status history timeline -->
					<section>
						<h3 class="text-[11px] font-semibold tracking-wider text-[#7A7787] uppercase">
							Status history
						</h3>
						{#if selected.statusHistory?.length}
							<ol class="mt-3 space-y-0">
								{#each selected.statusHistory as evt, i (evt._id || i)}
									<li class="relative flex gap-3 pb-4 last:pb-0">
										{#if i < selected.statusHistory.length - 1}
											<span
												class="absolute top-4 left-[5px] h-full w-px bg-gray-200"
												aria-hidden="true"
											></span>
										{/if}
										<span
											class="relative z-10 mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full ring-2 ring-white"
											style="background-color: {statusBarColor(String(evt.to))};"
										></span>
										<div class="min-w-0 flex-1">
											<p class="text-xs font-medium text-[#3D3A49]">
												{statusLabel(String(evt.from))} → <strong class="text-[#17161E]">
													{statusLabel(String(evt.to))}
												</strong>
											</p>
											<p class="mt-0.5 text-[11px] text-[#7A7787]">
												{evt.adminName || evt.adminEmail || 'System'} · {formatDateTime(evt.at)}
											</p>
											{#if evt.note}
												<p class="mt-1 rounded-lg bg-[#FAF9FC] px-2.5 py-1.5 text-[11px] whitespace-pre-wrap text-[#3D3A49]">
													{evt.note}
												</p>
											{/if}
										</div>
									</li>
								{/each}
							</ol>
						{:else}
							<p class="mt-2 rounded-xl border border-dashed border-gray-200 py-5 text-center text-xs text-[#7A7787]">
								No status changes recorded yet.
							</p>
						{/if}

						{#if selected.lostReason}
							<p class="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
								<strong>Lost reason:</strong>
								{selected.lostReason}
							</p>
						{/if}
						{#if selected.closedAt}
							<p class="mt-2 text-[11px] text-[#7A7787]">Closed {formatDateTime(selected.closedAt)}</p>
						{/if}
					</section>

					<!-- Email delivery flags -->
					<section class="flex flex-wrap gap-2 text-[11px]">
						<span
							class="rounded-full px-2.5 py-1 font-medium {selected.confirmationEmailSent
								? 'bg-emerald-50 text-emerald-700'
								: 'bg-gray-100 text-[#5F5C6D]'}"
						>
							Confirmation email {selected.confirmationEmailSent ? 'sent' : 'not sent'}
						</span>
						<span
							class="rounded-full px-2.5 py-1 font-medium {selected.adminAlertEmailSent
								? 'bg-emerald-50 text-emerald-700'
								: 'bg-gray-100 text-[#5F5C6D]'}"
						>
							Team alert {selected.adminAlertEmailSent ? 'sent' : 'not sent'}
						</span>
					</section>

					<!-- Status change -->
					{#if canManage}
						<section class="space-y-3 border-t border-gray-100 pt-4">
							<div>
								<span class="block text-xs font-semibold text-[#3D3A49]">Change status</span>
								<div class="mt-1">
									<CustomSelect
										id="demo-status-select"
										bind:value={draftStatus}
										options={statusChangeOptions}
										disabled={statusSaving}
										ariaLabel="Change request status"
										triggerClass="w-full"
									/>
								</div>
							</div>

							{#if draftStatus === 'LOST'}
								<div>
									<label for="demo-lost-reason" class="block text-xs font-semibold text-[#3D3A49]">
										Lost reason <span class="text-[#DB3E6C]">*</span>
									</label>
									<input
										id="demo-lost-reason"
										type="text"
										bind:value={lostReason}
										maxlength="200"
										placeholder="Why was this opportunity lost?"
										disabled={statusSaving}
										class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 px-3 py-2 text-base text-[#17161E] placeholder-[#7A7787] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
									/>
									<div class="mt-2 flex flex-wrap gap-1.5">
										{#each LOST_REASON_PRESETS as preset}
											<button
												type="button"
												on:click={() => (lostReason = preset)}
												disabled={statusSaving}
												class="min-h-[32px] rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-[#3D3A49] transition hover:bg-gray-200 disabled:opacity-50"
											>
												{preset}
											</button>
										{/each}
									</div>
								</div>
							{/if}

							<div>
								<label for="demo-status-note" class="block text-xs font-semibold text-[#3D3A49]">
									Note (optional)
								</label>
								<textarea
									id="demo-status-note"
									rows="3"
									bind:value={statusNote}
									maxlength="1000"
									disabled={statusSaving}
									placeholder="Context for this status change…"
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-base text-[#17161E] placeholder-[#7A7787] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
								></textarea>
							</div>

							{#if statusFieldError}
								<p class="rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">
									{statusFieldError}
								</p>
							{/if}

							<button
								type="button"
								disabled={statusSaving || draftStatus === selected.status && !statusNote.trim()}
								on:click={saveStatus}
								class="min-h-[44px] w-full rounded-xl bg-[#17161E] py-2.5 text-xs font-semibold text-white transition hover:bg-[#14131A] disabled:opacity-50"
							>
								{statusSaving ? 'Saving…' : 'Update status'}
							</button>
						</section>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	<!-- Deep-link loading indicator for ?id= -->
	{#if drawerLoading && !selected}
		<div
			class="fixed inset-x-0 bottom-4 z-40 mx-auto w-fit rounded-full bg-[#17161E] px-4 py-2 text-xs text-white shadow-lg"
			role="status"
		>
			Opening demo request…
		</div>
	{/if}

	<!-- Add-note dialog (replaces window.prompt) -->
	<PromptModal
		open={notePromptOpen}
		title="Add an internal note"
		message="Visible to HQ admins only — never sent to the requester."
		label="Note"
		placeholder="Call summary, next step, or qualification detail…"
		required
		minLength={3}
		maxLength={1000}
		confirmLabel="Save note"
		busy={noteSaving}
		errorMessage={noteError || null}
		onSubmit={submitNote}
		onCancel={() => {
			if (!noteSaving) {
				notePromptOpen = false;
				noteError = '';
			}
		}}
	/>

	<!-- Assign confirmation (replaces window.confirm) -->
	<ConfirmModal
		open={assignConfirmOpen}
		title="Assign this request to you?"
		message="You become the owner of {selected?.reference || 'this request'} and are responsible for the follow-up."
		confirmLabel="Assign to me"
		busy={assignSaving}
		errorMessage={assignError || null}
		onConfirm={confirmAssignToMe}
		onCancel={() => {
			if (!assignSaving) {
				assignConfirmOpen = false;
				assignError = '';
			}
		}}
	/>
</ModuleGuard>
