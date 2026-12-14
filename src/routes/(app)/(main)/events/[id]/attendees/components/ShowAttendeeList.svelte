<script lang="ts">
	export let open = false;
	export let eventId = '';
	export let showAttendeeCount = true;
	export let showAttendeeNames = false;
	export let saving = false;
	export let onUpdate: (next: {
		showAttendeeCount: boolean;
		showAttendeeNames: boolean;
	}) => void | Promise<void> = () => {};

	function toggleCount() {
		if (saving) return;
		onUpdate({
			showAttendeeCount: !showAttendeeCount,
			showAttendeeNames
		});
	}

	function toggleNames() {
		if (saving) return;
		onUpdate({
			showAttendeeCount,
			showAttendeeNames: !showAttendeeNames
		});
	}

	async function handleHideAll() {
		if (saving) return;
		await onUpdate({ showAttendeeCount: false, showAttendeeNames: false });
		open = false;
	}

	async function handleShowDefault() {
		if (saving) return;
		await onUpdate({ showAttendeeCount: true, showAttendeeNames: false });
		open = false;
	}

	/**
	 * An anchored popover (a floating sheet on phones), so no focus trap —
	 * just Escape. A modal stacked above stops Escape before it gets here.
	 */
	function handleWindowKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape' && !e.defaultPrevented) open = false;
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

{#if open}
	<!-- Mobile backdrop so popover behaves cleanly like a floating sheet on phones -->
	<button
		type="button"
		tabindex="-1"
		aria-label="Close visibility settings"
		class="fixed inset-0 z-40 cursor-default bg-black/30 backdrop-blur-[1px] sm:hidden"
		on:click={() => (open = false)}
	></button>
	<div
		id="ticket"
		role="dialog"
		aria-labelledby="attendee-visibility-title"
		class="triangle fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm text-left sm:absolute sm:inset-auto sm:top-full sm:right-0 sm:z-40 sm:mt-2 sm:inline-block sm:w-[330px] sm:max-w-[calc(100vw-2rem)]"
	>
		<div class="relative w-full rounded-2xl border border-gray-100 bg-[#FFFCFC] p-4 shadow-2xl sm:rounded-xl sm:shadow-lg">
			<button
				type="button"
				aria-label="Close visibility settings"
				on:click={() => (open = false)}
				class="absolute top-3 right-3 flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-600 hover:bg-gray-200 sm:hidden"
			>
				✕
			</button>
			<!-- Icon -->
			<div class="mb-3 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#EFF0F0]">
				<div class="flex h-8 w-8 items-center justify-center">
					<svg width="32" height="28" viewBox="0 0 37 32" fill="none" xmlns="http://www.w3.org/2000/svg">
						<path d="M14.1738 8.31446C14.1738 4.37835 17.3647 1.1875 21.3008 1.1875C25.2369 1.1875 28.4277 4.37835 28.4277 8.31446V9.3326H14.1738V8.31446Z" fill="#DBDCDC" />
						<path d="M28.2906 12.1114C29.137 10.0086 28.6104 5.79615 27.2723 3.96638C27.2723 3.96638 25.6429 2.09366 24.2179 1.59073C23.3342 1.27882 21.8423 1.25135 21.8423 1.25135C21.8423 1.25135 20.5881 1.10769 19.806 1.25135C18.2858 1.53057 17.5051 2.1947 16.4122 3.28762C15.3193 4.38054 14.7764 5.18859 14.3759 6.68141C13.9981 8.08951 13.9433 9.02235 14.3759 10.4146C14.7469 11.6086 16.0728 13.1296 16.0728 13.1296C16.0728 13.1296 17.1789 14.2438 17.4303 15.1659C17.6818 16.0879 17.4786 16.5077 17.0911 17.2021C16.7681 17.7808 16.0728 18.2203 16.0728 18.2203C16.0728 18.2203 14.8677 19.106 14.0365 19.5778C12.9013 20.2222 12.1173 20.291 10.9821 20.9353C10.9821 20.9353 9.53261 21.5384 8.94585 22.2929C8.58195 22.7607 8.43305 23.0814 8.26709 23.6504C8.00732 24.541 7.99696 25.1385 8.26709 26.026C8.4921 26.7653 8.72535 27.1902 9.28523 27.7229C10.0165 28.4187 11.661 29.0804 11.661 29.0804C11.661 29.0804 12.8292 29.5663 13.6972 29.7592C16.7517 30.4379 22.1816 30.0986 22.1816 30.0986" stroke="#737577" stroke-width="2.36776" />
						<rect x="29.377" y="13.1797" width="2.30177" height="2.0684" rx="1.0342" transform="rotate(-172.155 29.377 13.1797)" fill="#737577" />
						<rect x="23.0137" y="28.8672" width="2.3538" height="1.91363" rx="0.956817" transform="rotate(86.4287 23.0137 28.8672)" fill="#737577" />
						<path d="M12.7731 4.65401C10.2316 3.92106 7.59475 5.38844 6.86558 7.91682C6.15153 10.3928 7.53476 12.977 9.95809 13.7752C10.0667 13.7923 10.1846 13.8263 10.2987 13.8734" stroke="#737577" stroke-width="2.36776" stroke-linecap="round" stroke-linejoin="round" />
						<path d="M4.27417 24.9149C3.38761 24.4464 2.60635 23.8096 2.03518 23.0347C0.433554 20.9126 1.16272 18.3842 3.64842 17.4408C4.52762 17.0984 5.51114 16.9847 6.50171 17.0434" stroke="#737577" stroke-width="2.36776" stroke-linecap="round" stroke-linejoin="round" />
						<rect x="24.6426" y="16.1797" width="11.8388" height="2.36776" rx="1.18388" fill="#737577" />
						<rect x="24.6426" y="21.7031" width="11.8388" height="2.36776" rx="1.18388" fill="#737577" />
						<rect x="24.6426" y="27.2266" width="11.8388" height="2.36776" rx="1.18388" fill="#737577" />
					</svg>
				</div>
			</div>

			<!-- Header -->
			<div class="mb-3">
				<h2 id="attendee-visibility-title" class="text-base font-semibold text-gray-900">Event Page Attendee Visibility</h2>
				<p class="mt-1 text-xs leading-snug font-light text-[#8E8E90]">
					Control whether visitors see the attendee count or attendee names on your public event page.
				</p>
			</div>

			<!-- Toggles -->
			<div class="space-y-2.5">
				<div class="flex items-start justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
					<div class="min-w-0">
						<p class="text-xs font-medium text-gray-900">Show attendee count</p>
						<p class="mt-0.5 text-[11px] leading-snug text-gray-500">
							Display “N Attending” on the event page.
						</p>
					</div>
					<button
						type="button"
						disabled={saving}
						on:click={toggleCount}
						aria-pressed={showAttendeeCount}
						aria-label="Toggle attendee count"
						class="relative mt-0.5 h-5 w-9 flex-shrink-0 rounded-full transition-colors disabled:opacity-50 {showAttendeeCount ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform {showAttendeeCount ? 'translate-x-4' : ''}"></span>
					</button>
				</div>

				<div class="flex items-start justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
					<div class="min-w-0">
						<p class="text-xs font-medium text-gray-900">Show attendee names</p>
						<p class="mt-0.5 text-[11px] leading-snug text-gray-500">
							Display a few attendee names publicly.
						</p>
					</div>
					<button
						type="button"
						disabled={saving}
						on:click={toggleNames}
						aria-pressed={showAttendeeNames}
						aria-label="Toggle attendee names"
						class="relative mt-0.5 h-5 w-9 flex-shrink-0 rounded-full transition-colors disabled:opacity-50 {showAttendeeNames ? 'bg-pink-600' : 'bg-gray-300'}"
					>
						<span class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform {showAttendeeNames ? 'translate-x-4' : ''}"></span>
					</button>
				</div>
			</div>

			<!-- Quick action button -->
			{#if showAttendeeCount || showAttendeeNames}
				<button
					type="button"
					disabled={saving}
					class="mt-4 w-full rounded-lg bg-gray-200 py-2 text-xs font-medium text-gray-800 transition hover:bg-gray-300 disabled:opacity-50"
					on:click={handleHideAll}
				>
					{saving ? 'Saving…' : 'Hide Attending Section'}
				</button>
			{:else}
				<button
					type="button"
					disabled={saving}
					class="mt-4 w-full rounded-lg bg-gray-900 py-2 text-xs font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
					on:click={handleShowDefault}
				>
					{saving ? 'Saving…' : 'Show Attendee Count'}
				</button>
			{/if}

			{#if eventId}
				<a
					href="/events/{eventId}/settings?tab=event-page"
					class="mt-3 block text-center text-[11px] font-medium text-[#513BE2] hover:underline"
				>
					More event page display settings →
				</a>
			{/if}
		</div>
	</div>
{/if}

<style>
	.triangle::before {
		content: '';
		position: absolute;
		top: -16px;
		right: 28px;
		border-width: 8px;
		border-style: solid;
		border-color: transparent transparent #FFFCFC transparent;
	}
</style>
