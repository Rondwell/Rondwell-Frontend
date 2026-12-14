<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import ThemeBackdrop from '$lib/components/ThemeBackdrop.svelte';
	import {
		CommunityAccessGateModal,
		CommunityFallbackBanner,
		CommunityWorkspace,
		ConfirmModal
	} from '$lib/components/community';
	import {
		followStandaloneCommunity,
		getStandaloneCommunity,
		joinStandaloneCommunity,
		leaveStandaloneCommunity,
		listCommunityLinks,
		listCommunityTiers,
		unfollowStandaloneCommunity,
		type CommunityLink,
		type CommunityTier,
		type StandaloneCommunity,
		type StandaloneCommunityMember
	} from '$lib/services/community.services';
	import { verifyAndSettleCommunityMembership } from '$lib/services/payment.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { applyThemeColor, resetThemeColor } from '$lib/stores/themeColor';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, resolveTheme, type Color } from '$lib/utils/colors';
	import { formatMoney } from '$lib/utils/money';
	import { clearPaymentCallbackFromUrl, parsePaymentCallback } from '$lib/utils/paymentCallback';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onDestroy, onMount } from 'svelte';

	export let data: any = null;

	let community: StandaloneCommunity | null = data?.initialCommunity ?? null;
	let loading = !community;
	let notFound = false;
	let viewerMembership: StandaloneCommunityMember | null = null;
	let viewerRole = 'NONE';
	let viewerFollowing = false;
	let requiresPayment = false;
	let themeColor: Color = community ? resolveTheme(community.themeColor) : DEFAULT_THEME;
	let actionBusy = false;
	let activatingMembership = false;
	let showLeaveConfirm = false;
	let copied = false;
	let linkedItems: CommunityLink[] = data?.initialLinks ?? [];
	let tiers: CommunityTier[] = data?.initialTiers ?? [];
	let tiersLoaded = tiers.length > 0 || (community ? community.visibility !== 'PAID' : false);
	let showPayModal = false;
	let selectedTierForModal = '';
	let loadedSlug = '';
	// A failed request is shown as such, never as "no links" / "no plans yet".
	let linksFailed = false;
	let tiersFailed = false;
	/** Checkout returned "success" but the membership wasn't live by the end of polling. */
	let settlementPending = false;

	$: slug = $page.params.slug ?? '';
	$: initialRoomId = $page.url.searchParams.get('room') ?? undefined;
	$: memberStatus = viewerMembership?.status ?? community?.viewerMemberStatus ?? null;
	$: isStaff = viewerRole === 'OWNER' || viewerRole === 'ADMIN' || viewerRole === 'MODERATOR';
	$: isMember = isStaff || (!requiresPayment && (memberStatus === 'ACTIVE' || viewerRole !== 'NONE'));
	$: isPending = !isMember && memberStatus === 'PENDING';
	$: activeTiers = tiers.filter((t) => t.isActive !== false);

	type CommunityDetail = Awaited<ReturnType<typeof getStandaloneCommunity>>;

	function isActiveMembership(res: CommunityDetail): boolean {
		return (
			!res.requiresPayment &&
			(res.viewerMembership?.status === 'ACTIVE' ||
				res.community?.viewerMemberStatus === 'ACTIVE' ||
				res.viewerRole !== 'NONE')
		);
	}

	function applyDetailSnapshot(res: CommunityDetail) {
		community = res.community;
		viewerMembership = res.viewerMembership ?? res.community?.viewerMembership ?? null;
		viewerRole = res.viewerRole;
		viewerFollowing = res.viewerFollowing;
		requiresPayment = res.requiresPayment;
		if (isActiveMembership(res)) settlementPending = false;
	}

	function sleep(ms: number) {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	async function pollSettledMembership(slugOrId: string) {
		const delays = [400, 600, 800, 1000, 1000, 1200, 1200, 1500];
		for (const ms of delays) {
			await sleep(ms);
			// Best effort: a missed tick just waits for the next one.
			const refreshed = await getStandaloneCommunity(slugOrId).catch((e) => {
				reportNonFatal('community-storefront:settle-poll', e, { slug: slugOrId });
				return null;
			});
			if (!refreshed) continue;
			applyDetailSnapshot(refreshed);
			if (isActiveMembership(refreshed)) {
				return true;
			}
		}
		return false;
	}

	/** "Check again" on the still-confirming notice. */
	async function recheckMembership() {
		if (!slug) return;
		try {
			const res = await getStandaloneCommunity(slug);
			applyDetailSnapshot(res);
			if (isActiveMembership(res)) {
				toast.success(`Membership unlocked! Welcome to ${res.community.name}.`);
			} else {
				toast.info('Still confirming your payment. Try again in a moment.');
			}
		} catch (e) {
			reportNonFatal('community-storefront:settle-recheck', e, { slug });
			toast.error("Couldn't check your membership right now. Try again in a moment.");
		}
	}

	function loadLinks(communityId: string) {
		return listCommunityLinks(communityId)
			.then((items) => {
				linkedItems = items;
				linksFailed = false;
			})
			.catch((e) => {
				reportNonFatal('community-storefront:links', e, { communityId });
				linksFailed = true;
			});
	}

	function loadTiers(communityId: string, silent: boolean) {
		return listCommunityTiers(communityId)
			.then((resTiers) => {
				tiers = resTiers ?? [];
				tiersFailed = false;
			})
			.catch((e) => {
				reportNonFatal('community-storefront:tiers', e, { communityId });
				// A silent refresh keeps the server-rendered plans; only an empty
				// list turns into the error state.
				if (!silent || tiers.length === 0) {
					tiers = [];
					tiersFailed = true;
				}
			})
			.finally(() => {
				tiersLoaded = true;
			});
	}

	function retryLinks() {
		if (community) return loadLinks(community._id);
	}

	function retryTiers() {
		if (community) return loadTiers(community._id, false);
	}

	async function loadCommunity(silent = false) {
		if (!slug) {
			notFound = true;
			loading = false;
			return;
		}
		let settling = false;
		loadedSlug = slug;
		if (!silent) {
			loading = true;
			tiersLoaded = false;
		}
		notFound = false;
		try {
			const res = await getStandaloneCommunity(slug);
			applyDetailSnapshot(res);
			themeColor = resolveTheme(res.community.themeColor);
			applyThemeColor(themeColor);

			void loadLinks(res.community._id);
			if (res.community.visibility === 'PAID') {
				void loadTiers(res.community._id, silent);
			} else {
				tiersLoaded = true;
			}

			if (typeof window !== 'undefined' && res.community?._id) {
				const communityId = res.community._id;
				const communityName = res.community.name;
				const cb = parsePaymentCallback(window.location.search);
				if (cb.status === 'success') {
					activatingMembership = true;
					settling = true;
					loading = false;
					// Settlement is best effort from here: the payment webhook settles
					// server-side regardless, so failures are logged and polling continues.
					try {
						const raw = sessionStorage.getItem(`community_pay_tx_${communityId}`);
						if (raw) {
							const parsed = JSON.parse(raw);
							const ref = cb.reference || parsed.reference;
							if (ref && parsed.verificationToken) {
								await verifyAndSettleCommunityMembership(ref, parsed.verificationToken).catch((e) =>
									reportNonFatal('community-storefront:verify-settle', e, { communityId })
								);
							}
							sessionStorage.removeItem(`community_pay_tx_${communityId}`);
						}
					} catch (e) {
						reportNonFatal('community-storefront:settle-callback', e, { communityId });
					}
					clearPaymentCallbackFromUrl();
					const immediate = await getStandaloneCommunity(slug).catch((e) => {
						reportNonFatal('community-storefront:settle-refresh', e, { slug });
						return null;
					});
					let settled = false;
					if (immediate) {
						applyDetailSnapshot(immediate);
						settled = isActiveMembership(immediate);
					}
					if (!settled) {
						settled = await pollSettledMembership(slug);
					}
					activatingMembership = false;
					// Keeps a "still confirming" notice up instead of a bare plan list
					// that invites paying twice.
					settlementPending = !settled;
					if (settled) {
						toast.success(`Membership unlocked! Welcome to ${communityName}.`);
					} else {
						toast.info('Payment received — confirming your membership. Refresh shortly if spaces are still locked.');
					}
				} else if (cb.status === 'failed') {
					clearPaymentCallbackFromUrl();
					toast.error('Membership checkout did not complete.');
				}
			}
		} catch {
			if (!silent) {
				notFound = true;
				community = null;
			}
		} finally {
			loading = false;
			// Never leave this call's "Confirming your membership" spinner up after an error.
			if (settling) activatingMembership = false;
		}
	}

	onMount(() => {
		if (community) applyThemeColor(themeColor);
		void loadCommunity(Boolean(community));
	});
	$: if (browser && loadedSlug && slug && slug !== loadedSlug) {
		community = null;
		void loadCommunity(false);
	}
	onDestroy(resetThemeColor);

	function ensureAuth(): boolean {
		if ($isAuthenticated) return true;
		goto(`/auth?redirect=${encodeURIComponent($page.url.pathname)}`);
		return false;
	}

	async function handleFollowToggle() {
		if (!ensureAuth() || !community || actionBusy) return;
		actionBusy = true;
		try {
			if (viewerFollowing) {
				await unfollowStandaloneCommunity(community._id);
				toast.success(`Unfollowed ${community.name}`);
			} else {
				await followStandaloneCommunity(community._id);
				toast.success(`Following ${community.name}`);
			}
			await loadCommunity();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to update follow status');
		} finally {
			actionBusy = false;
		}
	}

	function openTierModal(tierId = '') {
		selectedTierForModal = tierId;
		showPayModal = true;
	}

	async function handleJoin() {
		if (!ensureAuth() || !community || actionBusy || isMember || activatingMembership) return;
		if (requiresPayment || (community.visibility === 'PAID' && !isMember)) {
			openTierModal('');
			return;
		}
		actionBusy = true;
		try {
			const res = await joinStandaloneCommunity(community._id);
			if (res?.requiresPayment) {
				requiresPayment = true;
				openTierModal('');
			} else if (res?.member?.status === 'PENDING') {
				toast.success('Membership request sent for approval!');
			} else {
				toast.success(`Welcome to ${community.name}!`);
			}
			await loadCommunity();
		} catch (e: any) {
			toast.error(e?.message || 'Could not join community');
		} finally {
			actionBusy = false;
		}
	}

	async function confirmLeaveCommunity() {
		if (!community || actionBusy) return;
		actionBusy = true;
		try {
			await leaveStandaloneCommunity(community._id);
			showLeaveConfirm = false;
			toast.success(`Left ${community.name}`);
			await loadCommunity(true);
		} catch (e: any) {
			toast.error(e?.message || 'Failed to leave community');
		} finally {
			actionBusy = false;
		}
	}

	async function copyShareLink() {
		if (typeof window === 'undefined') return;
		try {
			await navigator.clipboard.writeText(window.location.href);
			copied = true;
			toast.success('Community link copied');
			setTimeout(() => (copied = false), 2000);
		} catch {
			toast.error('Failed to copy link');
		}
	}

	function intervalShort(interval: string): string {
		if (interval === 'ONE_TIME') return 'one-time pass';
		if (interval === 'YEARLY') return '/ year';
		return '/ month';
	}
</script>

<Seo seo={data?.seo} />

<div class="relative min-h-screen w-full overflow-x-hidden pb-24 sm:pb-16" style={`background: ${themeColor.backdrop ?? themeColor.bg}; color: ${themeColor.text};`}>
	<ThemeBackdrop theme={themeColor} />

	<main class="relative z-10 mx-auto w-full min-w-0 max-w-6xl px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
		<!-- Top bar -->
		<div class="mb-4 flex flex-wrap items-center justify-between gap-2.5 sm:mb-5">
			<a
				href="/discover?tab=community"
				class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-[#17161E] shadow-xs backdrop-blur-md transition hover:bg-white"
			>
				<Icon icon="mdi:arrow-left" width="15" />
				Discover Communities
			</a>

			<div class="flex items-center gap-2">
				<button
					type="button"
					on:click={copyShareLink}
					class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-[#17161E] shadow-xs backdrop-blur-md transition hover:bg-white"
				>
					<Icon icon={copied ? 'mdi:check' : 'mdi:share-variant-outline'} width="14" />
					{copied ? 'Copied' : 'Share'}
				</button>
				{#if isStaff && community}
					<a
						href={`/community/${community._id}`}
						class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#17161E] px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-90"
					>
						<Icon icon="mdi:cog-outline" width="14" />
						Manage Studio
					</a>
				{/if}
			</div>
		</div>

		{#if loading}
			<div class="space-y-4">
				<div class="h-56 animate-pulse rounded-3xl bg-white/75"></div>
				<div class="h-80 animate-pulse rounded-3xl bg-white/75"></div>
			</div>
		{:else if notFound || !community}
			<div class="rounded-3xl border border-black/8 bg-white/95 p-8 text-center shadow-sm backdrop-blur-md sm:p-12">
				<div class="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#513BE2]/10 text-[#513BE2]">
					<Icon icon="mdi:account-group-outline" width="28" />
				</div>
				<h1 class="text-xl font-bold text-[#17161E]">Community unavailable</h1>
				<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
					This community may be private or no longer active. Discover other public communities on Rondwell.
				</p>
				<a
					href="/discover?tab=community"
					class="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white"
				>
					Explore Communities
				</a>
			</div>
		{:else}
			<!-- Owner Banner if Paid Community has 0 published NGN tiers -->
			{#if isStaff && community.visibility === 'PAID' && tiersLoaded && !tiersFailed && activeTiers.length === 0}
				<div class="mb-4 flex flex-col justify-between gap-3 rounded-2xl border border-amber-300/80 bg-amber-50/95 p-4 shadow-sm sm:flex-row sm:items-center">
					<div class="flex min-w-0 items-start gap-3">
						<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/25 text-amber-800">
							<Icon icon="mdi:alert-circle-outline" width="20" />
						</div>
						<div class="min-w-0">
							<p class="text-xs font-bold text-amber-950 sm:text-sm">
								No NGN membership plan published yet
							</p>
							<p class="text-xs text-amber-800/90">
								Visitors currently see an empty waitlist state. Add an NGN plan so they can subscribe now.
							</p>
						</div>
					</div>
					<a
						href={`/community/${community._id}/settings?section=tiers`}
						class="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
					>
						Configure NGN Plans →
					</a>
				</div>
			{/if}

			<!-- Storefront Hero Card -->
			<div class="overflow-hidden rounded-2xl border border-black/8 bg-white/95 shadow-[0_8px_36px_rgba(17,15,28,0.08)] backdrop-blur-md sm:rounded-[28px]">
				<div class="relative h-36 w-full bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6] sm:h-48">
					{#if community.coverImageUrl}
						<img src={community.coverImageUrl} alt={community.name} class="h-full w-full object-cover" />
					{:else}
						<CommunityFallbackBanner
							name={community.name}
							category={community.category || 'Community'}
							themeColor={community.themeColor || 'Default'}
							variant="hero"
						/>
					{/if}
					<div class="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent"></div>
					<div class="absolute top-3 right-3 flex items-center gap-2 sm:top-4 sm:right-4">
						{#if community.visibility === 'PAID'}
							<span class="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-[#17161E] shadow-sm">
								<Icon icon="mdi:crown" width="14" /> Paid · NGN
							</span>
						{:else if community.visibility === 'PRIVATE'}
							<span class="inline-flex items-center gap-1 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
								<Icon icon="mdi:lock-outline" width="14" /> Private
							</span>
						{:else}
							<span class="rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#17161E] shadow-xs">
								{community.category || 'Community'}
							</span>
						{/if}
					</div>
				</div>

				<div class="px-4 pt-3 pb-5 sm:px-8 sm:pt-4 sm:pb-6">
					<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
						<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
							<div class="relative z-10 -mt-12 flex h-[74px] w-[74px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg sm:-mt-14 sm:h-24 sm:w-24">
								{#if community.avatarUrl}
									<img src={community.avatarUrl} alt={community.name} class="h-full w-full object-cover" />
								{:else}
									<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-2xl font-bold text-white sm:text-3xl">
										{community.name.charAt(0).toUpperCase()}
									</div>
								{/if}
							</div>
							<div class="min-w-0">
								<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-3xl">
									{community.name}
								</h1>
								{#if community.description}
									<p class="mt-1.5 max-w-2xl text-xs leading-relaxed text-[#5F5C6D] sm:text-sm">
										{community.description}
									</p>
								{/if}
							</div>
						</div>

						<!-- CTAs -->
						<div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
							<button
								type="button"
								disabled={actionBusy}
								on:click={handleFollowToggle}
								class="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold transition {viewerFollowing
									? 'border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
									: 'border-black/12 bg-white text-[#17161E] hover:bg-black/5'}"
							>
								<Icon icon={viewerFollowing ? 'mdi:bell-check' : 'mdi:bell-plus-outline'} width="15" />
								{viewerFollowing ? 'Following' : 'Follow'}
							</button>

							{#if viewerRole !== 'OWNER'}
								{#if activatingMembership}
									<span class="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#513BE2]/25 bg-[#513BE2]/10 px-4 py-2 text-xs font-semibold text-[#513BE2]">
										<Icon icon="mdi:loading" width="15" class="animate-spin" />
										Activating...
									</span>
								{:else if isMember}
									<button
										type="button"
										disabled={actionBusy}
										on:click={() => (showLeaveConfirm = true)}
										class="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
										title="Active member — tap to manage membership"
									>
										<Icon icon="mdi:check-circle" width="15" />
										Joined
									</button>
								{:else if isPending}
									<span class="flex min-h-[42px] items-center justify-center rounded-xl bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-800">
										Pending Approval
									</span>
								{:else}
									<button
										type="button"
										disabled={actionBusy}
										on:click={handleJoin}
										class="min-h-[42px] whitespace-nowrap rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-5 py-2 text-xs font-semibold text-white shadow-md transition hover:opacity-95"
									>
										{requiresPayment
											? 'Unlock Paid Access'
											: community.joinPolicy === 'APPROVAL'
												? 'Request to Join'
												: 'Join Community'}
									</button>
								{/if}
							{/if}
						</div>
					</div>

					<!-- Hashtags + Stats -->
					<div class="mt-4 flex flex-col gap-3 border-t border-black/6 pt-4 sm:mt-5 sm:flex-row sm:items-center sm:justify-between">
						{#if (community.hashtags ?? []).length > 0}
							<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
								{#each community.hashtags ?? [] as tag}
									<a
										href={`/discover?tab=community&search=${encodeURIComponent(tag)}`}
										class="shrink-0 rounded-lg bg-[#513BE2]/8 px-2.5 py-1 text-[11px] font-semibold text-[#513BE2] hover:bg-[#513BE2]/15"
									>
										#{tag}
									</a>
								{/each}
							</div>
						{/if}

						<div class="grid grid-cols-2 gap-2 text-xs font-medium text-[#6B6878] sm:flex sm:flex-wrap sm:items-center sm:gap-4">
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.memberCount ?? 0}</strong> members
							</span>
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.followerCount ?? 0}</strong> followers
							</span>
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.roomCount ?? 0}</strong> spaces
							</span>
							<span class="inline-flex items-center gap-1.5 rounded-xl bg-[#F8F8FB] px-3 py-2 sm:bg-transparent sm:p-0">
								<strong class="text-[#17161E]">{community.stats?.postCount ?? 0}</strong> posts
							</span>
						</div>
					</div>
				</div>
			</div>

			<!-- Linked Events & Collections -->
			{#if linksFailed && linkedItems.length === 0}
				<div class="mt-5 rounded-2xl border border-black/8 bg-white/95 p-4 shadow-xs backdrop-blur-md sm:mt-6 sm:rounded-3xl sm:p-5">
					<h2 class="mb-3 text-sm font-bold text-[#17161E]">
						Events &amp; Collections by {community.name}
					</h2>
					<InlineRetry message="Linked events and collections couldn't be loaded." onRetry={retryLinks} />
				</div>
			{:else if linkedItems.length > 0}
				<div class="mt-5 rounded-2xl border border-black/8 bg-white/95 p-4 shadow-xs backdrop-blur-md sm:mt-6 sm:rounded-3xl sm:p-5">
					<h2 class="mb-3 text-sm font-bold text-[#17161E]">
						Events &amp; Collections by {community.name}
					</h2>
					<div class="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
						{#each linkedItems as link (link._id)}
							{@const href = link.targetType === 'EVENT' ? `/event-page/${link.targetId}` : `/c/${link.slug || link.targetId}`}
							<a
								{href}
								class="flex w-[240px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-black/8 bg-white p-3 shadow-2xs transition hover:-translate-y-0.5 hover:border-[#513BE2]/30 sm:w-auto"
							>
								<div class="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#513BE2]/10">
									{#if link.bannerUrl}
										<img src={link.bannerUrl} alt={link.title} class="h-full w-full object-cover" />
									{:else}
										<div class="flex h-full w-full items-center justify-center text-[#513BE2]">
											<Icon icon={link.targetType === 'EVENT' ? 'mdi:calendar' : 'mdi:folder-multiple-outline'} width="20" />
										</div>
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<span class="rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-bold text-[#513BE2]">
										{link.targetType === 'EVENT' ? 'Event' : 'Collection'}
									</span>
									<p class="mt-0.5 truncate text-xs font-bold text-[#17161E]">{link.title}</p>
								</div>
							</a>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Live Community Forum / Flagship Paid Membership Showcase -->
			<div class="mt-5 sm:mt-6">
				{#if activatingMembership}
					<div class="rounded-2xl border border-[#513BE2]/20 bg-white/95 p-8 text-center shadow-sm backdrop-blur-md sm:rounded-3xl">
						<Icon icon="mdi:loading" width="32" class="mx-auto mb-3 animate-spin text-[#513BE2]" />
						<h2 class="text-base font-bold text-[#17161E] sm:text-lg">Confirming Your Membership...</h2>
						<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
							Payment received! Unlocking your access to {community.name} spaces.
						</p>
					</div>
				{:else if requiresPayment && !isStaff}
					<div class="space-y-5">
						{#if settlementPending}
							<InlineRetry
								message="Payment received — confirming your membership."
								detail="Spaces unlock as soon as the payment is confirmed."
								retryLabel="Check again"
								onRetry={recheckMembership}
							/>
						{/if}
						<div class="rounded-2xl border border-black/8 bg-white/95 p-5 shadow-sm backdrop-blur-md sm:rounded-3xl sm:p-7">
							<div class="flex flex-col justify-between gap-3 border-b border-black/6 pb-4 sm:flex-row sm:items-center">
								<div>
									<div class="flex flex-wrap items-center gap-2">
										<span class="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
											<Icon icon="mdi:crown" width="13" /> Paid Community Membership
										</span>
										<span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
											₦ NGN Plans
										</span>
									</div>
									<h2 class="mt-1.5 text-lg font-bold text-[#17161E] sm:text-xl">
										Choose a Plan to Unlock {community.name}
									</h2>
									<p class="mt-0.5 text-xs text-[#6B6878]">
										Instant access to discussion spaces, announcements, polls, and live member chat.
									</p>
								</div>
							</div>

							{#if !tiersLoaded}
								<div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
									{#each [1, 2] as _}
										<div class="h-44 animate-pulse rounded-2xl bg-[#F4F5F6]"></div>
									{/each}
								</div>
							{:else if tiersFailed}
								<InlineRetry
									class="mt-5"
									message="Membership plans couldn't be loaded."
									onRetry={retryTiers}
								/>
							{:else if activeTiers.length > 0}
								<div class="mt-5 grid grid-cols-1 gap-4 {activeTiers.length === 1 ? 'max-w-lg' : activeTiers.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}">
									{#each activeTiers as tier, idx (tier._id)}
										<div class="flex flex-col justify-between rounded-2xl border p-5 transition {idx === 0
											? 'border-[#513BE2]/45 bg-gradient-to-b from-[#F8F6FF] to-white shadow-sm'
											: 'border-black/10 bg-[#FAFAFC]'}">
											<div>
												<div class="flex items-start justify-between gap-2">
													<h3 class="text-base font-bold text-[#17161E]">{tier.name}</h3>
													{#if idx === 0 && activeTiers.length > 1}
														<span class="shrink-0 rounded-full bg-[#513BE2] px-2.5 py-0.5 text-[10px] font-bold text-white">
															Popular
														</span>
													{/if}
												</div>
												<div class="mt-2 flex items-baseline gap-1.5">
													<span class="text-2xl font-extrabold text-[#17161E]">
														{formatMoney(tier.priceKobo, 'NGN')}
													</span>
													<span class="text-xs font-medium text-[#6B6878]">
														{intervalShort(tier.billingInterval)}
													</span>
												</div>
												{#if tier.description}
													<p class="mt-2 text-xs leading-relaxed text-[#6B6878]">
														{tier.description}
													</p>
												{/if}
												{#if tier.perks?.length > 0}
													<ul class="mt-4 space-y-1.5 border-t border-black/6 pt-3 text-xs text-[#3C3B47]">
														{#each tier.perks as perk}
															<li class="flex items-start gap-2">
																<Icon icon="mdi:check-circle" width="15" class="mt-0.5 shrink-0 text-emerald-600" />
																<span>{perk}</span>
															</li>
														{/each}
													</ul>
												{/if}
											</div>

											<button
												type="button"
												on:click={() => openTierModal(tier._id)}
												class="mt-5 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition {idx === 0
													? 'bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] text-white shadow-sm hover:opacity-95'
													: 'bg-[#17161E] text-white hover:opacity-90'}"
											>
												<Icon icon="mdi:lock-open-outline" width="15" />
												Join {tier.name} · {formatMoney(tier.priceKobo, 'NGN')}
											</button>
										</div>
									{/each}
								</div>
							{:else}
								<div class="mt-5 rounded-2xl border border-black/8 bg-[#FAFAFC] p-6 text-center">
									<Icon icon="mdi:bell-ring-outline" class="mx-auto mb-2.5 h-10 w-10 text-[#513BE2]" />
									<h3 class="text-sm font-bold text-[#17161E]">Membership Enrollment Opening Soon</h3>
									<p class="mx-auto mt-1 max-w-md text-xs text-[#6B6878]">
										The community organizer is finishing pricing setup for {community.name}. Follow now to get notified when membership plans go live.
									</p>
									<button
										type="button"
										disabled={actionBusy || viewerFollowing}
										on:click={handleFollowToggle}
										class="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold transition {viewerFollowing
											? 'border border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
											: 'bg-[#17161E] text-white hover:opacity-90'}"
									>
										<Icon icon={viewerFollowing ? 'mdi:bell-check' : 'mdi:bell-plus-outline'} width="15" />
										{viewerFollowing ? 'Following for Updates' : 'Follow for Launch Updates'}
									</button>
								</div>
							{/if}

							<!-- Inside Preview Highlights -->
							<div class="mt-6 grid grid-cols-2 gap-2.5 border-t border-black/6 pt-5 sm:grid-cols-4">
								{#each [
									{ icon: 'mdi:forum-outline', label: 'Discussion Threads' },
									{ icon: 'mdi:chat-processing-outline', label: 'Live Chat Rooms' },
									{ icon: 'mdi:bullhorn-outline', label: 'Organizer Updates' },
									{ icon: 'mdi:calendar-star-outline', label: 'Member Events' }
								] as feat}
									<div class="flex items-center gap-2 rounded-xl bg-[#F8F8FB] px-3 py-2.5 text-xs font-medium text-[#4B4958]">
										<Icon icon={feat.icon} width="16" class="shrink-0 text-[#513BE2]" />
										<span class="truncate">{feat.label}</span>
									</div>
								{/each}
							</div>
						</div>
					</div>
				{:else}
					<CommunityWorkspace
						contextType="COMMUNITY"
						contextId={community._id}
						{initialRoomId}
						mode={isStaff ? 'organizer' : 'participant'}
						{themeColor}
						authRedirectUrl={`/auth?redirect=${encodeURIComponent($page.url.pathname)}`}
						hideHeaderBanner={true}
						onRequirePayment={() => openTierModal('')}
					/>
				{/if}
			</div>
		{/if}
	</main>
</div>

{#if community}
	<CommunityAccessGateModal
		open={showPayModal}
		{community}
		{isStaff}
		{viewerFollowing}
		initialTierId={selectedTierForModal}
		onFollow={handleFollowToggle}
		onAlreadyMember={() => loadCommunity(true)}
		onClose={() => (showPayModal = false)}
		onAuthRequired={() => goto(`/auth?redirect=${encodeURIComponent($page.url.pathname)}`)}
	/>

	<ConfirmModal
		open={showLeaveConfirm}
		title={`Leave ${community.name}?`}
		message={community.visibility === 'PAID'
			? 'Leaving this community will end your current membership access. You may need to subscribe again to regain entry.'
			: `Are you sure you want to leave ${community.name}?`}
		confirmLabel="Leave Community"
		danger={true}
		busy={actionBusy}
		{themeColor}
		onConfirm={confirmLeaveCommunity}
		onCancel={() => (showLeaveConfirm = false)}
	/>
{/if}
