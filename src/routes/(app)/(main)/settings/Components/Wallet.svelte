<!--
	Wallet.svelte — settings → wallet panel.

	FE-P1-05 invariant: the withdrawable amount is sourced from the canonical
	wallet balance returned by `/api/v1/payment/wallet/balance` — never from
	the `/earnings-summary` aggregation. The earnings table is display-only.
	A user with NGN 0 in their wallet but past sales must NOT be able to
	authorise a withdrawal — the backend rejects it (P1-05) and the UI reflects
	that by disabling the Withdraw button when `withdrawableByCurrency === 0`.

	FE-P1-06: withdrawal status is now a state machine — PROCESSING / COMPLETED
	/ FAILED / REVERSED. The transactions table renders coloured badges + a
	tooltip explaining each state.

	FE-P1-07/08: the withdraw modal collects BOTH `userPin` AND `otp`. The
	backend's `verify-otp` endpoint requires both — sending one without the
	other returns a structured 400 (`PIN_REQUIRED`) or 423 (`PIN_LOCKED`).
	Errors are mapped to specific copy via `$lib/utils/withdrawalErrors`.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { fade, scale } from 'svelte/transition';
	import { portal } from '$lib/utils/portal';
	import {
		getBankAccounts,
		getEarningsSummary,
		getMyWalletTransactions,
		getUserTransactions,
		getWalletPinStatus,
		createWalletPin,
		requestPinResetOtp,
		resetWalletPin,
		getWalletBalance,
		requestWithdrawalOtp,
		verifyWithdrawalOtp,
	} from '$lib/services/wallet.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { kycStore, loadKyc } from '$lib/stores/kyc.store';
	import { clickOutside } from '$lib/utils/constant';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { formatMoney, koboToMajor } from '$lib/utils/money';
	import { openReceipt } from '$lib/utils/receipt';
	import { COMMON_TIMEZONES, getBrowserTz } from '$lib/utils/tz';
	import { mapWithdrawalError, type MappedWithdrawalError } from '$lib/utils/withdrawalErrors';
	// FE-P5-03 (NEW-11.1) — rolling payout reserve explainer + release schedule.
	import PayoutReservePanel from '$lib/components/PayoutReservePanel.svelte';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	// P1-16: per-currency balances. Each entry is integer kobo/cents in its
	// own currency — never aggregated for commerce, only for display.
	type CurrencyKey = 'NGN' | 'USD' | 'ETH';
	const CURRENCIES: CurrencyKey[] = ['NGN', 'USD', 'ETH'];
	let balancesByCurrency: Record<CurrencyKey, number> = { NGN: 0, USD: 0, ETH: 0 };
	let reservedByCurrency: Record<CurrencyKey, number> = { NGN: 0, USD: 0, ETH: 0 };
	let disputedReserveByCurrency: Record<CurrencyKey, number> = { NGN: 0, USD: 0, ETH: 0 };
	// FE-P5-03 (NEW-11.1) — rolling payout reserve held from settled ticket sales.
	let payoutReserveByCurrency: Record<CurrencyKey, number> = { NGN: 0, USD: 0, ETH: 0 };
	let withdrawableByCurrency: Record<CurrencyKey, number> = { NGN: 0, USD: 0, ETH: 0 };
	let activeCurrency: CurrencyKey = 'NGN';
	let showAggregateView = false;
	let aggregateDisplayCurrency: CurrencyKey = 'NGN';
	let loadingBalance = true;
	// A failed balance read must not render as ₦0 — that reads as "you have no money".
	let balanceError = false;
	let showBalanceBreakdown: Record<CurrencyKey, boolean> = { NGN: false, USD: false, ETH: false };

	// Bank accounts (needed for withdrawal modal bank selector)
	let bankAccounts: { id: string; bankName: string; accountNumber: string; accountName: string }[] = [];

	// Withdrawal modal — FE-P1-07/08: PIN + OTP required.
	let showWithdrawModal = false;
	let selectedBankId = '';
	let withdrawAmount = '';
	let withdrawPin = '';
	let withdrawOtp = '';
	let otpSent = false;
	let sendingOtp = false;
	let withdrawing = false;
	let mappedError: MappedWithdrawalError | null = null;
	let withdrawSuccess = '';

	// PIN setup state — the withdraw modal must know whether the user has a PIN
	// so it shows "Set PIN" (create) rather than "Enter PIN".
	let hasPin: boolean | null = null; // null = still checking
	let checkingPin = false;
	let newPin = '';
	let confirmPin = '';
	let settingPin = false;
	let pinSetupError = '';

	// Forgot / reset PIN state (OTP-verified).
	let pinResetMode = false;
	let resetOtpSent = false;
	let sendingResetOtp = false;
	let resetOtp = '';
	let resetNewPin = '';
	let resetConfirmPin = '';
	let resettingPin = false;
	let pinResetError = '';
	let pinResetSuccess = '';

	// Earnings table
	let showDateFilter = false;
	let dateFilter = 'All Time';
	const dateOptions = ['All Time', 'This Week', 'This Month', 'This Year'];
	let eventEarnings: any[] = [];
	let loadingEarnings = true;
	let earningsError = false;

	// FE-P1-06: withdrawal transactions with status state machine.
	let withdrawalRows: any[] = [];
	let loadingWithdrawals = true;

	// FE-P3-07 (NEW-9.3) — IANA timezone for ledger / earnings calls.
	let timezone = getBrowserTz();
	let showTzDropdown = false;

	// FE-P3-12 (NEW-2.1 / FA-9.3) — cursor-paginated wallet transactions.
	let walletTxRows: any[] = [];
	let walletTxCursor: string | null = null;
	let walletTxHasMore = false;
	let loadingWalletTx = true;
	let loadingMoreTx = false;
	let txCurrencyFilter: string | '' = '';
	let useUnifiedFeed = true;
	// FE-P4-04 — error message when fetching a presigned receipt URL fails.
	let receiptError = '';
	// FE-P4-01 (P4-01) — Wallet may be frozen by a recon job. The backend
	// surfaces `frozen: true` (and optional `frozenReason`) on the balance
	// payload. We render a neutral banner so the user has a path to support
	// without leaking ops-internal language.
	let walletFrozen = false;
	let walletFrozenReason: string | null = null;

	onMount(async () => {
		await Promise.all([loadWalletBalance(), loadBankAccounts(), loadEarnings(), loadWithdrawals(), loadKyc(), loadWalletTransactions()]);
	});

	async function loadWalletBalance() {
		loadingBalance = true;
		balanceError = false;
		try {
			const wallet = await getWalletBalance();
			// Backend stores all balances in integer minor units (kobo / cents).
			// Read each currency bucket independently — never coerce to NGN.
			const balance = wallet?.balance ?? {};
			const reserved = wallet?.reservedBalance ?? {};
			// P4-05: disputedReserve is the slice held back during open disputes.
			// Until the backend ships it, this is 0 across the board — we keep
			// the read defensive so future rollouts pick it up automatically.
			const disputed = wallet?.disputedReserve ?? wallet?.disputedBalance ?? {};
			balancesByCurrency = {
				NGN: Number(balance.NGN ?? 0),
				USD: Number(balance.USD ?? 0),
				ETH: Number(balance.ETH ?? 0),
			};
			reservedByCurrency = {
				NGN: Number(reserved.NGN ?? 0),
				USD: Number(reserved.USD ?? 0),
				ETH: Number(reserved.ETH ?? 0),
			};
			disputedReserveByCurrency = {
				NGN: Number(disputed.NGN ?? 0),
				USD: Number(disputed.USD ?? 0),
				ETH: Number(disputed.ETH ?? 0),
			};
			// FE-P5-03 (NEW-11.1) — the rolling payout reserve is a FOURTH bucket.
			// Leaving it out of the withdrawable math here would show a figure the
			// backend will refuse at the last step of a withdrawal, which is the
			// worst way for an organizer to discover the reserve exists.
			const payoutHeld = wallet?.payoutReserve ?? {};
			payoutReserveByCurrency = {
				NGN: Number(payoutHeld.NGN ?? 0),
				USD: Number(payoutHeld.USD ?? 0),
				ETH: Number(payoutHeld.ETH ?? 0),
			};
			// FE-P4-01 — pick up the frozen flag from the wallet payload.
			walletFrozen = Boolean(wallet?.frozen);
			walletFrozenReason = wallet?.frozenReason ?? null;
			// FE-P1-04: prefer a backend-supplied `availableBalance` envelope
			// (P3-12) when present; fall back to balance − reserved − disputed
			// so the UI never promises more than the wallet controller will
			// allow. P1-05 keeps the canonical source of truth on the server.
			const available = wallet?.availableBalance ?? null;
			if (available && typeof available === 'object') {
				withdrawableByCurrency = {
					NGN: Math.max(0, Number(available.NGN ?? 0)),
					USD: Math.max(0, Number(available.USD ?? 0)),
					ETH: Math.max(0, Number(available.ETH ?? 0)),
				};
			} else {
				withdrawableByCurrency = {
					NGN: Math.max(0, balancesByCurrency.NGN - reservedByCurrency.NGN - disputedReserveByCurrency.NGN - payoutReserveByCurrency.NGN),
					USD: Math.max(0, balancesByCurrency.USD - reservedByCurrency.USD - disputedReserveByCurrency.USD - payoutReserveByCurrency.USD),
					ETH: Math.max(0, balancesByCurrency.ETH - reservedByCurrency.ETH - disputedReserveByCurrency.ETH - payoutReserveByCurrency.ETH),
				};
			}
			// Pick the first non-zero currency as active so users don't land
			// on a currency that doesn't apply to them.
			const firstNonZero = CURRENCIES.find((c) => balancesByCurrency[c] > 0);
			if (firstNonZero) activeCurrency = firstNonZero;
		} catch (e: any) {
			balanceError = true;
			reportNonFatal('settings-wallet:balance', e);
		} finally {
			loadingBalance = false;
		}
	}

	async function loadBankAccounts() {
		try {
			const result: any = await getBankAccounts();
			const items = Array.isArray(result) ? result : result?.items ?? result?.data?.items ?? result?.data ?? [];
			bankAccounts = items.map((b: any) => ({
				id: b.id ?? b._id, bankName: b.bankName, accountNumber: b.accountNumber, accountName: b.accountName
			}));
			if (bankAccounts.length > 0 && !selectedBankId) selectedBankId = bankAccounts[0].id;
		} catch (e: any) {
			console.error('Failed to load bank accounts:', e);
		}
	}

	async function loadEarnings() {
		loadingEarnings = true;
		earningsError = false;
		try {
			const result = await getEarningsSummary({ tz: timezone });
			const items = Array.isArray(result) ? result : [];
			const { getEventById } = await import('$lib/services/event.services');
			for (const item of items) {
				if (!item.name && item.eventId) {
					try {
						const event = await getEventById(item.eventId);
						item.name = event?.title ?? '';
					} catch (err) {
						// The row keeps its amount and falls back to the generic "Event" label.
						reportNonFatal('settings-wallet:earnings-event-name', err, { eventId: item.eventId });
					}
				}
			}
			eventEarnings = items;
		} catch (e: any) {
			// Shown instead of "No earnings yet", which would be untrue.
			earningsError = true;
			reportNonFatal('settings-wallet:earnings', e);
		} finally {
			loadingEarnings = false;
		}
	}

	async function loadWithdrawals() {
		loadingWithdrawals = true;
		try {
			// FE-P1-06: pull recent withdrawal transactions so the user sees
			// PROCESSING / COMPLETED / FAILED / REVERSED state machine.
			const result = await getUserTransactions({ type: 'WITHDRAWAL', limit: 10, tz: timezone });
			const items = result?.data?.items ?? result?.data ?? result?.items ?? [];
			withdrawalRows = Array.isArray(items) ? items : [];
		} catch (e: any) {
			console.warn('Failed to load withdrawals:', e?.message);
			withdrawalRows = [];
		} finally {
			loadingWithdrawals = false;
		}
	}

	/**
	 * FE-P3-12 (NEW-2.1 / FA-9.3) — cursor-paginated, ledger-backed wallet
	 * transactions. Falls back to the legacy skip/limit feed when the new
	 * endpoint isn't available in production.
	 */
	async function loadWalletTransactions(cursor: string | null = null) {
		if (cursor) loadingMoreTx = true;
		else loadingWalletTx = true;
		try {
			const page = await getMyWalletTransactions({
				cursor,
				limit: 20,
				currency: txCurrencyFilter || undefined,
				tz: timezone,
			});
			if (cursor) walletTxRows = [...walletTxRows, ...page.items];
			else walletTxRows = page.items;
			walletTxCursor = page.nextCursor;
			walletTxHasMore = page.hasMore;
			useUnifiedFeed = true;
		} catch (e: any) {
			// Endpoint not yet available — degrade gracefully so the page
			// continues to function with the legacy feed.
			console.warn('[wallet] unified transactions endpoint unavailable:', e?.message);
			useUnifiedFeed = false;
		} finally {
			loadingWalletTx = false;
			loadingMoreTx = false;
		}
	}

	async function changeTimezone(tz: string) {
		timezone = tz;
		showTzDropdown = false;
		await Promise.all([loadEarnings(), loadWithdrawals(), loadWalletTransactions()]);
	}

	async function setTxCurrency(ccy: string | '') {
		txCurrencyFilter = ccy;
		await loadWalletTransactions();
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}
	function formatTime(dateStr: string): string {
		return new Date(dateStr).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
	}
	function getStatusStyle(status: string): string {
		if (status === 'COMPLETED') return 'bg-green-100 text-green-700';
		if (status === 'PENDING') return 'bg-yellow-100 text-yellow-700';
		if (status === 'PARTIAL') return 'bg-blue-100 text-blue-700';
		if (status === 'FAILED') return 'bg-red-100 text-red-700';
		return 'bg-gray-100 text-gray-700';
	}

	// FE-P1-06: per-status badge style for the withdrawals table.
	function getWithdrawalStatusStyle(status: string): { bg: string; tooltip: string; label: string } {
		const s = (status || '').toUpperCase();
		if (s === 'PROCESSING')
			return {
				bg: 'bg-yellow-100 text-yellow-700',
				label: 'Processing',
				tooltip:
					'Bank transfer in progress. Funds typically settle within minutes; the platform watchdog will reconcile if the bank is slow.',
			};
		if (s === 'COMPLETED')
			return { bg: 'bg-green-100 text-green-700', label: 'Completed', tooltip: 'Funds delivered to the destination bank.' };
		if (s === 'FAILED')
			return { bg: 'bg-red-100 text-red-700', label: 'Failed', tooltip: 'The transfer could not be completed. Funds returned to your wallet.' };
		if (s === 'REVERSED')
			return {
				bg: 'bg-blue-100 text-blue-700',
				label: 'Reversed',
				tooltip: 'The bank rejected this transfer. Funds have been credited back to your wallet.',
			};
		if (s === 'PENDING') return { bg: 'bg-gray-100 text-gray-700', label: 'Pending', tooltip: 'Awaiting confirmation.' };
		return { bg: 'bg-gray-100 text-gray-700', label: status || 'Unknown', tooltip: '' };
	}

	function clearWithdrawalState(opts: { keepAmount?: boolean; keepBank?: boolean } = {}) {
		if (!opts.keepAmount) withdrawAmount = '';
		if (!opts.keepBank) selectedBankId = bankAccounts[0]?.id ?? '';
		withdrawPin = '';
		withdrawOtp = '';
		otpSent = false;
		sendingOtp = false;
		withdrawing = false;
		mappedError = null;
		withdrawSuccess = '';
	}

	function applyError(err: any) {
		const code = err?.code ?? err?.data?.code ?? null;
		mappedError = mapWithdrawalError({
			code,
			message: err?.message,
			attemptsRemaining: err?.data?.attemptsRemaining ?? null,
			triesLeft: err?.data?.triesLeft ?? null,
			lockedUntil: err?.data?.lockedUntil ?? null,
		});
		// Steer the user to the right field if the server hinted at one.
		if (mappedError.requireFreshOtp) {
			withdrawOtp = '';
			otpSent = false;
		}
		if (mappedError.resetToPin) {
			withdrawPin = '';
		}
	}

	function clearPinResetState() {
		pinResetMode = false;
		resetOtpSent = false;
		sendingResetOtp = false;
		resetOtp = '';
		resetNewPin = '';
		resetConfirmPin = '';
		resettingPin = false;
		pinResetError = '';
		pinResetSuccess = '';
	}

	async function startPinReset() {
		clearPinResetState();
		pinResetMode = true;
		sendingResetOtp = true;
		try {
			await requestPinResetOtp();
			resetOtpSent = true;
		} catch (e: any) {
			pinResetError = e?.message || 'Failed to send reset code.';
		} finally {
			sendingResetOtp = false;
		}
	}

	async function handleResetPin() {
		pinResetError = '';
		if (!resetOtp || resetOtp.length !== 6) {
			pinResetError = 'Enter the 6-digit code sent to your email.';
			return;
		}
		if (!/^\d{4}$/.test(resetNewPin)) {
			pinResetError = 'PIN must be exactly 4 digits.';
			return;
		}
		if (resetNewPin !== resetConfirmPin) {
			pinResetError = 'PINs do not match.';
			return;
		}
		resettingPin = true;
		try {
			await resetWalletPin(resetOtp, resetNewPin);
			// Success: drop back into the enter-PIN flow with the new PIN filled.
			hasPin = true;
			withdrawPin = resetNewPin;
			clearPinResetState();
			pinResetSuccess = 'PIN reset successfully. You can now continue.';
		} catch (e: any) {
			pinResetError = e?.message || 'Failed to reset PIN. Please try again.';
		} finally {
			resettingPin = false;
		}
	}

	// While money moves or a PIN is being written, the dialog cannot be dismissed.
	$: withdrawBusy = withdrawing || settingPin || resettingPin;

	function closeWithdrawModal() {
		if (withdrawBusy) return;
		showWithdrawModal = false;
	}

	async function openWithdrawModal() {
		clearWithdrawalState();
		clearPinResetState();
		newPin = '';
		confirmPin = '';
		pinSetupError = '';
		hasPin = null;
		showWithdrawModal = true;
		checkingPin = true;
		try {
			const status = await getWalletPinStatus();
			hasPin = status.hasPin;
		} catch (err) {
			// If the status check fails, assume a PIN exists and fall back to the
			// enter-PIN flow (the withdrawal itself still enforces PIN server-side).
			reportNonFatal('settings-wallet:pin-status', err);
			hasPin = true;
		} finally {
			checkingPin = false;
		}
	}

	async function handleSetPin() {
		pinSetupError = '';
		if (!/^\d{4}$/.test(newPin)) {
			pinSetupError = 'PIN must be exactly 4 digits.';
			return;
		}
		if (newPin !== confirmPin) {
			pinSetupError = 'PINs do not match.';
			return;
		}
		settingPin = true;
		try {
			await createWalletPin(newPin);
			hasPin = true;
			withdrawPin = newPin;
			newPin = '';
			confirmPin = '';
		} catch (e: any) {
			pinSetupError = e?.message || 'Failed to set PIN. Please try again.';
		} finally {
			settingPin = false;
		}
	}

	async function handleRequestOtp() {
		const major = parseFloat(withdrawAmount);
		mappedError = null;
		if (!Number.isFinite(major) || major <= 0) {
			mappedError = { copy: 'Enter a valid amount.' };
			return;
		}
		if (!selectedBankId) {
			mappedError = { copy: 'Select a bank account.' };
			return;
		}
		// Compare against the active currency's withdrawable balance (in major units).
		const withdrawableMajor = koboToMajor(withdrawableByCurrency[activeCurrency], activeCurrency);
		if (major > withdrawableMajor) {
			mappedError = {
				copy: `Amount exceeds withdrawable balance (${formatMoney(
					withdrawableByCurrency[activeCurrency],
					activeCurrency
				)}).`,
			};
			return;
		}
		sendingOtp = true;
		try {
			await requestWithdrawalOtp(major);
			otpSent = true;
		} catch (e: any) {
			applyError(e);
		} finally {
			sendingOtp = false;
		}
	}

	async function handleWithdraw() {
		const major = parseFloat(withdrawAmount);
		mappedError = null;
		// FE-P1-07/08 — collect PIN BEFORE OTP. The backend rejects an
		// OTP-only verify with PIN_REQUIRED; surfacing it here keeps the
		// round-trip count down and makes the lockout copy obvious.
		if (!withdrawPin || withdrawPin.length < 4) {
			mappedError = mapWithdrawalError({ code: 'PIN_REQUIRED' });
			return;
		}
		if (!withdrawOtp || withdrawOtp.length !== 6) {
			mappedError = { copy: 'Enter the 6-digit OTP.' };
			return;
		}
		withdrawing = true;
		try {
			await verifyWithdrawalOtp(withdrawOtp, major, activeCurrency, selectedBankId, withdrawPin);
			const factor = activeCurrency === 'ETH' ? 1_000_000 : 100;
			withdrawSuccess = `${formatMoney(Math.round(major * factor), activeCurrency)} withdrawal initiated successfully`;
			await Promise.all([loadWalletBalance(), loadEarnings(), loadWithdrawals()]);
			setTimeout(() => {
				showWithdrawModal = false;
				clearWithdrawalState();
			}, 2000);
		} catch (e: any) {
			applyError(e);
		} finally {
			withdrawing = false;
		}
	}

	// P1-16: aggregate-view total. Display only — clearly labelled with `≈`
	// in the template. Never used to authorise a payment / withdrawal.
	$: aggregateApprox = (() => {
		let total = 0;
		for (const c of CURRENCIES) {
			const fromUSD: Record<CurrencyKey, number> = { NGN: 1 / 1500, USD: 1, ETH: 3500 };
			const usd = koboToMajor(balancesByCurrency[c], c) * fromUSD[c];
			total += usd;
		}
		const toUSD: Record<CurrencyKey, number> = { NGN: 1 / 1500, USD: 1, ETH: 3500 };
		const inDisplay = total / toUSD[aggregateDisplayCurrency];
		const minor = Math.round(inDisplay * (aggregateDisplayCurrency === 'ETH' ? 1_000_000 : 100));
		return formatMoney(minor, aggregateDisplayCurrency);
	})();

	const TX_CURRENCY_OPTIONS: SelectOption[] = [
		{ value: '', label: 'All currencies' },
		{ value: 'NGN', label: 'NGN · Naira' },
		{ value: 'USD', label: 'USD · US Dollar' },
		{ value: 'ETH', label: 'ETH · Ethereum' }
	];

	$: bankSelectOptions = bankAccounts.map((bank) => ({
		value: bank.id,
		label: bank.bankName,
		description: `${bank.accountNumber}${bank.accountName ? ` · ${bank.accountName}` : ''}`,
		icon: 'mdi:bank-outline',
		mono: true
	})) satisfies SelectOption[];
</script>

<div class="space-y-6">
	<!-- FE-P4-01 — Wallet may be on hold pending recon review. Neutral copy
	     for the user; ops uses /hq/wallets/:id for the full picture. -->
	{#if walletFrozen}
		<div class="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50/90 p-4 shadow-xs">
			<Icon icon="mdi:snowflake" class="mt-0.5 shrink-0 text-xl text-red-600" />
			<div class="min-w-0 flex-1">
				<p class="text-sm font-bold text-red-900">Your wallet is temporarily on hold</p>
				<p class="mt-1 text-xs leading-relaxed text-red-700">
					{walletFrozenReason ?? "We're verifying recent activity. Withdrawals are paused while the review is in progress."}
					Contact support and we'll get back to you within 24h.
				</p>
				<a href="/help-center?topic=wallet-hold" class="mt-2 inline-block text-xs font-semibold text-red-900 underline">
					Contact support
				</a>
			</div>
		</div>
	{/if}

	<!-- P1-16: per-currency balance cards. Each currency stays in its own
	     bucket. The "view all" toggle reveals an approximate aggregated
	     figure that is display-only — never used to authorise actions. -->
	<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<div class="inline-flex w-fit items-center gap-1 rounded-full border border-gray-200/80 bg-white p-1 shadow-xs">
			{#each CURRENCIES as ccy}
				<button
					type="button"
					on:click={() => (activeCurrency = ccy)}
					class="min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold transition {activeCurrency === ccy ? 'bg-[#17161E] text-white shadow-xs' : 'text-[#6B6878] hover:text-[#17161E]'}"
				>{ccy}</button>
			{/each}
		</div>
		<button
			type="button"
			on:click={() => (showAggregateView = !showAggregateView)}
			class="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3C3B47] shadow-xs transition hover:border-gray-300 hover:bg-gray-50 sm:w-auto"
			aria-pressed={showAggregateView}
		>
			<Icon icon={showAggregateView ? 'mdi:eye-off-outline' : 'mdi:eye-outline'} class="text-base text-[#513BE2]" />
			{showAggregateView ? 'Hide aggregate' : 'View all (≈ converted)'}
		</button>
	</div>

	{#if showAggregateView}
		<!-- Display-only aggregate. The `≈` and "Approximate" copy make it
		     unambiguous that this is not authoritative for commerce. -->
		<div class="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 sm:p-5">
			<div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
				<div>
					<p class="text-xs font-semibold tracking-wider text-amber-800 uppercase">Approximate combined balance</p>
					<p class="mt-1 text-2xl font-bold tracking-tight text-amber-950 tabular-nums sm:text-3xl">{aggregateApprox}</p>
					<p class="mt-1 text-xs text-amber-800/80">Converted at indicative rates. Use the per-currency cards below to authorise withdrawals.</p>
				</div>
				<div class="flex w-fit items-center gap-1 rounded-xl border border-amber-200/70 bg-white p-1">
					{#each CURRENCIES as ccy}
						<button
							type="button"
							on:click={() => (aggregateDisplayCurrency = ccy)}
							class="rounded-lg px-2.5 py-1 text-xs font-semibold transition {aggregateDisplayCurrency === ccy ? 'bg-amber-700 text-white' : 'text-amber-800 hover:bg-amber-50'}"
						>{ccy}</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}

	<!-- Balance Cards (per-currency) -->
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
		<!-- Total Balance -->
		<div class="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
			<div class="mb-1.5 flex items-center gap-2">
				<p class="text-xs font-semibold text-[#6B6878]">Total Balance</p>
				<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-[#3C3B47]">{activeCurrency}</span>
				<button
					type="button"
					class="text-gray-400 transition hover:text-[#513BE2]"
					aria-label="What's included in Total Balance"
					on:click={() => (showBalanceBreakdown[activeCurrency] = !showBalanceBreakdown[activeCurrency])}
				>
					<Icon icon="mdi:information-outline" class="text-base" />
				</button>
			</div>
			{#if loadingBalance}
				<div class="mt-1.5 h-9 w-40 animate-pulse rounded-lg bg-gray-200"></div>
			{:else if balanceError}
				<InlineRetry class="mt-2" compact message="Balance unavailable" onRetry={loadWalletBalance} />
			{:else}
				<p class="mt-1.5 text-2xl font-bold tracking-tight text-[#17161E] tabular-nums sm:text-3xl">{formatMoney(balancesByCurrency[activeCurrency], activeCurrency)}</p>
			{/if}
			<p class="mt-2 text-xs text-[#6B6878]">Includes reserved and disputed funds</p>
			{#if showBalanceBreakdown[activeCurrency]}
				<div class="mt-4 space-y-1.5 rounded-xl border border-gray-100 bg-[#FAFAFC] p-3 text-xs text-[#3C3B47] tabular-nums">
					<div class="flex justify-between gap-2"><span>Total balance</span><span class="font-semibold">{formatMoney(balancesByCurrency[activeCurrency], activeCurrency)}</span></div>
					<div class="flex justify-between gap-2"><span>− Reserved (in-flight)</span><span>{formatMoney(reservedByCurrency[activeCurrency], activeCurrency)}</span></div>
					<div class="flex justify-between gap-2"><span>− Disputed reserve</span><span>{formatMoney(disputedReserveByCurrency[activeCurrency], activeCurrency)}</span></div>
					<!-- FE-P5-03 — show the payout reserve as its own line so the
					     breakdown actually adds up to the withdrawable figure. -->
					<div class="flex justify-between gap-2"><span>− Payout reserve</span><span>{formatMoney(payoutReserveByCurrency[activeCurrency], activeCurrency)}</span></div>
					<div class="mt-1.5 flex justify-between gap-2 border-t border-gray-200 pt-1.5 font-bold text-[#17161E]"><span>= Withdrawable</span><span class="text-emerald-600">{formatMoney(withdrawableByCurrency[activeCurrency], activeCurrency)}</span></div>
				</div>
			{/if}
		</div>

		<!-- Withdrawable Balance -->
		<div class="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
			<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
				<div class="min-w-0">
					<div class="mb-1.5 flex items-center gap-2">
						<p class="text-xs font-semibold text-[#6B6878]">Withdrawable Balance</p>
						<span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">{activeCurrency}</span>
					</div>
					{#if loadingBalance}
						<div class="mt-1.5 h-9 w-40 animate-pulse rounded-lg bg-gray-200"></div>
					{:else if balanceError}
						<InlineRetry class="mt-2" compact message="Balance unavailable" onRetry={loadWalletBalance} />
					{:else}
						<p class="mt-1.5 text-2xl font-bold tracking-tight text-emerald-600 tabular-nums sm:text-3xl">{formatMoney(withdrawableByCurrency[activeCurrency], activeCurrency)}</p>
					{/if}
					<p class="mt-2 text-xs leading-relaxed text-[#6B6878]">Available for withdrawal · excludes reserved, disputed &amp; held payout reserve</p>
				</div>
				<div class="shrink-0">
					{#if $kycStore.loaded && $kycStore.tier === 'UNVERIFIED' && $kycStore.status !== 'PENDING_REVIEW'}
						<button
							type="button"
							on:click={() => goto('/account/kyc/start')}
							class="min-h-[40px] w-full rounded-xl bg-pink-600 px-4 py-2 text-xs font-semibold whitespace-nowrap text-white transition hover:bg-pink-700 sm:w-auto sm:text-sm"
						>
							Verify to withdraw
						</button>
					{:else if $kycStore.loaded && $kycStore.tier === 'UNVERIFIED' && $kycStore.status === 'PENDING_REVIEW'}
						<span class="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-blue-50 px-4 py-2 text-xs font-semibold whitespace-nowrap text-blue-700 sm:w-auto sm:text-sm">
							Under review
						</span>
					{:else}
						<button
							type="button"
							on:click={openWithdrawModal}
							disabled={withdrawableByCurrency[activeCurrency] === 0 || walletFrozen}
							class="min-h-[40px] w-full rounded-xl bg-[#17161E] px-5 py-2 text-xs font-semibold whitespace-nowrap text-white transition hover:bg-[#513BE2] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:text-sm"
						>
							Withdraw
						</button>
					{/if}
				</div>
			</div>
			<!-- FE-P2-07/09: KYC + AML pre-flight banners -->
			{#if $kycStore.loaded && $kycStore.status === 'REJECTED'}
				<!--
					FE-P5-08 — A rejected (or revoked) organizer previously saw the
					generic "Verify your identity" banner, because `kycCheck` returned
					`KYC_REQUIRED` for every UNVERIFIED tier regardless of whether the
					user had already been reviewed and turned down. They had no idea a
					decision had been made, or why.
				-->
				<div class="mt-3.5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs">
					<Icon icon="mdi:close-circle-outline" class="mt-0.5 shrink-0 text-base text-red-600" />
					<p class="text-red-800">
						{#if $kycStore.wasRevoked}
							Your verified status was withdrawn{#if $kycStore.rejectedReason}: {$kycStore.rejectedReason}{/if}
						{:else}
							Your verification wasn't approved{#if $kycStore.rejectedReason}: {$kycStore.rejectedReason}{/if}
						{/if}
						<a href="/account/kyc/start" class="font-semibold text-red-900 underline">Fix and resubmit</a>
					</p>
				</div>
			{:else if $kycStore.loaded && $kycStore.tier === 'UNVERIFIED' && $kycStore.status !== 'PENDING_REVIEW'}
				<div class="mt-3.5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs">
					<Icon icon="mdi:shield-account-outline" class="mt-0.5 shrink-0 text-base text-amber-600" />
					<p class="text-amber-800">
						Verify your identity to enable withdrawals.
						<a href="/account/kyc/start" class="font-semibold text-amber-900 underline">Start verification</a>
					</p>
				</div>
			{:else if $kycStore.loaded && $kycStore.tier === 'UNVERIFIED' && $kycStore.status === 'PENDING_REVIEW'}
				<div class="mt-3.5 flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-2.5 text-xs">
					<Icon icon="mdi:clock-outline" class="mt-0.5 shrink-0 text-base text-blue-600" />
					<p class="text-blue-800">
						Your identity verification is under review. Withdrawals will be enabled once approved (typically within 24 hours).
					</p>
				</div>
			{:else if $kycStore.loaded && $kycStore.tier === 'BASIC' && $kycStore.dailyLimitKobo}
				<div class="mt-3.5 flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-2.5 text-xs">
					<Icon icon="mdi:gauge" class="mt-0.5 shrink-0 text-base text-blue-600" />
					<p class="text-blue-800">
						Daily limit <span class="font-semibold tabular-nums">{formatMoney($kycStore.dailyLimitKobo, activeCurrency)}</span>
						{#if typeof $kycStore.dailyUsageKobo === 'number'}
							· used today <span class="font-semibold tabular-nums">{formatMoney($kycStore.dailyUsageKobo, activeCurrency)}</span>
						{/if}
						·
						<a href="/account/kyc/start" class="font-semibold text-blue-900 underline">Upgrade KYC</a>
					</p>
				</div>
			{/if}
		</div>
	</div>

	<!--
		FE-P5-03 (NEW-11.1) — Payout reserve panel.

		Explains the gap between total earnings and withdrawable balance, and shows
		exactly when each held slice unlocks. Without it, an organizer's only signal
		that a reserve exists is a refused withdrawal.
	-->
	<PayoutReservePanel />

	<!-- FE-P1-06: Withdrawals state machine -->
	{#if !loadingWithdrawals && withdrawalRows.length > 0}
		<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
			<div class="mb-4 flex items-start gap-3">
				<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 sm:h-10 sm:w-10">
					<Icon icon="mdi:bank-transfer-out" class="text-xl" />
				</div>
				<div>
					<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Recent Withdrawals</h2>
					<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Track the status of recent transfers.</p>
				</div>
			</div>

			<div class="overflow-hidden rounded-xl border border-gray-200/80 bg-[#FAFAFC]">
				<div class="hidden border-b border-gray-200/70 bg-white px-4 py-3 text-xs font-semibold tracking-wider text-[#6B6878] uppercase lg:flex">
					<div class="w-1/4">Date</div>
					<div class="w-1/3">Bank / Reference</div>
					<div class="w-1/6">Status</div>
					<div class="w-1/4 text-right">Amount</div>
				</div>
				<div class="divide-y divide-gray-100">
					{#each withdrawalRows as row}
						{@const status = getWithdrawalStatusStyle(row.settlementStatus ?? row.status ?? row.withdrawalStatus)}
						<!-- Desktop row -->
						<div class="hidden items-center px-4 py-3.5 transition hover:bg-white lg:flex">
							<div class="w-1/4 text-sm text-[#6B6878]">{row.createdAt ? formatDate(row.createdAt) : '—'}</div>
							<div class="w-1/3 min-w-0 pr-3 text-sm text-[#17161E]">
								<p class="truncate font-mono text-xs font-medium text-[#17161E]">{row.bankName ?? row.beneficiary?.bankName ?? row.reference ?? '—'}</p>
								{#if row.accountNumber || row.beneficiary?.accountNumber}
									<p class="truncate text-xs text-[#6B6878]">··{(row.accountNumber ?? row.beneficiary?.accountNumber ?? '').slice(-4)}</p>
								{/if}
							</div>
							<div class="w-1/6">
								<span class="rounded-full px-2.5 py-1 text-[11px] font-semibold {status.bg}" title={status.tooltip}>{status.label}</span>
							</div>
							<div class="w-1/4 text-right text-sm font-bold text-[#17161E] tabular-nums">{formatMoney(row.amount ?? 0, row.currency ?? activeCurrency)}</div>
						</div>
						<!-- Mobile card row -->
						<div class="flex flex-col gap-2 bg-white p-3.5 lg:hidden">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0">
									<p class="truncate font-mono text-xs font-semibold text-[#17161E]">{row.bankName ?? row.beneficiary?.bankName ?? row.reference ?? '—'}</p>
									{#if row.accountNumber || row.beneficiary?.accountNumber}
										<p class="text-[11px] text-[#6B6878]">··{(row.accountNumber ?? row.beneficiary?.accountNumber ?? '').slice(-4)}</p>
									{/if}
								</div>
								<span class="shrink-0 text-sm font-bold text-[#17161E] tabular-nums">{formatMoney(row.amount ?? 0, row.currency ?? activeCurrency)}</span>
							</div>
							<div class="flex items-center justify-between gap-2">
								<span class="text-xs text-[#6B6878]">{row.createdAt ? formatDate(row.createdAt) : '—'}</span>
								<span class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold {status.bg}" title={status.tooltip}>{status.label}</span>
							</div>
						</div>
					{/each}
				</div>
			</div>
		</section>
	{/if}

	<!-- Earnings by Event/Collection -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
			<div class="flex items-start gap-3">
				<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10">
					<Icon icon="mdi:chart-line" class="text-xl" />
				</div>
				<div>
					<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Earnings Overview</h2>
					<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Revenue from all your events and collections.</p>
				</div>
			</div>
			<div class="flex items-center gap-2 self-end sm:self-auto">
				<div class="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-gray-200 bg-[#FAFAFC]">
					<img src="/download-icon.svg" alt="download" class="h-4 w-4" />
				</div>
				<div use:clickOutside={() => (showDateFilter = false)} class="relative">
					<button
						type="button"
						on:click={() => (showDateFilter = !showDateFilter)}
						class="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-gray-50 sm:text-sm"
					>
						<Icon icon="mdi:calendar-outline" class="text-base text-[#513BE2]" /> {dateFilter}
					</button>
					{#if showDateFilter}
						<div class="absolute right-0 z-20 mt-1.5 w-44 rounded-xl border border-gray-200 bg-white py-1 shadow-xl">
							{#each dateOptions as opt}
								<button
									type="button"
									on:click={() => { dateFilter = opt; showDateFilter = false; }}
									class="w-full px-3.5 py-2 text-left text-xs transition hover:bg-gray-50 sm:text-sm {dateFilter === opt ? 'font-semibold text-[#513BE2] bg-[#513BE2]/5' : 'text-[#17161E]'}"
								>{opt}</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		</div>

		{#if loadingEarnings}
			<div class="space-y-3">
				{#each [1, 2, 3] as _}
					<div class="flex animate-pulse items-center gap-4 rounded-xl border border-gray-100 bg-[#FAFAFC] px-4 py-4">
						<div class="h-8 w-8 rounded-lg bg-gray-200"></div>
						<div class="h-4 w-32 rounded bg-gray-200"></div>
						<div class="h-4 w-20 rounded bg-gray-200"></div>
						<div class="h-4 w-16 rounded bg-gray-200"></div>
					</div>
				{/each}
			</div>
		{:else if earningsError}
			<InlineRetry
				message="We couldn't load your earnings."
				detail="Your balance above is unaffected."
				onRetry={loadEarnings}
			/>
		{:else if eventEarnings.length > 0}
			<div class="overflow-hidden rounded-xl border border-gray-200/80 bg-[#FAFAFC]">
				<div class="hidden border-b border-gray-200/70 bg-white px-4 py-3 text-xs font-semibold tracking-wider text-[#6B6878] uppercase lg:flex">
					<div class="w-1/4">Event / Collection</div>
					<div class="w-1/6">Date</div>
					<div class="w-1/6">Time</div>
					<div class="w-1/6">Status</div>
					<div class="w-1/6 text-right">Amount Earned</div>
					<div class="w-1/6 text-right">Action</div>
				</div>
				<div class="divide-y divide-gray-100">
					{#each eventEarnings as e}
						<!-- Desktop row -->
						<div class="hidden items-center px-4 py-3.5 transition hover:bg-white lg:flex">
							<div class="flex w-1/4 items-center gap-3 min-w-0 pr-2">
								<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg {e.type === 'Event' ? 'bg-[#F2E4F8]' : 'bg-[#E2E8FC]'}">
									<Icon icon={e.type === 'Event' ? 'mdi:calendar-star' : 'mdi:folder-multiple'} class="text-base {e.type === 'Event' ? 'text-[#AB46DD]' : 'text-[#146AEB]'}" />
								</div>
								<div class="min-w-0">
									<p class="truncate text-sm font-semibold text-[#17161E]" title={e.name || 'Event'}>{e.name || 'Event'}</p>
									<p class="text-xs text-[#6B6878]">{e.type}</p>
								</div>
							</div>
							<div class="w-1/6 text-sm text-[#6B6878]">{formatDate(e.date)}</div>
							<div class="w-1/6 text-sm text-[#6B6878]">{formatTime(e.date)}</div>
							<div class="w-1/6">
								<span class="rounded-full px-2.5 py-1 text-[11px] font-semibold {getStatusStyle(e.status)}">{e.status.charAt(0) + e.status.slice(1).toLowerCase()}</span>
							</div>
							<div class="w-1/6 text-right text-sm font-bold text-[#17161E] tabular-nums">{formatMoney(e.netAmount ?? e.amount, e.currency ?? activeCurrency)}</div>
							<div class="w-1/6 text-right">
								{#if e.eventId}
									<button type="button" on:click={() => goto(`/events/${e.eventId}/earnings`)} class="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] transition hover:border-[#513BE2]/40 hover:text-[#513BE2]">View</button>
								{/if}
							</div>
						</div>
						<!-- Mobile card row -->
						<div class="flex flex-col gap-2.5 bg-white p-3.5 lg:hidden">
							<div class="flex items-start justify-between gap-3">
								<div class="flex min-w-0 items-center gap-2.5">
									<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg {e.type === 'Event' ? 'bg-[#F2E4F8]' : 'bg-[#E2E8FC]'}">
										<Icon icon={e.type === 'Event' ? 'mdi:calendar-star' : 'mdi:folder-multiple'} class="text-base {e.type === 'Event' ? 'text-[#AB46DD]' : 'text-[#146AEB]'}" />
									</div>
									<div class="min-w-0">
										<p class="truncate text-sm font-semibold text-[#17161E]" title={e.name || 'Event'}>{e.name || 'Event'}</p>
										<p class="text-[11px] text-[#6B6878]">{e.type} · {formatDate(e.date)} · {formatTime(e.date)}</p>
									</div>
								</div>
								<span class="shrink-0 text-sm font-bold text-[#17161E] tabular-nums">{formatMoney(e.netAmount ?? e.amount, e.currency ?? activeCurrency)}</span>
							</div>
							<div class="flex items-center justify-between gap-2">
								<span class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold {getStatusStyle(e.status)}">{e.status.charAt(0) + e.status.slice(1).toLowerCase()}</span>
								{#if e.eventId}
									<button type="button" on:click={() => goto(`/events/${e.eventId}/earnings`)} class="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] hover:text-[#513BE2]">View Earnings</button>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
		{:else}
			<div class="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC]">
				<Icon icon="mdi:cash-off" class="mb-2 text-3xl text-gray-300" />
				<p class="text-sm font-semibold text-[#17161E]">No earnings yet</p>
				<p class="mt-0.5 text-xs text-[#6B6878]">Revenue from your events will appear here.</p>
			</div>
		{/if}
	</section>

	<!-- FE-P3-12 — Unified, ledger-backed wallet transactions feed. -->
	{#if useUnifiedFeed}
		<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
			<div class="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
				<div class="flex items-start gap-3">
					<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:h-10 sm:w-10">
						<Icon icon="mdi:swap-horizontal" class="text-xl" />
					</div>
					<div>
						<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Wallet Transactions</h2>
						<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Every credit and debit, sourced from the canonical ledger.</p>
					</div>
				</div>
				<div class="w-full sm:w-auto">
					<CustomSelect
						options={TX_CURRENCY_OPTIONS}
						bind:value={txCurrencyFilter}
						size="sm"
						minWidth={168}
						ariaLabel="Filter transactions by currency"
						on:change={(e) => setTxCurrency(String(e.detail.value))}
					/>
				</div>
			</div>

			{#if receiptError}
				<div class="mb-3 flex items-start justify-between rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
					<span>{receiptError}</span>
					<button type="button" on:click={() => (receiptError = '')} aria-label="Dismiss"><Icon icon="mdi:close" class="text-base" /></button>
				</div>
			{/if}

			{#if loadingWalletTx}
				<div class="space-y-3">
					{#each [1, 2, 3] as _}
						<div class="flex animate-pulse items-center gap-4 rounded-xl border border-gray-100 bg-[#FAFAFC] px-4 py-4">
							<div class="h-8 w-8 rounded-lg bg-gray-200"></div>
							<div class="h-4 w-32 rounded bg-gray-200"></div>
							<div class="h-4 w-20 rounded bg-gray-200"></div>
							<div class="h-4 w-16 rounded bg-gray-200"></div>
						</div>
					{/each}
				</div>
			{:else if walletTxRows.length > 0}
				<div class="overflow-hidden rounded-xl border border-gray-200/80 bg-[#FAFAFC]">
					<div class="hidden border-b border-gray-200/70 bg-white px-4 py-3 text-xs font-semibold tracking-wider text-[#6B6878] uppercase lg:flex">
						<div class="w-1/4">Date</div>
						<div class="w-1/4">Type</div>
						<div class="w-1/5">Status</div>
						<div class="w-1/5 text-right">Amount</div>
						<div class="w-[10%] text-right">Receipt</div>
					</div>
					<div class="divide-y divide-gray-100">
						{#each walletTxRows as row}
							<!-- Desktop row -->
							<div class="hidden items-center px-4 py-3.5 transition hover:bg-white lg:flex">
								<div class="w-1/4 text-sm text-[#6B6878]">{row.createdAt ? formatDate(row.createdAt) : '—'}</div>
								<div class="w-1/4 min-w-0 pr-3 text-sm text-[#17161E]">
									<div class="flex flex-wrap items-center gap-1.5">
										<p class="font-medium capitalize">{(row.type ?? row.transactionType ?? '—').toString().toLowerCase().replace(/_/g, ' ')}</p>
										{#if row.isGroupPurchase}
											<span class="rounded-full bg-[#EDE9FE] px-2 py-0.5 text-[11px] font-semibold text-[#513BE2]" title="Group registration">
												Group{row.groupMembersCount > 0 ? ` ×${row.groupMembersCount}` : ''}
											</span>
										{/if}
									</div>
									{#if row.description}<p class="truncate text-xs text-[#6B6878]">{row.description}</p>{/if}
								</div>
								<div class="w-1/5">
									<span class="rounded-full px-2.5 py-1 text-[11px] font-semibold {getStatusStyle(row.status ?? '')}">{row.status ?? '—'}</span>
								</div>
								<div class="w-1/5 text-right text-sm font-bold tabular-nums {(row.direction ?? '').toUpperCase() === 'DEBIT' ? 'text-red-500' : 'text-emerald-600'}">
									{(row.direction ?? '').toUpperCase() === 'DEBIT' ? '-' : '+'}{formatMoney(row.amountKobo ?? row.amount ?? 0, row.currency ?? activeCurrency)}
								</div>
								<!-- FE-P4-04 — Receipt link. Server returns presigned URL on click. -->
								<div class="w-[10%] text-right text-xs">
									{#if row.transactionId || row.id}
										<button
											type="button"
											on:click={() => openReceipt(row.transactionId ?? row.id, { onError: (m) => (receiptError = m) })}
											class="inline-flex items-center gap-1 font-semibold text-[#513BE2] hover:underline"
											title="Open the PDF receipt for this transaction. Generated within 60s of payment."
										>
											<Icon icon="mdi:receipt-text-outline" class="text-sm" /> Receipt
										</button>
									{/if}
								</div>
							</div>
							<!-- Mobile card row -->
							<div class="flex flex-col gap-2 bg-white p-3.5 lg:hidden">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<div class="flex flex-wrap items-center gap-1.5">
											<p class="text-sm font-semibold text-[#17161E] capitalize">{(row.type ?? row.transactionType ?? '—').toString().toLowerCase().replace(/_/g, ' ')}</p>
											{#if row.isGroupPurchase}
												<span class="rounded-full bg-[#EDE9FE] px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">
													Group{row.groupMembersCount > 0 ? ` ×${row.groupMembersCount}` : ''}
												</span>
											{/if}
										</div>
										{#if row.description}<p class="mt-0.5 truncate text-xs text-[#6B6878]">{row.description}</p>{/if}
									</div>
									<span class="shrink-0 text-sm font-bold tabular-nums {(row.direction ?? '').toUpperCase() === 'DEBIT' ? 'text-red-500' : 'text-emerald-600'}">
										{(row.direction ?? '').toUpperCase() === 'DEBIT' ? '-' : '+'}{formatMoney(row.amountKobo ?? row.amount ?? 0, row.currency ?? activeCurrency)}
									</span>
								</div>
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div class="flex items-center gap-2">
										<span class="text-xs text-[#6B6878]">{row.createdAt ? formatDate(row.createdAt) : '—'}</span>
										<span class="rounded-full px-2 py-0.5 text-[11px] font-semibold {getStatusStyle(row.status ?? '')}">{row.status ?? '—'}</span>
									</div>
									{#if row.transactionId || row.id}
										<button
											type="button"
											on:click={() => openReceipt(row.transactionId ?? row.id, { onError: (m) => (receiptError = m) })}
											class="inline-flex items-center gap-1 text-xs font-semibold text-[#513BE2] hover:underline"
										>
											<Icon icon="mdi:receipt-text-outline" class="text-sm" /> Receipt
										</button>
									{/if}
								</div>
							</div>
						{/each}
					</div>
					{#if walletTxHasMore}
						<div class="flex justify-center border-t border-gray-200/70 bg-white px-4 py-3">
							<button
								type="button"
								on:click={() => loadWalletTransactions(walletTxCursor)}
								disabled={loadingMoreTx}
								class="min-h-[38px] rounded-xl border border-gray-200 bg-white px-4 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-gray-50 disabled:opacity-40"
							>
								{loadingMoreTx ? 'Loading…' : 'Load more'}
							</button>
						</div>
					{/if}
				</div>
			{:else}
				<div class="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC]">
					<Icon icon="mdi:scale-balance" class="mb-2 text-3xl text-gray-300" />
					<p class="text-sm font-medium text-[#17161E]">No transactions yet</p>
					<p class="mt-0.5 text-xs text-[#6B6878]">Credits and withdrawals will appear here once processed.</p>
				</div>
			{/if}
		</section>
	{/if}

	<!-- FE-P3-07 — TZ footer + dropdown. -->
	<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B6878] sm:justify-end">
		<span title="All amounts are stored in UTC. Times are converted to your selected zone for display only.">
			Showing data in <strong class="font-semibold text-[#17161E]">{timezone}</strong>
		</span>
		<div use:clickOutside={() => (showTzDropdown = false)} class="relative">
			<button
				type="button"
				on:click={() => (showTzDropdown = !showTzDropdown)}
				class="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] transition hover:bg-gray-50"
			>
				<Icon icon="mdi:earth" class="text-sm text-[#513BE2]" /> Change
			</button>
			{#if showTzDropdown}
				<div class="absolute right-0 bottom-full z-20 mb-1.5 max-h-72 w-56 overflow-auto rounded-xl border border-gray-200 bg-white py-1 shadow-xl">
					{#each COMMON_TIMEZONES as tz}
						<button
							type="button"
							on:click={() => changeTimezone(tz.value)}
							class="block w-full px-3.5 py-2 text-left text-xs transition hover:bg-gray-50 {timezone === tz.value ? 'font-semibold text-[#513BE2] bg-[#513BE2]/5' : 'text-[#17161E]'}"
						>{tz.label}</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>

<!-- Withdraw Modal — FE-P1-07/08: PIN + OTP both required -->
{#if showWithdrawModal}
<div
	use:portal
	use:modal={{ onClose: closeWithdrawModal, closeOnEscape: !withdrawBusy, disabled: withdrawBusy }}
	class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm"
	role="dialog"
	aria-modal="true"
	aria-labelledby="wallet-withdraw-title"
	transition:fade={{ duration: 140 }}
>
<button
	type="button"
	data-modal-backdrop
	tabindex="-1"
	aria-label="Close dialog"
	class="fixed inset-0 cursor-default"
	disabled={withdrawBusy}
	on:click={closeWithdrawModal}
></button>
<div
	class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gray-200/80 bg-white shadow-2xl"
	transition:scale={{ duration: 160, start: 0.97 }}
>
	<div class="p-5 sm:p-6">
		<div class="mb-1 flex items-center justify-between">
			<h2 id="wallet-withdraw-title" class="text-lg font-bold tracking-tight text-[#17161E] sm:text-xl">Withdraw Funds</h2>
			<button
				type="button"
				on:click={closeWithdrawModal}
				disabled={withdrawBusy}
				aria-label="Close"
				class="flex h-9 w-9 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
			>
				<Icon icon="mdi:close" class="text-lg" />
			</button>
		</div>
		<p class="mb-5 text-xs font-medium text-[#6B6878] sm:text-sm">
			Available: <span class="font-bold text-emerald-600 tabular-nums">{formatMoney(withdrawableByCurrency[activeCurrency], activeCurrency)}</span>
		</p>

		{#if mappedError}
			<div class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 sm:text-sm">
				<p class="font-semibold">{mappedError.copy}</p>
				{#if mappedError.hint}<p class="mt-0.5 text-xs">{mappedError.hint}</p>{/if}
				{#if mappedError.actionHref && mappedError.actionLabel}
					<a href={mappedError.actionHref} class="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-red-900 underline">
						{mappedError.actionLabel} <Icon icon="mdi:arrow-right" class="text-sm" />
					</a>
				{/if}
			</div>
		{/if}
		{#if withdrawSuccess}
			<p class="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-700 sm:text-sm">{withdrawSuccess}</p>
		{/if}

		<div class="mb-4">
			<label for="withdraw-bank" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Bank Account</label>
			{#if bankAccounts.length > 0}
				<CustomSelect
					id="withdraw-bank"
					options={bankSelectOptions}
					bind:value={selectedBankId}
					placeholder="Select a bank account"
					matchAnchorWidth={true}
					ariaLabel="Bank Account"
				/>
			{:else}
				<p class="rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] p-3 text-xs text-[#6B6878]">
					No bank accounts found. <a href="/settings?tab=payments" class="font-semibold text-[#513BE2] underline">Add one</a>
				</p>
			{/if}
		</div>

		<div class="mb-4">
			<label for="withdraw-amount" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Amount ({activeCurrency})</label>
			<input
				id="withdraw-amount"
				type="number"
				bind:value={withdrawAmount}
				placeholder="Enter amount"
				class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base font-medium text-[#17161E] tabular-nums placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
			/>
		</div>

		{#if withdrawAmount && parseFloat(withdrawAmount) > 0}
			{@const amt = parseFloat(withdrawAmount)}
			{@const rawFee = amt * 0.03}
			{@const fee = Math.min(rawFee, 500)}
			{@const youReceive = amt - fee}
			{@const factor = activeCurrency === 'ETH' ? 1_000_000 : 100}
			<div class="mb-4 rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5 text-xs tabular-nums sm:text-sm">
				<div class="flex justify-between gap-2 text-[#6B6878]">
					<span>Withdrawal Fee (3%, max {formatMoney(500 * factor, activeCurrency)})</span>
					<span class="font-medium text-red-600">-{formatMoney(Math.round(fee * factor), activeCurrency)}</span>
				</div>
				<div class="mt-2 flex justify-between gap-2 border-t border-gray-200 pt-2 font-bold text-[#17161E]">
					<span>You'll receive</span>
					<span class="text-emerald-600">{formatMoney(Math.round((youReceive > 0 ? youReceive : 0) * factor), activeCurrency)}</span>
				</div>
			</div>
		{/if}

		{#if checkingPin}
			<div class="mb-4 flex items-center gap-2 rounded-xl bg-[#FAFAFC] p-3 text-xs text-[#6B6878] sm:text-sm">
				<span class="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-[#513BE2]"></span>
				Checking your wallet PIN…
			</div>
		{:else if hasPin === false}
			<!-- First-time PIN setup. The wallet has no PIN yet, so we let the user
			     create one before continuing to the OTP step. -->
			<div class="mb-4 rounded-xl border border-[#513BE2]/25 bg-[#513BE2]/[0.03] p-4">
				<p class="mb-1 text-sm font-bold text-[#17161E]">Set your withdrawal PIN</p>
				<p class="mb-3 text-xs text-[#6B6878]">You'll use this 4-digit PIN to authorise withdrawals. Keep it private.</p>
				<div class="mb-3">
					<label for="new-pin" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">New PIN</label>
					<input id="new-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4"
						bind:value={newPin} placeholder="4-digit PIN"
						class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm" />
				</div>
				<div class="mb-3">
					<label for="confirm-pin" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Confirm PIN</label>
					<input id="confirm-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4"
						bind:value={confirmPin} placeholder="Re-enter PIN"
						class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm" />
				</div>
				{#if pinSetupError}<p class="mb-2 text-xs font-medium text-red-600">{pinSetupError}</p>{/if}
				<button type="button" on:click={handleSetPin} disabled={settingPin || !newPin || !confirmPin}
					class="min-h-[42px] w-full rounded-xl bg-[#17161E] py-2.5 text-center text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50">
					{settingPin ? 'Setting PIN…' : 'Set PIN'}
				</button>
			</div>
		{:else if pinResetMode}
			<!-- Forgot-PIN / reset flow. An OTP is emailed, then the user sets a
			     new PIN. Requires OTP because the user no longer knows the PIN. -->
			<div class="mb-4 rounded-xl border border-[#513BE2]/25 bg-[#513BE2]/[0.03] p-4">
				<div class="mb-2 flex items-center justify-between">
					<p class="text-sm font-bold text-[#17161E]">Reset your PIN</p>
					<button type="button" on:click={clearPinResetState} class="text-xs font-semibold text-[#6B6878] hover:text-[#17161E] hover:underline">Cancel</button>
				</div>
				{#if sendingResetOtp && !resetOtpSent}
					<div class="flex items-center gap-2 text-xs text-[#6B6878] sm:text-sm">
						<span class="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-[#513BE2]"></span>
						Sending reset code to your email…
					</div>
				{:else}
					<p class="mb-3 text-xs text-[#6B6878]">Enter the 6-digit code sent to your email and choose a new 4-digit PIN.</p>
					<div class="mb-3">
						<label for="reset-otp" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Reset code (OTP)</label>
						<input id="reset-otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
							bind:value={resetOtp} placeholder="6-digit code"
							class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-base tracking-widest text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm" />
					</div>
					<div class="mb-3">
						<label for="reset-new-pin" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">New PIN</label>
						<input id="reset-new-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4"
							bind:value={resetNewPin} placeholder="4-digit PIN"
							class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm" />
					</div>
					<div class="mb-3">
						<label for="reset-confirm-pin" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Confirm new PIN</label>
						<input id="reset-confirm-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4"
							bind:value={resetConfirmPin} placeholder="Re-enter PIN"
							class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm" />
					</div>
					{#if pinResetError}<p class="mb-2 text-xs font-medium text-red-600">{pinResetError}</p>{/if}
					<div class="flex flex-col gap-2 sm:flex-row">
						<button type="button" on:click={startPinReset} disabled={sendingResetOtp}
							class="min-h-[42px] flex-1 rounded-xl border border-gray-200 bg-white py-2.5 text-center text-sm font-semibold text-[#17161E] hover:bg-gray-50 disabled:opacity-50">
							{sendingResetOtp ? 'Resending…' : 'Resend code'}
						</button>
						<button type="button" on:click={handleResetPin} disabled={resettingPin || !resetOtp || !resetNewPin || !resetConfirmPin}
							class="min-h-[42px] flex-1 rounded-xl bg-[#17161E] py-2.5 text-center text-sm font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50">
							{resettingPin ? 'Resetting…' : 'Reset PIN'}
						</button>
					</div>
				{/if}
			</div>
		{:else}
		<!-- FE-P1-07/08 — PIN field FIRST. Backend rejects OTP-only verifies
		     with PIN_REQUIRED, and the PIN can lock independently of the OTP
		     (PIN_LOCKED → 423). Surfacing it before OTP keeps round-trips
		     down and makes lockout copy obvious. -->
		<div class="mb-4">
			<label for="withdraw-pin" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Wallet PIN</label>
			<input
				id="withdraw-pin"
				type="password"
				inputmode="numeric"
				autocomplete="off"
				maxlength="4"
				bind:value={withdrawPin}
				placeholder="Enter your 4-digit PIN"
				class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
			/>
			<p class="mt-1.5 text-xs text-[#6B6878]">
				<button type="button" on:click={startPinReset} class="font-semibold text-[#513BE2] hover:underline">Forgot PIN?</button>
			</p>
			{#if pinResetSuccess}<p class="mt-1 text-xs font-medium text-emerald-600">{pinResetSuccess}</p>{/if}
		</div>

		{#if !otpSent}
			<button
				type="button"
				on:click={handleRequestOtp}
				disabled={sendingOtp || bankAccounts.length === 0 || !withdrawAmount || !withdrawPin}
				class="min-h-[44px] w-full rounded-xl bg-[#17161E] py-3 text-center text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50"
			>
				{sendingOtp ? 'Sending OTP...' : 'Send OTP to Email'}
			</button>
		{:else}
			<div class="mb-4">
				<label for="withdraw-otp" class="mb-1 block text-xs font-semibold text-[#3C3B47]">Enter OTP</label>
				<p class="mb-2 text-xs text-[#6B6878]">A 6-digit code was sent to your email</p>
				<input
					id="withdraw-otp"
					type="text"
					inputmode="numeric"
					autocomplete="one-time-code"
					bind:value={withdrawOtp}
					placeholder="Enter 6-digit OTP"
					maxlength="6"
					class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-[#17161E] outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15"
				/>
			</div>
			<div class="flex flex-col gap-2 sm:flex-row">
				<button
					type="button"
					on:click={handleRequestOtp}
					disabled={sendingOtp}
					class="min-h-[44px] flex-1 rounded-xl border border-gray-200 bg-white py-3 text-center text-sm font-semibold text-[#17161E] transition hover:bg-gray-50 disabled:opacity-50"
				>
					{sendingOtp ? 'Resending...' : 'Resend OTP'}
				</button>
				<button
					type="button"
					on:click={handleWithdraw}
					disabled={withdrawing || withdrawOtp.length !== 6 || !withdrawPin}
					class="min-h-[44px] flex-1 rounded-xl bg-[#17161E] py-3 text-center text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50"
				>
					{withdrawing ? 'Processing...' : 'Confirm Withdrawal'}
				</button>
			</div>
		{/if}
		{/if}
	</div>
</div>
</div>
{/if}
