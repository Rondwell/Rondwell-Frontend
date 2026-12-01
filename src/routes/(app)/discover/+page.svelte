<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import Footer from '../../(homePage)/components/Footer.svelte';
	import Sidebar from '../components/Sidebar.svelte';
	import EventList from './components/EventList.svelte';
	import Header from './components/Header.svelte';
	import Hero from './components/Hero.svelte';
	import DiscoverSidebar from './components/Sidebar.svelte';
	import VendorList from './components/VendorList.svelte';
	import SpeakerList from './components/SpeakerList.svelte';
	import ExhibitorList from './components/ExhibitorList.svelte';
	import {
		DISCOVER_TABS,
		discoverTab,
		enableDiscoverUrlSync,
		hydrateDiscoverFromUrl,
		isSelfWrittenUrl,
		setTab,
		tabForShortcut,
		type DiscoverTab
	} from '$lib/stores/discover.store';

	const TAB_ICONS: Record<DiscoverTab, string> = {
		Events: 'solar:ticket-bold-duotone',
		Exhibitors: 'solar:buildings-2-bold-duotone',
		Vendors: 'solar:shop-2-bold-duotone',
		Speakers: 'solar:microphone-3-bold-duotone',
		Community: 'solar:users-group-rounded-bold-duotone'
	};

	/** `?show=true` renders the page inside the app shell (with the app sidebar). */
	$: show = $page.url.searchParams.get('show') === 'true';

	let disableUrlSync: (() => void) | null = null;

	// Hydrate during client init (not onMount) so a shared link like
	// /discover?tab=vendors renders the right tab on the very first client paint.
	// Browser-only: the stores are module singletons and must never carry state
	// between server requests.
	if (browser) {
		const initialUrl = new URL(window.location.href);
		hydrateDiscoverFromUrl(initialUrl);
	}

	onMount(() => {
		disableUrlSync = enableDiscoverUrlSync();

		window.addEventListener('popstate', handlePopState);
		window.addEventListener('keydown', handleShortcut);
	});

	onDestroy(() => {
		disableUrlSync?.();
		if (typeof window === 'undefined') return;
		window.removeEventListener('popstate', handlePopState);
		window.removeEventListener('keydown', handleShortcut);
	});

	function handlePopState() {
		hydrateDiscoverFromUrl(new URL(window.location.href));
	}

	/** Bare-letter tab shortcuts (E, X, V, S, C) — ignored while typing. */
	function handleShortcut(event: KeyboardEvent) {
		if (event.metaKey || event.ctrlKey || event.altKey) return;

		const target = event.target as HTMLElement | null;
		if (target) {
			const tag = target.tagName;
			if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
				return;
			}
		}

		// Don't hijack letters while a dropdown is open — the user is filtering.
		if (document.querySelector('.glass-popover')) return;

		const tab = tabForShortcut(event.key);
		if (!tab) return;
		event.preventDefault();
		setTab(tab);
	}

	// Keep the tab in step when SvelteKit navigates to /discover with a new query
	// string (e.g. the "Discover vendors" links elsewhere in the app). History
	// writes made by the store itself are ignored — the state already matches.
	let lastSearch: string | null = null;
	$: if ($page.url && $page.url.search !== lastSearch) {
		lastSearch = $page.url.search;
		if (typeof window !== 'undefined' && !isSelfWrittenUrl($page.url)) {
			hydrateDiscoverFromUrl($page.url);
		}
	}
</script>

<svelte:head>
	<title>Discover | Rondwell</title>
	<meta name="description" content="Discover events, vendors, speakers, and exhibitors on Rondwell. Find conferences, meetups, workshops, and more." />
	<meta property="og:title" content="Discover | Rondwell" />
	<meta property="og:description" content="Discover events, vendors, speakers, and exhibitors on Rondwell." />
	<meta property="og:image" content="https://res.cloudinary.com/dksfuytfd/image/upload/v1747893120/Rodwell_uedn7l.png" />
	<!-- Required for WhatsApp to render a large preview card without first
	     downloading the image to measure it. -->
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:url" content="https://rondwell.com/discover" />
	<meta property="og:type" content="website" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Discover | Rondwell" />
	<meta name="twitter:description" content="Discover events, vendors, speakers, and exhibitors on Rondwell." />
	<meta name="twitter:image" content="https://res.cloudinary.com/dksfuytfd/image/upload/v1747893120/Rodwell_uedn7l.png" />
	<meta name="twitter:site" content="@rondwellhq" />
	<link rel="canonical" href="https://rondwell.com/discover" />
</svelte:head>

<div class="relative flex min-h-screen flex-col overflow-x-clip text-sm font-medium md:flex-row" style="background: linear-gradient(180deg, #e6e6fa 0%, #f1effa 14%, #f4f5f6 34%);">
	<!-- Sidebar -->
	<div class="relative md:min-w-[117px] {show ? '' : 'hidden'}">
		<Sidebar background_color="" {show} />
	</div>
	<main class="relative w-full min-w-0 flex-1 {show ? 'pb-28 md:pb-10' : ''}">
		<div class={show ? 'hidden' : ''}>
			<Header />
		</div>
		<div class="mx-auto w-full max-w-7xl px-3.5 pt-3 pb-10 sm:px-5 sm:pt-6 md:flex md:items-start md:gap-5 lg:gap-7 lg:px-6 lg:pt-8">
			<!-- Sidebar -->
			<DiscoverSidebar />

			<!-- Main Content Areas -->
			<div class="flex min-w-0 flex-1 flex-col gap-4 sm:gap-6">
				<!-- Sticky Mobile Directory Bar -->
				<div class="sticky {show ? 'top-2' : 'top-[62px]'} z-30 -mx-3.5 bg-gradient-to-b from-[#eceaf9]/95 via-[#f1effa]/90 to-transparent px-3.5 py-2 backdrop-blur-md md:hidden">
					<nav class="no-scrollbar flex items-center gap-1.5 overflow-x-auto" aria-label="Discover sections">
						{#each DISCOVER_TABS as tab}
							{@const active = $discoverTab === tab}
							<button
								type="button"
								aria-current={active ? 'page' : undefined}
								on:click={() => setTab(tab as DiscoverTab)}
								class={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all active:scale-95 ${
									active
										? 'border-[#17161E] bg-[#17161E] text-white shadow-sm'
										: 'border-black/8 bg-white/90 text-[#3F3D4A] hover:bg-white'
								}`}
							>
								<Icon icon={TAB_ICONS[tab]} class="h-3.5 w-3.5" />
								<span>{tab}</span>
							</button>
						{/each}
					</nav>
				</div>

				<!-- Hero -->
				<Hero />

				<!-- Content based on sidebar selection -->
				{#if $discoverTab === 'Vendors'}
					<VendorList />
				{:else if $discoverTab === 'Speakers'}
					<SpeakerList />
				{:else if $discoverTab === 'Exhibitors'}
					<ExhibitorList />
				{:else if $discoverTab === 'Community'}
					<div class="flex flex-col items-center justify-center gap-3 rounded-3xl border border-black/8 bg-white/80 px-6 py-16 text-center shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md sm:py-20">
						<div class="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#059669]/10 text-[#059669] ring-1 ring-[#059669]/15">
							<Icon icon="solar:users-group-rounded-bold-duotone" class="h-7 w-7" />
						</div>
						<h3 class="text-lg font-bold tracking-tight text-[#17161E]">Community</h3>
						<p class="max-w-sm text-sm text-[#5F5C6D]">Community spaces and curated event threads are coming soon. Stay tuned!</p>
					</div>
				{:else}
					<EventList />
				{/if}
			</div>
		</div>
		<div class={show ? 'hidden' : ''}>
			<Footer />
		</div>
	</main>
</div>

<style>
	.no-scrollbar {
		-ms-overflow-style: none;
		scrollbar-width: none;
	}
	.no-scrollbar::-webkit-scrollbar {
		display: none;
	}
</style>
