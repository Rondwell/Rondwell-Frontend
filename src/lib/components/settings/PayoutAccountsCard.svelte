<script lang="ts">
	/**
	 * Payout bank accounts card, shared by the Speaker, Vendor and Exhibitor
	 * Payment settings (audit P0-2 / P0-3 / P2-14). Extracted from the exhibitor
	 * screen so all three use one implementation.
	 *
	 * Every action is a real, user-scoped payment-service call (no role gate in
	 * `payment/src/api/routes/beneficiary.route.ts`):
	 *   GET    /api/v1/payment/beneficiary/                      → getBankAccounts()
	 *   POST   /api/v1/payment/beneficiary/                      → addBankAccount()
	 *   DELETE /api/v1/payment/beneficiary/:id/                  → removeBankAccount()
	 *   GET    /api/v1/payment/transaction/bank/                 → getBankList()
	 *   POST   /api/v1/payment/transaction/bank/resolve-account/ → resolveBankAccount()
	 * Linking and removing take effect immediately; there is no save step.
	 */
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { modal } from '$lib/actions/modal';
	import {
		addBankAccount,
		getBankAccounts,
		getBankList,
		removeBankAccount,
		resolveBankAccount
	} from '$lib/services/wallet.services';
	import { toast } from '$lib/stores/toast.store';
	import { clickOutside } from '$lib/utils/constant';
	import { financialErrorMessage } from '$lib/utils/financialErrorCopy';
	import { portal } from '$lib/utils/portal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	interface Props {
		/** Line under the card title: what these accounts are used for. */
		description?: string;
		/** Shown when no account is linked yet. */
		emptyDescription?: string;
		/** Subtitle inside the "Link Bank Account" dialog. */
		dialogDescription?: string;
	}

	let {
		description = 'Nigerian bank accounts verified with Paystack. Withdrawals from your Rondwell wallet are paid to these accounts.',
		emptyDescription = 'Link a Nigerian bank account so Rondwell can pay out to you.',
		dialogDescription = 'We verify the account with Paystack before saving it.'
	}: Props = $props();

	const uid = $props.id();

	type BankAccount = {
		id: string;
		bankName: string;
		accountNumber: string;
		accountName: string;
		status: 'ACTIVE' | 'PENDING_REVIEW' | 'BLOCKED';
	};
	type Bank = { name: string; code: string };

	// ─── Saved payout accounts ────────────────────────────────────────────
	let accounts = $state<BankAccount[]>([]);
	let loadingAccounts = $state(true);
	let accountsError = $state('');

	// ─── Paystack bank list (for the picker) ──────────────────────────────
	let banks = $state<Bank[]>([]);
	let banksError = $state('');

	// ─── Add-account form ─────────────────────────────────────────────────
	let showAddModal = $state(false);
	let bankQuery = $state('');
	let showBankDropdown = $state(false);
	let selectedBank = $state<Bank | null>(null);
	let accountNumber = $state('');
	let resolvedName = $state('');
	let resolving = $state(false);
	let resolveError = $state('');
	let adding = $state(false);
	let addError = $state('');

	// ─── Remove confirmation ──────────────────────────────────────────────
	let pendingRemoval = $state<BankAccount | null>(null);
	let removing = $state(false);
	let removeError = $state('');

	const filteredBanks = $derived(
		bankQuery.trim()
			? banks.filter((b) => b.name.toLowerCase().includes(bankQuery.trim().toLowerCase()))
			: banks
	);
	const canSubmit = $derived(
		!adding && !!selectedBank && accountNumber.length === 10 && !!resolvedName.trim()
	);

	const STATUS_META: Record<BankAccount['status'], { label: string; class: string }> = {
		ACTIVE: { label: 'Verified', class: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
		PENDING_REVIEW: { label: 'Pending review', class: 'bg-amber-50 text-amber-700 ring-amber-200' },
		BLOCKED: { label: 'Blocked', class: 'bg-red-50 text-red-700 ring-red-200' }
	};

	onMount(() => {
		void loadAccounts();
		void loadBanks();
	});

	async function loadAccounts() {
		loadingAccounts = true;
		accountsError = '';
		try {
			const result: any = await getBankAccounts();
			const items = Array.isArray(result)
				? result
				: (result?.items ?? result?.data?.items ?? result?.data ?? []);
			accounts = (items as any[]).map((b) => ({
				id: b.id ?? b._id,
				bankName: b.bankName ?? 'Bank',
				accountNumber: b.accountNumber ?? '',
				// P2-08: `verifiedAccountName` is Paystack's canonical name — the
				// user-typed one is audit-only and must never be shown for transfers.
				accountName: b.verifiedAccountName ?? b.accountName ?? '',
				status: (b.status ?? 'ACTIVE') as BankAccount['status']
			}));
		} catch (e: any) {
			accountsError = financialErrorMessage(e);
		} finally {
			loadingAccounts = false;
		}
	}

	async function loadBanks() {
		banksError = '';
		try {
			const result: any = await getBankList();
			const items = Array.isArray(result) ? result : (result?.data ?? []);
			banks = (items as any[])
				.map((b) => ({ name: b.name ?? b.bankName, code: b.code ?? b.bankCode }))
				.filter((b) => b.name && b.code);
			if (banks.length === 0) banksError = 'The bank list is empty right now. Please try again shortly.';
		} catch (e: any) {
			banksError = financialErrorMessage(e);
		}
	}

	function openAddModal() {
		resetForm();
		showAddModal = true;
		if (banks.length === 0) void loadBanks();
	}

	function closeAddModal() {
		if (adding) return;
		showAddModal = false;
	}

	function resetForm() {
		bankQuery = '';
		showBankDropdown = false;
		selectedBank = null;
		accountNumber = '';
		resolvedName = '';
		resolving = false;
		resolveError = '';
		addError = '';
	}

	function selectBank(bank: Bank) {
		selectedBank = bank;
		bankQuery = bank.name;
		showBankDropdown = false;
		resolvedName = '';
		resolveError = '';
		if (accountNumber.length === 10) void resolveAccount();
	}

	function onBankQueryInput() {
		showBankDropdown = true;
		selectedBank = null;
		resolvedName = '';
		resolveError = '';
	}

	function onBankQueryKeydown(event: KeyboardEvent) {
		// Escape closes the open bank list first; the dialog only closes on the next press.
		if (event.key === 'Escape' && showBankDropdown) {
			event.preventDefault();
			showBankDropdown = false;
		}
	}

	function onAccountNumberInput(event: Event) {
		const el = event.currentTarget as HTMLInputElement;
		// Paystack account numbers are 10 digits — drop anything else as it is typed.
		accountNumber = el.value.replace(/\D/g, '').slice(0, 10);
		el.value = accountNumber;
		resolvedName = '';
		resolveError = '';
		if (accountNumber.length === 10 && selectedBank) void resolveAccount();
	}

	async function resolveAccount() {
		if (!selectedBank || accountNumber.length !== 10) return;
		resolving = true;
		resolveError = '';
		resolvedName = '';
		try {
			const result: any = await resolveBankAccount(accountNumber, selectedBank.code);
			resolvedName = result?.accountName ?? result?.account_name ?? '';
			if (!resolvedName) {
				resolveError = 'We could not match that account number to this bank. Please check both.';
			}
		} catch (e: any) {
			resolveError = financialErrorMessage(e);
		} finally {
			resolving = false;
		}
	}

	async function handleAdd() {
		if (!canSubmit || !selectedBank) return;
		adding = true;
		addError = '';
		try {
			await addBankAccount(accountNumber, selectedBank.code, selectedBank.name);
			showAddModal = false;
			resetForm();
			toast.success('Payout account linked.');
			await loadAccounts();
		} catch (e: any) {
			// FE-P2-08 — surfaces BENEFICIARY_NAME_MISMATCH / PENDING_REVIEW etc.
			// with copy the user can act on instead of a raw server string.
			addError = financialErrorMessage(e);
		} finally {
			adding = false;
		}
	}

	function requestRemoval(account: BankAccount) {
		pendingRemoval = account;
		removeError = '';
	}

	async function confirmRemoval() {
		if (!pendingRemoval) return;
		removing = true;
		removeError = '';
		const id = pendingRemoval.id;
		try {
			await removeBankAccount(id);
			accounts = accounts.filter((a) => a.id !== id);
			pendingRemoval = null;
			toast.success('Payout account removed.');
		} catch (e: any) {
			removeError = financialErrorMessage(e);
		} finally {
			removing = false;
		}
	}

	function maskAccountNumber(value: string) {
		if (value.length <= 4) return value;
		return `${'•'.repeat(value.length - 4)}${value.slice(-4)}`;
	}
</script>

<section
	class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
	aria-labelledby="{uid}-title"
>
	<div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-start gap-3">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:h-10 sm:w-10"
			>
				<Icon icon="mdi:bank-outline" class="text-xl" />
			</div>
			<div class="min-w-0">
				<h2 id="{uid}-title" class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">
					Payout Accounts
				</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">{description}</p>
			</div>
		</div>
		<button
			type="button"
			onclick={openAddModal}
			class="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#513BE2] sm:w-auto"
		>
			<Icon icon="mdi:plus" class="text-base" /> Link Bank Account
		</button>
	</div>

	{#if loadingAccounts}
		<div class="space-y-3">
			{#each [1, 2] as skeleton (skeleton)}
				<div class="flex animate-pulse items-center gap-3 rounded-xl border border-gray-100 bg-[#FAFAFC] p-4">
					<div class="h-10 w-10 rounded-xl bg-gray-200"></div>
					<div class="flex-1">
						<div class="h-4 w-28 rounded bg-gray-200"></div>
						<div class="mt-1.5 h-3 w-44 rounded bg-gray-200"></div>
					</div>
				</div>
			{/each}
		</div>
	{:else if accountsError}
		<div class="rounded-xl border border-red-200 bg-red-50 p-4" role="alert">
			<p class="flex items-start gap-2 text-sm font-medium text-red-700">
				<Icon icon="mdi:alert-circle-outline" class="mt-px shrink-0 text-base" />
				<span>{accountsError}</span>
			</p>
			<button
				type="button"
				onclick={loadAccounts}
				class="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100"
			>
				<Icon icon="mdi:refresh" class="text-base" /> Retry
			</button>
		</div>
	{:else if accounts.length > 0}
		<ul class="space-y-2.5">
			{#each accounts as account (account.id)}
				<li
					class="flex items-center justify-between gap-3 rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5 sm:p-4"
				>
					<div class="flex min-w-0 items-center gap-3">
						<div
							class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200/70 bg-white text-[#513BE2] shadow-xs"
						>
							<Icon icon="mdi:bank" class="text-xl" />
						</div>
						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
								<p class="truncate text-sm font-semibold text-[#17161E]">{account.bankName}</p>
								<span
									class="rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ring-1 ring-inset {STATUS_META[
										account.status
									]?.class ?? STATUS_META.ACTIVE.class}"
								>
									{STATUS_META[account.status]?.label ?? account.status}
								</span>
							</div>
							<p class="truncate font-mono text-xs text-[#6B6878]">
								{maskAccountNumber(account.accountNumber)}
								{#if account.accountName}· {account.accountName}{/if}
							</p>
							{#if account.status === 'PENDING_REVIEW'}
								<p class="mt-1 text-[11px] text-amber-700">
									Held for compliance review — payouts cannot target this account until it is approved.
								</p>
							{/if}
						</div>
					</div>
					<button
						type="button"
						onclick={() => requestRemoval(account)}
						aria-label="Remove {account.bankName} account ending {account.accountNumber.slice(-4)}"
						class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-400 transition hover:bg-red-50 hover:text-red-600"
					>
						<Icon icon="mdi:trash-can-outline" class="text-lg" />
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<div
			class="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] px-4 py-8 text-center"
		>
			<Icon icon="mdi:bank-off-outline" class="mb-1.5 text-3xl text-gray-300" />
			<p class="text-sm font-medium text-[#17161E]">No payout account linked yet</p>
			<p class="mt-0.5 max-w-xs text-xs text-[#6B6878]">{emptyDescription}</p>
		</div>
	{/if}

	<p class="mt-4 flex items-start gap-1.5 text-xs text-[#6B6878]">
		<Icon icon="mdi:information-outline" class="mt-px shrink-0 text-sm" />
		<span>Linking or removing an account takes effect immediately; there is no separate save step.</span>
	</p>
</section>

<!-- ── Link bank account dialog ────────────────────────────────────────── -->
{#if showAddModal}
	<div
		use:portal
		use:modal={{
			onClose: closeAddModal,
			closeOnEscape: !adding,
			initialFocus: '[data-autofocus]',
			disabled: adding
		}}
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="{uid}-add-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close dialog"
			disabled={adding}
			onclick={closeAddModal}
		></button>

		<div
			class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-gray-200/80 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
		>
			<div class="mx-auto mb-3 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="mb-5 flex items-start justify-between gap-3">
				<div>
					<h2 id="{uid}-add-title" class="text-lg font-bold tracking-tight text-[#17161E] sm:text-xl">
						Link Bank Account
					</h2>
					<p class="mt-0.5 text-xs text-[#6B6878]">{dialogDescription}</p>
				</div>
				<button
					type="button"
					onclick={closeAddModal}
					aria-label="Close"
					disabled={adding}
					class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
				>
					<Icon icon="mdi:close" class="text-lg" />
				</button>
			</div>

			{#if addError}
				<p
					class="mb-4 flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
					role="alert"
				>
					<Icon icon="mdi:alert-circle-outline" class="mt-px shrink-0 text-sm" />
					<span>{addError}</span>
				</p>
			{/if}

			<!-- Bank picker -->
			<div class="mb-4">
				<label for="{uid}-bank-search" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">
					Bank
				</label>
				<div use:clickOutside={() => (showBankDropdown = false)} class="relative">
					<input
						id="{uid}-bank-search"
						data-autofocus
						type="text"
						autocomplete="off"
						bind:value={bankQuery}
						onfocus={() => (showBankDropdown = true)}
						oninput={onBankQueryInput}
						onkeydown={onBankQueryKeydown}
						disabled={adding}
						placeholder="Search for your bank..."
						role="combobox"
						aria-expanded={showBankDropdown && filteredBanks.length > 0}
						aria-controls={showBankDropdown && filteredBanks.length > 0 ? `${uid}-bank-options` : undefined}
						aria-autocomplete="list"
						class="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-[#17161E] outline-none transition placeholder:text-gray-400 focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 disabled:opacity-60"
					/>
					{#if showBankDropdown && filteredBanks.length > 0}
						<ul
							id="{uid}-bank-options"
							class="absolute z-20 mt-1.5 max-h-52 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-xl"
						>
							{#each filteredBanks.slice(0, 60) as bank (bank.code + bank.name)}
								<li>
									<button
										type="button"
										onclick={() => selectBank(bank)}
										class="min-h-[40px] w-full px-3.5 py-2 text-left text-sm text-[#17161E] transition hover:bg-[#513BE2]/5 hover:text-[#513BE2]"
									>
										{bank.name}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
				{#if banksError}
					<p class="mt-1.5 flex items-center gap-2 text-xs font-medium text-red-600">
						<span>{banksError}</span>
						<button
							type="button"
							onclick={loadBanks}
							class="shrink-0 rounded-lg px-1.5 py-0.5 font-semibold text-[#513BE2] underline underline-offset-2"
						>
							Retry
						</button>
					</p>
				{:else if showBankDropdown && bankQuery.trim() && filteredBanks.length === 0}
					<p class="mt-1.5 text-xs text-[#6B6878]">No bank matches “{bankQuery}”.</p>
				{/if}
			</div>

			<!-- Account number -->
			<div class="mb-4">
				<label for="{uid}-account-number" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">
					Account Number
				</label>
				<input
					id="{uid}-account-number"
					type="text"
					inputmode="numeric"
					autocomplete="off"
					maxlength="10"
					value={accountNumber}
					oninput={onAccountNumberInput}
					disabled={adding}
					placeholder="0123456789"
					class="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 font-mono text-sm text-[#17161E] outline-none transition placeholder:text-gray-400 focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 disabled:opacity-60"
				/>
				<p class="mt-1.5 text-[11px] text-[#6B6878]">
					10 digits. We resolve the account name automatically once a bank is selected.
				</p>
			</div>

			<!-- Resolved account name -->
			<div class="mb-5">
				<span class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Account Name</span>
				{#if resolving}
					<p
						class="flex min-h-[44px] items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm text-[#6B6878]"
					>
						<Icon icon="mdi:loading" class="animate-spin text-[#513BE2]" /> Verifying with Paystack...
					</p>
				{:else if resolvedName}
					<p
						class="flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800"
					>
						<Icon icon="mdi:check-circle-outline" class="shrink-0 text-base" />
						{resolvedName}
					</p>
				{:else}
					<p
						class="flex min-h-[44px] items-center rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm text-gray-400"
					>
						Select a bank and enter 10 digits
					</p>
				{/if}
				{#if resolveError}
					<p class="mt-1.5 text-xs font-medium text-red-600" role="alert">{resolveError}</p>
				{/if}
			</div>

			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					onclick={closeAddModal}
					disabled={adding}
					class="min-h-[44px] rounded-xl bg-gray-100 px-4 py-2.5 text-sm font-medium text-[#17161E] transition hover:bg-gray-200 disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={handleAdd}
					disabled={!canSubmit}
					class="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50"
				>
					{#if adding}
						<Icon icon="mdi:loading" class="animate-spin text-base" />
					{/if}
					{adding ? 'Linking...' : 'Link Account'}
				</button>
			</div>
		</div>
	</div>
{/if}

<ConfirmModal
	open={!!pendingRemoval}
	title="Remove this payout account?"
	message={pendingRemoval
		? `${pendingRemoval.bankName} · ${maskAccountNumber(pendingRemoval.accountNumber)} will no longer be available for wallet withdrawals.`
		: ''}
	detail="You can link it again at any time. Payouts already in flight are not affected."
	confirmLabel="Remove account"
	danger
	busy={removing}
	errorMessage={removeError || null}
	onConfirm={confirmRemoval}
	onCancel={() => {
		if (removing) return;
		pendingRemoval = null;
		removeError = '';
	}}
/>
