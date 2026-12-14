<script lang="ts">
	export let open: boolean = false;
	export let collectionId: string = '';
	import { addExternalEventToCollection, scrapeExternalEventUrl } from '$lib/services/event.services';
	import { modal } from '$lib/actions/modal';
	import { clickOutside } from '$lib/utils/constant';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount, tick } from 'svelte';
	import DatePickerModal from '../../../../create-event/components/DatePickerModal.svelte';
	import TimeModal from '../../../../create-event/components/TimeModal.svelte';
	import { buildZonedInstant } from '$lib/utils/eventTime';

	const dispatch = createEventDispatcher<{
		close: void;
		collection: void;
		added: void;
	}>();

	let sourceUrl = '';
	let eventName = '';
	let eventDescription = '';
	let eventLocation = '';
	let eventOrganizer = '';
	let eventType: 'VIRTUAL' | 'PHYSICAL' | 'HYBRID' = 'PHYSICAL';

	let openStartDatePickerModal = false;
	let openStartTimeModal = false;
	let openEndTimeModal = false;
	let startTime = '7:00 PM';
	let endTime = '10:00 PM';
	let startDate = new Date();
	let endDate = new Date();
	let locationName = '...';
	let timezone = '';

	let submitting = false;
	let submitError = '';
	let resolving = false;

	/** One close path for the backdrop, the × and Escape. */
	function close() {
		if (submitting) return;
		dispatch('close');
	}

	/** Escape collapses an open date/time picker first, then closes the dialog. */
	function handleEscape() {
		if (openStartDatePickerModal || openStartTimeModal || openEndTimeModal) {
			openStartDatePickerModal = false;
			openStartTimeModal = false;
			openEndTimeModal = false;
			return;
		}
		close();
	}

	function formatDate(date: Date) {
		return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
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
		const explicit = timezone;
		if (explicit) return String(explicit);
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
		} catch {
			return 'UTC';
		}
	}

	let resolveError = '';

	async function handleResolveUrl() {
		if (!sourceUrl.trim()) return;
		resolving = true;
		resolveError = '';
		try {
			const data = await scrapeExternalEventUrl(sourceUrl.trim());
			if (data.title) eventName = data.title;
			if (data.description) eventDescription = data.description;
			if (data.location) eventLocation = data.location;
			if (data.siteName) eventOrganizer = data.siteName;
			if (data.startDate) {
				const d = new Date(data.startDate);
				if (!isNaN(d.getTime())) {
					startDate = d;
					startTime = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
				}
			}
			if (data.endDate) {
				const d = new Date(data.endDate);
				if (!isNaN(d.getTime())) {
					endDate = d;
					endTime = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
				}
			}
		} catch (e: any) {
			resolveError = e.message ?? 'Could not fetch event details from URL';
		} finally {
			resolving = false;
		}
	}

	async function handleSubmit() {
		if (!eventName.trim()) { submitError = 'Event name is required'; return; }
		submitting = true;
		submitError = '';
		try {
			await addExternalEventToCollection(collectionId, {
				title: eventName.trim(),
				description: eventDescription.trim() || undefined,
				startDateTime: buildDateTime(startDate, startTime),
				endDateTime: buildDateTime(endDate, endTime),
				timeZone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
				eventType,
				location: eventLocation || undefined,
				organizerName: eventOrganizer || undefined,
				sourceUrl: sourceUrl || undefined,
			});
			dispatch('added');
		} catch (e: any) {
			submitError = e.message ?? 'Failed to add event';
		} finally {
			submitting = false;
		}
	}

	function reset() {
		sourceUrl = ''; eventName = ''; eventDescription = ''; eventLocation = '';
		eventOrganizer = ''; submitError = '';
	}

	$: if (!open) reset();

	onMount(() => {
		timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (navigator.geolocation) {
			navigator.geolocation.getCurrentPosition(async (pos) => {
				const off = -(new Date().getTimezoneOffset() / 60);
				timezone = `GMT${off >= 0 ? '+' : ''}${String(Math.abs(off)).padStart(2, '0')}:00`;
				try {
					const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}&format=json`);
					const data = await res.json();
					locationName = data.address.city || data.address.town || data.address.state || 'Unknown';
				} catch { locationName = 'Unknown'; }
			});
		}
	});
</script>

{#if open}
	<div
		use:modal={{
			onClose: handleEscape,
			closeOnEscape: !submitting,
			disabled: submitting,
			initialFocus: '#external-event-url'
		}}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-labelledby="external-event-title"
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
					<h2 id="external-event-title" class="text-base font-medium">Add External Event</h2>
				</div>
			</div>

			<div class="custom-scrollbar flex-1 overflow-y-auto p-4 space-y-4" style="max-height: 75vh;">
				<!-- Source URL -->
				<div>
					<label for="external-event-url" class="mb-1 block text-sm font-medium text-[#666769]">External Event URL</label>
					<div class="flex gap-2">
						<input id="external-event-url" type="url" bind:value={sourceUrl}
							placeholder="https://eventbrite.com/e/some-event"
							aria-describedby="external-event-url-hint"
							class="flex-1 rounded-md border px-3 py-2 text-sm placeholder-[#C8C9C9] focus:outline-none" />
						<button type="button" on:click={handleResolveUrl} disabled={resolving || !sourceUrl.trim()}
							class="rounded-md bg-[#333537] px-4 py-2 text-sm text-white disabled:opacity-50">
							{resolving ? '...' : 'Fetch'}
						</button>
					</div>
					<p id="external-event-url-hint" class="mt-1 text-xs text-gray-400">Paste a link and we'll try to extract event details.</p>
					{#if resolveError}
						<p class="mt-1 text-xs text-red-500" role="alert">{resolveError}</p>
					{/if}
				</div>

				<!-- Event Name -->
				<div>
					<label for="external-event-name" class="mb-1 block text-sm font-medium text-[#666769]">Event Name *</label>
					<input id="external-event-name" type="text" bind:value={eventName} placeholder="Happy Hour Drinks"
						required
						class="w-full rounded-md border px-3 py-2 text-sm focus:outline-none" />
				</div>

				<!-- Description -->
				<div>
					<label for="external-event-description" class="mb-1 block text-sm font-medium text-[#666769]">Description</label>
					<textarea id="external-event-description" bind:value={eventDescription} rows="3" placeholder="Brief description..."
						class="w-full resize-none rounded-md border px-3 py-2 text-sm focus:outline-none"></textarea>
				</div>

				<!-- Event Type -->
				<div>
					<p id="external-event-type-label" class="mb-1 block text-sm font-medium text-[#666769]">Event Type</p>
					<div class="flex gap-2" role="group" aria-labelledby="external-event-type-label">
						{#each (['PHYSICAL', 'VIRTUAL', 'HYBRID'] as const) as t}
							<button type="button" on:click={() => (eventType = t)}
								aria-pressed={eventType === t}
								class="rounded-md border px-3 py-1.5 text-sm transition {eventType === t ? 'border-black bg-black text-white' : 'bg-white text-gray-600'}">
								{t.charAt(0) + t.slice(1).toLowerCase()}
							</button>
						{/each}
					</div>
				</div>

				<!-- Location -->
				<div>
					<label for="external-event-location" class="mb-1 block text-sm font-medium text-[#666769]">Location</label>
					<input id="external-event-location" type="text" bind:value={eventLocation} placeholder="Venue name or meeting link"
						class="w-full rounded-md border px-3 py-2 text-sm focus:outline-none" />
				</div>

				<!-- Organizer -->
				<div>
					<label for="external-event-organizer" class="mb-1 block text-sm font-medium text-[#666769]">Organizer</label>
					<input id="external-event-organizer" type="text" bind:value={eventOrganizer} placeholder="Organizer name"
						class="w-full rounded-md border px-3 py-2 text-sm focus:outline-none" />
				</div>

				<!-- Date & Time -->
				<div>
					<p id="external-event-time-label" class="mb-1 block text-sm font-medium text-[#666769]">Event Time</p>
					<div class="flex w-full flex-col rounded-[9.75px] bg-white sm:max-w-[280px]" role="group" aria-labelledby="external-event-time-label">
						<div class="relative w-full pt-1 pl-3" use:clickOutside={() => (openStartDatePickerModal = false)}>
							<button type="button" on:click={() => (openStartDatePickerModal = !openStartDatePickerModal)}
								aria-label="Start date: {formatDate(startDate)}"
								aria-expanded={openStartDatePickerModal}
								class="h-[32px] w-[115px] rounded-sm p-1 text-sm transition hover:bg-[#E4E5E5]">
								{formatDate(startDate)}
							</button>
							<DatePickerModal open={openStartDatePickerModal} bind:selectedDate={startDate} />
						</div>
						<div class="mt-2 flex w-full pl-3">
							<div class="relative mb-2 w-full text-sm" use:clickOutside={() => (openStartTimeModal = false)}>
								<button type="button" on:click={() => (openStartTimeModal = !openStartTimeModal)}
									aria-label="Start time: {startTime}"
									aria-expanded={openStartTimeModal}
									class="w-full text-sm font-semibold"><span class="block w-fit px-1">{startTime}</span></button>
								<TimeModal open={openStartTimeModal} bind:selectedTime={startTime} />
							</div>
							<span class="mb-2 px-1 text-sm text-gray-300" aria-hidden="true">—</span>
							<div class="relative mb-2 w-full text-sm" use:clickOutside={() => (openEndTimeModal = false)}>
								<button type="button" on:click={() => (openEndTimeModal = !openEndTimeModal)}
									aria-label="End time: {endTime}"
									aria-expanded={openEndTimeModal}
									class="w-full pr-4 text-sm font-semibold"><span class="ml-auto block w-fit">{endTime}</span></button>
								<TimeModal open={openEndTimeModal} bind:selectedTime={endTime} referenceTime={startTime} />
							</div>
						</div>
						<div class="flex w-full gap-2 rounded-b-[9.75px] border-t px-3 py-3 text-xs text-[#636466]">
							<Icon icon="mdi:earth" class="h-4 w-4" />
							<span>{timezone} · {locationName}</span>
						</div>
					</div>
				</div>

				{#if submitError}
					<p class="text-sm text-red-500" role="alert">{submitError}</p>
				{/if}

				<button type="button" on:click={handleSubmit} disabled={submitting}
					class="w-full rounded-md bg-[#333537] py-3 text-sm text-white disabled:opacity-50">
					{submitting ? 'Adding...' : 'Add Event to Collection'}
				</button>
				<p class="text-center text-xs text-gray-400">
					External events are created as live events and can be managed from the event page.
				</p>
			</div>
		</div>
	</div>
{/if}
