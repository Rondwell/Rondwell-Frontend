<script lang="ts">
	import { blockCollectionSubscriber, deleteCollectionSubscriber } from '$lib/services/collection.services';
	import { modal } from '$lib/actions/modal';
	import { toast } from '$lib/stores/toast.store';
	import { createEventDispatcher } from 'svelte';

	export let subscriber: any;
	export let collectionId = '';
	export let open = false;

	const dispatch = createEventDispatcher();

	let removing = false;
	let blocking = false;
	/** Shown inside the confirm dialog; the dialog stays open so the user can retry. */
	let actionError = '';
	let confirmAction: 'remove' | 'block' | null = null;

	$: busy = removing || blocking;
	$: subscriberLabel = subscriber?.name || subscriber?.email || 'this subscriber';

	function askConfirm(action: 'remove' | 'block') {
		actionError = '';
		confirmAction = action;
		open = false;
	}

	function closeConfirm() {
		if (busy) return;
		confirmAction = null;
		actionError = '';
	}

	async function handleRemove() {
		const subId = subscriber?.id ?? subscriber?._id;
		if (!subId || !collectionId || busy) return;
		removing = true;
		actionError = '';
		try {
			await deleteCollectionSubscriber(collectionId, subId);
			confirmAction = null;
			toast.success(`${subscriberLabel} was removed from this collection.`);
			dispatch('removed');
		} catch (e: any) {
			actionError = e?.message || 'Failed to remove subscriber.';
		} finally {
			removing = false;
		}
	}

	async function handleBlock() {
		const subId = subscriber?.id ?? subscriber?._id;
		if (!subId || !collectionId || busy) return;
		blocking = true;
		actionError = '';
		try {
			await blockCollectionSubscriber(collectionId, subId);
			confirmAction = null;
			toast.success(`${subscriberLabel} was blocked.`);
			dispatch('blocked');
		} catch (e: any) {
			actionError = e?.message || 'Failed to block subscriber.';
		} finally {
			blocking = false;
		}
	}
</script>

<!-- "Add Name" used to sit at the top of this menu with no handler; there is
     no endpoint for renaming a subscriber, so it was removed. -->
{#if open}
	<div id="ticket" class="triangle absolute right-0 top-7 z-40 mt-2 inline-block text-left">
		<div class="relative w-[142px] max-w-lg gap-1 rounded-lg bg-[#FFFCFC] p-2 shadow-lg">
			<div class="flex w-[130px] flex-col items-center justify-center gap-2">
				<button
					type="button"
					class="flex w-full gap-1 rounded-md px-2 py-1 text-sm transition hover:bg-[#F0F0F0]"
					on:click={() => askConfirm('remove')}
				>
					<img src="/remove-icon.svg" alt="" class="h-4 w-4" /> Remove
				</button>
				<button
					type="button"
					class="flex w-full gap-1 rounded-md px-2 py-1 text-sm transition hover:bg-[#F0F0F0]"
					on:click={() => askConfirm('block')}
				>
					<img src="/block-icon.svg" alt="" class="h-4 w-4" /> Block
				</button>
			</div>
		</div>
	</div>
{/if}

{#if confirmAction}
	<div
		use:modal={{ onClose: closeConfirm, closeOnEscape: !busy, disabled: busy }}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm"
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="subscriber-confirm-title"
		aria-describedby="subscriber-confirm-message"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={busy}
			on:click={closeConfirm}
		></button>
		<div class="relative z-10 w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
			<div class="flex flex-col items-center gap-4 text-center">
				{#if confirmAction === 'remove'}
					<div class="flex h-14 w-14 items-center justify-center rounded-full bg-red-50">
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#D92D20" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
						</svg>
					</div>
					<h3 id="subscriber-confirm-title" class="text-lg font-semibold text-gray-900">Remove Subscriber</h3>
					<p id="subscriber-confirm-message" class="text-sm text-gray-500">
						This will permanently remove <span class="font-medium text-gray-700">{subscriber?.name || subscriber?.email}</span> from this collection. This action cannot be undone.
					</p>
					{#if actionError}
						<p class="w-full rounded-md bg-red-50 px-3 py-2 text-left text-xs text-red-700" role="alert">{actionError}</p>
					{/if}
					<div class="mt-2 flex w-full gap-3">
						<button type="button" on:click={closeConfirm} disabled={busy} class="flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50">Cancel</button>
						<button type="button" on:click={handleRemove} disabled={busy} class="flex-1 rounded-lg bg-red-600 py-2.5 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-50">
							{removing ? 'Removing...' : 'Remove'}
						</button>
					</div>
				{:else}
					<div class="flex h-14 w-14 items-center justify-center rounded-full bg-orange-50">
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#EA580C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<circle cx="12" cy="12" r="10" />
							<line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
						</svg>
					</div>
					<h3 id="subscriber-confirm-title" class="text-lg font-semibold text-gray-900">Block Subscriber</h3>
					<p id="subscriber-confirm-message" class="text-sm text-gray-500">
						This will block <span class="font-medium text-gray-700">{subscriber?.name || subscriber?.email}</span> from receiving any future communications from this collection.
					</p>
					{#if actionError}
						<p class="w-full rounded-md bg-red-50 px-3 py-2 text-left text-xs text-red-700" role="alert">{actionError}</p>
					{/if}
					<div class="mt-2 flex w-full gap-3">
						<button type="button" on:click={closeConfirm} disabled={busy} class="flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50">Cancel</button>
						<button type="button" on:click={handleBlock} disabled={busy} class="flex-1 rounded-lg bg-orange-600 py-2.5 text-sm font-medium text-white transition hover:bg-orange-700 disabled:opacity-50">
							{blocking ? 'Blocking...' : 'Block'}
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.triangle::before {
		content: '';
		position: absolute;
		top: -18px;
		right: 10px;
		border-width: 8px;
		border-style: solid;
		border-color: transparent transparent white transparent;
	}
</style>
