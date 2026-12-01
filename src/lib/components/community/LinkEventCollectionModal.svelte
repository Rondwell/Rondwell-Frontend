<script lang="ts">
	import {
		linkTargetToCommunity,
		type CommunityLink
	} from '$lib/services/community.services';
	import { getMyCollections, getMyEvents } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';

	interface Props {
		open: boolean;
		communityId: string;
		existingLinks?: CommunityLink[];
		onClose: () => void;
		onLinked?: (link: CommunityLink) => void;
	}

	let { open, communityId, existingLinks = [], onClose, onLinked }: Props = $props();

	let tab = $state<'EVENT' | 'COLLECTION'>('EVENT');
	let loading = $state(false);
	let events = $state<any[]>([]);
	let collections = $state<any[]>([]);
	let search = $state('');
	let linkingId = $state('');

	$effect(() => {
		if (open) {
			loadTargets();
		}
	});

	async function loadTargets() {
		loading = true;
		try {
			const [ev, col] = await Promise.all([
				getMyEvents().catch(() => []),
				getMyCollections().catch(() => [])
			]);
			events = ev ?? [];
			collections = col ?? [];
		} finally {
			loading = false;
		}
	}

	const linkedSet = $derived(
		new Set(existingLinks.map((l) => `${l.targetType}:${l.targetId}`))
	);

	const filteredItems = $derived.by(() => {
		const q = search.trim().toLowerCase();
		const list = tab === 'EVENT' ? events : collections;
		return list.filter((item) => {
			const label = String(item.title || item.name || '').toLowerCase();
			return !q || label.includes(q);
		});
	});

	async function handleLink(targetId: string) {
		if (!communityId || linkingId) return;
		linkingId = targetId;
		try {
			const link = await linkTargetToCommunity(communityId, {
				targetType: tab,
				targetId
			});
			toast.success(`${tab === 'EVENT' ? 'Event' : 'Collection'} linked to community`);
			onLinked?.(link);
		} catch (e: any) {
			toast.error(e?.message || 'Could not link target');
		} finally {
			linkingId = '';
		}
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
		<div class="w-full max-w-lg overflow-hidden rounded-3xl border border-black/10 bg-white shadow-2xl">
			<div class="flex items-center justify-between border-b border-black/8 px-6 py-4">
				<div>
					<h2 class="text-base font-bold text-[#17161E]">Link Event or Collection</h2>
					<p class="text-xs text-[#6B6878]">
						Showcase events and collections inside your community and link back here.
					</p>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="rounded-full p-1.5 text-[#6B6878] hover:bg-black/5"
					aria-label="Close modal"
				>
					<Icon icon="mdi:close" width="20" />
				</button>
			</div>

			<div class="space-y-4 p-6">
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => (tab = 'EVENT')}
						class="flex-1 rounded-xl py-2 text-xs font-semibold transition {tab === 'EVENT'
							? 'bg-[#17161E] text-white'
							: 'bg-[#F4F5F6] text-[#5F5C6D] hover:bg-black/8'}"
					>
						Events ({events.length})
					</button>
					<button
						type="button"
						onclick={() => (tab = 'COLLECTION')}
						class="flex-1 rounded-xl py-2 text-xs font-semibold transition {tab === 'COLLECTION'
							? 'bg-[#17161E] text-white'
							: 'bg-[#F4F5F6] text-[#5F5C6D] hover:bg-black/8'}"
					>
						Collections ({collections.length})
					</button>
				</div>

				<div class="relative">
					<Icon icon="mdi:magnify" width="16" class="absolute top-1/2 left-3.5 -translate-y-1/2 text-[#9A99A4]" />
					<input
						type="text"
						bind:value={search}
						placeholder={`Search your ${tab === 'EVENT' ? 'events' : 'collections'}...`}
						class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] py-2.5 pr-4 pl-10 text-xs text-[#17161E] outline-none focus:border-[#513BE2]"
					/>
				</div>

				<div class="max-h-72 space-y-2 overflow-y-auto pr-1">
					{#if loading}
						{#each [1, 2, 3] as _}
							<div class="h-14 animate-pulse rounded-xl bg-[#F4F5F6]"></div>
						{/each}
					{:else if filteredItems.length === 0}
						<div class="rounded-2xl border border-dashed border-black/12 p-8 text-center text-xs text-[#6B6878]">
							No {tab === 'EVENT' ? 'events' : 'collections'} found matching your query.
						</div>
					{:else}
						{#each filteredItems as item (item._id)}
							{@const alreadyLinked = linkedSet.has(`${tab}:${item._id}`)}
							<div class="flex items-center justify-between gap-3 rounded-2xl border border-black/8 bg-[#FAFAFC] p-3">
								<div class="flex min-w-0 items-center gap-3">
									<div class="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-[#513BE2]/10">
										{#if item.displayPictureUrl || item.coverPictureUrl || item.profilePictureUrl || item.coverBannerUrl}
											<img
												src={item.displayPictureUrl || item.coverPictureUrl || item.profilePictureUrl || item.coverBannerUrl}
												alt={item.title || item.name}
												class="h-full w-full object-cover"
											/>
										{:else}
											<div class="flex h-full w-full items-center justify-center text-[#513BE2]">
												<Icon icon={tab === 'EVENT' ? 'mdi:calendar' : 'mdi:folder-multiple-outline'} width="18" />
											</div>
										{/if}
									</div>
									<div class="min-w-0">
										<p class="truncate text-xs font-bold text-[#17161E]">
											{item.title || item.name}
										</p>
										<p class="truncate text-[11px] text-[#6B6878]">
											{item.eventStatus || item.visibility || tab}
										</p>
									</div>
								</div>

								{#if alreadyLinked}
									<span class="shrink-0 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-semibold text-emerald-700">
										Linked
									</span>
								{:else}
									<button
										type="button"
										disabled={linkingId === item._id}
										onclick={() => handleLink(item._id)}
										class="shrink-0 rounded-xl bg-[#513BE2] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
									>
										{linkingId === item._id ? 'Linking...' : 'Link'}
									</button>
								{/if}
							</div>
						{/each}
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}
