<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';

	export let items: any[] = [];
	export let activeItem = '';

	let isMobile = false;
	let navContainer: HTMLElement | null = null;

	function checkScreenSize() {
		if (browser) {
			isMobile = window.innerWidth < 768;
		}
	}

	/* ---------- Horizontal scroll helpers ---------- */
	function scrollRight() {
		if (navContainer) {
			navContainer.scrollBy({ left: 200, behavior: 'smooth' });
		}
	}

	let showScrollBtn = false;
	let lastScrollLeft = 0;
	let scrollTimeout: ReturnType<typeof setTimeout>;

	function handleScroll() {
		if (!navContainer) return;

		const currentScrollLeft = navContainer.scrollLeft;

		if (currentScrollLeft > lastScrollLeft) {
			showScrollBtn = true;
			clearTimeout(scrollTimeout);

			scrollTimeout = setTimeout(() => {
				showScrollBtn = false;
			}, 2000);
		}

		lastScrollLeft = currentScrollLeft;
	}

	onMount(() => {
		checkScreenSize();
		window.addEventListener('resize', checkScreenSize);
		return () => window.removeEventListener('resize', checkScreenSize);
	});
</script>

<!-- DEFAULT MODE - MOBILE -->
<nav
	bind:this={navContainer}
	on:scroll={handleScroll}
	class="custom-scrollbar -mx-3 flex gap-2 overflow-x-auto overflow-y-hidden whitespace-nowrap px-3 py-2.5 md:hidden"
>
	{#if showScrollBtn}
		<div class="bg fade-in">
			<button
				on:click={scrollRight}
				class="scroll-bg fixed right-0 top-[20px] z-50 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full p-3 shadow-xl transition duration-300"
			>
				<img src="/arrow-down.png" alt="Arrow" class="h-3 w-5 opacity-80" />
			</button>
		</div>
	{/if}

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

	.scroll-bg {
		background: #ffffff;
		box-shadow: 0px 4px 10px rgba(141, 128, 128, 0.25);
		transform: rotate(90deg);
	}

	.bg {
		position: absolute;
		width: 55px;
		height: 100%;
		right: 0;
		top: 0;
		border-radius: 16px;
		background: linear-gradient(270deg, rgba(255, 255, 255, 0.01) 10%, #ffffff 100%);
		transform: rotate(-180deg);
	}
</style>
