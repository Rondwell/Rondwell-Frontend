<!-- src/routes/+page.svelte -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import CollectionCard from '$lib/components/CollectionCard.svelte';
	import EventCard from '$lib/components/EventCard.svelte';
	import OnboardingBanner from '$lib/components/OnboardingBanner.svelte';
	import { getMyEvents, getMySubscribedCollections } from '$lib/services/event.services';
	import { getEarningsSummary, getWalletBalance } from '$lib/services/wallet.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { isPlusUser, loadSubscription, subscriptionStore } from '$lib/stores/subscription.store';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	let activeTab: 'Created' | 'Attending' = 'Created';
	let createdEvents: any[] = [];
	let attendingEvents: any[] = [];
	let subscribedCollections: any[] = [];
	let pageReady = false;

	// Stats
	let totalRevenue = 0;
	let totalEvents = 0;
	let totalAttendees = 0;
	let walletBalance = 0;

	// Each source fails on its own. A failure renders "Unavailable — Retry"
	// where its numbers would be, never a zero or an empty state that looks real.
	let eventsError = false;
	let collectionsError = false;
	let walletError = false;
	let revenueError = false;

	onMount(async () => {
		if (!$isAuthenticated) return;
		loadSubscription();
		await Promise.all([loadEvents(), loadCollections(), loadWallet(), loadRevenue()]);
		pageReady = true;
	});

	async function loadEvents() {
		eventsError = false;
		try {
			createdEvents = await getMyEvents();
			totalEvents = createdEvents.length;
			totalAttendees = createdEvents.reduce((sum: number, e: any) => sum + (e.attendeeCount ?? 0), 0);
		} catch (e) {
			eventsError = true;
			reportNonFatal('overview:events', e);
		}
	}

	async function loadCollections() {
		collectionsError = false;
		try {
			subscribedCollections = await getMySubscribedCollections();
		} catch (e) {
			collectionsError = true;
			reportNonFatal('overview:subscribed-collections', e);
		}
	}

	async function loadWallet() {
		walletError = false;
		try {
			const wallet = await getWalletBalance();
			const agg = wallet?.aggregatedBalance;
			// Canonical NET wallet balance (naira). `aggregatedBalance` is now
			// derived from the wallet's real balance, not gross ticket totals.
			if (agg) {
				walletBalance = agg.totalEarnings ?? agg.withdrawable ?? 0;
			} else {
				// Fallback: raw balance is kobo — convert to naira.
				walletBalance = (Number(wallet?.balance?.NGN ?? 0)) / 100;
			}
		} catch (e) {
			walletError = true;
			reportNonFatal('overview:wallet', e);
		}
	}

	async function loadRevenue() {
		revenueError = false;
		try {
			const earnings = await getEarningsSummary();
			const items = Array.isArray(earnings) ? earnings : [];
			// Total Revenue = NET earnings (after platform fee), not gross.
			// getEarningsSummary returns integer kobo; convert to naira for display.
			totalRevenue = items.reduce((sum: number, e: any) => sum + (e.netAmount ?? 0), 0) / 100;
		} catch (e) {
			revenueError = true;
			reportNonFatal('overview:revenue', e);
		}
	}

	/** Which stat tile a failed source affects, and how to retry it. */
	function statFailure(icon: string): (() => Promise<void>) | null {
		switch (icon) {
			case 'revenue': return revenueError ? loadRevenue : null;
			case 'events':
			case 'attendees': return eventsError ? loadEvents : null;
			case 'wallet': return walletError ? loadWallet : null;
			default: return null;
		}
	}

	function normalizeEvent(e: any) {
		const locDetails = e.locationDetails;
		let location = 'TBD';
		let locationIcon = '/location.svg';
		if (e.eventType === 'VIRTUAL' && locDetails?.virtual?.platform) {
			location = locDetails.virtual.platform;
			locationIcon = '/zoom.svg';
		} else if (locDetails?.physical?.venueName) {
			location = locDetails.physical.venueName;
		} else if (e.eventType === 'HYBRID') {
			location = 'Hybrid';
		}
		return {
			id: e._id ?? e.id,
			startDateTime: e.startDateTime,
			endDateTime: e.endDateTime,
			date: e.startDateTime ? new Date(e.startDateTime).toISOString().split('T')[0] : '',
			time: e.startDateTime
				? new Date(e.startDateTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
				: '',
			title: e.title ?? 'Untitled Event',
			organizers: e.eventOrganizerName ?? '',
			organizer: e.eventOrganizerName ?? '',
			location,
			locationDetails: e.locationDetails,
			locationIcon,
			eventType: e.eventType,
			status: e.eventStatus ?? 'DRAFT',
			availability: '',
			attendees: e.attendeeCount ?? 0,
			attendeeCount: e.attendeeCount ?? 0,
			image: e.displayPictureUrl ?? e.coverPictureUrl ?? '/events.png',
			displayPictureUrl: e.displayPictureUrl,
			coverPictureUrl: e.coverPictureUrl,
			tag: e.tags?.[0] ?? '',
			tags: Array.isArray(e.tags) ? e.tags : [],
			category: e.category ?? '',
			customLinkSlug: e.customLinkSlug ?? '',
			slug: e.customLinkSlug ?? e.slug ?? '',
			themeColor: e.themeColor,
			themeFont: e.themeFont,
			registrationType: e.registrationType,
			registrationOpen: e.registrationOpen,
		};
	}

	$: latestEvent = (() => {
		const source = activeTab === 'Created' ? createdEvents : attendingEvents;
		if (!source.length) return null;
		const sorted = [...source].sort((a, b) => {
			const da = new Date(a.startDateTime ?? 0).getTime();
			const db = new Date(b.startDateTime ?? 0).getTime();
			return db - da;
		});
		return normalizeEvent(sorted[0]);
	})();

	$: latestEventDate = latestEvent?.date
		? {
			formatted: new Date(latestEvent.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
			weekday: new Date(latestEvent.date).toLocaleDateString('en-US', { weekday: 'long' }),
		}
		: null;

	const statsCards = [
		{
			title: 'Total Revenue',
			icon: 'revenue',
			color: '#AB46DD',
			bg: '#F2E4F8',
		},
		{
			title: 'Total Events',
			icon: 'events',
			color: '#146AEB',
			bg: '#E2E8FC',
		},
		{
			title: 'Total Attendees',
			icon: 'attendees',
			color: '#3CBD2C',
			bg: '#E3F4E1',
		},
		{
			title: 'Wallet Balance',
			icon: 'wallet',
			color: '#D79917',
			bg: '#FFF7D8',
		},
	];

	function getStatValue(icon: string): string {
		switch (icon) {
			case 'revenue': return `N${totalRevenue.toLocaleString()}`;
			case 'events': return totalEvents.toString();
			case 'attendees': return totalAttendees.toLocaleString();
			case 'wallet': return `N${walletBalance.toLocaleString()}`;
			default: return '0';
		}
	}

	function normalizeSubscribedCollection(c: any) {
		return {
			_id: c._id ?? c.id,
			name: c.name ?? 'Unnamed Collection',
			description: c.description ?? '',
			image: c.profilePictureUrl ?? c.coverBannerUrl ?? '/events.png',
			profilePictureUrl: c.profilePictureUrl,
			slug: c.slug,
			subscriberCount: c.subscriberCount ?? 0,
			eventCount: c.eventCount ?? 0,
			upcomingEvents: (c.upcomingEvents ?? []).map((e: any) => ({
				title: e.title ?? '',
				date: e.startDateTime
					? new Date(e.startDateTime).toLocaleDateString('en-US', {
							weekday: 'short',
							month: 'short',
							day: 'numeric',
							hour: 'numeric',
							minute: '2-digit'
						})
					: '',
			})),
		};
	}
</script>

<svelte:head>
	<title>Dashboard | Rondwell</title>
	<meta name="description" content="Your Rondwell dashboard. Manage events, track revenue, and view analytics." />
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#if !pageReady}
	<!-- Full-page skeleton: renders once, no layout shift -->
	<div class="w-full animate-pulse">
		<!-- Welcome header skeleton -->
		<div class="mb-8">
			<div class="mb-4 h-9 w-56 rounded bg-gray-200"></div>

			<!-- Stats cards skeleton -->
			<div class="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
				{#each Array(4) as _}
					<div class="flex flex-col justify-between rounded-2xl border border-gray-100 bg-white p-4">
						<div class="mb-3 flex items-center justify-between">
							<div class="h-10 w-10 rounded-full bg-gray-200"></div>
							<div class="h-5 w-16 rounded bg-gray-200"></div>
						</div>
						<div class="h-7 w-28 rounded bg-gray-200"></div>
						<div class="mt-1 h-3 w-20 rounded bg-gray-200"></div>
					</div>
				{/each}
			</div>

			<!-- Welcome card skeleton -->
			<div class="flex min-h-[181.5px] flex-col gap-4 rounded-lg bg-[#FDFDFD] p-3 md:flex-row md:p-6">
				<div class="flex w-full items-center justify-center rounded bg-gray-200 p-5 md:h-[144px] md:max-w-[195.09px]"></div>
				<div class="flex flex-1 flex-col justify-between">
					<div class="space-y-2">
						<div class="h-6 w-48 rounded bg-gray-200"></div>
						<div class="h-4 w-full max-w-[500px] rounded bg-gray-200"></div>
					</div>
					<div class="mt-4 flex items-center justify-between">
						<div class="flex gap-1">
							{#each Array(4) as _}
								<div class="h-1 w-8 rounded bg-gray-200"></div>
							{/each}
						</div>
						<div class="h-[38px] w-20 rounded bg-gray-200"></div>
					</div>
				</div>
			</div>
		</div>

		<!-- Latest Event skeleton -->
		<div class="mb-8">
			<div class="mb-4 flex items-center justify-between">
				<div class="h-8 w-36 rounded bg-gray-200"></div>
				<div class="h-[50px] w-52 rounded bg-gray-200"></div>
			</div>
			<div class="flex flex-col items-stretch gap-4 md:flex-row">
				<div class="flex w-full max-w-[120px] justify-between">
					<div class="flex flex-col gap-2">
						<div class="h-5 w-16 rounded bg-gray-200"></div>
						<div class="h-4 w-20 rounded bg-gray-200"></div>
					</div>
					<div class="hidden w-[11.75px] flex-col items-center justify-center gap-1 md:flex">
						<span class="h-[11.75px] w-[11.75px] rounded-full bg-gray-200"></span>
						<span class="ml-1 h-full border-2 border-dashed border-gray-200"></span>
					</div>
				</div>
				<div class="flex w-full max-w-[687px] flex-col gap-4">
					<div class="flex gap-4 rounded-md bg-[#FDFDFD] p-6">
						<div class="flex-1 space-y-3">
							<div class="h-3 w-16 rounded bg-gray-200"></div>
							<div class="h-5 w-48 rounded bg-gray-200"></div>
							<div class="h-3 w-32 rounded bg-gray-200"></div>
							<div class="h-8 w-28 rounded bg-gray-200"></div>
						</div>
						<div class="h-30 w-30 flex-shrink-0 rounded-xl bg-gray-200"></div>
					</div>
				</div>
			</div>
		</div>
	</div>
{:else}
	<div class="w-full space-y-8">
		<!-- Welcome Header -->
		<div class="space-y-6">
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div>
					<span class="inline-flex items-center gap-1.5 rounded-full bg-white/75 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#513BE2] uppercase ring-1 ring-black/6 backdrop-blur-md">
						<Icon icon="solar:home-smile-bold-duotone" class="h-3.5 w-3.5" />
						Organizer Telemetry
					</span>
					<h1 class="mt-2 text-2xl font-bold tracking-tight text-[#17161E] sm:text-3xl">Welcome Aboard</h1>
				</div>
				<a
					href="/create-event"
					class="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#17161E] px-5 text-xs font-semibold text-white no-underline shadow-xs transition hover:bg-[#2C2C34]"
				>
					<Icon icon="solar:add-circle-bold" class="h-4 w-4" />
					<span>Create Event</span>
				</a>
			</div>

			<!-- Bento Stats Cards -->
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
				{#each statsCards as card}
					<div class="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-white/85 bg-white/88 p-5 shadow-[0_8px_24px_-6px_rgba(18,16,36,0.05)] backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
						<div class="mb-3 flex items-center justify-between">
							<div class="flex h-10 w-10 items-center justify-center rounded-xl" style="background-color: {card.bg}">
								{#if card.icon === 'revenue'}
									<svg width="20" height="20" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
										<path d="M6.5625 10.6875C6.5625 11.5275 7.2075 12.2025 8.0025 12.2025H9.6225C10.3125 12.2025 10.875 11.6175 10.875 10.8975C10.875 10.1175 10.53 9.84 10.0275 9.66L7.41 8.7375C6.9075 8.5575 6.5625 8.28 6.5625 7.5C6.5625 6.78 7.125 6.195 7.815 6.195H9.435C10.23 6.195 10.875 6.87 10.875 7.71" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M8.71875 5.25V13.125" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M16.5 9C16.5 13.14 13.14 16.5 9 16.5C4.86 16.5 1.5 13.14 1.5 9C1.5 4.86 4.86 1.5 9 1.5C13.14 1.5 16.5 4.86 16.5 9Z" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
									</svg>
								{:else if card.icon === 'events'}
									<svg width="20" height="20" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
										<path d="M6 1.5V3.75" stroke="{card.color}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M12 1.5V3.75" stroke="{card.color}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M2.625 6.8175H15.375" stroke="{card.color}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M15.75 6.375V12.75C15.75 15 14.625 16.5 12 16.5H6C3.375 16.5 2.25 15 2.25 12.75V6.375C2.25 4.125 3.375 2.625 6 2.625H12C14.625 2.625 15.75 4.125 15.75 6.375Z" stroke="{card.color}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M8.99625 10.275H9.003" stroke="{card.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M6.22049 10.275H6.22724" stroke="{card.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M6.22049 12.525H6.22724" stroke="{card.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
									</svg>
								{:else if card.icon === 'attendees'}
									<svg width="20" height="20" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
										<path d="M6.8625 8.145C6.7875 8.1375 6.6975 8.1375 6.615 8.145C4.8525 8.085 3.4425 6.63 3.4425 4.8525C3.4425 3.0375 4.9125 1.5675 6.7425 1.5675C8.5575 1.5675 10.0425 3.0375 10.0425 4.8525C10.035 6.63 8.625 8.085 6.8625 8.145Z" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M12.2925 3C13.725 3 14.8725 4.155 14.8725 5.58C14.8725 6.975 13.77 8.1075 12.39 8.16C12.33 8.1525 12.2625 8.1525 12.195 8.16" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M3.1175 10.9275C1.3175 12.1575 1.3175 14.1525 3.1175 15.375C5.1575 16.7625 8.5775 16.7625 10.6175 15.375C12.4175 14.1475 12.4175 12.1525 10.6175 10.9275C8.585 9.5475 5.165 9.5475 3.1175 10.9275Z" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M13.6875 15C14.2275 14.8875 14.7375 14.67 15.165 14.3475C16.32 13.4775 16.32 12.0375 15.165 11.1675C14.745 10.8525 14.2425 10.6425 13.71 10.5225" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
									</svg>
								{:else}
									<svg width="20" height="20" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
										<path d="M9.75 6.9375H5.25" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M16.5 8.49V9.5175C16.5 9.8325 16.2525 10.0875 15.93 10.1025H14.4075C13.785 10.1025 13.215 9.6375 13.1625 9.015C13.1275 8.6475 13.2675 8.3025 13.5075 8.0625C13.72 7.845 14.0125 7.72 14.3325 7.72H15.93C16.2525 7.735 16.5 7.99 16.5 8.49Z" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
										<path d="M13.5075 8.0625C13.2675 8.3025 13.1275 8.6475 13.1625 9.015C13.215 9.6375 13.785 10.1025 14.4075 10.1025H15.93V11.25C15.93 13.5 14.43 15 12.18 15H5.25C3 15 1.5 13.5 1.5 11.25V6.75C1.5 4.7025 2.7525 3.27 4.6425 3.045C4.8375 3.015 5.04 3 5.25 3H12.18C12.375 3 12.5625 3.0075 12.7425 3.0375C14.655 3.2475 15.93 4.68 15.93 6.75V7.72H14.3325C14.0125 7.72 13.72 7.845 13.5075 8.0625Z" stroke="{card.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
									</svg>
								{/if}
							</div>
							<span class="rounded-md px-2 py-0.5 text-[10px] font-medium" style="background-color: {card.bg}; color: {card.color}">
								{card.icon === 'revenue' ? 'This Month' : card.icon === 'wallet' ? '' : 'All Time'}
							</span>
						</div>
						{#if statFailure(card.icon)}
							<div class="text-2xl font-bold text-gray-400" aria-hidden="true">—</div>
							<InlineRetry compact message="Unavailable" onRetry={statFailure(card.icon) ?? undefined} />
						{:else}
							<div class="text-2xl font-bold text-gray-900">{getStatValue(card.icon)}</div>
						{/if}
						<div class="mt-1 text-xs text-gray-500">{card.title}</div>
					</div>
				{/each}
			</div>

			<!-- Subscription Tier Card -->
			{#if $subscriptionStore.loaded}
				<div class="flex items-center justify-between rounded-3xl border {$isPlusUser ? 'border-pink-200/80 bg-gradient-to-r from-pink-50/90 to-purple-50/90' : 'border-white/85 bg-white/88'} p-4 shadow-xs backdrop-blur-md transition hover:shadow-md sm:px-6">
					<div class="flex items-center gap-3">
						<div class="flex h-10 w-10 items-center justify-center rounded-2xl {$isPlusUser ? 'bg-pink-100' : 'bg-black/5'}">
							<Icon icon={$isPlusUser ? 'mdi:star-circle' : 'mdi:account-circle-outline'} class="{$isPlusUser ? 'text-xl text-pink-500' : 'text-xl text-gray-500'}" />
						</div>
						<div>
							<div class="flex items-center gap-2">
								<span class="text-sm font-bold text-[#17161E]">{$subscriptionStore.tier === 'PLUS' ? 'Rondwell PLUS' : 'Rondwell FREE'}</span>
								{#if $subscriptionStore.subscriptionStatus}
									<span class="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase
										{$subscriptionStore.subscriptionStatus === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : ''}
										{$subscriptionStore.subscriptionStatus === 'TRIALING' ? 'bg-blue-100 text-blue-700' : ''}
										{$subscriptionStore.subscriptionStatus === 'PAST_DUE' ? 'bg-rose-100 text-rose-700' : ''}
									">{$subscriptionStore.subscriptionStatus.toLowerCase().replace('_', ' ')}</span>
								{/if}
							</div>
							<p class="text-xs text-[#6B6878]">
								{#if $isPlusUser}
									{$subscriptionStore.feePercent}% platform fee · {$subscriptionStore.billingCycle?.toLowerCase() ?? ''} billing
								{:else}
									{$subscriptionStore.feePercent}% platform fee · Upgrade to unlock more
								{/if}
							</p>
						</div>
					</div>
					<button
						on:click={() => goto('/subscription')}
						class="rounded-full {$isPlusUser ? 'border border-pink-300 bg-white text-pink-700 hover:bg-pink-50' : 'bg-gradient-to-r from-[#DB3E6C] to-[#AB46DD] text-white hover:opacity-95'} px-5 py-2 text-xs font-semibold shadow-xs transition"
					>
						{$isPlusUser ? 'Manage' : 'Upgrade'}
					</button>
				</div>
			{/if}

			<!-- Welcome Card -->
			<OnboardingBanner
				storageKey="onboarding_overview_dismissed"
				slides={[
					{
						title: 'Welcome to Rondwell',
						body: 'Rondwell lets you easily share and manage your events. Every event on Rondwell is part of a Collection, so you can manage them all in one place.'
					},
					{
						title: 'Create & manage events',
						body: 'Head to Events on the sidebar to create an event, publish it, sell tickets, and track registrations and attendees in real time.'
					},
					{
						title: 'Track revenue & payouts',
						body: 'Your dashboard shows total revenue, attendees and wallet balance at a glance. Withdraw earnings to your bank straight from your wallet.'
					},
					{
						title: 'Grow with Collections & Plus',
						body: 'Group related events into Collections and let people subscribe. Upgrade your plan anytime to lower platform fees and unlock more features.'
					}
				]}
			/>
		</div>

		<!-- Latest Event Section -->
		<div class="mb-8 w-full">
			<div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<h2 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">Latest Event</h2>

				<div class="flex w-fit shrink-0 rounded-full bg-white/75 p-1 ring-1 ring-black/8 backdrop-blur-md">
					<button
						type="button"
						class={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${activeTab === 'Created' ? 'bg-[#17161E] text-white shadow-xs' : 'text-[#6B6878] hover:text-[#17161E]'}`}
						on:click={() => (activeTab = 'Created')}
					>
						Created
					</button>
					<button
						type="button"
						class={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${activeTab === 'Attending' ? 'bg-[#17161E] text-white shadow-xs' : 'text-[#6B6878] hover:text-[#17161E]'}`}
						on:click={() => (activeTab = 'Attending')}
					>
						Attending
					</button>
				</div>
			</div>

			{#if activeTab === 'Created' && eventsError}
				<InlineRetry message="We couldn't load your events." onRetry={loadEvents} />
			{:else if latestEvent}
				<div class="mb-12 w-full space-y-10">
					<div class="flex flex-col items-stretch gap-4 md:flex-row">
						<div class="flex w-full max-w-[120px] justify-between">
							<div>
								<div class="text-lg">{latestEventDate?.formatted}</div>
								<div class="text-lg text-[#B9BABA]">{latestEventDate?.weekday}</div>
							</div>
							<div class="hidden w-[11.75px] flex-col items-center justify-center gap-1 md:flex">
								<span class="h-[11.75px] w-[11.75px] rounded-full bg-[#D9D9D9]"></span>
								<span class="ml-1 h-full border-2 border-dashed border-[#D9D9D9]"></span>
							</div>
						</div>
						<div class="flex w-full max-w-[687px] flex-col gap-4">
							{#if activeTab === 'Created'}
								<a href={`/events/${latestEvent.id}`} class="block no-underline">
									<EventCard event={latestEvent} type="mine" variant="landscape" disableLink={true} />
								</a>
							{:else}
								<a href={`/event-page/${latestEvent.id}`} class="block no-underline">
									<EventCard event={latestEvent} type="attending" variant="landscape" disableLink={true} />
								</a>
							{/if}
						</div>
					</div>
				</div>

				<div class="flex justify-center">
					<a
						href="/events"
						class="rounded-md bg-[#F4F4F4] px-6 py-2 text-sm font-medium text-[#616265] no-underline hover:bg-gray-200 transition"
					>
						View All Events
					</a>
				</div>
			{:else}
				<div class="flex h-40 flex-col items-center justify-center gap-2 text-gray-400">
					<p class="text-lg">No {activeTab === 'Created' ? 'created' : 'attended'} events yet.</p>
					{#if activeTab === 'Created'}
						<button
							on:click={() => goto('/create-event')}
							class="rounded-md bg-[#513BE2] px-4 py-2 text-sm text-white"
						>
							Create your first event
						</button>
					{/if}
				</div>
			{/if}
		</div>

		<!-- Subscribed Collections Section -->
		<div>
			<h2 class="mb-4 text-2xl font-medium">Subscribed Collections</h2>

			{#if collectionsError}
				<InlineRetry message="We couldn't load your subscribed collections." onRetry={loadCollections} />
			{:else if subscribedCollections.length === 0}
				<div class="flex h-32 items-center justify-center rounded-xl bg-[#FDFDFD] text-sm text-gray-400">
					No subscribed collections yet.
				</div>
			{:else}
				<div class="mb-12 flex w-full max-w-[1020px] flex-col gap-4">
					{#each subscribedCollections as collection (collection._id ?? collection.id)}
						<CollectionCard collection={normalizeSubscribedCollection(collection)} type="subscription" />
					{/each}
				</div>
			{/if}
		</div>
	</div>
{/if}
