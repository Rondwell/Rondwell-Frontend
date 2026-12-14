<!-- src/routes/(app)/components/OnboardingNavbar.svelte -->
<script>
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { activeSubItem, showSubMenu, subMenuItems } from '$lib/stores/uiStore.js';
	import { clickOutside } from '$lib/utils/constant';
	import { onMount } from 'svelte';
	import NotificationMenu from './NotificationMenu.svelte';
	import ProfileMenu from './ProfileMenu.svelte';

	import { authState, isAuthenticated } from '$lib/stores/auth.store';
	import { startUnreadPolling, stopUnreadPolling, unreadCount } from '$lib/stores/notifications.store';

	export let background_color = '';
	export let show = true;
	export let selectedColor = { lightText: '#909EA3' }; // Add default color

	let showMenu = false;
	let showNotifications = false;
	let activeItem = '';

	$: activeProfile = $authState.activeProfile;
	$: avatarUrl = activeProfile?.profilePictureUrl || '/you-rondwell.png';
	$: notificationsLabel =
		$unreadCount > 0 ? `Notifications (${$unreadCount} unread)` : 'Notifications';

	/** Shared chrome for the icon-only header controls: 44px touch target + visible focus ring. */
	const iconButtonClass =
		'relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-[#513BE2]/50 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95';

	function goHome() {
		goto('/overview');
		showSubMenu.set(false);
		subMenuItems.set([]);
		activeSubItem.set('');
	}

	function toggleProfileMenu() {
		showNotifications = false;
		showMenu = !showMenu;
	}

	function toggleNotifications() {
		showMenu = false;
		showNotifications = !showNotifications;
	}

	/**
	 * Both dropdowns rendered here (ProfileMenu / NotificationMenu) close on
	 * outside click via `use:clickOutside`, but neither listens for Escape at
	 * the document level — so the key handling lives here.
	 * @param {KeyboardEvent} event
	 */
	function handleWindowKeydown(event) {
		if (event.key !== 'Escape') return;
		if (!showMenu && !showNotifications) return;
		showMenu = false;
		showNotifications = false;
	}

	/* ------------------------------------------------------------------ */
	/* Clock — the user's real timezone, not a hardcoded "GMT+1"           */
	/* ------------------------------------------------------------------ */

	/**
	 * Empty until `onMount` fills it in. `Intl` resolves to the *server's* zone
	 * during SSR, so rendering a time on the server would both be wrong and
	 * mismatch on hydration; the markup shows a neutral placeholder instead.
	 */
	let clockLabel = '';

	/** @type {ReturnType<typeof setTimeout> | null} */
	let clockTimer = null;

	/** @returns {string} e.g. "4:35 PM GMT+1", formatted for the user's own locale and zone. */
	function computeClockLabel() {
		const now = new Date();
		const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

		let time;
		try {
			time = new Intl.DateTimeFormat(undefined, {
				timeZone: zone,
				hour: 'numeric',
				minute: '2-digit'
			}).format(now);
		} catch {
			time = now.toLocaleTimeString();
		}

		let offset = '';
		try {
			// `shortOffset` yields "GMT+1" / "GMT-5:30" for the resolved zone.
			const parts = new Intl.DateTimeFormat('en-US', {
				timeZone: zone,
				timeZoneName: 'shortOffset'
			}).formatToParts(now);
			offset = parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
		} catch {
			offset = '';
		}

		if (!offset) {
			// Older engines without `shortOffset`: build the label from the raw offset.
			const minutes = -now.getTimezoneOffset();
			const sign = minutes < 0 ? '-' : '+';
			const abs = Math.abs(minutes);
			const hours = Math.floor(abs / 60);
			const rest = abs % 60;
			offset = rest === 0 ? `GMT${sign}${hours}` : `GMT${sign}${hours}:${String(rest).padStart(2, '0')}`;
		}

		return `${time} ${offset}`.trim();
	}

	function scheduleClockTick() {
		// Re-align on each minute boundary so the displayed minute never drifts.
		const msToNextMinute = 60000 - (Date.now() % 60000);
		clockTimer = setTimeout(() => {
			clockLabel = computeClockLabel();
			scheduleClockTick();
		}, msToNextMinute + 50);
	}

	function startClock() {
		clockLabel = computeClockLabel();
		scheduleClockTick();
	}

	function stopClock() {
		if (clockTimer) {
			clearTimeout(clockTimer);
			clockTimer = null;
		}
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
		},
		{
			id: 'experience',
			label: 'Experience',
			icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M8.38086 11.9981L10.7909 14.4181L15.6209 9.57812" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="M10.7509 2.45031C11.4409 1.86031 12.5709 1.86031 13.2709 2.45031L14.8509 3.81031C15.1509 4.07031 15.7109 4.28031 16.1109 4.28031H17.8109C18.8709 4.28031 19.7409 5.15031 19.7409 6.21031V7.91031C19.7409 8.30031 19.9509 8.87031 20.2109 9.17031L21.5709 10.7503C22.1609 11.4403 22.1609 12.5703 21.5709 13.2703L20.2109 14.8503C19.9509 15.1503 19.7409 15.7103 19.7409 16.1103V17.8103C19.7409 18.8703 18.8709 19.7403 17.8109 19.7403H16.1109C15.7209 19.7403 15.1509 19.9503 14.8509 20.2103L13.2709 21.5703C12.5809 22.1603 11.4509 22.1603 10.7509 21.5703L9.17086 20.2103C8.87086 19.9503 8.31086 19.7403 7.91086 19.7403H6.18086C5.12086 19.7403 4.25086 18.8703 4.25086 17.8103V16.1003C4.25086 15.7103 4.04086 15.1503 3.79086 14.8503L2.44086 13.2603C1.86086 12.5703 1.86086 11.4503 2.44086 10.7603L3.79086 9.17031C4.04086 8.87031 4.25086 8.31031 4.25086 7.92031V6.20031C4.25086 5.14031 5.12086 4.27031 6.18086 4.27031H7.91086C8.30086 4.27031 8.87086 4.06031 9.17086 3.80031L10.7509 2.45031Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
			</svg>`,
			nav: '/experience'
		}
	];

	$: mobileMenuItems = [...menuItems.slice(1, 3), menuItems[0], ...menuItems.slice(3)];

	// Reactive mobile detection
	let isMobile = false;

	function checkScreenSize() {
		if (browser) {
			isMobile = window.innerWidth < 768;
		}
	}

	onMount(() => {
		checkScreenSize();
		window.addEventListener('resize', checkScreenSize);
		startClock();
		if ($isAuthenticated) startUnreadPolling();
		return () => {
			window.removeEventListener('resize', checkScreenSize);
			stopClock();
			stopUnreadPolling();
		};
	});

	// Keep the unread badge in step with sign-in / sign-out, same as Sidebar.
	$: if (browser) {
		if ($isAuthenticated) {
			startUnreadPolling();
		} else {
			stopUnreadPolling();
		}
	}

	$: if ($page && $page.url) {
		let path = String($page.url.pathname);
		if (path === '/discover') {
			path = `${path}?show=true`;
		}
		const match = menuItems.find((item) => path.startsWith(item.nav));
		activeItem = match ? match.id : '';
	}

	$: {
		const currentPath = String($page.url.pathname);
		if (
			(activeItem && currentPath === '/events') ||
			(activeItem && currentPath === '/collection') ||
			(activeItem && currentPath === '/overview') ||
			(activeItem && currentPath === '/settings') ||
			(activeItem && currentPath === '/create-event') ||
			(activeItem && currentPath.startsWith('/discover')) ||
			(activeItem && currentPath === '/experience') ||
			currentPath === '/community' ||
			currentPath === '/community/create' ||
			currentPath === '/collection/create'
		) {
			showSubMenu.set(false);
			subMenuItems.set([]);
			activeSubItem.set('');
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if isMobile}
	<!-- ================= MOBILE HEADER ================= -->
	<div class="z-50">
		<div class="items-center justify-between px-4 py-3 md:hidden {show ? 'flex' : 'hidden'}">
			<div use:clickOutside={() => (showMenu = false)}>
				<button
					type="button"
					class={iconButtonClass}
					aria-label="Open account menu"
					aria-haspopup="menu"
					aria-expanded={showMenu}
					onclick={toggleProfileMenu}
				>
					<img src={avatarUrl} alt="" class="h-9 w-9 rounded-full object-cover" />
				</button>
				<ProfileMenu bind:showMenu className="fixed top-14 left-4 md:hidden" />
			</div>

			<button
				type="button"
				class="flex min-h-[44px] items-center justify-center rounded-xl px-2 transition hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-[#513BE2]/50 focus-visible:ring-offset-2 focus-visible:outline-none"
				aria-label="Rondwell home"
				onclick={goHome}
			>
				<img src="/logo.svg" alt="" class="h-8 w-auto" />
			</button>

			<div class="relative" use:clickOutside={() => (showNotifications = false)}>
				<button
					type="button"
					class={iconButtonClass}
					aria-label={notificationsLabel}
					aria-haspopup="menu"
					aria-expanded={showNotifications}
					onclick={toggleNotifications}
				>
					<img src="/notification.svg" alt="" class="h-6 w-6" />
					{#if $unreadCount > 0}
						<span
							class="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DB3EC6] px-1 text-[10px] leading-none font-semibold text-white"
						>
							{$unreadCount > 99 ? '99+' : $unreadCount}
						</span>
					{/if}
				</button>
				<NotificationMenu bind:showMenu={showNotifications} className="absolute top-12 right-0 z-50" />
			</div>
		</div>

		<!-- ================= MOBILE BOTTOM NAV ================= -->
		<nav
			class="fixed right-0 bottom-0 left-0 z-50 flex h-[106px] items-end justify-around border-t py-2 md:hidden bg-[#F5F6F7]"
			style={background_color ? `background-color: ${background_color};` : ''}
		>
			<div class="flex h-full w-full items-end justify-around">
				{#each mobileMenuItems as item}
					<button
						type="button"
						class="flex h-full min-h-[44px] flex-col items-center justify-center text-gray-500 focus-visible:ring-2 focus-visible:ring-[#513BE2]/50 focus-visible:outline-none"
						aria-label={item.label}
						onclick={() => goto(item.nav)}
					>
						{#if item.icon === 'plus'}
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
						{:else}
							<div class={activeItem === item.id ? 'selected' : ''}>
								<p>{@html item.icon}</p>
							</div>
							<span
								class="mt-1 text-xs {activeItem === item.id
									? 'text-[#513BE2]'
									: 'text-gray-500'} transition-colors">{item.label}</span
							>
						{/if}
					</button>
				{/each}
			</div>
		</nav>
	</div>
{:else}
	<!-- ================= DESKTOP HEADER ================= -->
	<div
		class="mx-auto mb-2 hidden w-full items-center justify-between border-b border-[#EBEBEB] px-8 py-5 md:flex"
	>
		<div class="flex w-full">
			<a href="/" class="mr-[20%] flex items-center gap-2">
				<img src="/logo.svg" alt="Rondwell Logo" class="h-8 w-auto" />
			</a>

			<div class="flex gap-5">
				<button
					type="button"
					class="flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-[#909EA3] transition-colors hover:text-[#513BE2] focus-visible:ring-2 focus-visible:ring-[#513BE2]/50 focus-visible:outline-none"
					onclick={() => goto('/events')}
				>
					<img class="h-[17px] w-[18px]" src="/Discovery.svg" alt="" />
					<span class="text-[16px]">Discover Events</span>
				</button>

				<button
					type="button"
					class="flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-[#909EA3] transition-colors hover:text-[#513BE2] focus-visible:ring-2 focus-visible:ring-[#513BE2]/50 focus-visible:outline-none"
					onclick={() => goto('/pricing')}
				>
					<img class="h-[17px] w-[18px]" src="/Verified-explore.svg" alt="" />
					<span class="text-[16px]">Pricing</span>
				</button>
			</div>
		</div>

		<div class="flex w-[350px] items-center justify-end gap-10">
			<!--
				Rendered empty on the server on purpose: `Intl` would resolve to the
				server's timezone during SSR, so the clock is computed in `onMount`.
			-->
			<div class="text-sm tabular-nums whitespace-nowrap" style="color: {selectedColor.lightText}">
				{#if clockLabel}
					{clockLabel}
				{:else}
					<span class="inline-block h-4 w-[92px] rounded bg-current opacity-10" aria-hidden="true"
					></span>
				{/if}
			</div>

			<div class="flex items-center gap-2">
				<a
					href="/discover"
					class="{iconButtonClass} text-[#909EA3] no-underline"
					aria-label="Search events"
				>
					<img src="/search-favorite.svg" class="h-[18px] w-[18px]" alt="" />
				</a>

				<div class="relative" use:clickOutside={() => (showNotifications = false)}>
					<button
						type="button"
						class={iconButtonClass}
						aria-label={notificationsLabel}
						aria-haspopup="menu"
						aria-expanded={showNotifications}
						onclick={toggleNotifications}
					>
						<img src="/notification-favorite.svg" class="h-[18px] w-[18px]" alt="" />
						{#if $unreadCount > 0}
							<span
								class="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DB3EC6] px-1 text-[10px] leading-none font-semibold text-white"
							>
								{$unreadCount > 99 ? '99+' : $unreadCount}
							</span>
						{/if}
					</button>
					<NotificationMenu
						bind:showMenu={showNotifications}
						className="absolute top-12 right-0 z-50"
					/>
				</div>

				<div use:clickOutside={() => (showMenu = false)} class="relative">
					<button
						type="button"
						class={iconButtonClass}
						aria-label="Open account menu"
						aria-haspopup="menu"
						aria-expanded={showMenu}
						onclick={toggleProfileMenu}
					>
						<img src={avatarUrl} alt="" class="h-[27px] w-[27px] rounded-full object-cover" />
					</button>
					<ProfileMenu bind:showMenu className="absolute right-0 top-12" />
				</div>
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
