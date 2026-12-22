<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import Icon from '@iconify/svelte';
	import { onMount, tick } from 'svelte';

	export let items: any[] = [];
	export let activeItem = '';

	let isMobile = false;
	let navContainer: HTMLElement | null = null;

	/**
	 * P2-7 — whether the pill strip has more items off its right edge.
	 *
	 * Measured on mount rather than raised on first scroll: `custom-scrollbar`
	 * hides the scrollbar unless the strip is hovered or active (`app.css:226-242`)
	 * — states a touch device does not have — and Settings is the last of 8-9
	 * pills. An organizer who never thought to swipe was never told the nav
	 * continued, which is the mechanical reason the event settings tab reads as
	 * missing on a phone.
	 */
	let canScrollRight = false;

	function checkScreenSize() {
		if (browser) {
			isMobile = window.innerWidth < 768;
		}
	}

	/* ---------- Horizontal scroll helpers ---------- */
	function scrollRight() {
		navContainer?.scrollBy({ left: 200, behavior: 'smooth' });
	}

	function measureScroll() {
		if (!navContainer) {
			canScrollRight = false;
			return;
		}
		const { scrollLeft, scrollWidth, clientWidth } = navContainer;
		// A few px of slack: sub-pixel widths otherwise leave the hint showing
		// after the strip has already reached its end.
		canScrollRight = scrollWidth - clientWidth - scrollLeft > 8;
	}

	function handleViewportChange() {
		checkScreenSize();
		measureScroll();
	}

	// Re-measure once the DOM has the new pills: an event that gains a Gifts tab
	// moves the end of the strip, and so does the first paint after mount.
	$: if (navContainer && items) void tick().then(measureScroll);

	onMount(() => {
		handleViewportChange();
		window.addEventListener('resize', handleViewportChange);
		return () => window.removeEventListener('resize', handleViewportChange);
	});
</script>

<!-- DEFAULT MODE - MOBILE -->
<div class="relative -mx-3 md:hidden">
	<nav
		bind:this={navContainer}
		on:scroll={measureScroll}
		class="custom-scrollbar flex gap-2 overflow-x-auto overflow-y-hidden whitespace-nowrap px-3 py-2.5"
	>
		{#each items as item}
			<button
				class={`flex flex-shrink-0 cursor-pointer items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs font-semibold backdrop-blur-md transition active:scale-95 ${
					activeItem === item.label
						? 'border border-[#DB3EC6]/40 bg-[#DB3EC6]/15 text-[#DB3EC6] shadow-xs'
						: 'border border-white/75 bg-white/65 text-[#5F6066] shadow-xs'
				}`}
				on:click={() => {
					goto(item.nav);
					activeItem = item.label;
				}}
			>
				<span class="[&>svg]:h-4 [&>svg]:w-4">{@html item.icon}</span>
				{item.label}
			</button>
		{/each}
	</nav>

	<!--
		Sits over the strip it scrolls, inside the same `relative` box — the old
		hint was `fixed right-0 top-[20px]`, i.e. floating over the page header.
		Decorative: `aria-hidden` plus `tabindex="-1"` keep it out of the tab
		order, because keyboard users already get focus-scrolling for free.
	-->
	<div
		aria-hidden="true"
		class="scroll-fade pointer-events-none absolute inset-y-0 right-0 flex w-16 items-center justify-end pr-1 transition-opacity duration-200 {canScrollRight
			? 'opacity-100'
			: 'opacity-0'}"
	>
		<button
			type="button"
			tabindex="-1"
			on:click={scrollRight}
			class="flex size-8 cursor-pointer items-center justify-center rounded-full bg-white text-[#5F6066] shadow-md {canScrollRight
				? 'pointer-events-auto'
				: ''}"
		>
			<Icon icon="mdi:chevron-right" class="text-lg" />
		</button>
	</div>
</div>

<!-- ✅ DEFAULT MODE - DESKTOP -->
<aside
	class="fixed left-[117px] top-0 z-10 hidden h-screen w-[250px] flex-col items-start justify-start gap-10 border-r px-6 py-10 md:flex"
>
	<a href="/overview">
		<img src="/logo.svg" alt="Rondwell Logo" class="h-8 w-auto" />
	</a>

	<div class="w-full space-y-1.5">
		{#each items as item}
			<button
				class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all
					{item.label === activeItem
						? 'bg-white/85 text-[#17161E] shadow-xs ring-1 ring-black/8'
						: 'text-[#6B6878] hover:bg-white/50 hover:text-[#17161E]'}"
				on:click={() => {
					goto(item.nav);
					activeItem = item.label;
				}}
			>
				{#if item.icon}
					<span class="flex h-5 w-5 items-center justify-center [&>svg]:h-4.5 [&>svg]:w-4.5">{@html item.icon}</span>
				{/if}
				<span>{item.label}</span>
			</button>
		{/each}
	</div>
</aside>

<style>
	.selected {
		background: rgba(219, 62, 198, 0.22);
		border: 1px solid #db3ec6;
		border-radius: 12px;
	}

	/* Fades the last pill out rather than cutting it off, so the strip reads as
	   continuing. Tailwind handles position/size; only the gradient lives here. */
	.scroll-fade {
		border-radius: 16px;
		background: linear-gradient(270deg, #ffffff 35%, rgba(255, 255, 255, 0) 100%);
	}
</style>
