<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getMyCollections, transferEventCollection } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import { clickOutside } from '$lib/utils/constant';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';

	export let open = false;
	export let eventId = '';
	export let currentCollectionName = '';

	let collections: any[] = [];
	let selectedCollectionId = '';
	let showDropdown = false;
	let saving = false;
	/** P1-10 — a failed load used to leave an empty picker with no explanation. */
	let collectionsError = false;

	$: if (open) { loadCollections(); }
	$: selectedCollection = collections.find((c) => (c._id || c.id) === selectedCollectionId);
	$: currentCollection = collections.find((c) => c.name === currentCollectionName);

	async function loadCollections() {
		collectionsError = false;
		try { collections = await getMyCollections(); }
		catch (e) {
			collections = [];
			collectionsError = true;
			reportNonFatal('transfer-event:collections', e, { eventId });
		}
	}

	function close() {
		if (saving) return;
		showDropdown = false;
		open = false;
	}

	/** Escape collapses the collection picker first, then closes the dialog. */
	function handleEscape() {
		if (showDropdown) {
			showDropdown = false;
			return;
		}
		close();
	}

	async function handleTransfer() {
		if (!selectedCollectionId) return;
		saving = true;
		try {
			await transferEventCollection(eventId, selectedCollectionId);
			toast.success('Event transferred successfully.');
			open = false;
		} catch (e: any) { toast.error(cleanErrorMessage(e.message || 'Failed to transfer')); }
		finally { saving = false; }
	}
</script>

{#if open}
	<div
		use:modal={{ onClose: handleEscape, closeOnEscape: !saving, disabled: saving }}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-3"
		role="dialog"
		aria-modal="true"
		aria-label="Transfer event to another collection"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={saving}
			on:click={close}
		></button>
		<div class="relative z-10 w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
			{#if currentCollection?.profilePictureUrl}
				<img src={currentCollection.profilePictureUrl} alt="" class="mb-3 h-12 w-12 rounded-lg object-cover" />
			{:else}
				<div class="mb-3 flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100 text-xl" aria-hidden="true">🎪</div>
			{/if}
			<p class="text-sm text-gray-500">This event is managed by</p>
			<p class="text-lg font-semibold text-gray-900">{currentCollectionName}</p>

			<p class="mt-3 text-sm text-gray-500">When you transfer the event:</p>
			<div class="mt-2 space-y-2">
				<div class="flex items-start gap-2">
					<Icon icon="mdi:account-group-outline" class="mt-0.5 text-base text-gray-400" />
					<p class="text-sm text-gray-600">Admins of the new collection will be able to manage the event.</p>
				</div>
				<div class="flex items-start gap-2">
					<Icon icon="mdi:currency-usd" class="mt-0.5 text-base text-gray-400" />
					<p class="text-sm text-gray-600">Payments will go to the Stripe account of the new calendar.</p>
				</div>
			</div>

			{#if collectionsError}
				<InlineRetry class="mt-4" message="Your collections couldn't be loaded." onRetry={loadCollections} />
			{:else}
				<div class="relative mt-4" use:clickOutside={() => (showDropdown = false)}>
					<button
						type="button"
						aria-haspopup="listbox"
						aria-expanded={showDropdown}
						on:click={() => (showDropdown = !showDropdown)}
						class="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500"
					>
						<span class="flex items-center gap-2">
							{#if selectedCollection?.profilePictureUrl}
								<img src={selectedCollection.profilePictureUrl} alt="" class="h-5 w-5 rounded object-cover" />
							{:else}
								<span class="flex h-5 w-5 items-center justify-center rounded bg-gray-100 text-xs" aria-hidden="true">🎪</span>
							{/if}
							{selectedCollection?.name || 'Choose Collection'}
						</span>
						<Icon icon="mdi:chevron-down" class="text-lg" />
					</button>
					{#if showDropdown}
						<div class="absolute left-0 z-10 mt-1 w-full rounded-lg border bg-white shadow-lg">
							<div class="max-h-40 overflow-y-auto">
								{#each collections as col}
									<button
										type="button"
										on:click={() => { selectedCollectionId = col._id || col.id; showDropdown = false; }}
										class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-gray-50 {selectedCollectionId === (col._id || col.id) ? 'bg-gray-100 font-medium' : ''}"
									>
										{#if col.profilePictureUrl}
											<img src={col.profilePictureUrl} alt="" class="h-5 w-5 rounded object-cover" />
										{:else}
											<span class="flex h-5 w-5 items-center justify-center rounded bg-gray-100 text-xs" aria-hidden="true">🎪</span>
										{/if}
										{col.name}
									</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}

			<button
				type="button"
				on:click={handleTransfer}
				disabled={!selectedCollectionId || saving}
				class="mt-4 w-full rounded-lg bg-gray-900 py-3 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
			>
				{saving ? 'Transferring...' : 'Transfer Event'}
			</button>
		</div>
	</div>
{/if}
