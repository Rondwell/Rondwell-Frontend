<script lang="ts">
	/**
	 * Settings → Subscription tab.
	 *
	 * Intentionally a thin summary. All subscription management — upgrade /
	 * checkout, cancel-at-period-end, billing-cycle switch with proration,
	 * lifecycle banners and usage metering — lives on the dedicated
	 * `/subscription` page so the logic isn't duplicated in two places.
	 *
	 * This panel only surfaces the current plan at a glance and routes to
	 * `/subscription` to manage it.
	 */
	import { goto } from '$app/navigation';
	import {
		isCanceledScheduled,
		isPlusUser,
		isTrialing,
		loadSubscription,
		subscriptionStore,
	} from '$lib/stores/subscription.store';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	onMount(() => {
		loadSubscription();
	});

	$: status = $subscriptionStore.subscriptionStatus;
	$: tierLabel = $subscriptionStore.tier === 'PLUS' ? 'Rondwell PLUS' : 'FREE';

	// Single CTA label — the full lifecycle is handled on /subscription.
	$: ctaLabel = !$isPlusUser && !$isTrialing
		? 'Upgrade to PLUS'
		: $isCanceledScheduled
			? 'Resume subscription'
			: 'Manage subscription';
</script>

<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
	<div class="mb-5 flex items-start gap-3">
		<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10">
			<Icon icon="mdi:star-circle-outline" class="text-xl" />
		</div>
		<div>
			<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Subscription</h2>
			<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Manage your plan, billing cycle, and renewal.</p>
		</div>
	</div>

	{#if !$subscriptionStore.loaded}
		<div class="h-32 animate-pulse rounded-2xl bg-gray-100"></div>
	{:else}
		<!-- Current plan summary -->
		<div
			class="mb-5 rounded-2xl border p-5 sm:p-6 {$isPlusUser
				? 'border-white/10 bg-gradient-to-br from-[#17161E] via-[#1F1A36] to-[#291C4F] text-white shadow-[0_16px_40px_-18px_rgba(23,22,30,0.45)]'
				: 'border-gray-200/80 bg-[#FAFAFC] text-[#17161E]'}"
		>
			<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
				<div>
					<div class="flex flex-wrap items-center gap-2.5">
						<Icon
							icon={$isPlusUser ? 'mdi:star-circle' : 'mdi:account-circle-outline'}
							class={$isPlusUser ? 'text-2xl text-violet-300' : 'text-2xl text-[#513BE2]'}
						/>
						<h3 class="text-lg font-bold tracking-tight sm:text-xl {$isPlusUser ? 'text-white' : 'text-[#17161E]'}">{tierLabel}</h3>
						{#if status}
							<span
								class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide
								{status === 'ACTIVE' ? ($isPlusUser ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-50 text-emerald-700') : ''}
								{status === 'TRIALING' ? ($isPlusUser ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-50 text-sky-700') : ''}
								{status === 'PAST_DUE' ? 'bg-red-500/20 text-red-600' : ''}
								{status === 'CANCELED' ? 'bg-gray-200 text-gray-700' : ''}
								{status === 'PENDING' ? 'bg-amber-100 text-amber-700' : ''}"
							>
								{status.toLowerCase().replace('_', ' ')}
							</span>
						{/if}
					</div>
					{#if $isPlusUser && $subscriptionStore.billingCycle}
						<p class="mt-1.5 text-xs text-slate-300 sm:text-sm">
							Billed {$subscriptionStore.billingCycle.toLowerCase()}
							{#if $subscriptionStore.currency}
								· {$subscriptionStore.currency}
							{/if}
						</p>
					{:else if !$isPlusUser}
						<p class="mt-1.5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
							Upgrade to PLUS to lower your platform fee from {$subscriptionStore.feePercent}% and unlock advanced organizer perks.
						</p>
					{/if}
				</div>
				<div class="rounded-xl px-3.5 py-2.5 text-left sm:text-right {$isPlusUser ? 'border border-white/10 bg-white/[0.06]' : 'border border-gray-200/80 bg-white'}">
					<p class="text-[10px] font-semibold uppercase tracking-wider {$isPlusUser ? 'text-slate-300' : 'text-[#6B6878]'}">Platform fee</p>
					<p class="mt-0.5 text-xl font-bold tabular-nums {$isPlusUser ? 'text-white' : 'text-[#17161E]'}">{$subscriptionStore.feePercent}%</p>
				</div>
			</div>
		</div>

		<!-- All management happens on the dedicated /subscription page -->
		<button
			type="button"
			on:click={() => goto('/subscription')}
			class="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#17161E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#513BE2] sm:w-auto"
		>
			{ctaLabel}
			<Icon icon="mdi:arrow-right" class="text-base" />
		</button>
	{/if}
</section>
