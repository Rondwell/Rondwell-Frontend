<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import ModuleGuard from '$lib/components/hq/ModuleGuard.svelte';
	import { clearAdminAuth, getAdminUser, isAdminAuthenticated } from '$lib/services/admin.services';
	import {
		adminRbac,
		hydrateAdminRbac,
		isHqFlagEnabled,
		resetAdminRbac
	} from '$lib/stores/adminRbac.store';
	import { onMount } from 'svelte';

	let isMobile = false;

	const PUBLIC_HQ_PATHS = ['/hq/login', '/hq/accept-invite', '/hq/forgot-password', '/hq/reset-password'];

	$: currentPath = $page.url.pathname;
	$: isPublicHqPage = PUBLIC_HQ_PATHS.some(
		(p) => currentPath === p || currentPath.startsWith(`${p}/`)
	);

	$: if (browser && !isPublicHqPage && !isAdminAuthenticated()) {
		goto('/hq/login');
	}

	$: if (browser && !isPublicHqPage && isAdminAuthenticated() && !$adminRbac.loaded && !$adminRbac.loading) {
		void hydrateAdminRbac();
	}

	$: cachedAdmin = browser ? getAdminUser() : null;
	$: adminUser = $adminRbac.admin || cachedAdmin;

	const fallbackMenuItems = [
		{ key: 'dashboard', label: 'Dashboard', path: '/hq', icon: 'dashboard', section: 'operations', status: 'ACTIVE' },
		{ key: 'users', label: 'Users', path: '/hq/users', icon: 'users', section: 'operations', status: 'ACTIVE' },
		{ key: 'events', label: 'Events', path: '/hq/events', icon: 'events', section: 'operations', status: 'ACTIVE' },
		{ key: 'collections', label: 'Collections', path: '/hq/collections', icon: 'collections', section: 'operations', status: 'ACTIVE' },
		{ key: 'kyc', label: 'KYC', path: '/hq/kyc', icon: 'compliance', section: 'operations', status: 'ACTIVE' },
		{ key: 'finance', label: 'Finance', path: '/hq/finance', icon: 'finance', section: 'operations', status: 'ACTIVE' },
		{ key: 'blasts', label: 'Broadcasts', path: '/hq/blasts', icon: 'broadcasts', section: 'operations', status: 'ACTIVE' },
		{ key: 'feedback', label: 'NPS & Feedback', path: '/hq/feedback', icon: 'feedback', section: 'operations', status: 'ACTIVE' },
		{ key: 'demos', label: 'Demo Requests', path: '/hq/demo-requests', icon: 'demos', section: 'operations', status: 'ACTIVE' },
		{ key: 'help_center', label: 'Help Center', path: '/hq/help-center', icon: 'help', section: 'operations', status: 'ACTIVE' },
		{ key: 'subscriptions', label: 'Subscriptions', path: '/hq/subscriptions', icon: 'subscriptions', section: 'operations', status: 'ACTIVE' },
		{ key: 'staff', label: 'Admin Staff', path: '/hq/staff', icon: 'staff', section: 'governance', status: 'ACTIVE' },
		{ key: 'roles', label: 'Roles & RBAC', path: '/hq/roles', icon: 'roles', section: 'governance', status: 'ACTIVE' },
		{ key: 'feature_flags', label: 'Feature Flags', path: '/hq/feature-flags', icon: 'flags', section: 'governance', status: 'ACTIVE' },
		{ key: 'modules', label: 'Module Loader', path: '/hq/modules', icon: 'modules', section: 'governance', status: 'ACTIVE' },
		{ key: 'audit', label: 'Audit Logs', path: '/hq/audit', icon: 'audit', section: 'governance', status: 'ACTIVE' },
		{ key: 'settings', label: 'Settings', path: '/hq/settings', icon: 'settings', section: 'governance', status: 'ACTIVE' }
	];

	// Top-level sidebar modules exclude finance sub-module entries (key starting with "finance.")
	$: resolvedSidebarItems = (() => {
		if ($adminRbac.loaded && $adminRbac.modules.length > 0) {
			return $adminRbac.modules
				.filter((m) => m.accessible && !m.key.startsWith('finance.') && m.routePath)
				.sort((a, b) => a.order - b.order)
				.map((m) => ({
					key: m.key,
					label: m.name,
					path: m.routePath,
					icon: m.icon || 'module',
					section: m.section || 'operations',
					status: m.status
				}));
		}
		return fallbackMenuItems;
	})();

	$: operationsItems = resolvedSidebarItems.filter((i) => i.section === 'operations');
	$: governanceItems = resolvedSidebarItems.filter((i) => i.section !== 'operations');
	$: maintenanceBannerEnabled = isHqFlagEnabled($adminRbac, 'hq_maintenance_banner', false);
	$: maintenanceBannerPayload = $adminRbac.featureFlags?.hq_maintenance_banner?.payload || {};

	function checkScreenSize() {
		if (browser) isMobile = window.innerWidth < 768;
	}

	onMount(() => {
		checkScreenSize();
		window.addEventListener('resize', checkScreenSize);
		if (!isPublicHqPage && isAdminAuthenticated()) {
			void hydrateAdminRbac();
		}
		return () => window.removeEventListener('resize', checkScreenSize);
	});

	async function handleLogout() {
		resetAdminRbac();
		await clearAdminAuth();
		await goto('/hq/login');
	}

	$: activePath = (() => {
		if (currentPath === '/hq') return '/hq';
		let best = '/hq';
		for (const item of resolvedSidebarItems) {
			if (item.path !== '/hq' && (currentPath === item.path || currentPath.startsWith(`${item.path}/`))) {
				if (item.path.length > best.length) best = item.path;
			}
		}
		if (best === '/hq' && (currentPath.startsWith('/hq/aml') || currentPath.startsWith('/hq/beneficiaries') || currentPath.startsWith('/hq/reconciliation') || currentPath.startsWith('/hq/recon-backfill') || currentPath.startsWith('/hq/wallet-audit') || currentPath.startsWith('/hq/wallets') || currentPath.startsWith('/hq/slo') || currentPath.startsWith('/hq/alerts'))) {
			return '/hq/finance';
		}
		return best;
	})();
</script>

<svelte:head>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#if isPublicHqPage}
	<slot />
{:else}
	<div
		class="relative flex min-h-screen flex-col text-sm font-medium md:flex-row"
		style="background-image: linear-gradient(180deg, #d1e8f5 0%, #EAF2F5 17%, #f4f5f6 35%);"
	>
		<!-- ─── MOBILE: Top bar + horizontal nav ─── -->
		{#if isMobile}
			<div class="flex items-center justify-between px-4 py-3">
				<a href="/hq" class="flex items-center gap-2">
					<img src="/logo.svg" alt="Rondwell" class="h-7 w-auto" />
					<span class="rounded bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">HQ</span>
				</a>
				<button on:click={handleLogout} aria-label="Sign out" class="text-gray-400 hover:text-red-500">
					<svg width="20" height="20" viewBox="0 0 18 18" fill="none"><path d="M6.675 5.67c.233-2.7 1.62-3.803 4.658-3.803h.098c3.352 0 4.695 1.343 4.695 4.695v5.89c0 3.353-1.343 4.695-4.695 4.695h-.098c-3.015 0-4.402-1.088-4.65-3.743" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.25 9H2.715M4.388 6.488L1.875 9l2.513 2.513" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
				</button>
			</div>

			<nav class="custom-scrollbar flex gap-2 overflow-x-auto overflow-y-hidden whitespace-nowrap px-4 pb-4">
				{#each resolvedSidebarItems as item}
					<a
						href={item.path}
						class="flex flex-shrink-0 cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm transition
							{item.path === activePath ? 'selected text-[#DB3EC6]' : 'text-[#808080]'}"
					>
						{item.label}
					</a>
				{/each}
				<div class="w-4 flex-shrink-0"></div>
			</nav>
		{/if}

		<!-- ─── DESKTOP: Fixed sidebar with space reserved ─── -->
		{#if !isMobile}
			<div class="relative hidden md:block md:min-w-[260px]">
				<aside class="fixed left-0 top-0 z-10 hidden h-screen w-[260px] flex-col items-start justify-start gap-5 border-r border-gray-200/60 px-5 py-7 md:flex overflow-hidden">
					<!-- Logo -->
					<a href="/hq" class="flex items-center gap-2 flex-shrink-0 px-1">
						<img src="/logo.svg" alt="Rondwell" class="h-7 w-auto" />
						<span class="rounded bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">HQ</span>
					</a>

					<!-- Dynamic Module Nav Items -->
					<nav class="w-full flex-1 space-y-5 overflow-y-auto min-h-0 pr-1">
						{#if operationsItems.length > 0}
							<div class="space-y-1">
								<p class="px-3 pb-1 text-[10px] font-semibold tracking-wider text-gray-400 uppercase">Operations</p>
								{#each operationsItems as item}
									<a
										href={item.path}
										class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 transition
											{item.path === activePath ? 'selected text-[#DB3EC6]' : 'text-[#808080] hover:bg-white/60'}"
									>
										<span class="flex items-center gap-3 min-w-0">
											<span class="h-5 w-5 flex-shrink-0">
												{#if item.icon === 'dashboard'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M7.5 2.5H4.167A1.667 1.667 0 002.5 4.167V7.5A1.667 1.667 0 004.167 9.167H7.5A1.667 1.667 0 009.167 7.5V4.167A1.667 1.667 0 007.5 2.5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M15.833 2.5H12.5a1.667 1.667 0 00-1.667 1.667V7.5a1.667 1.667 0 001.667 1.667h3.333A1.667 1.667 0 0017.5 7.5V4.167A1.667 1.667 0 0015.833 2.5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M7.5 10.833H4.167A1.667 1.667 0 002.5 12.5v3.333a1.667 1.667 0 001.667 1.667H7.5a1.667 1.667 0 001.667-1.667V12.5A1.667 1.667 0 007.5 10.833z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M15.833 10.833H12.5a1.667 1.667 0 00-1.667 1.667v3.333a1.667 1.667 0 001.667 1.667h3.333a1.667 1.667 0 001.667-1.667V12.5a1.667 1.667 0 00-1.667-1.667z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
												{:else if item.icon === 'users'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 10a4.167 4.167 0 100-8.333A4.167 4.167 0 0010 10z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M2.5 17.5c0-2.761 3.358-5 7.5-5s7.5 2.239 7.5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
												{:else if item.icon === 'events'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M6.667 1.667v2.5M13.333 1.667v2.5M2.917 7.575h14.166M17.5 7.083v5.834c0 2.5-1.25 4.166-4.167 4.166H6.667c-2.917 0-4.167-1.666-4.167-4.166V7.083c0-2.5 1.25-4.166 4.167-4.166h6.666c2.917 0 4.167 1.666 4.167 4.166z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'collections'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M14.167 8.333h1.666c1.667 0 2.5-.833 2.5-2.5V4.167c0-1.667-.833-2.5-2.5-2.5h-1.666c-1.667 0-2.5.833-2.5 2.5v1.666c0 1.667.833 2.5 2.5 2.5zM4.167 18.333h1.666c1.667 0 2.5-.833 2.5-2.5v-1.666c0-1.667-.833-2.5-2.5-2.5H4.167c-1.667 0-2.5.833-2.5 2.5v1.666c0 1.667.833 2.5 2.5 2.5z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 8.333A3.333 3.333 0 105 1.667a3.333 3.333 0 000 6.666zM15 18.333a3.333 3.333 0 100-6.666 3.333 3.333 0 000 6.666z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'compliance'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 1.667l-7.5 3.333v5c0 4.583 3.125 8.875 7.5 9.583 4.375-.708 7.5-5 7.5-9.583v-5L10 1.667z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.5 10l1.667 1.667L12.5 8.333" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'finance'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M2.5 17.5h15M2.5 17.5V12.5M5.833 17.5V9.167M9.167 17.5V6.667M12.5 17.5V10.833M15.833 17.5V4.167" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'broadcasts'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M15.833 6.667v6.666a2.5 2.5 0 01-3.333 2.357L7.5 14.167H5a2.5 2.5 0 01-2.5-2.5V8.333a2.5 2.5 0 012.5-2.5h2.5l5-1.523a2.5 2.5 0 013.333 2.357z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M6.667 14.167v2.5a1.667 1.667 0 003.333 0v-1.667" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'feedback'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 17.5a7.5 7.5 0 10-7.5-7.5c0 1.44.406 2.785 1.11 3.927L2.5 17.5l3.573-1.11A7.466 7.466 0 0010 17.5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.5 9.5h5M7.5 12h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
												{:else if item.icon === 'help'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M5 2.5h7.5L17.5 7.5v10c0 .92-.746 1.667-1.667 1.667H5A1.667 1.667 0 013.333 17.5v-13.333C3.333 3.247 4.08 2.5 5 2.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M11.667 2.5v5h5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M6.667 11.667h6.666M6.667 14.583h4.166" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
												{:else if item.icon === 'demos'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M2.5 6.667c0-1.667.833-2.5 2.5-2.5h10c1.667 0 2.5.833 2.5 2.5v6.666c0 1.667-.833 2.5-2.5 2.5H5c-1.667 0-2.5-.833-2.5-2.5V6.667z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8.333 8.75l3.334 1.25-3.334 1.25V8.75z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M6.667 17.5h6.666" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
												{:else if item.icon === 'subscriptions'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M2.5 7.5h15M5.833 13.333h3.334M2.5 6.167v7.666c0 2.5 1.25 3.334 3.75 3.334h7.5c2.5 0 3.75-.834 3.75-3.334V6.167c0-2.5-1.25-3.334-3.75-3.334h-7.5c-2.5 0-3.75.834-3.75 3.334z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="3" stroke="currentColor" stroke-width="1.5"/></svg>
												{/if}
											</span>
											<span class="truncate text-sm font-light">{item.label}</span>
										</span>
										{#if item.status === 'BETA'}
											<span class="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700">BETA</span>
										{:else if item.status === 'MAINTENANCE'}
											<span class="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">MAINT</span>
										{/if}
									</a>
								{/each}
							</div>
						{/if}

						{#if governanceItems.length > 0}
							<div class="space-y-1">
								<p class="px-3 pb-1 text-[10px] font-semibold tracking-wider text-gray-400 uppercase">Governance &amp; System</p>
								{#each governanceItems as item}
									<a
										href={item.path}
										class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 transition
											{item.path === activePath ? 'selected text-[#DB3EC6]' : 'text-[#808080] hover:bg-white/60'}"
									>
										<span class="flex items-center gap-3 min-w-0">
											<span class="h-5 w-5 flex-shrink-0">
												{#if item.icon === 'staff'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M13.333 17.5v-1.667a3.333 3.333 0 00-3.333-3.333H5a3.333 3.333 0 00-3.333 3.333V17.5M7.5 9.167a3.333 3.333 0 100-6.667 3.333 3.333 0 000 6.667zM18.333 17.5v-1.667a3.333 3.333 0 00-2.5-3.225M13.333 2.608a3.333 3.333 0 010 6.45" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'roles'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M12.5 8.333a4.167 4.167 0 10-3.958 5.458l1.625 1.625H12.5v1.667h1.667v1.667H17.5v-3.125l-4.292-4.292c.46-.89.792-1.883.792-3z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'flags'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M3.333 17.5V3.333m0 0h9.167l-1.667 3.334L12.5 10H3.333" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'modules'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 1.667L2.5 5.833 10 10l7.5-4.167L10 1.667zM2.5 14.167L10 18.333l7.5-4.166M2.5 10L10 14.167 17.5 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else if item.icon === 'audit'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M11.667 1.667H5a1.667 1.667 0 00-1.667 1.666v13.334A1.667 1.667 0 005 18.333h10a1.667 1.667 0 001.667-1.666V6.667l-5-5z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.667 1.667v5h5M6.667 10.833h6.666M6.667 14.167h4.166" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
												{:else if item.icon === 'settings'}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M1.667 10.733V9.267c0-.734.6-1.334 1.333-1.334.95 0 1.342-.666.867-1.483a1.004 1.004 0 01.366-1.367l1.434-.825a.88.88 0 011.2.333l.083.142c.467.816 1.234.816 1.7 0l.084-.142a.88.88 0 011.2-.333l1.433.825a1.004 1.004 0 01.367 1.367c-.475.817-.084 1.483.866 1.483.734 0 1.334.6 1.334 1.334v1.466c0 .734-.6 1.334-1.334 1.334-.95 0-1.341.666-.866 1.483a1.004 1.004 0 01-.367 1.367l-1.433.825a.88.88 0 01-1.2-.333l-.084-.142c-.466-.817-1.233-.817-1.7 0l-.083.142a.88.88 0 01-1.2.333l-1.434-.825a1.004 1.004 0 01-.366-1.367c.475-.817.083-1.483-.867-1.483a1.338 1.338 0 01-1.333-1.334z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/></svg>
												{:else}
													<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="14" height="14" rx="3" stroke="currentColor" stroke-width="1.5"/></svg>
												{/if}
											</span>
											<span class="truncate text-sm font-light">{item.label}</span>
										</span>
										{#if item.status === 'BETA'}
											<span class="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700">BETA</span>
										{:else if item.status === 'MAINTENANCE'}
											<span class="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">MAINT</span>
										{/if}
									</a>
								{/each}
							</div>
						{/if}
					</nav>

					<!-- Admin Profile + Role Badge + Logout -->
					<div class="w-full border-t border-gray-200/60 pt-4 flex-shrink-0">
						<div class="mb-3 flex items-center gap-3 px-1">
							<div class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#513BE2]/10 text-sm font-semibold text-[#513BE2]">
								{adminUser?.name?.charAt(0) || 'A'}
							</div>
							<div class="flex-1 overflow-hidden">
								<p class="truncate text-sm font-medium text-gray-800">{adminUser?.name || 'Admin'}</p>
								<p class="truncate text-xs text-gray-400">{adminUser?.email || ''}</p>
								{#if adminUser?.roleName || adminUser?.role}
									<span class="mt-1 inline-block rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">
										{adminUser?.roleName || (adminUser?.role === 'super_admin' ? 'Super Admin' : 'Admin')}
									</span>
								{/if}
							</div>
						</div>
						<button on:click={handleLogout} class="flex w-full items-center gap-2 rounded-lg px-4 py-2 text-sm text-red-500 transition hover:bg-red-50">
							<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M6.675 5.67c.233-2.7 1.62-3.803 4.658-3.803h.098c3.352 0 4.695 1.343 4.695 4.695v5.89c0 3.353-1.343 4.695-4.695 4.695h-.098c-3.015 0-4.402-1.088-4.65-3.743" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.25 9H2.715M4.388 6.488L1.875 9l2.513 2.513" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
							Sign Out
						</button>
					</div>
				</aside>
			</div>
		{/if}

		<!-- ─── Main Content Area ─── -->
		<main class="relative flex min-h-screen w-full min-w-0 flex-col overflow-x-hidden p-3 md:p-5">
			{#if maintenanceBannerEnabled}
				<div class="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
					{maintenanceBannerPayload?.message || 'Scheduled platform maintenance notice is active.'}
				</div>
			{/if}
			{#if adminUser?.mustChangePassword && !currentPath.startsWith('/hq/settings')}
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
					<span><strong>Action Required:</strong> You signed in with a temporary password. Please update your password now.</span>
					<a href="/hq/settings?tab=security&forcePasswordChange=1" class="rounded-lg bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700">
						Change Password
					</a>
				</div>
			{/if}
			<div class="content-bg flex w-full flex-1 flex-col px-3 py-4 md:p-6 lg:p-8">
				<ModuleGuard {currentPath}>
					<slot />
				</ModuleGuard>
			</div>
		</main>
	</div>
{/if}

<style>
	.selected {
		background: rgba(219, 62, 198, 0.22);
		border: 1px solid #db3ec6;
		border-radius: 12px;
	}

	.content-bg {
		background: rgba(255, 255, 255, 0.08);
		box-shadow:
			0px 0px 0px 1px rgba(64, 87, 109, 0.04),
			0px 6px 20px -4px rgba(64, 87, 109, 0.3);
		border-radius: 12px;
	}
</style>
