<script lang="ts">
	import { page } from '$app/stores';
	import {
		getStandaloneCommunity,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { activeSubItem, showSubMenu, subMenuItems } from '$lib/stores/uiStore';
	import { onDestroy, onMount, setContext } from 'svelte';
	import { writable } from 'svelte/store';

	const communityStore = writable<{
		community: StandaloneCommunity | null;
		viewerRole: string;
		viewerFollowing: boolean;
		requiresPayment: boolean;
		reload: () => Promise<void>;
	}>({
		community: null,
		viewerRole: 'NONE',
		viewerFollowing: false,
		requiresPayment: false,
		reload: async () => {}
	});
	setContext('standaloneCommunity', communityStore);

	let loading = true;
	let loadError = '';

	$: communityId = $page.params.id ?? '';

	async function loadCommunity() {
		if (!communityId) return;
		loading = true;
		loadError = '';
		try {
			const res = await getStandaloneCommunity(communityId);
			communityStore.set({
				community: res.community,
				viewerRole: res.viewerRole,
				viewerFollowing: res.viewerFollowing,
				requiresPayment: res.requiresPayment,
				reload: loadCommunity
			});
		} catch (e: any) {
			loadError = e?.message || 'Community not found';
		} finally {
			loading = false;
		}
	}

	onMount(loadCommunity);

	function updateSubMenu(id: string) {
		subMenuItems.set([
			{
				label: 'Workspace',
				icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>`,
				nav: `/community/${id}`
			},
			{
				label: 'Members',
				icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>`,
				nav: `/community/${id}/members`
			},
			{
				label: 'Linked Events',
				icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>`,
				nav: `/community/${id}/linked`
			},
			{
				label: 'Settings',
				icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>`,
				nav: `/community/${id}/settings`
			}
		]);
	}

	$: if (communityId) {
		updateSubMenu(communityId);
		const path = $page.url.pathname;
		if (path.endsWith('/members')) activeSubItem.set('Members');
		else if (path.endsWith('/linked')) activeSubItem.set('Linked Events');
		else if (path.endsWith('/settings')) activeSubItem.set('Settings');
		else activeSubItem.set('Workspace');
		showSubMenu.set(true);
	}

	onDestroy(() => {
		showSubMenu.set(false);
		subMenuItems.set([]);
		activeSubItem.set('');
	});
</script>

{#if loading}
	<div class="w-full min-w-0 space-y-4 py-6">
		<div class="h-36 animate-pulse rounded-2xl bg-white/70"></div>
		<div class="h-64 animate-pulse rounded-2xl bg-white/70"></div>
	</div>
{:else if loadError}
	<div class="flex min-h-[50vh] w-full min-w-0 flex-col items-center justify-center gap-3 text-center">
		<p class="text-lg font-semibold text-[#17161E]">{loadError}</p>
		<a href="/community" class="rounded-xl bg-[#17161E] px-5 py-2 text-xs font-semibold text-white">
			Back to Community Hub
		</a>
	</div>
{:else}
	<div class="w-full min-w-0">
		<slot />
	</div>
{/if}
