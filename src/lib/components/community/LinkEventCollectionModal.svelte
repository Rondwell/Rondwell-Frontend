<script lang="ts">
	import {
		linkTargetToCommunity,
		type CommunityLink
	} from '$lib/services/community.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getMyCollections, getMyEvents } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import { portal } from '$lib/utils/portal';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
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
	// Per-list failure flags: a failed request must not read as "no events".
	let eventsFailed = $state(false);
	let collectionsFailed = $state(false);

	$effect(() => {
		if (open) {
			loadTargets();
		}
	});

	async function loadTargets() {
		loading = true;
		eventsFailed = false;
		collectionsFailed = false;
		try {
			const [ev, col] = await Promise.all([
				getMyEvents().catch((e) => {
					reportNonFatal('community-link:events', e, { communityId });
					eventsFailed = true;
					return [];
				}),
				getMyCollections().catch((e) => {
					reportNonFatal('community-link:collections', e, { communityId });
					collectionsFailed = true;
					return [];
				})
			]);
			events = Array.isArray(ev) ? ev : [];
			collections = Array.isArray(col) ? col : [];
		} finally {
			loading = false;
		}
	}

	const tabFailed = $derived(tab === 'EVENT' ? eventsFailed : collectionsFailed);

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
	<div
		use:portal
		use:modal={{ onClose }}
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="link-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close modal"
			onclick={onClose}
		></button>
		<div class="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] border border-black/10 bg-white shadow-2xl sm:rounded-[26px]">
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="flex items-center justify-between gap-3 border-b border-black/8 px-5 py-4 sm:px-6">
				<div class="min-w-0">
					<h2 id="link-modal-title" class="text-base font-bold text-[#17161E]">
						Link Event or Collection
					</h2>
					<p class="truncate text-xs text-[#6B6878]">
						Showcase events and collections inside your community and link back here.
					</p>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#6B6878] hover:bg-black/5"
					aria-label="Close modal"
				>
					<Icon icon="mdi:close" width="20" />
				</button>
			</div>

			<div class="flex-1 space-y-4 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
				<div class="grid grid-cols-2 gap-2">
					<button
						type="button"
						aria-pressed={tab === 'EVENT'}
						onclick={() => (tab = 'EVENT')}
						class="min-h-[40px] rounded-xl py-2 text-xs font-semibold transition {tab === 'EVENT'
							? 'bg-[#17161E] text-white shadow-xs'
							: 'bg-[#F4F5F6] text-[#5F5C6D] hover:bg-black/8'}"
					>
						Events ({eventsFailed ? '—' : events.length})
					</button>
					<button
						type="button"
						aria-pressed={tab === 'COLLECTION'}
						onclick={() => (tab = 'COLLECTION')}
						class="min-h-[40px] rounded-xl py-2 text-xs font-semibold transition {tab === 'COLLECTION'
							? 'bg-[#17161E] text-white shadow-xs'
							: 'bg-[#F4F5F6] text-[#5F5C6D] hover:bg-black/8'}"
					>
						Collections ({collectionsFailed ? '—' : collections.length})
					</button>
				</div>

				<div class="relative">
					<Icon icon="mdi:magnify" width="16" class="absolute top-1/2 left-3.5 -translate-y-1/2 text-[#9A99A4]" />
					<input
						type="text"
						bind:value={search}
						placeholder={`Search your ${tab === 'EVENT' ? 'events' : 'collections'}...`}
						aria-label={`Search your ${tab === 'EVENT' ? 'events' : 'collections'}`}
						class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] py-2.5 pr-4 pl-10 text-sm text-[#17161E] outline-none focus:border-[#513BE2]"
					/>
				</div>

				<div class="max-h-72 space-y-2 overflow-y-auto pr-1">
					{#if loading}
						{#each [1, 2, 3] as _}
							<div class="h-14 animate-pulse rounded-xl bg-[#F4F5F6]"></div>
						{/each}
					{:else if tabFailed}
						<InlineRetry
							message={`Couldn't load your ${tab === 'EVENT' ? 'events' : 'collections'}.`}
							onRetry={loadTargets}
						/>
					{:else if filteredItems.length === 0}
						<div class="rounded-2xl border border-dashed border-black/12 p-8 text-center text-xs text-[#6B6878]">
							No {tab === 'EVENT' ? 'events' : 'collections'} found matching your query.
						</div>
					{:else}
						{#each filteredItems as item (item._id)}
							{@const alreadyLinked = linkedSet.has(`${tab}:${item._id}`)}
							<div class="flex items-center justify-between gap-3 rounded-2xl border border-black/8 bg-[#FAFAFC] p-3">
								<div class="flex min-w-0 flex-1 items-center gap-3">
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
									<div class="min-w-0 flex-1">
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
										class="min-h-[36px] shrink-0 rounded-xl bg-[#513BE2] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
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
