<!--
	Public compliance documents.

	Content is STATIC (`$lib/content/legal`), not fetched. The previous version
	called `GET /api/v1/profile/legal/:slug`, an endpoint that was never built in
	any backend service — so every page here publicly rendered a "this document
	is being finalised" stub. A legal page must always render; a backend outage
	replacing your refund policy with a placeholder is itself a problem.
-->
<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { browser } from '$app/environment';
	import Icon from '@iconify/svelte';
	import {
		getLegalDoc,
		LEGAL_DOCS,
		RETIRED_LEGAL_SLUGS,
		type LegalDoc
	} from '$lib/content/legal';

	$: slug = String($page.params.slug ?? '');
	$: doc = getLegalDoc(slug) as LegalDoc | undefined;
	$: isRetired = RETIRED_LEGAL_SLUGS.has(slug);

	// A withdrawn policy redirects rather than 404s, so existing inbound links
	// and search results still land somewhere useful.
	$: if (browser && isRetired) {
		void goto('/legal/refund-policy', { replaceState: true });
	}

	$: canonical = `https://rondwell.com/legal/${slug}`;

	/**
	 * Format a date-only ISO string (YYYY-MM-DD).
	 *
	 * `new Date('2026-12-14')` parses as UTC midnight, which formats as the
	 * PREVIOUS day for every viewer west of UTC. Splitting the parts and using
	 * the local-time constructor keeps the printed date equal to the string.
	 */
	function formatDate(iso: string): string {
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
		const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
	}

	/**
	 * Minimal block-based markdown renderer.
	 *
	 * Deliberately NOT regex-over-the-whole-document. The previous version used
	 * patterns like /(^|\n)((?:- .+(?:\n|$))+)/g, which required every list item
	 * to be a single line: a bullet that wrapped onto a continuation line was cut
	 * in half and the continuation dumped outside the <ul>. The table pattern's
	 * trailing \s* also ate the blank line after a table, so the next "## heading"
	 * stopped being line-anchored and rendered as literal text. All five policy
	 * documents tripped all three bugs.
	 *
	 * This walks the document line by line, so a wrapped list item is simply
	 * appended to the item it belongs to.
	 *
	 * Input is our own content but is HTML-escaped regardless, so this stays safe
	 * if the source ever becomes editable by someone else.
	 */
	function renderMarkdown(md: string): string {
		if (!md) return '';

		const esc = (s: string) =>
			s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

		/** Inline formatting: bold, italic, code, links. Applied per text run. */
		const inline = (s: string): string => {
			let out = esc(s);
			out = out
				.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-[#17161E]">$1</strong>')
				.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
				.replace(/`([^`]+)`/g, '<code class="rounded bg-gray-100 px-1 text-sm">$1</code>');
			out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, href) => {
				const external = /^https?:\/\//i.test(href);
				const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
				return `<a href="${href}" class="text-[#513BE2] underline hover:text-[#DB3E6C]"${attrs}>${text}</a>`;
			});
			return out;
		};

		const isTableRow = (s: string) => /^\s*\|.*\|\s*$/.test(s);
		const isTableSep = (s: string) => /^\s*\|[\s:|-]+\|\s*$/.test(s);
		const isBullet = (s: string) => /^\s*[-*]\s+/.test(s);
		const isOrdered = (s: string) => /^\s*\d+\.\s+/.test(s);
		const isHeading = (s: string) => /^#{1,3}\s+/.test(s);
		/** A line that starts a NEW block — i.e. cannot be a list continuation. */
		const startsBlock = (s: string) =>
			s.trim() === '' || isBullet(s) || isOrdered(s) || isHeading(s) || isTableRow(s);

		const cells = (line: string) =>
			line
				.trim()
				.replace(/^\||\|$/g, '')
				.split('|')
				.map((c) => c.trim());

		const srcLines = md.split('\n');
		const out: string[] = [];
		let i = 0;

		while (i < srcLines.length) {
			const line = srcLines[i];

			if (line.trim() === '') {
				i += 1;
				continue;
			}

			// ── Table ──────────────────────────────────────────────────────────
			if (isTableRow(line) && i + 1 < srcLines.length && isTableSep(srcLines[i + 1])) {
				const head = cells(line);
				i += 2;
				const rows: string[][] = [];
				while (i < srcLines.length && isTableRow(srcLines[i])) {
					rows.push(cells(srcLines[i]));
					i += 1;
				}
				const thead = `<thead class="bg-gray-50"><tr>${head
					.map(
						(h) =>
							`<th class="border border-gray-200 px-3 py-2 text-left text-xs font-semibold text-gray-900">${inline(h)}</th>`
					)
					.join('')}</tr></thead>`;
				const tbody = `<tbody>${rows
					.map(
						(r) =>
							`<tr>${r
								.map(
									(c) =>
										`<td class="border border-gray-200 px-3 py-2 align-top text-sm text-gray-700">${inline(c)}</td>`
								)
								.join('')}</tr>`
					)
					.join('')}</tbody>`;
				// Wrapped so a wide table scrolls rather than clipping on mobile.
				out.push(
					`<div class="my-4 overflow-x-auto"><table class="w-full border-collapse border border-gray-200">${thead}${tbody}</table></div>`
				);
				continue;
			}

			// ── Heading ────────────────────────────────────────────────────────
			const h = /^(#{1,3})\s+(.*)$/.exec(line);
			if (h) {
				const level = h[1].length;
				const cls =
					level === 1
						? 'mt-8 mb-3 text-2xl font-bold text-[#17161E]'
						: level === 2
							? 'mt-8 mb-3 text-xl font-bold text-[#17161E]'
							: 'mt-6 mb-2 text-lg font-semibold text-[#17161E]';
				out.push(`<h${level} class="${cls}">${inline(h[2])}</h${level}>`);
				i += 1;
				continue;
			}

			// ── Lists (bullet or ordered), with continuation lines ─────────────
			if (isBullet(line) || isOrdered(line)) {
				const ordered = isOrdered(line);
				const items: string[] = [];
				while (
					i < srcLines.length &&
					((ordered && isOrdered(srcLines[i])) || (!ordered && isBullet(srcLines[i])))
				) {
					let text = srcLines[i].replace(/^\s*(?:[-*]|\d+\.)\s+/, '');
					i += 1;
					// Fold continuation lines into the item they belong to — this is
					// the whole point of the rewrite.
					while (i < srcLines.length && !startsBlock(srcLines[i])) {
						text += ' ' + srcLines[i].trim();
						i += 1;
					}
					items.push(`<li>${inline(text)}</li>`);
				}
				const tag = ordered ? 'ol' : 'ul';
				const listCls = ordered
					? 'my-3 ml-6 list-decimal space-y-1.5 text-gray-700'
					: 'my-3 ml-6 list-disc space-y-1.5 text-gray-700';
				out.push(`<${tag} class="${listCls}">${items.join('')}</${tag}>`);
				continue;
			}

			// ── Paragraph (runs until a blank line or a new block) ─────────────
			let para = line.trim();
			i += 1;
			while (i < srcLines.length && !startsBlock(srcLines[i])) {
				para += ' ' + srcLines[i].trim();
				i += 1;
			}
			out.push(`<p class="my-3 leading-relaxed text-gray-700">${inline(para)}</p>`);
		}

		return out.join('\n');
	}
</script>

<svelte:head>
	<title>{doc ? `${doc.title} | Rondwell` : 'Legal | Rondwell'}</title>
	<meta
		name="description"
		content={doc?.description ?? 'Rondwell compliance and policy documentation.'}
	/>
	<meta property="og:title" content={doc ? `${doc.title} | Rondwell` : 'Legal | Rondwell'} />
	<meta
		property="og:description"
		content={doc?.description ?? 'Rondwell compliance and policy documentation.'}
	/>
	<meta property="og:url" content={canonical} />
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content="Rondwell" />
	<meta
		property="og:image"
		content="https://res.cloudinary.com/dksfuytfd/image/upload/v1747893120/Rodwell_uedn7l.png"
	/>
	<meta name="twitter:card" content="summary_large_image" />
	{#if doc}
		<link rel="canonical" href={canonical} />
	{:else}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>

<div class="mx-auto max-w-4xl px-6 py-10">
	<a
		href="/terms"
		class="inline-flex items-center gap-1 text-xs text-[#513BE2] no-underline hover:underline"
	>
		<Icon icon="mdi:arrow-left" aria-hidden="true" /> Back to terms
	</a>

	{#if doc}
		<header class="mt-4 mb-7 border-b border-gray-100 pb-6">
			<h1 class="text-3xl font-bold tracking-tight text-[#17161E]">{doc.title}</h1>
			<p class="mt-2 text-sm text-gray-500">{doc.description}</p>
			<p
				class="mt-3 inline-block rounded-full bg-[#F4F1FE] px-3 py-1 text-xs font-medium text-[#513BE2]"
			>
				Last updated {formatDate(doc.lastUpdated)}
			</p>
		</header>

		<article class="max-w-none">
			{@html renderMarkdown(doc.body)}
		</article>

		<div class="mt-8 rounded-xl border border-gray-200 bg-[#FAF9FC] p-5">
			<p class="text-sm leading-relaxed text-gray-700">
				Questions about this policy? Email
				<a href="mailto:info@rondwell.com" class="text-[#513BE2] underline">info@rondwell.com</a>
				or
				<a href="/contact" class="text-[#513BE2] underline">send us a message</a>. We reply within
				one business day.
			</p>
		</div>
	{:else if isRetired}
		<div class="mt-6 rounded-xl border border-gray-200 bg-white p-10 text-center">
			<Icon icon="mdi:arrow-right-circle-outline" class="mx-auto text-4xl text-gray-300" />
			<p class="mt-3 text-sm text-gray-600">Taking you to our current policies…</p>
		</div>
	{:else}
		<div class="mt-6 rounded-xl border border-gray-200 bg-white p-10 text-center">
			<Icon icon="mdi:file-document-outline" class="mx-auto text-4xl text-gray-300" />
			<h1 class="mt-3 text-lg font-semibold text-[#17161E]">Policy not found</h1>
			<p class="mx-auto mt-2 max-w-md text-sm text-gray-600">
				We don't have a policy at this address. The current policies are listed below.
			</p>
		</div>
	{/if}

	<section class="mt-10 rounded-xl border border-gray-200 bg-white p-5">
		<h2 class="text-sm font-semibold text-[#17161E]">
			{doc ? 'Other policies' : 'Our policies'}
		</h2>
		<ul class="mt-3 space-y-2.5 text-sm">
			{#each LEGAL_DOCS.filter((d) => d.slug !== slug) as d}
				<li>
					<a href={`/legal/${d.slug}`} class="font-medium text-[#513BE2] no-underline hover:underline"
						>{d.title}</a
					>
					<span class="ml-2 text-xs text-gray-500">{d.description}</span>
				</li>
			{/each}
		</ul>
	</section>
</div>
