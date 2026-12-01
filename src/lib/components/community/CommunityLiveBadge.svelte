<script lang="ts">
	import type { FeedConnectionStatus } from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';

	interface Props {
		status?: FeedConnectionStatus;
		themeColor?: Color;
	}

	let { status = 'offline', themeColor = DEFAULT_THEME }: Props = $props();

	const label = $derived.by(() => {
		switch (status) {
			case 'live':
				return 'LIVE';
			case 'connecting':
				return 'Connecting…';
			case 'reconnecting':
				return 'Reconnecting…';
			case 'disabled':
				return 'Realtime off';
			default:
				return 'Offline';
		}
	});

	const dotColor = $derived.by(() => {
		switch (status) {
			case 'live':
				return '#22c55e';
			case 'connecting':
			case 'reconnecting':
				return '#f59e0b';
			default:
				return '#9ca3af';
		}
	});
</script>

<div
	class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm"
	style="background-color: {themeColor.cover}E6; color: {themeColor.text}; border: 1px solid {themeColor.toggle};"
	aria-live="polite"
	data-ws-status={status}
>
	<span class="relative flex h-2 w-2">
		{#if status === 'live' || status === 'reconnecting' || status === 'connecting'}
			<span
				class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
				style="background-color: {dotColor};"
			></span>
		{/if}
		<span
			class="relative inline-flex h-2 w-2 rounded-full"
			style="background-color: {dotColor};"
		></span>
	</span>
	<span>{label}</span>
</div>
