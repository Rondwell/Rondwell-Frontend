<!--
	The public pass page.

	Reached from the "View my pass" link in the event-day email. There is no
	login: the signed token in the URL names one attendee and one event, and it
	is the only thing that says whose pass this is — most attendees have no
	Rondwell account to sign in to.

	It exists because the QR in an email is an image, and an image is the one
	part of an email that routinely does not arrive. Here it always renders.
	The passcode sits above it for the same reason it leads the email: it is
	text, it can be read aloud at a door, and it works on its own.

	The pass is read fresh on every visit, so a ticket that has since been
	refunded, cancelled or transferred shows nothing — the link does not
	outlive the ticket.
-->
<script lang="ts">
	import { page } from '$app/stores';
	import { resolvePassLink, type PassView } from '$lib/services/eventEmailSettings.services';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	let loading = true;
	let error = '';
	let pass: PassView | null = null;
	let copied = false;

	$: token = $page.params.token ?? '';

	onMount(async () => {
		try {
			pass = await resolvePassLink(token);
		} catch (e: any) {
			error = e?.message || 'That pass link is not valid.';
		} finally {
			loading = false;
		}
	});

	/** In the EVENT's timezone: a pass should read the way the venue's clocks do. */
	function formatWhen(iso: string | undefined, timeZone: string | undefined): string {
		if (!iso) return '';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		const options: Intl.DateTimeFormatOptions = {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			timeZoneName: 'short'
		};
		try {
			return d.toLocaleString(undefined, timeZone ? { ...options, timeZone } : options);
		} catch {
			// An event carrying a bad IANA zone must not blank the pass.
			return d.toLocaleString(undefined, options);
		}
	}

	$: when = pass ? formatWhen(pass.startDateTime, pass.timeZone) : '';
	$: where = pass ? pass.venueName || pass.venueAddress || '' : '';
	$: directionsUrl = pass?.coordinates
		? `https://www.google.com/maps/search/?api=1&query=${pass.coordinates.lat},${pass.coordinates.lng}`
		: where
			? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pass?.venueAddress || where)}`
			: '';
	$: eventPageUrl = pass
		? pass.eventSlug
			? `/e/${pass.eventSlug}`
			: `/event-page/${pass.eventId}`
		: '/';
	$: passcodeChars = pass?.passcode ? pass.passcode.split('') : [];

	async function copyPasscode() {
		if (!pass?.passcode) return;
		try {
			await navigator.clipboard.writeText(pass.passcode);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			// Clipboard access is a convenience; the code is on screen regardless.
		}
	}
</script>

<svelte:head>
	<title>{pass ? `Your pass · ${pass.eventName}` : 'Your pass'} — Rondwell</title>
	<!-- A door credential: never indexed, never followed. -->
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="flex min-h-screen items-start justify-center bg-[#F2F2F5] px-4 py-8 sm:items-center sm:py-10">
	<div class="w-full max-w-md">
		<!-- Brand -->
		<a href="/" class="mb-6 flex items-center justify-center gap-2">
			<img src="/logo.svg" alt="Rondwell" class="h-7 w-auto" />
		</a>

		<div
			class="overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(20,21,26,0.04),0_12px_32px_rgba(20,21,26,0.06)]"
		>
			<div class="h-1 bg-gradient-to-r from-[#DB3EC6] via-[#963DD4] to-[#513BE2]"></div>

			{#if loading}
				<div class="space-y-4 p-8">
					<div class="h-6 w-2/3 animate-pulse rounded bg-gray-100"></div>
					<div class="h-14 animate-pulse rounded-xl bg-gray-100"></div>
					<div class="mx-auto h-56 w-56 animate-pulse rounded-xl bg-gray-100"></div>
				</div>
			{:else if error || !pass}
				<div class="p-8 text-center">
					<div
						class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FDEAEA]"
					>
						<Icon icon="mdi:ticket-outline" class="text-xl text-[#E53935]" />
					</div>
					<h1 class="text-lg font-semibold text-gray-900">We can't show this pass</h1>
					<p class="mx-auto mt-2 max-w-sm text-sm text-[#8A8B95]">
						{error || 'That pass link is not valid.'}
					</p>
					<a
						href="/discover"
						class="mt-6 inline-flex min-h-[44px] items-center rounded-xl bg-[#131517] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#2A2B30]"
					>
						Discover events
					</a>
				</div>
			{:else}
				{#if pass.eventImageUrl}
					<img src={pass.eventImageUrl} alt="" class="h-32 w-full object-cover" />
				{/if}

				<div class="p-6 sm:p-8">
					<p class="text-[11px] font-semibold tracking-[0.14em] text-[#DB3EC6] uppercase">
						Your pass
					</p>
					<h1 class="mt-2 text-2xl leading-tight font-bold tracking-[-0.02em] text-[#14151A]">
						{pass.eventName}
					</h1>

					{#if when}
						<p class="mt-2 flex items-start gap-2 text-sm text-[#5C5D67]">
							<Icon icon="mdi:calendar-clock-outline" class="mt-0.5 flex-shrink-0 text-base" />
							<span>{when}</span>
						</p>
					{/if}
					{#if where}
						<p class="mt-1.5 flex items-start gap-2 text-sm text-[#5C5D67]">
							<Icon icon="mdi:map-marker-outline" class="mt-0.5 flex-shrink-0 text-base" />
							<span>
								{where}
								{#if directionsUrl}
									·
									<a
										href={directionsUrl}
										target="_blank"
										rel="noopener noreferrer"
										class="font-semibold text-[#513BE2] hover:underline"
									>
										Get directions
									</a>
								{/if}
							</span>
						</p>
					{/if}

					{#if pass.checkedIn}
						<div
							class="mt-5 flex items-center gap-2 rounded-xl bg-[#E3F4E1] px-4 py-3 text-sm font-medium text-[#2B8A1F]"
						>
							<Icon icon="mdi:check-circle" class="flex-shrink-0 text-lg" />
							You're checked in. Enjoy the event.
						</div>
					{/if}

					<!-- The pass itself. Passcode first: it is text, so it works when
					     nothing else does. -->
					<div class="mt-6 rounded-2xl border border-[#ECECF1] bg-[#FAFAFC]">
						{#if passcodeChars.length > 0}
							<div class="px-4 pt-6 pb-5 text-center">
								<p class="text-[11px] font-bold tracking-[0.12em] text-[#8A8B95] uppercase">
									Your passcode
								</p>
								<div
									class="mt-3 flex flex-wrap items-center justify-center gap-1.5"
									aria-label={`Passcode ${pass.passcode}`}
								>
									{#each passcodeChars as char}
										<span
											class="flex h-11 w-8 items-center justify-center rounded-[10px] border border-[#E7E7EF] bg-white font-mono text-lg font-bold text-[#14151A] sm:w-9"
											aria-hidden="true"
										>
											{char}
										</span>
									{/each}
								</div>
								<button
									type="button"
									on:click={copyPasscode}
									class="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[#5C5D67] transition hover:bg-white hover:text-[#14151A]"
								>
									<Icon icon={copied ? 'mdi:check' : 'mdi:content-copy'} class="text-sm" />
									{copied ? 'Copied' : 'Copy passcode'}
								</button>
							</div>
						{/if}

						{#if pass.qrDataUrl}
							<div
								class="px-4 pt-5 pb-6 text-center {passcodeChars.length > 0
									? 'border-t border-[#ECECF1]'
									: ''}"
							>
								<p class="text-[11px] font-bold tracking-[0.12em] text-[#8A8B95] uppercase">
									{passcodeChars.length > 0 ? 'Or scan this' : 'Scan this at the door'}
								</p>
								<!-- White behind the code and never themed: an inverted quiet
								     zone will not scan. -->
								<div class="mx-auto mt-3 inline-block rounded-2xl border border-[#ECECF1] bg-white p-3">
									<img
										src={pass.qrDataUrl}
										alt={`Check-in QR code for ${pass.eventName}`}
										width="240"
										height="240"
										class="block h-60 w-60"
									/>
								</div>
							</div>
						{/if}

						{#if passcodeChars.length === 0 && !pass.qrDataUrl}
							<p class="px-4 py-6 text-center text-sm text-[#8A8B95]">
								We couldn't load your pass details just now. Please refresh, or show your
								registration confirmation email at the door.
							</p>
						{/if}
					</div>

					{#if pass.attendeeName || pass.ticketLabel || pass.seatLabel}
						<dl class="mt-5 divide-y divide-[#ECECF1] rounded-xl border border-[#ECECF1] text-sm">
							{#if pass.attendeeName}
								<div class="flex items-center justify-between gap-4 px-4 py-3">
									<dt class="text-[#8A8B95]">Name</dt>
									<dd class="text-right font-semibold text-[#14151A]">{pass.attendeeName}</dd>
								</div>
							{/if}
							{#if pass.ticketLabel}
								<div class="flex items-center justify-between gap-4 px-4 py-3">
									<dt class="text-[#8A8B95]">Ticket</dt>
									<dd class="text-right font-semibold text-[#14151A]">{pass.ticketLabel}</dd>
								</div>
							{/if}
							{#if pass.seatLabel}
								<div class="flex items-center justify-between gap-4 px-4 py-3">
									<dt class="text-[#8A8B95]">Seat</dt>
									<dd class="text-right font-semibold text-[#14151A]">{pass.seatLabel}</dd>
								</div>
							{/if}
						</dl>
					{/if}

					<a
						href={eventPageUrl}
						class="mt-6 flex min-h-[44px] items-center justify-center rounded-xl border border-[#DCDCE4] px-5 py-2.5 text-sm font-semibold text-[#14151A] transition hover:bg-[#FAFAFC]"
					>
						Open the event page
					</a>

					<p class="mt-5 text-center text-xs leading-relaxed text-[#A2A3AD]">
						This page is your entry pass. Anyone with the link can use it, so please don't
						share it.
					</p>
				</div>
			{/if}
		</div>
	</div>
</div>
