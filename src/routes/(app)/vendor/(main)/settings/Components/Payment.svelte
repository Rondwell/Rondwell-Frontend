<script lang="ts">
	/**
	 * Vendor → Settings → Payment & Price (audit P0-3 / P1-9 / P2-14).
	 *
	 * The previous version was a static mock: no API calls, dead "Link Bank
	 * Account" and "Save Changes" buttons, a USD default, provider choices that
	 * were never saved, and copy claiming payment methods were "stored securely
	 * by PayPal & Flutterwave". None of that was true: Rondwell settles vendor
	 * money in NGN through Paystack and the Rondwell wallet.
	 *
	 * What is real here:
	 *   - Payout accounts: the shared `PayoutAccountsCard` (also used by the
	 *     Speaker and Exhibitor screens), backed by the payment service's
	 *     user-scoped beneficiary routes.
	 *   - Settlement facts: released escrow payouts are credited to the vendor
	 *     wallet (see the VENDOR_PAYOUT_RELEASED email) and withdrawn to a
	 *     linked bank account.
	 *
	 * Not offered, because nothing could store it:
	 *   - Provider / currency preferences: `/api/v1/products/vendor/settings/payment`
	 *     answers 410 ("moved to the User Service") and the User Service has no
	 *     replacement.
	 *   - Vendor tax ID: no tax route exists for vendors. The business description
	 *     that used to sit under "Tax Information" is edited (and saved) on the
	 *     Business Details tab.
	 */
	import PayoutAccountsCard from '$lib/components/settings/PayoutAccountsCard.svelte';
	import Icon from '@iconify/svelte';
</script>

<div class="w-full max-w-5xl space-y-6">
	<!-- Intro -->
	<div>
		<h1 class="text-lg font-bold tracking-tight text-[#17161E] sm:text-xl">Payment & Payouts</h1>
		<p class="mt-1 text-sm text-[#6B6878]">
			Manage the bank accounts Rondwell pays you out to, and see how payments for your services are
			handled.
		</p>
	</div>

	<!-- ── Payout accounts ─────────────────────────────────────────────── -->
	<PayoutAccountsCard
		description="Nigerian bank accounts verified with Paystack. Payouts released to your Rondwell wallet are withdrawn to these accounts."
		emptyDescription="Link a Nigerian bank account so you can withdraw your vendor earnings from your Rondwell wallet."
	/>

	<!-- ── Settlement currency & gateway ───────────────────────────────── -->
	<section
		class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
	>
		<div class="mb-4 flex items-start gap-3">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10"
			>
				<Icon icon="mdi:cash-multiple" class="text-xl" />
			</div>
			<div class="min-w-0">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Settlement & Currency</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
					How money moves between organizers, buyers, you and Rondwell.
				</p>
			</div>
		</div>

		<dl class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div class="rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5">
				<dt class="text-[11px] font-semibold tracking-wider text-[#6B6878] uppercase">
					Settlement currency
				</dt>
				<dd class="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#17161E]">
					<Icon icon="mdi:currency-ngn" class="text-lg text-[#513BE2]" />
					Nigerian Naira (NGN)
				</dd>
				<p class="mt-1.5 text-[11px] leading-relaxed text-[#6B6878]">
					Bank payouts settle in NGN only. There is no currency preference to set.
				</p>
			</div>

			<div class="rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5">
				<dt class="text-[11px] font-semibold tracking-wider text-[#6B6878] uppercase">Payment gateway</dt>
				<dd class="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#17161E]">
					<Icon icon="mdi:shield-check-outline" class="text-lg text-emerald-600" />
					Paystack
				</dd>
				<p class="mt-1.5 text-[11px] leading-relaxed text-[#6B6878]">
					Buyers pay on Paystack's hosted checkout, so card details are never stored by Rondwell. Only
					your bank account name and number are kept here.
				</p>
			</div>

			<div class="rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5 sm:col-span-2">
				<dt class="text-[11px] font-semibold tracking-wider text-[#6B6878] uppercase">How you get paid</dt>
				<dd class="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#17161E]">
					<Icon icon="mdi:wallet-outline" class="text-lg text-[#513BE2]" />
					Rondwell wallet, then your bank
				</dd>
				<p class="mt-1.5 text-[11px] leading-relaxed text-[#6B6878]">
					When an organizer pays your invoice, the money is held in escrow and credited to your Rondwell
					wallet once the dispute window closes. You then withdraw it to one of the accounts above.
				</p>
			</div>
		</dl>

		<a
			href="/vendor/orders"
			class="mt-3 flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-gray-200/80 bg-white p-3.5 transition hover:border-[#513BE2]/30 hover:bg-[#513BE2]/[0.03]"
		>
			<span class="flex min-w-0 items-center gap-3">
				<span
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"
				>
					<Icon icon="mdi:receipt-text-outline" class="text-lg" />
				</span>
				<span class="min-w-0">
					<span class="block text-sm font-semibold text-[#17161E]">Orders</span>
					<span class="block truncate text-xs text-[#6B6878]">
						Marketplace orders placed with you and their status.
					</span>
				</span>
			</span>
			<Icon icon="mdi:chevron-right" class="shrink-0 text-xl text-gray-400" />
		</a>
	</section>

	<!-- ── Tax information (honest unavailable state) ──────────────────── -->
	<section
		class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
	>
		<div class="mb-4 flex items-start gap-3">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 sm:h-10 sm:w-10"
			>
				<Icon icon="mdi:file-document-outline" class="text-xl" />
			</div>
			<div class="min-w-0">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Tax Information</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Tax identification for your business.</p>
			</div>
		</div>

		<div
			class="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] px-4 py-8 text-center"
		>
			<Icon icon="mdi:clock-outline" class="mb-1.5 text-3xl text-gray-300" />
			<p class="text-sm font-medium text-[#17161E]">TIN management isn't available for vendors yet</p>
			<p class="mt-0.5 max-w-sm text-xs text-[#6B6878]">
				Rondwell has no vendor tax-ID endpoint today, so there is nothing here that could be saved. Your
				business description is edited on the Business Details tab.
			</p>
		</div>

		<p class="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#6B6878]">
			<Icon icon="mdi:information-outline" class="mt-px shrink-0 text-sm" />
			<span>Rondwell does not provide tax advice. Please consult a tax professional.</span>
		</p>
	</section>
</div>
