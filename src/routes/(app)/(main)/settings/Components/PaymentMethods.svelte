<script lang="ts">
	import {
		addBankAccount,
		getBankAccounts,
		getBankList,
		removeBankAccount,
		resolveBankAccount,
	} from '$lib/services/wallet.services';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { authState } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import { financialErrorMessage } from '$lib/utils/financialErrorCopy';
	import { clickOutside } from '$lib/utils/constant';
	import { portal } from '$lib/utils/portal';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import SettingsLinkCard from './SettingsLinkCard.svelte';

	type BankAccount = { id: string; bankName: string; accountNumber: string; accountName: string };

	$: isOrganizer = $authState.activeProfile?.role === 'ORGANIZER';

	// Bank accounts
	let bankAccounts: BankAccount[] = [];
	let loadingBanks = true;
	let banksError = '';
	let showAddBankModal = false;

	/**
	 * Removal is confirmed in-app. The payment service deactivates the account
	 * (it is not hard-deleted), and an inactive account is refused for any new
	 * withdrawal — the dialog says exactly that.
	 */
	let removeTarget: BankAccount | null = null;
	let removingBank = false;
	let removeBankError = '';

	// Add bank form
	let banks: { name: string; code: string }[] = [];
	let bankListError = '';
	let bankSearchQuery = '';
	let showBankDropdown = false;
	let selectedBank: { name: string; code: string } | null = null;
	let newAccountNumber = '';
	let newAccountName = '';
	let resolvingAccount = false;
	let resolveError = '';
	let addingBank = false;
	let addBankError = '';

	$: filteredBanks = bankSearchQuery
		? banks.filter((b) => b.name.toLowerCase().includes(bankSearchQuery.toLowerCase()))
		: banks;

	onMount(async () => {
		await Promise.all([loadBankAccounts(), loadBankList()]);
	});

	async function loadBankAccounts() {
		loadingBanks = true;
		banksError = '';
		try {
			const result: any = await getBankAccounts();
			const items = Array.isArray(result) ? result : result?.items ?? result?.data?.items ?? result?.data ?? [];
			bankAccounts = items.map((b: any) => ({
				id: b.id ?? b._id,
				bankName: b.bankName,
				accountNumber: b.accountNumber,
				accountName: b.accountName
			}));
		} catch (e: any) {
			// Shown instead of "No bank accounts added yet", which would be untrue.
			banksError = financialErrorMessage(e);
			reportNonFatal('settings-payments:bank-accounts', e);
		} finally {
			loadingBanks = false;
		}
	}

	async function loadBankList() {
		bankListError = '';
		try {
			const result: any = await getBankList();
			const items = Array.isArray(result) ? result : result?.data ?? [];
			banks = items.map((b: any) => ({ name: b.name ?? b.bankName, code: b.code ?? b.bankCode }));
		} catch (e: any) {
			bankListError = "We couldn't load the list of banks.";
			reportNonFatal('settings-payments:bank-list', e);
		}
	}

	function closeAddBankModal() {
		if (addingBank) return;
		showAddBankModal = false;
		showBankDropdown = false;
	}

	/** Escape closes the open bank list first, not the whole dialog. */
	function handleBankSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && showBankDropdown) {
			event.preventDefault();
			showBankDropdown = false;
		}
	}

	async function handleResolveAccount() {
		if (newAccountNumber.length !== 10 || !selectedBank) return;
		resolvingAccount = true;
		resolveError = '';
		newAccountName = '';
		try {
			const result = await resolveBankAccount(newAccountNumber, selectedBank.code);
			newAccountName = result?.accountName ?? result?.account_name ?? '';
			if (!newAccountName) resolveError = 'Could not resolve account name';
		} catch (e: any) {
			resolveError = e.message ?? 'Failed to resolve account';
		} finally {
			resolvingAccount = false;
		}
	}

	function selectBank(bank: { name: string; code: string }) {
		selectedBank = bank;
		bankSearchQuery = bank.name;
		showBankDropdown = false;
		if (newAccountNumber.length === 10) handleResolveAccount();
	}

	function onAccountNumberInput() {
		if (newAccountNumber.length === 10 && selectedBank) handleResolveAccount();
	}

	async function handleAddBank() {
		if (!selectedBank || !newAccountNumber.trim() || !newAccountName.trim()) return;
		addingBank = true;
		addBankError = '';
		try {
			await addBankAccount(newAccountNumber, selectedBank.code, selectedBank.name);
			await loadBankAccounts();
			selectedBank = null;
			bankSearchQuery = '';
			newAccountNumber = '';
			newAccountName = '';
			addingBank = false;
			closeAddBankModal();
		} catch (e: any) {
			// FE-P2-08: surface BENEFICIARY_NAME_MISMATCH / PENDING_REVIEW etc with specific copy.
			addBankError = financialErrorMessage(e);
		} finally {
			addingBank = false;
		}
	}

	function askRemoveBank(bank: BankAccount) {
		removeBankError = '';
		removeTarget = bank;
	}

	function cancelRemoveBank() {
		if (removingBank) return;
		removeTarget = null;
		removeBankError = '';
	}

	async function confirmRemoveBank() {
		const bank = removeTarget;
		if (!bank || removingBank) return;
		removingBank = true;
		removeBankError = '';
		try {
			await removeBankAccount(bank.id);
			bankAccounts = bankAccounts.filter((b) => b.id !== bank.id);
			toast.success(`${bank.bankName} account removed.`);
			removeTarget = null;
		} catch (e: any) {
			// Keep the dialog open with the reason so the user can retry.
			removeBankError = financialErrorMessage(e);
		} finally {
			removingBank = false;
		}
	}

	function maskAccount(accountNumber: string): string {
		const digits = String(accountNumber ?? '');
		return digits.length > 4 ? `••••${digits.slice(-4)}` : digits;
	}
</script>

<div class="space-y-6">
	<!-- Withdrawal Methods (Bank Accounts) -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="flex items-start gap-3">
				<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:h-10 sm:w-10">
					<Icon icon="mdi:bank-outline" class="text-xl" />
				</div>
				<div class="min-w-0">
					<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Withdrawal Methods</h2>
					<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Bank accounts verified for receiving event payouts and wallet withdrawals.</p>
				</div>
			</div>
			<button
				type="button"
				on:click={() => (showAddBankModal = true)}
				class="inline-flex min-h-[40px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#513BE2] sm:w-auto sm:text-sm"
			>
				<Icon icon="mdi:plus" class="text-base" /> Add Account
			</button>
		</div>

		{#if banksError}
			<InlineRetry
				message="We couldn't load your bank accounts."
				detail={banksError}
				onRetry={loadBankAccounts}
				retrying={loadingBanks}
			/>
		{:else if loadingBanks}
			<div class="space-y-3">
				{#each [1, 2] as _}
					<div class="flex animate-pulse items-center justify-between rounded-xl border border-gray-100 bg-[#FAFAFC] p-4">
						<div class="flex items-center gap-3">
							<div class="h-10 w-10 rounded-xl bg-gray-200"></div>
							<div>
								<div class="h-4 w-28 rounded bg-gray-200"></div>
								<div class="mt-1.5 h-3 w-44 rounded bg-gray-200"></div>
							</div>
						</div>
					</div>
				{/each}
			</div>
		{:else if bankAccounts.length > 0}
			<div class="space-y-2.5">
				{#each bankAccounts as bank}
					<div class="flex items-center justify-between gap-3 rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5 sm:p-4">
						<div class="flex min-w-0 items-center gap-3">
							<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200/70 bg-white text-[#513BE2] shadow-xs">
								<Icon icon="mdi:bank" class="text-xl" />
							</div>
							<div class="min-w-0">
								<p class="truncate text-sm font-semibold text-[#17161E]">{bank.bankName}</p>
								<p class="truncate font-mono text-xs text-[#6B6878]">{bank.accountNumber} · {bank.accountName}</p>
							</div>
						</div>
						<button
							type="button"
							on:click={() => askRemoveBank(bank)}
							aria-label="Remove {bank.bankName} account {maskAccount(bank.accountNumber)}"
							class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-400 transition hover:bg-red-50 hover:text-red-600"
						>
							<Icon icon="mdi:trash-can-outline" class="text-lg" />
						</button>
					</div>
				{/each}
			</div>
		{:else}
			<div class="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] py-8 text-center">
				<Icon icon="mdi:bank-off" class="mb-1.5 text-3xl text-gray-300" />
				<p class="text-sm font-medium text-[#17161E]">No bank accounts added yet</p>
				<p class="mt-0.5 text-xs text-[#6B6878]">Add a settlement account to withdraw funds from your wallet.</p>
			</div>
		{/if}
	</section>

	<!--
		Payment cards. Card details are entered on Paystack's hosted checkout for
		each payment; no web flow saves a card to the account, so there is nothing
		to list or manage here — just say how card payments work.
	-->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="flex items-start gap-3">
			<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10">
				<Icon icon="mdi:credit-card-lock-outline" class="text-xl" />
			</div>
			<div>
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Payment Cards</h2>
				<p class="mt-0.5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
					You enter your card on Paystack's secure checkout each time you pay for tickets, bookings or a
					subscription. Rondwell never sees or stores your full card number.
				</p>
			</div>
		</div>
	</section>

	<!-- Transactions, refunds & disputes -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-4 flex items-start gap-3">
			<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 sm:h-10 sm:w-10">
				<Icon icon="mdi:scale-balance" class="text-xl" />
			</div>
			<div>
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Transactions & Disputes</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
					Manage escrows, refunds, chargebacks, and tax records tied to your payments.
				</p>
			</div>
		</div>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<SettingsLinkCard
				icon="mdi:safe-square-outline"
				title="Escrows"
				description="Vendor invoice payments held in escrow before release."
				href="/account/escrows?from=payments"
				iconBg="bg-amber-50"
				iconColor="text-amber-600"
			/>
			<SettingsLinkCard
				icon="mdi:cash-refund"
				title="Refunds"
				description="Refunds issued to you for events and bookings."
				href="/account/refunds?from=payments"
				iconBg="bg-orange-50"
				iconColor="text-orange-600"
			/>
			<SettingsLinkCard
				icon="mdi:scale-balance"
				title="Disputes"
				description="Chargebacks raised against your transactions."
				href="/account/disputes?from=payments"
				iconBg="bg-purple-50"
				iconColor="text-purple-600"
			/>
			{#if isOrganizer}
				<SettingsLinkCard
					icon="mdi:receipt-text-outline"
					title="Tax & VAT"
					description="Manage your TIN and download quarterly VAT reports."
					href="/account/tax?from=payments"
					iconBg="bg-blue-50"
					iconColor="text-blue-600"
				/>
			{/if}
		</div>
	</section>
</div>

<!-- Add Bank Modal -->
{#if showAddBankModal}
<div
	use:portal
	use:modal={{ onClose: closeAddBankModal, closeOnEscape: !addingBank, disabled: addingBank, initialFocus: '#pm-bank-search' }}
	class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm"
	role="dialog"
	aria-modal="true"
	aria-labelledby="pm-add-bank-title"
	transition:fade={{ duration: 140 }}
>
<button
	type="button"
	data-modal-backdrop
	tabindex="-1"
	aria-label="Close dialog"
	class="fixed inset-0 cursor-default"
	disabled={addingBank}
	on:click={closeAddBankModal}
></button>
<div
	class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gray-200/80 bg-white shadow-2xl"
	transition:scale={{ duration: 160, start: 0.97 }}
>
	<div class="p-5 sm:p-6">
		<div class="mb-5 flex items-center justify-between">
			<div>
				<h2 id="pm-add-bank-title" class="text-lg font-bold tracking-tight text-[#17161E] sm:text-xl">Add Bank Account</h2>
				<p class="mt-0.5 text-xs text-[#6B6878]">Used for wallet withdrawals and payouts.</p>
			</div>
			<button
				type="button"
				on:click={closeAddBankModal}
				disabled={addingBank}
				aria-label="Close"
				class="flex h-9 w-9 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
			>
				<Icon icon="mdi:close" class="text-lg" />
			</button>
		</div>

		{#if addBankError}
			<p class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 sm:text-sm" role="alert">{addBankError}</p>
		{/if}

		<div class="mb-4">
			<label for="pm-bank-search" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Bank Name</label>
			{#if bankListError}
				<InlineRetry compact class="mb-1.5" message={bankListError} onRetry={loadBankList} />
			{/if}
			<div use:clickOutside={() => (showBankDropdown = false)} class="relative">
				<input
					id="pm-bank-search"
					type="text"
					autocomplete="off"
					bind:value={bankSearchQuery}
					on:focus={() => (showBankDropdown = true)}
					on:input={() => { showBankDropdown = true; selectedBank = null; }}
					on:keydown={handleBankSearchKeydown}
					placeholder="Search for a bank..."
					class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
				/>
				{#if showBankDropdown && filteredBanks.length > 0}
					<div class="absolute z-20 mt-1.5 max-h-52 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-xl">
						{#each filteredBanks as bank}
							<button
								type="button"
								on:click={() => selectBank(bank)}
								class="w-full px-3.5 py-2 text-left text-sm text-[#17161E] transition hover:bg-[#513BE2]/5 hover:text-[#513BE2]"
							>
								{bank.name}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		<div class="mb-4">
			<label for="pm-account-number" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Account Number</label>
			<input
				id="pm-account-number"
				type="text"
				inputmode="numeric"
				bind:value={newAccountNumber}
				on:input={onAccountNumberInput}
				placeholder="0123456789"
				maxlength="10"
				class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 font-mono text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
			/>
		</div>

		<div class="mb-5">
			<label for="pm-account-name" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Account Name</label>
			{#if resolvingAccount}
				<div class="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm text-[#6B6878]">
					<Icon icon="mdi:loading" class="animate-spin text-[#513BE2]" /> Resolving account name...
				</div>
			{:else}
				<input
					id="pm-account-name"
					type="text"
					bind:value={newAccountName}
					placeholder="Will auto-fill when account is resolved"
					readonly
					class="w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-base font-medium text-[#17161E] placeholder:text-gray-400 outline-none sm:text-sm"
				/>
			{/if}
			{#if resolveError}<p class="mt-1.5 text-xs font-medium text-red-600">{resolveError}</p>{/if}
		</div>

		<button
			type="button"
			on:click={handleAddBank}
			disabled={addingBank || !selectedBank || !newAccountNumber.trim() || !newAccountName.trim()}
			class="min-h-[44px] w-full rounded-xl bg-[#17161E] py-3 text-center text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50"
		>
			{addingBank ? 'Adding...' : 'Add Bank Account'}
		</button>
	</div>
</div>
</div>
{/if}

<!-- One dialog for the whole list, driven by `removeTarget`. -->
<ConfirmModal
	open={removeTarget !== null}
	title="Remove this bank account?"
	message={removeTarget
		? `${removeTarget.bankName} ${maskAccount(removeTarget.accountNumber)} (${removeTarget.accountName}) will no longer be available for wallet withdrawals or payouts.`
		: ''}
	detail="Withdrawals already sent to it are not affected. This can't be undone here: the same account number can't be added back afterwards."
	confirmLabel={removingBank ? 'Removing…' : 'Remove account'}
	cancelLabel="Keep account"
	danger
	busy={removingBank}
	errorMessage={removeBankError || null}
	onConfirm={confirmRemoveBank}
	onCancel={cancelRemoveBank}
/>
