<script lang="ts">
	import { onMount } from 'svelte';
	import {
		exportNpsResponsesCsv,
		getNpsConfig,
		getNpsOverview,
		getNpsResponses,
		startNewNpsWave,
		updateNpsConfig,
		updateNpsResponseTriage,
		type NpsConfig,
		type NpsDateRange,
		type NpsOverview,
		type NpsResponseItem,
		type NpsResponsesPage,
		type NpsTriageStatus
	} from '$lib/services/adminNps.services';
	import { adminRbac, hasAdminPermission } from '$lib/stores/adminRbac.store';
	import { toast } from '$lib/stores/toast.store';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import { modal } from '$lib/actions/modal';
	import { rowClick } from '$lib/actions/rowClick';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';

	type TabKey = 'overview' | 'inbox' | 'settings';
	let activeTab: TabKey = 'overview';

	let range: NpsDateRange = '90d';
	let overviewLoading = true;
	let overview: NpsOverview | null = null;
	let hoveredTrendIndex: number | null = null;

	// Inbox state
	let inboxLoading = false;
	let responsesPage: NpsResponsesPage | null = null;
	let filterCategory = 'ALL';
	let filterStatus = 'ALL';
	let filterRole = 'ALL';
	let filterTrigger = 'ALL';
	let filterFollowUp = false;
	let filterHasComment = false;
	let searchQuery = '';
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let currentPage = 1;

	// Triage drawer state
	let selectedResponse: NpsResponseItem | null = null;
	let triageStatus: NpsTriageStatus = 'NEW';
	let triageNote = '';
	let triageSaving = false;

	// Config state
	let configLoading = false;
	let config: NpsConfig | null = null;
	/** Settings tab shows a retry instead of an endless skeleton when the config fetch fails. */
	let configError = '';
	let configSaving = false;
	let waveModalOpen = false;
	let newWaveName = '';
	let resetDismissalsOnWave = false;
	let startingWave = false;
	let exporting = false;

	$: canManage = hasAdminPermission($adminRbac, 'feedback.manage');
	$: canExport = hasAdminPermission($adminRbac, 'feedback.export');

	onMount(() => {
		void loadOverview();
		void loadConfig();
	});

	async function loadOverview() {
		overviewLoading = true;
		try {
			overview = await getNpsOverview(range);
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to load NPS analytics'));
		} finally {
			overviewLoading = false;
		}
	}

	async function loadResponses(pageNum = 1) {
		inboxLoading = true;
		currentPage = pageNum;
		try {
			responsesPage = await getNpsResponses({
				page: currentPage,
				limit: 20,
				category: filterCategory,
				status: filterStatus,
				userRole: filterRole,
				triggerAction: filterTrigger,
				followUpOnly: filterFollowUp,
				hasCommentOnly: filterHasComment,
				search: searchQuery,
				range: 'all'
			});
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to load feedback inbox'));
		} finally {
			inboxLoading = false;
		}
	}

	async function loadConfig() {
		configLoading = true;
		configError = '';
		try {
			config = await getNpsConfig();
		} catch (e: any) {
			// Prefetched on mount for the inbox trigger filter; the Settings tab renders the error.
			reportNonFatal('hq-feedback:config', e);
			configError = cleanErrorMessage(e?.message || 'Failed to load NPS settings');
		} finally {
			configLoading = false;
		}
	}

	function closeTriage() {
		if (triageSaving) return;
		selectedResponse = null;
	}

	function closeWaveModal() {
		if (startingWave) return;
		waveModalOpen = false;
	}

	function switchTab(tab: TabKey) {
		activeTab = tab;
		if (tab === 'inbox' && !responsesPage) {
			void loadResponses(1);
		} else if (tab === 'settings' && !config) {
			void loadConfig();
		}
	}

	function jumpToActionableInbox() {
		filterCategory = 'DETRACTOR';
		filterStatus = 'NEW';
		filterFollowUp = false;
		activeTab = 'inbox';
		void loadResponses(1);
	}

	function handleRangeChange(next: NpsDateRange) {
		range = next;
		hoveredTrendIndex = null;
		void loadOverview();
	}

	function handleSearchInput() {
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			void loadResponses(1);
		}, 300);
	}

	function openTriageDrawer(item: NpsResponseItem) {
		selectedResponse = item;
		triageStatus = item.status;
		triageNote = '';
	}

	async function saveTriage() {
		if (!selectedResponse || !canManage) return;
		triageSaving = true;
		try {
			const updated = await updateNpsResponseTriage(selectedResponse._id, {
				status: triageStatus,
				note: triageNote.trim() || undefined
			});
			selectedResponse = updated;
			triageNote = '';
			if (responsesPage) {
				responsesPage = {
					...responsesPage,
					items: responsesPage.items.map((r) => (r._id === updated._id ? updated : r))
				};
			}
			toast.success('Feedback triage updated.');
			void loadOverview();
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to update triage'));
		} finally {
			triageSaving = false;
		}
	}

	async function handleSaveConfig() {
		if (!config || !canManage) return;
		configSaving = true;
		try {
			config = await updateNpsConfig({
				enabled: config.enabled,
				campaignName: config.campaignName,
				question: config.question,
				completedCooldownDays: config.completedCooldownDays,
				dismissCooldownDays: config.dismissCooldownDays,
				impressionCooldownHours: config.impressionCooldownHours,
				maxDismissalsBeforeLongSnooze: config.maxDismissalsBeforeLongSnooze,
				longSnoozeDays: config.longSnoozeDays,
				minAccountAgeDays: config.minAccountAgeDays,
				minEngagementPoints: config.minEngagementPoints,
				sampleRatePercent: config.sampleRatePercent,
				triggers: config.triggers
			});
			toast.success('NPS campaign schedule & triggers saved.');
			void loadOverview();
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to save NPS settings'));
		} finally {
			configSaving = false;
		}
	}

	async function handleStartWave() {
		if (!canManage) return;
		startingWave = true;
		try {
			const res = await startNewNpsWave({
				campaignName: newWaveName.trim() || config?.campaignName || 'Platform Pulse',
				resetDismissals: resetDismissalsOnWave
			});
			config = res.config;
			waveModalOpen = false;
			newWaveName = '';
			resetDismissalsOnWave = false;
			toast.success(
				`Started wave v${res.config.campaignVersion}${res.dismissalsCleared > 0 ? ` (${res.dismissalsCleared} snoozed users refreshed)` : ''}.`
			);
			void loadOverview();
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to start new wave'));
		} finally {
			startingWave = false;
		}
	}

	async function handleExportCsv() {
		if (!canExport || exporting) return;
		exporting = true;
		try {
			await exportNpsResponsesCsv({
				category: filterCategory,
				status: filterStatus,
				userRole: filterRole,
				triggerAction: filterTrigger,
				followUpOnly: filterFollowUp,
				hasCommentOnly: filterHasComment,
				search: searchQuery,
				range: activeTab === 'overview' ? range : 'all'
			});
			toast.success('CSV export started.');
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Export failed'));
		} finally {
			exporting = false;
		}
	}

	function npsBenchmark(nps: number | null): { label: string; badgeClass: string; color: string } {
		if (nps === null) {
			return { label: 'No Data Yet', badgeClass: 'bg-gray-100 text-gray-600', color: '#6B7280' };
		}
		if (nps < 0) {
			return { label: 'Needs Attention', badgeClass: 'bg-rose-100 text-rose-700', color: '#E11D48' };
		}
		if (nps < 30) {
			return { label: 'Good', badgeClass: 'bg-amber-100 text-amber-800', color: '#D97706' };
		}
		if (nps < 50) {
			return { label: 'Great', badgeClass: 'bg-emerald-100 text-emerald-700', color: '#059669' };
		}
		return { label: 'World Class', badgeClass: 'bg-indigo-100 text-indigo-700', color: '#513BE2' };
	}

	function scorePillClass(score: number): string {
		if (score >= 9) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
		if (score >= 7) return 'bg-amber-50 text-amber-700 border-amber-200';
		return 'bg-rose-50 text-rose-700 border-rose-200';
	}

	function statusPillClass(status: string): string {
		switch (status) {
			case 'NEW':
				return 'bg-indigo-50 text-indigo-700';
			case 'REVIEWED':
				return 'bg-amber-50 text-amber-700';
			case 'FOLLOWED_UP':
				return 'bg-purple-50 text-purple-700';
			case 'RESOLVED':
				return 'bg-emerald-50 text-emerald-700';
			default:
				return 'bg-gray-100 text-gray-600';
		}
	}

	function formatActionLabel(action: string): string {
		const hit = config?.triggers?.find((t) => t.action === action);
		if (hit) return hit.label;
		return (action || 'app_session').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
	}

	function formatRelative(iso: string): string {
		if (!iso) return '';
		const diff = Date.now() - new Date(iso).getTime();
		const mins = Math.floor(diff / 60000);
		if (mins < 1) return 'Just now';
		if (mins < 60) return `${mins}m ago`;
		const hours = Math.floor(mins / 60);
		if (hours < 24) return `${hours}h ago`;
		const days = Math.floor(hours / 24);
		if (days < 14) return `${days}d ago`;
		return new Date(iso).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	// SVG gauge geometry for -100..+100 score mapped to -90deg..+90deg
	$: benchmark = npsBenchmark(overview?.nps ?? null);
	$: clampedNps = Math.max(-100, Math.min(100, overview?.nps ?? 0));
	$: gaugeRatio = (clampedNps + 100) / 200; // 0..1
	$: needleAngleDeg = -90 + gaugeRatio * 180;

	// SVG Trend chart geometry
	$: trendPoints = overview?.trend ?? [];
	$: maxTrendResponses = Math.max(1, ...trendPoints.map((p) => p.responses));
	$: histogramMax = Math.max(1, ...(overview?.histogram ?? []).map((h) => h.count));
</script>

<svelte:head>
	<title>NPS &amp; User Feedback | Rondwell HQ</title>
</svelte:head>

<div class="w-full min-w-0 space-y-6">
	<!-- Top Header -->
	<div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
		<div>
			<div class="flex flex-wrap items-center gap-2.5">
				<h1 class="text-2xl font-semibold text-gray-900 sm:text-3xl">NPS &amp; User Feedback</h1>
				{#if overview}
					<span
						class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium
							{overview.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}"
					>
						<span
							class="h-1.5 w-1.5 rounded-full {overview.enabled ? 'bg-emerald-500' : 'bg-gray-400'}"
						></span>
						{overview.enabled ? `Collecting · v${overview.campaignVersion}` : 'Survey Paused'}
					</span>
				{/if}
			</div>
			<p class="mt-1 text-xs text-gray-500 sm:text-sm">
				Action-triggered Net Promoter Score telemetry, sentiment drivers, and closed-loop customer follow-up.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if activeTab === 'overview'}
				<div class="flex items-center rounded-xl border border-gray-200 bg-white p-1">
					{#each [
						{ id: '30d', label: '30D' },
						{ id: '90d', label: '90D' },
						{ id: '6m', label: '6M' },
						{ id: '12m', label: '12M' },
						{ id: 'all', label: 'All' }
					] as opt}
						<button
							type="button"
							on:click={() => handleRangeChange(opt.id as NpsDateRange)}
							class="rounded-lg px-2.5 py-1 text-xs font-medium transition
								{range === opt.id
								? 'bg-gray-900 text-white'
								: 'text-gray-500 hover:text-gray-900'}"
						>
							{opt.label}
						</button>
					{/each}
				</div>
			{/if}

			{#if canExport}
				<button
					type="button"
					disabled={exporting}
					on:click={handleExportCsv}
					class="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 shadow-2xs transition hover:bg-gray-50 disabled:opacity-50"
				>
					<svg width="15" height="15" viewBox="0 0 20 20" fill="none">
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

	<!-- Tab Navigation -->
	<div class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-gray-200 pb-px">
		<button
			type="button"
			on:click={() => switchTab('overview')}
			class="flex-shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition
				{activeTab === 'overview'
				? 'border-[#513BE2] text-[#17161E]'
				: 'border-transparent text-gray-500 hover:text-gray-800'}"
		>
			Overview &amp; Analytics
		</button>
		<button
			type="button"
			on:click={() => switchTab('inbox')}
			class="flex flex-shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition
				{activeTab === 'inbox'
				? 'border-[#513BE2] text-[#17161E]'
				: 'border-transparent text-gray-500 hover:text-gray-800'}"
		>
			<span>Feedback Inbox</span>
			{#if (overview?.openActionableCount ?? 0) > 0}
				<span class="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
					{overview?.openActionableCount}
				</span>
			{/if}
		</button>
		<button
			type="button"
			on:click={() => switchTab('settings')}
			class="flex-shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition
				{activeTab === 'settings'
				? 'border-[#513BE2] text-[#17161E]'
				: 'border-transparent text-gray-500 hover:text-gray-800'}"
		>
			Triggers &amp; Schedule
		</button>
	</div>

	{#if activeTab === 'overview'}
		{#if overviewLoading}
			<div class="grid animate-pulse grid-cols-1 gap-4 lg:grid-cols-12">
				<div class="h-64 rounded-2xl bg-white p-6 lg:col-span-4"></div>
				<div class="h-64 rounded-2xl bg-white p-6 lg:col-span-8"></div>
				<div class="h-72 rounded-2xl bg-white p-6 lg:col-span-12"></div>
			</div>
		{:else if overview}
			<!-- Row 1: NPS Gauge + Key Metrics -->
			<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
				<!-- Semicircular NPS Gauge Card -->
				<div
					class="flex flex-col items-center justify-between rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs lg:col-span-4"
				>
					<div class="flex w-full items-center justify-between">
						<span class="text-xs font-semibold tracking-wider text-gray-400 uppercase">
							Platform NPS Score
						</span>
						<span class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold {benchmark.badgeClass}">
							{benchmark.label}
						</span>
					</div>

					<div class="relative my-3 flex w-full max-w-[260px] flex-col items-center">
						<svg viewBox="0 0 220 125" class="w-full overflow-visible">
							<!-- Background track (-100..+100) -->
							<path
								d="M 20 110 A 90 90 0 0 1 200 110"
								fill="none"
								stroke="#F3F4F6"
								stroke-width="18"
								stroke-linecap="round"
							/>
							<!-- Detractor Arc (-100 to 0) -->
							<path
								d="M 20 110 A 90 90 0 0 1 110 20"
								fill="none"
								stroke="#FDA4AF"
								stroke-width="18"
								stroke-linecap="round"
							/>
							<!-- Good Arc (0 to +50) -->
							<path
								d="M 110 20 A 90 90 0 0 1 173.6 46.4"
								fill="none"
								stroke="#FCD34D"
								stroke-width="18"
							/>
							<!-- World Class Arc (+50 to +100) -->
							<path
								d="M 173.6 46.4 A 90 90 0 0 1 200 110"
								fill="none"
								stroke="#34D399"
								stroke-width="18"
								stroke-linecap="round"
							/>
							<!-- Needle -->
							{#if overview.nps !== null}
								<g transform="translate(110, 110) rotate({needleAngleDeg})">
									<line
										x1="0"
										y1="0"
										x2="0"
										y2="-72"
										stroke="#111827"
										stroke-width="3"
										stroke-linecap="round"
									/>
									<circle cx="0" cy="0" r="6" fill="#111827" />
								</g>
							{:else}
								<circle cx="110" cy="110" r="6" fill="#9CA3AF" />
							{/if}
							<text x="16" y="124" class="fill-gray-400 text-[10px]">-100</text>
							<text x="106" y="12" class="fill-gray-400 text-[10px]">0</text>
							<text x="190" y="124" class="fill-gray-400 text-[10px]">+100</text>
						</svg>

						<div class="-mt-4 text-center">
							<p class="text-4xl font-bold tracking-tight" style="color: {benchmark.color}">
								{overview.nps === null
									? '—'
									: overview.nps > 0
										? `+${overview.nps}`
										: overview.nps}
							</p>
							{#if overview.delta !== null}
								<p class="mt-1 text-xs font-medium {overview.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}">
									{overview.delta >= 0 ? '▲' : '▼'} {Math.abs(overview.delta)} pts vs previous period
								</p>
							{:else}
								<p class="mt-1 text-xs text-gray-400">Waiting for baseline comparison</p>
							{/if}
						</div>
					</div>

					<p class="text-center text-[11px] text-gray-400">
						NPS = % Promoters (9–10) minus % Detractors (0–6)
					</p>
				</div>

				<!-- Right KPIs & Breakdown -->
				<div class="flex flex-col justify-between gap-4 lg:col-span-8">
					<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs text-gray-500">Responses</p>
							<p class="mt-1 text-2xl font-bold text-gray-900">
								{overview.totalResponses.toLocaleString()}
							</p>
							<p class="mt-1 text-[11px] text-gray-400">
								{overview.responseRatePct}% response rate
							</p>
						</div>

						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs font-medium text-emerald-700">Promoters (9–10)</p>
							<p class="mt-1 text-2xl font-bold text-gray-900">{overview.promoterPct}%</p>
							<p class="mt-1 text-[11px] text-gray-400">{overview.promoters} users</p>
						</div>

						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs font-medium text-amber-700">Passives (7–8)</p>
							<p class="mt-1 text-2xl font-bold text-gray-900">{overview.passivePct}%</p>
							<p class="mt-1 text-[11px] text-gray-400">{overview.passives} users</p>
						</div>

						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<p class="text-xs font-medium text-rose-700">Detractors (0–6)</p>
							<p class="mt-1 text-2xl font-bold text-gray-900">{overview.detractorPct}%</p>
							<p class="mt-1 text-[11px] text-gray-400">{overview.detractors} users</p>
						</div>

						<button
							type="button"
							on:click={jumpToActionableInbox}
							class="col-span-2 flex flex-col justify-between rounded-2xl border border-rose-100 bg-rose-50/50 p-4 text-left transition hover:border-rose-200 hover:bg-rose-50 sm:col-span-1"
						>
							<p class="text-xs font-medium text-rose-800">Needs Follow-Up</p>
							<p class="mt-1 text-2xl font-bold text-rose-700">
								{overview.openActionableCount}
							</p>
							<p class="mt-1 text-[11px] font-medium text-rose-600">Review inbox →</p>
						</button>
					</div>

					<!-- Stacked Sentiment Bar + 0-10 Score Histogram -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h2 class="text-sm font-semibold text-gray-900">0–10 Score Distribution</h2>
							<div class="flex items-center gap-3 text-[11px] text-gray-500">
								<span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-rose-500"></span> Detractors</span>
								<span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-amber-400"></span> Passives</span>
								<span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-emerald-500"></span> Promoters</span>
							</div>
						</div>

						{#if overview.totalResponses > 0}
							<!-- Stacked percentage bar -->
							<div class="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
								{#if overview.detractorPct > 0}
									<div class="bg-rose-500" style="width: {overview.detractorPct}%"></div>
								{/if}
								{#if overview.passivePct > 0}
									<div class="bg-amber-400" style="width: {overview.passivePct}%"></div>
								{/if}
								{#if overview.promoterPct > 0}
									<div class="bg-emerald-500" style="width: {overview.promoterPct}%"></div>
								{/if}
							</div>

							<!-- 0..10 Bar columns -->
							<div class="mt-5 grid grid-cols-11 items-end gap-1.5 sm:gap-2.5" style="height: 112px;">
								{#each overview.histogram as bar}
									{@const pct = Math.max(bar.count > 0 ? 12 : 4, Math.round((bar.count / histogramMax) * 100))}
									<div class="flex h-full flex-col items-center justify-end gap-1">
										<span class="text-[10px] font-medium text-gray-500">
											{bar.count > 0 ? bar.count : ''}
										</span>
										<div
											title="Score {bar.score}: {bar.count} responses"
											class="w-full rounded-t-md transition-all {bar.category === 'PROMOTER'
												? 'bg-emerald-500'
												: bar.category === 'PASSIVE'
													? 'bg-amber-400'
													: 'bg-rose-500'} {bar.count === 0 ? 'opacity-20' : ''}"
											style="height: {pct}%;"
										></div>
										<span class="text-[11px] font-semibold text-gray-600">{bar.score}</span>
									</div>
								{/each}
							</div>
						{:else}
							<div class="py-10 text-center text-xs text-gray-400">
								No NPS responses recorded in this date range yet.
							</div>
						{/if}
					</div>
				</div>
			</div>

			<!-- Row 2: NPS Trend Over Time + Cooldown Hygiene -->
			<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
				<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs lg:col-span-8">
					<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 class="text-sm font-semibold text-gray-900">NPS Score Trend</h2>
							<p class="text-xs text-gray-400">Score trajectory (-100 to +100) and response volume</p>
						</div>
						{#if hoveredTrendIndex !== null && trendPoints[hoveredTrendIndex]}
							{@const pt = trendPoints[hoveredTrendIndex]}
							<div class="rounded-lg bg-gray-900 px-3 py-1.5 text-xs text-white">
								<span class="font-semibold">{pt.period}</span> · NPS{' '}
								<span class="font-bold">{pt.nps > 0 ? `+${pt.nps}` : pt.nps}</span> ({pt.responses}{' '}
								resp.)
							</div>
						{/if}
					</div>

					{#if trendPoints.length > 0}
						{@const w = 640}
						{@const h = 210}
						{@const padX = 34}
						{@const padY = 20}
						{@const plotW = w - padX * 2}
						{@const plotH = h - padY * 2}
						{@const yFor = (score: number) => padY + ((100 - score) / 200) * plotH}
						{@const xFor = (idx: number) =>
							trendPoints.length === 1
								? padX + plotW / 2
								: padX + (idx / (trendPoints.length - 1)) * plotW}
						{@const polyline = trendPoints
							.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.nps).toFixed(1)}`)
							.join(' ')}

						<div class="w-full overflow-x-auto">
							<svg viewBox="0 0 {w} {h}" class="h-[210px] w-full min-w-[420px]">
								<!-- Horizontal grid lines (+100, +50, 0, -50, -100) -->
								{#each [100, 50, 0, -50, -100] as tick}
									<line
										x1={padX}
										y1={yFor(tick)}
										x2={w - padX}
										y2={yFor(tick)}
										stroke={tick === 0 ? '#CBD5E1' : '#F1F5F9'}
										stroke-width={tick === 0 ? '1.5' : '1'}
										stroke-dasharray={tick === 0 ? '4 4' : undefined}
									/>
									<text x="2" y={yFor(tick) + 3} class="fill-gray-400 text-[10px]">
										{tick > 0 ? `+${tick}` : tick}
									</text>
								{/each}

								<!-- Volume bars along bottom -->
								{#each trendPoints as pt, i}
									{@const barH = Math.round((pt.responses / maxTrendResponses) * 34)}
									<rect
										x={xFor(i) - 6}
										y={h - padY - barH}
										width="12"
										height={barH}
										rx="3"
										fill="#E0E7FF"
									/>
								{/each}

								<!-- Connecting line -->
								{#if trendPoints.length > 1}
									<polyline
										fill="none"
										stroke="#513BE2"
										stroke-width="2.5"
										stroke-linecap="round"
										stroke-linejoin="round"
										points={polyline}
									/>
								{/if}

								<!-- Data nodes -->
								{#each trendPoints as pt, i}
									<!-- Hover only drives the visual tooltip; the label carries the same data for assistive tech. -->
									<g
										role="img"
										aria-label="{pt.period}: NPS {pt.nps > 0 ? `+${pt.nps}` : pt.nps}, {pt.responses} responses"
										on:mouseenter={() => (hoveredTrendIndex = i)}
										on:mouseleave={() => (hoveredTrendIndex = null)}
										class="cursor-pointer"
									>
										<circle
											cx={xFor(i)}
											cy={yFor(pt.nps)}
											r={hoveredTrendIndex === i ? 6 : 4}
											fill="#FFFFFF"
											stroke="#513BE2"
											stroke-width="2.5"
										/>
										{#if trendPoints.length <= 10 || i === 0 || i === trendPoints.length - 1 || i % Math.ceil(trendPoints.length / 6) === 0}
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
						<div class="flex h-[210px] items-center justify-center text-xs text-gray-400">
							Trend chart will appear as survey responses arrive.
						</div>
					{/if}
				</div>

				<!-- Audience Reach & Anti-Fatigue Hygiene -->
				<div class="flex flex-col justify-between rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs lg:col-span-4">
					<div>
						<h2 class="text-sm font-semibold text-gray-900">Survey Hygiene &amp; Reach</h2>
						<p class="mt-0.5 text-xs text-gray-400">Automatic anti-fatigue frequency capping status</p>
					</div>

					<div class="my-4 space-y-3">
						<div class="flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-3">
							<div>
								<p class="text-xs font-medium text-gray-700">Total Impressions</p>
								<p class="text-[11px] text-gray-400">Prompts displayed to users</p>
							</div>
							<span class="text-lg font-bold text-gray-900">
								{overview.totalImpressions.toLocaleString()}
							</span>
						</div>

						<div class="flex items-center justify-between rounded-xl bg-indigo-50/60 px-3.5 py-3">
							<div>
								<p class="text-xs font-medium text-indigo-900">Users in Cooldown</p>
								<p class="text-[11px] text-indigo-600/80">Protected from re-prompting</p>
							</div>
							<span class="text-lg font-bold text-[#513BE2]">
								{overview.activeCooldownUsers.toLocaleString()}
							</span>
						</div>

						<div class="flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-3">
							<div>
								<p class="text-xs font-medium text-gray-700">Permanent Opt-Outs</p>
								<p class="text-[11px] text-gray-400">Selected "Don't ask again"</p>
							</div>
							<span class="text-lg font-bold text-gray-700">
								{overview.optedOutUsers.toLocaleString()}
							</span>
						</div>
					</div>

					<button
						type="button"
						on:click={() => switchTab('settings')}
						class="w-full rounded-xl border border-gray-200 bg-white py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50"
					>
						Configure Cooldown &amp; Triggers →
					</button>
				</div>
			</div>

			<!-- Row 3: Role, Touchpoint, & Driver Intelligence -->
			<div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
				<!-- NPS by Role -->
				<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
					<h2 class="text-sm font-semibold text-gray-900">NPS by User Role</h2>
					<p class="mb-4 text-xs text-gray-400">Satisfaction across organizers, attendees &amp; partners</p>
					{#if overview.byRole.length > 0}
						<div class="space-y-2.5">
							{#each overview.byRole as seg}
								<div class="flex items-center justify-between rounded-xl border border-gray-100 px-3 py-2.5">
									<div>
										<p class="text-xs font-semibold text-gray-800">{seg.role}</p>
										<p class="text-[11px] text-gray-400">
											{seg.total} responses · {seg.promoters}P / {seg.passives}N / {seg.detractors}D
										</p>
									</div>
									<span
										class="rounded-full px-2.5 py-0.5 text-xs font-bold {npsBenchmark(seg.nps).badgeClass}"
									>
										{seg.nps > 0 ? `+${seg.nps}` : seg.nps}
									</span>
								</div>
							{/each}
						</div>
					{:else}
						<p class="py-8 text-center text-xs text-gray-400">No segmented responses yet</p>
					{/if}
				</div>

				<!-- NPS by Trigger Touchpoint -->
				<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
					<h2 class="text-sm font-semibold text-gray-900">NPS by Value Moment</h2>
					<p class="mb-4 text-xs text-gray-400">Which user actions delight or create friction</p>
					{#if overview.byTrigger.length > 0}
						<div class="space-y-2.5">
							{#each overview.byTrigger as trig}
								<div class="flex items-center justify-between rounded-xl border border-gray-100 px-3 py-2.5">
									<div class="min-w-0 pr-2">
										<p class="truncate text-xs font-semibold text-gray-800">{trig.label}</p>
										<p class="text-[11px] text-gray-400">{trig.total} responses</p>
									</div>
									<span
										class="flex-shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold {npsBenchmark(trig.nps).badgeClass}"
									>
										{trig.nps > 0 ? `+${trig.nps}` : trig.nps}
									</span>
								</div>
							{/each}
						</div>
					{:else}
						<p class="py-8 text-center text-xs text-gray-400">No trigger breakdown yet</p>
					{/if}
				</div>

				<!-- Top Feedback Drivers -->
				<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
					<h2 class="text-sm font-semibold text-gray-900">Top Sentiment Drivers</h2>
					<p class="mb-4 text-xs text-gray-400">Most cited strengths &amp; friction themes</p>

					<div class="space-y-4">
						<div>
							<p class="mb-2 text-[11px] font-semibold tracking-wide text-emerald-700 uppercase">
								What Promoters Love
							</p>
							{#if overview.promoterDrivers.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each overview.promoterDrivers as d}
										<span class="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
											{d.tag} <strong class="ml-1">{d.count}</strong>
										</span>
									{/each}
								</div>
							{:else}
								<p class="text-xs text-gray-400">No promoter tags yet</p>
							{/if}
						</div>

						<div class="border-t border-gray-100 pt-3">
							<p class="mb-2 text-[11px] font-semibold tracking-wide text-rose-700 uppercase">
								Detractor Pain Points
							</p>
							{#if overview.detractorDrivers.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each overview.detractorDrivers as d}
										<span class="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700">
											{d.tag} <strong class="ml-1">{d.count}</strong>
										</span>
									{/each}
								</div>
							{:else}
								<p class="text-xs text-gray-400">No detractor pain points tagged yet</p>
							{/if}
						</div>
					</div>
				</div>
			</div>
		{/if}
	{:else if activeTab === 'inbox'}
		<!-- TAB 2: CLOSED-LOOP FEEDBACK INBOX -->
		<div class="space-y-4">
			<!-- Filters Bar -->
			<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
				<div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
					<!-- Segment Quick Pills -->
					<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
						{#each [
							{ id: 'ALL', label: 'All Segments' },
							{ id: 'DETRACTOR', label: 'Detractors (0–6)' },
							{ id: 'PASSIVE', label: 'Passives (7–8)' },
							{ id: 'PROMOTER', label: 'Promoters (9–10)' }
						] as seg}
							<button
								type="button"
								on:click={() => {
									filterCategory = seg.id;
									void loadResponses(1);
								}}
								class="flex-shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition
									{filterCategory === seg.id
									? 'bg-gray-900 text-white'
									: 'bg-gray-100 text-gray-600 hover:bg-gray-200'}"
							>
								{seg.label}
							</button>
						{/each}
					</div>

					<!-- Search -->
					<div class="relative w-full lg:w-72">
						<input
							type="search"
							bind:value={searchQuery}
							on:input={handleSearchInput}
							placeholder="Search user email, comment, or tag..."
							class="w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-xs text-gray-800 placeholder-gray-400 focus:border-[#513BE2] focus:bg-white focus:outline-none"
						/>
					</div>
				</div>

				<div class="mt-3 flex flex-wrap items-center gap-2.5 border-t border-gray-100 pt-3">
					<select
						bind:value={filterStatus}
						on:change={() => void loadResponses(1)}
						class="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700"
					>
						<option value="ALL">All Statuses</option>
						<option value="NEW">New</option>
						<option value="REVIEWED">Reviewed</option>
						<option value="FOLLOWED_UP">Followed Up</option>
						<option value="RESOLVED">Resolved</option>
					</select>

					<select
						bind:value={filterRole}
						on:change={() => void loadResponses(1)}
						class="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700"
					>
						<option value="ALL">All Roles</option>
						<option value="ORGANIZER">Organizer</option>
						<option value="USER">User / Attendee</option>
						<option value="VENDOR">Vendor</option>
						<option value="SPEAKER">Speaker</option>
						<option value="EXHIBITOR">Exhibitor</option>
					</select>

					<select
						bind:value={filterTrigger}
						on:change={() => void loadResponses(1)}
						class="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700"
					>
						<option value="ALL">All Triggers</option>
						{#each config?.triggers ?? [] as trig}
							<option value={trig.action}>{trig.label}</option>
						{/each}
					</select>

					<label class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700">
						<input
							type="checkbox"
							bind:checked={filterFollowUp}
							on:change={() => void loadResponses(1)}
							class="rounded border-gray-300 text-[#513BE2]"
						/>
						<span>Follow-up requested</span>
					</label>

					<label class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700">
						<input
							type="checkbox"
							bind:checked={filterHasComment}
							on:change={() => void loadResponses(1)}
							class="rounded border-gray-300 text-[#513BE2]"
						/>
						<span>With comment</span>
					</label>
				</div>
			</div>

			<!-- Results -->
			{#if inboxLoading}
				<div class="space-y-3 rounded-2xl bg-white p-6">
					{#each Array(5) as _}
						<div class="h-14 animate-pulse rounded-xl bg-gray-100"></div>
					{/each}
				</div>
			{:else if responsesPage && responsesPage.items.length > 0}
				<!-- Desktop Table -->
				<div class="hidden overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xs md:block">
					<div class="overflow-x-auto">
						<table class="w-full text-left text-xs">
							<thead class="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold tracking-wider text-gray-500 uppercase">
								<tr>
									<th class="px-4 py-3">Score</th>
									<th class="px-4 py-3">User</th>
									<th class="px-4 py-3">Feedback &amp; Drivers</th>
									<th class="px-4 py-3">Touchpoint</th>
									<th class="px-4 py-3">Status</th>
									<th class="px-4 py-3 text-right">Submitted</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-gray-100">
								{#each responsesPage.items as item}
									<!-- Row click is a mouse shortcut; the name button is the accessible control. -->
									<tr
										use:rowClick={() => openTriageDrawer(item)}
										class="cursor-pointer transition hover:bg-gray-50/80"
									>
										<td class="px-4 py-3.5 align-top">
											<span class="inline-flex h-8 w-9 items-center justify-center rounded-lg border text-sm font-bold {scorePillClass(item.score)}">
												{item.score}
											</span>
										</td>
										<td class="px-4 py-3.5 align-top">
											<button
												type="button"
												on:click={() => openTriageDrawer(item)}
												aria-label="Triage feedback from {item.userName || item.userEmail || item.userId}"
												class="block text-left font-semibold text-gray-900 hover:text-[#513BE2] hover:underline"
											>
												{item.userName || item.userEmail || item.userId}
											</button>
											{#if item.userEmail}
												<p class="text-[11px] text-gray-400">{item.userEmail}</p>
											{/if}
											<span class="mt-1 inline-block rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
												{item.userRole}
											</span>
										</td>
										<td class="max-w-md px-4 py-3.5 align-top">
											{#if item.comment}
												<p class="line-clamp-2 text-xs text-gray-800">{item.comment}</p>
											{:else}
												<p class="text-xs text-gray-400 italic">No written comment</p>
											{/if}
											{#if item.tags?.length}
												<div class="mt-1.5 flex flex-wrap gap-1">
													{#each item.tags as tag}
														<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">
															{tag}
														</span>
													{/each}
												</div>
											{/if}
										</td>
										<td class="px-4 py-3.5 align-top">
											<p class="font-medium text-gray-700">{formatActionLabel(item.triggerAction)}</p>
											<p class="text-[11px] text-gray-400 capitalize">{item.deviceType}</p>
										</td>
										<td class="px-4 py-3.5 align-top">
											<span class="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold {statusPillClass(item.status)}">
												{item.status.replace('_', ' ')}
											</span>
											{#if item.followUpRequested}
												<p class="mt-1 text-[10px] font-semibold text-rose-600">Follow-up requested</p>
											{/if}
										</td>
										<td class="px-4 py-3.5 text-right align-top text-gray-400">
											{formatRelative(item.createdAt)}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>

				<!-- Mobile Cards -->
				<div class="space-y-3 md:hidden">
					{#each responsesPage.items as item}
						<button
							type="button"
							on:click={() => openTriageDrawer(item)}
							class="w-full rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-2xs transition active:scale-[0.99]"
						>
							<div class="flex items-start justify-between gap-3">
								<div class="flex items-center gap-2.5">
									<span class="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border text-sm font-bold {scorePillClass(item.score)}">
										{item.score}
									</span>
									<div class="min-w-0">
										<p class="truncate text-sm font-semibold text-gray-900">
											{item.userName || item.userEmail || 'User'}
										</p>
										<p class="text-[11px] text-gray-400">
											{item.userRole} · {formatActionLabel(item.triggerAction)}
										</p>
									</div>
								</div>
								<span class="flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold {statusPillClass(item.status)}">
									{item.status.replace('_', ' ')}
								</span>
							</div>

							{#if item.comment}
								<p class="mt-2.5 line-clamp-3 text-xs text-gray-700">{item.comment}</p>
							{/if}

							{#if item.tags?.length}
								<div class="mt-2 flex flex-wrap gap-1">
									{#each item.tags as tag}
										<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">{tag}</span>
									{/each}
								</div>
							{/if}

							<div class="mt-3 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-gray-400">
								<span>{item.followUpRequested ? 'Follow-up requested' : item.deviceType}</span>
								<span>{formatRelative(item.createdAt)}</span>
							</div>
						</button>
					{/each}
				</div>

				<!-- Pagination -->
				{#if responsesPage.totalPages > 1}
					<div class="flex items-center justify-between rounded-xl bg-white px-4 py-3 text-xs text-gray-500">
						<span>
							Page {responsesPage.page} of {responsesPage.totalPages} ({responsesPage.total} total)
						</span>
						<div class="flex items-center gap-2">
							<button
								type="button"
								disabled={currentPage <= 1}
								on:click={() => void loadResponses(currentPage - 1)}
								class="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 disabled:opacity-40"
							>
								Previous
							</button>
							<button
								type="button"
								disabled={currentPage >= responsesPage.totalPages}
								on:click={() => void loadResponses(currentPage + 1)}
								class="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 disabled:opacity-40"
							>
								Next
							</button>
						</div>
					</div>
				{/if}
			{:else}
				<div class="rounded-2xl border border-gray-100 bg-white py-14 text-center">
					<p class="text-sm font-medium text-gray-700">No matching feedback responses</p>
					<p class="mt-1 text-xs text-gray-400">Try clearing filters or wait for new user submissions.</p>
				</div>
			{/if}
		</div>
	{:else if activeTab === 'settings'}
		<!-- TAB 3: TRIGGERS & SCHEDULE -->
		{#if configLoading || (!config && !configError)}
			<div class="h-72 animate-pulse rounded-2xl bg-white p-6"></div>
		{:else if !config}
			<InlineRetry message="NPS settings unavailable" detail={configError} onRetry={loadConfig} />
		{:else}
			<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
				<div class="space-y-6 lg:col-span-8">
					<!-- Master Control & Copy -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
						<div class="flex items-start justify-between gap-4">
							<div>
								<h2 class="text-base font-semibold text-gray-900">Campaign &amp; Prompt Copy</h2>
								<p class="mt-0.5 text-xs text-gray-500">
									Current wave: <strong>v{config.campaignVersion}</strong>
								</p>
							</div>
							<button
								type="button"
								disabled={!canManage}
								on:click={() => {
									if (config) config = { ...config, enabled: !config.enabled };
								}}
								aria-pressed={config.enabled}
								aria-label="Enable NPS collection"
								class="relative h-6 w-11 flex-shrink-0 rounded-full transition-colors disabled:opacity-50
									{config.enabled ? 'bg-[#513BE2]' : 'bg-gray-300'}"
							>
								<span
									class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform
										{config.enabled ? 'translate-x-5' : ''}"
								></span>
							</button>
						</div>

						<div class="mt-4 space-y-4">
							<div>
								<label for="nps-campaign-name" class="block text-xs font-medium text-gray-700">
									Campaign Name
								</label>
								<input
									id="nps-campaign-name"
									type="text"
									disabled={!canManage}
									bind:value={config.campaignName}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3.5 py-2 text-sm text-gray-900 focus:border-[#513BE2] focus:outline-none disabled:bg-gray-50"
								/>
							</div>

							<div>
								<label for="nps-question" class="block text-xs font-medium text-gray-700">
									Survey Question
								</label>
								<textarea
									id="nps-question"
									rows="2"
									disabled={!canManage}
									bind:value={config.question}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3.5 py-2 text-sm text-gray-900 focus:border-[#513BE2] focus:outline-none disabled:bg-gray-50"
								></textarea>
							</div>
						</div>
					</div>

					<!-- Cooldown & Anti-Fatigue Rules -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
						<h2 class="text-base font-semibold text-gray-900">Scheduling &amp; Anti-Fatigue Guardrails</h2>
						<p class="mt-0.5 text-xs text-gray-500">
							Ensures respondents never see the survey again until their scheduled cooldown expires.
						</p>

						<div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div>
								<label for="nps-completed-cooldown" class="block text-xs font-medium text-gray-700">
									Cooldown After Answering (days)
								</label>
								<input
									id="nps-completed-cooldown"
									type="number"
									min="1"
									max="365"
									disabled={!canManage}
									bind:value={config.completedCooldownDays}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-dismiss-cooldown" class="block text-xs font-medium text-gray-700">
									Base Snooze After Dismissing (days)
								</label>
								<input
									id="nps-dismiss-cooldown"
									type="number"
									min="1"
									max="180"
									disabled={!canManage}
									bind:value={config.dismissCooldownDays}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-max-dismiss" class="block text-xs font-medium text-gray-700">
									Dismissals Before Long Snooze
								</label>
								<input
									id="nps-max-dismiss"
									type="number"
									min="1"
									max="10"
									disabled={!canManage}
									bind:value={config.maxDismissalsBeforeLongSnooze}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-long-snooze" class="block text-xs font-medium text-gray-700">
									Long Snooze Duration (days)
								</label>
								<input
									id="nps-long-snooze"
									type="number"
									min="30"
									max="365"
									disabled={!canManage}
									bind:value={config.longSnoozeDays}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-impression-hours" class="block text-xs font-medium text-gray-700">
									Min Hours Between Impressions
								</label>
								<input
									id="nps-impression-hours"
									type="number"
									min="1"
									max="168"
									disabled={!canManage}
									bind:value={config.impressionCooldownHours}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-min-points" class="block text-xs font-medium text-gray-700">
									Engagement Points Threshold
								</label>
								<input
									id="nps-min-points"
									type="number"
									min="1"
									max="50"
									disabled={!canManage}
									bind:value={config.minEngagementPoints}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-account-age" class="block text-xs font-medium text-gray-700">
									Minimum Account Age (days)
								</label>
								<input
									id="nps-account-age"
									type="number"
									min="0"
									max="90"
									disabled={!canManage}
									bind:value={config.minAccountAgeDays}
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</div>

							<div>
								<label for="nps-sample-rate" class="block text-xs font-medium text-gray-700">
									Traffic Sampling Rate: <strong>{config.sampleRatePercent}%</strong>
								</label>
								<input
									id="nps-sample-rate"
									type="range"
									min="1"
									max="100"
									disabled={!canManage}
									bind:value={config.sampleRatePercent}
									class="mt-3 w-full accent-[#513BE2]"
								/>
							</div>
						</div>
					</div>

					<!-- Action Trigger Matrix -->
					<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
						<h2 class="text-base font-semibold text-gray-900">Action Triggers</h2>
						<p class="mt-0.5 text-xs text-gray-500">
							Tracked value moments accumulate engagement points or trigger the prompt immediately when enabled.
						</p>

						<div class="mt-4 divide-y divide-gray-100">
							{#each config.triggers as trig}
								<div class="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
									<div class="flex items-center gap-3">
										<input
											type="checkbox"
											disabled={!canManage}
											bind:checked={trig.enabled}
											class="h-4 w-4 rounded border-gray-300 text-[#513BE2]"
										/>
										<div>
											<p class="text-xs font-semibold text-gray-800">{trig.label}</p>
											<p class="font-mono text-[11px] text-gray-400">{trig.action}</p>
										</div>
									</div>

									<div class="flex flex-wrap items-center gap-4 pl-7 sm:pl-0">
										<label class="flex items-center gap-1.5 text-xs text-gray-600">
											<span>Points:</span>
											<input
												type="number"
												min="0"
												max="10"
												disabled={!canManage || !trig.enabled}
												bind:value={trig.weight}
												class="w-14 rounded-lg border border-gray-200 px-2 py-1 text-xs"
											/>
										</label>

										<label class="flex cursor-pointer items-center gap-1.5 text-xs text-gray-700">
											<input
												type="checkbox"
												disabled={!canManage || !trig.enabled}
												bind:checked={trig.immediateTrigger}
												class="rounded border-gray-300 text-[#DB3EC6]"
											/>
											<span>Immediate Milestone</span>
										</label>
									</div>
								</div>
							{/each}
						</div>

						{#if canManage}
							<div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
								<button
									type="button"
									on:click={() => {
										newWaveName = config?.campaignName || 'Platform Pulse';
										waveModalOpen = true;
									}}
									class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
								>
									Start New Campaign Wave
								</button>

								<button
									type="button"
									disabled={configSaving}
									on:click={handleSaveConfig}
									class="rounded-xl bg-gray-900 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-gray-800 disabled:opacity-50"
								>
									{configSaving ? 'Saving…' : 'Save NPS Configuration'}
								</button>
							</div>
						{/if}
					</div>
				</div>

				<!-- Live Preview Sidebar -->
				<div class="lg:col-span-4">
					<div class="sticky top-6 rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
						<p class="text-xs font-semibold tracking-wider text-gray-400 uppercase">
							Live Widget Preview
						</p>
						<div class="mt-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-lg">
							<div
								class="h-1 w-full"
								style="background: linear-gradient(90deg, #DB3EC6 0%, #8B3AD4 50%, #513BE2 100%);"
							></div>
							<div class="p-4">
								<span class="inline-flex items-center gap-1.5 rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#513BE2]">
									Quick feedback
								</span>
								<p class="mt-2 text-sm font-semibold text-gray-900">{config.question}</p>
								<div class="mt-3 grid grid-cols-11 gap-1">
									{#each Array.from({ length: 11 }, (_, i) => i) as n}
										<div class="flex h-7 items-center justify-center rounded border border-gray-200 text-[10px] font-semibold text-gray-600">
											{n}
										</div>
									{/each}
								</div>
								<div class="mt-1.5 flex justify-between text-[10px] text-gray-400">
									<span>0 · Not likely</span>
									<span>10 · Very likely</span>
								</div>
							</div>
						</div>
						<p class="mt-3 text-[11px] leading-relaxed text-gray-500">
							Shown as a non-intrusive bottom-right floating card on desktop and a thumb-friendly bottom sheet on mobile.
						</p>
					</div>
				</div>
			</div>
		{/if}
	{/if}
</div>

<!-- Triage Drawer / Modal -->
{#if selectedResponse}
	<div
		use:modal={{ onClose: closeTriage, closeOnEscape: !triageSaving, disabled: triageSaving }}
		role="dialog"
		aria-modal="true"
		aria-labelledby="feedback-triage-title"
		class="fixed inset-0 z-50 flex items-end justify-end bg-black/40 backdrop-blur-xs sm:items-stretch"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close drawer" class="fixed inset-0 cursor-default" disabled={triageSaving} on:click={closeTriage}></button>
		<div class="relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-full sm:w-[460px] sm:rounded-none">
			<div class="flex items-center justify-between border-b border-gray-100 px-5 py-4">
				<div class="flex items-center gap-3">
					<span class="inline-flex h-10 w-10 items-center justify-center rounded-xl border text-base font-bold {scorePillClass(selectedResponse.score)}">
						{selectedResponse.score}
					</span>
					<div>
						<h3 id="feedback-triage-title" class="text-sm font-semibold text-gray-900">
							{selectedResponse.userName || selectedResponse.userEmail || selectedResponse.userId}
						</h3>
						<p class="text-xs text-gray-400">{selectedResponse.userEmail || 'No email on record'}</p>
					</div>
				</div>
				<button
					type="button"
					on:click={closeTriage}
					disabled={triageSaving}
					aria-label="Close drawer"
					class="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
				>
					✕
				</button>
			</div>

			<div class="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
				<!-- Context Metadata -->
				<div class="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3.5">
					<div>
						<p class="text-gray-400">Role</p>
						<p class="mt-0.5 font-semibold text-gray-800">{selectedResponse.userRole}</p>
					</div>
					<div>
						<p class="text-gray-400">Touchpoint</p>
						<p class="mt-0.5 font-semibold text-gray-800">
							{formatActionLabel(selectedResponse.triggerAction)}
						</p>
					</div>
					<div>
						<p class="text-gray-400">Device &amp; Path</p>
						<p class="mt-0.5 truncate font-medium text-gray-700">
							{selectedResponse.deviceType} · {selectedResponse.pagePath || '/'}
						</p>
					</div>
					<div>
						<p class="text-gray-400">Submitted</p>
						<p class="mt-0.5 font-medium text-gray-700">
							{formatRelative(selectedResponse.createdAt)}
						</p>
					</div>
				</div>

				<!-- Tags & Comment -->
				<div>
					<p class="font-semibold text-gray-500 uppercase">Drivers &amp; Feedback</p>
					{#if selectedResponse.tags?.length}
						<div class="mt-2 flex flex-wrap gap-1.5">
							{#each selectedResponse.tags as tag}
								<span class="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-[#513BE2]">
									{tag}
								</span>
							{/each}
						</div>
					{/if}
					<div class="mt-2.5 rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 text-sm text-gray-800">
						{selectedResponse.comment || 'No written comment submitted.'}
					</div>
					{#if selectedResponse.followUpRequested && selectedResponse.userEmail}
						<div class="mt-2.5 flex items-center justify-between rounded-xl bg-rose-50 px-3.5 py-2.5 text-rose-800">
							<span class="font-medium">User requested follow-up</span>
							<a
								href="mailto:{selectedResponse.userEmail}?subject={encodeURIComponent('Thank you for your Rondwell feedback')}"
								class="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
							>
								Email User
							</a>
						</div>
					{/if}
				</div>

				<!-- Admin Notes History -->
				{#if selectedResponse.adminNotes?.length}
					<div>
						<p class="mb-2 font-semibold text-gray-500 uppercase">Team Notes</p>
						<div class="space-y-2">
							{#each selectedResponse.adminNotes as n}
								<div class="rounded-xl border border-gray-100 bg-white p-3">
									<div class="flex items-center justify-between text-[11px] text-gray-400">
										<span class="font-semibold text-gray-700">{n.adminName || n.adminEmail}</span>
										<span>{formatRelative(n.createdAt)}</span>
									</div>
									<p class="mt-1 text-xs text-gray-700">{n.note}</p>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				{#if canManage}
					<div class="space-y-3 border-t border-gray-100 pt-4">
						<div>
							<label for="triage-status" class="block font-semibold text-gray-700">Triage Status</label>
							<select
								id="triage-status"
								bind:value={triageStatus}
								class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-800"
							>
								<option value="NEW">New</option>
								<option value="REVIEWED">Reviewed</option>
								<option value="FOLLOWED_UP">Followed Up</option>
								<option value="RESOLVED">Resolved</option>
							</select>
						</div>

						<div>
							<label for="triage-note" class="block font-semibold text-gray-700">Add Internal Note</label>
							<textarea
								id="triage-note"
								rows="3"
								bind:value={triageNote}
								placeholder="Summarize follow-up actions or root cause..."
								class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-800"
							></textarea>
						</div>

						<button
							type="button"
							disabled={triageSaving}
							on:click={saveTriage}
							class="w-full rounded-xl bg-gray-900 py-2.5 text-xs font-semibold text-white transition hover:bg-gray-800 disabled:opacity-50"
						>
							{triageSaving ? 'Saving…' : 'Update Feedback Triage'}
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<!-- Start New Campaign Wave Modal -->
{#if waveModalOpen}
	<div
		use:modal={{ onClose: closeWaveModal, closeOnEscape: !startingWave, disabled: startingWave, initialFocus: '#wave-name' }}
		role="dialog"
		aria-modal="true"
		aria-labelledby="feedback-wave-title"
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={startingWave} on:click={closeWaveModal}></button>
		<div class="relative z-10 w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
			<h3 id="feedback-wave-title" class="text-base font-semibold text-gray-900">Start New NPS Campaign Wave</h3>
			<p class="mt-1 text-xs text-gray-500">
				Increments the campaign version for fresh wave reporting. Users who already submitted feedback remain protected by their cooldown schedule, and opted-out users stay opted out.
			</p>

			<div class="mt-4 space-y-3">
				<div>
					<label for="wave-name" class="block text-xs font-medium text-gray-700">Wave Name</label>
					<input
						id="wave-name"
						type="text"
						bind:value={newWaveName}
						placeholder="e.g. Q4 Product Pulse"
						class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
					/>
				</div>

				<label class="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
					<input
						type="checkbox"
						bind:checked={resetDismissalsOnWave}
						class="rounded border-gray-300 text-[#513BE2]"
					/>
					<span>Refresh snoozes for users who only dismissed (never answered)</span>
				</label>
			</div>

			<div class="mt-5 flex justify-end gap-2">
				<button
					type="button"
					on:click={closeWaveModal}
					disabled={startingWave}
					class="rounded-xl border border-gray-200 px-4 py-2 text-xs font-medium text-gray-700"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={startingWave}
					on:click={handleStartWave}
					class="rounded-xl bg-[#513BE2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#412CC8] disabled:opacity-50"
				>
					{startingWave ? 'Starting…' : 'Launch New Wave'}
				</button>
			</div>
		</div>
	</div>
{/if}
