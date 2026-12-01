<script lang="ts">
	import { ConfirmModal, LinkEventCollectionModal } from '$lib/components/community';
	import {
		listCommunityLinks,
		unlinkTargetFromCommunity,
		type CommunityLink,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';

	const communityStore = getContext<
		Writable<{
			community: StandaloneCommunity | null;
			viewerRole: string;
			reload: () => Promise<void>;
		}>
	>('standaloneCommunity');

	let links: CommunityLink[] = [];
	let loading = true;
	let showLinkModal = false;
	let unlinkTarget: CommunityLink | null = null;

	$: community = $communityStore.community;
	$: viewerRole = $communityStore.viewerRole;
	$: isAdmin = viewerRole === 'OWNER' || viewerRole === 'ADMIN';

	async function loadLinks() {
		if (!community?._id) return;
		loading = true;
		try {
			links = await listCommunityLinks(community._id);
		} finally {
			loading = false;
		}
	}

	onMount(loadLinks);

	async function handleConfirmUnlink() {
		if (!community || !unlinkTarget) return;
		const target = unlinkTarget;
		unlinkTarget = null;
		try {
			await unlinkTargetFromCommunity(community._id, target._id);
			toast.success(`Unlinked "${target.title}"`);
			links = links.filter((l) => l._id !== target._id);
		} catch (e: any) {
			toast.error(e?.message || 'Failed to unlink target');
		}
	}
</script>

{#if community}
	<div class="mx-auto w-full max-w-5xl space-y-6 pb-10">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<h1 class="text-xl font-bold text-[#17161E] sm:text-2xl">Linked Events &amp; Collections</h1>
				<p class="text-xs text-[#6B6878]">
					Connect your Rondwell events and event collections directly into {community.name}.
				</p>
			</div>

			<div class="flex items-center gap-2">
				<a
					href={`/community/${community._id}`}
					class="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#17161E] hover:bg-black/5"
				>
					<Icon icon="mdi:arrow-left" width="15" />
					Workspace
				</a>
				{#if isAdmin}
					<button
						type="button"
						on:click={() => (showLinkModal = true)}
						class="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95"
					>
						<Icon icon="mdi:link-plus" width="16" />
						Link Event / Collection
					</button>
				{/if}
			</div>
		</div>

		{#if loading}
			<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each [1, 2, 3] as _}
					<div class="h-44 animate-pulse rounded-2xl bg-white/80"></div>
				{/each}
			</div>
		{:else if links.length === 0}
			<div class="rounded-3xl border border-black/8 bg-white/95 p-12 text-center shadow-sm">
				<div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#513BE2]/10 text-[#513BE2]">
					<Icon icon="mdi:calendar-multiple" width="24" />
				</div>
				<h2 class="text-base font-bold text-[#17161E]">No events or collections linked yet</h2>
				<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
					Link events or multi-event collections you organize so members discover your full calendar right from this community.
				</p>
				{#if isAdmin}
					<button
						type="button"
						on:click={() => (showLinkModal = true)}
						class="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white"
					>
						<Icon icon="mdi:link-plus" width="16" />
						Link Your First Event
					</button>
				{/if}
			</div>
		{:else}
			<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each links as link (link._id)}
					{@const href = link.targetType === 'EVENT' ? `/event-page/${link.targetId}` : `/c/${link.slug || link.targetId}`}
					<div class="flex flex-col justify-between overflow-hidden rounded-2xl border border-black/8 bg-white/95 shadow-xs transition hover:shadow-md">
						<a {href} class="block">
							<div class="relative h-32 w-full bg-gradient-to-br from-[#513BE2]/20 to-[#DB3EC6]/20">
								{#if link.bannerUrl}
									<img src={link.bannerUrl} alt={link.title} class="h-full w-full object-cover" />
								{/if}
								<span class="absolute top-2.5 right-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-bold text-[#17161E] shadow-2xs">
									{link.targetType === 'EVENT' ? 'Event' : 'Collection'}
								</span>
							</div>
							<div class="p-4">
								<h3 class="line-clamp-2 text-sm font-bold text-[#17161E]">{link.title}</h3>
								{#if link.startDateTime}
									<p class="mt-1 text-[11px] text-[#6B6878]">
										{new Date(link.startDateTime).toLocaleDateString(undefined, {
											month: 'short',
											day: 'numeric',
											year: 'numeric'
										})}
									</p>
								{/if}
							</div>
						</a>
						<div class="flex items-center justify-between border-t border-black/6 px-4 py-2.5">
							<a {href} class="text-xs font-semibold text-[#513BE2] hover:underline">
								Open Page →
							</a>
							{#if isAdmin}
								<button
									type="button"
									on:click={() => (unlinkTarget = link)}
									class="text-xs font-semibold text-red-500 hover:text-red-700"
								>
									Unlink
								</button>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<LinkEventCollectionModal
		open={showLinkModal}
		communityId={community._id}
		existingLinks={links}
		onClose={() => (showLinkModal = false)}
		onLinked={(newLink) => {
			if (!links.some((l) => l._id === newLink._id)) {
				links = [newLink, ...links];
			}
		}}
	/>

	<ConfirmModal
		open={Boolean(unlinkTarget)}
		title="Unlink from community?"
		message={`Remove "${unlinkTarget?.title}" from ${community.name}?`}
		confirmLabel="Unlink"
		danger={true}
		onConfirm={handleConfirmUnlink}
		onCancel={() => (unlinkTarget = null)}
	/>
{/if}
