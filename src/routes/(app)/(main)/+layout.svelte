<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { activeEventPageTheme } from '$lib/stores/eventTheme';
	import { applyThemeColor, resetThemeColor, themeColor } from '$lib/stores/themeColor';
	import { activeSubItem, showSubMenu, subMenuItems } from '$lib/stores/uiStore.js';
	import { setPostAuthRedirect } from '$lib/utils/redirect';
	import { themeChrome } from '$lib/utils/colors';
	import ThemeBackdrop from '$lib/components/ThemeBackdrop.svelte';
	import { onDestroy, onMount } from 'svelte';
	import Sidebar from '../components/Sidebar.svelte';
	import SideMenu from '../components/SideMenu.svelte';

	// Auth guard — skip for public event pages
	$: isPublicPage = $page.url.pathname.startsWith('/event-page/');
	$: isAuthed = $isAuthenticated;

	// Gate content rendering: hide until auth is confirmed (or it's a public page)
	$: showContent = isPublicPage || isAuthed;

	$: if (browser && !isAuthed && !isPublicPage) {
		const currentUrl = $page.url.pathname + $page.url.search;
		setPostAuthRedirect(currentUrl);
		goto('/auth');
	}

	// ⚠️ IF YOU HAD A HEADER OR MODALS, YOU MUST RE-IMPORT THEM HERE
	// import Header from '../components/Header.svelte';
	// import Modal from '../components/Modal.svelte';

	const themes = {
		default: 'linear-gradient(180deg, #d1e8f5 0%, #EAF2F5 17%, #f4f5f6 35%)',
		eventMain: 'linear-gradient(180deg, #DBD4F1 0%, #DBE5F5 17%, #F4F5F6 35%)',
		eventRegistration: 'linear-gradient(180deg, #DDD1E1 0%, #F2EBE8 17%, #F4F5F6 35%)',
		eventMore: 'linear-gradient(180deg, #FFD8D2 0%, #FFECE9 17%, #FAF9F6 35%)',
		collection: 'linear-gradient(180deg, #F4E1D2 0%, #F8F2E9 17%, #FAF9F6 35%)'
	};

	let isMobile = false;

	function checkScreenSize() {
		if (browser) {
			isMobile = window.innerWidth < 768;
		}
	}

	onMount(() => {
		checkScreenSize();
		window.addEventListener('resize', checkScreenSize);
		return () => window.removeEventListener('resize', checkScreenSize);
	});

	let selectedTheme = themes.default;

	function getThemeForRoute(path: string | null): string {
		if (!path) return themes.default;

		if (path.startsWith('/events/') && path.includes('/registration'))
			return themes.eventRegistration;
		if (path.startsWith('/events/')) return themes.eventMain;
		if (path.startsWith('/collections/')) return themes.collection;

		return themes.default;
	}

	/* ---------- Stores ---------- */
	$: menuItems = $subMenuItems;
	$: activeItem = $activeSubItem;

	$: isSubMenuVisible = isMobile ? menuItems.length > 0 : $showSubMenu;

	$: {
		const path = $page.url.pathname;
		selectedTheme = getThemeForRoute(path);
	}

	$: isEventPage = $page.url.pathname.startsWith('/event-page/');
	$: eventPageBg = $activeEventPageTheme?.bg ?? '#f4f5f6';

	// Map route gradients to a representative top color for the browser chrome
	const gradientTopColors: Record<string, string> = {
		default: '#d1e8f5',
		eventMain: '#DBD4F1',
		eventRegistration: '#DDD1E1',
		eventMore: '#FFD8D2',
		collection: '#F4E1D2'
	};

	function getThemeKeyForRoute(path: string | null): string {
		if (!path) return 'default';
		if (path.startsWith('/events/') && path.includes('/registration')) return 'eventRegistration';
		if (path.startsWith('/events/')) return 'eventMain';
		if (path.startsWith('/collections/')) return 'collection';
		return 'default';
	}

	// Update browser chrome color based on current page (uses applyThemeColor on
	// event pages so sub-tab navigation within the same event never resets chrome).
	$: {
		if (browser) {
			if (isEventPage && $activeEventPageTheme) {
				applyThemeColor($activeEventPageTheme);
			} else {
				const key = getThemeKeyForRoute($page.url.pathname);
				themeColor.set(gradientTopColors[key] ?? gradientTopColors.default);
			}
		}
	}

	// Reset theme color when leaving this layout
	onDestroy(() => {
		resetThemeColor();
	});
</script>

{#if showContent}
<div
	class="relative flex min-h-screen flex-col text-sm font-medium md:flex-row"
	style="padding-top: env(safe-area-inset-top); background-image: {isEventPage ? 'none' : selectedTheme}; background-color: {isEventPage ? eventPageBg : 'transparent'};"
>
	<!-- Event page theme artwork (Default light rays, brand glows). Flat
	     palettes have no backdrop and keep the plain background colour. -->
	{#if isEventPage}
		<ThemeBackdrop theme={$activeEventPageTheme} />
	{/if}

	<!-- Sidebar -->
	<div class="relative md:min-w-[117px]">
		<Sidebar background_color={isEventPage ? eventPageBg : ''} eventTheme={isEventPage ? $activeEventPageTheme : null} />
	</div>

	{#if isSubMenuVisible}
		<div class="relative hidden md:block md:min-w-[250px]">
			<SideMenu items={menuItems} {activeItem} />
		</div>
	{/if}

	<!-- Main Content Area -->
	<main class="relative mb-[106px] flex min-h-screen w-full min-w-0 flex-col overflow-x-hidden p-3 md:mb-0 md:p-5">
		<div class="{isEventPage ? '' : 'bg'} flex w-full min-w-0 flex-1 flex-col px-3 py-4 md:p-6 lg:p-8">
			<!-- Mobile SubMenu (Events / People / Collections root only) -->
			{#if isSubMenuVisible && isMobile && menuItems.length > 0}
				<div class="mb-4 md:hidden">
					<SideMenu items={menuItems} {activeItem} />
				</div>
			{/if}

			<!-- Page Content -->
			<slot class="h-full w-full flex-1" />
		</div>
	</main>
</div>
{:else}
	<div class="flex min-h-screen items-center justify-center" style="background: linear-gradient(180deg, #d1e8f5 0%, #EAF2F5 17%, #f4f5f6 35%);">
		<div class="h-8 w-8 animate-spin rounded-full border-4 border-gray-300 border-t-[#513BE2]"></div>
	</div>
{/if}

<style>
	/* Do NOT put backdrop-filter / transform / filter on .bg: it wraps <slot />
	   and creates a containing block that traps all `position: fixed` modals
	   inside the scrollable main column instead of the viewport. */
	.bg {
		background: rgba(255, 255, 255, 0.72);
		border: 1px solid rgba(255, 255, 255, 0.85);
		box-shadow:
			0 12px 36px -8px rgba(18, 16, 36, 0.08),
			inset 0 1px 0 rgba(255, 255, 255, 0.85);
		border-radius: 24px;
	}
</style>
