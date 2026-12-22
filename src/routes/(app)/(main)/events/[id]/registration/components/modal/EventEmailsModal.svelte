<!--
	Automated event emails — the countdown reminders, the event-day pass and
	the post-event thank-you.

	Distinct from the blast composer next door: nothing here is sent by hand.
	The organizer picks WHICH automatic emails go out and, optionally, what they
	say; a scheduler does the rest. That is why every row shows its send state —
	once a reminder has gone out it can no longer be edited, and pretending
	otherwise would let someone "change" an email that is already in inboxes.

	The three sections are ordered the way the event happens: before, on the
	day, after. The middle one is the odd one out — a reminder and a thank-you
	are the same message to everybody, whereas the event-day pass sends each
	attendee their own QR code and passcode. That is why its "Sent" caption can
	report a count that is lower than the guest list: anyone whose credentials
	could not be resolved is skipped rather than mailed an empty pass, and the
	organizer needs to know that happened while there is still time to fix it.
-->
<script lang="ts">
	import {
		getEventEmailSettings,
		sendEventDayPassNow,
		sendThankYouNow,
		updateEventEmailSettings,
		type EventDayPassOffsetChoice,
		type EventDayPassStatus,
		type EventEmailSettings,
		type ReminderCatalogEntry,
		type ReminderSlot,
		type ThankYouStatus
	} from '$lib/services/eventEmailSettings.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';

	export let open = false;
	export let eventId = '';
	export let eventTitle = '';
	/** Event start, so a reminder that could never fire is shown as such. */
	export let eventStart: string | null = null;

	const dispatch = createEventDispatcher<{ saved: EventEmailSettings }>();

	let loading = false;
	let saving = false;
	let error = '';
	/**
	 * A failed load gets its own state: the form below it would otherwise show
	 * defaults, and saving those would overwrite the organizer's real settings.
	 */
	let loadError = '';
	/** The post-save status refresh failed, so the caption may be out of date. */
	let thankYouStatusError = false;
	let refreshingStatus = false;
	let successMsg = '';

	let settings: EventEmailSettings | null = null;
	let catalog: ReminderCatalogEntry[] = [];
	let passCatalog: EventDayPassOffsetChoice[] = [];

	// Local working copy — nothing is written until the organizer saves.
	let remindersEnabled = true;
	let slots: ReminderSlot[] = [];
	let expandedKey: string | null = null;
	let thankYouEnabled = true;
	let thankYouMessage = '';
	let thankYouStatus: ThankYouStatus | null = null;
	let sendingThankYou = false;

	// Event-day pass.
	let passEnabled = true;
	let passOffset = 180;
	let passMessage = '';
	let passStatus: EventDayPassStatus | null = null;
	let sendingPass = false;

	let loadedFor = '';
	$: if (open && eventId && loadedFor !== eventId) {
		loadedFor = eventId;
		load();
	}
	$: if (!open) loadedFor = '';

	$: startMs = eventStart ? new Date(eventStart).getTime() : NaN;

	async function load() {
		loading = true;
		error = '';
		loadError = '';
		thankYouStatusError = false;
		successMsg = '';
		try {
			const data = await getEventEmailSettings(eventId);
			settings = data.settings;
			catalog = data.reminderCatalog ?? [];
			passCatalog = data.eventDayPassCatalog ?? [];
			remindersEnabled = data.settings.remindersEnabled;
			slots = (data.settings.reminders ?? []).map((s) => ({ ...s }));
			thankYouEnabled = data.settings.thankYou?.enabled ?? true;
			thankYouMessage = data.settings.thankYou?.customMessage ?? '';
			thankYouStatus = data.thankYouStatus ?? null;
			passEnabled = data.settings.eventDayPass?.enabled ?? true;
			passOffset = data.settings.eventDayPass?.offsetMinutes ?? 180;
			passMessage = data.settings.eventDayPass?.customMessage ?? '';
			passStatus = data.eventDayPassStatus ?? null;
		} catch (e: any) {
			loadError = e?.message || 'Could not load these settings';
		} finally {
			loading = false;
		}
	}

	async function refreshThankYouStatus() {
		refreshingStatus = true;
		try {
			const d = await getEventEmailSettings(eventId);
			thankYouStatus = d.thankYouStatus ?? thankYouStatus;
			// One GET already carries both states; fetching it twice after a save
			// would be two round trips for one answer.
			passStatus = d.eventDayPassStatus ?? passStatus;
			thankYouStatusError = false;
		} catch (e) {
			reportNonFatal('event-emails:thank-you-status', e, { eventId });
			thankYouStatusError = true;
		} finally {
			refreshingStatus = false;
		}
	}

	function close() {
		if (!saving && !sendingThankYou && !sendingPass) open = false;
	}

	function formatWhen(iso: string | null): string {
		if (!iso) return '';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}

	/** One line under "Thank-you email" that says exactly where it stands. */
	$: thankYouCaption = (() => {
		const s = thankYouStatus;
		if (!s) return 'Goes out an hour after the event ends.';
		switch (s.state) {
			case 'SENT':
				return 'Sent to everyone who attended.';
			case 'UNAVAILABLE':
				return "Not sent — the event was cancelled or archived.";
			case 'OFF':
				return s.canSendNow
					? 'Switched off. You can still send it now.'
					: 'Switched off — nothing will be sent.';
			case 'DUE':
				return 'Going out in the next few minutes.';
			case 'MISSED':
				return s.canSendNow
					? "The automatic send didn't go out. Send it now — your attendees will still get it."
					: 'The window to send this has closed.';
			case 'SCHEDULED':
			default:
				return s.scheduledFor
					? `Goes out ${formatWhen(s.scheduledFor)} — an hour after the event ends.`
					: 'Goes out an hour after the event ends.';
		}
	})();

	$: passOffsetLabel =
		passCatalog.find((c) => c.offsetMinutes === passOffset)?.label ??
		`${Math.round(passOffset / 60)} hours before`;

	/** One line under "Event-day pass" that says exactly where it stands. */
	$: passCaption = (() => {
		const s = passStatus;
		const lead = passOffsetLabel.toLowerCase();
		if (!s) return `Goes out ${lead} the event starts.`;
		switch (s.state) {
			case 'SENT': {
				const n = s.recipientCount ?? settings?.eventDayPass?.recipientCount ?? 0;
				const skipped = s.skippedCount ?? settings?.eventDayPass?.skippedCount ?? 0;
				// A partial send is stated plainly. "Sent" over a number that quietly
				// excluded nine people is the kind of thing nobody finds out until
				// those nine are at the door.
				return skipped > 0
					? `Sent to ${n}. ${skipped} had no usable pass and ${skipped === 1 ? 'was' : 'were'} skipped — check those registrations.`
					: `Sent to ${n} attendee${n === 1 ? '' : 's'}.`;
			}
			case 'UNAVAILABLE':
				// Also covers online-only events, which have no venue to arrive at
				// and whose join link the countdown reminder delivers instead.
				return "Not sent — this only applies to events with a venue, and to events that haven't been cancelled or finished.";
			case 'OFF':
				return s.canSendNow
					? 'Switched off. You can still send it now.'
					: 'Switched off — attendees keep the pass in their confirmation email.';
			case 'DUE':
				return 'Going out in the next few minutes.';
			case 'MISSED':
				return s.canSendNow
					? "The automatic send didn't go out. Send it now, before people start arriving."
					: 'The window for this has closed.';
			case 'SCHEDULED':
			default:
				// `scheduledFor` was computed from the SAVED offset. Once the
				// organizer picks a different lead time, showing both would state
				// an absolute time that contradicts the lead beside it — so the
				// absolute time is dropped until the two agree again.
				return s.scheduledFor && s.offsetMinutes === passOffset
					? `Goes out ${formatWhen(s.scheduledFor)} — ${lead} the event starts.`
					: `Goes out ${lead} the event starts.`;
		}
	})();

	async function handleSendPassNow() {
		sendingPass = true;
		error = '';
		successMsg = '';
		try {
			const result = await sendEventDayPassNow(eventId, passMessage.trim() || null);
			settings = result.settings;
			passEnabled = result.settings.eventDayPass?.enabled ?? true;
			passStatus = result.eventDayPassStatus;
			successMsg = result.message || 'Event-day pass sent';
			dispatch('saved', result.settings);
			setTimeout(() => (successMsg = ''), 5000);
		} catch (e: any) {
			error = e?.message || 'Could not send the event-day pass';
			// A large guest list can take longer than the gateway will wait, and
			// the send carries on server-side after the socket is dropped. Re-read
			// the status so a send that actually succeeded is not reported as a
			// failure the organizer might try to repeat.
			await refreshThankYouStatus();
			if (passStatus?.state === 'SENT') error = '';
		} finally {
			sendingPass = false;
		}
	}

	async function handleSendThankYouNow() {
		sendingThankYou = true;
		error = '';
		successMsg = '';
		try {
			const result = await sendThankYouNow(eventId, thankYouMessage.trim() || null);
			settings = result.settings;
			thankYouEnabled = result.settings.thankYou?.enabled ?? true;
			thankYouStatus = result.thankYouStatus;
			successMsg = result.message || 'Thank-you email sent';
			dispatch('saved', result.settings);
			setTimeout(() => (successMsg = ''), 3500);
		} catch (e: any) {
			error = e?.message || 'Could not send the thank-you email';
		} finally {
			sendingThankYou = false;
		}
	}

	function labelFor(key: string): string {
		return catalog.find((c) => c.key === key)?.label ?? key;
	}

	/**
	 * A reminder whose moment has already passed can never fire, so it is shown
	 * disabled rather than as a toggle that quietly does nothing.
	 */
	function isPast(slot: ReminderSlot): boolean {
		if (!Number.isFinite(startMs)) return false;
		return Date.now() > startMs - slot.offsetMinutes * 60_000;
	}

	function toggleSlot(slot: ReminderSlot) {
		if (slot.sentAt || isPast(slot)) return;
		slot.enabled = !slot.enabled;
		slots = slots;
	}

	async function save() {
		saving = true;
		error = '';
		successMsg = '';
		try {
			const updated = await updateEventEmailSettings(eventId, {
				remindersEnabled,
				reminders: slots.map((s) => ({
					key: s.key,
					enabled: s.enabled,
					customMessage: s.customMessage?.trim() || null
				})),
				eventDayPass: {
					enabled: passEnabled,
					offsetMinutes: passOffset,
					customMessage: passMessage.trim() || null
				},
				thankYou: { enabled: thankYouEnabled, customMessage: thankYouMessage.trim() || null }
			});
			settings = updated;
			successMsg = 'Saved';
			dispatch('saved', updated);
			setTimeout(() => (successMsg = ''), 2500);
			// The toggle moves the thank-you between "scheduled" and "off", so the
			// server-computed status is refreshed rather than guessed locally. If
			// that fails the caption says so instead of showing the old state.
			refreshThankYouStatus();
		} catch (e: any) {
			error = e?.message || 'Could not save these settings';
		} finally {
			saving = false;
		}
	}

	$: activeCount = remindersEnabled ? slots.filter((s) => s.enabled).length : 0;
</script>

{#if open}
	<div
		use:modal={{
			onClose: close,
			closeOnEscape: !saving && !sendingThankYou && !sendingPass,
			disabled: saving || sendingThankYou || sendingPass
		}}
		class="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:px-3 sm:py-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="event-emails-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={saving || sendingThankYou || sendingPass}
			on:click={close}
		></button>
		<div
			class="relative z-10 flex h-[100dvh] w-full flex-col bg-white shadow-xl sm:h-full sm:max-h-[92vh] sm:max-w-2xl sm:rounded-2xl"
		>
			<!-- Header -->
			<div class="flex items-center justify-between gap-2 border-b border-gray-200 px-4 py-3.5 sm:px-6">
				<div class="flex min-w-0 items-center gap-3">
					<div
						class="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F2E4F8] sm:flex"
					>
						<Icon icon="mdi:bell-ring-outline" class="h-5 w-5 text-[#AB46DD]" />
					</div>
					<div class="min-w-0">
						<h2 id="event-emails-modal-title" class="truncate text-base font-semibold text-gray-900">Event emails</h2>
						<p class="truncate text-xs text-[#A5A6A6]">
							Sent automatically for {eventTitle || 'this event'}
						</p>
					</div>
				</div>
				<button
					type="button"
					class="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EBECED] after:absolute after:-inset-1.5"
					disabled={saving || sendingThankYou || sendingPass}
					on:click={close}
					aria-label="Close"
				>
					<Icon icon="mdi:close" class="text-lg text-gray-700" />
				</button>
			</div>

			<div class="custom-scrollbar flex-1 overflow-y-auto px-4 py-4 sm:px-6">
				{#if loading}
					<div class="space-y-3">
						{#each Array(4) as _}
							<div class="h-[68px] animate-pulse rounded-xl bg-gray-100"></div>
						{/each}
					</div>
				{:else if loadError}
					<InlineRetry
						message="Couldn't load your event email settings"
						detail={loadError}
						onRetry={load}
					/>
				{:else}
					<!-- ── Reminders ──────────────────────────────────────────── -->
					<div class="mb-6">
						<div class="mb-3 flex items-start justify-between gap-3">
							<div>
								<h3 class="text-sm font-semibold text-gray-900">Countdown reminders</h3>
								<p class="mt-0.5 text-xs text-[#A5A6A6]">
									Sent to everyone attending. {activeCount === 0
										? 'None are switched on.'
										: `${activeCount} switched on.`}
								</p>
							</div>
							<button
								type="button"
								role="switch"
								aria-checked={remindersEnabled}
								aria-label="All reminders"
								on:click={() => (remindersEnabled = !remindersEnabled)}
								class="relative mt-0.5 h-6 w-10 flex-shrink-0 cursor-pointer rounded-full transition-colors duration-300 after:absolute after:-inset-2.5"
								class:bg-gray-300={!remindersEnabled}
								class:bg-[#131517]={remindersEnabled}
							>
								<span
									class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
									class:translate-x-4={remindersEnabled}
								></span>
							</button>
						</div>

						<div class="space-y-2" class:opacity-50={!remindersEnabled}>
							{#each slots as slot (slot.key)}
								{@const sent = Boolean(slot.sentAt)}
								{@const past = isPast(slot)}
								{@const locked = sent || past || !remindersEnabled}
								<div class="rounded-xl border border-gray-100 bg-[#FDFDFD] shadow-sm">
									<div class="flex items-center gap-3 px-4 py-3">
										<div class="min-w-0 flex-1">
											<p class="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-800">
												{labelFor(slot.key)}
												{#if sent}
													<span
														class="rounded-full bg-[#E3F4E1] px-2 py-0.5 text-[10px] font-medium text-[#3CBD2C]"
													>
														Sent{slot.recipientCount ? ` · ${slot.recipientCount}` : ''}
													</span>
												{:else if past}
													<span
														class="rounded-full bg-[#EBECED] px-2 py-0.5 text-[10px] font-medium text-[#8A8B95]"
													>
														Window passed
													</span>
												{/if}
											</p>
											<p class="mt-0.5 truncate text-xs text-[#B9BABA]">
												{slot.customMessage
													? slot.customMessage
													: 'Uses the default reminder wording.'}
											</p>
										</div>

										{#if !sent && !past}
											<button
												type="button"
												on:click={() =>
													(expandedKey = expandedKey === slot.key ? null : slot.key)}
												class="relative flex-shrink-0 rounded-lg p-1.5 text-[#A5A6A6] transition hover:bg-gray-100 hover:text-gray-700 after:absolute after:inset-x-0 after:-inset-y-2"
												aria-label="Edit message for {labelFor(slot.key)}"
												aria-expanded={expandedKey === slot.key}
											>
												<Icon
													icon="mdi:pencil-outline"
													class="text-base {expandedKey === slot.key ? 'text-gray-800' : ''}"
												/>
											</button>
										{/if}

										<!-- Disabled when it can no longer change (sent, window
										     passed, or all reminders off), matching how it looks. -->
										<button
											type="button"
											role="switch"
											aria-checked={slot.enabled}
											aria-label={labelFor(slot.key)}
											disabled={locked}
											on:click={() => toggleSlot(slot)}
											class="relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5 {locked
												? 'cursor-not-allowed opacity-60'
												: 'cursor-pointer'}"
											class:bg-gray-300={!slot.enabled}
											class:bg-[#131517]={slot.enabled}
										>
											<span
												class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
												class:translate-x-4={slot.enabled}
											></span>
										</button>
									</div>

									{#if expandedKey === slot.key && !sent && !past}
										<div class="border-t border-gray-100 px-4 py-3">
											<label
												for="reminder-msg-{slot.key}"
												class="mb-1.5 block text-xs font-medium text-[#666769]"
											>
												Your message <span class="font-normal text-gray-400">(optional)</span>
											</label>
											<textarea
												id="reminder-msg-{slot.key}"
												bind:value={slot.customMessage}
												rows="3"
												maxlength="600"
												placeholder="e.g. Doors open at 6pm — bring a photo ID for check-in."
												class="w-full resize-none rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 py-2 text-sm placeholder-gray-400 focus:border-gray-400 focus:outline-none"
											></textarea>
											<p class="mt-1 text-[11px] text-gray-400">
												Replaces the default wording. Leave it empty and we'll write it for you.
												The date, place and buttons are always included.
											</p>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					</div>

					<!-- ── Event-day pass ─────────────────────────────────────── -->
					<div class="mb-5">
						<h3 class="mb-3 text-sm font-semibold text-gray-900">On the day</h3>

						<div class="rounded-xl border border-gray-100 bg-[#FDFDFD] shadow-sm">
							<div class="flex items-center gap-3 px-4 py-3">
								<div
									class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#E8E6FB]"
								>
									<Icon icon="mdi:qrcode-scan" class="h-5 w-5 text-[#513BE2]" />
								</div>
								<div class="min-w-0 flex-1">
									<p class="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-800">
										Event-day pass
										{#if settings?.eventDayPass?.sentAt}
											<span
												class="rounded-full bg-[#E3F4E1] px-2 py-0.5 text-[10px] font-medium text-[#3CBD2C]"
											>
												Sent{settings.eventDayPass.recipientCount
													? ` · ${settings.eventDayPass.recipientCount}`
													: ''}
											</span>
										{:else if passStatus?.state === 'MISSED'}
											<span
												class="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[10px] font-medium text-[#B25E09]"
											>
												Not sent
											</span>
										{:else if passStatus?.state === 'DUE'}
											<span
												class="rounded-full bg-[#F2E4F8] px-2 py-0.5 text-[10px] font-medium text-[#AB46DD]"
											>
												Sending soon
											</span>
										{/if}
									</p>
									<p class="text-xs text-[#B9BABA]">{passCaption}</p>
								</div>
								<button
									type="button"
									role="switch"
									aria-checked={passEnabled}
									aria-label="Event-day pass"
									disabled={Boolean(settings?.eventDayPass?.sentAt)}
									on:click={() => {
										if (!settings?.eventDayPass?.sentAt) passEnabled = !passEnabled;
									}}
									class="relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5 {settings
										?.eventDayPass?.sentAt
										? 'cursor-not-allowed opacity-60'
										: 'cursor-pointer'}"
									class:bg-gray-300={!passEnabled}
									class:bg-[#131517]={passEnabled}
								>
									<span
										class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
										class:translate-x-4={passEnabled}
									></span>
								</button>
							</div>

							{#if passEnabled && !settings?.eventDayPass?.sentAt}
								<div class="border-t border-gray-100 px-4 py-3">
									<p class="mb-2 text-xs text-[#8A8B95]">
										Re-sends each attendee their own QR code and passcode, so they aren't
										hunting for the confirmation email at the door.
									</p>

									{#if passCatalog.length > 0}
										<span class="mb-1.5 block text-xs font-medium text-[#666769]">
											When it goes out
										</span>
										<div class="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Lead time">
											{#each passCatalog as choice (choice.offsetMinutes)}
												<button
													type="button"
													aria-pressed={passOffset === choice.offsetMinutes}
													on:click={() => (passOffset = choice.offsetMinutes)}
													class="rounded-lg border px-2.5 py-1.5 text-xs font-medium transition {passOffset ===
													choice.offsetMinutes
														? 'border-[#131517] bg-[#131517] text-white'
														: 'border-gray-200 bg-white text-[#666769] hover:border-gray-400'}"
												>
													{choice.label}
												</button>
											{/each}
										</div>
									{/if}

									<label for="pass-msg" class="mb-1.5 block text-xs font-medium text-[#666769]">
										Arrival instructions <span class="font-normal text-gray-400">(optional)</span>
									</label>
									<textarea
										id="pass-msg"
										bind:value={passMessage}
										rows="3"
										maxlength="600"
										placeholder="e.g. Doors open at 6. Use the Adeola Odeku entrance and have your pass ready."
										class="w-full resize-none rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 py-2 text-sm placeholder-gray-400 focus:border-gray-400 focus:outline-none"
									></textarea>
									<p class="mt-1 text-[11px] text-gray-400">
										Replaces the default wording. The QR code, passcode and event details are
										always included.
									</p>
								</div>
							{/if}

							{#if passStatus?.canSendNow && !settings?.eventDayPass?.sentAt}
								<div
									class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3"
								>
									<p class="text-xs text-[#8A8B95]">
										Send everyone their pass now — this can only be done once.
									</p>
									<button
										type="button"
										on:click={handleSendPassNow}
										disabled={sendingPass || sendingThankYou || saving || loading}
										class="flex items-center gap-1.5 rounded-lg bg-[#131517] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:bg-[#969798]"
									>
										{#if sendingPass}
											<Icon icon="mdi:loading" class="animate-spin text-sm" /> Sending…
										{:else}
											<Icon icon="mdi:send-outline" class="text-sm" /> Send now
										{/if}
									</button>
								</div>
							{/if}
						</div>
					</div>

					<!-- ── Thank-you ──────────────────────────────────────────── -->
					<div class="mb-2">
						<h3 class="mb-3 text-sm font-semibold text-gray-900">After the event</h3>

						<div class="rounded-xl border border-gray-100 bg-[#FDFDFD] shadow-sm">
							<div class="flex items-center gap-3 px-4 py-3">
								<div
									class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#FDE8F6]"
								>
									<Icon icon="mdi:heart-outline" class="h-5 w-5 text-[#DB3EC6]" />
								</div>
								<div class="min-w-0 flex-1">
									<p class="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-800">
										Thank-you email
										{#if settings?.thankYou?.sentAt}
											<span
												class="rounded-full bg-[#E3F4E1] px-2 py-0.5 text-[10px] font-medium text-[#3CBD2C]"
											>
												Sent{settings.thankYou.recipientCount
													? ` · ${settings.thankYou.recipientCount}`
													: ''}
											</span>
										{:else if thankYouStatus?.state === 'MISSED'}
											<span
												class="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[10px] font-medium text-[#B25E09]"
											>
												Not sent
											</span>
										{:else if thankYouStatus?.state === 'DUE'}
											<span
												class="rounded-full bg-[#F2E4F8] px-2 py-0.5 text-[10px] font-medium text-[#AB46DD]"
											>
												Sending soon
											</span>
										{/if}
									</p>
									{#if thankYouStatusError}
										<InlineRetry
											compact
											message="Saved, but the send status didn't refresh"
											retrying={refreshingStatus}
											onRetry={refreshThankYouStatus}
										/>
									{:else}
										<p class="text-xs text-[#B9BABA]">{thankYouCaption}</p>
									{/if}
								</div>
								<button
									type="button"
									role="switch"
									aria-checked={thankYouEnabled}
									aria-label="Thank-you email"
									disabled={Boolean(settings?.thankYou?.sentAt)}
									on:click={() => {
										if (!settings?.thankYou?.sentAt) thankYouEnabled = !thankYouEnabled;
									}}
									class="relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5 {settings
										?.thankYou?.sentAt
										? 'cursor-not-allowed opacity-60'
										: 'cursor-pointer'}"
									class:bg-gray-300={!thankYouEnabled}
									class:bg-[#131517]={thankYouEnabled}
								>
									<span
										class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
										class:translate-x-4={thankYouEnabled}
									></span>
								</button>
							</div>

							{#if thankYouEnabled && !settings?.thankYou?.sentAt}
								<div class="border-t border-gray-100 px-4 py-3">
									<label
										for="thankyou-msg"
										class="mb-1.5 block text-xs font-medium text-[#666769]"
									>
										A note from you <span class="font-normal text-gray-400">(optional)</span>
									</label>
									<textarea
										id="thankyou-msg"
										bind:value={thankYouMessage}
										rows="3"
										maxlength="600"
										placeholder="e.g. Thank you for making the room what it was. Photos are going up this week."
										class="w-full resize-none rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 py-2 text-sm placeholder-gray-400 focus:border-gray-400 focus:outline-none"
									></textarea>
									<p class="mt-1 text-[11px] text-gray-400">
										Quoted in the email under your name.
									</p>
								</div>
							{/if}

							{#if thankYouStatus?.canSendNow && !settings?.thankYou?.sentAt}
								<div
									class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3"
								>
									<p class="text-xs text-[#8A8B95]">
										Your event has ended. Send the thank-you to everyone who attended.
									</p>
									<button
										type="button"
										on:click={handleSendThankYouNow}
										disabled={sendingThankYou || sendingPass || saving || loading}
										class="flex items-center gap-1.5 rounded-lg bg-[#131517] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:bg-[#969798]"
									>
										{#if sendingThankYou}
											<Icon icon="mdi:loading" class="animate-spin text-sm" /> Sending…
										{:else}
											<Icon icon="mdi:send-outline" class="text-sm" /> Send now
										{/if}
									</button>
								</div>
							{/if}
						</div>
					</div>

					{#if error}
						<p class="mt-4 text-sm text-red-500">{error}</p>
					{/if}
				{/if}
			</div>

			<!-- Footer -->
			<div
				class="flex items-center gap-2 border-t border-gray-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6"
			>
				{#if successMsg}
					<span class="flex items-center gap-1.5 text-xs font-medium text-[#3CBD2C]">
						<Icon icon="mdi:check-circle" class="text-base" />
						{successMsg}
					</span>
				{/if}
				<div class="ml-auto flex items-center gap-2">
					<button
						type="button"
						on:click={close}
						disabled={saving || sendingThankYou || sendingPass}
						class="min-h-[44px] rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm text-[#626365] transition hover:bg-gray-50 disabled:opacity-50"
					>
						Close
					</button>
					<button
						type="button"
						on:click={save}
						disabled={saving || loading || Boolean(loadError)}
						class="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#131517] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:bg-[#969798]"
					>
						{#if saving}
							<Icon icon="mdi:loading" class="animate-spin text-base" /> Saving…
						{:else}
							Save changes
						{/if}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
