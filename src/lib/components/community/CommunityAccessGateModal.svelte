<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		followStandaloneCommunity,
		listCommunityTiers,
		type CommunityTier,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { initiateCommunityMembership } from '$lib/services/payment.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import { formatMoney } from '$lib/utils/money';
	import { portal } from '$lib/utils/portal';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';

	interface Props {
		open: boolean;
		community: StandaloneCommunity;
		isStaff?: boolean;
		viewerFollowing?: boolean;
		initialTierId?: string;
		onClose: () => void;
		onAuthRequired?: () => void;
		onFollow?: () => void;
		onAlreadyMember?: () => void;
	}

	let {
		open,
		community,
		isStaff = false,
		viewerFollowing = false,
		initialTierId = '',
		onClose,
		onAuthRequired,
		onFollow,
		onAlreadyMember
	}: Props = $props();

	let loading = $state(false);
	/** Set when the plans request failed — never shown as "no plans published". */
	let loadFailed = $state(false);
	let tiers = $state<CommunityTier[]>([]);
	let selectedTierId = $state('');
	let checkingOut = $state(false);
	let followingBusy = $state(false);

	$effect(() => {
		if (open && community?._id) {
			if (initialTierId) selectedTierId = initialTierId;
			loadTiers();
		}
	});

	async function loadTiers() {
		loading = true;
		loadFailed = false;
		try {
			const res = await listCommunityTiers(community._id);
			tiers = res.filter((t) => t.isActive !== false);
			if (tiers.length > 0 && (!selectedTierId || !tiers.some((t) => t._id === selectedTierId))) {
				selectedTierId = tiers[0]._id;
			}
		} catch (e) {
			reportNonFatal('community-gate:tiers', e, { communityId: community._id });
			tiers = [];
			loadFailed = true;
		} finally {
			loading = false;
		}
	}

	/** Single close path for the backdrop, the × and Escape; held while checkout starts. */
	function close() {
		if (checkingOut) return;
		onClose();
	}

	const selectedTier = $derived(tiers.find((t) => t._id === selectedTierId) ?? tiers[0] ?? null);

	function intervalLabel(interval: string) {
		if (interval === 'ONE_TIME') return 'one-time pass';
		if (interval === 'YEARLY') return '/ year';
		return '/ month';
	}

	async function handleCheckout() {
		if (!selectedTier || checkingOut) return;
		if (!$isAuthenticated) {
			onAuthRequired?.();
			return;
		}
		checkingOut = true;
		try {
			const currentUrl =
				typeof window !== 'undefined'
					? `${window.location.origin}${window.location.pathname}`
					: 'https://rondwell.com';
			const successCallbackUrl = `${currentUrl}?payment=success`;
			const failureCallbackUrl = `${currentUrl}?payment=failed`;

			const res = await initiateCommunityMembership({
				communityId: community._id,
				tierId: selectedTier._id,
				paymentGateway: 'PAYSTACK',
				successCallbackUrl,
				failureCallbackUrl,
				idempotencyKey: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
			});

			if (typeof window !== 'undefined' && res.reference && res.verificationToken) {
				sessionStorage.setItem(
					`community_pay_tx_${community._id}`,
					JSON.stringify({
						reference: res.reference,
						verificationToken: res.verificationToken
					})
				);
			}

			if (res.checkoutUrl) {
				window.location.href = res.checkoutUrl;
			} else {
				toast.error('Checkout session returned without URL.');
			}
		} catch (e: any) {
			if (
				e?.status === 409 ||
				/already have an active membership/i.test(String(e?.message || ''))
			) {
				toast.info('You already have an active membership for this community.');
				onAlreadyMember?.();
				onClose();
				return;
			}
			toast.error(e?.message || 'Unable to start membership checkout');
		} finally {
			checkingOut = false;
		}
	}

	async function handleFollowUpdate() {
		if (followingBusy) return;
		if (!$isAuthenticated) {
			onAuthRequired?.();
			return;
		}
		if (onFollow) {
			onFollow();
			return;
		}
		followingBusy = true;
		try {
			await followStandaloneCommunity(community._id);
			toast.success(`Following ${community.name} for launch updates!`);
			onClose();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to follow community');
		} finally {
			followingBusy = false;
		}
	}

</script>

{#if open}
	<div
		use:portal
		use:modal={{ onClose: close, closeOnEscape: !checkingOut, disabled: checkingOut }}
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="gate-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/55 backdrop-blur-sm"
			aria-label="Close modal"
			disabled={checkingOut}
			onclick={close}
		></button>
		<div class="relative z-10 flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] border border-black/10 bg-white shadow-2xl sm:rounded-[26px]">
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="flex items-center justify-between gap-3 border-b border-black/8 px-5 py-4 sm:px-6">
				<div class="flex min-w-0 items-center gap-2.5">
					<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-700">
						<Icon icon="mdi:crown" width="20" />
					</div>
					<div class="min-w-0">
						<h2 id="gate-modal-title" class="truncate text-base font-bold text-[#17161E]">
							Join {community.name}
						</h2>
						<p class="truncate text-xs text-[#6B6878]">
							Choose an NGN membership plan to unlock all member spaces
						</p>
					</div>
				</div>
				<button
					type="button"
					onclick={close}
					disabled={checkingOut}
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#6B6878] hover:bg-black/5 disabled:opacity-50"
					aria-label="Close modal"
				>
					<Icon icon="mdi:close" width="20" />
				</button>
			</div>

			<div class="flex-1 space-y-4 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
				{#if loading}
					<div class="space-y-3">
						{#each [1, 2] as _}
							<div class="h-24 animate-pulse rounded-2xl bg-[#F4F5F6]"></div>
						{/each}
					</div>
				{:else if loadFailed}
					<InlineRetry message="Membership plans couldn't be loaded." onRetry={loadTiers} />
				{:else if tiers.length === 0}
					<div class="rounded-2xl border border-black/8 bg-gradient-to-b from-[#F8F7FF] to-white p-6 text-center">
						<div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#513BE2]/10 text-[#513BE2]">
							<Icon icon={isStaff ? 'mdi:tag-plus-outline' : 'mdi:bell-ring-outline'} width="24" />
						</div>
						{#if isStaff}
							<h3 class="text-base font-bold text-[#17161E]">No NGN membership plans published yet</h3>
							<p class="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#6B6878]">
								Publish an NGN membership plan in Community Settings so visitors can join and pay immediately.
							</p>
							<button
								type="button"
								onclick={() => {
									onClose();
									goto(`/community/${community._id}/settings?section=tiers`);
								}}
								class="mt-4 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
							>
								<Icon icon="mdi:cog-outline" width="16" />
								Configure Membership Plans →
							</button>
						{:else}
							<h3 class="text-base font-bold text-[#17161E]">Membership Enrollment Opening Soon</h3>
							<p class="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#6B6878]">
								The organizer is finalizing NGN membership tiers for {community.name}. Follow now to be notified the moment spots open.
							</p>
							<button
								type="button"
								disabled={followingBusy || viewerFollowing}
								onclick={handleFollowUpdate}
								class="mt-4 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold transition {viewerFollowing
									? 'border border-[#513BE2]/30 bg-[#513BE2]/10 text-[#513BE2]'
									: 'bg-[#17161E] text-white hover:opacity-90'}"
							>
								<Icon icon={viewerFollowing ? 'mdi:bell-check' : 'mdi:bell-plus-outline'} width="16" />
								{viewerFollowing ? 'Following for Updates' : followingBusy ? 'Following...' : 'Follow Community for Launch Updates'}
							</button>
						{/if}
					</div>
				{:else}
					<div class="space-y-3">
						{#each tiers as tier (tier._id)}
							{@const selected = selectedTier?._id === tier._id}
							<button
								type="button"
								onclick={() => (selectedTierId = tier._id)}
								class="flex w-full flex-col gap-2 rounded-2xl border p-4 text-left transition {selected
									? 'border-[#513BE2] bg-[#513BE2]/6 ring-2 ring-[#513BE2]/15'
									: 'border-black/10 bg-[#FAFAFC] hover:bg-white'}"
							>
								<div class="flex items-start justify-between gap-3">
									<div class="min-w-0 flex-1">
										<div class="flex items-center gap-2">
											<h3 class="truncate text-sm font-bold text-[#17161E]">{tier.name}</h3>
											{#if selected}
												<Icon icon="solar:check-circle-bold" width="16" class="shrink-0 text-[#513BE2]" />
											{/if}
										</div>
										{#if tier.description}
											<p class="mt-0.5 text-xs text-[#6B6878]">{tier.description}</p>
										{/if}
									</div>
									<div class="shrink-0 text-right">
										<p class="text-base font-extrabold text-[#17161E]">
											{formatMoney(tier.priceKobo, 'NGN')}
										</p>
										<p class="text-[11px] font-medium text-[#6B6878]">
											{intervalLabel(tier.billingInterval)}
										</p>
									</div>
								</div>

								{#if tier.perks?.length > 0}
									<ul class="mt-1 grid gap-1 border-t border-black/6 pt-2 text-xs text-[#4B4958]">
										{#each tier.perks as perk}
											<li class="flex items-center gap-1.5">
												<Icon icon="mdi:check-circle" width="14" class="shrink-0 text-emerald-600" />
												<span>{perk}</span>
											</li>
										{/each}
									</ul>
								{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>

			{#if !loading && tiers.length > 0}
				<div class="flex flex-col gap-2.5 border-t border-black/8 px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6">
					<div class="inline-flex items-center justify-center gap-1.5 text-xs text-[#6B6878] sm:justify-start">
						<Icon icon="mdi:shield-check-outline" width="15" class="text-emerald-600" />
						<span>Encrypted NGN (₦) checkout · Instant access upon payment</span>
					</div>
					<button
						type="button"
						disabled={checkingOut || !selectedTier}
						onclick={handleCheckout}
						class="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-6 py-2.5 text-xs font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-50 sm:w-auto"
					>
						<Icon icon="mdi:lock-open-outline" width="15" />
						{checkingOut
							? 'Redirecting...'
							: `Unlock for ${selectedTier ? formatMoney(selectedTier.priceKobo, 'NGN') : ''}`}
					</button>
				</div>
			{/if}
		</div>
	</div>
{/if}
