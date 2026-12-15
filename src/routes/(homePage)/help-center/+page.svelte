<!--
	src/routes/(homePage)/help-center/+page.svelte

	The Help Center index, now database-driven.

	The article list used to be a hardcoded array in this file. It is now
	`GET /api/v1/admin/help-articles` — the published output of the admin HQ
	Help Center module — so publishing a guide from `/hq/help-center` makes it
	appear here without a deploy.

	TWO THINGS THAT MUST NOT BE "TIDIED UP":

	1. The eight original article folders (`creating-your-first-event/`,
	   `selling-tickets/`, `withdrawals-and-wallets/`, `vendor-profile-setup/`,
	   `managing-collections/`, `inviting-event-admins/`, `understanding-analytics/`,
	   `account-security/`, plus `event-registration/`) still exist and must stay.
	   SvelteKit resolves a STATIC segment before the `[slug]` parameter, so those
	   URLs keep rendering their own hand-written pages even after the same slugs
	   are seeded into the database. Cards below link to `/help-center/<slug>`
	   either way — the router picks the static page when one exists and the
	   `[slug]` route otherwise. Deleting a folder is a content decision, not a
	   cleanup, because the seeded copy may differ.

	2. `$lib/content/helpCenter.ts` stays exactly as it is. The Edge Panel imports
	   it SYNCHRONOUSLY during SSR for its contextual help list; turning that into
	   a fetch would make a server render depend on the admin service being up.
	   It is a separate, deliberately static manifest — not a duplicate to delete.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '@iconify/svelte';
	import {
		listPublishedArticles,
		type HelpArticleSummary
	} from '$lib/services/helpCenter.services';

	let searchQuery = '';
	let activeCategory = 'All';

	let articles: HelpArticleSummary[] = [];
	let loading = true;
	let loadError = '';

	onMount(() => {
		void load();
	});

	async function load(): Promise<void> {
		loading = true;
		loadError = '';
		try {
			const items = await listPublishedArticles();
			// `order` then title, so the admin's ordering drives the page.
			articles = items
				.slice()
				.sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title));
		} catch (e: any) {
			loadError = e?.message || 'We could not load the help articles. Please try again.';
			articles = [];
		} finally {
			loading = false;
		}
	}

	/** Categories present in the published library, in the order they first appear. */
	$: categories = ['All', ...Array.from(new Set(articles.map((a) => a.category).filter(Boolean)))];

	/**
	 * Starting a search widens the scope back to every category — a reader who
	 * types "refund" does not know which bucket we filed it under, and an active
	 * chip would quietly hide the answer.
	 *
	 * It fires on the TRANSITION into searching, not on every keystroke: resetting
	 * continuously would yank the chip away from someone who deliberately
	 * narrowed to a category and then typed inside it.
	 */
	let wasSearching = false;
	$: {
		const searching = searchQuery.trim().length > 0;
		if (searching && !wasSearching) activeCategory = 'All';
		wasSearching = searching;
	}

	$: filteredArticles = articles.filter((a) => {
		const q = searchQuery.trim().toLowerCase();
		const matchesSearch =
			!q ||
			a.title.toLowerCase().includes(q) ||
			a.excerpt.toLowerCase().includes(q) ||
			a.category.toLowerCase().includes(q) ||
			a.tags.some((t) => t.toLowerCase().includes(q));
		const matchesCategory = activeCategory === 'All' || a.category === activeCategory;
		return matchesSearch && matchesCategory;
	});
</script>

<svelte:head>
	<title>Help Center | Rondwell</title>
	<meta
		name="description"
		content="Get help with Rondwell. Browse guides, tutorials, and support articles for event management."
	/>
	<meta property="og:title" content="Help Center | Rondwell" />
	<meta
		property="og:description"
		content="Get help with Rondwell. Browse guides, tutorials, and support articles for event management."
	/>
	<meta property="og:url" content="https://rondwell.com/help-center" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Rondwell" />
	<meta
		property="og:image"
		content="https://res.cloudinary.com/dksfuytfd/image/upload/v1747893120/Rodwell_uedn7l.png"
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Help Center | Rondwell" />
	<meta
		name="twitter:description"
		content="Get help with Rondwell. Browse guides, tutorials, and support articles for event management."
	/>
	<meta name="twitter:site" content="@rondwellhq" />
	<link rel="canonical" href="https://rondwell.com/help-center" />
</svelte:head>

<div class="mx-auto max-w-4xl py-10">
	<!-- Hero -->
	<div class="mb-10 flex flex-col items-center gap-6 text-center">
		<img src="/logo.svg" alt="" class="h-8" />
		<h1 class="mb-4 text-4xl font-bold">Welcome. How can we help?</h1>
		<div class="relative w-full max-w-2xl lg:max-w-3xl">
			<input
				type="text"
				bind:value={searchQuery}
				aria-label="Search help articles"
				placeholder="Search help docs, tutorials, and more..."
				class="h-11 w-full rounded-lg border border-gray-300 bg-[#FFFFFF] py-2 pl-10 pr-4 text-base text-[#3D3A49] placeholder:text-[#C5C6C6] focus:outline-none focus:ring-2 focus:ring-purple-500 md:text-sm"
			/>
			<span class="absolute left-3 top-3 text-gray-400">
				<img src="/search-favorite.png" alt="" class="h-5 w-5" />
			</span>
		</div>
	</div>

	<!-- Category filter -->
	{#if !loading && !loadError && categories.length > 2}
		<div class="-mx-1 mb-6 flex flex-wrap gap-2 px-1">
			{#each categories as category (category)}
				<button
					type="button"
					on:click={() => (activeCategory = category)}
					aria-pressed={activeCategory === category}
					class="min-h-[44px] rounded-full border px-4 py-1.5 text-sm transition {activeCategory ===
					category
						? 'border-[#513BE2] bg-[#513BE2] text-white'
						: 'border-gray-200 bg-white text-[#5F5C6D] hover:border-[#513BE2] hover:text-[#513BE2]'}"
				>
					{category}
				</button>
			{/each}
		</div>
	{/if}

	<!-- Articles Grid -->
	<div>
		<h3 class="mb-4 text-2xl font-bold">Help Articles</h3>

		{#if loading}
			<div class="mb-12 grid grid-cols-1 gap-6 md:grid-cols-2" aria-busy="true">
				{#each [0, 1, 2, 3, 4, 5] as skeleton (skeleton)}
					<div
						class="flex h-[164px] animate-pulse flex-col justify-between rounded-lg border border-gray-100 bg-[#FDFDFD] p-5"
					>
						<div>
							<div class="h-5 w-2/3 rounded bg-gray-200"></div>
							<div class="mt-3 h-3.5 w-full rounded bg-gray-200"></div>
							<div class="mt-2 h-3.5 w-5/6 rounded bg-gray-200"></div>
						</div>
						<div class="h-5 w-20 rounded-full bg-gray-200"></div>
					</div>
				{/each}
			</div>
		{:else if loadError}
			<div
				class="mb-12 flex flex-col items-center gap-3 rounded-lg border border-gray-100 bg-[#FDFDFD] py-16 text-center"
			>
				<Icon icon="mdi:cloud-off-outline" class="text-4xl text-gray-300" aria-hidden="true" />
				<p class="text-sm font-medium text-[#17161E]">We could not load the help articles</p>
				<p class="mx-auto max-w-md px-6 text-sm text-[#5F5C6D]">{loadError}</p>
				<button
					type="button"
					on:click={load}
					class="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#513BE2] px-5 py-2 text-sm font-medium text-white transition hover:bg-[#4330c4]"
				>
					<Icon icon="mdi:refresh" aria-hidden="true" /> Try again
				</button>
			</div>
		{:else if articles.length === 0}
			<div
				class="mb-12 flex flex-col items-center gap-3 rounded-lg border border-gray-100 bg-[#FDFDFD] py-16 text-center"
			>
				<Icon icon="mdi:book-open-outline" class="text-4xl text-gray-300" aria-hidden="true" />
				<p class="text-sm font-medium text-[#17161E]">No articles published yet</p>
				<p class="mx-auto max-w-md px-6 text-sm text-[#5F5C6D]">
					Our guides are on their way. In the meantime,
					<a href="/contact" class="font-medium text-[#513BE2] underline">talk to our team</a> — we answer
					within one business day.
				</p>
			</div>
		{:else if filteredArticles.length === 0}
			<div class="flex flex-col items-center gap-3 py-16 text-center">
				<p class="text-4xl">🔍</p>
				<p class="text-gray-500">
					No articles found{searchQuery.trim() ? ` for "${searchQuery}"` : ''}
				</p>
				<button
					type="button"
					on:click={() => {
						searchQuery = '';
						activeCategory = 'All';
					}}
					class="min-h-[44px] text-sm font-medium text-[#513BE2] hover:underline"
				>
					Clear search
				</button>
			</div>
		{:else}
			<div class="mb-12 grid grid-cols-1 gap-6 md:grid-cols-2">
				{#each filteredArticles as article (article.slug)}
					<!--
						Links to `/help-center/<slug>`. Where a hand-written folder exists
						for that slug, SvelteKit serves it; otherwise the `[slug]` route
						renders the database copy. Both are real pages.
					-->
					<a href="/help-center/{article.slug}" class="no-underline">
						<article
							class="flex h-[164px] flex-col justify-between rounded-lg border border-gray-100 bg-[#FDFDFD] p-5 shadow-sm transition hover:shadow-md"
						>
							<div>
								<h2 class="mb-2 flex items-start gap-2 text-lg font-semibold">
									{#if article.icon}
										<Icon
											icon={article.icon}
											class="mt-0.5 shrink-0 text-xl text-[#513BE2]"
											aria-hidden="true"
										/>
									{/if}
									<span class="line-clamp-2">{article.title}</span>
								</h2>
								<p class="line-clamp-2 text-sm text-[#949596]">{article.excerpt}</p>
							</div>
							{#if article.category}
								<span
									class="mt-2 w-fit rounded-full bg-[#F0E0D8] px-3 py-0.5 text-xs text-[#F77A3A]"
									>{article.category}</span
								>
							{/if}
						</article>
					</a>
				{/each}
			</div>
		{/if}
	</div>
</div>
