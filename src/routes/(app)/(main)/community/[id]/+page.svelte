<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { CommunityAccessGateModal, CommunityWorkspace, ConfirmModal } from '$lib/components/community';
	import {
		followStandaloneCommunity,
		joinStandaloneCommunity,
		leaveStandaloneCommunity,
		listCommunityLinks,
		listCommunityTiers,
		unfollowStandaloneCommunity,
		type CommunityLink,
		type CommunityTier,
		type StandaloneCommunity,
		type StandaloneCommunityMember
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { resolveTheme } from '$lib/utils/colors';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';

	const communityStore = getContext<
		Writable<{
			community: StandaloneCommunity | null;
			viewerMembership: StandaloneCommunityMember | null;
			viewerRole: string;
			viewerFollowing: boolean;
			requiresPayment: boolean;
			activatingMembership: boolean;
			settlementPending: boolean;
			reload: () => Promise<void>;
		}>
	>('standaloneCommunity');

	let actionBusy = false;
	let showLeaveConfirm = false;
	let links: CommunityLink[] = [];
	let tiers: CommunityTier[] = [];
	let tiersLoaded = false;
	// A failed request is shown as such, never as "nothing linked" / "no plan yet".
	let linksFailed = false;
	let tiersFailed = false;
	let loadedMetaFor = '';
	let showPayModal = false;

	function loadLinks(communityId: string) {
		return listCommunityLinks(communityId)
			.then((res) => {
				links = res;
				linksFailed = false;
			})
			.catch((e) => {
				reportNonFatal('community-studio:links', e, { communityId });
				links = [];
				linksFailed = true;
			});
	}

	function loadTiers(communityId: string) {
		return listCommunityTiers(communityId)
			.then((res) => {
				tiers = res ?? [];
				tiersFailed = false;
			})
			.catch((e) => {
				reportNonFatal('community-studio:tiers', e, { communityId });
				tiers = [];
				tiersFailed = true;
			})
			.finally(() => {
				tiersLoaded = true;
			});
	}

	function retryLinks() {
		if (community) return loadLinks(community._id);
	}

	function retryTiers() {
		if (community) return loadTiers(community._id);
	}

	$: community = $communityStore.community;
	$: if (community?._id && community._id !== loadedMetaFor) {
		loadedMetaFor = community._id;
		tiersLoaded = false;
		void loadLinks(community._id);
		if (community.visibility === 'PAID') {
			void loadTiers(community._id);
		} else {
			tiersLoaded = true;
		}
	}
	$: activeTiers = tiers.filter((t) => t.isActive !== false);
	$: viewerMembership = $communityStore.viewerMembership;
	$: viewerRole = $communityStore.viewerRole;
	$: viewerFollowing = $communityStore.viewerFollowing;
	$: requiresPayment = $communityStore.requiresPayment;
	$: activatingMembership = $communityStore.activatingMembership;
	$: settlementPending = $communityStore.settlementPending;
	$: memberStatus = viewerMembership?.status ?? community?.viewerMemberStatus ?? null;
	$: isStaff = viewerRole === 'OWNER' || viewerRole === 'ADMIN' || viewerRole === 'MODERATOR';
	$: isMember = isStaff || (!requiresPayment && (memberStatus === 'ACTIVE' || viewerRole !== 'NONE'));
	$: isPending = !isMember && memberStatus === 'PENDING';
	$: themeColor = resolveTheme(community?.themeColor);
	$: initialRoomId = $page.url.searchParams.get('room') ?? undefined;

	async function handleFollowToggle() {
		if (!community || actionBusy) return;
		actionBusy = true;
		try {
			if (viewerFollowing) {
				await unfollowStandaloneCommunity(community._id);
				toast.success(`Unfollowed ${community.name}`);
			} else {
				await followStandaloneCommunity(community._id);
				toast.success(`Following ${community.name}`);
			}
			await $communityStore.reload();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to update follow status');
		} finally {
			actionBusy = false;
		}
	}

	async function handleJoin() {
		if (!community || actionBusy || isMember || activatingMembership) return;
		if (requiresPayment || (community.visibility === 'PAID' && !isMember)) {
			showPayModal = true;
			return;
		}
		actionBusy = true;
		try {
			const res = await joinStandaloneCommunity(community._id);
			if (res?.requiresPayment) {
				showPayModal = true;
			} else if (res?.member?.status === 'PENDING') {
				toast.success('Membership request sent for approval.');
			} else {
				toast.success(`Joined ${community.name}!`);
			}
			await $communityStore.reload();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to join community');
		} finally {
			actionBusy = false;
		}
	}

	async function confirmLeaveCommunity() {
		if (!community || actionBusy) return;
		actionBusy = true;
		try {
			await leaveStandaloneCommunity(community._id);
			showLeaveConfirm = false;
			toast.success(`Left ${community.name}`);
			await $communityStore.reload();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to leave community');
		} finally {
			actionBusy = false;
		}
	}
</script>

{#if community}
	<div class="mx-auto w-full min-w-0 max-w-6xl space-y-5 pb-8">
		<!-- Owner Setup Incomplete Alert for Paid Community with 0 active NGN tiers -->
		{#if isStaff && community.visibility === 'PAID' && tiersLoaded && tiersFailed}
			<InlineRetry message="Couldn't check this community's membership plans." onRetry={retryTiers} />
		{:else if isStaff && community.visibility === 'PAID' && tiersLoaded && activeTiers.length === 0}
			<div class="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300/75 bg-gradient-to-r from-amber-50 to-orange-50/70 p-4 shadow-2xs sm:flex-row sm:items-center">
				<div class="flex min-w-0 items-start gap-3">
					<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/25 text-amber-800">
						<Icon icon="mdi:alert-circle-outline" width="22" />
					</div>
					<div class="min-w-0">
						<p class="text-xs font-bold text-amber-950 sm:text-sm">
							Action Needed: Publish an NGN Membership Plan
						</p>
						<p class="mt-0.5 text-xs text-amber-800/90">
							Visitors can't join or unlock spaces on your storefront yet because no active NGN membership plan exists.
						</p>
					</div>
				</div>
				<a
					href={`/community/${community._id}/settings?section=tiers`}
					class="inline-flex min-h-[40px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 sm:w-auto"
				>
					<Icon icon="mdi:crown-outline" width="15" />
					Add NGN Plan Now →
				</a>
			</div>
		{/if}

		<!-- Hero Card -->
		<div class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_6px_28px_rgba(17,15,28,0.06)] sm:rounded-3xl">
			<div class="relative h-32 w-full bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6] sm:h-40">
				{#if community.coverImageUrl}
					<img src={community.coverImageUrl} alt={community.name} class="h-full w-full object-cover" />
				{:else}
					<div
						class="pointer-events-none absolute inset-0 opacity-25"
						style="background-image: radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px); background-size: 16px 16px;"
					></div>
				{/if}
				<div class="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent"></div>
				<div class="absolute top-3 right-3 flex items-center gap-2 sm:right-4">
					{#if community.visibility === 'PAID'}
						<span class="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-[#17161E] shadow-xs">
							<Icon icon="mdi:crown" width="14" /> Paid · ₦
						</span>
					{:else if community.visibility === 'PRIVATE'}
						<span class="inline-flex items-center gap-1 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
							<Icon icon="mdi:lock-outline" width="14" /> Private
						</span>
					{:else}
						<span class="rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#17161E] shadow-xs">
							{community.category || 'Public Community'}
						</span>
					{/if}
				</div>
			</div>

			<div class="px-4 pt-3 pb-5 sm:px-7 sm:pt-4 sm:pb-6">
				<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
						<div class="relative z-10 -mt-11 flex h-[72px] w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg sm:-mt-12 sm:h-20 sm:w-20">
							{#if community.avatarUrl}
								<img src={community.avatarUrl} alt={community.name} class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-2xl font-bold text-white">
									{community.name.charAt(0).toUpperCase()}
								</div>
							{/if}
						</div>

						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-2">
								<h1 class="text-xl font-bold text-[#17161E] sm:text-2xl">{community.name}</h1>
								{#if viewerRole && viewerRole !== 'NONE'}
									<span class="rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#513BE2]">
										{viewerRole}
									</span>
								{/if}
							</div>
							{#if community.description}
								<p class="mt-1 max-w-2xl text-xs leading-relaxed text-[#5F5C6D] sm:text-sm">
									{community.description}
								</p>
							{/if}
						</div>
					</div>

					<!-- Actions -->
					<div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
						<button
							type="button"
							disabled={actionBusy}
							on:click={handleFollowToggle}
							class="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition {viewerFollowing
								? 'border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
								: 'border-black/10 bg-white text-[#17161E] hover:bg-black/5'}"
						>
							<Icon icon={viewerFollowing ? 'mdi:bell-check' : 'mdi:bell-plus-outline'} width="15" />
							{viewerFollowing ? 'Following' : 'Follow'}
						</button>

						{#if viewerRole !== 'OWNER'}
							{#if activatingMembership}
								<span class="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#513BE2]/25 bg-[#513BE2]/10 px-3.5 py-2 text-xs font-semibold text-[#513BE2]">
									<Icon icon="mdi:loading" width="15" class="animate-spin" />
									Activating...
								</span>
							{:else if isMember}
								<button
									type="button"
									disabled={actionBusy}
									on:click={() => (showLeaveConfirm = true)}
									class="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
									title="Active member — tap to manage membership"
								>
									<Icon icon="mdi:check-circle" width="15" />
									Joined
								</button>
							{:else if isPending}
								<span class="flex min-h-[40px] items-center justify-center rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-800">
									Approval Pending
								</span>
							{:else}
								<button
									type="button"
									disabled={actionBusy}
									on:click={handleJoin}
									class="min-h-[40px] whitespace-nowrap rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
								>
									{requiresPayment
										? 'Unlock Paid Access'
										: community.joinPolicy === 'APPROVAL'
											? 'Request to Join'
											: 'Join Community'}
								</button>
							{/if}
						{/if}

						{#if isStaff}
							<a
								href={`/community/${community._id}/members`}
								class="col-span-2 inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#17161E] px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90 sm:col-span-1"
							>
								<Icon icon="mdi:account-plus-outline" width="15" />
								Invite &amp; Members
							</a>
						{/if}
					</div>
				</div>

				<!-- Hashtags & Stats -->
				<div class="mt-4 flex flex-col gap-3 border-t border-black/6 pt-4 sm:flex-row sm:items-center sm:justify-between">
					{#if (community.hashtags ?? []).length > 0}
						<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
							{#each community.hashtags ?? [] as tag}
								<span class="shrink-0 rounded-lg bg-[#513BE2]/8 px-2.5 py-1 text-[11px] font-semibold text-[#513BE2]">
									#{tag}
								</span>
							{/each}
						</div>
					{/if}

					<div class="grid grid-cols-2 gap-2 text-xs font-medium text-[#6B6878] sm:flex sm:flex-wrap sm:items-center sm:gap-4">
						<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
							<Icon icon="mdi:account-group-outline" width="15" class="text-[#513BE2]" />
							<strong class="text-[#17161E]">{community.stats?.memberCount ?? 0}</strong> members
						</span>
						<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
							<Icon icon="mdi:heart-outline" width="15" class="text-[#DB3EC6]" />
							<strong class="text-[#17161E]">{community.stats?.followerCount ?? 0}</strong> followers
						</span>
						<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
							<Icon icon="mdi:forum-outline" width="15" class="text-[#513BE2]" />
							<strong class="text-[#17161E]">{community.stats?.roomCount ?? 0}</strong> spaces
						</span>
						<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
							<Icon icon="mdi:message-text-outline" width="15" class="text-[#6B6878]" />
							<strong class="text-[#17161E]">{community.stats?.postCount ?? 0}</strong> posts
						</span>
					</div>
				</div>
			</div>
		</div>

		<!-- Linked Events & Collections Strip -->
		{#if links.length > 0 || isStaff || linksFailed}
			<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-xs sm:rounded-3xl sm:p-5">
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
					<h2 class="text-sm font-bold text-[#17161E]">
						Linked Events &amp; Collections{linksFailed ? '' : ` (${links.length})`}
					</h2>
					{#if isStaff}
						<a
							href={`/community/${community._id}/linked`}
							class="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-[#513BE2] hover:underline"
						>
							{links.length === 0 && !linksFailed ? '+ Connect Events' : 'Manage Links'}
							<Icon icon="mdi:arrow-right" width="14" />
						</a>
					{/if}
				</div>
				{#if linksFailed}
					<InlineRetry message="Linked events and collections couldn't be loaded." onRetry={retryLinks} />
				{:else if links.length > 0}
					<div class="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
						{#each links.slice(0, 6) as link (link._id)}
							{@const href = link.targetType === 'EVENT' ? `/event-page/${link.targetId}` : `/c/${link.slug || link.targetId}`}
							<a
								{href}
								class="flex w-[240px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-black/8 bg-[#FAFAFC] p-3 transition hover:border-[#513BE2]/30 hover:bg-white sm:w-auto"
							>
								<div class="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#513BE2]/10">
									{#if link.bannerUrl}
										<img src={link.bannerUrl} alt={link.title} class="h-full w-full object-cover" />
									{:else}
										<div class="flex h-full w-full items-center justify-center text-[#513BE2]">
											<Icon icon={link.targetType === 'EVENT' ? 'mdi:calendar' : 'mdi:folder-multiple-outline'} width="18" />
										</div>
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<span class="text-[10px] font-bold uppercase tracking-wide text-[#513BE2]">
										{link.targetType}
									</span>
									<p class="truncate text-xs font-bold text-[#17161E]">{link.title}</p>
								</div>
							</a>
						{/each}
					</div>
				{:else}
					<p class="text-xs text-[#6B6878]">
						No events or collections linked yet. Connect events or collections to cross-promote them here.
					</p>
				{/if}
			</div>
		{/if}

		<!-- Community Workspace -->
		{#if activatingMembership}
			<div class="rounded-2xl border border-[#513BE2]/20 bg-white p-8 text-center shadow-sm sm:rounded-3xl">
				<Icon icon="mdi:loading" width="30" class="mx-auto mb-3 animate-spin text-[#513BE2]" />
				<h2 class="text-base font-bold text-[#17161E] sm:text-lg">Confirming Your Membership...</h2>
				<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
					Payment received! Unlocking your access to {community.name} spaces.
				</p>
			</div>
		{:else if requiresPayment && !isStaff}
			{#if settlementPending}
				<InlineRetry
					message="Payment received — confirming your membership."
					detail="Spaces unlock as soon as the payment is confirmed."
					retryLabel="Check again"
					onRetry={() => $communityStore.reload()}
				/>
			{/if}
			<div class="rounded-2xl border border-amber-300/60 bg-gradient-to-br from-amber-50 to-white p-6 text-center shadow-sm sm:rounded-3xl sm:p-8">
				<div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-700">
					<Icon icon="mdi:crown-outline" width="26" />
				</div>
				<h2 class="text-lg font-bold text-[#17161E]">Paid Membership Required</h2>
				<p class="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6B6878]">
					This community requires an active NGN membership plan to view member spaces, announcements, and discussions.
				</p>
				<button
					type="button"
					on:click={() => (showPayModal = true)}
					class="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white transition hover:opacity-90"
				>
					<Icon icon="mdi:lock-open-outline" width="15" />
					Choose NGN Membership Plan
				</button>
			</div>
		{:else}
			<CommunityWorkspace
				contextType="COMMUNITY"
				contextId={community._id}
				{initialRoomId}
				mode={isStaff ? 'organizer' : 'participant'}
				{themeColor}
				hideHeaderBanner={true}
				onRequirePayment={() => (showPayModal = true)}
			/>
		{/if}
	</div>

	<CommunityAccessGateModal
		open={showPayModal}
		{community}
		{isStaff}
		{viewerFollowing}
		onFollow={handleFollowToggle}
		onAlreadyMember={() => $communityStore.reload()}
		onClose={() => (showPayModal = false)}
		onAuthRequired={() => goto(`/auth?redirect=${encodeURIComponent($page.url.pathname)}`)}
	/>

	<ConfirmModal
		open={showLeaveConfirm}
		title={`Leave ${community.name}?`}
		message={community.visibility === 'PAID'
			? 'Leaving this community will end your current membership access. You may need to subscribe again to regain entry.'
			: `Are you sure you want to leave ${community.name}?`}
		confirmLabel="Leave Community"
		danger={true}
		busy={actionBusy}
		{themeColor}
		onConfirm={confirmLeaveCommunity}
		onCancel={() => (showLeaveConfirm = false)}
	/>
{/if}
