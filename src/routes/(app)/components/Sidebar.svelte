<!-- src/lib/components/Sidebar.svelte -->
<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { activeSubItem, showSubMenu, subMenuItems } from '$lib/stores/uiStore.js';
	import { clickOutside } from '$lib/utils/constant';
	import { onMount } from 'svelte';
	import ProfileMenu from './ProfileMenu.svelte';
	import NotificationMenu from './NotificationMenu.svelte';

	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import ProfileSwitchOverlay from '$lib/components/ProfileSwitchOverlay.svelte';
	import { getAllProfiles, switchProfile } from '$lib/services/profile.services';
	import { authState, isAuthenticated, setActiveProfile } from '$lib/stores/auth.store';
	import { unreadCount, startUnreadPolling, stopUnreadPolling } from '$lib/stores/notifications.store';
	import type { Color } from '$lib/utils/colors';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';

	export let background_color = '';
	export let eventTheme: Color | null = null;
	export let show = true;
	$: isDarkEventTheme = eventTheme?.scheme === 'dark';
	let showMenu = false;
	let showNotifications = false;
	let activeItem = '';
	let showSignInModal = false;
	let switchingToOrganizer = false;
	let avatarBroken = false;
	let profileLoadFailed = false;
	let profileNoticeDismissed = false;

	/**
	 * Bootstraps `activeProfile` when the session starts without one. A failure
	 * used to be swallowed, which left every profile-dependent view (role menus,
	 * dashboards, the avatar) empty with no explanation; it now leaves a small
	 * retry notice instead.
	 */
	async function loadProfiles(): Promise<void> {
		try {
			const all = await getAllProfiles();
			const org = all.find((p) => p.role === 'ORGANIZER') || all[0];
			if (org) setActiveProfile(org);
			profileLoadFailed = false;
		} catch (err) {
			profileLoadFailed = true;
			profileNoticeDismissed = false;
			reportNonFatal('sidebar:profiles', err);
		}
	}

	$: activeProfile = $authState.activeProfile;
	$: avatarUrl = activeProfile?.profilePictureUrl || '/you-rondwell.png';
	$: if (avatarUrl) avatarBroken = false;

	// Nav items that require authentication
	const authRequiredIds = new Set(['event', 'collections', 'experience', 'community']);

	// Organizer-only pages — if user is on a non-organizer profile, switch back first
	const organizerPageIds = new Set(['event', 'collections', 'experience', 'create']);

	async function handleNavClick(item: any) {
		if (authRequiredIds.has(item.id) && !$isAuthenticated) {
			showSignInModal = true;
			return;
		}

		// If navigating to an organizer page while on a non-organizer profile, switch back
		const currentRole = $authState.activeProfile?.role;
		if (organizerPageIds.has(item.id) && currentRole && currentRole !== 'ORGANIZER') {
			switchingToOrganizer = true;
			try {
				const allProfiles = await getAllProfiles();
				const organizerProfile = allProfiles.find((p) => p.role === 'ORGANIZER');
				if (organizerProfile) {
					const result = await switchProfile(organizerProfile._id);
					if (result?.newToken) {
						authState.update((s) => ({ ...s, token: result.newToken }));
						if (browser) localStorage.setItem('auth_token', result.newToken);
					}
					setActiveProfile(organizerProfile);
				}
			} catch (e) {
				console.error('Failed to switch to organizer profile', e);
			}
			await new Promise((r) => setTimeout(r, 1000));
			switchingToOrganizer = false;
		}

		goto(item.nav);
	}

	function goHome() {
		goto('/overview');
		showSubMenu.set(false);
		subMenuItems.set([]);
		activeSubItem.set('');
	}

	// Menu items
	const menuItems = [
		{ id: 'create', label: 'Create Event', icon: 'plus', active: true, nav: '/create-event' },
		{
			id: 'event',
			label: 'Events',
			icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M18.91 14.6888C18.91 15.9788 19.97 17.0287 21.26 17.0287C21.26 20.7787 20.32 21.7188 16.57 21.7188H7.19C3.44 21.7188 2.5 20.7787 2.5 17.0287V16.5688C3.79 16.5688 4.85 15.5087 4.85 14.2188C4.85 12.9288 3.79 11.8687 2.5 11.8687V11.4087C2.51 7.65875 3.44 6.71875 7.19 6.71875H16.56C20.31 6.71875 21.25 7.65875 21.25 11.4087V12.3488C19.96 12.3488 18.91 13.3888 18.91 14.6888Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="M16.2111 6.7225H7.12109L10.0511 3.7925C12.4411 1.4025 13.6411 1.4025 16.0311 3.7925L16.6311 4.3925C16.0011 5.0225 15.8511 5.9525 16.2111 6.7225Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="M9.87891 6.71875L9.87891 21.7188" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="5 5"/>
			</svg>`,
			nav: '/events'
		},
		{
			id: 'collections',
			label: 'Collections',
			icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M17 10H19C21 10 22 9 22 7V5C22 3 21 2 19 2H17C15 2 14 3 14 5V7C14 9 15 10 17 10Z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="M5 22H7C9 22 10 21 10 19V17C10 15 9 14 7 14H5C3 14 2 15 2 17V19C2 21 3 22 5 22Z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="M6 10C8.20914 10 10 8.20914 10 6C10 3.79086 8.20914 2 6 2C3.79086 2 2 3.79086 2 6C2 8.20914 3.79086 10 6 10Z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="M18 22C20.2091 22 22 20.2091 22 18C22 15.7909 20.2091 14 18 14C15.7909 14 14 15.7909 14 18C14 20.2091 15.7909 22 18 22Z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
			</svg>`,
			nav: '/collection'
		},
		{
			id: 'discover',
			label: 'Discover',
			icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M20.2499 7.2397C21.5236 9.44571 22.1604 10.5487 22.2203 11.7549C22.2285 11.9201 22.2285 12.0856 22.2203 12.2508C22.1604 13.457 21.5236 14.56 20.2499 16.766C18.9763 18.972 18.3395 20.075 17.3248 20.73C17.1859 20.8197 17.0425 20.9024 16.8954 20.9779C15.8209 21.5291 14.5472 21.5291 11.9999 21.5291C9.45265 21.5291 8.17901 21.5291 7.10448 20.9779C6.95732 20.9024 6.814 20.8196 6.67504 20.73C5.6604 20.075 5.02357 18.972 3.74993 16.766C2.47629 14.56 1.83947 13.457 1.77959 12.2508C1.77139 12.0856 1.77139 11.9201 1.77959 11.7549C1.83947 10.5487 2.47629 9.44571 3.74994 7.2397C5.02358 5.03369 5.6604 3.93069 6.67504 3.27573C6.814 3.18603 6.95732 3.10329 7.10448 3.02779C8.17901 2.47656 9.45265 2.47656 11.9999 2.47656C14.5472 2.47656 15.8209 2.47656 16.8954 3.02779C17.0425 3.10329 17.1859 3.18603 17.3248 3.27573C18.3395 3.93069 18.9763 5.03369 20.2499 7.2397Z" stroke="currentColor" stroke-width="1.5"/>
			<path d="M10.016 11.1067C10.219 10.6136 10.6107 10.222 11.1038 10.0189L13.7807 8.91664C14.6026 8.5782 15.4246 9.40013 15.0861 10.2221L13.9839 12.8989C13.7808 13.3921 13.3892 13.7837 12.896 13.9868L10.2192 15.089C9.39722 15.4275 8.57529 14.6056 8.91373 13.7836L10.016 11.1067Z" stroke="currentColor" stroke-width="1.5"/>
			</svg>`,
			nav: '/discover?show=true'
		},
		{
			id: 'community',
			label: 'Community',
			icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M17 20.5H7C4 20.5 2 19 2 15.5V8.5C2 5 4 3.5 7 3.5H17C20 3.5 22 5 22 8.5V15.5C22 19 20 20.5 17 20.5Z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
			<circle cx="8.5" cy="9" r="2" stroke="currentColor" stroke-width="1.5"/>
			<circle cx="15.5" cy="10" r="1.5" stroke="currentColor" stroke-width="1.5"/>
			<path d="M5 16.5C5 14.843 6.567 13.5 8.5 13.5C10.433 13.5 12 14.843 12 16.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
			<path d="M13.5 16.5C13.5 15.119 14.619 14 16 14C17.381 14 18.5 15.119 18.5 16.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
			</svg>`,
			nav: '/community'
		}
	];

	$: mobileMenuItems = [...menuItems.slice(1, 3), menuItems[0], ...menuItems.slice(3)];

	// Reactive mobile detection
	let isMobile = false;
	const noLayoutRoutes = [
		'/create-event',
		'/discover',
		'/overview',
		'/settings',
		'/events',
		'/collection',
		'/collection/create',
		'/community',
		'/community/create',
		'experience'
	];

	function toggleSubMenu() {
		if (noLayoutRoutes.includes($page.url.pathname)) {
			goto('/overview');
			return;
		}
		showSubMenu.update((v) => !v);
	}

	function checkScreenSize() {
		if (browser) {
			isMobile = window.innerWidth < 768;
		}
	}

	onMount(() => {
		checkScreenSize();
		window.addEventListener('resize', checkScreenSize);
		if ($isAuthenticated) {
			startUnreadPolling();
			if (!$authState.activeProfile) loadProfiles();
		}
		return () => {
			window.removeEventListener('resize', checkScreenSize);
			stopUnreadPolling();
		};
	});

	// Start/stop polling as auth state changes.
	$: if ($isAuthenticated) {
		startUnreadPolling();
	} else {
		stopUnreadPolling();
	}

	$: if ($page && $page.url) {
		let path: string = $page.url.pathname; // e.g., '/discover'
		if (path === '/discover') {
			path = `${path}?show=true`;
		}
		const match = menuItems.find((item) => path.startsWith(item.nav));
		activeItem = match ? match.id : '';
	}

	$: {
		if (
			(activeItem && $page.url.pathname === '/events') ||
			(activeItem && $page.url.pathname === '/collection') ||
			(activeItem && $page.url.pathname === '/overview') ||
			(activeItem && $page.url.pathname === '/settings') ||
			(activeItem && $page.url.pathname === '/create-event') ||
			(activeItem && $page.url.pathname.startsWith('/discover')) ||
			(activeItem && $page.url.pathname === '/experience') ||
			String($page.url.pathname) === '/community' ||
			String($page.url.pathname) === '/community/create' ||
			$page.url.pathname === '/collection/create'
		) {
			showSubMenu.set(false);
			subMenuItems.set([]);
			activeSubItem.set('');
			console.log('Hiding submenu for base routes');
		}
	}
</script>

<ProfileSwitchOverlay visible={switchingToOrganizer} roleName="Organizer" roleColor="#7C3AED" />

{#if isMobile}
	<div class="relative z-40">
		<div class="relative z-40 items-center justify-between px-4 py-2.5 md:hidden {show ? 'flex' : 'hidden'}">
			<div class="relative" use:clickOutside={() => (showMenu = false)}>
				<button
					type="button"
					on:click={() => {
						showMenu = !showMenu;
					}}
					aria-label="Open account menu"
					aria-haspopup="menu"
					aria-expanded={showMenu}
					class="relative flex h-[38px] w-[38px] items-center justify-center rounded-full border p-0.5 backdrop-blur-xl transition active:scale-95 {eventTheme ? '' : 'border-white/80 bg-white/75 shadow-[0_4px_14px_rgba(17,15,28,0.08)] ring-1 ring-black/8'}"
					style={eventTheme
						? `background-color: ${eventTheme.cover}CC; border-color: ${eventTheme.toggle}; color: ${eventTheme.text}; box-shadow: ${isDarkEventTheme ? '0 4px 16px rgba(0,0,0,0.45)' : '0 4px 14px rgba(17,15,28,0.08)'};`
						: ''}
				>
					{#if !avatarBroken}
						<img
							src={avatarUrl}
							alt=""
							class="h-full w-full rounded-full object-cover"
							on:error={() => (avatarBroken = true)}
						/>
					{:else}
						<svg class="h-5 w-5" style={eventTheme ? `color: ${eventTheme.button};` : 'color: #513BE2;'} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
							<circle cx="12" cy="8" r="4" />
							<path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6" stroke-linecap="round" />
						</svg>
					{/if}
				</button>
				<ProfileMenu bind:showMenu className="fixed top-14 left-4 md:hidden" />
			</div>
			<button type="button" on:click={goHome} aria-label="Rondwell home" class="relative flex items-center justify-center">
				<img
					src="/logo.svg"
					alt="Rondwell Logo"
					class="h-7 w-auto transition-all {isDarkEventTheme ? 'brightness-125 drop-shadow-[0_1px_8px_rgba(255,255,255,0.28)]' : ''}"
				/>
			</button>
			<div class="relative" use:clickOutside={() => (showNotifications = false)}>
				<button
					type="button"
					on:click={() => (showNotifications = !showNotifications)}
					class="relative flex h-[38px] w-[38px] items-center justify-center rounded-full border backdrop-blur-xl transition active:scale-95 {eventTheme ? '' : 'border-white/80 bg-white/75 shadow-[0_4px_14px_rgba(17,15,28,0.08)] ring-1 ring-black/8'}"
					style={eventTheme
						? `background-color: ${eventTheme.cover}CC; border-color: ${eventTheme.toggle}; color: ${eventTheme.text}; box-shadow: ${isDarkEventTheme ? '0 4px 16px rgba(0,0,0,0.45)' : '0 4px 14px rgba(17,15,28,0.08)'};`
						: ''}
					aria-label={$unreadCount > 0 ? `Notifications, ${$unreadCount} unread` : 'Notifications'}
					aria-haspopup="menu"
					aria-expanded={showNotifications}
				>
					<svg class="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style={eventTheme ? `color: ${eventTheme.text};` : 'color: #171717;'}>
						<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
						<path d="M13.73 21a2 2 0 0 1-3.46 0" />
					</svg>
					{#if $unreadCount > 0}
						<span
							class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DB3EC6] px-1 text-[10px] font-semibold text-white"
						>
							{$unreadCount > 99 ? '99+' : $unreadCount}
						</span>
					{/if}
				</button>
				<NotificationMenu bind:showMenu={showNotifications} className="absolute top-12 right-0 z-50" />
			</div>
		</div>
		<!-- Floating Glassmorphic Mobile Bottom Navigation -->
		<nav
			class="fixed right-3.5 left-3.5 z-50 mx-auto flex h-[60px] max-w-[396px] items-center justify-around rounded-full border px-2 py-1 backdrop-blur-2xl transition-all duration-200 md:hidden {eventTheme ? '' : 'border-white/75 shadow-[0_14px_36px_-6px_rgba(18,15,36,0.16),0_2px_8px_rgba(18,15,36,0.06),inset_0_1px_0_rgba(255,255,255,0.9)]'}"
			style={eventTheme
				? `bottom: calc(0.6rem + env(safe-area-inset-bottom)); background-color: color-mix(in srgb, ${eventTheme.cover} 86%, transparent); border-color: ${eventTheme.toggle}; box-shadow: ${isDarkEventTheme ? '0 14px 36px -6px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.35)' : '0 14px 36px -6px rgba(18, 15, 36, 0.16), 0 2px 8px rgba(18, 15, 36, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.6)'};`
				: `bottom: calc(0.6rem + env(safe-area-inset-bottom)); background-color: color-mix(in srgb, ${background_color || 'var(--theme-chrome, #ffffff)'} 68%, rgba(255, 255, 255, 0.72));`}
		>
			<div class="flex h-full w-full items-center justify-around">
				{#each mobileMenuItems as item}
					<button
						type="button"
						class="flex h-full min-w-[54px] flex-col items-center justify-center gap-0.5 transition-transform duration-150 active:scale-92 {eventTheme ? '' : 'text-gray-500'}"
						style={eventTheme ? `color: ${activeItem === item.id ? eventTheme.button : eventTheme.lightText};` : ''}
						aria-label={item.label}
						on:click={() => handleNavClick(item)}
					>
						{#if item.icon === 'plus'}
							<div
								class="relative flex h-[38px] w-[38px] items-center justify-center rounded-full text-white transition-transform duration-200 hover:scale-105 active:scale-90 {eventTheme ? '' : 'ring-2 ring-white/85'}"
								style="background: linear-gradient(135deg, #DB3EC6 0%, #963DD4 52%, #513BE2 100%); box-shadow: 0 6px 16px -2px rgba(150, 61, 212, 0.45), inset 0 1px 1px rgba(255, 255, 255, 0.45); {eventTheme ? `box-shadow: 0 0 0 2px ${eventTheme.cover}, 0 6px 16px -2px rgba(150, 61, 212, 0.45);` : ''}"
								title="Create Event"
							>
								<svg class="h-[17px] w-[17px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2.2"
										d="M12 5v14m7-7H5"
									/>
								</svg>
							</div>
						{:else}
							<div
								class="flex h-7 w-10 items-center justify-center rounded-full transition-all duration-200 {!eventTheme && activeItem === item.id
									? 'bg-[#513BE2]/12 text-[#513BE2] ring-1 ring-[#513BE2]/25'
									: !eventTheme ? 'text-gray-500' : ''}"
								style={eventTheme
									? activeItem === item.id
										? `background-color: ${eventTheme.button}24; color: ${eventTheme.button}; box-shadow: inset 0 0 0 1px ${eventTheme.button}40;`
										: `color: ${eventTheme.lightText};`
									: ''}
							>
								<span class="flex items-center justify-center [&>svg]:h-[19px] [&>svg]:w-[19px]">{@html item.icon}</span>
							</div>
							<span
								class="text-[10px] leading-none font-semibold tracking-tight {!eventTheme && activeItem === item.id
									? 'text-[#513BE2]'
									: !eventTheme ? 'text-gray-500' : ''} transition-colors"
								style={eventTheme ? `color: ${activeItem === item.id ? eventTheme.button : eventTheme.lightText};` : ''}>{item.label}</span
							>
						{/if}
					</button>
				{/each}
			</div>
		</nav>
	</div>
{:else}
	<!-- Desktop Sidebar -->
	<aside
		class="fixed top-0 left-0 z-30 hidden h-screen w-[117px] flex-col items-center justify-evenly gap-10 border-r py-10 md:flex"
		style={eventTheme
			? `background-color: ${eventTheme.bg}BF; border-color: ${eventTheme.toggle}; backdrop-filter: blur(12px);`
			: ''}
	>
		<div class="flex flex-col items-center space-y-10">
			<!-- Hamburger Menu -->
			<button type="button" aria-label="menu" aria-expanded={$showSubMenu} class="h-5 cursor-pointer" on:click={toggleSubMenu}>
				{#if $showSubMenu}
					<svg
						width="24"
						height="24"
						viewBox="0 0 24 24"
						fill="none"
						xmlns="http://www.w3.org/2000/svg"
					>
						<path
							d="M4.75 17.75H13.25C13.3163 17.75 13.3799 17.7764 13.4268 17.8232C13.4736 17.8701 13.5 17.9337 13.5 18C13.5 18.0663 13.4736 18.1299 13.4268 18.1768C13.3799 18.2236 13.3163 18.25 13.25 18.25H4.75C4.68369 18.25 4.62012 18.2236 4.57324 18.1768C4.52636 18.1299 4.5 18.0663 4.5 18C4.5 17.9337 4.52636 17.8701 4.57324 17.8232C4.62012 17.7764 4.68369 17.75 4.75 17.75ZM20.2354 7.76855C20.3001 7.7697 20.3624 7.79599 20.4082 7.8418C20.454 7.8876 20.4803 7.94988 20.4814 8.01465C20.4825 8.07929 20.4572 8.14215 20.4131 8.18945L17.1348 11.4688C17.0997 11.5037 17.0684 11.5421 17.041 11.583L16.9717 11.7129C16.9528 11.7584 16.9383 11.8055 16.9287 11.8535L16.915 12L16.9287 12.1465C16.9383 12.1945 16.9528 12.2416 16.9717 12.2871C17.0094 12.3781 17.0651 12.4607 17.1348 12.5303L20.4268 15.8232C20.4736 15.8701 20.5 15.9338 20.5 16C20.5 16.0484 20.4856 16.0964 20.458 16.1377L20.4258 16.1768C20.4026 16.1998 20.3749 16.218 20.3447 16.2305C20.3145 16.243 20.2818 16.25 20.249 16.25C20.2163 16.2499 20.1835 16.243 20.1533 16.2305C20.1232 16.2179 20.0954 16.1999 20.0723 16.1768L16.7793 12.8838C16.5451 12.6494 16.4141 12.3313 16.4141 12C16.4141 11.6687 16.5451 11.3506 16.7793 11.1162L20.0605 7.83594C20.1079 7.79186 20.1707 7.76751 20.2354 7.76855ZM4.75 11.75H13.25C13.3163 11.75 13.3799 11.7764 13.4268 11.8232C13.4736 11.8701 13.5 11.9337 13.5 12C13.5 12.0663 13.4736 12.1299 13.4268 12.1768C13.3799 12.2236 13.3163 12.25 13.25 12.25H4.75C4.6837 12.25 4.62013 12.2236 4.57324 12.1768C4.52636 12.1299 4.5 12.0663 4.5 12C4.5 11.9337 4.52636 11.8701 4.57324 11.8232C4.62013 11.7764 4.6837 11.75 4.75 11.75ZM4.75 5.75H13.25C13.3163 5.75 13.3799 5.77636 13.4268 5.82324C13.4736 5.87013 13.5 5.9337 13.5 6C13.5 6.0663 13.4736 6.12987 13.4268 6.17676C13.3799 6.22364 13.3163 6.25 13.25 6.25H4.75C4.6837 6.25 4.62013 6.22364 4.57324 6.17676C4.52636 6.12987 4.5 6.0663 4.5 6C4.5 5.9337 4.52636 5.87013 4.57324 5.82324C4.62013 5.77636 4.6837 5.75 4.75 5.75Z"
							fill={eventTheme ? eventTheme.button : '#4A2E7F'}
							fill-opacity="0.8"
							stroke={eventTheme ? eventTheme.button : '#513BE2'}
						/>
					</svg>
				{:else}
					<svg
						width="20"
						height="15"
						viewBox="0 0 20 15"
						fill="none"
						xmlns="http://www.w3.org/2000/svg"
					>
						<path
							d="M0 0.75C0 0.551088 0.0790175 0.360322 0.21967 0.21967C0.360322 0.0790175 0.551088 0 0.75 0H19.25C19.4489 0 19.6397 0.0790175 19.7803 0.21967C19.921 0.360322 20 0.551088 20 0.75C20 0.948912 19.921 1.13968 19.7803 1.28033C19.6397 1.42098 19.4489 1.5 19.25 1.5H0.75C0.551088 1.5 0.360322 1.42098 0.21967 1.28033C0.0790175 1.13968 0 0.948912 0 0.75ZM0 13.75C0 13.5511 0.0790175 13.3603 0.21967 13.2197C0.360322 13.079 0.551088 13 0.75 13H19.25C19.4489 13 19.6397 13.079 19.7803 13.2197C19.921 13.3603 20 13.5511 20 13.75C20 13.9489 19.921 14.1397 19.7803 14.2803C19.6397 14.421 19.4489 14.5 19.25 14.5H0.75C0.551088 14.5 0.360322 14.421 0.21967 14.2803C0.0790175 14.1397 0 13.9489 0 13.75ZM0.75 6.5C0.551088 6.5 0.360322 6.57902 0.21967 6.71967C0.0790175 6.86032 0 7.05109 0 7.25C0 7.44891 0.0790175 7.63968 0.21967 7.78033C0.360322 7.92098 0.551088 8 0.75 8H19.25C19.4489 8 19.6397 7.92098 19.7803 7.78033C19.921 7.63968 20 7.44891 20 7.25C20 7.05109 19.921 6.86032 19.7803 6.71967C19.6397 6.57902 19.4489 6.5 19.25 6.5H0.75Z"
							fill={eventTheme ? eventTheme.button : '#513BE2'}
						/>
					</svg>
				{/if}
			</button>

			<!-- Create Event (active) -->
			<button
				type="button"
				class="flex flex-col items-center justify-center gap-1"
				on:click={() => {
					goto('/create-event');
				}}
			>
				<div
					class="flex h-[48px] w-[48px] items-center justify-center rounded-full text-white"
					style="background: linear-gradient(90deg, #DB3EC6 0%, #963DD4 50%, #513BE2 100%);"
					title="Create Event"
				>
					<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M12 6v6m0 0v6m0-6h6m-6 0H6"
						/>
					</svg>
				</div>
				<p class="gradient-text">Create Event</p>
			</button>
		</div>

		<!-- Other menu items -->
		<div class="custom-scrollbar space-y-5 overflow-y-auto">
			{#each menuItems.slice(1) as item}
				<button
					type="button"
					aria-current={activeItem === item.id ? 'page' : undefined}
					on:click={() => handleNavClick(item)}
					class="flex w-full flex-col items-center justify-center gap-1 p-2 {!eventTheme ? (activeItem === item.id ? 'text-[#513BE2]' : 'text-gray-500') : ''} transition-colors"
					style={eventTheme ? `color: ${activeItem === item.id ? eventTheme.button : eventTheme.lightText};` : ''}
					title={item.label}
					aria-label={item.label}
				>
					<div class={activeItem === item.id ? 'selected' : ''}>
						<p>{@html item.icon}</p>
					</div>
					<p>{item.label}</p>
				</button>
			{/each}
		</div>

		<!-- Bottom utility icons -->
		<div class="mt-auto flex w-full flex-col items-center justify-center space-y-4">
			<div class="relative" use:clickOutside={() => (showNotifications = false)}>
				<button
					type="button"
					on:click={() => (showNotifications = !showNotifications)}
					class="relative cursor-pointer"
					aria-label={$unreadCount > 0 ? `Notifications, ${$unreadCount} unread` : 'Notifications'}
					aria-haspopup="menu"
					aria-expanded={showNotifications}
				>
					<svg class="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style={eventTheme ? `color: ${eventTheme.text};` : 'color: #4B5563;'}>
						<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
						<path d="M13.73 21a2 2 0 0 1-3.46 0" />
					</svg>
					{#if $unreadCount > 0}
						<span
							class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DB3EC6] px-1 text-[10px] font-semibold text-white"
						>
							{$unreadCount > 99 ? '99+' : $unreadCount}
						</span>
					{/if}
				</button>
				<NotificationMenu bind:showMenu={showNotifications} />
			</div>
			<div use:clickOutside={() => (showMenu = false)}>
				<button
					type="button"
					aria-label="Open account menu"
					aria-haspopup="menu"
					aria-expanded={showMenu}
					on:click={() => {
						showMenu = !showMenu;
					}}
				>
					<img src={avatarUrl} alt="" class="h-9 w-9 rounded-full object-cover" />
				</button>
				<ProfileMenu bind:showMenu />
			</div>
		</div>
	</aside>
{/if}

<!-- Spacer to prevent content overlap with fixed sidebar/bottom nav -->
<!-- <div class={isMobile ? 'pb-20' : 'pl-16'}></div> -->

<!--
	Profile bootstrap failed: say so, with a retry, instead of leaving
	profile-dependent views silently empty.
-->
{#if profileLoadFailed && !profileNoticeDismissed && $isAuthenticated && !$authState.activeProfile}
	<div
		class="fixed inset-x-3.5 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-[396px] items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-white/95 py-1 pr-1 pl-3 shadow-lg backdrop-blur md:inset-x-auto md:bottom-6 md:left-[133px] md:mx-0 md:max-w-sm"
	>
		<InlineRetry compact message="Couldn't load your profile." onRetry={loadProfiles} />
		<button
			type="button"
			aria-label="Dismiss"
			class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
			on:click={() => (profileNoticeDismissed = true)}
		>
			<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
				<path d="M6 6l12 12M18 6L6 18" />
			</svg>
		</button>
	</div>
{/if}

<!-- Sign In Modal -->
{#if showSignInModal}
<div
	use:modal={{ onClose: () => (showSignInModal = false) }}
	class="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm"
	role="dialog"
	aria-modal="true"
	aria-labelledby="sidebar-signin-title"
>
	<button
		type="button"
		data-modal-backdrop
		tabindex="-1"
		aria-label="Close dialog"
		class="fixed inset-0 cursor-default"
		on:click={() => (showSignInModal = false)}
	></button>
	<div class="relative z-10 mx-4 w-full max-w-[320px] rounded-2xl bg-white p-6 shadow-xl">
		<div class="flex flex-col items-center gap-4 text-center">
			<h2 id="sidebar-signin-title" class="text-sm text-gray-500">You're not signed in</h2>
			<a
				href="/auth"
				on:click={() => (showSignInModal = false)}
				class="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-white no-underline"
				style="background: linear-gradient(90deg, #DB3EC6 0%, #963DD4 50%, #513BE2 100%);"
			>
				<svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
					<path d="M6.67578 5.66969C6.90828 2.96969 8.29578 1.86719 11.3333 1.86719H11.4308C14.7833 1.86719 16.1258 3.20969 16.1258 6.56219V11.4522C16.1258 14.8047 14.7833 16.1472 11.4308 16.1472H11.3333C8.31828 16.1472 6.93078 15.0597 6.68328 12.4047" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
					<path d="M11.2498 9H2.71484" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
					<path d="M4.3875 6.48438L1.875 8.99688L4.3875 11.5094" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
				</svg>
				Sign in
			</a>
		</div>
	</div>
</div>
{/if}

<style>
	button {
		transition: all 0.3s ease;
	}

	.selected {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 48px;
		height: 48px;
		border-radius: 12px;
		background: rgba(81, 59, 226, 0.2);
		overflow: hidden;
		transition:
			background 0.3s ease,
			transform 0.3s ease;
	}

	.selected:hover {
		transform: scale(1.05);
	}

	.selected::before {
		content: '';
		position: absolute;
		inset: 0;
		padding: 2px;
		border-radius: inherit;
		background: linear-gradient(90deg, #db3ec6, #963dd4, #513be2);
		-webkit-mask:
			linear-gradient(#fff 0 0) content-box,
			linear-gradient(#fff 0 0);
		mask:
			linear-gradient(#fff 0 0) content-box,
			linear-gradient(#fff 0 0);
		-webkit-mask-composite: xor;
		mask-composite: exclude;
		pointer-events: none;
		opacity: 0;
		transition: opacity 0.3s ease;
	}

	.selected::before {
		opacity: 1;
	}

	.gradient-text {
		background: linear-gradient(90deg, #db3ec6 0%, #963dd4 50%, #513be2 100%);
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;
		background-clip: text;
		color: transparent;
		transition: all 0.3s ease;
	}
</style>
