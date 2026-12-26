<!--
	The list of reports the user chose to keep.

	Presentational on purpose: the studio owns the array, because saving a new
	report has to insert into this list and the two must never hold separate
	copies of the same state.

	The date and time a report was saved is the hero of each row — it is how a
	user tells two summaries of the same event apart, and it was the specific
	thing asked for ("tagged with the date and time it was saved").
-->
<script lang="ts">
	import Icon from '@iconify/svelte';
	import { slide } from 'svelte/transition';
	import { buildReportDoc } from '$lib/ai-report/reportDoc';
	import { formatReportDateTime, formatReportDateTimeLong, isoDateTime } from '$lib/ai-report/format';
	import { AI_REPORT_TITLE_MAX, type AiAccent, type AiAppearance, type SavedAiReport } from '$lib/ai-report/types';
	import { mutedClass, panelClass, secondaryButtonClass } from '$lib/ai-report/ui';
	import AiReportDocument from './AiReportDocument.svelte';

	interface Props {
		reports: SavedAiReport[];
		total: number;
		maxSaved: number;
		loading?: boolean;
		error?: string;
		hasMore?: boolean;
		loadingMore?: boolean;
		busyId?: string | null;
		subject?: string;
		appearance?: AiAppearance;
		accent?: AiAccent;
		onRetry?: () => void;
		onLoadMore?: () => void;
		onRename?: (id: string, title: string) => void | Promise<void>;
		onDelete?: (report: SavedAiReport) => void;
		onCopy?: (report: SavedAiReport) => void;
		onPrint?: (report: SavedAiReport) => void;
	}

	let {
		reports,
		total,
		maxSaved,
		loading = false,
		error = '',
		hasMore = false,
		loadingMore = false,
		busyId = null,
		subject = '',
		appearance = 'classic',
		accent = 'blue',
		onRetry,
		onLoadMore,
		onRename,
		onDelete,
		onCopy,
		onPrint
	}: Props = $props();

	/**
	 * Which rows are open, and which have EVER been open.
	 *
	 * A report is a few hundred nodes of typeset document, so rendering all of
	 * them for a list of fifty would be wasteful. Rendering only on first
	 * expand and keeping it mounted afterwards means the first open costs
	 * something and every re-open is instant.
	 */
	let openIds = $state(new Set<string>());
	let mountedIds = $state(new Set<string>());

	let renamingId = $state<string | null>(null);
	let renameValue = $state('');
	let renameInput = $state<HTMLInputElement | null>(null);

	const listId = $props.id();

	function toggle(id: string) {
		const next = new Set(openIds);
		if (next.has(id)) {
			next.delete(id);
		} else {
			next.add(id);
			if (!mountedIds.has(id)) mountedIds = new Set(mountedIds).add(id);
		}
		openIds = next;
	}

	function startRename(report: SavedAiReport) {
		renamingId = report.id;
		renameValue = report.title;
		// Focus after the input exists.
		queueMicrotask(() => renameInput?.focus());
	}

	function cancelRename(returnFocusTo?: HTMLElement | null) {
		renamingId = null;
		renameValue = '';
		returnFocusTo?.focus();
	}

	async function commitRename(report: SavedAiReport) {
		const title = renameValue.trim();
		if (!title || title === report.title) {
			renamingId = null;
			return;
		}
		renamingId = null;
		await onRename?.(report.id, title);
	}

	const excerptOf = (content: string) => buildReportDoc(content).excerpt;
</script>

<section class="mt-6 border-t border-black/5 pt-5" aria-labelledby="{listId}-heading">
	<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
		<h4
			id="{listId}-heading"
			class="flex items-center gap-2 text-sm font-semibold {appearance === 'glass'
				? 'text-[#17161E]'
				: 'text-gray-900'}"
		>
			Saved reports
			{#if total > 0}
				<span class="count">{total}</span>
			{/if}
		</h4>
		{#if total >= maxSaved}
			<p class="text-xs {mutedClass(appearance)}">
				Limit of {maxSaved} reached — delete one to save another.
			</p>
		{/if}
	</div>

	{#if loading}
		<ul class="space-y-2" aria-busy="true">
			{#each [0, 1, 2] as row (row)}
				<li class="h-[72px] animate-pulse {panelClass(appearance)} bg-black/5"></li>
			{/each}
		</ul>
	{:else if error}
		<div
			role="alert"
			class="flex flex-col items-start gap-2 {panelClass(
				appearance
			)} border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"
		>
			<span class="flex items-start gap-2">
				<Icon icon="solar:cloud-cross-bold" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
				{error}
			</span>
			{#if onRetry}
				<button type="button" class={secondaryButtonClass(appearance)} onclick={onRetry}>
					<Icon icon="solar:refresh-bold" class="h-3.5 w-3.5" aria-hidden="true" />
					Try again
				</button>
			{/if}
		</div>
	{:else if reports.length === 0}
		<p class="text-sm {mutedClass(appearance)}">
			Summaries you save will appear here, so you can come back to them later.
		</p>
	{:else}
		<ul class="space-y-2">
			{#each reports as report (report.id)}
				{@const isOpen = openIds.has(report.id)}
				{@const isBusy = busyId === report.id}
				<li
					class="overflow-hidden {panelClass(appearance)} border border-black/6 bg-white/70"
					class:busy={isBusy}
				>
					<div class="flex items-start gap-2 p-3">
						<button
							type="button"
							class="row-head flex min-w-0 flex-1 items-start gap-3 text-left"
							aria-expanded={isOpen}
							aria-controls="{listId}-{report.id}"
							onclick={() => toggle(report.id)}
						>
							<span class="doc-tile" aria-hidden="true">
								<Icon icon="solar:document-text-bold" class="h-4 w-4" />
							</span>
							<span class="min-w-0 flex-1">
								<span class="flex flex-wrap items-center gap-x-2 gap-y-1">
									{#if renamingId !== report.id}
										<span
											class="truncate text-sm font-semibold {appearance === 'glass'
												? 'text-[#17161E]'
												: 'text-gray-900'}">{report.title}</span
										>
									{/if}
									<span class="stamp" title={formatReportDateTimeLong(report.savedAt)}>
										<Icon icon="solar:clock-circle-bold" class="h-3 w-3" aria-hidden="true" />
										<!-- One flex item, not two: the container's `gap` would otherwise
										     land between "Saved" and the date on top of the space. -->
										<span
											>Saved <time datetime={isoDateTime(report.savedAt)}
												>{formatReportDateTime(report.savedAt)}</time
											></span
										>
									</span>
								</span>
								{#if renamingId !== report.id}
									<span class="mt-1 block line-clamp-2 text-xs font-normal {mutedClass(appearance)}">
										{excerptOf(report.content)}
									</span>
								{/if}
							</span>
							<Icon
								icon="solar:alt-arrow-down-linear"
								class="mt-1 h-4 w-4 shrink-0 transition-transform {isOpen ? 'rotate-180' : ''}"
								aria-hidden="true"
							/>
						</button>
					</div>

					{#if renamingId === report.id}
						<form
							class="flex flex-wrap items-center gap-2 px-3 pb-3"
							onsubmit={(e) => {
								e.preventDefault();
								void commitRename(report);
							}}
						>
							<label class="sr-only" for="{listId}-rename-{report.id}">Report title</label>
							<input
								id="{listId}-rename-{report.id}"
								bind:this={renameInput}
								bind:value={renameValue}
								maxlength={AI_REPORT_TITLE_MAX}
								class="ai-input min-w-0 flex-1 rounded-lg border border-black/10 bg-white px-3 py-2 text-sm focus:outline-none"
								onkeydown={(e) => {
									if (e.key === 'Escape') {
										e.preventDefault();
										cancelRename();
									}
								}}
							/>
							<button type="submit" class={secondaryButtonClass(appearance)}>Save</button>
							<button
								type="button"
								class={secondaryButtonClass(appearance)}
								onclick={() => cancelRename()}>Cancel</button
							>
						</form>
					{/if}

					{#if mountedIds.has(report.id)}
						<div id="{listId}-{report.id}" hidden={!isOpen}>
							{#if isOpen}
								<div transition:slide={{ duration: 160 }} class="border-t border-black/5 p-3">
									<AiReportDocument
										content={report.content}
										title={report.title}
										{subject}
										entityType={report.entityType}
										generatedAt={report.generatedAt}
										savedAt={report.savedAt}
										{accent}
									/>
									<div class="mt-3 flex flex-wrap gap-2">
										<button
											type="button"
											class={secondaryButtonClass(appearance)}
											onclick={() => onCopy?.(report)}
										>
											<Icon icon="solar:copy-bold" class="h-3.5 w-3.5" aria-hidden="true" />
											Copy
										</button>
										<button
											type="button"
											class={secondaryButtonClass(appearance)}
											onclick={() => onPrint?.(report)}
										>
											<Icon icon="solar:printer-bold" class="h-3.5 w-3.5" aria-hidden="true" />
											Print / PDF
										</button>
										<button
											type="button"
											class={secondaryButtonClass(appearance)}
											disabled={isBusy}
											onclick={() => startRename(report)}
										>
											<Icon icon="solar:pen-bold" class="h-3.5 w-3.5" aria-hidden="true" />
											Rename
										</button>
										<button
											type="button"
											class="{secondaryButtonClass(appearance)} danger"
											disabled={isBusy}
											onclick={() => onDelete?.(report)}
										>
											<Icon icon="solar:trash-bin-trash-bold" class="h-3.5 w-3.5" aria-hidden="true" />
											Delete
										</button>
									</div>
								</div>
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>

		{#if hasMore}
			<div class="mt-3 flex flex-wrap items-center justify-between gap-2">
				<p class="text-xs {mutedClass(appearance)}">Showing {reports.length} of {total}</p>
				<button
					type="button"
					class={secondaryButtonClass(appearance)}
					disabled={loadingMore}
					onclick={onLoadMore}
				>
					{#if loadingMore}
						<Icon icon="solar:refresh-bold" class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
					{/if}
					Show more
				</button>
			</div>
		{/if}
	{/if}
</section>

<style>
	.count {
		display: inline-grid;
		place-items: center;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--ai-accent-soft, #eff5ff);
		color: var(--ai-accent-ink, #1d4ed8);
		font-size: 11px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.doc-tile {
		display: inline-grid;
		place-items: center;
		width: 30px;
		height: 30px;
		flex: none;
		border-radius: 9px;
		background: var(--ai-accent-soft, #eff5ff);
		color: var(--ai-accent-ink, #1d4ed8);
	}

	/* The saved stamp is the row's identity, so it is a chip rather than
	   another line of grey metadata. */
	.stamp {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		border-radius: 999px;
		background: #ecfaf1;
		border: 1px solid #c6ead6;
		padding: 2px 8px;
		font-size: 11px;
		font-weight: 600;
		color: #10713f;
		white-space: nowrap;
	}

	.row-head {
		border-radius: 10px;
	}

	.row-head:focus-visible {
		outline: 2px solid var(--ai-accent, #2563eb);
		outline-offset: 2px;
	}

	li.busy {
		opacity: 0.55;
		pointer-events: none;
	}

	:global(.ai-input:focus) {
		border-color: var(--ai-accent, #2563eb);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--ai-accent, #2563eb) 18%, transparent);
	}

	:global(.ai-secondary.danger) {
		color: #b4285c;
	}

	:global(.ai-secondary.danger:hover) {
		background: #fdf0f5;
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.animate-pulse),
		:global(.animate-spin) {
			animation: none;
		}
	}
</style>
