<!--
	A generated report, laid out as a document rather than as a chat reply.

	The brief was that a report should read like something out of Word or
	Notion. In practice that comes down to four things this component does and
	the old `prose` div did not: an explicit type scale so headings, body text
	and bold labels are three visibly different things; a constrained measure so
	lines stay readable on a wide card; section-aware treatment, so "Executive
	Summary" looks like an abstract and "Recommendations" looks like steps; and
	a real header and footer, so the page has a beginning and an end.

	Section treatment comes from `buildReportDoc`, which classifies a heading by
	its wording — the model paraphrases its own headings, so matching on exact
	titles would quietly fall back to plain styling.
-->
<script lang="ts">
	import Icon from '@iconify/svelte';
	import { buildReportDoc, type ReportSection, type SectionKind } from '$lib/ai-report/reportDoc';
	import { accentStyle } from '$lib/ai-report/theme';
	import { formatReportDateTime, formatReportDateTimeLong, isoDateTime } from '$lib/ai-report/format';
	import type { AiAccent, AiEntityType } from '$lib/ai-report/types';
	import type { BlockNode } from '$lib/ai-report/markdown';
	import MarkdownContent from './MarkdownContent.svelte';

	interface Props {
		/** Markdown source. */
		content: string;
		/**
		 * `document` — the full report: title block, typeset sections, footer note.
		 * `plain`    — body typography only, for chat answers.
		 */
		variant?: 'document' | 'plain';
		/** Report title, e.g. "Event performance summary". `document` variant only. */
		title?: string;
		/** What the report is about, e.g. the event's name. */
		subject?: string;
		entityType?: AiEntityType;
		/** ISO timestamp of generation. */
		generatedAt?: string | null;
		/** ISO timestamp; set once saved, and shown as the "Saved …" stamp. */
		savedAt?: string | null;
		accent?: AiAccent;
		class?: string;
	}

	let {
		content,
		variant = 'document',
		title = '',
		subject = '',
		entityType,
		generatedAt = null,
		savedAt = null,
		accent = 'blue',
		class: className = ''
	}: Props = $props();

	const doc = $derived(buildReportDoc(content));
	const headingText = $derived(title.trim() || doc.title || '');
	const titleId = $props.id();

	const SECTION_ICONS: Record<SectionKind, string> = {
		summary: 'solar:document-text-bold',
		highlights: 'solar:chart-2-bold',
		concerns: 'solar:danger-triangle-bold',
		recommendations: 'solar:checklist-minimalistic-bold',
		generic: 'solar:bookmark-square-minimalistic-bold'
	};

	/**
	 * Recommendations are rendered as numbered steps only when the model
	 * actually produced an ordered list as the section's first block. When it
	 * wrote bullets instead, normal list styling is the honest rendering —
	 * faking step badges around unordered content would imply a sequence the
	 * model did not express.
	 */
	function stepsOf(section: ReportSection): Extract<BlockNode, { type: 'list' }> | null {
		if (section.kind !== 'recommendations') return null;
		const first = section.blocks[0];
		return first && first.type === 'list' && first.ordered ? first : null;
	}

	function leadOf(section: ReportSection): Extract<BlockNode, { type: 'paragraph' }> | null {
		if (section.kind !== 'summary') return null;
		const first = section.blocks[0];
		return first && first.type === 'paragraph' ? first : null;
	}

	const entityLabel = $derived(
		entityType ? entityType.charAt(0).toUpperCase() + entityType.slice(1) : ''
	);
</script>

{#if variant === 'plain'}
	<div class="ai-plain {className}" style={accentStyle(accent)}>
		<MarkdownContent blocks={[...doc.preamble, ...doc.sections.flatMap((s) => s.blocks)]} size="sm" />
	</div>
{:else}
	<article
		class="sheet {className}"
		style={accentStyle(accent)}
		aria-labelledby={headingText ? titleId : undefined}
	>
		<header class="sheet-head">
			<div class="kicker">
				<span class="chip">
					<Icon icon="solar:magic-stick-3-bold" class="h-3.5 w-3.5" aria-hidden="true" />
					AI-generated report
				</span>
				{#if savedAt}
					<span class="saved" title={formatReportDateTimeLong(savedAt)}>
						<Icon icon="solar:check-circle-bold" class="h-3.5 w-3.5" aria-hidden="true" />
						<span
							>Saved <time datetime={isoDateTime(savedAt)}>{formatReportDateTime(savedAt)}</time></span
						>
					</span>
				{/if}
			</div>

			{#if headingText}
				<!--
					An h4: the host card's own title is an h3, so this keeps the page
					outline continuous. Its size comes from CSS, not from the level.
				-->
				<h4 id={titleId} class="sheet-title">{headingText}</h4>
			{/if}
			{#if subject}
				<p class="sheet-subject">{subject}</p>
			{/if}

			<p class="sheet-meta">
				{#if generatedAt}
					Generated <time datetime={isoDateTime(generatedAt)}>{formatReportDateTime(generatedAt)}</time>
				{:else if entityLabel}
					{entityLabel} analysis
				{/if}
				{#if doc.readingMinutes > 0}
					<span aria-hidden="true">&nbsp;·&nbsp;</span>{doc.readingMinutes}&nbsp;min read
				{/if}
			</p>
		</header>

		<div class="sheet-body">
			{#if doc.isEmpty}
				<p class="empty">This report has no content.</p>
			{:else}
				{#if doc.preamble.length}
					<MarkdownContent blocks={doc.preamble} />
				{/if}

				{#each doc.sections as section (section.id)}
					{@const steps = stepsOf(section)}
					{@const lead = leadOf(section)}
					<section class="sec sec-{section.kind}">
						<h5 class="sec-title">
							<span class="sec-icon" aria-hidden="true">
								<Icon icon={SECTION_ICONS[section.kind]} class="h-4 w-4" />
							</span>
							<span>{section.titleText}</span>
						</h5>

						{#if lead}
							<div class="lead">
								<MarkdownContent blocks={[lead]} />
							</div>
							<MarkdownContent blocks={section.blocks.slice(1)} />
						{:else if steps}
							<ol class="steps">
								{#each steps.items as item, index}
									<li>
										<span class="step-num" aria-hidden="true">{steps.start + index}</span>
										<div class="step-body">
											<MarkdownContent blocks={item.children} />
										</div>
									</li>
								{/each}
							</ol>
							<MarkdownContent blocks={section.blocks.slice(1)} />
						{:else}
							<MarkdownContent blocks={section.blocks} />
						{/if}
					</section>
				{/each}
			{/if}
		</div>

		<footer class="sheet-foot">
			<p>
				AI-generated from your analytics at the time shown. Figures change as new data arrives, so
				check important numbers before acting on them.
			</p>
		</footer>
	</article>
{/if}

<style>
	.sheet {
		background: #ffffff;
		border: 1px solid #eceaf2;
		border-radius: 16px;
		box-shadow: 0 1px 2px rgba(18, 16, 36, 0.04), 0 8px 28px -18px rgba(18, 16, 36, 0.3);
		padding: 40px 48px 28px;
		color: #3a3847;
	}

	/*
	 * Everything inside the sheet shares one measure. A report that runs the
	 * full width of a 1440px card is the single fastest way to look unedited,
	 * so the text column is capped and left-aligned — centring it would leave
	 * the header floating away from the card's own left edge.
	 */
	.sheet-head,
	.sheet-body,
	.sheet-foot {
		max-width: 46rem;
	}

	.kicker {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-bottom: 14px;
	}

	.chip,
	.saved {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		border-radius: 999px;
		padding: 4px 10px;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.02em;
		white-space: nowrap;
	}

	.chip {
		background: var(--ai-accent-soft, #eff5ff);
		color: var(--ai-accent-ink, #1d4ed8);
		border: 1px solid var(--ai-accent-line, #d6e4ff);
	}

	.saved {
		background: #ecfaf1;
		color: #10713f;
		border: 1px solid #c6ead6;
	}

	.sheet-title {
		margin: 0;
		font-size: 25px;
		font-weight: 700;
		line-height: 1.22;
		letter-spacing: -0.021em;
		color: #17161e;
	}

	.sheet-subject {
		margin: 5px 0 0;
		font-size: 15px;
		font-weight: 400;
		color: #5f5c6d;
	}

	.sheet-meta {
		margin: 10px 0 0;
		padding-bottom: 18px;
		border-bottom: 1px solid #eceaf2;
		font-size: 12.5px;
		font-weight: 400;
		color: #8b8798;
	}

	.sheet-body {
		padding-top: 24px;
	}

	.empty {
		margin: 0;
		font-size: 14px;
		font-weight: 400;
		color: #8b8798;
	}

	/* ── sections ───────────────────────────────────────────────────────── */

	.sec {
		margin-bottom: 30px;
	}

	.sec:last-child {
		margin-bottom: 0;
	}

	.sec-title {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0 0 12px;
		font-size: 16px;
		font-weight: 700;
		letter-spacing: -0.008em;
		color: #17161e;
		break-after: avoid;
		page-break-after: avoid;
	}

	/* A tinted tile per section kind, so the page scans at a glance. */
	.sec-icon {
		display: inline-grid;
		place-items: center;
		width: 26px;
		height: 26px;
		flex: none;
		border-radius: 8px;
		background: var(--ai-accent-soft, #eff5ff);
		color: var(--ai-accent-ink, #1d4ed8);
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
	}

	.sec-concerns > .sec-title > .sec-icon {
		background: #fff7e8;
		color: #91610a;
	}

	.sec-generic > .sec-title > .sec-icon {
		background: #f4f3f8;
		color: #5f5c6d;
	}

	/* The summary reads as an abstract: larger, darker, inside a tinted panel. */
	.lead {
		margin-bottom: 14px;
		padding: 14px 18px;
		border-radius: 12px;
		border-left: 3px solid var(--ai-accent, #2563eb);
		background: var(--ai-accent-soft, #eff5ff);
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
		break-inside: avoid;
		page-break-inside: avoid;
	}

	.lead :global(.md) {
		font-size: 16.5px;
		line-height: 1.6;
		color: #2c2a3a;
	}

	.lead :global(.md > p:last-child) {
		margin-bottom: 0;
	}

	.sec-concerns :global(ul) > :global(li)::before {
		background: #d08700;
	}

	/* ── recommendation steps ───────────────────────────────────────────── */

	.steps {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps > li {
		display: flex;
		gap: 12px;
		padding: 12px 0;
		border-top: 1px solid #f0eef5;
		break-inside: avoid;
		page-break-inside: avoid;
	}

	.steps > li:first-child {
		border-top: 0;
		padding-top: 0;
	}

	.steps > li:last-child {
		padding-bottom: 0;
	}

	.step-num {
		display: inline-grid;
		place-items: center;
		width: 24px;
		height: 24px;
		flex: none;
		margin-top: 1px;
		border-radius: 50%;
		background: var(--ai-accent, #2563eb);
		color: #ffffff;
		font-size: 12px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
	}

	.step-body {
		min-width: 0;
		flex: 1;
	}

	/* ── footer ─────────────────────────────────────────────────────────── */

	.sheet-foot {
		margin-top: 28px;
		padding-top: 14px;
		border-top: 1px solid #eceaf2;
	}

	.sheet-foot p {
		margin: 0;
		font-size: 11.5px;
		font-weight: 400;
		line-height: 1.55;
		color: #96929f;
	}

	/* ── phones ─────────────────────────────────────────────────────────── */

	@media (max-width: 640px) {
		.sheet {
			padding: 22px 20px 18px;
			border-radius: 14px;
		}
		.sheet-title {
			font-size: 21px;
		}
		.lead {
			padding: 12px 14px;
		}
		.lead :global(.md) {
			font-size: 15.5px;
		}
	}

	/* ── print ──────────────────────────────────────────────────────────── */

	@media print {
		.sheet {
			border: 0;
			border-radius: 0;
			box-shadow: none;
			padding: 0;
			color: #14121a;
		}
		.sheet-head,
		.sheet-body,
		.sheet-foot {
			max-width: none;
		}
		.sheet-title {
			font-size: 20pt;
		}
		.sec-title {
			font-size: 13pt;
		}
		.sec {
			break-inside: avoid-page;
		}
		.lead {
			break-inside: avoid;
		}
	}
</style>
