<!--
	Generate a report, read it, save it, and get back to the ones you kept.

	One component for all five dashboards. They previously carried five copies
	of the same forty lines, which is how three of them ended up with the bug
	that assigned an ERROR MESSAGE to the variable holding the report:

	    aiSummary = result.summary || result.error || 'Unable to generate…'

	Harmless while a report was read-only. Now that a report can be saved, it
	would let someone save "Please sign in again" as an analysis of their event,
	so errors and reports are separate state here and an error never replaces a
	report that is already on screen.
-->
<script lang="ts">
	import Icon from '@iconify/svelte';
	import { untrack } from 'svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { toast } from '$lib/stores/toast.store';
	import { accentStyle } from '$lib/ai-report/theme';
	import { formatReportDateTime } from '$lib/ai-report/format';
	import { copyReport, printReport } from '$lib/ai-report/reportActions';
	import {
		AI_SAVED_REPORT_LIMIT_CODE,
		defaultAiReportTitle,
		type AiAccent,
		type AiAppearance,
		type AiEntityType,
		type AiReportsApi,
		type SavedAiReport
	} from '$lib/ai-report/types';
	import { aiReportsApi } from '$lib/services/aiReports.services';
	import {
		cardClass,
		cardTitleClass,
		mutedClass,
		panelClass,
		primaryButtonClass,
		secondaryButtonClass
	} from '$lib/ai-report/ui';
	import AiReportDocument from './AiReportDocument.svelte';
	import AiSavedReports from './AiSavedReports.svelte';

	interface Props {
		entityType: AiEntityType;
		entityId: string;
		/** The event's title, the collection's name… shown as the report's subject. */
		entityName?: string;
		appearance?: AiAppearance;
		accent?: AiAccent;
		/** Injected by the preview harness and by tests. */
		api?: AiReportsApi;
	}

	let {
		entityType,
		entityId,
		entityName = '',
		appearance = 'classic',
		accent = 'blue',
		api = aiReportsApi
	}: Props = $props();

	const BLURB: Record<AiEntityType, string> = {
		event: 'an AI analysis of your event performance',
		collection: 'an AI analysis of your collection performance',
		vendor: 'an AI analysis of your vendor performance',
		exhibitor: 'an AI analysis of your exhibitor performance',
		speaker: 'an AI analysis of your speaking performance'
	};

	/* ── current report ── */
	let content = $state('');
	let generatedAt = $state<string | null>(null);
	let draftId = $state<string | null>(null);
	let savedReport = $state<SavedAiReport | null>(null);
	let generating = $state(false);
	let generateError = $state('');

	let saving = $state(false);
	let saveError = $state('');
	let limitReached = $state(false);

	/* ── saved list ── */
	let reports = $state<SavedAiReport[]>([]);
	let total = $state(0);
	let maxSaved = $state(50);
	let nextCursor = $state<string | null>(null);
	let listLoading = $state(false);
	let listError = $state('');
	let loadingMore = $state(false);
	let rowBusyId = $state<string | null>(null);

	/* ── dialogs ── */
	let confirmRegenerate = $state(false);
	let pendingDelete = $state<SavedAiReport | null>(null);
	let deleting = $state(false);
	let deleteError = $state<string | null>(null);

	/**
	 * Every async result is tagged with the entity it was asked for.
	 *
	 * SvelteKit reuses a page component across `/events/A/insights` →
	 * `/events/B/insights`, so a generation started for A can resolve after the
	 * user is looking at B. Without this guard that response lands in B's card
	 * and the user saves one event's analysis against another.
	 */
	let requestToken = $state(0);
	const currentKey = $derived(`${entityType}:${entityId}`);

	function resetForEntity() {
		requestToken += 1;
		content = '';
		generatedAt = null;
		draftId = null;
		savedReport = null;
		generating = false;
		generateError = '';
		saving = false;
		saveError = '';
		limitReached = false;
		reports = [];
		total = 0;
		nextCursor = null;
		listError = '';
		loadingMore = false;
		rowBusyId = null;
		confirmRegenerate = false;
		pendingDelete = null;
	}

	// Reads `currentKey` and writes everything else, so the write-back has to be
	// untracked or the effect retriggers itself forever.
	$effect(() => {
		const key = currentKey;
		untrack(() => {
			resetForEntity();
			if (entityId) void loadList();
		});
		return () => {
			void key;
		};
	});

	const reportTitle = $derived(savedReport?.title ?? defaultAiReportTitle(entityType));
	const hasReport = $derived(content.length > 0);
	const canSave = $derived(hasReport && !savedReport && !!draftId);

	async function loadList() {
		const token = requestToken;
		const forType = entityType;
		const forId = entityId;
		listLoading = true;
		listError = '';
		const result = await api.list(forType, forId);
		if (token !== requestToken) return;
		listLoading = false;
		if (!result.ok) {
			listError = result.error;
			return;
		}
		reports = result.data.reports;
		total = result.data.total;
		maxSaved = result.data.maxSaved;
		nextCursor = result.data.nextCursor;
	}

	async function loadMore() {
		if (loadingMore || !nextCursor) return;
		const token = requestToken;
		loadingMore = true;
		const result = await api.list(entityType, entityId, { cursor: nextCursor });
		if (token !== requestToken) return;
		loadingMore = false;
		if (!result.ok) {
			toast.error(result.error);
			return;
		}
		const seen = new Set(reports.map((r) => r.id));
		reports = [...reports, ...result.data.reports.filter((r) => !seen.has(r.id))];
		total = result.data.total;
		nextCursor = result.data.nextCursor;
	}

	function requestGenerate() {
		// Replacing an UNSAVED report loses it for good; a saved one is still in
		// the list below, so only the first case is worth interrupting for.
		if (hasReport && !savedReport) {
			confirmRegenerate = true;
			return;
		}
		void generate();
	}

	async function generate() {
		if (generating || !entityId) return;
		confirmRegenerate = false;
		const token = requestToken;
		generating = true;
		generateError = '';
		saveError = '';
		limitReached = false;

		const result = await api.generate(entityType, entityId);
		if (token !== requestToken) return;
		generating = false;

		if (!result.ok) {
			// Deliberately does not touch `content`: a failed retry must leave the
			// report the user is reading exactly where it was.
			generateError = result.error;
			return;
		}
		content = result.data.content;
		generatedAt = result.data.generatedAt;
		draftId = result.data.reportId;
		savedReport = null;
	}

	async function save() {
		if (!draftId || saving || savedReport) return;
		const token = requestToken;
		saving = true;
		saveError = '';
		const result = await api.save(draftId, defaultAiReportTitle(entityType));
		if (token !== requestToken) return;
		saving = false;

		if (!result.ok) {
			saveError = result.error;
			if (result.code === AI_SAVED_REPORT_LIMIT_CODE) limitReached = true;
			toast.error(result.error);
			return;
		}

		savedReport = result.data;
		reports = [result.data, ...reports.filter((r) => r.id !== result.data.id)];
		total += 1;
		toast.success('Report saved');
	}

	async function rename(id: string, title: string) {
		const token = requestToken;
		const previous = reports;
		// Optimistic: a rename is the kind of edit where waiting for a round trip
		// to see your own typing feels broken.
		reports = reports.map((r) => (r.id === id ? { ...r, title } : r));
		if (savedReport?.id === id) savedReport = { ...savedReport, title };
		rowBusyId = id;
		const result = await api.rename(id, title);
		if (token !== requestToken) return;
		rowBusyId = null;
		if (!result.ok) {
			reports = previous;
			if (savedReport?.id === id) {
				savedReport = previous.find((r) => r.id === id) ?? savedReport;
			}
			toast.error(result.error);
		}
	}

	async function confirmDelete() {
		const target = pendingDelete;
		if (!target || deleting) return;
		const token = requestToken;
		deleting = true;
		deleteError = null;
		const result = await api.remove(target.id);
		if (token !== requestToken) return;
		deleting = false;

		if (!result.ok) {
			deleteError = result.error;
			return;
		}

		reports = reports.filter((r) => r.id !== target.id);
		total = Math.max(0, total - 1);
		pendingDelete = null;
		// The on-screen report was this one: its draft is gone with it, so it can
		// never be saved again. Say so rather than leaving a button that 404s.
		if (savedReport?.id === target.id) {
			savedReport = null;
			draftId = null;
		}
		toast.success('Summary deleted');
	}

	async function copy(markdown: string) {
		const how = await copyReport(markdown);
		if (how === 'failed') toast.error("The report couldn't be copied.");
		else toast.success('Report copied');
	}

	function print(report: { content: string; title: string; savedAt?: string | null; generatedAt?: string | null }) {
		void printReport({
			content: report.content,
			title: report.title,
			subject: entityName,
			entityType,
			generatedAt: report.generatedAt ?? null,
			savedAt: report.savedAt ?? null,
			accent
		});
	}
</script>

<div class="ai-studio {cardClass(appearance)}" style={accentStyle(accent)}>
	<!-- Zone A — header and generate -->
	<div class="mb-4 flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0">
			<h3 class={cardTitleClass(appearance)}>AI-Generated Summary</h3>
			<p class="mt-0.5 text-xs font-normal {mutedClass(appearance)}">
				A written analysis of your numbers, with highlights and what to do next.
			</p>
		</div>
		<button
			type="button"
			class={primaryButtonClass(appearance)}
			disabled={generating || !entityId}
			aria-busy={generating}
			onclick={requestGenerate}
		>
			{#if generating}
				<span class="spinner" aria-hidden="true"></span>
				Generating…
			{:else}
				<Icon icon="solar:magic-stick-3-bold" class="h-4 w-4" aria-hidden="true" />
				{hasReport ? 'Generate new summary' : 'Generate Summary'}
			{/if}
		</button>
	</div>

	<!-- Zone B — the current report -->
	{#if generateError}
		<div
			role="alert"
			class="mb-3 flex flex-col items-start gap-2 {panelClass(
				appearance
			)} border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"
		>
			<span class="flex items-start gap-2">
				<Icon icon="solar:danger-triangle-bold" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
				{generateError}
			</span>
			<button type="button" class={secondaryButtonClass(appearance)} onclick={() => void generate()}>
				Try again
			</button>
		</div>
	{/if}

	<div class="relative">
		{#if generating && !hasReport}
			<!-- Holds the card's height steady for the 5-20 seconds a generation
			     takes, so nothing below it jumps when the report lands. -->
			<div class="skeleton {panelClass(appearance)}" aria-hidden="true">
				<div class="sk sk-chip"></div>
				<div class="sk sk-title"></div>
				<div class="sk sk-meta"></div>
				<div class="sk sk-line"></div>
				<div class="sk sk-line"></div>
				<div class="sk sk-line short"></div>
				<div class="sk sk-line"></div>
				<div class="sk sk-line short"></div>
			</div>
			<p class="sr-only" role="status">Generating your summary…</p>
		{:else if hasReport}
			<div class:dimmed={generating}>
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
					{#if savedReport}
						<span class="status saved">
							<Icon icon="solar:check-circle-bold" class="h-3.5 w-3.5" aria-hidden="true" />
							Saved {formatReportDateTime(savedReport.savedAt)}
						</span>
					{:else}
						<span class="status">Not saved yet</span>
					{/if}

					<div class="flex flex-wrap gap-2">
						{#if savedReport}
							<span class="{secondaryButtonClass(appearance)} pointer-events-none opacity-60">
								<Icon icon="solar:check-circle-bold" class="h-3.5 w-3.5" aria-hidden="true" />
								Saved
							</span>
						{:else}
							<button
								type="button"
								class={primaryButtonClass(appearance)}
								disabled={!canSave || saving}
								aria-busy={saving}
								onclick={() => void save()}
							>
								{#if saving}
									<span class="spinner" aria-hidden="true"></span>
									Saving…
								{:else}
									<Icon icon="solar:bookmark-bold" class="h-4 w-4" aria-hidden="true" />
									Save report
								{/if}
							</button>
						{/if}
						<button
							type="button"
							class={secondaryButtonClass(appearance)}
							onclick={() => void copy(content)}
						>
							<Icon icon="solar:copy-bold" class="h-3.5 w-3.5" aria-hidden="true" />
							Copy
						</button>
						<button
							type="button"
							class={secondaryButtonClass(appearance)}
							onclick={() =>
								print({ content, title: reportTitle, generatedAt, savedAt: savedReport?.savedAt ?? null })}
						>
							<Icon icon="solar:printer-bold" class="h-3.5 w-3.5" aria-hidden="true" />
							Print / PDF
						</button>
					</div>
				</div>

				{#if !draftId && !savedReport}
					<p class="mb-3 text-xs {mutedClass(appearance)}">
						This summary can't be saved right now. Generate a new one to save it.
					</p>
				{/if}

				{#if saveError}
					<p role="alert" class="mb-3 text-xs font-medium text-[#B4285C]">{saveError}</p>
				{/if}

				{#if limitReached}
					<p class="mb-3 {panelClass(appearance)} border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
						Delete a saved report below to make room for this one.
					</p>
				{/if}

				<AiReportDocument
					{content}
					title={reportTitle}
					subject={entityName}
					{entityType}
					{generatedAt}
					savedAt={savedReport?.savedAt ?? null}
					{accent}
				/>
			</div>
		{:else if !generateError}
			<div class="empty {panelClass(appearance)}">
				<span class="empty-tile" aria-hidden="true">
					<Icon icon="solar:magic-stick-3-bold" class="h-5 w-5" />
				</span>
				<p class="empty-title">No summary yet</p>
				<p class="empty-copy {mutedClass(appearance)}">
					Generate {BLURB[entityType]} — what is working, what needs attention, and what to do next.
				</p>
			</div>
		{/if}
	</div>

	<!-- Zone C — saved reports -->
	<AiSavedReports
		{reports}
		{total}
		{maxSaved}
		loading={listLoading}
		error={listError}
		hasMore={!!nextCursor}
		{loadingMore}
		busyId={rowBusyId}
		subject={entityName}
		{appearance}
		{accent}
		onRetry={() => void loadList()}
		onLoadMore={() => void loadMore()}
		onRename={rename}
		onDelete={(report) => {
			deleteError = null;
			pendingDelete = report;
		}}
		onCopy={(report) => void copy(report.content)}
		onPrint={(report) => print(report)}
	/>
</div>

<ConfirmModal
	open={confirmRegenerate}
	title="Generate a new summary?"
	message="The summary on screen hasn't been saved and will be replaced."
	confirmLabel="Generate new"
	cancelLabel="Keep this one"
	onConfirm={() => void generate()}
	onCancel={() => (confirmRegenerate = false)}
/>

<ConfirmModal
	open={!!pendingDelete}
	title="Delete this saved summary?"
	message="This can't be undone."
	detail={pendingDelete?.title ?? ''}
	confirmLabel="Delete"
	danger
	busy={deleting}
	errorMessage={deleteError}
	onConfirm={() => void confirmDelete()}
	onCancel={() => {
		pendingDelete = null;
		deleteError = null;
	}}
/>

<style>
	:global(.ai-studio .ai-primary) {
		background: linear-gradient(90deg, var(--ai-from), var(--ai-to));
	}

	:global(.ai-studio .ai-primary:not(:disabled):hover) {
		filter: brightness(1.06);
	}

	:global(.ai-studio .ai-primary:focus-visible),
	:global(.ai-studio .ai-secondary:focus-visible) {
		outline: 2px solid var(--ai-accent);
		outline-offset: 2px;
	}

	.spinner {
		width: 14px;
		height: 14px;
		border: 2px solid rgba(255, 255, 255, 0.45);
		border-top-color: #ffffff;
		border-radius: 50%;
		animation: ai-spin 0.7s linear infinite;
	}

	@keyframes ai-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.status {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		border-radius: 999px;
		border: 1px solid #e4e2ec;
		background: #f7f6fa;
		padding: 4px 10px;
		font-size: 11px;
		font-weight: 600;
		color: #6b6878;
		white-space: nowrap;
	}

	.status.saved {
		border-color: #c6ead6;
		background: #ecfaf1;
		color: #10713f;
	}

	/* ── empty state ── */

	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 34px 20px;
		text-align: center;
		border: 1px dashed #dedbe8;
		background: #fcfbfe;
	}

	.empty-tile {
		display: inline-grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: var(--ai-accent-soft);
		color: var(--ai-accent-ink);
	}

	.empty-title {
		margin: 4px 0 0;
		font-size: 14px;
		font-weight: 600;
		color: #17161e;
	}

	.empty-copy {
		margin: 0;
		max-width: 30rem;
		font-size: 13px;
		font-weight: 400;
		line-height: 1.55;
	}

	/* ── loading skeleton ── */

	.skeleton {
		border: 1px solid #eceaf2;
		background: #ffffff;
		padding: 24px;
	}

	.sk {
		border-radius: 6px;
		background: linear-gradient(90deg, #f1eff6 25%, #e7e4f0 37%, #f1eff6 63%);
		background-size: 400% 100%;
		animation: ai-shimmer 1.4s ease infinite;
	}

	.sk-chip {
		width: 128px;
		height: 20px;
		border-radius: 999px;
		margin-bottom: 14px;
	}
	.sk-title {
		width: 62%;
		height: 26px;
		margin-bottom: 10px;
	}
	.sk-meta {
		width: 38%;
		height: 12px;
		margin-bottom: 24px;
	}
	.sk-line {
		width: 100%;
		height: 12px;
		margin-bottom: 11px;
	}
	.sk-line.short {
		width: 72%;
	}

	@keyframes ai-shimmer {
		0% {
			background-position: 100% 50%;
		}
		100% {
			background-position: 0 50%;
		}
	}

	/* A regeneration keeps the previous report readable underneath. */
	.dimmed {
		opacity: 0.45;
		transition: opacity 150ms ease;
		pointer-events: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.sk,
		.spinner {
			animation: none;
		}
		.dimmed {
			transition: none;
		}
	}
</style>
