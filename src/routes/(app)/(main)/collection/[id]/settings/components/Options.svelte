<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { toast } from '$lib/stores/toast.store';
	import { deleteCollection, enableCollectionCommunity, getMyCollections, updateCollection } from '$lib/services/event.services';
	import { setContextCommunityEnabled } from '$lib/services/community.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';

	$: collectionId = $page.params.id ?? '';

	let loading = true;
	/**
	 * Set when the saved settings could not be read. The toggles below would
	 * otherwise show defaults, and "Save changes" would write those defaults
	 * over the real settings, so the form is replaced and saving is disabled.
	 */
	let loadError = '';
	let saving = false;
	let deleting = false;
	let showDeleteModal = false;
	let deleteError = '';
	let collectionName = 'Collection';

	// Settings
	let visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC';
	let applyVisibilityToAllEvents = false;
	let publicAttendeeListEnabled = false;
	let feedbackCollectionEnabled = false;
	let communityEnabled = false;
	let togglingCommunity = false;

	let visOpen = false;

	onMount(load);

	async function load() {
		if (!collectionId) {
			loadError = 'Missing collection ID in URL.';
			loading = false;
			return;
		}
		loading = true;
		try {
			// `getMyCollections` returns [] instead of throwing when the request
			// fails, so a missing row is treated as a failed load too.
			const cols = await getMyCollections();
			const col = (cols ?? []).find((c: any) => (c._id ?? c.id) === collectionId);
			if (!col) throw new Error('Collection not found in your collections');
			collectionName = col.name ?? 'Collection';
			visibility = (col.eventDefaults?.visibility ?? 'PUBLIC').toUpperCase() === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
			publicAttendeeListEnabled = !!col.publicAttendeeListEnabled;
			feedbackCollectionEnabled = !!col.feedbackCollectionEnabled;
			communityEnabled = !!col.communityEnabled;
			// Cleared only once real values are in place, so a retry never shows
			// the defaults mid-request.
			loadError = '';
		} catch (e) {
			reportNonFatal('collection-settings:options-load', e, { collectionId });
			loadError = "Couldn't load this collection's settings.";
		} finally {
			loading = false;
		}
	}

	function closeVisibilityMenu(e: KeyboardEvent) {
		if (e.key === 'Escape' && visOpen) visOpen = false;
	}

	/**
	 * What the save actually reached, in events.
	 *
	 * P1-12 — the attendee-list and feedback switches were stored on the
	 * collection and read by nothing, while this screen reported "Settings
	 * saved." Both now cascade to every member event, so the toast has to say
	 * so. A count rides on the response ONLY when that setting changed value,
	 * which is also why an unrelated save stays a plain "Settings saved."
	 * instead of claiming it touched events it left alone.
	 *
	 * The visibility count was reported here before but could never arrive, for
	 * TWO independent reasons: the server attached it to a Mongoose document,
	 * whose `toJSON` serializes schema paths only (fixed server-side), and this
	 * screen then read `res.collection.…` even though `updateCollection` already
	 * returns `data.collection ?? data` — so the counts sit at the TOP level of
	 * what it resolves, not under another `collection` key.
	 */
	function cascadeSummary(collection: any): string {
		const parts: string[] = [];
		const add = (count: unknown, label: string) => {
			if (typeof count !== 'number') return;
			parts.push(`${label} applied to ${count} event${count === 1 ? '' : 's'}`);
		};
		add(collection?.eventsVisibilityUpdated, 'Visibility');
		add(collection?.eventsAttendeeListUpdated, 'Attendee names');
		add(collection?.eventsFeedbackUpdated, 'Feedback');
		return parts.length ? `${parts.join('. ')}.` : '';
	}

	async function save() {
		if (!collectionId || loadError) return;
		saving = true;
		try {
			const payload: Record<string, any> = {
				eventDefaults: { visibility },
				publicAttendeeListEnabled,
				feedbackCollectionEnabled
			};
			if (applyVisibilityToAllEvents) {
				payload.applyVisibilityToAllEvents = true;
				payload.eventVisibility = visibility;
			}
			const res = await updateCollection(collectionId, payload);
			const summary = cascadeSummary(res);
			toast.success(summary ? `Settings saved. ${summary}` : 'Settings saved.');
			// The override is a one-shot action, not a stored preference — nothing
			// reads it back, so `load()` always starts it off. Leaving it armed
			// after a save made the next, unrelated save re-run the cascade and
			// report "Visibility applied to 0 events".
			applyVisibilityToAllEvents = false;
		} catch (e: any) {
			toast.error(e?.message ?? 'Failed to save settings.');
		} finally {
			saving = false;
		}
	}

	async function toggleCollectionCommunityQuick() {
		if (!collectionId || togglingCommunity) return;
		const next = !communityEnabled;
		communityEnabled = next;
		togglingCommunity = true;
		try {
			if (next) {
				// Provisioning is best-effort; the toggle call below decides
				// whether the switch sticks (it reverts on failure).
				await enableCollectionCommunity(collectionId).catch((e) =>
					reportNonFatal('collection-settings:enable-community', e, { collectionId })
				);
			}
			await setContextCommunityEnabled('COLLECTION', collectionId, next);
			toast.success(next ? 'Collection community enabled.' : 'Collection community disabled.');
		} catch (e: any) {
			communityEnabled = !next;
			toast.error(e?.message ?? 'Failed to toggle collection community.');
		} finally {
			togglingCommunity = false;
		}
	}

	function openDeleteModal() {
		deleteError = '';
		showDeleteModal = true;
	}

	function closeDeleteModal() {
		if (deleting) return;
		showDeleteModal = false;
	}

	async function confirmDelete() {
		if (!collectionId) return;
		deleting = true;
		deleteError = '';
		try {
			await deleteCollection(collectionId);
			toast.success('Collection deleted.');
			showDeleteModal = false;
			goto('/collection');
		} catch (e: any) {
			if (e?.code === 'COLLECTION_HAS_EVENTS') {
				deleteError =
					e.message ||
					'This collection still has events. Move them to another collection before deleting.';
			} else {
				deleteError = e?.message ?? 'Failed to delete collection.';
			}
		} finally {
			deleting = false;
		}
	}
</script>

<svelte:window on:keydown={closeVisibilityMenu} />

<div class="mb-6 overflow-x-hidden">
	<div class="mb-3 flex items-center justify-between">
		<h2 class="text-lg font-semibold">Ticket Sales</h2>
		<button
			type="button"
			class="rounded-md bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
			disabled={saving || loading || !!loadError}
			on:click={save}
		>
			{saving ? 'Saving…' : 'Save changes'}
		</button>
	</div>
	<p class="text-[#8C8F93]">Default settings for events on this collection ({collectionName}).</p>

	{#if loadError}
		<InlineRetry
			class="mt-6"
			message={loadError}
			detail="Saving is turned off until the current settings load, so nothing is overwritten with defaults."
			onRetry={load}
		/>
	{:else}
	<div class="mt-6 rounded-md bg-white p-3 sm:p-4">
		<!-- Event Visibility -->
		<div class="flex items-start justify-between gap-4 border-b border-gray-200 pb-4 pt-2">
			<div class="flex flex-col">
				<span id="options-visibility-label" class="text-[#131517]">Event Visibility</span>
				<span class="text-sm text-[#9a9c9c]">Whether events are shown on the discover page.</span>
			</div>

			<div class="relative">
				<button
					id="options-visibility-button"
					type="button"
					aria-haspopup="true"
					aria-expanded={visOpen}
					aria-labelledby="options-visibility-label options-visibility-button"
					class="flex items-center gap-2 rounded-md bg-[#EBECED] px-3 py-2 text-sm text-[#616265]"
					on:click={() => (visOpen = !visOpen)}
				>
					{visibility === 'PUBLIC' ? 'Public' : 'Private'}
					<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
				</button>
				{#if visOpen}
					<div class="absolute right-0 z-10 mt-1 w-32 rounded-md border border-gray-200 bg-white shadow-md">
						<button type="button" class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50" on:click={() => { visibility = 'PUBLIC'; visOpen = false; }}>Public</button>
						<button type="button" class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50" on:click={() => { visibility = 'PRIVATE'; visOpen = false; }}>Private</button>
					</div>
				{/if}
			</div>
		</div>

		<!-- Apply to all events override -->
		<div class="flex items-start justify-between gap-4 border-b border-gray-200 pb-3 pt-4">
			<div class="flex flex-col">
				<span class="text-[#131517]">Override all events' visibility</span>
				<span class="text-sm text-[#9a9c9c]">
					Apply the visibility above to every event in this collection. Events you've individually
					changed keep their own setting.
				</span>
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={applyVisibilityToAllEvents}
				class="flex h-5 w-10 flex-shrink-0 items-center rounded-full p-1 transition-colors duration-200"
				class:bg-gray-300={!applyVisibilityToAllEvents}
				class:bg-black={applyVisibilityToAllEvents}
				aria-label="Override all events' visibility"
				on:click={() => (applyVisibilityToAllEvents = !applyVisibilityToAllEvents)}
			>
				<div class="h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200" class:translate-x-4={applyVisibilityToAllEvents}></div>
			</button>
		</div>

		<!--
			P1-12 — both switches below now reach the events they name. The copy
			says which event-level setting each one overwrites, because saving
			here silently replaces an organizer's per-event choice: there is no
			per-event pin for these the way there is for visibility.
		-->
		<!-- Show Attendee Names -->
		<div class="flex items-start justify-between gap-4 border-b border-gray-200 pb-3 pt-4">
			<div class="flex flex-col">
				<span class="text-[#131517]">Show Attendee Names</span>
				<span class="text-sm text-[#9a9c9c]">
					Sets <span class="font-medium text-[#616265]">Show attendee names</span> on every event in
					this collection, overwriting whatever each event is set to now. Saving without changing
					this switch leaves events alone.
				</span>
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={publicAttendeeListEnabled}
				class="flex h-5 w-10 flex-shrink-0 items-center rounded-full p-1 transition-colors duration-200"
				class:bg-gray-300={!publicAttendeeListEnabled}
				class:bg-black={publicAttendeeListEnabled}
				aria-label="Show attendee names on every event in this collection"
				on:click={() => (publicAttendeeListEnabled = !publicAttendeeListEnabled)}
			>
				<div class="h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200" class:translate-x-4={publicAttendeeListEnabled}></div>
			</button>
		</div>

		<!-- Collect Feedback -->
		<div class="flex items-start justify-between gap-4 border-b border-gray-200 pb-3 pt-4">
			<div class="flex flex-col">
				<span class="text-[#131517]">Collect Feedback</span>
				<span class="text-sm text-[#9a9c9c]">
					Marks every event in this collection to collect post-event feedback. The email itself is
					still scheduled per event in <span class="font-medium text-[#616265]">Registration →
					Email / Blasts</span>, so that you choose when it goes out.
				</span>
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={feedbackCollectionEnabled}
				class="flex h-5 w-10 flex-shrink-0 items-center rounded-full p-1 transition-colors duration-200"
				class:bg-gray-300={!feedbackCollectionEnabled}
				class:bg-black={feedbackCollectionEnabled}
				aria-label="Collect feedback"
				on:click={() => (feedbackCollectionEnabled = !feedbackCollectionEnabled)}
			>
				<div class="h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200" class:translate-x-4={feedbackCollectionEnabled}></div>
			</button>
		</div>

		<!-- Collection Community -->
		<div class="flex items-start justify-between gap-4 pb-2 pt-4">
			<div class="flex flex-col">
				<div class="flex flex-wrap items-center gap-2">
					<span class="text-[#131517]">Collection Community Forum</span>
					{#if communityEnabled}
						<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
							Active
						</span>
					{/if}
				</div>
				<span class="text-sm text-[#9a9c9c]">Enable a persistent community forum and chat spaces on the public collection page.</span>
				{#if communityEnabled && collectionId}
					<a
						href="/collection/{collectionId}/engage"
						class="mt-1.5 inline-flex w-fit items-center gap-1 text-xs font-semibold text-[#513BE2] hover:underline"
					>
						Configure Rooms &amp; Permissions in Engage →
					</a>
				{/if}
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={communityEnabled}
				disabled={togglingCommunity || loading}
				class="flex h-5 w-10 flex-shrink-0 items-center rounded-full p-1 transition-colors duration-200 disabled:opacity-50"
				class:bg-gray-300={!communityEnabled}
				class:bg-black={communityEnabled}
				aria-label="Collection community forum"
				on:click={toggleCollectionCommunityQuick}
			>
				<div class="h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200" class:translate-x-4={communityEnabled}></div>
			</button>
		</div>
	</div>
	{/if}

	<p class="border-b pb-8 pt-4 text-xs text-[#7F8082]">
		Changing the default visibility only affects new events unless you enable "Override all events'
		visibility". "Show Attendee Names" and "Collect Feedback" are different — flipping either one
		applies it to every event in this collection as soon as you save, replacing that event's own
		setting. You can still change any of them per event afterwards.
	</p>

	<!-- Delete Collection -->
	<div class="border-b">
		<div class="py-5">
			<h1 class="my-2 text-lg">Delete Collection</h1>
			<p class="text-[#8C8F93]">
				Permanently delete this collection. This operation cannot be undone. Subscribers won't be
				notified. You must move all events to another collection before deleting.
			</p>
			<button
				type="button"
				class="mb-4 mt-6 flex w-fit items-center gap-1 rounded-md bg-[#ED2B32] px-6 py-2 text-sm font-medium text-white hover:bg-red-700"
				on:click={openDeleteModal}
			>
				Delete Collection
			</button>
		</div>
	</div>
</div>

{#if showDeleteModal}
	<div
		use:modal={{ onClose: closeDeleteModal, closeOnEscape: !deleting, disabled: deleting }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3"
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="delete-collection-title"
		aria-describedby="delete-collection-message"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={deleting}
			on:click={closeDeleteModal}
		></button>
		<div class="relative z-10 w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
			<div class="mb-3 flex items-center gap-3">
				<div class="flex h-11 w-11 items-center justify-center rounded-full bg-red-100">
					<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ED2B32" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
				</div>
				<h3 id="delete-collection-title" class="text-lg font-semibold">Delete “{collectionName}”?</h3>
			</div>

			<p id="delete-collection-message" class="mb-4 text-sm text-[#737577]">
				This permanently deletes the collection along with its tags, admins and subscriber list.
				This cannot be undone. All events must be moved to another collection first.
			</p>

			{#if deleteError}
				<p class="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-600" role="alert">{deleteError}</p>
			{/if}

			<div class="flex justify-end gap-3">
				<button
					type="button"
					on:click={closeDeleteModal}
					disabled={deleting}
					class="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					on:click={confirmDelete}
					disabled={deleting}
					class="rounded-lg bg-[#ED2B32] px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
				>
					{deleting ? 'Deleting…' : 'Delete Collection'}
				</button>
			</div>
		</div>
	</div>
{/if}
