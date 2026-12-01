<script lang="ts">
	import type { StandaloneCommunity } from '$lib/services/community.services';
	import Icon from '@iconify/svelte';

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
</script>

<div
	class="group flex min-w-0 flex-col justify-between overflow-hidden rounded-[22px] border border-black/8 bg-white/90 shadow-[0_2px_12px_rgba(17,15,28,0.04)] backdrop-blur-md transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(81,59,226,0.1)]"
>
	<div>
		<!-- Cover -->
		<a href={showManage ? manageHref : publicHref} class="relative block h-28 w-full overflow-hidden bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6]">
			{#if community.coverImageUrl}
				<img src={community.coverImageUrl} alt={community.name} class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
			{/if}
			<div class="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent"></div>
			<div class="absolute top-2.5 right-2.5 flex items-center gap-1.5">
				{#if community.visibility === 'PAID'}
					<span class="inline-flex items-center gap-1 rounded-full bg-amber-400/95 px-2.5 py-0.5 text-[10px] font-bold text-[#17161E] shadow-sm">
						<Icon icon="mdi:crown" width="12" /> Paid
					</span>
				{:else if community.visibility === 'PRIVATE'}
					<span class="inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
						<Icon icon="mdi:lock-outline" width="11" /> Private
					</span>
				{:else}
					<span class="rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-semibold text-[#17161E]">
						{community.category || 'Community'}
					</span>
				{/if}
			</div>
		</a>

		<!-- Avatar & Title -->
		<div class="relative px-4 pt-8 pb-3">
			<div class="absolute -top-7 left-4 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-white shadow-md">
				{#if community.avatarUrl}
					<img src={community.avatarUrl} alt={community.name} class="h-full w-full object-cover" />
				{:else}
					<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-lg font-bold text-white">
						{community.name.charAt(0).toUpperCase()}
					</div>
				{/if}
			</div>

			<div class="flex items-start justify-between gap-2">
				<a href={showManage ? manageHref : publicHref} class="min-w-0 flex-1">
					<h3 class="truncate text-base font-bold text-[#17161E] group-hover:text-[#513BE2]">
						{community.name}
					</h3>
				</a>
				{#if community.viewerRole && community.viewerRole !== 'NONE'}
					<span class="shrink-0 rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">
						{community.viewerRole}
					</span>
				{/if}
			</div>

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
	<div class="border-t border-black/6 px-4 py-3">
		<div class="mb-2.5 flex items-center gap-3 text-[11px] font-medium text-[#6B6878]">
			<span class="inline-flex items-center gap-1">
				<Icon icon="solar:users-group-rounded-linear" width="14" class="text-[#513BE2]" />
				{community.stats?.memberCount ?? 1} members
			</span>
			<span class="inline-flex items-center gap-1">
				<Icon icon="mdi:heart-outline" width="13" class="text-[#DB3EC6]" />
				{community.stats?.followerCount ?? 0} followers
			</span>
			<span class="inline-flex items-center gap-1">
				<Icon icon="solar:chat-square-like-linear" width="13" />
				{community.stats?.postCount ?? 0}
			</span>
		</div>

		<div class="flex items-center gap-2">
			<a
				href={showManage ? manageHref : publicHref}
				class="flex min-h-[36px] flex-1 items-center justify-center whitespace-nowrap rounded-xl bg-[#17161E] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
			>
				{showManage ? 'Manage Workspace' : 'Open'}
			</a>
			{#if !showManage && onFollowToggle}
				<button
					type="button"
					onclick={() => onFollowToggle?.(community)}
					class="flex min-h-[36px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition {community.viewerFollowing
						? 'border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
						: 'border-black/10 bg-white text-[#17161E] hover:bg-black/5'}"
				>
					<Icon icon={community.viewerFollowing ? 'mdi:check' : 'mdi:plus'} width="14" />
					{community.viewerFollowing ? 'Following' : 'Follow'}
				</button>
			{/if}
			{#if !showManage && onJoin && community.viewerMemberStatus !== 'ACTIVE' && community.viewerMemberStatus !== 'PENDING'}
				<button
					type="button"
					onclick={() => onJoin?.(community)}
					class="flex min-h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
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
