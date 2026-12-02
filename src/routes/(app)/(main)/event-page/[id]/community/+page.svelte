<script lang="ts">
	import { page } from '$app/stores';
	import Seo from '$lib/components/Seo.svelte';
	import { CommunityWorkspace } from '$lib/components/community';
	import { activeEventPageTheme, getEventTheme } from '$lib/stores/eventTheme';
	import { colors, type Color } from '$lib/utils/colors';

	export let data: any = null;

	$: eventId = $page.params.id ?? '';
	let themeColor: Color = colors[0];
	$: themeColor = $activeEventPageTheme ?? (eventId ? getEventTheme(eventId) : colors[0]);
	$: initialRoomId = $page.url.searchParams.get('room') ?? undefined;
</script>

<Seo seo={data?.seo} />

{#if eventId}
	<CommunityWorkspace
		contextType="EVENT"
		contextId={eventId}
		{initialRoomId}
		mode="participant"
		{themeColor}
		authRedirectUrl="/auth?redirect=/event-page/{eventId}/community"
	/>
{/if}
