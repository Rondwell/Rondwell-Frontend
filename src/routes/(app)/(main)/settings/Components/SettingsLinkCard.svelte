<script lang="ts">
	/**
	 * Reusable settings "entry card". Renders a titled row that navigates to a
	 * dedicated page (e.g. /account/escrows). Mirrors the way the Wallet tab
	 * routes into KYC — the heavy list/detail logic stays on the route page,
	 * the settings tab just surfaces a discoverable entry point.
	 */
	import { goto } from '$app/navigation';
	import Icon from '@iconify/svelte';

	export let icon: string;
	export let title: string;
	export let description = '';
	export let href: string;
	export let iconBg = 'bg-gray-100';
	export let iconColor = 'text-gray-600';
</script>

<button
	type="button"
	on:click={() => goto(href)}
	class="group flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl border border-gray-200/80 bg-white p-4 text-left shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] transition-all duration-200 hover:border-[#513BE2]/35 hover:shadow-[0_6px_20px_-6px_rgba(81,59,226,0.12)] sm:p-5"
>
	<div class="flex min-w-0 flex-1 items-center gap-3.5">
		<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11 {iconBg} {iconColor}">
			<Icon {icon} class="text-xl" />
		</div>
		<div class="min-w-0 flex-1">
			<p class="text-sm font-semibold text-[#17161E] transition-colors group-hover:text-[#513BE2] sm:text-base">{title}</p>
			{#if description}<p class="mt-0.5 line-clamp-2 text-xs text-[#6B6878]">{description}</p>{/if}
		</div>
	</div>
	<Icon icon="mdi:chevron-right" class="shrink-0 text-xl text-gray-400 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#513BE2]" />
</button>
