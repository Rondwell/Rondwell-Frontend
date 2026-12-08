<script lang="ts">
	import { goto } from '$app/navigation';
	import { onDestroy, onMount } from 'svelte';
	import Icon from '@iconify/svelte';
	import AddToCalendarMenu from '$lib/components/AddToCalendarMenu.svelte';
	import {
		nudgeOrganizerForApproval,
		selfWithdrawRegistration,
		type ViewerEventStatus
	} from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import type { Color } from '$lib/utils/colors';
	import { formatDateInZone, formatInZone } from '$lib/utils/eventTime';

	export let viewerStatus: ViewerEventStatus;
	export let event: any;
	export let eventId: string;
	export let eventSlug: string = '';
	export let themeColor: Color;
	export let organizerEmail: string = '';
	export let onResumePayment: () => void = () => {};
	export let onRefresh: () => Promise<void> | void = () => {};
	export let onRegisterAnother: () => void = () => {};

	let showPassDetails = false;
	let nudging = false;
	let withdrawing = false;
	let confirmWithdraw = false;
	let nowMs = Date.now();
	let countdownTimer: ReturnType<typeof setInterval> | null = null;

	onMount(() => {
		countdownTimer = setInterval(() => {
			nowMs = Date.now();
		}, 60_000);
	});

	onDestroy(() => {
		if (countdownTimer) clearInterval(countdownTimer);
	});

	$: basePath = eventSlug ? `/e/${eventSlug}` : `/event-page/${eventId}`;
	$: agendaUrl = `${basePath}/agenda`;
	$: participantUrl = `${basePath}/participant`;
	$: memoriesUrl = `${basePath}/memories`;
	$: communityUrl = `${basePath}/community`;
	$: eventZone = (event?.timeZone as string) || 'UTC';
	$: hasAgenda = Boolean(viewerStatus?.agenda?.hasAgenda);
	$: nextSession = viewerStatus?.agenda?.nextSession ?? null;

	$: canNudgeAtMs = viewerStatus?.canNudgeAt ? new Date(viewerStatus.canNudgeAt).getTime() : 0;
	$: cooldownRemainingLabel = (() => {
		if (!canNudgeAtMs || canNudgeAtMs <= nowMs) return '';
		const diffMin = Math.ceil((canNudgeAtMs - nowMs) / 60_000);
		if (diffMin >= 60) {
			const hrs = Math.ceil(diffMin / 60);
			return `next nudge in ${hrs}h`;
		}
		return `next nudge in ${diffMin}m`;
	})();

	$: canNudgeEffective =
		viewerStatus?.status === 'UNAPPROVED' &&
		!viewerStatus?.nudgeLimitReached &&
		(!canNudgeAtMs || canNudgeAtMs <= nowMs);

	$: participantRoleLabel =
		viewerStatus?.participantRole === 'SPEAKER'
			? 'Speaker'
			: viewerStatus?.participantRole === 'EXHIBITOR'
				? 'Exhibitor'
				: viewerStatus?.participantRole === 'VENDOR'
					? 'Vendor'
					: '';

	function formatShortDateTime(iso: string | null | undefined): string {
		if (!iso) return '';
		const d = formatDateInZone(iso, eventZone, { month: 'short', day: 'numeric' });
		const t = formatInZone(iso, eventZone, { hour: 'numeric', minute: '2-digit', hour12: true });
		return `${d}, ${t}`;
	}

	function copyPasscode() {
		if (!viewerStatus?.eventPasscode) return;
		navigator.clipboard
			?.writeText(viewerStatus.eventPasscode)
			.then(() => toast.success('Event passcode copied!'))
			.catch(() => toast.error('Could not copy passcode'));
	}

	async function handleNudge() {
		if (nudging || !canNudgeEffective) return;
		nudging = true;
		try {
			const res = await nudgeOrganizerForApproval(eventId);
			viewerStatus = {
				...viewerStatus,
				lastNudgedAt: res.lastNudgedAt,
				canNudgeAt: res.canNudgeAt,
				canNudgeNow: false,
				nudgeCount: res.nudgeCount,
				nudgeLimitReached: res.nudgeLimitReached
			};
			toast.success('Organizer has been notified about your pending approval.');
		} catch (e: any) {
			toast.error(e?.message || 'Unable to notify organizer right now.');
			await onRefresh();
		} finally {
			nudging = false;
		}
	}

	async function handleWithdraw() {
		if (withdrawing) return;
		withdrawing = true;
		try {
			await selfWithdrawRegistration(eventId);
			toast.success('Your registration request has been withdrawn.');
			confirmWithdraw = false;
			await onRefresh();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to withdraw registration');
		} finally {
			withdrawing = false;
		}
	}
</script>

<div class="flex flex-col gap-3 px-5 pb-5 pt-4">
	{#if viewerStatus.participantRole}
		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
			style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle};"
		>
			<div class="flex items-center gap-2.5">
				<span
					class="flex size-7 items-center justify-center rounded-full"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				>
					<Icon
						icon={viewerStatus.participantRole === 'SPEAKER'
							? 'mdi:microphone-outline'
							: 'mdi:storefront-outline'}
						class="text-base"
					/>
				</span>
				<div>
					<p class="text-xs font-semibold" style="color: {themeColor.text};">
						You're {viewerStatus.participantRole === 'EXHIBITOR' ? 'an' : 'a'} {participantRoleLabel} for this event
					</p>
					{#if viewerStatus.participantStatus}
						<p class="text-[11px]" style="color: {themeColor.lightText};">
							Status: {viewerStatus.participantStatus.replace(/_/g, ' ')}
						</p>
					{/if}
				</div>
			</div>
			<button
				class="rounded-lg px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
				style="background-color: {themeColor.cover}; color: {themeColor.text}; border: 1px solid {themeColor.toggle};"
				on:click={() => goto(viewerStatus.participantRole === 'SPEAKER' && hasAgenda ? agendaUrl : participantUrl)}
			>
				{viewerStatus.participantRole === 'SPEAKER' && hasAgenda ? 'View Schedule' : 'Participant Portal'}
			</button>
		</div>
	{/if}

	{#if viewerStatus.status === 'ATTENDING' || viewerStatus.status === 'CHECKED_IN'}
		{@const isCheckedIn = viewerStatus.status === 'CHECKED_IN'}
		<div
			class="rounded-xl border p-4"
			style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
		>
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="flex items-center gap-2.5">
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-full"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						<Icon icon={isCheckedIn ? 'mdi:check-decagram' : 'mdi:ticket-confirmation-outline'} class="text-xl" />
					</div>
					<div>
						<div class="flex items-center gap-2">
							<h3 class="text-base font-semibold" style="color: {themeColor.text};">
								{isCheckedIn ? 'Checked In · Welcome!' : "You're Going!"}
							</h3>
							{#if isCheckedIn}
								<span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-500">
									Live
								</span>
							{/if}
						</div>
						<p class="text-xs" style="color: {themeColor.lightText};">
							{#if isCheckedIn && viewerStatus.checkedInAt}
								Checked in at {formatShortDateTime(viewerStatus.checkedInAt)}
							{:else if viewerStatus.registeredAt}
								Registered on {formatDateInZone(viewerStatus.registeredAt, eventZone, { month: 'short', day: 'numeric', year: 'numeric' })}
							{:else}
								Your spot is confirmed
							{/if}
						</p>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-1.5">
					{#if viewerStatus.ticketTypeName}
						<span
							class="rounded-full px-2.5 py-0.5 text-xs font-medium"
							style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
						>
							{viewerStatus.ticketTypeName}
						</span>
					{/if}
					{#if viewerStatus.seatNumber}
						<span
							class="rounded-full border px-2.5 py-0.5 text-xs font-medium"
							style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
						>
							Seat {viewerStatus.seatNumber}
						</span>
					{/if}
				</div>
			</div>

			{#if hasAgenda && nextSession}
				<div
					class="mt-3 rounded-lg px-3 py-2 text-xs"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
				>
					<span class="font-semibold" style="color: {themeColor.text};">Up next on Agenda:</span>
					{nextSession.title} · {formatShortDateTime(nextSession.startTime)}
				</div>
			{/if}

			<div class="mt-4 flex flex-wrap items-center gap-2.5">
				{#if hasAgenda}
					<button
						class="flex flex-1 min-w-[170px] items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						on:click={() => goto(agendaUrl)}
					>
						<Icon icon="mdi:calendar-clock-outline" class="text-base" />
						{isCheckedIn ? 'View Live Agenda' : 'View Event Agenda'}
					</button>
				{/if}

				{#if viewerStatus.qrCodeData || viewerStatus.qrCodeUrl || viewerStatus.eventPasscode}
					<button
						class="flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-opacity hover:opacity-85 {hasAgenda ? '' : 'flex-1'}"
						style="border-color: {themeColor.toggle}; background-color: {showPassDetails ? themeColor.smallCover : 'transparent'}; color: {themeColor.text};"
						on:click={() => (showPassDetails = !showPassDetails)}
					>
						<Icon icon="mdi:qrcode" class="text-base" />
						{showPassDetails ? 'Hide Pass' : 'View Pass & QR'}
					</button>
				{/if}

				<AddToCalendarMenu
					{eventId}
					eventTitle={event?.title ?? 'Event'}
					{themeColor}
					variant="ghost"
				/>
			</div>

			{#if showPassDetails && (viewerStatus.qrCodeData || viewerStatus.qrCodeUrl || viewerStatus.eventPasscode)}
				<div
					class="mt-3 flex flex-col sm:flex-row items-center gap-4 rounded-xl border p-3.5"
					style="border-color: {themeColor.toggle}; background-color: {themeColor.cover};"
				>
					{#if viewerStatus.qrCodeData || viewerStatus.qrCodeUrl}
						<img
							src={viewerStatus.qrCodeData || viewerStatus.qrCodeUrl}
							alt="Event check-in QR pass"
							class="size-28 rounded-lg bg-white p-1.5 object-contain"
						/>
					{/if}
					<div class="flex-1 text-center sm:text-left">
						<p class="text-xs font-medium uppercase tracking-wide" style="color: {themeColor.lightText};">
							Entry Passcode
						</p>
						{#if viewerStatus.eventPasscode}
							<div class="mt-1 flex items-center justify-center sm:justify-start gap-2">
								<span class="font-mono text-lg font-bold tracking-widest" style="color: {themeColor.text};">
									{viewerStatus.eventPasscode}
								</span>
								<button
									class="rounded-md px-2 py-1 text-xs font-medium"
									style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
									on:click={copyPasscode}
								>
									Copy
								</button>
							</div>
						{/if}
						<p class="mt-1 text-xs" style="color: {themeColor.lightText};">
							Present this QR code or passcode at check-in.
						</p>
					</div>
				</div>
			{/if}

			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs" style="border-color: {themeColor.toggle};">
				<div class="flex flex-wrap items-center gap-3">
					{#if isCheckedIn && event?.memories?.enabled}
						<button
							class="font-medium underline-offset-2 hover:underline"
							style="color: {themeColor.text};"
							on:click={() => goto(memoriesUrl)}
						>
							Memories
						</button>
					{/if}
					{#if isCheckedIn && event?.communityEnabled}
						<button
							class="font-medium underline-offset-2 hover:underline"
							style="color: {themeColor.text};"
							on:click={() => goto(communityUrl)}
						>
							Community Chat
						</button>
					{/if}
					{#if viewerStatus.isGroupLead && viewerStatus.groupId}
						<button
							class="font-medium underline-offset-2 hover:underline"
							style="color: {themeColor.text};"
							on:click={() => goto(`/events/${eventId}/group/${viewerStatus.groupId}`)}
						>
							Manage Group
						</button>
					{/if}
					{#if event?.allowResale}
						<button
							class="font-medium underline-offset-2 hover:underline"
							style="color: {themeColor.text};"
							on:click={() => goto('/attendee/tickets')}
						>
							Transfer Ticket
						</button>
					{/if}
				</div>

				<button
					class="font-medium underline-offset-2 hover:underline"
					style="color: {themeColor.lightText};"
					on:click={onRegisterAnother}
				>
					Register another guest
				</button>
			</div>
		</div>

	{:else if viewerStatus.status === 'UNAPPROVED'}
		<div
			class="rounded-xl border p-4"
			style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
		>
			<div class="flex items-start justify-between gap-3">
				<div class="flex items-center gap-2.5">
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-full"
						style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					>
						<Icon icon="mdi:clock-outline" class="text-xl" />
					</div>
					<div>
						<h3 class="text-base font-semibold" style="color: {themeColor.text};">
							Approval Pending
						</h3>
						<p class="text-xs" style="color: {themeColor.lightText};">
							{#if viewerStatus.ticketTypeName}
								{viewerStatus.ticketTypeName} ·
							{/if}
							{#if viewerStatus.registeredAt}
								Requested {formatDateInZone(viewerStatus.registeredAt, eventZone, { month: 'short', day: 'numeric' })}
							{:else}
								Awaiting organizer confirmation
							{/if}
						</p>
					</div>
				</div>
			</div>

			<p class="mt-3 text-xs leading-relaxed" style="color: {themeColor.lightText};">
				The host reviews registrations before releasing passes. You'll receive an email as soon as your spot is approved.
			</p>

			<div class="mt-4 flex flex-wrap items-center gap-2.5">
				<button
					class="flex flex-1 min-w-[180px] items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity disabled:opacity-55"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					disabled={nudging || !canNudgeEffective}
					on:click={handleNudge}
				>
					<Icon icon="mdi:bell-ring-outline" class="text-base" />
					{#if nudging}
						Notifying Organizer...
					{:else if viewerStatus.nudgeLimitReached}
						Maximum nudges reached ({viewerStatus.maxNudges}/{viewerStatus.maxNudges})
					{:else if !canNudgeEffective && cooldownRemainingLabel}
						Organizer nudged · {cooldownRemainingLabel}
					{:else}
						Nudge Organizer
					{/if}
				</button>

				<a
					href="mailto:{organizerEmail || 'info@rondwell.com'}"
					class="rounded-lg border px-3.5 py-2.5 text-xs font-medium no-underline transition-opacity hover:opacity-80"
					style="border-color: {themeColor.toggle}; color: {themeColor.text};"
				>
					Contact Organizer
				</a>
			</div>

			<div class="mt-3 flex items-center justify-between border-t pt-3 text-xs" style="border-color: {themeColor.toggle};">
				{#if confirmWithdraw}
					<div class="flex items-center gap-2">
						<span style="color: {themeColor.lightText};">Withdraw this request?</span>
						<button
							class="font-semibold text-red-500 hover:underline disabled:opacity-50"
							disabled={withdrawing}
							on:click={handleWithdraw}
						>
							{withdrawing ? 'Withdrawing...' : 'Yes, Withdraw'}
						</button>
						<button
							class="hover:underline"
							style="color: {themeColor.lightText};"
							on:click={() => (confirmWithdraw = false)}
						>
							Keep Request
						</button>
					</div>
				{:else}
					<button
						class="hover:underline"
						style="color: {themeColor.lightText};"
						on:click={() => (confirmWithdraw = true)}
					>
						Withdraw request
					</button>
				{/if}

				{#if hasAgenda}
					<button
						class="font-medium hover:underline"
						style="color: {themeColor.text};"
						on:click={() => goto(agendaUrl)}
					>
						Preview Agenda →
					</button>
				{/if}
			</div>
		</div>

	{:else if viewerStatus.status === 'PENDING'}
		<div
			class="rounded-xl border p-4"
			style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
		>
			<div class="flex items-center gap-2.5">
				<div
					class="flex size-9 shrink-0 items-center justify-center rounded-full"
					style="background-color: #FEF3C7; color: #B45309;"
				>
					<Icon icon="mdi:credit-card-clock-outline" class="text-xl" />
				</div>
				<div>
					<h3 class="text-base font-semibold" style="color: {themeColor.text};">
						Payment Incomplete
					</h3>
					<p class="text-xs" style="color: {themeColor.lightText};">
						{viewerStatus.ticketTypeName ?? 'Selected Ticket'} · Checkout was not finished
					</p>
				</div>
			</div>

			<p class="mt-3 text-xs leading-relaxed" style="color: {themeColor.lightText};">
				Pick up right where you left off to lock in your ticket, or release this pending spot to choose a different tier.
			</p>

			<div class="mt-4 flex flex-wrap items-center gap-2.5">
				<button
					class="flex flex-1 min-w-[170px] items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					on:click={onResumePayment}
				>
					<Icon icon="mdi:lock-check-outline" class="text-base" />
					Complete Payment
				</button>
				<button
					class="rounded-lg border px-3.5 py-2.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
					style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
					disabled={withdrawing}
					on:click={handleWithdraw}
				>
					{withdrawing ? 'Cancelling...' : 'Cancel & Pick Another Ticket'}
				</button>
			</div>
		</div>

	{:else if viewerStatus.status === 'WAITLISTED'}
		<div
			class="rounded-xl border p-4"
			style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2.5">
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-full"
						style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					>
						<Icon icon="mdi:format-list-numbered" class="text-xl" />
					</div>
					<div>
						<h3 class="text-base font-semibold" style="color: {themeColor.text};">
							You're on the Waitlist
						</h3>
						<p class="text-xs" style="color: {themeColor.lightText};">
							{viewerStatus.waitlistAutoPromote
								? 'Auto-promotion is active when spots open'
								: "We'll email you if a spot opens up"}
						</p>
					</div>
				</div>
				{#if viewerStatus.waitlistPosition != null}
					<span
						class="rounded-full px-3 py-1 text-xs font-semibold"
						style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					>
						#{viewerStatus.waitlistPosition} in line
					</span>
				{/if}
			</div>

			<div class="mt-4 flex flex-wrap items-center gap-3">
				<a
					href="mailto:{organizerEmail || 'info@rondwell.com'}"
					class="rounded-lg border px-4 py-2 text-xs font-medium no-underline"
					style="border-color: {themeColor.toggle}; color: {themeColor.text};"
				>
					Contact Organizer
				</a>
				{#if hasAgenda}
					<button
						class="text-xs font-medium hover:underline"
						style="color: {themeColor.text};"
						on:click={() => goto(agendaUrl)}
					>
						View Event Agenda →
					</button>
				{/if}
			</div>
		</div>

	{:else if viewerStatus.status === 'DECLINED' || viewerStatus.status === 'REFUNDED'}
		{@const isRefunded = viewerStatus.status === 'REFUNDED'}
		<div
			class="rounded-xl border p-4"
			style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
		>
			<div class="flex items-center gap-2.5">
				<div
					class="flex size-9 shrink-0 items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
				>
					<Icon icon={isRefunded ? 'mdi:cash-refund' : 'mdi:close-circle-outline'} class="text-xl" />
				</div>
				<div>
					<h3 class="text-base font-semibold" style="color: {themeColor.text};">
						{isRefunded ? 'Registration Refunded' : 'Registration Not Approved'}
					</h3>
					<p class="text-xs" style="color: {themeColor.lightText};">
						{isRefunded
							? 'Your ticket order was refunded and released.'
							: 'The organizer could not approve this registration request.'}
					</p>
				</div>
			</div>

			<div class="mt-4 flex flex-wrap items-center gap-2.5">
				<a
					href="mailto:{organizerEmail || 'info@rondwell.com'}"
					class="rounded-lg border px-4 py-2 text-xs font-medium no-underline"
					style="border-color: {themeColor.toggle}; color: {themeColor.text};"
				>
					Contact Organizer
				</a>
				{#if isRefunded && event?.registrationOpen}
					<button
						class="rounded-lg px-4 py-2 text-xs font-medium"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						on:click={onRegisterAnother}
					>
						Register Again
					</button>
				{/if}
			</div>
		</div>
	{/if}
</div>
