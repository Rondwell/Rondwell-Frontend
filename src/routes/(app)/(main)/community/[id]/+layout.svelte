<script lang="ts">
	import { page } from '$app/stores';
	import {
		getStandaloneCommunity,
		type StandaloneCommunity,
		type StandaloneCommunityMember
	} from '$lib/services/community.services';
	import { verifyAndSettleCommunityMembership } from '$lib/services/payment.services';
	import { toast } from '$lib/stores/toast.store';
	import { activeSubItem, showSubMenu, subMenuItems } from '$lib/stores/uiStore';
	import { clearPaymentCallbackFromUrl, parsePaymentCallback } from '$lib/utils/paymentCallback';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onDestroy, onMount, setContext } from 'svelte';
	import { writable } from 'svelte/store';

	const communityStore = writable<{
		community: StandaloneCommunity | null;
		viewerMembership: StandaloneCommunityMember | null;
		viewerRole: string;
		viewerFollowing: boolean;
		requiresPayment: boolean;
		activatingMembership: boolean;
		/** Checkout returned "success" but the membership wasn't live by the end of polling. */
		settlementPending: boolean;
		reload: () => Promise<void>;
	}>({
		community: null,
		viewerMembership: null,
		viewerRole: 'NONE',
		viewerFollowing: false,
		requiresPayment: false,
		activatingMembership: false,
		settlementPending: false,
		reload: async () => {}
	});
	setContext('standaloneCommunity', communityStore);

	let loading = true;
	let loadError = '';
	let copied = false;

	$: communityId = $page.params.id ?? '';
	$: community = $communityStore.community;
	$: path = $page.url.pathname;

	function sleep(ms: number) {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	function setStoreSnapshot(
		res: Awaited<ReturnType<typeof getStandaloneCommunity>>,
		activatingMembership = false
	) {
		const live =
			!res.requiresPayment &&
			(res.viewerMembership?.status === 'ACTIVE' ||
				res.community?.viewerMemberStatus === 'ACTIVE' ||
				res.viewerRole !== 'NONE');
		communityStore.update((prev) => ({
			community: res.community,
			viewerMembership: res.viewerMembership ?? res.community?.viewerMembership ?? null,
			viewerRole: res.viewerRole,
			viewerFollowing: res.viewerFollowing,
			requiresPayment: res.requiresPayment,
			activatingMembership,
			// Survives reloads until a snapshot shows the membership live.
			settlementPending: prev.settlementPending && !live,
			reload: loadCommunity
		}));
	}

	async function loadCommunity() {
		if (!communityId) return;
		loading = true;
		loadError = '';
		try {
			const res = await getStandaloneCommunity(communityId);
			setStoreSnapshot(res, false);

			if (typeof window !== 'undefined' && res.community?._id) {
				const cid = res.community._id;
				const cname = res.community.name;
				const cb = parsePaymentCallback(window.location.search);
				if (cb.status === 'success') {
					setStoreSnapshot(res, true);
					loading = false;
					// Settlement is best effort from here: the payment webhook settles
					// server-side regardless, so failures are logged and polling continues.
					try {
						const raw = sessionStorage.getItem(`community_pay_tx_${cid}`);
						if (raw) {
							const parsed = JSON.parse(raw);
							const ref = cb.reference || parsed.reference;
							if (ref && parsed.verificationToken) {
								await verifyAndSettleCommunityMembership(ref, parsed.verificationToken).catch((e) =>
									reportNonFatal('community-studio:verify-settle', e, { communityId: cid })
								);
							}
							sessionStorage.removeItem(`community_pay_tx_${cid}`);
						}
					} catch (e) {
						reportNonFatal('community-studio:settle-callback', e, { communityId: cid });
					}
					clearPaymentCallbackFromUrl();
					let settled = false;
					const immediate = await getStandaloneCommunity(communityId).catch((e) => {
						reportNonFatal('community-studio:settle-refresh', e, { communityId });
						return null;
					});
					if (immediate) {
						settled =
							!immediate.requiresPayment &&
							(immediate.viewerMembership?.status === 'ACTIVE' ||
								immediate.community?.viewerMemberStatus === 'ACTIVE' ||
								immediate.viewerRole !== 'NONE');
						setStoreSnapshot(immediate, !settled);
					}
					if (!settled) {
						for (const ms of [400, 600, 800, 1000, 1000, 1200, 1200, 1500]) {
							await sleep(ms);
							// A missed tick just waits for the next one.
							const polled = await getStandaloneCommunity(communityId).catch((e) => {
								reportNonFatal('community-studio:settle-poll', e, { communityId });
								return null;
							});
							if (!polled) continue;
							settled =
								!polled.requiresPayment &&
								(polled.viewerMembership?.status === 'ACTIVE' ||
									polled.community?.viewerMemberStatus === 'ACTIVE' ||
									polled.viewerRole !== 'NONE');
							setStoreSnapshot(polled, !settled);
							if (settled) break;
						}
					}
					// An unsettled result keeps a "still confirming" notice on the page
					// instead of a bare "choose a plan" prompt that invites paying twice.
					communityStore.update((s) => ({
						...s,
						activatingMembership: false,
						settlementPending: !settled
					}));
					if (settled) {
						toast.success(`Membership unlocked! Welcome to ${cname}.`);
					} else {
						toast.info('Payment received — confirming your membership. Refresh shortly if spaces are still locked.');
					}
				} else if (cb.status === 'failed') {
					clearPaymentCallbackFromUrl();
					toast.error('Membership checkout did not complete.');
				}
			}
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
		if (path.endsWith('/members')) activeSubItem.set('Members');
		else if (path.endsWith('/linked')) activeSubItem.set('Linked Events');
		else if (path.endsWith('/settings')) activeSubItem.set('Settings');
		else activeSubItem.set('Workspace');
		showSubMenu.set(true);
	}

	async function copyStorefrontUrl() {
		if (typeof window === 'undefined' || !community) return;
		const url = `${window.location.origin}/communities/${community.slug || community._id}`;
		try {
			await navigator.clipboard.writeText(url);
			copied = true;
			toast.success('Public link copied');
			setTimeout(() => (copied = false), 2000);
		} catch {
			toast.error('Unable to copy link');
		}
	}

	onDestroy(() => {
		showSubMenu.set(false);
		subMenuItems.set([]);
		activeSubItem.set('');
	});
</script>

{#if loading}
	<div class="w-full min-w-0 space-y-4 py-6">
		<div class="h-14 animate-pulse rounded-2xl bg-white/75"></div>
		<div class="h-44 animate-pulse rounded-2xl bg-white/75"></div>
		<div class="h-64 animate-pulse rounded-2xl bg-white/75"></div>
	</div>
{:else if loadError}
	<div class="flex min-h-[50vh] w-full min-w-0 flex-col items-center justify-center gap-3 text-center">
		<p class="text-lg font-semibold text-[#17161E]">{loadError}</p>
		<a href="/community" class="rounded-xl bg-[#17161E] px-5 py-2 text-xs font-semibold text-white">
			Back to Community Hub
		</a>
	</div>
{:else}
	<div class="w-full min-w-0 space-y-5">
		<!-- Persistent Community Studio Sub-Header -->
		{#if community}
			{@const activeKey = path.endsWith('/members')
				? 'members'
				: path.endsWith('/linked')
					? 'linked'
					: path.endsWith('/settings')
						? 'settings'
						: 'spaces'}
			<div class="rounded-2xl border border-black/[0.07] bg-white/95 p-3 shadow-2xs backdrop-blur-md">
				<!-- Row 1: Identity + Share/Storefront -->
				<div class="flex items-center justify-between gap-3">
					<div class="flex min-w-0 items-center gap-2.5">
						<a
							href="/community"
							class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-black/10 bg-[#FAFAFC] text-[#17161E] hover:bg-black/5"
							aria-label="Back to Community Hub"
						>
							<Icon icon="mdi:arrow-left" width="16" />
						</a>
						<div class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-xs font-bold text-white">
							{#if community.avatarUrl}
								<img src={community.avatarUrl} alt={community.name} class="h-full w-full object-cover" />
							{:else}
								{community.name.charAt(0).toUpperCase()}
							{/if}
						</div>
						<div class="min-w-0">
							<div class="flex items-center gap-1.5">
								<span class="truncate text-sm font-bold text-[#17161E]">{community.name}</span>
								{#if community.visibility === 'PAID'}
									<span class="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
										Paid · ₦
									</span>
								{:else if community.visibility === 'PRIVATE'}
									<span class="shrink-0 rounded-full bg-black/8 px-2 py-0.5 text-[10px] font-semibold text-[#4B4958]">
										Private
									</span>
								{/if}
							</div>
							<p class="truncate text-[11px] text-[#6B6878]">Community Studio</p>
						</div>
					</div>

					<div class="flex shrink-0 items-center gap-1.5">
						<button
							type="button"
							on:click={copyStorefrontUrl}
							aria-label="Copy storefront link"
							class="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#17161E] hover:bg-black/5 sm:w-auto sm:px-3"
						>
							<Icon icon={copied ? 'mdi:check' : 'mdi:share-variant-outline'} width="15" />
							<span class="hidden sm:inline">{copied ? 'Copied' : 'Copy Link'}</span>
						</button>
						<a
							href={`/communities/${community.slug || community._id}`}
							target="_blank"
							rel="noopener noreferrer"
							aria-label="Open public storefront"
							class="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-xl bg-[#513BE2]/10 text-xs font-semibold text-[#513BE2] hover:bg-[#513BE2]/15 sm:w-auto sm:px-3"
						>
							<Icon icon="mdi:open-in-new" width="15" />
							<span class="hidden sm:inline">Storefront</span>
						</a>
					</div>
				</div>

				<!-- Row 2: Full-width Nav Pills -->
				<nav class="no-scrollbar mt-2.5 flex items-center gap-1 overflow-x-auto border-t border-black/6 pt-2.5">
					{#each [
						{ key: 'spaces', label: 'Spaces', href: `/community/${community._id}`, icon: 'mdi:forum-outline' },
						{
							key: 'members',
							label: `Members${community.stats?.memberCount ? ` (${community.stats.memberCount})` : ''}`,
							href: `/community/${community._id}/members`,
							icon: 'mdi:account-group-outline'
						},
						{ key: 'linked', label: 'Events & Collections', href: `/community/${community._id}/linked`, icon: 'mdi:calendar-star-outline' },
						{ key: 'settings', label: 'Settings & Plans', href: `/community/${community._id}/settings`, icon: 'mdi:cog-outline' }
					] as navItem (navItem.key)}
						<a
							href={navItem.href}
							class="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition {activeKey === navItem.key
								? 'bg-[#17161E] text-white shadow-2xs'
								: 'text-[#6B6878] hover:bg-black/5 hover:text-[#17161E]'}"
						>
							<Icon icon={navItem.icon} width="14" />
							{navItem.label}
						</a>
					{/each}
				</nav>
			</div>
		{/if}

		<slot />
	</div>
{/if}
