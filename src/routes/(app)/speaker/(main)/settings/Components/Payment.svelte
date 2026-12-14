<script lang="ts">
	/**
	 * Speaker → Settings → Payment & Financial.
	 *
	 * Audit P0-2. This screen used to run `setTimeout(..., 800)` and then paint a
	 * green "Payment settings saved successfully." banner without issuing a single
	 * network request — a lie on a money screen. Every control below is now either
	 * a real backend call or an explicitly disabled control with an honest note.
	 *
	 * REAL (verified against the backend tree):
	 *   - Payout bank accounts, via the shared `PayoutAccountsCard` (also used by
	 *     the Vendor and Exhibitor screens). The beneficiary routes it calls are
	 *     user-scoped (no role gate in `payment/src/api/routes/beneficiary.route.ts`)
	 *     and persist immediately — there is nothing left for a "Save" button to do.
	 *
	 * NOT AVAILABLE — disabled on purpose, never faked:
	 *   - Preferred payout currency / payment provider. The only backend route is
	 *     `GET|PUT|PATCH /api/v1/products/vendor/settings/payment`, and
	 *     `products/src/services/PaymentSettingsService.ts` throws
	 *     `AppError('Payment settings have moved to the User Service', 410)` for
	 *     both verbs. The User Service never grew a replacement, so there is
	 *     nowhere to store this.
	 *   - Speaker tax details. No tax route exists anywhere under
	 *     `user/src/api/routes/profile.route.ts`, and
	 *     `ProfileService.updateSpeakerDetails` whitelists only
	 *     fullName / expertise / title / affiliation / bio / socialLinks.
	 */
	import PayoutAccountsCard from '$lib/components/settings/PayoutAccountsCard.svelte';
	import Icon from '@iconify/svelte';

	/**
	 * The only currencies the payment service accepts. `CURRENCY` in
	 * `payment/src/types/dtos.ts` is exactly `{ NGN, USD }` — the previous
	 * GBP/EUR/GHS/KES/ZAR list was invented, and the default was `USD` on an
	 * NGN-first platform.
	 */
	const SUPPORTED_CURRENCIES = [
		{ code: 'NGN', label: 'Nigerian Naira (₦)' },
		{ code: 'USD', label: 'US Dollar ($)' }
	];

	// Fixed, not bound to any save path — see the file header.
	let payoutCurrency = $state('NGN');
</script>

<div class="w-full max-w-5xl space-y-6">
	<!-- Header -->
	<div>
		<h1 class="text-lg font-bold tracking-tight text-[#17161E]">Payment &amp; Financial Settings</h1>
		<p class="mt-1 text-sm text-[#6B6878]">
			Set up where Rondwell sends the money you earn from speaking engagements.
		</p>
	</div>

	<!-- ─── Payout accounts (real) ───────────────────────────────────── -->
	<PayoutAccountsCard
		emptyDescription="Link a Nigerian bank account so you can withdraw your speaking fees from your Rondwell wallet."
		dialogDescription="Used for wallet withdrawals, including your speaking fees. We verify the account with Paystack before saving it."
	/>

	<!-- ─── Payout currency & provider (read-only: no endpoint) ──────── -->
	<section
		class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
	>
		<div class="mb-5 flex items-start gap-3">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10"
			>
				<Icon icon="mdi:cash-multiple" class="text-xl" />
			</div>
			<div class="min-w-0">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">
					Payout Currency &amp; Provider
				</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
					How Rondwell settles your earnings today.
				</p>
			</div>
		</div>

		<div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
			<div>
				<label for="payout-provider" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">
					Payout Provider
				</label>
				<select
					id="payout-provider"
					disabled
					aria-describedby="payout-preference-note"
					class="w-full cursor-not-allowed appearance-none rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm text-[#6B6878]"
				>
					<option>Paystack</option>
				</select>
			</div>

			<div>
				<label for="payout-currency" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">
					Payout Currency
				</label>
				<select
					id="payout-currency"
					bind:value={payoutCurrency}
					disabled
					aria-describedby="payout-preference-note"
					class="w-full cursor-not-allowed appearance-none rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm text-[#6B6878]"
				>
					{#each SUPPORTED_CURRENCIES as currency (currency.code)}
						<option value={currency.code}>{currency.label}</option>
					{/each}
				</select>
			</div>
		</div>

		<p
			id="payout-preference-note"
			class="mt-4 flex items-start gap-2 rounded-xl border border-amber-200/70 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900"
		>
			<Icon icon="mdi:lock-outline" class="mt-px shrink-0 text-base" />
			<span>
				These are fixed, not preferences. Bank payouts run through Paystack and settle in Naira
				(NGN); NGN and USD are the only currencies the payment service accepts. Rondwell has no
				endpoint for storing a per-speaker currency or provider choice yet, so these controls are
				read-only rather than pretending to save.
			</span>
		</p>
	</section>

	<!-- ─── Tax information (not available: no endpoint) ─────────────── -->
	<section
		class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
	>
		<div class="mb-4 flex items-start gap-3">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 sm:h-10 sm:w-10"
			>
				<Icon icon="mdi:receipt-text-outline" class="text-xl" />
			</div>
			<div class="min-w-0">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Tax Information</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
					Tax identification details for your speaking income.
				</p>
			</div>
		</div>

		<div
			class="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] px-4 py-8 text-center"
		>
			<Icon icon="mdi:file-document-alert-outline" class="mb-1.5 text-3xl text-gray-300" />
			<p class="text-sm font-medium text-[#17161E]">Speaker tax details are not collected yet</p>
			<p class="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6B6878]">
				Rondwell has no endpoint for storing a speaker TIN or tax description, so this section is
				disabled instead of accepting input it would silently throw away. VAT on Rondwell fees is
				handled on the platform side.
			</p>
		</div>

		<p class="mt-4 flex items-start gap-1.5 text-xs text-[#6B6878]">
			<Icon icon="mdi:information-outline" class="mt-px shrink-0 text-sm" />
			<span>Rondwell does not provide tax advice. Please consult a tax professional.</span>
		</p>
	</section>
</div>
