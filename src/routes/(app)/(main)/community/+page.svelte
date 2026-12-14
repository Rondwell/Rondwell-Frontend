<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { StandaloneCommunityCard } from '$lib/components/community';
	import {
		acceptCommunityInvite,
		declineCommunityInvite,
		followStandaloneCommunity,
		getTrendingHashtags,
		joinStandaloneCommunity,
		listJoinedCommunities,
		listMyCommunities,
		listMyCommunityInvites,
		listPublicCommunities,
		unfollowStandaloneCommunity,
		type StandaloneCommunity,
		type StandaloneCommunityInvite,
		type TrendingHashtag
	} from '$lib/services/community.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	let activeTab: 'discover' | 'joined' | 'managed' | 'invites' = 'discover';
	let searchQuery = '';
	let selectedCategory = 'All';
	let selectedHashtag = '';

	let loading = true;
	let discoverCommunities: StandaloneCommunity[] = [];
	let joinedCommunities: StandaloneCommunity[] = [];
	let managedCommunities: StandaloneCommunity[] = [];
	let invites: StandaloneCommunityInvite[] = [];
	let trendingHashtags: TrendingHashtag[] = [];
	let inviteBusyId = '';
	// Per-list failure flags: a failed list must not read as "none yet" or "0".
	let discoverFailed = false;
	let joinedFailed = false;
	let managedFailed = false;
	let invitesFailed = false;

	const categories = ['All', 'Technology', 'Design', 'Business', 'Creator', 'Culture', 'Education', 'General'];

	$: if (browser && !$isAuthenticated) goto('/discover?tab=community');

	/** Runs one list request; a failure is logged and flagged instead of reading as empty. */
	function settle<T, F>(
		scope: string,
		request: Promise<T>,
		fallback: F
	): Promise<{ value: T | F; failed: boolean }> {
		return request.then(
			(value) => ({ value, failed: false }),
			(e) => {
				reportNonFatal(`community-hub:${scope}`, e);
				return { value: fallback, failed: true };
			}
		);
	}

	function publicListRequest() {
		return listPublicCommunities({
			search: searchQuery || undefined,
			hashtag: selectedHashtag || undefined,
			category: selectedCategory !== 'All' ? selectedCategory : undefined
		});
	}

	async function loadAll() {
		loading = true;
		const [pubRes, joinedRes, mineRes, invRes, tagsRes] = await Promise.all([
			settle('discover', publicListRequest(), null),
			settle('joined', listJoinedCommunities(), []),
			settle('managed', listMyCommunities(), []),
			settle('invites', listMyCommunityInvites(), []),
			// Optional discovery chips: on failure the row is simply not shown.
			settle('trending-hashtags', getTrendingHashtags(), [])
		]);
		discoverCommunities = pubRes.value?.communities ?? [];
		discoverFailed = pubRes.failed;
		joinedCommunities = joinedRes.value ?? [];
		joinedFailed = joinedRes.failed;
		managedCommunities = mineRes.value ?? [];
		managedFailed = mineRes.failed;
		invites = invRes.value ?? [];
		invitesFailed = invRes.failed;
		trendingHashtags = tagsRes.value ?? [];
		loading = false;
	}

	async function loadDiscoverOnly() {
		loading = true;
		const res = await settle('discover', publicListRequest(), null);
		discoverCommunities = res.value?.communities ?? [];
		discoverFailed = res.failed;
		loading = false;
	}

	/** Refetches one of the personal lists after a failure. */
	async function retryList(list: 'joined' | 'managed' | 'invites') {
		if (list === 'joined') {
			const res = await settle('joined', listJoinedCommunities(), []);
			joinedCommunities = res.value ?? [];
			joinedFailed = res.failed;
		} else if (list === 'managed') {
			const res = await settle('managed', listMyCommunities(), []);
			managedCommunities = res.value ?? [];
			managedFailed = res.failed;
		} else {
			const res = await settle('invites', listMyCommunityInvites(), []);
			invites = res.value ?? [];
			invitesFailed = res.failed;
		}
	}

	/** Hero/tab counts: "—" when that list failed, never a misleading 0. */
	function countLabel(count: number, failed: boolean): string {
		return failed ? '—' : String(count);
	}

	onMount(async () => {
		const inviteToken = $page.url.searchParams.get('invite');
		if (inviteToken && $isAuthenticated) {
			try {
				const res = await acceptCommunityInvite(inviteToken);
				toast.success('Invitation accepted! Welcome to the community.');
				if (res?.communityId) {
					goto(`/community/${res.communityId}`);
					return;
				}
			} catch (e: any) {
				toast.error(e?.message || 'Could not process invite token');
			}
		}
		const tabParam = $page.url.searchParams.get('tab');
		if (tabParam === 'joined' || tabParam === 'managed' || tabParam === 'invites') {
			activeTab = tabParam;
		}
		await loadAll();
	});

	async function handleFollowToggle(c: StandaloneCommunity) {
		try {
			if (c.viewerFollowing) {
				await unfollowStandaloneCommunity(c._id);
				c.viewerFollowing = false;
				c.stats.followerCount = Math.max(0, (c.stats?.followerCount ?? 1) - 1);
				toast.info(`Unfollowed ${c.name}`);
			} else {
				await followStandaloneCommunity(c._id);
				c.viewerFollowing = true;
				c.stats.followerCount = (c.stats?.followerCount ?? 0) + 1;
				toast.success(`Following ${c.name}`);
			}
			discoverCommunities = [...discoverCommunities];
			await refreshJoined();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to update follow status');
		}
	}

	/** Best-effort refresh after follow/join; on failure the current list stays. */
	async function refreshJoined() {
		try {
			joinedCommunities = await listJoinedCommunities();
			joinedFailed = false;
		} catch (e) {
			reportNonFatal('community-hub:joined-refresh', e);
		}
	}

	async function handleJoin(c: StandaloneCommunity) {
		if (c.visibility === 'PAID') {
			goto(`/communities/${c.slug || c._id}`);
			return;
		}
		try {
			const res = await joinStandaloneCommunity(c._id);
			c.viewerMemberStatus = res.status || 'ACTIVE';
			if (res.status === 'ACTIVE' && !res.alreadyMember) {
				c.stats.memberCount = (c.stats?.memberCount ?? 0) + 1;
			}
			toast.success(
				res.status === 'PENDING' ? 'Join request sent for approval' : `Joined ${c.name}`
			);
			discoverCommunities = [...discoverCommunities];
			await refreshJoined();
		} catch (e: any) {
			if (e?.code === 'PAYMENT_REQUIRED') {
				goto(`/communities/${c.slug || c._id}`);
				return;
			}
			toast.error(e?.message || 'Could not join community');
		}
	}

	async function handleAcceptInvite(inv: StandaloneCommunityInvite) {
		inviteBusyId = inv._id;
		try {
			const res = await acceptCommunityInvite(inv.token || inv._id);
			toast.success('Joined community!');
			invites = invites.filter((i) => i._id !== inv._id);
			if (res?.communityId) goto(`/community/${res.communityId}`);
			else await loadAll();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to accept invite');
		} finally {
			inviteBusyId = '';
		}
	}

	async function handleDeclineInvite(inv: StandaloneCommunityInvite) {
		inviteBusyId = inv._id;
		try {
			await declineCommunityInvite(inv.token || inv._id);
			invites = invites.filter((i) => i._id !== inv._id);
			toast.info('Invite declined');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to decline invite');
		} finally {
			inviteBusyId = '';
		}
	}

	function selectHashtag(tag: string) {
		selectedHashtag = selectedHashtag === tag ? '' : tag;
		activeTab = 'discover';
		loadDiscoverOnly();
	}

	$: myHubShortcuts = [
		...managedCommunities.map((c) => ({ ...c, _isOwner: true })),
		...joinedCommunities
			.filter((j) => !managedCommunities.some((m) => m._id === j._id))
			.map((c) => ({ ...c, _isOwner: false }))
	];

	$: filteredJoined = joinedCommunities.filter(
		(c) =>
			!searchQuery ||
			c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
			(c.hashtags ?? []).some((t) => t.includes(searchQuery.toLowerCase().replace(/^#/, '')))
	);

	$: filteredManaged = managedCommunities.filter(
		(c) =>
			!searchQuery ||
			c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
			(c.hashtags ?? []).some((t) => t.includes(searchQuery.toLowerCase().replace(/^#/, '')))
	);
</script>

<svelte:head>
	<title>Community | Rondwell</title>
</svelte:head>

<div class="w-full min-w-0 space-y-5 pb-10">
	<!-- Editorial Hub Hero -->
	<div class="relative overflow-hidden rounded-2xl border border-black/[0.07] bg-white p-5 shadow-[0_6px_28px_rgba(17,15,28,0.05)] sm:rounded-3xl sm:p-6">
		<div class="pointer-events-none absolute -top-16 -right-12 h-48 w-48 rounded-full bg-gradient-to-br from-[#513BE2]/15 via-[#963DD4]/10 to-transparent blur-2xl"></div>
		<div class="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
			<div class="min-w-0">
				<div class="flex flex-wrap items-center gap-2">
					<h1 class="text-2xl font-bold tracking-tight text-[#17161E] sm:text-3xl">Community</h1>
					<span class="rounded-full bg-[#F4F3FF] px-2.5 py-0.5 text-[11px] font-bold text-[#513BE2]">
						Ecosystem Hub
					</span>
				</div>
				<p class="mt-1 max-w-2xl text-xs leading-relaxed text-[#6B6878] sm:text-sm">
					Build thriving discussion forums, connect your Rondwell events &amp; collections, and launch NGN-powered paid memberships.
				</p>

				{#if !loading}
					<div class="mt-3 flex flex-wrap items-center gap-2 text-xs">
						<button
							type="button"
							on:click={() => (activeTab = 'managed')}
							class="inline-flex items-center gap-1.5 rounded-full bg-[#FAFAFC] px-3 py-1 font-semibold text-[#17161E] ring-1 ring-black/8 hover:bg-[#F4F3FF]"
						>
							<Icon icon="mdi:crown-outline" width="14" class="text-[#513BE2]" />
							{countLabel(managedCommunities.length, managedFailed)} Managing
						</button>
						<button
							type="button"
							on:click={() => (activeTab = 'joined')}
							class="inline-flex items-center gap-1.5 rounded-full bg-[#FAFAFC] px-3 py-1 font-semibold text-[#17161E] ring-1 ring-black/8 hover:bg-[#F4F3FF]"
						>
							<Icon icon="mdi:account-check-outline" width="14" class="text-emerald-600" />
							{countLabel(joinedCommunities.length, joinedFailed)} Joined
						</button>
						{#if invites.length > 0}
							<button
								type="button"
								on:click={() => (activeTab = 'invites')}
								class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-800 ring-1 ring-amber-300/60"
							>
								<Icon icon="mdi:email-fast-outline" width="14" />
								{invites.length} Invite{invites.length === 1 ? '' : 's'}
							</button>
						{/if}
					</div>
				{/if}
			</div>

			<a
				href="/community/create"
				class="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#513BE2] via-[#963DD4] to-[#DB3EC6] px-5 py-2.5 text-sm font-semibold text-white shadow-md transition hover:opacity-95 sm:w-fit"
			>
				<Icon icon="mdi:plus" class="h-4 w-4" />
				Create Community
			</a>
		</div>

		<!-- My Hubs Quick-Jump Dock -->
		{#if !loading && myHubShortcuts.length > 0}
			<div class="relative mt-4 border-t border-black/6 pt-3.5">
				<div class="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
					<span class="shrink-0 text-[11px] font-bold tracking-wide text-[#8E8B9B] uppercase">Your Hubs:</span>
					{#each myHubShortcuts.slice(0, 8) as hub (hub._id)}
						<a
							href={hub._isOwner ? `/community/${hub._id}` : `/communities/${hub.slug || hub._id}`}
							class="inline-flex shrink-0 items-center gap-2 rounded-full border border-black/8 bg-[#FAFAFC] py-1 pr-3 pl-1.5 text-xs font-semibold text-[#17161E] transition hover:border-[#513BE2]/35 hover:bg-[#F7F5FF]"
						>
							<span class="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-[11px] font-bold text-white">
								{#if hub.avatarUrl}
									<img src={hub.avatarUrl} alt={hub.name} class="h-full w-full object-cover" />
								{:else}
									{hub.name.charAt(0).toUpperCase()}
								{/if}
							</span>
							<span class="max-w-[140px] truncate">{hub.name}</span>
							{#if hub._isOwner}
								<span class="rounded bg-[#513BE2]/10 px-1.5 py-0.5 text-[9px] font-bold text-[#513BE2]">
									Studio
								</span>
							{/if}
						</a>
					{/each}
				</div>
			</div>
		{/if}
	</div>

	<!-- Priority Invite Banner when user has pending invites -->
	{#if invites.length > 0 && activeTab !== 'invites'}
		{@const firstInv = invites[0]}
		<div class="flex flex-col justify-between gap-3 rounded-2xl border border-[#513BE2]/25 bg-gradient-to-r from-[#F4F2FF] to-white p-4 shadow-2xs sm:flex-row sm:items-center">
			<div class="flex min-w-0 items-center gap-3">
				<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#513BE2] text-white">
					<Icon icon="mdi:email-fast-outline" width="20" />
				</div>
				<div class="min-w-0">
					<p class="truncate text-xs font-bold text-[#17161E] sm:text-sm">
						You're invited to join {firstInv.community?.name || 'a community'}
						{#if invites.length > 1}
							<span class="text-[#513BE2]">(+{invites.length - 1} more)</span>
						{/if}
					</p>
					<p class="text-[11px] text-[#6B6878]">Role: {firstInv.role}</p>
				</div>
			</div>
			<div class="flex items-center gap-2 sm:shrink-0">
				<button
					type="button"
					on:click={() => (activeTab = 'invites')}
					class="min-h-[36px] rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] hover:bg-black/5"
				>
					Review All
				</button>
				<button
					type="button"
					disabled={inviteBusyId === firstInv._id}
					on:click={() => handleAcceptInvite(firstInv)}
					class="min-h-[36px] rounded-xl bg-[#513BE2] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
				>
					{inviteBusyId === firstInv._id ? 'Joining...' : 'Accept Invite'}
				</button>
			</div>
		</div>
	{/if}

	<!-- Tabs & Search -->
	<div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
		<div class="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl border border-black/[0.07] bg-white/95 p-1.5 shadow-2xs backdrop-blur-md">
			{#each [
				{ id: 'discover', label: 'Discover', count: null },
				{ id: 'joined', label: 'Joined', count: joinedCommunities.length },
				{ id: 'managed', label: 'My Communities', count: managedCommunities.length },
				{ id: 'invites', label: 'Invites', count: invites.length }
			] as tab}
				<button
					type="button"
					on:click={() => (activeTab = tab.id as typeof activeTab)}
					class="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm {activeTab === tab.id
						? 'bg-[#17161E] text-white shadow-sm'
						: 'text-[#6B6878] hover:bg-black/5 hover:text-[#17161E]'}"
				>
					{tab.label}
					{#if tab.count !== null && tab.count > 0}
						<span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold {activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-[#513BE2]/10 text-[#513BE2]'}">
							{tab.count}
						</span>
					{/if}
				</button>
			{/each}
		</div>

		<form
			class="relative w-full min-w-0 lg:max-w-xs"
			on:submit|preventDefault={() => activeTab === 'discover' && loadDiscoverOnly()}
		>
			<Icon icon="mdi:magnify" class="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6B6878]" />
			<input
				type="text"
				bind:value={searchQuery}
				on:input={() => activeTab === 'discover' && loadDiscoverOnly()}
				placeholder="Search communities or #hashtags"
				class="min-h-[42px] w-full rounded-2xl border border-black/[0.08] bg-white/95 py-2.5 pr-9 pl-10 text-sm text-[#17161E] placeholder:text-[#6B6878] focus:border-[#513BE2] focus:outline-none focus:ring-2 focus:ring-[#513BE2]/15"
			/>
			{#if searchQuery}
				<button
					type="button"
					aria-label="Clear search"
					on:click={() => {
						searchQuery = '';
						if (activeTab === 'discover') loadDiscoverOnly();
					}}
					class="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#6B6878] hover:bg-black/5"
				>
					<Icon icon="mdi:close" width="15" />
				</button>
			{/if}
		</form>
	</div>

	{#if activeTab === 'discover'}
		<!-- Categories & Trending Hashtags -->
		<div class="space-y-2.5">
			<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap">
				{#each categories as cat}
					<button
						type="button"
						on:click={() => {
							selectedCategory = cat;
							loadDiscoverOnly();
						}}
						class="min-h-[34px] shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition {selectedCategory === cat
							? 'border-[#17161E] bg-[#17161E] text-white'
							: 'border-black/8 bg-white/90 text-[#6B6878] hover:bg-white'}"
					>
						{cat}
					</button>
				{/each}
			</div>

			{#if trendingHashtags.length > 0}
				<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap">
					<span class="mr-1 shrink-0 text-xs font-semibold text-[#6B6878]">Trending:</span>
					{#each trendingHashtags as ht (ht.tag)}
						<button
							type="button"
							on:click={() => selectHashtag(ht.tag)}
							class="shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition {selectedHashtag === ht.tag
								? 'border-[#513BE2] bg-[#513BE2] text-white'
								: 'border-[#513BE2]/20 bg-[#F4F3FF] text-[#513BE2] hover:bg-[#EAE7FF]'}"
						>
							#{ht.tag}
						</button>
					{/each}
					{#if selectedHashtag}
						<button
							type="button"
							on:click={() => selectHashtag(selectedHashtag)}
							class="shrink-0 whitespace-nowrap text-xs font-medium text-[#6B6878] underline"
						>
							Clear #{selectedHashtag}
						</button>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	{#if loading}
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each [1, 2, 3, 4, 5, 6] as _}
				<div class="h-72 animate-pulse rounded-[22px] bg-white/75"></div>
			{/each}
		</div>
	{:else if activeTab === 'discover'}
		{#if discoverFailed}
			<InlineRetry message="Couldn't load communities." onRetry={loadDiscoverOnly} />
		{:else if discoverCommunities.length === 0}
			<div class="rounded-[22px] border border-black/8 bg-white p-8 text-center shadow-sm sm:p-10">
				<Icon icon="solar:users-group-rounded-bold-duotone" class="mx-auto mb-3 h-12 w-12 text-[#513BE2]/60" />
				<h2 class="text-lg font-semibold text-[#17161E]">No matching communities yet</h2>
				<p class="mx-auto mt-1 max-w-md text-sm text-[#6B6878]">
					Launch the first community for this topic and invite members to join your forum.
				</p>
				<a
					href="/community/create"
					class="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white"
				>
					<Icon icon="mdi:plus" width="16" /> Create Community
				</a>
			</div>
		{:else}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each discoverCommunities as community (community._id)}
					<StandaloneCommunityCard
						{community}
						onFollowToggle={handleFollowToggle}
						onJoin={handleJoin}
						onHashtagClick={selectHashtag}
					/>
				{/each}
			</div>
		{/if}
	{:else if activeTab === 'joined'}
		{#if joinedFailed}
			<InlineRetry message="Couldn't load the communities you've joined." onRetry={() => retryList('joined')} />
		{:else if filteredJoined.length === 0}
			<div class="rounded-[22px] border border-black/8 bg-white p-8 text-center sm:p-10">
				<p class="text-base font-semibold text-[#17161E]">You haven't joined or followed any communities yet</p>
				<p class="mt-1 text-sm text-[#6B6878]">Switch to Discover to explore public forums and discussions.</p>
				<button
					type="button"
					on:click={() => (activeTab = 'discover')}
					class="mt-4 min-h-[42px] rounded-full bg-[#17161E] px-5 py-2 text-xs font-semibold text-white"
				>
					Explore Communities
				</button>
			</div>
		{:else}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each filteredJoined as community (community._id)}
					<StandaloneCommunityCard
						{community}
						onFollowToggle={handleFollowToggle}
						onHashtagClick={selectHashtag}
					/>
				{/each}
			</div>
		{/if}
	{:else if activeTab === 'managed'}
		{#if managedFailed}
			<InlineRetry message="Couldn't load the communities you manage." onRetry={() => retryList('managed')} />
		{:else if filteredManaged.length === 0}
			<div class="rounded-[22px] border border-black/8 bg-white p-8 text-center sm:p-10">
				<p class="text-base font-semibold text-[#17161E]">No communities managed yet</p>
				<p class="mt-1 text-sm text-[#6B6878]">
					Create your own standalone community hub, link events &amp; collections, and monetize with NGN plans.
				</p>
				<a
					href="/community/create"
					class="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white"
				>
					<Icon icon="mdi:plus" width="16" /> Create Community
				</a>
			</div>
		{:else}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each filteredManaged as community (community._id)}
					<StandaloneCommunityCard {community} showManage={true} />
				{/each}
			</div>
		{/if}
	{:else}
		{#if invitesFailed}
			<InlineRetry message="Couldn't load your community invites." onRetry={() => retryList('invites')} />
		{:else if invites.length === 0}
			<div class="rounded-[22px] border border-black/8 bg-white p-8 text-center sm:p-10">
				<Icon icon="mdi:email-open-outline" class="mx-auto mb-2 h-10 w-10 text-[#6B6878]" />
				<p class="text-base font-semibold text-[#17161E]">No pending invites</p>
				<p class="mt-1 text-sm text-[#6B6878]">Community invitations sent to your account or email will appear here.</p>
			</div>
		{:else}
			<div class="space-y-3">
				{#each invites as inv (inv._id)}
					<div class="flex flex-col justify-between gap-4 rounded-2xl border border-black/8 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
						<div class="flex min-w-0 items-center gap-3">
							<div class="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-base font-bold text-white">
								{#if inv.community?.avatarUrl}
									<img src={inv.community.avatarUrl} alt={inv.community.name} class="h-full w-full object-cover" />
								{:else}
									{(inv.community?.name || 'C').charAt(0).toUpperCase()}
								{/if}
							</div>
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-bold text-[#17161E]">{inv.community?.name || 'Community Invite'}</p>
								<p class="truncate text-xs text-[#6B6878]">
									Invited as <span class="font-semibold text-[#513BE2]">{inv.role}</span> · {inv.community?.category || 'General'}
								</p>
							</div>
						</div>
						<div class="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
							<button
								type="button"
								disabled={inviteBusyId === inv._id}
								on:click={() => handleDeclineInvite(inv)}
								class="min-h-[40px] rounded-xl border border-black/10 px-4 py-2 text-xs font-semibold text-[#6B6878] hover:bg-black/5 disabled:opacity-50"
							>
								Decline
							</button>
							<button
								type="button"
								disabled={inviteBusyId === inv._id}
								on:click={() => handleAcceptInvite(inv)}
								class="min-h-[40px] rounded-xl bg-[#513BE2] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
							>
								{inviteBusyId === inv._id ? 'Joining...' : 'Accept Invite'}
							</button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>
