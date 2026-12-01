<script lang="ts">
	import {
		listCommunityTiers,
		type CommunityTier,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { initiateCommunityMembership } from '$lib/services/payment.services';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import { formatMoney } from '$lib/utils/money';
	import Icon from '@iconify/svelte';

	interface Props {
		open: boolean;
		community: StandaloneCommunity;
		onClose: () => void;
		onAuthRequired?: () => void;
	}

	let { open, community, onClose, onAuthRequired }: Props = $props();

	let loading = $state(false);
	let tiers = $state<CommunityTier[]>([]);
	let selectedTierId = $state('');
	let checkingOut = $state(false);

	$effect(() => {
		if (open && community?._id) {
			loadTiers();
		}
	});

	async function loadTiers() {
		loading = true;
		try {
			const res = await listCommunityTiers(community._id);
			tiers = res.filter((t) => t.isActive !== false);
			if (tiers.length > 0 && !selectedTierId) {
				selectedTierId = tiers[0]._id;
			}
		} finally {
			loading = false;
		}
	}

	const selectedTier = $derived(tiers.find((t) => t._id === selectedTierId) ?? tiers[0] ?? null);

	function intervalLabel(interval: string) {
		if (interval === 'ONE_TIME') return 'one-time';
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
				paymentGateway: selectedTier.currency === 'USD' ? 'STRIPE' : 'PAYSTACK',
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
			toast.error(e?.message || 'Unable to start membership checkout');
		} finally {
			checkingOut = false;
		}
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
		<div class="w-full max-w-xl overflow-hidden rounded-3xl border border-black/10 bg-white shadow-2xl">
			<div class="flex items-center justify-between border-b border-black/8 px-6 py-4">
				<div class="flex items-center gap-2.5">
					<div class="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/20 text-amber-700">
						<Icon icon="mdi:crown" width="20" />
					</div>
					<div>
						<h2 class="text-base font-bold text-[#17161E]">Join {community.name}</h2>
						<p class="text-xs text-[#6B6878]">Choose a membership plan to unlock all member spaces</p>
					</div>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="rounded-full p-1.5 text-[#6B6878] hover:bg-black/5"
					aria-label="Close modal"
				>
					<Icon icon="mdi:close" width="20" />
				</button>
			</div>

			<div class="space-y-4 p-6">
				{#if loading}
					<div class="space-y-3">
						{#each [1, 2] as _}
							<div class="h-24 animate-pulse rounded-2xl bg-[#F4F5F6]"></div>
						{/each}
					</div>
				{:else if tiers.length === 0}
					<div class="rounded-2xl border border-dashed border-black/15 p-8 text-center">
						<p class="text-sm font-semibold text-[#17161E]">No membership tiers available yet</p>
						<p class="mt-1 text-xs text-[#6B6878]">
							The community organizer has not published a pricing tier yet. Follow this community to stay updated.
						</p>
					</div>
				{:else}
					<div class="max-h-80 space-y-3 overflow-y-auto pr-1">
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
									<div>
										<h3 class="text-sm font-bold text-[#17161E]">{tier.name}</h3>
										{#if tier.description}
											<p class="mt-0.5 text-xs text-[#6B6878]">{tier.description}</p>
										{/if}
									</div>
									<div class="shrink-0 text-right">
										<p class="text-base font-extrabold text-[#17161E]">
											{formatMoney(tier.priceKobo, tier.currency)}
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

					<div class="flex items-center justify-between gap-3 border-t border-black/8 pt-4">
						<div class="text-xs text-[#6B6878]">
							Secured via {selectedTier?.currency === 'USD' ? 'Stripe' : 'Paystack'}
						</div>
						<button
							type="button"
							disabled={checkingOut || !selectedTier}
							onclick={handleCheckout}
							class="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-6 py-2.5 text-xs font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-50"
						>
							<Icon icon="mdi:lock-open-outline" width="15" />
							{checkingOut
								? 'Redirecting...'
								: `Unlock with ${selectedTier ? formatMoney(selectedTier.priceKobo, selectedTier.currency) : ''}`}
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
