<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { toast } from '$lib/stores/toast.store';
	import { clickOutside } from '$lib/utils/constant';
	import { modal } from '$lib/actions/modal';
	import { portal } from '$lib/utils/portal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import Icon from '@iconify/svelte';
	import DatePickerModal from '../../../../../create-event/components/DatePickerModal.svelte';
	import TimeModal from '../../../../../create-event/components/TimeModal.svelte';
	import {
		listCoupons,
		createCoupon,
		deleteCoupon,
		activateCoupon,
		deactivateCoupon,
		type Coupon,
		type DiscountType,
		type CouponCurrency
	} from '$lib/services/coupon.services';
	import { getMyEvents } from '$lib/services/event.services';
	import { buildZonedInstant } from '$lib/utils/eventTime';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';

	$: collectionId = $page.params.id ?? '';

	// ── Payment methods ───────────────────────────────────────────────────
	// P2-13 — this block used to render three on/off switches, one per
	// processor. None of them were settings: `toggleOption` only mutated local
	// component state, nothing was ever persisted, and checkout is hardwired to
	// Paystack (`payment.services.ts` types `payment_gateway` as the literal
	// `'PAYSTACK'`). Flipping "Paystack" off therefore changed nothing, and the
	// two "Coming soon" switches advertised a choice that does not exist.
	//
	// There is no per-collection processor setting on the API, so the screen now
	// *reports* instead of pretending to configure: a read-only Paystack status
	// row, plus one de-emphasised "Not available yet" row that keeps the roadmap
	// signal without looking like a control. Wire a real setting here only once
	// the payment service accepts a processor preference.

	// ── Coupons ───────────────────────────────────────────────────────────
	let coupons: Coupon[] = [];
	let loadingCoupons = true;
	/** Set when the coupon list failed — never shown as "No coupons yet". */
	let couponsError = false;
	let events: Array<{ id: string; title: string }> = [];
	/** Set when the event list for the "specific event" picker failed. */
	let eventsError = false;

	let showCreate = false;
	let saving = false;
	let busyCode: string | null = null;

	// Create form
	let code = '';
	let discountType: DiscountType = 'PERCENTAGE';
	let discountValue: number | string = '';
	let currency: CouponCurrency = 'NGN';
	let scope: 'ALL' | 'EVENT' = 'ALL';
	let selectedEventId = '';
	let usageLimit: number | string = '';
	let maxUsesPerUser: number | string = '';

	// Date / time state (reusing the ticket-modal pickers)
	let startDateObj: Date = new Date();
	let startTime = '9:00 AM';
	let endDateObj: Date = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
	let endTime = '11:59 PM';

	// Custom dropdown / picker open state
	let typeOpen = false;
	let currencyOpen = false;
	let scopeOpen = false;
	let eventOpen = false;
	let startDateOpen = false;
	let startTimeOpen = false;
	let endDateOpen = false;
	let endTimeOpen = false;

	const typeLabels: Record<DiscountType, string> = {
		PERCENTAGE: 'Percentage',
		AMOUNT: 'Fixed amount'
	};
	const currencies: CouponCurrency[] = ['NGN', 'USD'];

	$: selectedEventTitle =
		events.find((e) => e.id === selectedEventId)?.title ?? 'Select an event';

	function resetForm() {
		code = '';
		discountType = 'PERCENTAGE';
		discountValue = '';
		currency = 'NGN';
		scope = 'ALL';
		selectedEventId = '';
		usageLimit = '';
		maxUsesPerUser = '';
		startDateObj = new Date();
		startTime = '9:00 AM';
		endDateObj = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
		endTime = '11:59 PM';
	}

	/**
	 * H-75 — the event's timezone is now USED, not just stored.
	 *
	 * `d.setHours(...)` sets the hour in the **browser's** zone, so a ticket
	 * sales window or a payment deadline was stored at whatever instant that
	 * wall-clock time happened to name where the organizer was sitting — not
	 * where the event is. An organizer in Lagos scheduling a New York event's
	 * sales cutoff for 5:00 PM stored 16:00 UTC; the intended instant is
	 * 22:00 UTC.
	 *
	 * The return type is unchanged (`Date`) so callers are unaffected.
	 */
	function buildDateTime(date: Date, timeStr: string): Date {
		return new Date(buildZonedInstant(date, timeStr, resolveEventTimeZone()));
	}

	/**
	 * The zone this form authors in. These two forms carry no zone picker of
	 * their own, so they inherit the event's when one is in scope and otherwise
	 * fall back to the browser — which is the pre-existing behaviour, and
	 * correct for an organizer editing their own event on their own clock.
	 */
	function resolveEventTimeZone(): string {
		// This form carries no event zone of its own — it schedules a
		// collection-level payment deadline — so it authors in the operator's
		// own zone. Routed through the same helper so the instant is built by
		// one code path rather than by `setHours`.
		const explicit = '';
		if (explicit) return String(explicit);
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
		} catch {
			return 'UTC';
		}
	}

	function formatDate(date: Date): string {
		return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	}

	async function loadCoupons() {
		if (!collectionId) return;
		loadingCoupons = true;
		couponsError = false;
		try {
			const res = await listCoupons({ collectionId, limit: 100 });
			coupons = res.items ?? [];
		} catch (e: any) {
			reportNonFatal('collection-settings:coupons', e, { collectionId });
			coupons = [];
			couponsError = true;
		} finally {
			loadingCoupons = false;
		}
	}

	async function loadEvents() {
		try {
			const all = await getMyEvents();
			events = (all ?? [])
				.filter((e: any) => String(e.collectionId ?? '') === String(collectionId))
				.map((e: any) => ({ id: e._id ?? e.id, title: e.title ?? 'Untitled event' }));
			// Cleared on success only, so a retry doesn't flash "No events".
			eventsError = false;
		} catch (e) {
			reportNonFatal('collection-settings:coupon-events', e, { collectionId });
			events = [];
			eventsError = true;
		}
	}

	function closeCreate() {
		if (saving) return;
		showCreate = false;
	}

	/** Escape collapses an open picker inside the coupon dialog first. */
	function handleCreateEscape() {
		const pickers = [typeOpen, currencyOpen, scopeOpen, eventOpen, startDateOpen, startTimeOpen, endDateOpen, endTimeOpen];
		if (pickers.some(Boolean)) {
			typeOpen = false;
			currencyOpen = false;
			scopeOpen = false;
			eventOpen = false;
			startDateOpen = false;
			startTimeOpen = false;
			endDateOpen = false;
			endTimeOpen = false;
			return;
		}
		closeCreate();
	}

	onMount(() => {
		loadCoupons();
		loadEvents();
	});

	function fmtDiscount(c: Coupon): string {
		if (c.discountType === 'PERCENTAGE') return `${c.discountValue}% off`;
		return `${c.currency} ${(c.discountValue / 100).toLocaleString()} off`;
	}

	function fmtScope(c: Coupon): string {
		if (c.eventId) {
			const ev = events.find((e) => e.id === c.eventId);
			return ev ? `Event: ${ev.title}` : 'Specific event';
		}
		if (c.collectionId) return 'All events in collection';
		return 'All events (global)';
	}

	function validateForm(): string | null {
		if (!code.trim()) return 'Enter a coupon code.';
		const val = Number(discountValue);
		if (!val || val <= 0) return 'Enter a discount value greater than 0.';
		if (discountType === 'PERCENTAGE' && val > 100) return 'Percentage cannot exceed 100.';
		const startDt = buildDateTime(startDateObj, startTime);
		const endDt = buildDateTime(endDateObj, endTime);
		if (startDt >= endDt) return 'Start must be before end.';
		if (scope === 'EVENT' && !selectedEventId) return 'Pick an event for this coupon.';
		return null;
	}

	async function handleCreate() {
		const err = validateForm();
		if (err) {
			toast.error(err);
			return;
		}
		saving = true;
		try {
			const val = Number(discountValue);
			await createCoupon({
				code: code.trim().toUpperCase(),
				discountType,
				/**
				 * L-02 — the browser no longer does the major→minor conversion.
				 *
				 * It was `Math.round(val * 100)`, which is correct only for
				 * currencies with two minor-unit digits. Every currency the
				 * platform handles today is, so the two sides agreed by
				 * coincidence rather than by contract — and JPY (zero minor
				 * units) would have made every discount a hundred times too
				 * large.
				 *
				 * `discountValueMajor` is sent alongside a declared currency and
				 * converted by the payment service, which owns the currency
				 * table. `discountValue` is still sent for PERCENTAGE, which is
				 * unitless.
				 */
				discountValue: discountType === 'AMOUNT' ? undefined : val,
				discountValueMajor: discountType === 'AMOUNT' ? val : undefined,
				currency,
				startDate: buildDateTime(startDateObj, startTime).toISOString(),
				endDate: buildDateTime(endDateObj, endTime).toISOString(),
				collectionId: scope === 'ALL' ? collectionId : null,
				eventId: scope === 'EVENT' ? selectedEventId : null,
				usageLimit: usageLimit ? Number(usageLimit) : null,
				maxUsesPerUser: maxUsesPerUser ? Number(maxUsesPerUser) : null,
				isActive: true
			});
			toast.success('Coupon created');
			showCreate = false;
			resetForm();
			await loadCoupons();
		} catch (e: any) {
			toast.error(e?.message ?? 'Failed to create coupon');
		} finally {
			saving = false;
		}
	}

	async function toggleActive(c: Coupon) {
		busyCode = c.code;
		try {
			if (c.isActive) await deactivateCoupon(c.id, c.code);
			else await activateCoupon(c.code);
			await loadCoupons();
		} catch (e: any) {
			toast.error(e?.message ?? 'Failed to update coupon');
		} finally {
			busyCode = null;
		}
	}

	// ── Delete confirmation ───────────────────────────────────────────────
	// One dialog for the whole list, driven by `deleteTarget` — never one
	// <ConfirmModal> per row.
	let deleteTarget: Coupon | null = null;
	let deleting = false;

	/**
	 * Delete is a *soft* delete server-side (`CouponService.deleteCoupon`): the
	 * row is flagged `isDeleted`, deactivated, and its `code` is suffixed so the
	 * unique index frees the code up again. The append-only `CouponUsage` rows
	 * are deliberately left alone, so orders that already redeemed the code keep
	 * their discount — nothing is re-priced or refunded. The copy below says
	 * exactly that instead of the old "This cannot be undone."
	 */
	$: deleteMessage = deleteTarget
		? `“${deleteTarget.code}” stops working immediately — no one can apply it at checkout again.`
		: '';
	$: deleteDetail = deleteTarget
		? `${
				deleteTarget.timesUsed > 0
					? `The ${deleteTarget.timesUsed} order${deleteTarget.timesUsed === 1 ? '' : 's'} that already used it keep their discount — nothing is re-priced or refunded. `
					: 'No one has used it yet. '
			}The code itself is freed up, so you can create a new coupon with the same code later.`
		: '';

	function requestDelete(c: Coupon) {
		deleteTarget = c;
	}

	function cancelDelete() {
		if (deleting) return;
		deleteTarget = null;
	}

	async function confirmDelete() {
		const target = deleteTarget;
		if (!target || deleting) return;
		deleting = true;
		busyCode = target.code;
		try {
			await deleteCoupon(target.id);
			deleteTarget = null;
			toast.success(`Coupon ${target.code} deleted`);
			await loadCoupons();
		} catch (e: any) {
			deleteTarget = null;
			toast.error(e?.message ?? 'Failed to delete coupon');
		} finally {
			deleting = false;
			busyCode = null;
		}
	}
</script>

<div class="mb-6 overflow-x-hidden">
	<!-- Payment Method — status, not a setting (see the note in <script>) -->
	<div class="mb-8 mt-4">
		<h2 class="text-lg font-semibold">Payment Method</h2>
		<p class="mb-4 text-sm text-[#84857A]">
			How attendees pay for tickets across events in this collection.
		</p>
		<div class="flex flex-col gap-3">
			<div class="flex items-center justify-between gap-3 rounded-md border border-gray-200 bg-white p-3">
				<div class="flex min-w-0 items-center gap-2.5">
					<img src="/paystack.svg" alt="" aria-hidden="true" class="h-6 w-6 flex-shrink-0" />
					<div class="flex min-w-0 flex-col">
						<span class="text-sm font-medium">Paystack</span>
						<span class="text-xs text-[#84857A]">Cards, bank transfer and USSD · NGN and USD</span>
					</div>
				</div>
				<span
					class="flex-shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-green-700"
				>
					Active
				</span>
			</div>

			<div class="rounded-md border border-dashed border-gray-200 bg-[#FAFAFA] p-3">
				<p class="text-[11px] font-medium uppercase tracking-wide text-gray-400">
					Not available yet
				</p>
				<div class="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-2">
					<span class="flex items-center gap-1.5 text-sm text-gray-500">
						<img
							src="/Logo_Flutterwave Logo.svg"
							alt=""
							aria-hidden="true"
							class="h-5 w-5 opacity-50 grayscale"
						/>
						Flutterwave
					</span>
					<span class="flex items-center gap-1.5 text-sm text-gray-500">
						<img src="/Stripe.svg" alt="" aria-hidden="true" class="h-5 w-5 opacity-50 grayscale" />
						Stripe
					</span>
				</div>
				<p class="mt-2 text-xs text-gray-400">
					Paystack is the only processor Rondwell supports today, so there is nothing to switch
					here. These two will appear on this screen as real options once they are live.
				</p>
			</div>
		</div>
	</div>

	<!-- Coupons -->
	<div class="rounded-md bg-white p-4">
		<div class="flex items-center justify-between">
			<div class="flex flex-col">
				<span class="text-base font-semibold">Coupons</span>
				<span class="text-sm text-[#84857A]">
					Create discount codes that apply to all events in this calendar or to a specific event.
				</span>
			</div>
			<button
				type="button"
				class="flex min-h-[44px] flex-shrink-0 items-center gap-1 rounded-md bg-gray-800 px-3 py-2 text-sm text-white"
				on:click={() => {
					resetForm();
					showCreate = true;
				}}
			>
				<Icon icon="mdi:plus" class="text-base" />
				New coupon
			</button>
		</div>

		<div class="mt-5">
			{#if loadingCoupons}
				<p class="py-8 text-center text-sm text-gray-400">Loading coupons…</p>
			{:else if couponsError}
				<InlineRetry message="Couldn't load this collection's coupons." onRetry={loadCoupons} />
			{:else if coupons.length === 0}
				<div class="flex flex-col items-center gap-1 py-10 text-center">
					<span class="font-medium">No coupons yet</span>
					<span class="text-sm text-gray-400">Create your first discount code to get started.</span>
				</div>
			{:else}
				<div class="flex flex-col divide-y divide-gray-100">
					{#each coupons as c (c.id)}
						<div class="flex flex-wrap items-center justify-between gap-3 py-3">
							<div class="flex flex-col">
								<div class="flex items-center gap-2">
									<span class="font-mono text-sm font-semibold">{c.code}</span>
									<span
										class="rounded-full px-2 py-0.5 text-xs"
										class:bg-green-100={c.isActive}
										class:text-green-700={c.isActive}
										class:bg-gray-100={!c.isActive}
										class:text-gray-500={!c.isActive}
									>
										{c.isActive ? 'Active' : 'Inactive'}
									</span>
								</div>
								<span class="text-xs text-gray-500">
									{fmtDiscount(c)} · {fmtScope(c)} ·
									Used {c.timesUsed}{c.usageLimit ? `/${c.usageLimit}` : ''}
								</span>
							</div>
							<div class="flex items-center gap-2">
								<button
									type="button"
									class="min-h-[44px] rounded-md border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50 disabled:opacity-50 sm:min-h-0"
									disabled={busyCode === c.code}
									aria-label="{c.isActive ? 'Deactivate' : 'Activate'} coupon {c.code}"
									on:click={() => toggleActive(c)}
								>
									{c.isActive ? 'Deactivate' : 'Activate'}
								</button>
								<button
									type="button"
									class="min-h-[44px] rounded-md border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50 sm:min-h-0"
									disabled={busyCode === c.code}
									aria-label="Delete coupon {c.code}"
									on:click={() => requestDelete(c)}
								>
									Delete
								</button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>

<!-- Create coupon modal -->
{#if showCreate}
	<div
		use:portal
		use:modal={{
			onClose: handleCreateEscape,
			closeOnEscape: !saving,
			disabled: saving,
			initialFocus: '[data-autofocus]'
		}}
		class="fixed inset-0 z-[900] flex items-center justify-center px-3"
		role="dialog"
		aria-modal="true"
		aria-labelledby="new-coupon-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close dialog"
			disabled={saving}
			on:click={closeCreate}
		></button>

		<div
			class="relative z-10 flex h-full max-h-[85vh] w-full max-w-lg flex-col rounded-lg bg-white shadow-lg"
		>
			<!-- Header -->
			<div class="flex items-center justify-between border-b border-gray-200 px-5 py-3">
				<div class="flex items-center gap-3">
					<div class="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EFF0F0]">
						<Icon icon="mdi:ticket-percent-outline" class="text-xl text-[#737577]" />
					</div>
					<div>
						<h2 id="new-coupon-title" class="font-semibold text-gray-800">New coupon</h2>
						<p class="text-xs text-[#A5A6A6]">Create a discount code for this collection</p>
					</div>
				</div>
				<button
					type="button"
					class="flex h-8 w-8 items-center justify-center rounded-full bg-[#EBECED] text-gray-700 disabled:opacity-50"
					aria-label="Close"
					disabled={saving}
					on:click={closeCreate}
				>
					<Icon icon="mdi:close" class="text-lg" />
				</button>
			</div>

			<!-- Body -->
			<div class="custom-scrollbar flex-1 overflow-y-auto px-5 py-4">
				<!-- Code -->
				<div class="mb-4">
					<label for="coupon-code" class="mb-1.5 block text-xs font-medium text-[#666769]">Coupon Code</label>
					<input
						id="coupon-code"
						data-autofocus
						bind:value={code}
						placeholder="e.g. EARLYBIRD20"
						class="w-full rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-sm uppercase text-gray-700 placeholder-gray-400 focus:border-gray-400 focus:outline-none"
					/>
				</div>

				<!-- Type + value -->
				<div class="mb-4 flex gap-3">
					<div class="w-1/2">
						<p id="coupon-type-label" class="mb-1.5 block text-xs font-medium text-[#666769]">Type</p>
						<div class="relative" use:clickOutside={() => (typeOpen = false)}>
							<button
								id="coupon-type"
								type="button"
								aria-haspopup="true"
								aria-expanded={typeOpen}
								aria-labelledby="coupon-type-label coupon-type"
								class="flex w-full items-center justify-between rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-left text-sm text-gray-700"
								on:click={() => (typeOpen = !typeOpen)}
							>
								{typeLabels[discountType]}
								<Icon icon="mdi:chevron-down" class="text-base text-gray-400" />
							</button>
							{#if typeOpen}
								<div class="absolute z-30 mt-1 w-full overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg">
									{#each Object.entries(typeLabels) as [val, label]}
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 {discountType === val ? 'bg-gray-100 font-medium' : ''}"
											on:click={() => { discountType = val as DiscountType; typeOpen = false; }}
										>
											{label}
										</button>
									{/each}
								</div>
							{/if}
						</div>
					</div>
					<div class="w-1/2">
						<label for="coupon-value" class="mb-1.5 block text-xs font-medium text-[#666769]">
							{discountType === 'PERCENTAGE' ? 'Percent (%)' : 'Amount'}
						</label>
						<input
							id="coupon-value"
							type="number"
							min="0"
							bind:value={discountValue}
							placeholder={discountType === 'PERCENTAGE' ? 'e.g. 20' : 'e.g. 1000'}
							class="w-full rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
				</div>

				<!-- Currency -->
				<div class="mb-4">
					<p id="coupon-currency-label" class="mb-1.5 block text-xs font-medium text-[#666769]">Currency</p>
					<div class="relative" use:clickOutside={() => (currencyOpen = false)}>
						<button
							id="coupon-currency"
							type="button"
							aria-haspopup="true"
							aria-expanded={currencyOpen}
							aria-labelledby="coupon-currency-label coupon-currency"
							class="flex w-full items-center justify-between rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-left text-sm text-gray-700"
							on:click={() => (currencyOpen = !currencyOpen)}
						>
							{currency}
							<Icon icon="mdi:chevron-down" class="text-base text-gray-400" />
						</button>
						{#if currencyOpen}
							<div class="absolute z-30 mt-1 w-full overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg">
								{#each currencies as cur}
									<button
										type="button"
										class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 {currency === cur ? 'bg-gray-100 font-medium' : ''}"
										on:click={() => { currency = cur; currencyOpen = false; }}
									>
										{cur}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				</div>

				<!-- Applies to -->
				<div class="mb-4">
					<p id="coupon-scope-label" class="mb-1.5 block text-xs font-medium text-[#666769]">Applies to</p>
					<div class="relative" use:clickOutside={() => (scopeOpen = false)}>
						<button
							id="coupon-scope"
							type="button"
							aria-haspopup="true"
							aria-expanded={scopeOpen}
							aria-labelledby="coupon-scope-label coupon-scope"
							class="flex w-full items-center justify-between rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-left text-sm text-gray-700"
							on:click={() => (scopeOpen = !scopeOpen)}
						>
							{scope === 'ALL' ? 'All events in this collection' : 'A specific event'}
							<Icon icon="mdi:chevron-down" class="text-base text-gray-400" />
						</button>
						{#if scopeOpen}
							<div class="absolute z-30 mt-1 w-full overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg">
								<button
									type="button"
									class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 {scope === 'ALL' ? 'bg-gray-100 font-medium' : ''}"
									on:click={() => { scope = 'ALL'; scopeOpen = false; }}
								>
									All events in this collection
								</button>
								<button
									type="button"
									class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 {scope === 'EVENT' ? 'bg-gray-100 font-medium' : ''}"
									on:click={() => { scope = 'EVENT'; scopeOpen = false; }}
								>
									A specific event
								</button>
							</div>
						{/if}
					</div>

					{#if scope === 'EVENT'}
						<div class="relative mt-2" use:clickOutside={() => (eventOpen = false)}>
							<button
								type="button"
								aria-label="Event: {selectedEventTitle}"
								aria-haspopup="true"
								aria-expanded={eventOpen}
								class="flex w-full items-center justify-between rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-left text-sm text-gray-700"
								on:click={() => (eventOpen = !eventOpen)}
							>
								<span class="truncate">{selectedEventTitle}</span>
								<Icon icon="mdi:chevron-down" class="text-base text-gray-400" />
							</button>
							{#if eventOpen}
								<div class="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg">
									{#if eventsError}
										<div class="px-3 py-2">
											<InlineRetry compact message="Couldn't load this collection's events." onRetry={loadEvents} />
										</div>
									{:else if events.length === 0}
										<p class="px-3 py-2 text-sm text-gray-400">No events in this collection.</p>
									{:else}
										{#each events as ev (ev.id)}
											<button
												type="button"
												class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 {selectedEventId === ev.id ? 'bg-gray-100 font-medium' : ''}"
												on:click={() => { selectedEventId = ev.id; eventOpen = false; }}
											>
												{ev.title}
											</button>
										{/each}
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</div>

				<!-- Starts -->
				<div class="mb-4">
					<p id="coupon-starts-label" class="mb-1.5 block text-xs font-medium text-[#666769]">Starts</p>
					<div class="flex gap-2" role="group" aria-labelledby="coupon-starts-label">
						<div class="relative flex-1" use:clickOutside={() => (startDateOpen = false)}>
							<button
								type="button"
								aria-label="Start date: {formatDate(startDateObj)}"
								aria-expanded={startDateOpen}
								class="w-full rounded-md border border-gray-200 bg-[#F4F4F4] px-3 py-2.5 text-left text-sm font-medium text-gray-700"
								on:click={() => (startDateOpen = !startDateOpen)}
							>
								{formatDate(startDateObj)}
							</button>
							<DatePickerModal open={startDateOpen} bind:selectedDate={startDateObj} minDate={new Date()} />
						</div>
						<div class="relative w-[130px]" use:clickOutside={() => (startTimeOpen = false)}>
							<button
								type="button"
								aria-label="Start time: {startTime}"
								aria-expanded={startTimeOpen}
								class="w-full rounded-md border border-gray-200 bg-[#F4F4F4] px-3 py-2.5 text-left text-sm font-medium text-gray-700"
								on:click={() => (startTimeOpen = !startTimeOpen)}
							>
								{startTime}
							</button>
							<TimeModal open={startTimeOpen} bind:selectedTime={startTime} />
						</div>
					</div>
				</div>

				<!-- Ends -->
				<div class="mb-4">
					<p id="coupon-ends-label" class="mb-1.5 block text-xs font-medium text-[#666769]">Ends</p>
					<div class="flex gap-2" role="group" aria-labelledby="coupon-ends-label">
						<div class="relative flex-1" use:clickOutside={() => (endDateOpen = false)}>
							<button
								type="button"
								aria-label="End date: {formatDate(endDateObj)}"
								aria-expanded={endDateOpen}
								class="w-full rounded-md border border-gray-200 bg-[#F4F4F4] px-3 py-2.5 text-left text-sm font-medium text-gray-700"
								on:click={() => (endDateOpen = !endDateOpen)}
							>
								{formatDate(endDateObj)}
							</button>
							<DatePickerModal open={endDateOpen} bind:selectedDate={endDateObj} startDate={startDateObj} minDate={startDateObj} />
						</div>
						<div class="relative w-[130px]" use:clickOutside={() => (endTimeOpen = false)}>
							<button
								type="button"
								aria-label="End time: {endTime}"
								aria-expanded={endTimeOpen}
								class="w-full rounded-md border border-gray-200 bg-[#F4F4F4] px-3 py-2.5 text-left text-sm font-medium text-gray-700"
								on:click={() => (endTimeOpen = !endTimeOpen)}
							>
								{endTime}
							</button>
							<TimeModal open={endTimeOpen} bind:selectedTime={endTime} referenceTime={startTime} />
						</div>
					</div>
				</div>

				<!-- Usage limits -->
				<div class="mb-2 flex gap-3">
					<div class="w-1/2">
						<label for="coupon-usage-limit" class="mb-1.5 block text-xs font-medium text-[#666769]">Total uses (optional)</label>
						<input
							id="coupon-usage-limit"
							type="number"
							min="1"
							bind:value={usageLimit}
							placeholder="Unlimited"
							class="w-full rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
					<div class="w-1/2">
						<label for="coupon-max-per-user" class="mb-1.5 block text-xs font-medium text-[#666769]">Per user (optional)</label>
						<input
							id="coupon-max-per-user"
							type="number"
							min="1"
							bind:value={maxUsesPerUser}
							placeholder="Unlimited"
							class="w-full rounded-md border border-gray-200 bg-[#F8F8F9] px-3 py-2.5 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
				</div>
			</div>

			<!-- Footer -->
			<div class="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-3">
				<button
					type="button"
					class="min-h-[44px] rounded-md border bg-gray-100 px-4 py-2 text-sm text-[#626365] disabled:opacity-50"
					disabled={saving}
					on:click={closeCreate}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[44px] items-center gap-2 rounded-md px-6 py-2 text-sm font-medium text-white {saving ? 'cursor-not-allowed bg-[#969798]' : 'bg-gray-800'}"
					disabled={saving}
					on:click={handleCreate}
				>
					{#if saving}
						<Icon icon="mdi:loading" class="animate-spin text-base" />
						Creating…
					{:else}
						Create coupon
					{/if}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Single delete dialog for the whole coupon list -->
<ConfirmModal
	open={deleteTarget !== null}
	title={deleteTarget ? `Delete coupon ${deleteTarget.code}?` : 'Delete coupon?'}
	message={deleteMessage}
	detail={deleteDetail}
	confirmLabel="Delete coupon"
	danger
	busy={deleting}
	onConfirm={confirmDelete}
	onCancel={cancelDelete}
/>
