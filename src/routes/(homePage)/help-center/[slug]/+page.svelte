<!--
	Public help article, rendered from the database.

	Authored in the admin HQ (`/hq/help-center`), published, then served here by
	`GET /api/v1/admin/help-articles/:slug`.

	ROUTE PRECEDENCE — read before adding anything here.
	The eight original hardcoded articles still exist as their own folders
	(`help-center/creating-your-first-event/`, `selling-tickets/`, …). SvelteKit
	prefers a static segment over a `[slug]` parameter, so those URLs keep
	rendering their own files and never reach this page — even once the same
	slugs are seeded into the database. That is deliberate: it means the seed can
	run without any risk of changing what those eight URLs show today.

	The body is authored HTML. It goes through `sanitizeHtml()` like every other
	`{@html}` sink in this codebase (see `lib/security/sanitizeHtml.ts`) — a
	write-path sanitizer in the admin service cannot protect content that reached
	the collection some other way, and the tokens in `localStorage` make any XSS
	here account takeover rather than session hijack.
-->
<script lang="ts">
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import GuideLinks from '$lib/components/help/GuideLinks.svelte';
	import { sanitizeHtml } from '$lib/security/sanitizeHtml';
	import {
		getPublishedArticle,
		listPublishedArticles,
		type HelpArticleDetail,
		type HelpArticleSummary
	} from '$lib/services/helpCenter.services';

	const OG_IMAGE =
		'https://res.cloudinary.com/dksfuytfd/image/upload/v1747893120/Rodwell_uedn7l.png';

	let article: HelpArticleDetail | null = null;
	let siblings: HelpArticleSummary[] = [];
	let loading = true;
	let loadError = '';
	let notFound = false;

	/** The slug we have already loaded, so the reactive trigger fires once per change. */
	let loadedSlug = '';

	$: slug = String($page.params.slug ?? '');

	$: if (browser && slug && slug !== loadedSlug) {
		loadedSlug = slug;
		void load(slug);
	}

	async function load(target: string): Promise<void> {
		loading = true;
		loadError = '';
		notFound = false;
		article = null;

		try {
			const found = await getPublishedArticle(target);
			// A slug change mid-flight must not let a stale response win.
			if (target !== loadedSlug) return;

			if (!found) {
				notFound = true;
				return;
			}
			article = found;
		} catch (e: any) {
			if (target !== loadedSlug) return;
			loadError = e?.message || 'We could not load this article. Please try again.';
			return;
		} finally {
			if (target === loadedSlug) loading = false;
		}

		// Related articles are a nice-to-have: a failure here leaves the section
		// empty rather than breaking an article that already rendered.
		try {
			const all = await listPublishedArticles();
			if (target === loadedSlug) siblings = all;
		} catch {
			siblings = [];
		}
	}

	function retry(): void {
		if (slug) void load(slug);
	}

	$: related = article
		? siblings
				.filter((a) => a.slug !== article?.slug && a.category === article?.category)
				.slice(0, 4)
		: [];

	/** When there is nothing in the same category, offer anything else published. */
	$: relatedFallback =
		article && related.length === 0
			? siblings.filter((a) => a.slug !== article?.slug).slice(0, 4)
			: [];

	$: relatedList = related.length > 0 ? related : relatedFallback;

	$: canonical = `https://rondwell.com/help-center/${slug}`;
	$: metaTitle = article
		? `${article.seoTitle || article.title} | Help Center | Rondwell`
		: 'Help Center | Rondwell';
	$: metaDescription =
		article?.seoDescription ||
		article?.excerpt ||
		'Guides, tutorials and support articles for running events on Rondwell.';
	/**
	 * Share image.
	 *
	 * An article's own cover makes the better card, but only when it is an
	 * ABSOLUTE https URL — crawlers refuse http and relative sources, and a
	 * rejected `og:image` renders a card with no picture at all, which is worse
	 * than the generic platform artwork. Anything else falls back to the site
	 * image the homepage uses.
	 */
	$: usingDefaultOgImage = !/^https:\/\//i.test(article?.coverImageUrl ?? '');
	$: ogImage = usingDefaultOgImage ? OG_IMAGE : article?.coverImageUrl ?? OG_IMAGE;
	$: bodyHtml = sanitizeHtml(article?.bodyHtml ?? '');

	/**
	 * Format a published/updated timestamp.
	 *
	 * `new Date('2026-12-14')` parses a DATE-ONLY string as UTC midnight, which
	 * formats as the PREVIOUS day for every reader west of UTC — "Last updated
	 * 13 December" on an article updated on the 14th. Splitting the parts and
	 * using the local-time constructor keeps the printed date equal to the
	 * string. Full ISO timestamps carry a real offset and parse normally.
	 */
	function formatDate(value: string): string {
		const raw = String(value || '').trim();
		if (!raw) return '';
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
		const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(raw);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
	}

	$: lastUpdated = formatDate(article?.updatedAt || article?.publishedAt || '');
</script>

<svelte:head>
	<title>{metaTitle}</title>
	<meta name="description" content={metaDescription} />
	<meta property="og:title" content={metaTitle} />
	<meta property="og:description" content={metaDescription} />
	<meta property="og:url" content={canonical} />
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content="Rondwell" />
	<meta property="og:image" content={ogImage} />
	{#if usingDefaultOgImage}
		<!--
			Only declared for the site image, whose dimensions we know. Declaring
			1200x630 for an arbitrary cover upload is a lie WhatsApp and Facebook
			act on — they size the preview from these tags and drop the card when
			the bytes disagree.
		-->
		<meta property="og:image:width" content="1200" />
		<meta property="og:image:height" content="630" />
	{/if}
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={metaTitle} />
	<meta name="twitter:description" content={metaDescription} />
	<meta name="twitter:image" content={ogImage} />
	<meta name="twitter:site" content="@rondwellhq" />
	{#if notFound}
		<meta name="robots" content="noindex" />
	{:else}
		<link rel="canonical" href={canonical} />
	{/if}
</svelte:head>

<div class="mx-auto max-w-4xl py-10">
	<a
		href="/help-center"
		class="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-[#513BE2] no-underline hover:underline"
	>
		<Icon icon="mdi:arrow-left" aria-hidden="true" /> Back to Help Center
	</a>

	{#if loading}
		<!-- Skeleton -->
		<div class="mt-4 animate-pulse">
			<div class="h-7 w-24 rounded-full bg-gray-200"></div>
			<div class="mt-4 h-10 w-3/4 rounded bg-gray-200"></div>
			<div class="mt-3 h-4 w-full rounded bg-gray-200"></div>
			<div class="mt-2 h-4 w-2/3 rounded bg-gray-200"></div>
			<div class="mt-8 space-y-3">
				<div class="h-4 w-full rounded bg-gray-200"></div>
				<div class="h-4 w-11/12 rounded bg-gray-200"></div>
				<div class="h-4 w-full rounded bg-gray-200"></div>
				<div class="h-4 w-5/6 rounded bg-gray-200"></div>
				<div class="h-4 w-3/4 rounded bg-gray-200"></div>
			</div>
		</div>
	{:else if loadError}
		<div class="mt-6 rounded-xl border border-gray-200 bg-white p-10 text-center">
			<Icon
				icon="mdi:cloud-off-outline"
				class="mx-auto text-4xl text-gray-300"
				aria-hidden="true"
			/>
			<h1 class="mt-3 text-lg font-semibold text-[#17161E]">We could not load this article</h1>
			<p class="mx-auto mt-2 max-w-md text-sm text-[#5F5C6D]">{loadError}</p>
			<button
				type="button"
				on:click={retry}
				class="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#513BE2] px-5 py-2 text-sm font-medium text-white transition hover:bg-[#4330c4]"
			>
				<Icon icon="mdi:refresh" aria-hidden="true" /> Try again
			</button>
		</div>
	{:else if notFound}
		<div class="mt-6 rounded-xl border border-gray-200 bg-white p-10 text-center">
			<Icon
				icon="mdi:file-document-outline"
				class="mx-auto text-4xl text-gray-300"
				aria-hidden="true"
			/>
			<h1 class="mt-3 text-lg font-semibold text-[#17161E]">Article not found</h1>
			<p class="mx-auto mt-2 max-w-md text-sm text-[#5F5C6D]">
				We don't have a help article at this address. It may have been renamed or unpublished.
			</p>
			<a
				href="/help-center"
				class="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#513BE2] px-5 py-2 text-sm font-medium text-white no-underline transition hover:bg-[#4330c4]"
			>
				<Icon icon="mdi:book-open-variant" aria-hidden="true" /> Browse all articles
			</a>
		</div>
	{:else if article}
		<header class="mt-4">
			{#if article.category}
				<p class="w-fit rounded-full bg-[#F0E0D8] px-3 py-1 text-xs font-medium text-[#F77A3A]">
					{article.category}
				</p>
			{/if}
			<h1 class="mt-3 text-3xl font-bold tracking-tight text-[#17161E] sm:text-4xl">
				{article.title}
			</h1>
			{#if article.excerpt}
				<p class="mt-3 leading-relaxed text-[#5F5C6D]">{article.excerpt}</p>
			{/if}
			<div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#949596]">
				{#if lastUpdated}
					<span class="inline-flex items-center gap-1">
						<Icon icon="mdi:clock-outline" aria-hidden="true" /> Last updated {lastUpdated}
					</span>
				{/if}
				{#if article.authorName}
					<span class="inline-flex items-center gap-1">
						<Icon icon="mdi:account-outline" aria-hidden="true" />
						{article.authorName}
					</span>
				{/if}
			</div>
		</header>

		{#if article.coverImageUrl}
			<img
				src={article.coverImageUrl}
				alt={`Cover image for ${article.title}`}
				class="mt-6 w-full rounded-2xl border border-gray-100 object-cover"
				loading="lazy"
			/>
		{/if}

		<article class="rw-article mt-8 max-w-none">
			{@html bodyHtml}
		</article>

		<GuideLinks links={article.relatedLinks} />

		{#if relatedList.length > 0}
			<section class="mt-10 rounded-xl border border-gray-200 bg-white p-5">
				<h2 class="text-sm font-semibold text-[#17161E]">
					{related.length > 0 ? `More on ${article.category}` : 'Related articles'}
				</h2>
				<ul class="mt-3 space-y-3">
					{#each relatedList as item (item.slug)}
						<li>
							<a
								href={`/help-center/${item.slug}`}
								class="flex min-h-[44px] items-start gap-3 rounded-lg px-2 py-2 no-underline transition hover:bg-[#FAF9FC]"
							>
								<Icon
									icon={item.icon || 'solar:document-text-bold-duotone'}
									class="mt-0.5 shrink-0 text-lg text-[#513BE2]"
									aria-hidden="true"
								/>
								<span class="min-w-0">
									<span class="block text-sm font-medium text-[#513BE2]">{item.title}</span>
									{#if item.excerpt}
										<span class="mt-0.5 line-clamp-2 block text-xs text-[#5F5C6D]"
											>{item.excerpt}</span
										>
									{/if}
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section
			class="mt-8 rounded-2xl bg-gradient-to-br from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] p-6 text-white sm:p-8"
		>
			<h2 class="text-xl font-bold">Still stuck?</h2>
			<p class="mt-2 max-w-xl text-sm leading-relaxed text-white/90">
				Talk to a human. We'll walk you through your setup, or show you the whole platform on a live
				call.
			</p>
			<div class="mt-5 flex flex-col gap-3 sm:flex-row">
				<a
					href="/contact"
					class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-white px-5 py-2 text-sm font-semibold text-[#513BE2] no-underline transition hover:bg-white/90"
				>
					<Icon icon="mdi:email-outline" aria-hidden="true" /> Contact support
				</a>
				<a
					href="/request-demo"
					class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/60 px-5 py-2 text-sm font-semibold text-white no-underline transition hover:bg-white/10"
				>
					<Icon icon="mdi:calendar-check-outline" aria-hidden="true" /> Book a demo
				</a>
			</div>
		</section>
	{/if}
</div>

<style>
	/*
		The article body is HTML written in the admin rich text editor (TipTap), and
		`sanitizeHtml()` strips `class` from everything it allows — so none of the
		editor's own styling survives, by design. These `:global()` rules under the
		`.rw-article` scope are therefore what the body actually looks like.

		Everything is sized in rem and capped at 100% width so a pasted wide image
		or table cannot blow out the layout on a phone.
	*/
	.rw-article :global(h1) {
		margin: 2rem 0 0.75rem;
		font-size: 1.75rem;
		font-weight: 700;
		line-height: 1.25;
		color: #17161e;
	}
	.rw-article :global(h2) {
		margin: 2rem 0 0.75rem;
		font-size: 1.375rem;
		font-weight: 700;
		line-height: 1.3;
		color: #17161e;
	}
	.rw-article :global(h3) {
		margin: 1.5rem 0 0.5rem;
		font-size: 1.125rem;
		font-weight: 600;
		color: #17161e;
	}
	.rw-article :global(h4),
	.rw-article :global(h5),
	.rw-article :global(h6) {
		margin: 1.25rem 0 0.5rem;
		font-size: 1rem;
		font-weight: 600;
		color: #17161e;
	}
	.rw-article :global(p) {
		margin: 0.875rem 0;
		line-height: 1.75;
		color: #3d3a49;
	}
	.rw-article :global(strong) {
		font-weight: 600;
		color: #17161e;
	}
	.rw-article :global(em) {
		font-style: italic;
	}
	.rw-article :global(ul),
	.rw-article :global(ol) {
		margin: 0.875rem 0;
		padding-left: 1.5rem;
		color: #3d3a49;
	}
	.rw-article :global(ul) {
		list-style: disc;
	}
	.rw-article :global(ol) {
		list-style: decimal;
	}
	.rw-article :global(li) {
		margin: 0.4rem 0;
		line-height: 1.7;
	}
	.rw-article :global(li > ul),
	.rw-article :global(li > ol) {
		margin: 0.35rem 0;
	}
	.rw-article :global(a) {
		color: #513be2;
		text-decoration: underline;
		overflow-wrap: anywhere;
	}
	.rw-article :global(a:hover) {
		color: #db3e6c;
	}
	.rw-article :global(img) {
		display: block;
		max-width: 100%;
		height: auto;
		margin: 1.5rem 0;
		border-radius: 0.75rem;
		border: 1px solid #f1f0f5;
	}
	.rw-article :global(blockquote) {
		margin: 1.25rem 0;
		padding: 0.25rem 0 0.25rem 1rem;
		border-left: 3px solid #513be2;
		color: #5f5c6d;
		font-style: italic;
	}
	.rw-article :global(blockquote p) {
		margin: 0.4rem 0;
	}
	.rw-article :global(code) {
		padding: 0.1rem 0.35rem;
		border-radius: 0.25rem;
		background: #f4f1fe;
		color: #3d3a49;
		font-size: 0.875em;
		overflow-wrap: anywhere;
	}
	.rw-article :global(pre) {
		margin: 1.25rem 0;
		padding: 1rem;
		border-radius: 0.75rem;
		background: #17161e;
		color: #faf9fc;
		/* A long line scrolls inside the block instead of widening the page. */
		overflow-x: auto;
		font-size: 0.875rem;
		line-height: 1.6;
	}
	.rw-article :global(pre code) {
		padding: 0;
		background: transparent;
		color: inherit;
	}
	.rw-article :global(hr) {
		margin: 2rem 0;
		border: 0;
		border-top: 1px solid #ececf2;
	}
	/*
		Tables: the wrapper is what scrolls. `display: block` + `overflow-x: auto`
		on the table itself is the trick that works without being able to add a
		wrapper element — the sanitizer would have stripped one anyway.
	*/
	.rw-article :global(table) {
		display: block;
		width: 100%;
		max-width: 100%;
		margin: 1.25rem 0;
		overflow-x: auto;
		border-collapse: collapse;
		white-space: nowrap;
		font-size: 0.875rem;
	}
	.rw-article :global(th) {
		padding: 0.5rem 0.75rem;
		border: 1px solid #e5e5ec;
		background: #faf9fc;
		text-align: left;
		font-weight: 600;
		color: #17161e;
	}
	.rw-article :global(td) {
		padding: 0.5rem 0.75rem;
		border: 1px solid #e5e5ec;
		vertical-align: top;
		color: #3d3a49;
	}
	.rw-article :global(mark) {
		background: #fdf0b4;
		padding: 0 0.15rem;
	}
	.rw-article :global(:first-child) {
		margin-top: 0;
	}
</style>
