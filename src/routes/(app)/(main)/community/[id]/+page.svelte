<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { CommunityAccessGateModal, CommunityWorkspace } from '$lib/components/community';
	import {
		followStandaloneCommunity,
		joinStandaloneCommunity,
		leaveStandaloneCommunity,
		listCommunityLinks,
		unfollowStandaloneCommunity,
		type CommunityLink,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { resolveTheme } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';

	const communityStore = getContext<
		Writable<{
			community: StandaloneCommunity | null;
			viewerRole: string;
			viewerFollowing: boolean;
			requiresPayment: boolean;
			reload: () => Promise<void>;
		}>
	>('standaloneCommunity');

	let actionBusy = false;
	let copiedPublic = false;
	let links: CommunityLink[] = [];
	let loadedLinksFor = '';
	let showPayModal = false;

	$: community = $communityStore.community;
	$: if (community?._id && community._id !== loadedLinksFor) {
		loadedLinksFor = community._id;
		listCommunityLinks(community._id).then((res) => (links = res)).catch(() => {});
	}
	$: viewerRole = $communityStore.viewerRole;
	$: viewerFollowing = $communityStore.viewerFollowing;
	$: requiresPayment = $communityStore.requiresPayment;
	$: isStaff = viewerRole === 'OWNER' || viewerRole === 'ADMIN' || viewerRole === 'MODERATOR';
	$: isMember = viewerRole !== 'NONE' && Boolean(community?.viewerMemberStatus === 'ACTIVE' || isStaff);
	$: isPending = community?.viewerMemberStatus === 'PENDING';
	$: themeColor = resolveTheme(community?.themeColor);
	$: initialRoomId = $page.url.searchParams.get('room') ?? undefined;
	$: publicUrl =
		typeof window !== 'undefined' && community
			? `${window.location.origin}/communities/${community.slug || community._id}`
			: '';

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
		if (!community || actionBusy) return;
		if (community.visibility === 'PAID' || requiresPayment) {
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

	async function handleLeave() {
		if (!community || actionBusy) return;
		actionBusy = true;
		try {
			await leaveStandaloneCommunity(community._id);
			toast.success(`Left ${community.name}`);
			await $communityStore.reload();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to leave community');
		} finally {
			actionBusy = false;
		}
	}

	async function copyPublicLink() {
		if (!publicUrl) return;
		try {
			await navigator.clipboard.writeText(publicUrl);
			copiedPublic = true;
			toast.success('Public community link copied');
			setTimeout(() => (copiedPublic = false), 2000);
		} catch {
			toast.error('Unable to copy link');
		}
	}
</script>

{#if community}
	<div class="mx-auto w-full min-w-0 max-w-6xl space-y-5 pb-8">
		<!-- Top bar breadcrumb & quick links -->
		<div class="flex flex-wrap items-center justify-between gap-2.5">
			<a
				href="/community"
				class="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#6B6878] transition hover:text-[#17161E]"
			>
				<Icon icon="mdi:arrow-left" width="15" />
				Community Hub
			</a>

			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					on:click={copyPublicLink}
					class="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
				>
					<Icon icon={copiedPublic ? 'mdi:check' : 'mdi:share-variant-outline'} width="14" />
					{copiedPublic ? 'Copied' : 'Copy Link'}
				</button>
				<a
					href={`/communities/${community.slug || community._id}`}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#513BE2]/20 bg-[#513BE2]/10 px-3 py-1.5 text-xs font-semibold text-[#513BE2] transition hover:bg-[#513BE2]/15"
				>
					<Icon icon="mdi:open-in-new" width="14" />
					Public Page
				</a>
			</div>
		</div>

		<!-- Hero Card -->
		<div class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_6px_28px_rgba(17,15,28,0.06)] sm:rounded-3xl">
			<div class="relative h-36 w-full bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6] sm:h-44">
				{#if community.coverImageUrl}
					<img src={community.coverImageUrl} alt={community.name} class="h-full w-full object-cover" />
				{/if}
				<div class="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent"></div>
				<div class="absolute top-3 right-3 flex items-center gap-2 sm:right-4">
					{#if community.visibility === 'PAID'}
						<span class="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-[#17161E] shadow-xs">
							<Icon icon="mdi:crown" width="14" /> Paid Membership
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
							{#if isMember}
								<button
									type="button"
									disabled={actionBusy}
									on:click={handleLeave}
									class="min-h-[40px] whitespace-nowrap rounded-xl border border-black/10 bg-[#F4F5F6] px-3.5 py-2 text-xs font-semibold text-[#4B4958] transition hover:bg-red-50 hover:text-red-600"
								>
									Leave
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
									{community.joinPolicy === 'APPROVAL' ? 'Request to Join' : 'Join Community'}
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
							<strong class="text-[#17161E]">{community.stats?.roomCount ?? 0}</strong> rooms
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
		{#if links.length > 0 || isStaff}
			<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-xs sm:rounded-3xl sm:p-5">
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
					<h2 class="text-sm font-bold text-[#17161E]">
						Linked Events &amp; Collections ({links.length})
					</h2>
					{#if isStaff}
						<a
							href={`/community/${community._id}/linked`}
							class="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-[#513BE2] hover:underline"
						>
							Manage Links
							<Icon icon="mdi:arrow-right" width="14" />
						</a>
					{/if}
				</div>
				{#if links.length > 0}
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
		{#if requiresPayment && !isStaff}
			<div class="rounded-2xl border border-amber-300/60 bg-gradient-to-br from-amber-50 to-white p-6 text-center shadow-sm sm:rounded-3xl sm:p-8">
				<div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-700">
					<Icon icon="mdi:crown-outline" width="26" />
				</div>
				<h2 class="text-lg font-bold text-[#17161E]">Paid Membership Required</h2>
				<p class="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6B6878]">
					This community requires an active membership tier to view member rooms, announcements, and discussions.
				</p>
				<button
					type="button"
					on:click={() => (showPayModal = true)}
					class="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white transition hover:opacity-90"
				>
					<Icon icon="mdi:lock-open-outline" width="15" />
					Choose Membership Tier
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
		onClose={() => (showPayModal = false)}
		onAuthRequired={() => goto(`/auth?redirect=${encodeURIComponent($page.url.pathname)}`)}
	/>
{/if}
