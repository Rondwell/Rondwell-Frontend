<!--
	Typeset Markdown, rendered from the AST.

	There is deliberately NO `{@html}` here. The engine hands over a typed tree
	and this component walks it with ordinary Svelte markup, so model output can
	never become markup — see the header of `$lib/ai-report/markdown.ts` for why
	that matters on a product whose auth tokens live in `localStorage`.

	It also cannot rely on Tailwind's `prose`: `@tailwindcss/typography` is
	installed but never registered (Tailwind v4 needs an `@plugin` line, and
	`app.css` has none), so `prose` is a no-op and preflight has already stripped
	heading sizes and list markers. All typography therefore lives in the scoped
	block at the bottom of this file.

	One more constraint drives the CSS: both app shells put `text-sm font-medium`
	on the page root, so anything that merely inherits arrives at 14px / weight
	500 — which is why body text read as uniformly bold before. Size, weight,
	line-height and colour are all set explicitly on `.md`.
-->
<script lang="ts">
	import Icon from '@iconify/svelte';
	import { scrollableRegion } from '$lib/ai-report/scrollable';
	import type { BlockNode, CalloutTone, InlineNode, ListItemNode } from '$lib/ai-report/markdown';

	interface Props {
		blocks: BlockNode[];
		/** `md` is the report body; `sm` is the denser scale used for chat answers. */
		size?: 'md' | 'sm';
		class?: string;
	}

	let { blocks, size = 'md', class: className = '' }: Props = $props();

	const CALLOUT_ICONS: Record<CalloutTone, string> = {
		note: 'solar:info-circle-bold',
		tip: 'solar:lightbulb-bolt-bold',
		important: 'solar:star-bold',
		warning: 'solar:danger-triangle-bold',
		caution: 'solar:shield-warning-bold'
	};

	const CALLOUT_LABELS: Record<CalloutTone, string> = {
		note: 'Note',
		tip: 'Tip',
		important: 'Important',
		warning: 'Warning',
		caution: 'Caution'
	};

	/**
	 * A tight list's single-paragraph item renders inline, so `- one` does not
	 * get a paragraph's vertical margin and the list stays visually a list.
	 */
	function tightInline(item: ListItemNode, tight: boolean): InlineNode[] | null {
		if (!tight) return null;
		const [first] = item.children;
		if (item.children.length === 1 && first?.type === 'paragraph') return first.children;
		return null;
	}

	function tailBlocks(item: ListItemNode, tight: boolean): BlockNode[] {
		return tightInline(item, tight) ? item.children.slice(1) : item.children;
	}
</script>

{#snippet inlineNodes(nodes: InlineNode[])}
	{#each nodes as node}
		{#if node.type === 'text'}{node.value}
		{:else if node.type === 'strong'}<strong>{@render inlineNodes(node.children)}</strong>
		{:else if node.type === 'em'}<em>{@render inlineNodes(node.children)}</em>
		{:else if node.type === 'del'}<del>{@render inlineNodes(node.children)}</del>
		{:else if node.type === 'code'}<code>{node.value}</code>
		{:else if node.type === 'br'}<br />
		{:else if node.type === 'link'}<a
				href={node.href}
				target="_blank"
				rel="noopener noreferrer nofollow">{@render inlineNodes(node.children)}</a
			>{/if}
	{/each}
{/snippet}

{#snippet blockNodes(nodes: BlockNode[])}
	{#each nodes as block}
		{#if block.type === 'paragraph'}
			<p>{@render inlineNodes(block.children)}</p>
		{:else if block.type === 'heading'}
			<!--
				Heading LEVEL comes from the document outline the host page sets up,
				not from the Markdown: a report sits inside a card whose own title is
				an h3, so the model's "###" must not re-enter the page outline as an
				h3 of its own. The visual scale is carried by the class instead.
			-->
			<div class="md-h md-h{block.level}" role="heading" aria-level={Math.min(6, block.level + 3)}>
				{@render inlineNodes(block.children)}
			</div>
		{:else if block.type === 'list'}
			{#if block.ordered}
				<ol start={block.start} class:loose={!block.tight}>
					{#each block.items as item}
						<li class:task={item.checked !== null}>
							{#if item.checked !== null}
								<span class="box" aria-hidden="true">{item.checked ? '☑' : '☐'}</span>
								<span class="sr-only">{item.checked ? 'Done:' : 'Not done:'}</span>
							{/if}
							{#if tightInline(item, block.tight)}
								<span class="item-text">{@render inlineNodes(tightInline(item, block.tight) ?? [])}</span>
							{/if}
							{@render blockNodes(tailBlocks(item, block.tight))}
						</li>
					{/each}
				</ol>
			{:else}
				<ul class:loose={!block.tight}>
					{#each block.items as item}
						<li class:task={item.checked !== null}>
							{#if item.checked !== null}
								<span class="box" aria-hidden="true">{item.checked ? '☑' : '☐'}</span>
								<span class="sr-only">{item.checked ? 'Done:' : 'Not done:'}</span>
							{/if}
							{#if tightInline(item, block.tight)}
								<span class="item-text">{@render inlineNodes(tightInline(item, block.tight) ?? [])}</span>
							{/if}
							{@render blockNodes(tailBlocks(item, block.tight))}
						</li>
					{/each}
				</ul>
			{/if}
		{:else if block.type === 'blockquote'}
			<blockquote>{@render blockNodes(block.children)}</blockquote>
		{:else if block.type === 'callout'}
			<div class="callout callout-{block.tone}">
				<p class="callout-head">
					<Icon icon={CALLOUT_ICONS[block.tone]} class="h-4 w-4 shrink-0" aria-hidden="true" />
					<span>{CALLOUT_LABELS[block.tone]}</span>
				</p>
				<div class="callout-body">{@render blockNodes(block.children)}</div>
			</div>
		{:else if block.type === 'code'}
			<div class="codeblock">
				{#if block.lang}<span class="lang">{block.lang}</span>{/if}
				<pre><code>{block.value}</code></pre>
			</div>
		{:else if block.type === 'table'}
			<!--
				A wide table scrolls inside the sheet rather than forcing the whole
				page sideways. `use:scrollableRegion` adds the tab stop a scrolling
				region needs — and only while it really scrolls, so a table that
				fits does not become an empty stop in the tab order.
			-->
			<div class="tablewrap" use:scrollableRegion={'Report table'}>
				<table>
					<thead>
						<tr>
							{#each block.header as cell, c}
								<th style={block.align[c] ? `text-align:${block.align[c]}` : undefined}>
									{@render inlineNodes(cell)}
								</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each block.rows as row}
							<tr>
								{#each row as cell, c}
									<td style={block.align[c] ? `text-align:${block.align[c]}` : undefined}>
										{@render inlineNodes(cell)}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else if block.type === 'hr'}
			<hr />
		{/if}
	{/each}
{/snippet}

<div class="md md-{size} {className}">
	{@render blockNodes(blocks)}
</div>

<style>
	.md {
		/* Set, never inherited — the app shell would otherwise impose 14px/500. */
		font-size: 15px;
		font-weight: 400;
		line-height: 1.7;
		color: #3a3847;
		/* A URL or an unbroken figure must not push the sheet sideways. */
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.md-sm {
		font-size: 14px;
		line-height: 1.65;
	}

	.md > :global(*:first-child) {
		margin-top: 0;
	}

	.md > :global(*:last-child) {
		margin-bottom: 0;
	}

	/* ── headings ───────────────────────────────────────────────────────── */

	.md-h {
		color: #17161e;
		font-weight: 700;
		letter-spacing: -0.012em;
		line-height: 1.3;
		/* Generous above, tight below: a heading belongs to what follows it. */
		margin: 1.75em 0 0.5em;
		break-after: avoid;
		page-break-after: avoid;
	}

	.md-h1 {
		font-size: 1.6em;
	}
	.md-h2 {
		font-size: 1.3em;
	}
	.md-h3 {
		font-size: 1.1em;
	}
	.md-h4,
	.md-h5,
	.md-h6 {
		font-size: 0.82em;
		font-weight: 700;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: #5f5c6d;
	}

	/* ── body ───────────────────────────────────────────────────────────── */

	.md :global(p) {
		margin: 0 0 0.9em;
	}

	/*
	 * The single most important rule in this file. Body text is 400 and
	 * emphasis is 600 near-black, so a "**Label**: value" line reads as a label
	 * and a value rather than as one uniformly heavy run.
	 */
	.md :global(strong) {
		font-weight: 600;
		color: #17161e;
	}

	.md :global(em) {
		font-style: italic;
	}

	.md :global(del) {
		text-decoration: line-through;
		color: #8b8798;
	}

	.md :global(a) {
		color: var(--ai-accent-ink, #1d4ed8);
		text-decoration: underline;
		text-underline-offset: 2px;
		text-decoration-thickness: 1px;
		text-decoration-color: color-mix(in srgb, var(--ai-accent-ink, #1d4ed8) 35%, transparent);
	}

	.md :global(a:hover) {
		text-decoration-color: currentColor;
	}

	.md :global(a:focus-visible) {
		outline: 2px solid var(--ai-accent, #2563eb);
		outline-offset: 2px;
		border-radius: 2px;
	}

	.md :global(code) {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.86em;
		background: #f3f2f7;
		border: 1px solid #e9e7f0;
		border-radius: 5px;
		padding: 0.1em 0.36em;
		color: #38354a;
	}

	.md hr {
		border: 0;
		border-top: 1px solid #e9e7f0;
		margin: 1.9em 0;
	}

	/* ── lists ──────────────────────────────────────────────────────────── */

	.md :global(ul),
	.md :global(ol) {
		margin: 0 0 1em;
		padding: 0;
		list-style: none;
	}

	.md :global(li) {
		position: relative;
		padding-left: 1.5em;
		margin-bottom: 0.4em;
	}

	.md :global(ul.loose) > :global(li),
	.md :global(ol.loose) > :global(li) {
		margin-bottom: 0.85em;
	}

	.md :global(li:last-child) {
		margin-bottom: 0;
	}

	/* A marker hanging in the margin keeps multi-line items aligned. */
	.md :global(ul) > :global(li)::before {
		content: '';
		position: absolute;
		left: 0.36em;
		top: 0.66em;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--ai-accent, #2563eb);
	}

	.md :global(ul) :global(ul) > :global(li)::before {
		background: transparent;
		border: 1.5px solid var(--ai-accent, #2563eb);
	}

	.md :global(ul) :global(ul) :global(ul) > :global(li)::before {
		border: 0;
		border-top: 1.5px solid #a9a5b8;
		border-radius: 0;
		width: 7px;
		height: 0;
		top: 0.82em;
	}

	.md :global(ol) {
		counter-reset: md-ol;
	}

	.md :global(ol) > :global(li) {
		counter-increment: md-ol;
		padding-left: 1.8em;
	}

	.md :global(ol) > :global(li)::before {
		content: counter(md-ol) '.';
		position: absolute;
		left: 0;
		top: 0;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--ai-accent-ink, #1d4ed8);
	}

	.md :global(ol) :global(ol) > :global(li)::before {
		content: counter(md-ol, lower-alpha) '.';
	}

	.md :global(li.task)::before {
		display: none;
	}

	.md :global(li.task) {
		padding-left: 1.6em;
	}

	.md :global(li) > :global(.box) {
		position: absolute;
		left: 0;
		top: 0;
		color: var(--ai-accent, #2563eb);
		font-size: 1.05em;
		line-height: 1.6;
	}

	.md :global(li) :global(ul),
	.md :global(li) :global(ol) {
		margin: 0.4em 0 0;
	}

	.md :global(li) :global(p) {
		margin: 0.5em 0 0;
	}

	.md :global(li) > :global(.item-text) + :global(p) {
		margin-top: 0.5em;
	}

	/* ── blockquote and callouts ────────────────────────────────────────── */

	.md :global(blockquote) {
		margin: 0 0 1em;
		padding: 0.1em 0 0.1em 1em;
		border-left: 3px solid var(--ai-accent-line, #d6e4ff);
		color: #56536a;
	}

	.md :global(blockquote) :global(p:last-child) {
		margin-bottom: 0;
	}

	.md :global(.callout) {
		margin: 0 0 1.1em;
		padding: 0.85em 1em;
		border-radius: 12px;
		border: 1px solid;
		/* The tint carries meaning, so keep it when printed. */
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
		break-inside: avoid;
		page-break-inside: avoid;
	}

	.md :global(.callout-head) {
		display: flex;
		align-items: center;
		gap: 0.4em;
		margin: 0 0 0.35em;
		font-size: 0.78em;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.md :global(.callout-body) > :global(p:last-child) {
		margin-bottom: 0;
	}

	.md :global(.callout-note) {
		background: #eff5ff;
		border-color: #cfe0fd;
	}
	.md :global(.callout-note) > :global(.callout-head) {
		color: #1d4ed8;
	}

	.md :global(.callout-tip) {
		background: #ecfaf1;
		border-color: #c6ead6;
	}
	.md :global(.callout-tip) > :global(.callout-head) {
		color: #10713f;
	}

	.md :global(.callout-important) {
		background: #f5f0ff;
		border-color: #e0d5fb;
	}
	.md :global(.callout-important) > :global(.callout-head) {
		color: #6525c7;
	}

	.md :global(.callout-warning) {
		background: #fff7e8;
		border-color: #f6e2bb;
	}
	.md :global(.callout-warning) > :global(.callout-head) {
		color: #91610a;
	}

	.md :global(.callout-caution) {
		background: #fdf0f1;
		border-color: #f6d3d6;
	}
	.md :global(.callout-caution) > :global(.callout-head) {
		color: #ab2330;
	}

	/* ── code blocks ────────────────────────────────────────────────────── */

	.md :global(.codeblock) {
		position: relative;
		margin: 0 0 1.1em;
		background: #f7f6fa;
		border: 1px solid #e9e7f0;
		border-radius: 10px;
		overflow: hidden;
	}

	.md :global(.codeblock) > :global(.lang) {
		display: block;
		padding: 0.4em 0.9em 0;
		font-size: 0.68em;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #8b8798;
	}

	.md :global(.codeblock) :global(pre) {
		margin: 0;
		padding: 0.8em 0.9em;
		overflow-x: auto;
	}

	.md :global(.codeblock) :global(code) {
		background: none;
		border: 0;
		padding: 0;
		font-size: 13px;
		line-height: 1.6;
		white-space: pre;
	}

	/* ── tables ─────────────────────────────────────────────────────────── */

	.md :global(.tablewrap) {
		margin: 0 0 1.2em;
		overflow-x: auto;
		-webkit-overflow-scrolling: touch;
		overscroll-behavior-x: contain;
		border: 1px solid #e9e7f0;
		border-radius: 10px;
	}

	.md :global(.tablewrap:focus-visible) {
		outline: 2px solid var(--ai-accent, #2563eb);
		outline-offset: 1px;
	}

	.md :global(table) {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.92em;
		font-variant-numeric: tabular-nums;
	}

	.md :global(th) {
		background: #f7f6fa;
		font-size: 0.76em;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #5f5c6d;
		text-align: left;
		white-space: nowrap;
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
	}

	.md :global(th),
	.md :global(td) {
		padding: 0.6em 0.85em;
		border-bottom: 1px solid #eeecf3;
		min-width: 4.5em;
		vertical-align: top;
	}

	.md :global(tbody) :global(tr:nth-child(even)) {
		background: #fbfafd;
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
	}

	.md :global(tbody) :global(tr:last-child) :global(td) {
		border-bottom: 0;
	}

	.md :global(tr) {
		break-inside: avoid;
		page-break-inside: avoid;
	}

	/* ── phones ─────────────────────────────────────────────────────────── */

	@media (max-width: 640px) {
		.md {
			font-size: 14.5px;
			line-height: 1.65;
		}
		.md-h {
			margin-top: 1.5em;
		}
	}

	/* ── print ──────────────────────────────────────────────────────────── */

	@media print {
		.md {
			font-size: 11pt;
			line-height: 1.55;
			color: #14121a;
		}
		.md :global(.tablewrap) {
			overflow: visible;
		}
		.md :global(th) {
			white-space: normal;
		}
		.md :global(a) {
			text-decoration: none;
			color: #14121a;
		}
		.md :global(li),
		.md :global(.callout),
		.md :global(.codeblock) {
			break-inside: avoid;
			page-break-inside: avoid;
		}
	}
</style>
