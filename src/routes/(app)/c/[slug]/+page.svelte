<script lang="ts">
	// C-09 — every user-content {@html} sink routes through one shared
	// sanitizer. A bare {@html} on stored content is a bug.
	import { sanitizeHtml } from '$lib/security/sanitizeHtml';
	import { page } from '$app/stores';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import SubscribeModal from '$lib/components/SubscribeModal.svelte';
	import { CommunityWorkspace } from '$lib/components/community';
	import {
		getCollectionOverview,
		getCommunitiesByLinkTarget,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { publicSubscribeToCollection } from '$lib/services/collection.services';
	import { getPublicCollectionBySlug } from '$lib/services/event.services';
	import { authState, isAuthenticated } from '$lib/stores/auth.store';
	import { resolveCollectionThemeColor } from '$lib/stores/collectionTheme';
	import { applyThemeColor, resetThemeColor } from '$lib/stores/themeColor';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Seo from '$lib/components/Seo.svelte';
	import ThemeBackdrop from '$lib/components/ThemeBackdrop.svelte';
	import EventCard from '$lib/components/EventCard.svelte';
	import Icon from '@iconify/svelte';
	import { onDestroy, onMount } from 'svelte';
	/**
	 * H-72 — every user-supplied URL on this page goes through `safeHref`.
	 *
	 * **Svelte does not sanitise URL attributes.** `href={value}` interpolates
	 * verbatim, so a `javascript:` URL stored in a vendor's website field, a
	 * social handle, a booth resource link or a portfolio link is one click
	 * from executing script in a visitor's session — on a PUBLIC page, against
	 * a visitor who has never interacted with that vendor.
	 *
	 * A sweep of every `href={…}` binding found eight such sinks across six
	 * storefront pages. `safeHref` is the allow-list check that already existed
	 * at `event-page/[id]/participant/+page.svelte` and was used on exactly one
	 * page; it now lives in `$lib/security/safeUrl` so there is one copy.
	 *
	 * It returns `undefined` for a rejected URL, which drops the `href`
	 * attribute entirely — the anchor renders as inert text rather than as a
	 * dead `#` link that still looks clickable.
	 */
	import { safeHref } from '$lib/security/safeUrl';

	export let data: any;
	$: seo = data?.seo;

	$: slug = $page.params.slug;

	let loading = true;
	let notFound = false;
	let collection: any = null;
	let events: any[] = [];
	let themeColor: Color = DEFAULT_THEME;
	let showSubscribeModal = false;
	let subscribing = false;

	let activeTab: 'overview' | 'community' =
		$page.url.searchParams.get('tab') === 'community' ? 'community' : 'overview';
	let communityEnabled = false;
	let communityRoomsCount = 0;
	let linkedCommunities: StandaloneCommunity[] = [];
	// A failed request must not read as "community not enabled" / "no communities".
	let overviewFailed = false;
	let linkedCommunitiesFailed = false;
	let initialRoomId = $page.url.searchParams.get('room') ?? undefined;
	let dateFilter: 'all' | 'upcoming' | 'past' = 'all';
	let typeFilter = '';
	let tagFilter = '';
	let eventTags: any[] = [];
	let searchQuery = '';
	let showTypeDropdown = false;
	let showFullDescription = false;
	let viewMode: 'ticket' | 'landscape' = 'ticket';

	const eventTypes = [
		{ value: '', label: 'All Types' },
		{ value: 'PHYSICAL', label: 'Physical' },
		{ value: 'VIRTUAL', label: 'Virtual' },
		{ value: 'HYBRID', label: 'Hybrid' }
	];

	const socialIconMap: Record<string, string> = {
		instagram: 'mdi:instagram', twitter: 'ri:twitter-x-fill', x: 'ri:twitter-x-fill',
		youtube: 'mdi:youtube', tiktok: 'ic:baseline-tiktok', linkedin: 'mdi:linkedin', website: 'mdi:web',
	};

	onMount(async () => {
		if (!slug) { notFound = true; loading = false; return; }
		try {
			const data = await getPublicCollectionBySlug(slug);
			collection = data.collection;
			events = data.events;
			eventTags = data.eventTags ?? [];
			themeColor = resolveCollectionThemeColor(collection.themeColor);
			// Tint the browser chrome (status bar / URL bar / notification pane)
			// to the collection's actual theme so it fills the phone premium-style.
			applyThemeColor(themeColor);

			if (collection?._id) {
				await loadCommunityOverview(collection._id);
				void loadLinkedCommunities(collection._id);
			}
		} catch { notFound = true; }
		finally { loading = false; }
	});

	async function loadCommunityOverview(collectionId: string) {
		try {
			const ov = await getCollectionOverview(collectionId);
			communityEnabled = Boolean(collection?.communityEnabled || ov?.enabled);
			communityRoomsCount = ov?.rooms?.length ?? 0;
			overviewFailed = false;
		} catch (e) {
			reportNonFatal('collection-page:community-overview', e, { collectionId });
			// The collection record still says whether the organizer switched it on.
			communityEnabled = Boolean(collection?.communityEnabled);
			communityRoomsCount = 0;
			overviewFailed = true;
		}
	}

	function loadLinkedCommunities(collectionId: string) {
		return getCommunitiesByLinkTarget('COLLECTION', collectionId)
			.then((comms) => {
				linkedCommunities = comms;
				linkedCommunitiesFailed = false;
			})
			.catch((e) => {
				reportNonFatal('collection-page:linked-communities', e, { collectionId });
				linkedCommunitiesFailed = true;
			});
	}

	// Restore the default chrome colour when navigating away from the collection.
	onDestroy(() => {
		resetThemeColor();
	});

	$: filteredEvents = events.filter((e: any) => {
		const now = new Date();
		const end = new Date(e.endDateTime);
		if (dateFilter === 'upcoming' && end < now) return false;
		if (dateFilter === 'past' && end >= now) return false;
		if (typeFilter && e.eventType !== typeFilter) return false;
		if (tagFilter && !((e.collectionTagIds ?? []) as string[]).includes(tagFilter)) return false;
		if (searchQuery) {
			const q = searchQuery.toLowerCase();
			const title = (e.title ?? '').toLowerCase();
			const org = (e.eventOrganizerName ?? '').toLowerCase();
			const venue = (e.locationDetails?.physical?.venueName ?? '').toLowerCase();
			const addr = (e.locationDetails?.physical?.resolvedAddress?.formatted_address ?? '').toLowerCase();
			if (!title.includes(q) && !org.includes(q) && !venue.includes(q) && !addr.includes(q)) return false;
		}
		return true;
	});

	function formatEventDate(dateStr: string) {
		const d = new Date(dateStr);
		return {
			month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
			day: d.getDate(),
			full: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
			time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
		};
	}

	function stripHtml(html: string): string {
		return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
	}

	async function handleSubscribeClick() {
		if ($isAuthenticated && $authState.user) {
			subscribing = true;
			try {
				const u = $authState.user;
				const profileName = $authState.activeProfile?.name || '';
				const result = await publicSubscribeToCollection(collection._id, {
					email: u.email,
					firstName: profileName.split(' ')[0] || '',
					lastName: profileName.split(' ').slice(1).join(' ') || '',
					userId: u.id,
				});
				if (result.alreadySubscribed) {
					toast.info('You are already subscribed to this collection.');
				} else {
					toast.success(`Subscribed to ${collection.name} successfully!`);
					collection.subscriberCount = (collection.subscriberCount ?? 0) + 1;
				}
			} catch (e: any) {
				toast.error(e.message || 'Failed to subscribe');
			} finally {
				subscribing = false;
			}
		} else {
			showSubscribeModal = true;
		}
	}

	function handleSubscribed() {
		collection.subscriberCount = (collection.subscriberCount ?? 0) + 1;
	}
</script>

<Seo {seo} />

{#if loading}
	<div class="flex min-h-screen items-center justify-center" style="background-color: {themeColor.bg}">
		<div class="flex flex-col items-center gap-5">
			<!-- Animated collection icon -->
			<div class="relative">
				<div class="flex h-20 w-20 items-center justify-center rounded-2xl" style="background-color: {themeColor.cover}">
					<svg width="36" height="36" viewBox="0 0 24 24" fill="none" class="collection-loading-bounce">
						<path d="M17 10H19C21 10 22 9 22 7V5C22 3 21 2 19 2H17C15 2 14 3 14 5V7C14 9 15 10 17 10Z" stroke="{themeColor.button}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M5 22H7C9 22 10 21 10 19V17C10 15 9 14 7 14H5C3 14 2 15 2 17V19C2 21 3 22 5 22Z" stroke="{themeColor.button}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M6 10C8.20914 10 10 8.20914 10 6C10 3.79086 8.20914 2 6 2C3.79086 2 2 3.79086 2 6C2 8.20914 3.79086 10 6 10Z" stroke="{themeColor.text}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M18 22C20.2091 22 22 20.2091 22 18C22 15.7909 20.2091 14 18 14C15.7909 14 14 15.7909 14 18C14 20.2091 15.7909 22 18 22Z" stroke="{themeColor.text}" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/>
					</svg>
				</div>
				<div class="absolute -bottom-1 -right-1 h-4 w-4 rounded-full opacity-60 animate-ping" style="background-color: {themeColor.button}"></div>
			</div>
			<!-- Loading dots -->
			<div class="flex items-center gap-2">
				<span class="collection-dot collection-dot-1" style="background-color: {themeColor.button}"></span>
				<span class="collection-dot collection-dot-2" style="background-color: {themeColor.toggle}"></span>
				<span class="collection-dot collection-dot-3" style="background-color: {themeColor.text}"></span>
			</div>
			<p class="text-sm" style="color: {themeColor.lightText}">Loading collection</p>
		</div>
	</div>
{:else if notFound}
	<div class="flex min-h-screen flex-col items-center justify-center gap-4 bg-white">
		<p class="text-5xl">📂</p>
		<h1 class="text-2xl font-semibold text-gray-900">Collection Not Found</h1>
		<p class="text-sm text-gray-500">The collection you're looking for doesn't exist or has been removed.</p>
		<a href="/discover" class="mt-2 rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800">Discover Events</a>
	</div>
{:else}
	<div class="isolate min-h-screen" style="background-color: {themeColor.bg}">
		<!-- Premium theme artwork (Default light rays, brand glows) -->
		<ThemeBackdrop theme={themeColor} behind />
		<!-- COVER BANNER with rounded corners -->
		<div class="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
			<div class="relative">
				<!-- Cover image container -->
				<div class="overflow-hidden rounded-2xl" style="background-color: {themeColor.cover}">
					<div class="h-48 w-full sm:h-56 md:h-64">
						{#if collection.coverBannerUrl}
							<img src={collection.coverBannerUrl} alt="Cover" class="h-full w-full object-cover" />
						{/if}
					</div>
				</div>
				<!-- Profile Picture — sits on top of cover bottom-left, fully visible -->
				<div class="absolute bottom-0 left-6 translate-y-1/2 sm:left-8">
					<div class="h-20 w-20 overflow-hidden rounded-2xl border-4 shadow-lg sm:h-24 sm:w-24"
						style="border-color: {themeColor.bg}; background-color: {themeColor.smallCover}">
						{#if collection.profilePictureUrl}
							<img src={collection.profilePictureUrl} alt={collection.name} class="h-full w-full object-cover" />
						{:else}
							<div class="flex h-full w-full items-center justify-center">
								<svg width="40" height="40" viewBox="0 0 24 24" fill="none"><path d="M19 4H5a2 2 0 00-2 2v12a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-2-2z" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/><path d="M8 10h8M8 14h5" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/></svg>
							</div>
						{/if}
					</div>
				</div>
			</div>
		</div>

		<!-- HEADER -->
		<div class="mx-auto max-w-5xl px-4 sm:px-6">
			<div class="mt-14 flex flex-col gap-4 sm:mt-16 sm:flex-row sm:items-start sm:justify-between">
				<div class="flex-1">
					<h1 class="text-2xl font-bold sm:text-3xl" style="color: {themeColor.text}">{collection.name}</h1>
					<div class="mt-1 flex items-center gap-2">
						{#if (collection.subscriberSample?.length ?? 0) > 0}
						<div class="flex -space-x-1.5">
							{#each collection.subscriberSample as sub}
							<div class="flex h-5 w-5 items-center justify-center rounded-full border-2 text-[8px] font-bold"
								style="border-color: {themeColor.bg}; background-color: {themeColor.button}; color: {themeColor.buttonText};">
								{(sub.firstName?.[0] || sub.email?.[0] || '?').toUpperCase()}
							</div>
							{/each}
						</div>
						{/if}
						<p class="text-sm" style="color: {themeColor.lightText}">
							{collection?.subscriberCount ?? 0} subscriber{(collection?.subscriberCount ?? 0) !== 1 ? 's' : ''}
						</p>
					</div>
					{#if collection.socialLinks}
						{@const links = Object.entries(collection.socialLinks).filter(([, v]) => v)}
						{#if links.length > 0}
							<div class="mt-3 flex flex-wrap items-center gap-2">
								{#each links as [key, value]}
									<a href={safeHref(key === 'website' ? String(value) : `https://${key === 'twitter' || key === 'x' ? 'x.com' : key + '.com'}/${value}`)}
										target="_blank" rel="noopener noreferrer"
										class="flex h-8 w-8 items-center justify-center rounded-full transition hover:opacity-80"
										style="background-color: {themeColor.smallCover}">
										<Icon icon={socialIconMap[key] ?? 'mdi:link'} class="h-4 w-4" style="color: {themeColor.text}" />
									</a>
								{/each}
							</div>
						{/if}
					{/if}
				</div>
				<button class="w-fit rounded-lg px-6 py-2.5 text-sm font-medium transition hover:opacity-90 disabled:opacity-60"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText}"
					disabled={subscribing}
					on:click={handleSubscribeClick}>
					{subscribing ? 'Subscribing...' : 'Subscribe'}
				</button>
			</div>

			<SubscribeModal
				bind:open={showSubscribeModal}
				collectionId={collection._id}
				collectionName={collection.name}
				{themeColor}
				onSubscribed={handleSubscribed}
			/>

			{#if linkedCommunitiesFailed && linkedCommunities.length === 0}
				<div class="mt-4">
					<InlineRetry
						compact
						message="Linked communities couldn't be loaded."
						onRetry={() => loadLinkedCommunities(collection._id)}
						{themeColor}
					/>
				</div>
			{:else if linkedCommunities.length > 0}
				<div class="mt-4 flex flex-wrap items-center gap-2">
					{#each linkedCommunities as comm (comm._id)}
						<a
							href={`/communities/${comm.slug || comm._id}`}
							class="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold no-underline transition hover:opacity-90"
							style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
						>
							<span class="text-[11px]" style="color: {themeColor.lightText};">Part of</span>
							<span>{comm.name}</span>
							<span>→</span>
						</a>
					{/each}
				</div>
			{/if}

			<!-- ABOUT section — right below header, before tabs -->
			{#if collection.description}
				<div class="mt-5 rounded-2xl p-5" style="background-color: {themeColor.cover}">
					<div class="mb-3 flex items-center gap-2 border-b pb-2" style="border-color: {themeColor.toggle}">
						<svg width="18" height="18" viewBox="0 0 20 20" fill="none">
							<path d="M10.8 19H6.1C1.8 19 0 17 0 12.2V6.8C0 2 1.8 0 6.1 0h4c.3 0 .6.3.6.7 0 .3-.3.6-.6.6H6.1C2.5 1.3 1.2 2.8 1.2 6.8v5.3c0 4.1 1.3 5.5 4.9 5.5h4.7c3.6 0 4.9-1.4 4.9-5.5V7.7c0-.3.3-.6.6-.6.3 0 .6.3.6.7v4.4C17 17 15.1 19 10.8 19z" fill="{themeColor.lightText}"/>
							<path d="M16.4 8.4h-3.2c-2.7 0-3.7-1.2-3.7-4.2V.7c0-.3.1-.5.4-.6.2-.1.5 0 .6.2l6.3 7.1c.2.2.2.5.1.7-.1.2-.3.3-.5.3zM10.6 2.3v1.9c0 2.3.5 2.9 2.6 2.9h1.7l-4.3-4.8z" fill="{themeColor.lightText}"/>
						</svg>
						<h2 class="text-base font-medium" style="color: {themeColor.text}">About</h2>
					</div>
					<div class="relative">
						<div class="prose prose-sm max-w-none text-sm leading-relaxed {showFullDescription ? '' : 'line-clamp-2'}" style="color: {themeColor.lightText}">
							{@html sanitizeHtml(collection.description)}
						</div>
						{#if stripHtml(collection.description).length > 120}
							<button
								on:click={() => (showFullDescription = !showFullDescription)}
								class="mt-2 text-xs font-medium transition hover:opacity-80"
								style="color: {themeColor.button}">
								{showFullDescription ? 'View less' : 'View more'}
							</button>
						{/if}
					</div>
				</div>
			{/if}

			<!-- TABS -->
			<div class="mt-6 flex gap-1 border-b" style="border-color: {themeColor.toggle}">
				<button on:click={() => (activeTab = 'overview')}
					class="relative px-5 py-3 text-sm font-medium transition"
					style="color: {activeTab === 'overview' ? themeColor.text : themeColor.lightText}">
					Overview
					{#if activeTab === 'overview'}<div class="absolute bottom-0 left-0 right-0 h-0.5 rounded-full" style="background-color: {themeColor.button}"></div>{/if}
				</button>
				<button on:click={() => (activeTab = 'community')}
					class="relative flex items-center gap-2 px-5 py-3 text-sm font-medium transition"
					style="color: {activeTab === 'community' ? themeColor.text : themeColor.lightText}">
					Community
					{#if communityEnabled}
						<span class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
							style="background-color: {themeColor.smallCover}; color: {themeColor.button}">
							<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
							{communityRoomsCount > 0 ? `${communityRoomsCount} room${communityRoomsCount === 1 ? '' : 's'}` : 'Live'}
						</span>
					{/if}
					{#if activeTab === 'community'}<div class="absolute bottom-0 left-0 right-0 h-0.5 rounded-full" style="background-color: {themeColor.button}"></div>{/if}
				</button>
			</div>

			{#if activeTab === 'overview'}
			<div class="mt-6">
				<!-- Filters row -->
				<div class="flex flex-wrap items-center gap-3">
					<div class="flex rounded-xl p-1" style="background-color: {themeColor.toggle}">
						{#each ([['all', 'All'], ['upcoming', 'Upcoming'], ['past', 'Past']] as const) as [val, label]}
							<button on:click={() => (dateFilter = val)}
								class="rounded-lg px-4 py-2 text-sm font-medium transition"
								style="{dateFilter === val
									? `background-color: ${themeColor.bg}; color: ${themeColor.text}; box-shadow: 0 1px 3px rgba(0,0,0,0.08)`
									: `color: ${themeColor.lightText}`}">
								{label}
							</button>
						{/each}
					</div>

					<!-- Type dropdown -->
					<div class="relative" data-type-dropdown>
						<button on:click={() => (showTypeDropdown = !showTypeDropdown)}
							class="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition hover:opacity-90"
							style="background-color: {themeColor.cover}; color: {themeColor.text}; border: 1px solid {themeColor.toggle}">
							{eventTypes.find(t => t.value === typeFilter)?.label ?? 'All Types'}
							<svg width="12" height="12" viewBox="0 0 12 12" fill="none" class="transition-transform {showTypeDropdown ? 'rotate-180' : ''}">
								<path d="M3 4.5l3 3 3-3" stroke="{themeColor.text}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
							</svg>
						</button>
						{#if showTypeDropdown}
							<div class="absolute left-0 z-50 mt-1 w-44 overflow-hidden rounded-xl shadow-lg"
								style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}">
								{#each eventTypes as type}
									<button on:click={() => { typeFilter = type.value; showTypeDropdown = false; }}
										class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm transition"
										style="color: {themeColor.text}; {typeFilter === type.value ? `background-color: ${themeColor.cover}` : ''}">
										{#if typeFilter === type.value}
											<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3 7l3 3 5-5" stroke="{themeColor.button}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
										{:else}<span class="w-[14px]"></span>{/if}
										{type.label}
									</button>
								{/each}
							</div>
						{/if}
					</div>

					<!-- Search by name and location (themed) -->
					<div class="relative w-full max-w-xs">
						<svg class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" viewBox="0 0 24 24" fill="none">
							<circle cx="11" cy="11" r="7" stroke="{themeColor.lightText}" stroke-width="1.5"/>
							<path d="M20 20l-3-3" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/>
						</svg>
						<input type="text" bind:value={searchQuery}
							placeholder="Search by name or location"
							class="w-full rounded-xl border py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-0"
							style="background-color: {themeColor.cover}; color: {themeColor.text}; border-color: {themeColor.toggle}; --tw-placeholder-opacity: 1;"
						/>
					</div>

					<!-- View toggle (Ticket Gallery vs Compact Stub) -->
					<div class="ml-auto flex items-center rounded-xl p-1" style="background-color: {themeColor.toggle}">
						<button
							type="button"
							aria-label="Ticket gallery view"
							on:click={() => (viewMode = 'ticket')}
							class="flex h-8 w-8 items-center justify-center rounded-lg transition"
							style={viewMode === 'ticket'
								? `background-color: ${themeColor.bg}; color: ${themeColor.text}; box-shadow: 0 1px 3px rgba(0,0,0,0.08)`
								: `color: ${themeColor.lightText}`}
						>
							<Icon icon="solar:widget-4-bold-duotone" class="h-4 w-4" />
						</button>
						<button
							type="button"
							aria-label="Compact stub view"
							on:click={() => (viewMode = 'landscape')}
							class="flex h-8 w-8 items-center justify-center rounded-lg transition"
							style={viewMode === 'landscape'
								? `background-color: ${themeColor.bg}; color: ${themeColor.text}; box-shadow: 0 1px 3px rgba(0,0,0,0.08)`
								: `color: ${themeColor.lightText}`}
						>
							<Icon icon="solar:list-bold-duotone" class="h-4 w-4" />
						</button>
					</div>
				</div>

				{#if eventTags.length > 0}
					<!-- Event tag (category) filter -->
					<div class="mt-4 flex flex-wrap items-center gap-2">
						<button
							on:click={() => (tagFilter = '')}
							class="rounded-full px-3 py-1.5 text-xs font-medium transition"
							style="background-color: {tagFilter === '' ? themeColor.button : themeColor.cover}; color: {tagFilter === '' ? themeColor.bg : themeColor.text}; border: 1px solid {themeColor.toggle}"
						>
							All Categories
						</button>
						{#each eventTags as tag}
							<button
								on:click={() => (tagFilter = tagFilter === tag.id ? '' : tag.id)}
								class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition"
								style="background-color: {tagFilter === tag.id ? themeColor.button : themeColor.cover}; color: {tagFilter === tag.id ? themeColor.bg : themeColor.text}; border: 1px solid {themeColor.toggle}"
							>
								<span class="h-2 w-2 rounded-full" style="background-color: {tag.color}"></span>
								{tag.name}
							</button>
						{/each}
					</div>
				{/if}

				<!-- Events list -->
				<div class="mt-6 pb-16">
					{#if filteredEvents.length === 0}
						<div class="flex flex-col items-center justify-center gap-3 rounded-2xl py-20" style="background-color: {themeColor.cover}">
							<svg width="64" height="64" viewBox="0 0 24 24" fill="none">
								<rect x="3" y="4" width="18" height="18" rx="2" stroke="{themeColor.lightText}" stroke-width="1.5"/>
								<path d="M3 10h18M8 2v4M16 2v4" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/>
							</svg>
							<p class="text-lg font-medium" style="color: {themeColor.text}">No events found</p>
							<p class="text-sm" style="color: {themeColor.lightText}">
								{dateFilter === 'upcoming' ? 'No upcoming events in this collection.' : dateFilter === 'past' ? 'No past events yet.' : 'This collection has no events yet.'}
							</p>
						</div>
					{:else}
						<div class={viewMode === 'ticket' ? 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3' : 'grid gap-4 lg:grid-cols-2'}>
							{#each filteredEvents as event (event._id)}
								<EventCard
									{event}
									eventId={event._id}
									slug={event.customLinkSlug}
									theme={themeColor}
									variant={viewMode}
									interactiveTilt={viewMode === 'ticket'}
								/>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			{:else}
			<!-- COMMUNITY TAB -->
			<div class="mt-6 pb-16">
				{#if communityEnabled}
					<div class="mb-4 flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between" style="background-color: {themeColor.cover}">
						<div class="min-w-0">
							<p class="text-sm font-semibold" style="color: {themeColor.text}">
								{collection.name} Subscriber Community
							</p>
							<p class="text-xs" style="color: {themeColor.lightText}">
								Evergreen discussion across all events in this collection — stays active even after events end.
							</p>
						</div>
						<button
							type="button"
							class="w-fit shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60"
							style="background-color: {themeColor.button}; color: {themeColor.buttonText}"
							disabled={subscribing}
							on:click={handleSubscribeClick}
						>
							{subscribing ? 'Subscribing...' : 'Subscribe & Join'}
						</button>
					</div>

					<CommunityWorkspace
						contextType="COLLECTION"
						contextId={collection._id}
						{initialRoomId}
						mode="participant"
						hideHeaderBanner={true}
						{themeColor}
						authRedirectUrl={`/auth?returnUrl=${encodeURIComponent(`/c/${slug}?tab=community`)}`}
					/>
				{:else if overviewFailed}
					<InlineRetry
						message="This collection's community couldn't be loaded."
						onRetry={() => loadCommunityOverview(collection._id)}
						{themeColor}
					/>
				{:else}
					<div class="rounded-2xl p-6" style="background-color: {themeColor.cover}">
						<div class="flex flex-col items-center justify-center gap-4 py-12">
							<div class="flex h-20 w-20 items-center justify-center rounded-full" style="background-color: {themeColor.smallCover}">
								<svg width="40" height="40" viewBox="0 0 24 24" fill="none">
									<path d="M17 20c0-1.657-2.239-3-5-3s-5 1.343-5 3" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/>
									<circle cx="12" cy="10" r="3" stroke="{themeColor.lightText}" stroke-width="1.5"/>
									<path d="M20 18c0-1.105-1.343-2-3-2-.552 0-1.072.1-1.533.28" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/>
									<circle cx="17" cy="10" r="2" stroke="{themeColor.lightText}" stroke-width="1.5"/>
									<path d="M4 18c0-1.105 1.343-2 3-2 .552 0 1.072.1 1.533.28" stroke="{themeColor.lightText}" stroke-width="1.5" stroke-linecap="round"/>
									<circle cx="7" cy="10" r="2" stroke="{themeColor.lightText}" stroke-width="1.5"/>
								</svg>
							</div>
							<div class="text-center">
								<h3 class="text-lg font-semibold" style="color: {themeColor.text}">Community Not Enabled Yet</h3>
								<p class="mt-2 max-w-sm text-sm leading-relaxed" style="color: {themeColor.lightText}">
									The organizer hasn't deployed the community space for this collection yet. Subscribe to get notified when it opens.
								</p>
							</div>
							<button class="mt-2 rounded-lg px-6 py-2.5 text-sm font-medium transition hover:opacity-90 disabled:opacity-60"
								style="background-color: {themeColor.button}; color: {themeColor.buttonText}"
								disabled={subscribing}
								on:click={handleSubscribeClick}>
								{subscribing ? 'Subscribing...' : 'Subscribe to Get Notified'}
							</button>
						</div>
					</div>
				{/if}
			</div>
			{/if}
		</div>
	</div>
{/if}

<svelte:window on:click={(e) => {
	if (showTypeDropdown) {
		const target = e.target;
		if (target instanceof HTMLElement && !target.closest('[data-type-dropdown]')) {
			showTypeDropdown = false;
		}
	}
}} />

<style>
	/* Collection loading animations */
	.collection-loading-bounce {
		animation: gentle-bounce 2s ease-in-out infinite;
	}

	@keyframes gentle-bounce {
		0%, 100% { transform: translateY(0); }
		50% { transform: translateY(-6px); }
	}

	.collection-dot {
		display: block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		animation: collection-pulse 1.6s ease-in-out infinite;
	}

	.collection-dot-1 { animation-delay: 0s; }
	.collection-dot-2 { animation-delay: 0.2s; }
	.collection-dot-3 { animation-delay: 0.4s; }

	@keyframes collection-pulse {
		0%, 100% { opacity: 0.3; transform: scale(1); }
		50% { opacity: 1; transform: scale(1.4); }
	}

	input::placeholder { opacity: 0.5; }
	.line-clamp-2 {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	:global(.prose h1) { font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem; }
	:global(.prose h2) { font-size: 1.15rem; font-weight: 600; margin-bottom: 0.4rem; }
	:global(.prose ul) { list-style: disc; padding-left: 1.5rem; }
	:global(.prose ol) { list-style: decimal; padding-left: 1.5rem; }
	:global(.prose p) { margin-bottom: 0.5rem; }
	:global(.prose strong) { font-weight: 700; }
	:global(.prose em) { font-style: italic; }
	:global(.prose a) { text-decoration: underline; }
</style>
