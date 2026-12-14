<script lang="ts">
	export let open: boolean = false;
	export let collectionId: string = '';
	import {
		addExistingEventToCollection,
		getSelectableEventsForCollection,
		resolveEventUrl
	} from '$lib/services/event.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { clickOutside } from '$lib/utils/constant';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';

	const dispatch = createEventDispatcher<{
		close: void;
		collection: void;
		added: void;
	}>();

	/** Single close path, so the backdrop, the × and Escape all behave alike. */
	function close() {
		if (submitting) return;
		dispatch('close');
	}

	/** Escape collapses the event picker first, then closes the dialog. */
	function handleEscape() {
		if (showDropdown) {
			showDropdown = false;
			return;
		}
		close();
	}

	let eventUrl = '';
	let resolvedEvent: any = null;
	let resolving = false;
	let resolveError = '';
	let submitting = false;
	let submitError = '';

	// Dropdown selection mode
	let showDropdown = false;
	let selectableEvents: any[] = [];
	let loadingSelectable = false;
	/** Set when the picker list failed — never shown as "No other events available". */
	let selectableError = false;
	let selectedEventId = '';

	async function handleResolveUrl() {
		if (!eventUrl.trim()) return;
		resolving = true;
		resolveError = '';
		resolvedEvent = null;
		try {
			resolvedEvent = await resolveEventUrl(collectionId, eventUrl.trim());
		} catch (e: any) {
			resolveError = e.message ?? 'Could not find event from URL';
		} finally {
			resolving = false;
		}
	}

	async function loadSelectableEvents() {
		loadingSelectable = true;
		selectableError = false;
		try {
			selectableEvents = await getSelectableEventsForCollection(collectionId);
		} catch (e) {
			reportNonFatal('collection-events:selectable', e, { collectionId });
			selectableEvents = [];
			selectableError = true;
		} finally {
			loadingSelectable = false;
		}
	}

	function toggleDropdown() {
		showDropdown = !showDropdown;
		if (showDropdown && selectableEvents.length === 0) loadSelectableEvents();
	}

	function selectEvent(ev: any) {
		selectedEventId = ev._id;
		resolvedEvent = ev;
		showDropdown = false;
		eventUrl = '';
	}

	async function handleSubmit() {
		const eid = resolvedEvent?._id ?? selectedEventId;
		if (!eid) { submitError = 'Please resolve an event first'; return; }
		submitting = true;
		submitError = '';
		try {
			await addExistingEventToCollection(collectionId, eid);
			dispatch('added');
		} catch (e: any) {
			submitError = e.message ?? 'Failed to add event';
		} finally {
			submitting = false;
		}
	}

	function reset() {
		eventUrl = '';
		resolvedEvent = null;
		resolveError = '';
		submitError = '';
		selectedEventId = '';
	}

	$: if (!open) reset();
</script>

{#if open}
	<div
		use:modal={{
			onClose: handleEscape,
			closeOnEscape: !submitting,
			disabled: submitting,
			initialFocus: '#created-event-url'
		}}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-labelledby="created-event-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={submitting}
			on:click={close}
		></button>
		<div class="relative z-10 flex max-h-[90vh] w-full max-w-lg flex-col rounded-md bg-[#F8F9F9] shadow-lg">
			<!-- Header -->
			<div class="flex items-center justify-between border-b border-gray-200 px-4 py-4">
				<div class="flex items-center gap-3">
					<button
						type="button"
						aria-label="Close"
						class="-ml-3 flex min-h-[44px] min-w-[44px] items-center justify-center disabled:opacity-50"
						disabled={submitting}
						on:click={close}
					>
						<Icon icon="mdi:close" class="h-5 w-5 text-[#68696B]" />
					</button>
					<h2 id="created-event-title" class="text-base font-medium">Add Existing Event</h2>
				</div>
			</div>

			<div class="flex-1 overflow-y-auto p-4 space-y-4">
				<!-- URL Input -->
				<div>
					<label for="created-event-url" class="mb-1 block text-sm font-medium text-[#666769]">
						Paste Rondwell Event URL
					</label>
					<div class="flex gap-2">
						<input id="created-event-url" type="url" bind:value={eventUrl}
							placeholder="https://rondwell.com/my-event-slug"
							class="flex-1 rounded-md border px-3 py-2 text-sm placeholder-[#C8C9C9] focus:outline-none" />
						<button type="button" on:click={handleResolveUrl} disabled={resolving || !eventUrl.trim()}
							class="rounded-md bg-[#333537] px-4 py-2 text-sm text-white disabled:opacity-50">
							{resolving ? '...' : 'Resolve'}
						</button>
					</div>
					{#if resolveError}
						<p class="mt-1 text-xs text-red-500" role="alert">{resolveError}</p>
					{/if}
				</div>

				<!-- OR divider -->
				<div class="flex items-center gap-3">
					<div class="h-px flex-1 bg-gray-200"></div>
					<span class="text-xs text-gray-400">OR</span>
					<div class="h-px flex-1 bg-gray-200"></div>
				</div>

				<!-- Dropdown selection -->
				<div class="relative">
					<p id="created-event-select-label" class="mb-1 block text-sm font-medium text-[#666769]">Select from your events</p>
					<button id="created-event-select" type="button" on:click={toggleDropdown}
						aria-haspopup="true"
						aria-expanded={showDropdown}
						aria-labelledby="created-event-select-label created-event-select"
						class="flex w-full items-center justify-between rounded-md border bg-white px-3 py-2 text-sm text-left">
						<span class="text-[#666769]">
							{resolvedEvent?.title ?? 'Choose an event...'}
						</span>
						<Icon icon="mdi:chevron-down" class="h-4 w-4 text-gray-400" />
					</button>
					{#if showDropdown}
						<div class="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-md border bg-white shadow-lg"
							use:clickOutside={() => (showDropdown = false)}>
							{#if loadingSelectable}
								<p class="p-3 text-sm text-gray-400">Loading...</p>
							{:else if selectableError}
								<div class="p-3">
									<InlineRetry compact message="Couldn't load your events." onRetry={loadSelectableEvents} />
								</div>
							{:else if selectableEvents.length === 0}
								<p class="p-3 text-sm text-gray-400">No other events available</p>
							{:else}
								{#each selectableEvents as ev}
									<button type="button" on:click={() => selectEvent(ev)}
										class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-gray-50">
										<span class="font-medium">{ev.title}</span>
										<span class="ml-auto text-xs text-gray-400">
											{new Date(ev.startDateTime).toLocaleDateString()}
										</span>
									</button>
								{/each}
							{/if}
						</div>
					{/if}
				</div>

				<!-- Resolved event preview -->
				{#if resolvedEvent}
					<div class="rounded-lg border bg-white p-3">
						<p class="text-sm font-semibold">{resolvedEvent.title}</p>
						{#if resolvedEvent.description}
							<p class="mt-1 text-xs text-gray-500 line-clamp-2">{resolvedEvent.description}</p>
						{/if}
						{#if resolvedEvent.startDateTime}
							<p class="mt-1 text-xs text-gray-400">
								{new Date(resolvedEvent.startDateTime).toLocaleString()}
							</p>
						{/if}
					</div>
				{/if}

				{#if submitError}
					<p class="text-sm text-red-500" role="alert">{submitError}</p>
				{/if}

				<button type="button" on:click={handleSubmit} disabled={submitting || !resolvedEvent}
					class="w-full rounded-md bg-[#333537] py-3 text-sm text-white disabled:opacity-50">
					{submitting ? 'Adding...' : 'Add to Collection'}
				</button>
			</div>
		</div>
	</div>
{/if}
