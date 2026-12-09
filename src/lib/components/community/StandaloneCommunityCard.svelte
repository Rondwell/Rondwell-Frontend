<script lang="ts">
	import type { StandaloneCommunity } from '$lib/services/community.services';
	import { resolveTheme } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import CommunityFallbackBanner from './CommunityFallbackBanner.svelte';

	interface Props {
		community: StandaloneCommunity;
		showManage?: boolean;
		onFollowToggle?: (community: StandaloneCommunity) => void;
		onJoin?: (community: StandaloneCommunity) => void;
		onHashtagClick?: (tag: string) => void;
	}

	let {
		community,
		showManage = false,
		onFollowToggle,
		onJoin,
		onHashtagClick
	}: Props = $props();

	const publicHref = $derived(`/communities/${community.slug || community._id}`);
	const manageHref = $derived(`/community/${community._id}`);
	const targetHref = $derived(showManage ? manageHref : publicHref);
	const theme = $derived(resolveTheme(community.themeColor));
</script>

<div
	class="group flex min-w-0 flex-col justify-between overflow-hidden rounded-[22px] border border-black/[0.07] bg-white shadow-[0_3px_16px_rgba(17,15,28,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_32px_rgba(81,59,226,0.12)]"
>
	<div>
		<a href={targetHref} class="block overflow-hidden">
			<!-- Cover -->
			<div
				class="relative h-28 w-full overflow-hidden"
				style={`background: ${
					community.coverImageUrl
						? '#17161E'
						: theme.backdrop || 'linear-gradient(135deg, #513BE2 0%, #963DD4 52%, #DB3EC6 100%)'
				};`}
			>
				{#if community.coverImageUrl}
					<img
						src={community.coverImageUrl}
						alt={community.name}
						class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
					/>
				{:else}
					<CommunityFallbackBanner
						name={community.name}
						category={community.category || 'Community'}
						themeColor={community.themeColor || 'Default'}
						variant="card"
					/>
				{/if}
				<div class="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent"></div>
				<div class="absolute top-2.5 right-2.5 flex items-center gap-1.5">
					{#if community.visibility === 'PAID'}
						<span class="inline-flex items-center gap-1 rounded-full bg-amber-400/95 px-2.5 py-0.5 text-[10px] font-bold text-[#17161E] shadow-sm">
							<Icon icon="mdi:crown" width="12" /> Paid · ₦
						</span>
					{:else if community.visibility === 'PRIVATE'}
						<span class="inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
							<Icon icon="mdi:lock-outline" width="11" /> Private
						</span>
					{:else}
						<span class="rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#17161E] shadow-2xs">
							{community.category || 'Community'}
						</span>
					{/if}
				</div>
			</div>

			<!-- Avatar & Title -->
			<div class="relative px-4 pt-8 pb-1">
				<div
					class="absolute -top-7 left-4 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border-3 border-white bg-white shadow-md transition-transform group-hover:scale-[1.03]"
				>
					{#if community.avatarUrl}
						<img src={community.avatarUrl} alt={community.name} class="h-full w-full object-cover" />
					{:else}
						<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-lg font-bold text-white">
							{community.name.charAt(0).toUpperCase()}
						</div>
					{/if}
				</div>

				<div class="flex items-start justify-between gap-2">
					<h3 class="min-w-0 flex-1 truncate text-base font-bold text-[#17161E] transition-colors group-hover:text-[#513BE2]">
						{community.name}
					</h3>
					{#if community.viewerRole && community.viewerRole !== 'NONE'}
						<span class="shrink-0 rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">
							{community.viewerRole}
						</span>
					{/if}
				</div>
			</div>
		</a>

		<div class="px-4 pt-1 pb-3">

			{#if community.description}
				<p class="mt-1 line-clamp-2 text-xs leading-relaxed text-[#6B6878]">
					{community.description.replace(/<[^>]*>/g, '')}
				</p>
			{/if}

			{#if (community.hashtags?.length ?? 0) > 0}
				<div class="mt-2.5 flex flex-wrap gap-1">
					{#each (community.hashtags ?? []).slice(0, 4) as tag (tag)}
						<button
							type="button"
							onclick={() => onHashtagClick?.(tag)}
							class="rounded-full bg-[#F4F3FF] px-2 py-0.5 text-[10px] font-semibold text-[#513BE2] transition-colors hover:bg-[#E7E3FF]"
						>
							#{tag}
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Stats & Actions -->
	<div class="border-t border-black/6 bg-[#FAFAFC]/65 px-4 py-3">
		<div class="mb-2.5 flex items-center gap-3 text-[11px] font-medium text-[#6B6878]">
			<span class="inline-flex items-center gap-1">
				<Icon icon="solar:users-group-rounded-linear" width="14" class="text-[#513BE2]" />
				<strong class="text-[#17161E]">{community.stats?.memberCount ?? 1}</strong> members
			</span>
			<span class="inline-flex items-center gap-1">
				<Icon icon="mdi:heart-outline" width="13" class="text-[#DB3EC6]" />
				<strong class="text-[#17161E]">{community.stats?.followerCount ?? 0}</strong> followers
			</span>
			<span class="inline-flex items-center gap-1">
				<Icon icon="mdi:forum-outline" width="13" />
				<strong class="text-[#17161E]">{community.stats?.roomCount ?? 1}</strong> spaces
			</span>
		</div>

		<div class="flex items-center gap-2">
			<a
				href={targetHref}
				class="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#17161E] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
			>
				{showManage ? 'Manage Studio' : 'Open Community'}
			</a>
			{#if !showManage && onFollowToggle}
				<button
					type="button"
					onclick={() => onFollowToggle?.(community)}
					class="flex min-h-[38px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition {community.viewerFollowing
						? 'border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
						: 'border-black/10 bg-white text-[#17161E] hover:bg-black/5'}"
				>
					<Icon icon={community.viewerFollowing ? 'mdi:check' : 'mdi:plus'} width="14" />
					{community.viewerFollowing ? 'Following' : 'Follow'}
				</button>
			{/if}
			{#if !showManage && community.viewerMemberStatus === 'ACTIVE'}
				<span class="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700">
					<Icon icon="mdi:check-circle" width="14" />
					Joined
				</span>
			{:else if !showManage && onJoin && community.viewerMemberStatus !== 'ACTIVE' && community.viewerMemberStatus !== 'PENDING'}
				<button
					type="button"
					onclick={() => onJoin?.(community)}
					class="flex min-h-[38px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
				>
					{community.visibility === 'PAID' ? 'Unlock' : 'Join'}
				</button>
			{:else if community.viewerMemberStatus === 'PENDING'}
				<span class="rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700">
					Pending
				</span>
			{/if}
		</div>
	</div>
</div>
