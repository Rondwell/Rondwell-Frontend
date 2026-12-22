<script lang="ts">
	import { onMount } from 'svelte';
	import { usageStore, loadUsage } from '$lib/stores/usage.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';

	export let open = false;
	export let currentCapacity = 0;
	export let currentWaitlist = false;
	export let onSetLimit: (capacity: number | null, waitlist: boolean) => void = () => {};

	let capacity = 50;
	let overCapacityWaitlist = false;
	let saving = false;

	// Plan limits only drive the hint below; the server enforces the cap on save.
	onMount(() => {
		loadUsage().catch((e) => reportNonFatal('event-capacity:plan-usage', e));
	});

	// Per-event ATTENDEE cap from the organizer's plan (mirrors the backend
	// `checkMaxAttendeesAgainstPlan` guard). -1 / 999999 = unlimited.
	$: tier = $usageStore.tier ?? 'FREE';
	$: attendeeCap = $usageStore.limits?.maxParticipantsPerEvent ?? -1;
	$: unlimited = attendeeCap < 0 || attendeeCap >= 999999;
	$: overCap = !unlimited && Number(capacity) > attendeeCap;

	$: if (open) {
		capacity = currentCapacity > 0 ? currentCapacity : 50;
		overCapacityWaitlist = currentWaitlist;
	}

	function toggleWaitlist() {
		overCapacityWaitlist = !overCapacityWaitlist;
	}

	async function setLimit() {
		if (overCap) return; // guarded by the disabled button; belt-and-braces
		saving = true;
		await onSetLimit(capacity, overCapacityWaitlist);
		saving = false;
	}

	async function removeLimit() {
		saving = true;
		// "Remove Limit" means unlimited capacity, not "turn the waitlist off".
		// It used to send `false` here, so going unlimited silently disabled the
		// waitlist and nothing on this popover said so.
		await onSetLimit(null, overCapacityWaitlist);
		saving = false;
	}

	// Anchored popover, not a modal: Escape closes it and, if focus was inside,
	// hands focus back to whatever opened it.
	let panel: HTMLElement | null = null;
	let opener: HTMLElement | null = null;

	function rememberOpener(_node: HTMLElement) {
		opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (!open || saving || e.key !== 'Escape' || e.defaultPrevented) return;
		const focusWasInside = !!panel && panel.contains(document.activeElement);
		open = false;
		if (focusWasInside) opener?.focus();
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

{#if open}
	<div
		bind:this={panel}
		use:rememberOpener
		id="capacity-popover"
		role="dialog"
		aria-labelledby="capacity-popover-title"
		class="absolute left-0 top-[60px] z-40 mt-2 inline-block text-left"
	>
		<div class="relative w-[315px] max-w-lg rounded-lg bg-[#FFFCFC] p-4 shadow-lg">
			<div class="mb-3 flex h-[60px] w-[60px] items-center justify-center rounded-full bg-[#EFF0F0]">
				<div class="flex h-9 w-9 items-center justify-center">
					<svg width="41" height="41" viewBox="0 0 41 41" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
						<path d="M19.8061 8.42059C23.361 8.42059 26.9327 8.9934 30.3191 10.1222C30.9762 10.3412 31.33 11.0657 31.111 11.7227C30.8919 12.3798 30.1675 12.7505 29.5104 12.5146C23.243 10.4255 16.3523 10.4255 10.0849 12.5146C9.42783 12.7336 8.70338 12.3798 8.48436 11.7227C8.26533 11.0657 8.61914 10.3412 9.2762 10.1222C12.6795 8.97655 16.2512 8.42059 19.8061 8.42059Z" fill="#737577"/>
						<path d="M25.2712 38.3321H15.1625C6.01416 38.3321 2.10547 34.4234 2.10547 25.2751V15.1664C2.10547 6.01806 6.01416 2.10938 15.1625 2.10938H25.2712C34.4195 2.10938 38.3282 6.01806 38.3282 15.1664V25.2751C38.3282 34.4234 34.4195 38.3321 25.2712 38.3321ZM15.1625 4.63654C7.39567 4.63654 4.63264 7.39958 4.63264 15.1664V25.2751C4.63264 33.0419 7.39567 35.805 15.1625 35.805H25.2712C33.038 35.805 35.801 33.0419 35.801 25.2751V15.1664C35.801 7.39958 33.038 4.63654 25.2712 4.63654H15.1625Z" fill="#737577"/>
						<path d="M26.1637 27.314C25.8436 27.314 25.5235 27.196 25.2707 26.9433L20.2164 21.889L15.1621 26.9433C14.6735 27.4319 13.8648 27.4319 13.3762 26.9433C12.8876 26.4547 12.8876 25.646 13.3762 25.1575L19.3235 19.2102C19.8121 18.7216 20.6208 18.7216 21.1093 19.2102L27.0566 25.1575C27.5452 25.646 27.5452 26.4547 27.0566 26.9433C26.8039 27.196 26.4838 27.314 26.1637 27.314Z" fill="#737577"/>
					</svg>
				</div>
			</div>

			<h2 id="capacity-popover-title" class="text-lg font-semibold text-black">Max Capacity</h2>
			<p class="mt-1 mb-4 text-sm leading-snug font-light text-[#8E8E90]">
				Auto-close registration when the capacity is reached. Only approved guests count toward the cap.
			</p>

			<label for="capacity-limit" class="mb-1 block text-sm font-medium text-gray-700">Capacity</label>
			<input
				id="capacity-limit"
				type="number"
				min="1"
				max={unlimited ? undefined : attendeeCap}
				bind:value={capacity}
				class="h-[40px] w-full rounded-md border bg-[#FFFFFF] px-3 py-1 text-sm text-black focus:ring-2 focus:outline-none {overCap ? 'border-red-400 focus:ring-red-300' : 'border-gray-300 focus:ring-gray-400'}"
			/>

			<!-- Plan attendee-cap hint / warning -->
			{#if !unlimited}
				{#if overCap}
					<p class="mt-2 text-xs text-red-600">
						Your {tier} plan allows up to <strong>{attendeeCap}</strong> attendees per event.
						<a href="/subscription" class="font-semibold text-[#F31A7C] underline">Upgrade to PLUS</a>
						for unlimited attendees.
					</p>
				{:else}
					<p class="mt-2 text-xs text-gray-400">
						{tier} plan: up to {attendeeCap} attendees per event.
					</p>
				{/if}
			{/if}

			<div class="mt-4 flex items-center justify-between">
				<span id="capacity-waitlist-label" class="text-sm font-medium text-gray-700">Over-Capacity Waitlist</span>
				<button
					type="button"
					role="switch"
					aria-checked={overCapacityWaitlist}
					aria-labelledby="capacity-waitlist-label"
					class="relative h-6 w-10 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5"
					class:bg-gray-300={!overCapacityWaitlist}
					class:bg-gray-800={overCapacityWaitlist}
					on:click={toggleWaitlist}
				>
					<span
						class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
						class:translate-x-4={overCapacityWaitlist}
					></span>
				</button>
			</div>
			<p class="mt-1 text-xs leading-snug text-[#A5A6A6]">
				Guests who arrive after the cap is reached join a waitlist instead of being turned away.
				Removing the limit leaves this switch where it is.
			</p>

			<div class="mt-6 flex justify-between gap-4">
				<button
					type="button"
					class="min-h-[44px] w-full rounded-lg bg-gray-900 py-2.5 font-medium text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
					disabled={saving || overCap}
					on:click={setLimit}
				>
					{saving ? 'Saving...' : 'Set Limit'}
				</button>
				<button
					type="button"
					class="min-h-[44px] w-full rounded-lg bg-[#F0F0F0] py-2.5 font-medium text-[#636466] transition disabled:opacity-50"
					disabled={saving}
					on:click={removeLimit}
				>
					Remove Limit
				</button>
			</div>
		</div>
	</div>
{/if}
