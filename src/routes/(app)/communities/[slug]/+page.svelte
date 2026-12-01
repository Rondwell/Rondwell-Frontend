<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import ThemeBackdrop from '$lib/components/ThemeBackdrop.svelte';
	import { CommunityAccessGateModal, CommunityWorkspace } from '$lib/components/community';
	import {
		followStandaloneCommunity,
		getStandaloneCommunity,
		joinStandaloneCommunity,
		leaveStandaloneCommunity,
		listCommunityLinks,
		unfollowStandaloneCommunity,
		type CommunityLink,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { verifyAndSettleCommunityMembership } from '$lib/services/payment.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { applyThemeColor, resetThemeColor } from '$lib/stores/themeColor';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, resolveTheme, type Color } from '$lib/utils/colors';
	import { clearPaymentCallbackFromUrl, parsePaymentCallback } from '$lib/utils/paymentCallback';
	import Icon from '@iconify/svelte';
	import { onDestroy, onMount } from 'svelte';

	let loading = true;
	let notFound = false;
	let community: StandaloneCommunity | null = null;
	let viewerRole = 'NONE';
	let viewerFollowing = false;
	let requiresPayment = false;
	let themeColor: Color = DEFAULT_THEME;
	let actionBusy = false;
	let copied = false;
	let linkedItems: CommunityLink[] = [];
	let showPayModal = false;

	$: slug = $page.params.slug ?? '';
	$: initialRoomId = $page.url.searchParams.get('room') ?? undefined;
	$: isStaff = viewerRole === 'OWNER' || viewerRole === 'ADMIN' || viewerRole === 'MODERATOR';
	$: isMember = viewerRole !== 'NONE' && Boolean(community?.viewerMemberStatus === 'ACTIVE' || isStaff);
	$: isPending = community?.viewerMemberStatus === 'PENDING';

	async function loadCommunity() {
		if (!slug) {
			notFound = true;
			loading = false;
			return;
		}
		loading = true;
		notFound = false;
		try {
			const res = await getStandaloneCommunity(slug);
			community = res.community;
			viewerRole = res.viewerRole;
			viewerFollowing = res.viewerFollowing;
			requiresPayment = res.requiresPayment;
			themeColor = resolveTheme(community.themeColor);
			applyThemeColor(themeColor);
			listCommunityLinks(community._id).then((items) => (linkedItems = items)).catch(() => {});

			if (typeof window !== 'undefined' && community?._id) {
				const cb = parsePaymentCallback(window.location.search);
				if (cb.status === 'success') {
					try {
						const raw = sessionStorage.getItem(`community_pay_tx_${community._id}`);
						if (raw) {
							const parsed = JSON.parse(raw);
							const ref = cb.reference || parsed.reference;
							if (ref && parsed.verificationToken) {
								await verifyAndSettleCommunityMembership(ref, parsed.verificationToken).catch(() => null);
							}
							sessionStorage.removeItem(`community_pay_tx_${community._id}`);
						}
					} catch {
						/* webhook fallback handles settlement */
					}
					clearPaymentCallbackFromUrl();
					const refreshed = await getStandaloneCommunity(slug).catch(() => null);
					if (refreshed) {
						community = refreshed.community;
						viewerRole = refreshed.viewerRole;
						requiresPayment = refreshed.requiresPayment;
					}
					toast.success(`Membership unlocked! Welcome to ${community.name}.`);
				} else if (cb.status === 'failed') {
					clearPaymentCallbackFromUrl();
					toast.error('Membership checkout did not complete.');
				}
			}
		} catch {
			notFound = true;
		} finally {
			loading = false;
		}
	}

	onMount(loadCommunity);
	onDestroy(resetThemeColor);

	function ensureAuth(): boolean {
		if ($isAuthenticated) return true;
		goto(`/auth?redirect=${encodeURIComponent($page.url.pathname)}`);
		return false;
	}

	async function handleFollowToggle() {
		if (!ensureAuth() || !community || actionBusy) return;
		actionBusy = true;
		try {
			if (viewerFollowing) {
				await unfollowStandaloneCommunity(community._id);
				toast.success(`Unfollowed ${community.name}`);
			} else {
				await followStandaloneCommunity(community._id);
				toast.success(`Following ${community.name}`);
			}
			await loadCommunity();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to update follow status');
		} finally {
			actionBusy = false;
		}
	}

	async function handleJoin() {
		if (!ensureAuth() || !community || actionBusy) return;
		if (community.visibility === 'PAID' || requiresPayment) {
			showPayModal = true;
			return;
		}
		actionBusy = true;
		try {
			const res = await joinStandaloneCommunity(community._id);
			if (res?.requiresPayment) {
				requiresPayment = true;
				showPayModal = true;
			} else if (res?.member?.status === 'PENDING') {
				toast.success('Membership request sent for approval!');
			} else {
				toast.success(`Welcome to ${community.name}!`);
			}
			await loadCommunity();
		} catch (e: any) {
			toast.error(e?.message || 'Could not join community');
		} finally {
			actionBusy = false;
		}
	}

	async function handleLeave() {
		if (!community || actionBusy) return;
		actionBusy = true;
		try {
			await leaveStandaloneCommunity(community._id);
			toast.success(`Left ${community.name}`);
			await loadCommunity();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to leave community');
		} finally {
			actionBusy = false;
		}
	}

	async function copyShareLink() {
		if (typeof window === 'undefined') return;
		try {
			await navigator.clipboard.writeText(window.location.href);
			copied = true;
			toast.success('Community link copied');
			setTimeout(() => (copied = false), 2000);
		} catch {
			toast.error('Failed to copy link');
		}
	}
</script>

<svelte:head>
	<title>{community ? `${community.name} | Rondwell Community` : 'Community | Rondwell'}</title>
	{#if community?.description}
		<meta name="description" content={community.description} />
	{/if}
</svelte:head>

<div class="relative min-h-screen w-full overflow-x-hidden pb-24 sm:pb-16" style={`background: ${themeColor.backdrop ?? themeColor.bg}; color: ${themeColor.text};`}>
	<ThemeBackdrop theme={themeColor} />

	<main class="relative z-10 mx-auto w-full min-w-0 max-w-6xl px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
		<!-- Top bar -->
		<div class="mb-4 flex flex-wrap items-center justify-between gap-2.5 sm:mb-5">
			<a
				href="/discover?tab=community"
				class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#17161E] shadow-xs backdrop-blur-md transition hover:bg-white"
			>
				<Icon icon="mdi:arrow-left" width="15" />
				Discover Communities
			</a>

			<div class="flex items-center gap-2">
				<button
					type="button"
					on:click={copyShareLink}
					class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#17161E] shadow-xs backdrop-blur-md transition hover:bg-white"
				>
					<Icon icon={copied ? 'mdi:check' : 'mdi:share-variant-outline'} width="14" />
					{copied ? 'Copied' : 'Share'}
				</button>
				{#if isStaff && community}
					<a
						href={`/community/${community._id}`}
						class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#17161E] px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-90"
					>
						<Icon icon="mdi:cog-outline" width="14" />
						Manage
					</a>
				{/if}
			</div>
		</div>

		{#if loading}
			<div class="space-y-4">
				<div class="h-56 animate-pulse rounded-3xl bg-white/75"></div>
				<div class="h-80 animate-pulse rounded-3xl bg-white/75"></div>
			</div>
		{:else if notFound || !community}
			<div class="rounded-3xl border border-black/8 bg-white/95 p-8 text-center shadow-sm backdrop-blur-md sm:p-12">
				<div class="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#513BE2]/10 text-[#513BE2]">
					<Icon icon="mdi:account-group-outline" width="28" />
				</div>
				<h1 class="text-xl font-bold text-[#17161E]">Community unavailable</h1>
				<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
					This community may be private or no longer active. Discover other public communities on Rondwell.
				</p>
				<a
					href="/discover?tab=community"
					class="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white"
				>
					Explore Communities
				</a>
			</div>
		{:else}
			<!-- Storefront Header -->
			<div class="overflow-hidden rounded-2xl border border-black/8 bg-white/95 shadow-[0_8px_36px_rgba(17,15,28,0.08)] backdrop-blur-md sm:rounded-[28px]">
				<div class="relative h-36 w-full bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6] sm:h-52">
					{#if community.coverImageUrl}
						<img src={community.coverImageUrl} alt={community.name} class="h-full w-full object-cover" />
					{/if}
					<div class="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent"></div>
					<div class="absolute top-3 right-3 flex items-center gap-2 sm:top-4 sm:right-4">
						{#if community.visibility === 'PAID'}
							<span class="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-[#17161E] shadow-sm">
								<Icon icon="mdi:crown" width="14" /> Paid
							</span>
						{:else if community.visibility === 'PRIVATE'}
							<span class="inline-flex items-center gap-1 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
								<Icon icon="mdi:lock-outline" width="14" /> Private
							</span>
						{:else}
							<span class="rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#17161E] shadow-xs">
								{community.category || 'Community'}
							</span>
						{/if}
					</div>
				</div>

				<div class="px-4 pt-3 pb-5 sm:px-8 sm:pt-4 sm:pb-6">
					<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
						<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
							<div class="relative z-10 -mt-12 flex h-[74px] w-[74px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg sm:-mt-14 sm:h-24 sm:w-24">
								{#if community.avatarUrl}
									<img src={community.avatarUrl} alt={community.name} class="h-full w-full object-cover" />
								{:else}
									<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-2xl font-bold text-white sm:text-3xl">
										{community.name.charAt(0).toUpperCase()}
									</div>
								{/if}
							</div>
							<div class="min-w-0">
								<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-3xl">
									{community.name}
								</h1>
								{#if community.description}
									<p class="mt-1.5 max-w-2xl text-xs leading-relaxed text-[#5F5C6D] sm:text-sm">
										{community.description}
									</p>
								{/if}
							</div>
						</div>

						<!-- CTAs -->
						<div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
							<button
								type="button"
								disabled={actionBusy}
								on:click={handleFollowToggle}
								class="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold transition {viewerFollowing
									? 'border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
									: 'border-black/12 bg-white text-[#17161E] hover:bg-black/5'}"
							>
								<Icon icon={viewerFollowing ? 'mdi:bell-check' : 'mdi:bell-plus-outline'} width="15" />
								{viewerFollowing ? 'Following' : 'Follow'}
							</button>

							{#if viewerRole !== 'OWNER'}
								{#if isMember}
									<button
										type="button"
										disabled={actionBusy}
										on:click={handleLeave}
										class="min-h-[42px] whitespace-nowrap rounded-xl border border-black/10 bg-[#F4F5F6] px-4 py-2 text-xs font-semibold text-[#4B4958] hover:bg-red-50 hover:text-red-600"
									>
										Joined · Leave
									</button>
								{:else if isPending}
									<span class="flex min-h-[42px] items-center justify-center rounded-xl bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-800">
										Pending Approval
									</span>
								{:else}
									<button
										type="button"
										disabled={actionBusy}
										on:click={handleJoin}
										class="min-h-[42px] whitespace-nowrap rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-5 py-2 text-xs font-semibold text-white shadow-md transition hover:opacity-95"
									>
										{requiresPayment
											? 'Unlock Paid Access'
											: community.joinPolicy === 'APPROVAL'
												? 'Request to Join'
												: 'Join Community'}
									</button>
								{/if}
							{/if}
						</div>
					</div>

					<!-- Hashtags + Stats -->
					<div class="mt-4 flex flex-col gap-3 border-t border-black/6 pt-4 sm:mt-5 sm:flex-row sm:items-center sm:justify-between">
						{#if (community.hashtags ?? []).length > 0}
							<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
								{#each community.hashtags ?? [] as tag}
									<a
										href={`/discover?tab=community&search=${encodeURIComponent(tag)}`}
										class="shrink-0 rounded-lg bg-[#513BE2]/8 px-2.5 py-1 text-[11px] font-semibold text-[#513BE2] hover:bg-[#513BE2]/15"
									>
										#{tag}
									</a>
								{/each}
							</div>
						{/if}

						<div class="grid grid-cols-2 gap-2 text-xs font-medium text-[#6B6878] sm:flex sm:flex-wrap sm:items-center sm:gap-4">
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.memberCount ?? 0}</strong> members
							</span>
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.followerCount ?? 0}</strong> followers
							</span>
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.roomCount ?? 0}</strong> rooms
							</span>
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.postCount ?? 0}</strong> posts
							</span>
						</div>
					</div>
				</div>
			</div>

			<!-- Linked Events & Collections -->
			{#if linkedItems.length > 0}
				<div class="mt-5 rounded-2xl border border-black/8 bg-white/95 p-4 shadow-xs backdrop-blur-md sm:mt-6 sm:rounded-3xl sm:p-5">
					<h2 class="mb-3 text-sm font-bold text-[#17161E]">
						Events &amp; Collections by {community.name}
					</h2>
					<div class="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
						{#each linkedItems as link (link._id)}
							{@const href = link.targetType === 'EVENT' ? `/event-page/${link.targetId}` : `/c/${link.slug || link.targetId}`}
							<a
								{href}
								class="flex w-[240px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-black/8 bg-white p-3 shadow-2xs transition hover:-translate-y-0.5 hover:border-[#513BE2]/30 sm:w-auto"
							>
								<div class="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#513BE2]/10">
									{#if link.bannerUrl}
										<img src={link.bannerUrl} alt={link.title} class="h-full w-full object-cover" />
									{:else}
										<div class="flex h-full w-full items-center justify-center text-[#513BE2]">
											<Icon icon={link.targetType === 'EVENT' ? 'mdi:calendar' : 'mdi:folder-multiple-outline'} width="20" />
										</div>
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<span class="rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-bold text-[#513BE2]">
										{link.targetType === 'EVENT' ? 'Event' : 'Collection'}
									</span>
									<p class="mt-0.5 truncate text-xs font-bold text-[#17161E]">{link.title}</p>
								</div>
							</a>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Live Community Forum / Gate -->
			<div class="mt-5 sm:mt-6">
				{#if requiresPayment && !isStaff}
					<div class="rounded-2xl border border-amber-300/60 bg-white/95 p-6 text-center shadow-sm sm:rounded-3xl sm:p-8">
						<div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-700">
							<Icon icon="mdi:crown-outline" width="26" />
						</div>
						<h2 class="text-lg font-bold text-[#17161E]">Paid Community Membership</h2>
						<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
							Join a membership tier to unlock rooms, discussions, live chat, and member resources.
						</p>
						<button
							type="button"
							disabled={actionBusy}
							on:click={handleJoin}
							class="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white"
						>
							Join Membership
						</button>
					</div>
				{:else}
					<CommunityWorkspace
						contextType="COMMUNITY"
						contextId={community._id}
						{initialRoomId}
						mode={isStaff ? 'organizer' : 'participant'}
						{themeColor}
						authRedirectUrl={`/auth?redirect=${encodeURIComponent($page.url.pathname)}`}
						hideHeaderBanner={true}
						onRequirePayment={() => (showPayModal = true)}
					/>
				{/if}
			</div>
		{/if}
	</main>
</div>

{#if community}
	<CommunityAccessGateModal
		open={showPayModal}
		{community}
		onClose={() => (showPayModal = false)}
		onAuthRequired={() => goto(`/auth?redirect=${encodeURIComponent($page.url.pathname)}`)}
	/>
{/if}
