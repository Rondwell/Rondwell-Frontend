<script lang="ts">
	import { onMount } from 'svelte';

	interface TabItem {
		id: string;
		label: string;
		icon: string;
	}

	export let tabs: TabItem[] = [];
	export let activeTab: string = tabs[0]?.id || '';
	// Query param key used to persist the active tab across refreshes.
	export let paramKey: string = 'tab';

	// Sync the active tab to the URL so it persists across page refreshes.
	const syncUrl = (tab: string) => {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		url.searchParams.set(paramKey, tab);
		window.history.replaceState(window.history.state, '', url.toString());
	};

	const setTab = (tab: string) => {
		activeTab = tab;
		syncUrl(tab);
	};

	onMount(() => {
		if (typeof window === 'undefined') return;
		const params = new URLSearchParams(window.location.search);
		const tabParam = params.get(paramKey);
		if (tabParam && tabs.some((t) => t.id === tabParam)) {
			// Restore the persisted tab on load.
			activeTab = tabParam;
		} else {
			// Ensure the URL reflects the current default tab.
			syncUrl(activeTab);
		}
	});
</script>

<!-- Navigation Tabs -->
<div class="mb-6 sm:mb-8">
	<nav
		class="no-scrollbar -mx-4 flex items-center gap-1 overflow-x-auto border-b border-gray-200 px-4 sm:mx-0 sm:gap-2 sm:px-0"
	>
		{#each tabs as tab}
			<button
				type="button"
				on:click|preventDefault={() => setTab(tab.id)}
				class="flex min-h-[44px] flex-shrink-0 items-center justify-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-200 sm:px-3.5
					{activeTab === tab.id
					? 'border-[#513BE2] font-semibold text-[#17161E]'
					: 'border-transparent text-[#6B6878] hover:border-gray-300 hover:text-[#17161E]'}"
			>
				<span class="flex items-center justify-center {activeTab === tab.id ? 'text-[#513BE2]' : 'text-[#8C899A]'}">{@html tab.icon}</span>
				<span>{tab.label}</span>
			</button>
		{/each}
	</nav>
</div>
