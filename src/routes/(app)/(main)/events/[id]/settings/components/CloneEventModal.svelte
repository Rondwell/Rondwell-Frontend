<script lang="ts">
	import { goto } from '$app/navigation';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { cloneEvent, getMyCollections } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import { clickOutside } from '$lib/utils/constant';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import DatePickerModal from '../../../../../create-event/components/DatePickerModal.svelte';
	import TimeModal from '../../../../../create-event/components/TimeModal.svelte';
	import { buildZonedInstant } from '$lib/utils/eventTime';

	export let open = false;
	export let eventId = '';
	export let eventTitle = '';

	let collections: any[] = [];
	let selectedCollectionId = '';
	let showCollectionDropdown = false;
	let showVisibilityDropdown = false;
	let visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC';
	let startDate: Date = new Date();
	let startTime = '02:00 PM';
	let timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	let saving = false;

	let openDatePicker = false;
	let openTimePicker = false;

	$: if (open) { loadCollections(); }
	$: selectedCollection = collections.find((c) => (c._id || c.id) === selectedCollectionId);
	$: tzOffset = (() => {
		try {
			const d = new Date();
			const parts = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(d);
			const tz = parts.find(p => p.type === 'timeZoneName');
			return tz?.value || timeZone;
		} catch { return timeZone; }
	})();

	/** P1-10 — a failed load used to leave an empty picker with no explanation. */
	let collectionsError = false;

	async function loadCollections() {
		collectionsError = false;
		try { collections = await getMyCollections(); if (collections.length > 0 && !selectedCollectionId) selectedCollectionId = collections[0]._id || collections[0].id; }
		catch (e) {
			collections = [];
			collectionsError = true;
			reportNonFatal('clone-event:collections', e, { eventId });
		}
	}

	function close() {
		if (saving) return;
		open = false;
	}

	/** Escape collapses an open picker first, then closes the dialog. */
	function handleEscape() {
		if (showCollectionDropdown || showVisibilityDropdown || openDatePicker || openTimePicker) {
			showCollectionDropdown = false;
			showVisibilityDropdown = false;
			openDatePicker = false;
			openTimePicker = false;
			return;
		}
		close();
	}

	/**
	 * H-75 — the event's timezone is now USED, not just stored.
	 *
	 * This function assembled `"YYYY-MM-DDTHH:mm:00"` and handed it to
	 * `new Date(...)`, which parses a string with no offset as **browser-local**.
	 * So a Lagos-based organizer creating a New York event, selecting
	 * `America/New_York` and typing 7:00 PM, stored `19:00 WAT` = `18:00 UTC`.
	 * The correct instant is `23:00 UTC` — **five hours wrong, at creation.**
	 *
	 * The old body contradicted itself in three lines: one comment said *"Build
	 * a date string in the event's timezone context"* and the next said *"Use
	 * the browser's local timezone (which matches the user's intent)"*. Only the
	 * second was true, and it is the bug.
	 *
	 * `buildZonedInstant` takes the zone as a **required** argument — see
	 * `$lib/utils/eventTime.ts` for why, and for how the offset is derived
	 * without shipping a timezone database.
	 */
	function buildDateTime(date: Date, timeStr: string): string {
		return buildZonedInstant(date, timeStr, resolveEventTimeZone());
	}

	/**
	 * The zone this form is authoring in.
	 *
	 * Falls back to the browser zone only when the form has no explicit zone —
	 * which is the pre-existing behaviour for forms that do not offer a zone
	 * picker, and is correct for them: an organizer editing a session on their
	 * own event means their own clock.
	 */
	function resolveEventTimeZone(): string {
		// The event's own zone when the form has loaded one; the browser's
		// otherwise. H-75 — the point is that the event's zone is CONSULTED,
		// not that a fallback never happens.
		const explicit = timeZone;
		if (explicit) return String(explicit);
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
		} catch {
			return 'UTC';
		}
	}

	function formatDate(date: Date): string {
		return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	}

	async function handleClone() {
		if (!selectedCollectionId) { toast.warning('Please select a collection'); return; }
		saving = true;
		try {
			const startDT = buildDateTime(startDate, startTime);
			const endDT = new Date(new Date(startDT).getTime() + 3 * 60 * 60 * 1000).toISOString();
			const result = await cloneEvent(eventId, {
				collectionId: selectedCollectionId,
				startDateTime: startDT,
				endDateTime: endDT,
				timeZone,
				visibility,
			});
			toast.success('Event cloned successfully.');
			open = false;
			const newId = result.eventId || result.event?.id || result.event?._id;
			if (newId) goto(`/events/${newId}`);
		} catch (e: any) { toast.error(cleanErrorMessage(e.message || 'Failed to clone event')); }
		finally { saving = false; }
	}
</script>

{#if open}
	<div
		use:modal={{ onClose: handleEscape, closeOnEscape: !saving, disabled: saving }}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-3"
		role="dialog"
		aria-modal="true"
		aria-labelledby="clone-event-title"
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
		<div class="custom-scrollbar relative z-10 max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
			<!-- Header -->
			<div class="mb-1 flex items-start justify-between">
				<img src="/clone event.svg" alt="" class="h-12 w-12" />
				<button type="button" aria-label="Close" disabled={saving} on:click={close} class="flex h-7 w-7 items-center justify-center rounded-full bg-[#EBECED] disabled:opacity-50">
					<Icon icon="mdi:close" class="text-base text-gray-600" />
				</button>
			</div>
			<h2 id="clone-event-title" class="text-lg font-semibold text-gray-900">Clone Event</h2>
			<p class="text-sm text-gray-400">{eventTitle}</p>
			<p class="mt-1 text-xs text-gray-500">Everything except the attendee list and event Marketing will be copied over.</p>

			<!-- Collection -->
			<div class="mt-4">
				<p id="clone-event-collection-label" class="mb-1 block text-xs font-medium text-gray-600">Calendar</p>
				<div class="flex items-center gap-2">
					{#if collectionsError}
						<InlineRetry class="flex-1" compact message="Collections couldn't be loaded." onRetry={loadCollections} />
					{:else}
					<div class="relative flex-1" use:clickOutside={() => (showCollectionDropdown = false)}>
						<button type="button" on:click={() => (showCollectionDropdown = !showCollectionDropdown)}
							aria-labelledby="clone-event-collection-label"
							aria-haspopup="listbox"
							aria-expanded={showCollectionDropdown}
							class="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700">
							<span class="flex items-center gap-2">
								<img src="/tech-icon.svg" alt="" class="h-4 w-4" />
								{selectedCollection?.name || 'Choose'}
							</span>
							<Icon icon="mdi:chevron-down" class="text-lg text-gray-400" />
						</button>
						{#if showCollectionDropdown}
							<div class="absolute left-0 z-10 mt-1 w-full rounded-lg border bg-white shadow-lg">
								{#each collections as col}
									<button type="button" on:click={() => { selectedCollectionId = col._id || col.id; showCollectionDropdown = false; }}
										class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50">
										<img src="/tech-icon.svg" alt="" class="h-4 w-4" />
										{col.name}
									</button>
								{/each}
							</div>
						{/if}
					</div>
					{/if}
					<!-- Visibility toggle -->
					<div class="relative" use:clickOutside={() => (showVisibilityDropdown = false)}>
						<button type="button" on:click={() => (showVisibilityDropdown = !showVisibilityDropdown)}
							aria-label="Visibility: {visibility === 'PUBLIC' ? 'Public' : 'Private'}"
							aria-haspopup="true"
							aria-expanded={showVisibilityDropdown}
							class="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50">
							<Icon icon={visibility === 'PUBLIC' ? 'mdi:earth' : 'mdi:lock-outline'} class="text-lg" />
						</button>
						{#if showVisibilityDropdown}
							<div class="absolute right-0 z-10 mt-1 w-56 rounded-lg border bg-white p-2 shadow-lg">
								<button type="button" on:click={() => { visibility = 'PUBLIC'; showVisibilityDropdown = false; }}
									class="flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-gray-50 {visibility === 'PUBLIC' ? 'bg-gray-50' : ''}">
									<Icon icon="mdi:earth" class="mt-0.5 text-base text-gray-500" />
									<div>
										<p class="text-sm font-medium">Public</p>
										<p class="text-xs text-gray-400">Shown on your calendar and eligible to be featured.</p>
									</div>
									{#if visibility === 'PUBLIC'}<Icon icon="mdi:check" class="ml-auto text-base" />{/if}
								</button>
								<button type="button" on:click={() => { visibility = 'PRIVATE'; showVisibilityDropdown = false; }}
									class="flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-gray-50 {visibility === 'PRIVATE' ? 'bg-gray-50' : ''}">
									<Icon icon="mdi:lock-outline" class="mt-0.5 text-base text-gray-500" />
									<div>
										<p class="text-sm font-medium">Private</p>
										<p class="text-xs text-gray-400">Unlisted. Only people with the link can register.</p>
									</div>
									{#if visibility === 'PRIVATE'}<Icon icon="mdi:check" class="ml-auto text-base" />{/if}
								</button>
							</div>
						{/if}
					</div>
				</div>
			</div>

			<!-- Date & Time -->
			<div class="mt-4">
				<p id="clone-event-time-label" class="mb-1 block text-xs font-medium text-gray-600">New Time</p>
				<div class="flex items-center gap-2" role="group" aria-labelledby="clone-event-time-label">
					<div class="relative" use:clickOutside={() => (openDatePicker = false)}>
						<button type="button" on:click={() => (openDatePicker = !openDatePicker)}
							class="rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700">
							{formatDate(startDate)}
						</button>
						<DatePickerModal open={openDatePicker} bind:selectedDate={startDate} />
					</div>
					<div class="relative" use:clickOutside={() => (openTimePicker = false)}>
						<button type="button" on:click={() => (openTimePicker = !openTimePicker)}
							class="rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700">
							{startTime}
						</button>
						<TimeModal open={openTimePicker} bind:selectedTime={startTime} />
					</div>
				</div>
			</div>

			<!-- Timezone -->
			<div class="mt-3 flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-500">
				<span class="text-xs text-gray-400">{tzOffset}</span>
				<span>{timeZone.split('/').pop()?.replace(/_/g, ' ')}</span>
			</div>

			<button type="button" on:click={handleClone} disabled={saving}
				class="mt-4 w-full rounded-lg bg-gray-900 py-3 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50">
				{saving ? 'Cloning...' : 'Clone Event'}
			</button>
		</div>
	</div>
{/if}
