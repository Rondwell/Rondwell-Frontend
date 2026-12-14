<script lang="ts">
	import { StandaloneCommunityCard } from '$lib/components/community';
	import {
		followStandaloneCommunity,
		getTrendingHashtags,
		joinStandaloneCommunity,
		listPublicCommunities,
		unfollowStandaloneCommunity,
		type StandaloneCommunity,
		type TrendingHashtag
	} from '$lib/services/community.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { discoverFilters, setSearch } from '$lib/stores/discover.store';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onDestroy, onMount } from 'svelte';

	const PAGE_SIZE = 18;
	const categories = ['All', 'Technology', 'Design', 'Business', 'Creator', 'Culture', 'Education', 'General'];

	let communities: StandaloneCommunity[] = [];
	let trendingHashtags: TrendingHashtag[] = [];
	let loading = true;
	let failed = false;
	let selectedCategory = 'All';
	let selectedHashtag = '';
	let currentPage = 1;
	let totalCommunities = 0;
	let hasMore = false;

	let lastKey: string | null = null;
	let requestId = 0;
	let debounce = 0;
	let mounted = false;

	onDestroy(() => clearTimeout(debounce));

	$: searchQuery = $discoverFilters.search.trim();

	async function loadTrending() {
		try {
			trendingHashtags = await getTrendingHashtags();
		} catch (e) {
			// Optional discovery chips: the strip stays hidden; the community list is unaffected.
			trendingHashtags = [];
			reportNonFatal('discover-communities:trending-hashtags', e);
		}
	}

	async function loadCommunities(search: string, category: string, hashtag: string, pageNumber: number) {
		const id = ++requestId;
		loading = true;
		failed = false;
		try {
			const res = await listPublicCommunities({
				search: search || undefined,
				category: category !== 'All' ? category : undefined,
				hashtag: hashtag || undefined,
				page: pageNumber,
				limit: PAGE_SIZE
			});
			if (id !== requestId) return;
			communities = res.communities ?? [];
			totalCommunities = res.total ?? communities.length;
			hasMore = Boolean(res.hasMore);
		} catch {
			if (id !== requestId) return;
			communities = [];
			failed = true;
		} finally {
			if (id === requestId) loading = false;
		}
	}

	function schedule(search: string, category: string, hashtag: string, pageNumber: number, delay: number) {
		clearTimeout(debounce);
		if (typeof window === 'undefined') return;
		debounce = window.setTimeout(() => loadCommunities(search, category, hashtag, pageNumber), delay);
	}

	onMount(() => {
		mounted = true;
		lastKey = `${searchQuery}|${selectedCategory}|${selectedHashtag}`;
		loadTrending();
		loadCommunities(searchQuery, selectedCategory, selectedHashtag, 1);
	});

	$: key = `${searchQuery}|${selectedCategory}|${selectedHashtag}`;
	$: if (mounted && key !== lastKey) {
		lastKey = key;
		currentPage = 1;
		schedule(searchQuery, selectedCategory, selectedHashtag, 1, 220);
	}

	function selectHashtag(tag: string) {
		selectedHashtag = selectedHashtag === tag ? '' : tag;
	}

	async function handleFollowToggle(c: StandaloneCommunity) {
		if (!$isAuthenticated) {
			toast.info('Sign in to follow communities');
			return;
		}
		try {
			if (c.viewerFollowing) {
				await unfollowStandaloneCommunity(c._id);
				toast.success(`Unfollowed ${c.name}`);
			} else {
				await followStandaloneCommunity(c._id);
				toast.success(`Following ${c.name}`);
			}
			loadCommunities(searchQuery, selectedCategory, selectedHashtag, currentPage);
		} catch (e: any) {
			toast.error(e?.message || 'Action failed');
		}
	}

	async function handleJoin(c: StandaloneCommunity) {
		if (!$isAuthenticated) {
			toast.info('Sign in to join communities');
			return;
		}
		try {
			await joinStandaloneCommunity(c._id);
			toast.success(`Joined ${c.name}!`);
			loadCommunities(searchQuery, selectedCategory, selectedHashtag, currentPage);
		} catch (e: any) {
			toast.error(e?.message || 'Could not join community');
		}
	}
</script>

<section class="w-full space-y-5 pb-8">
	<!-- Controls Bar -->
	<div class="flex flex-col gap-3 rounded-2xl border border-black/8 bg-white/90 p-3.5 shadow-xs backdrop-blur-md sm:rounded-3xl sm:p-4">
		<div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
			<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
				{#each categories as cat}
					<button
						type="button"
						on:click={() => (selectedCategory = cat)}
						class="min-h-[34px] shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition {selectedCategory === cat
							? 'bg-[#17161E] text-white shadow-xs'
							: 'bg-black/4 text-[#5F5C6D] hover:bg-black/8'}"
					>
						{cat}
					</button>
				{/each}
			</div>

			<a
				href="/community/create"
				class="inline-flex min-h-[38px] w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-95 sm:w-fit"
			>
				<Icon icon="mdi:plus" width="15" />
				Create Community
			</a>
		</div>

		{#if trendingHashtags.length > 0}
			<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-black/6 pt-2.5 pb-0.5 sm:flex-wrap">
				<span class="mr-1 shrink-0 text-[11px] font-semibold text-[#8A8798]">Trending:</span>
				{#each trendingHashtags.slice(0, 10) as item}
					<button
						type="button"
						on:click={() => selectHashtag(item.tag)}
						class="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition {selectedHashtag === item.tag
							? 'bg-[#513BE2] text-white'
							: 'bg-[#513BE2]/10 text-[#513BE2] hover:bg-[#513BE2]/15'}"
					>
						#{item.tag}
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Grid -->
	{#if loading}
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each [1, 2, 3, 4, 5, 6] as _}
				<div class="h-64 animate-pulse rounded-[22px] bg-white/75"></div>
			{/each}
		</div>
	{:else if failed}
		<div class="rounded-3xl border border-black/8 bg-white/85 p-10 text-center">
			<p class="text-sm font-semibold text-[#17161E]">Unable to load communities right now</p>
			<button
				type="button"
				on:click={() => loadCommunities(searchQuery, selectedCategory, selectedHashtag, currentPage)}
				class="mt-3 rounded-full bg-[#17161E] px-4 py-2 text-xs font-semibold text-white"
			>
				Retry
			</button>
		</div>
	{:else if communities.length === 0}
		<div class="flex flex-col items-center justify-center gap-3 rounded-3xl border border-black/8 bg-white/85 px-6 py-14 text-center">
			<div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#513BE2]/10 text-[#513BE2]">
				<Icon icon="solar:users-group-rounded-bold-duotone" class="h-6 w-6" />
			</div>
			<h3 class="text-base font-bold text-[#17161E]">No communities matched</h3>
			<p class="max-w-sm text-xs text-[#6B6878]">
				Try clearing filters or start your own community forum on Rondwell.
			</p>
			<div class="mt-2 flex items-center gap-2">
				{#if searchQuery || selectedCategory !== 'All' || selectedHashtag}
					<button
						type="button"
						on:click={() => {
							setSearch('');
							selectedCategory = 'All';
							selectedHashtag = '';
						}}
						class="rounded-full border border-black/12 bg-white px-4 py-2 text-xs font-semibold text-[#17161E]"
					>
						Reset Filters
					</button>
				{/if}
				<a href="/community/create" class="rounded-full bg-[#17161E] px-4 py-2 text-xs font-semibold text-white">
					Start a Community
				</a>
			</div>
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each communities as community (community._id)}
				<StandaloneCommunityCard
					{community}
					onFollowToggle={handleFollowToggle}
					onJoin={handleJoin}
					onHashtagClick={selectHashtag}
				/>
			{/each}
		</div>

		{#if currentPage > 1 || hasMore}
			<div class="flex items-center justify-center gap-3 pt-2">
				<button
					type="button"
					disabled={currentPage <= 1}
					on:click={() => {
						currentPage -= 1;
						schedule(searchQuery, selectedCategory, selectedHashtag, currentPage, 0);
					}}
					class="rounded-full border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-[#17161E] disabled:opacity-40"
				>
					Previous
				</button>
				<span class="text-xs font-semibold text-[#6B6878]">
					Page {currentPage} ({totalCommunities} total)
				</span>
				<button
					type="button"
					disabled={!hasMore}
					on:click={() => {
						currentPage += 1;
						schedule(searchQuery, selectedCategory, selectedHashtag, currentPage, 0);
					}}
					class="rounded-full border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-[#17161E] disabled:opacity-40"
				>
					Next
				</button>
			</div>
		{/if}
	{/if}
</section>
