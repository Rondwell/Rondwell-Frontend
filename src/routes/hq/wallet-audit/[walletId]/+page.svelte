<!--
	FE-P3-09 (NEW-9.1) — Wallet audit log: per-wallet detail.

	Renders the hash-chained ledger entries for a wallet with previousHash /
	entryHash visible. The "Verify chain" CTA hits
	POST /api/v1/payment/admin/wallet/:walletId/audit/verify?fromGenesis=true
	and surfaces VERIFIED / TAMPERED state.

	P0-4 — the page is now wired to the real response contract: rows come from
	`data.entries` (not `data.items`), the integrity badge is derived from the
	verifier checkpoint, pagination keys off `nextCursor`, and each row shows
	the ledger's own `direction` + `reason` instead of a `type` field that the
	backend has never returned.
-->
<script lang="ts">
	import { page } from '$app/stores';
	import {
		getWalletAudit,
		verifyWalletAuditChain,
		type WalletAuditEntry,
		type WalletAuditVerifier,
		type WalletChainVerifyResult,
	} from '$lib/services/wallet.services';
	import { formatMoney } from '$lib/utils/money';
	import { COMMON_TIMEZONES, getBrowserTz } from '$lib/utils/tz';
	import { clickOutside } from '$lib/utils/constant';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	$: walletId = $page.params.walletId ?? '';

	let entries: WalletAuditEntry[] = [];
	let nextCursor: string | null = null;
	let hasMore = false;
	let loading = true;
	let loadingMore = false;
	let loadError = '';
	let chainStatus: 'VERIFIED' | 'TAMPERED' | 'UNKNOWN' = 'UNKNOWN';
	let verifier: WalletAuditVerifier | null = null;
	let verifying = false;
	let verifyError = '';
	let verifyResult: WalletChainVerifyResult | null = null;

	/** The break the last sweep recorded, if any. */
	$: verifierError = verifier?.lastError ?? null;

	let from = '';
	let to = '';
	let timezone = getBrowserTz();
	let showTzDropdown = false;

	onMount(async () => {
		await load();
	});

	async function load(cursor: string | null = null) {
		// Never fire a request at `/wallet//audit` — say so instead.
		if (!walletId) {
			loadError = 'Missing wallet id in URL.';
			loading = false;
			loadingMore = false;
			return;
		}
		if (cursor) loadingMore = true;
		else loading = true;
		loadError = '';
		try {
			const result = await getWalletAudit(walletId, {
				cursor,
				limit: 50,
				from: from || undefined,
				to: to || undefined,
				tz: timezone,
			});
			if (cursor) entries = [...entries, ...result.entries];
			else entries = result.entries;
			nextCursor = result.nextCursor;
			hasMore = result.hasMore;
			chainStatus = result.chainStatus;
			verifier = result.verifier;
		} catch (e: any) {
			loadError = e?.message ?? 'Failed to load audit entries.';
		} finally {
			loading = false;
			loadingMore = false;
		}
	}

	async function runVerify() {
		if (!walletId) {
			verifyError = 'Missing wallet id in URL.';
			return;
		}
		verifying = true;
		verifyError = '';
		verifyResult = null;
		try {
			verifyResult = await verifyWalletAuditChain(walletId, true);
			chainStatus = verifyResult.status;
			// The sweep rewrites the checkpoint row — re-read it so the
			// "last verified" panel is not left showing the pre-sweep state.
			await load();
		} catch (e: any) {
			verifyError = e?.message ?? 'Failed to verify chain.';
		} finally {
			verifying = false;
		}
	}

	function fmtDate(iso?: string | null): string {
		if (!iso) return '—';
		try {
			const d = new Date(iso);
			if (Number.isNaN(d.getTime())) return String(iso);
			return d.toLocaleString(undefined, { timeZone: timezone });
		} catch {
			return String(iso);
		}
	}

	function shortHash(h?: string | null): string {
		if (!h) return '—';
		return h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h;
	}

	function fmtReason(reason: string): string {
		return reason ? reason.replace(/_/g, ' ') : '—';
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && showTzDropdown) {
			showTzDropdown = false;
		}
	}
</script>

<svelte:head>
	<title>Audit · {walletId} · HQ</title>
</svelte:head>

<svelte:window on:keydown={handleWindowKeydown} />

<div class="mx-auto max-w-6xl p-4 sm:p-6">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-xl font-bold sm:text-2xl">Wallet audit</h1>
			<p class="mt-0.5 text-xs break-all text-gray-500">{walletId || 'No wallet id in URL'}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if chainStatus === 'VERIFIED'}
				<span class="rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700">
					<Icon icon="mdi:shield-check" class="inline text-sm" /> Chain integrity: ✓ Verified
				</span>
			{:else if chainStatus === 'TAMPERED'}
				<span class="rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-700">
					<Icon icon="mdi:shield-alert" class="inline text-sm" /> Chain integrity: ✗ Tampered
				</span>
			{:else}
				<span
					class="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700"
					title="No verifier checkpoint exists for this wallet yet — the hourly sweep has not reached it."
				>
					<Icon icon="mdi:shield-outline" class="inline text-sm" /> Chain integrity: never verified
				</span>
			{/if}
			<button
				type="button"
				on:click={runVerify}
				disabled={verifying || !walletId}
				class="min-h-[44px] rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-40 sm:min-h-0"
			>
				{verifying ? 'Verifying…' : 'Verify chain'}
			</button>
		</div>
	</div>

	<!--
		Verifier checkpoint — an admin auditing a hash chain needs to know when
		it was last swept and, if it broke, exactly where.
	-->
	<div class="mb-4 rounded-xl border bg-white p-3">
		<div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
			<div>
				<span class="text-gray-500">Last verified</span>
				<span class="ml-1 font-medium text-gray-800">{fmtDate(verifier?.lastVerifiedAt)}</span>
			</div>
			<div class="min-w-0">
				<span class="text-gray-500">Verified anchor</span>
				<span class="ml-1 font-mono text-[10px] text-gray-800" title={verifier?.lastVerifiedHash ?? undefined}>
					{shortHash(verifier?.lastVerifiedHash)}
				</span>
			</div>
			<div class="min-w-0">
				<span class="text-gray-500">Last verified entry</span>
				<span class="ml-1 font-mono text-[10px] text-gray-800" title={verifier?.lastVerifiedEntryId ?? undefined}>
					{shortHash(verifier?.lastVerifiedEntryId)}
				</span>
			</div>
		</div>
		{#if !verifier}
			<p class="mt-2 text-[11px] text-gray-500">
				No verifier checkpoint exists for this wallet yet, so its integrity is unknown rather than
				clean. Run "Verify chain" to walk it from genesis now.
			</p>
		{/if}
		{#if verifierError}
			<div class="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-[11px] text-red-800">
				<p class="font-medium">
					Verifier break recorded {fmtDate(verifierError.observedAt)}
				</p>
				<p class="mt-0.5">
					Entry <span class="font-mono">{verifierError.entryId ?? '—'}</span>
				</p>
				<p class="mt-0.5 break-all">
					Expected <span class="font-mono">{shortHash(verifierError.expectedHash)}</span> · stored
					<span class="font-mono">{shortHash(verifierError.storedHash)}</span>
				</p>
			</div>
		{/if}
	</div>

	<!-- Filters -->
	<div class="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3">
		<div>
			<label class="mb-1 block text-[10px] font-medium text-gray-500" for="from">From</label>
			<input
				id="from"
				type="datetime-local"
				bind:value={from}
				class="rounded-md border border-gray-200 px-2 py-1 text-xs"
			/>
		</div>
		<div>
			<label class="mb-1 block text-[10px] font-medium text-gray-500" for="to">To</label>
			<input
				id="to"
				type="datetime-local"
				bind:value={to}
				class="rounded-md border border-gray-200 px-2 py-1 text-xs"
			/>
		</div>
		<div use:clickOutside={() => (showTzDropdown = false)} class="relative">
			<button
				type="button"
				aria-haspopup="menu"
				aria-expanded={showTzDropdown}
				aria-label="Change timezone (currently {timezone})"
				on:click={() => (showTzDropdown = !showTzDropdown)}
				class="flex min-h-[44px] items-center gap-1 rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-600 sm:min-h-0"
			>
				<Icon icon="mdi:earth" class="text-sm" />
				{timezone}
			</button>
			{#if showTzDropdown}
				<div
					role="menu"
					aria-label="Timezone"
					class="absolute z-20 mt-1 max-h-72 w-56 overflow-auto rounded-lg border bg-white shadow-lg"
				>
					{#each COMMON_TIMEZONES as tz (tz.value)}
						<button
							type="button"
							role="menuitem"
							on:click={() => {
								timezone = tz.value;
								showTzDropdown = false;
							}}
							class="block w-full px-3 py-2 text-left text-xs hover:bg-gray-50 {timezone === tz.value
								? 'font-medium text-pink-600'
								: ''}">{tz.label}</button
						>
					{/each}
				</div>
			{/if}
		</div>
		<button
			type="button"
			on:click={() => load()}
			class="min-h-[44px] rounded-md bg-gray-900 px-3 py-1.5 text-xs font-medium text-white sm:min-h-0"
			>Apply</button
		>
	</div>

	{#if verifyResult}
		<div
			class="mb-3 rounded-md border {verifyResult.status === 'VERIFIED'
				? 'border-emerald-200 bg-emerald-50 text-emerald-800'
				: 'border-red-200 bg-red-50 text-red-800'} p-3 text-xs"
		>
			Verifier walked {verifyResult.entriesChecked} entries — {verifyResult.status}
			{#if verifyResult.status === 'TAMPERED' && verifyResult.breakAtEntryId}
				· first divergence at entry <span class="font-mono">{verifyResult.breakAtEntryId}</span>
			{/if}
		</div>
	{/if}
	{#if verifyError}
		<div class="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
			{verifyError}
		</div>
	{/if}
	{#if loadError}
		<div class="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
			<span>{loadError}</span>
			{#if walletId}
				<button
					type="button"
					on:click={() => load()}
					class="min-h-[36px] rounded-md border border-red-200 bg-white px-2 py-1 font-medium text-red-700"
					>Retry</button
				>
			{/if}
		</div>
	{/if}

	{#if loading}
		<div class="space-y-2">
			{#each [1, 2, 3, 4, 5] as n (n)}
				<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>
			{/each}
		</div>
	{:else if entries.length === 0}
		<div class="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed">
			<Icon icon="mdi:database-search-outline" class="mb-2 text-3xl text-gray-300" />
			<p class="text-sm text-gray-500">No audit entries for this filter.</p>
		</div>
	{:else}
		<div class="overflow-hidden rounded-xl border bg-white">
			<div class="table-scroll">
				<table class="w-full min-w-[900px] text-xs">
					<thead class="bg-gray-50 text-gray-500">
						<tr>
							<th class="px-3 py-2 text-left font-medium">Date</th>
							<th class="px-3 py-2 text-left font-medium">Direction</th>
							<th class="px-3 py-2 text-left font-medium">Reason</th>
							<th class="px-3 py-2 text-right font-medium">Amount</th>
							<th class="px-3 py-2 text-right font-medium">Balance after</th>
							<th class="px-3 py-2 text-left font-medium">Previous hash</th>
							<th class="px-3 py-2 text-left font-medium">Entry hash</th>
						</tr>
					</thead>
					<tbody>
						{#each entries as e (e.id)}
							<tr class="border-t hover:bg-gray-50">
								<td class="px-3 py-2 whitespace-nowrap">
									{fmtDate(e.createdAt)}
									{#if e.seq != null}
										<span class="ml-1 text-[10px] text-gray-400">#{e.seq}</span>
									{/if}
								</td>
								<td class="px-3 py-2">
									{#if e.direction === 'CREDIT'}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
										>
											<Icon icon="mdi:arrow-down-left" class="text-xs" /> Credit
										</span>
									{:else if e.direction === 'DEBIT'}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700"
										>
											<Icon icon="mdi:arrow-up-right" class="text-xs" /> Debit
										</span>
									{:else}
										<span class="text-gray-400">—</span>
									{/if}
								</td>
								<td class="px-3 py-2">
									<span class="text-gray-800">{fmtReason(e.reason)}</span>
									{#if e.bucket && e.bucket !== 'BALANCE'}
										<span
											class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600"
											title="Wallet pool this leg moved">{e.bucket.replace(/_/g, ' ')}</span
										>
									{/if}
								</td>
								<td
									class="px-3 py-2 text-right font-medium whitespace-nowrap {e.direction === 'DEBIT'
										? 'text-red-700'
										: e.direction === 'CREDIT'
											? 'text-emerald-700'
											: 'text-gray-700'}"
								>
									{e.direction === 'DEBIT' ? '−' : e.direction === 'CREDIT' ? '+' : ''}{formatMoney(
										e.amountKobo,
										e.currency
									)}
								</td>
								<td class="px-3 py-2 text-right whitespace-nowrap"
									>{formatMoney(e.balanceAfterKobo, e.currency)}</td
								>
								<td class="px-3 py-2 font-mono text-[10px]" title={e.previousHash}
									>{shortHash(e.previousHash)}</td
								>
								<td class="px-3 py-2 font-mono text-[10px]" title={e.entryHash}
									>{shortHash(e.entryHash)}</td
								>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>

		{#if hasMore}
			<div class="mt-3 flex justify-center">
				<button
					type="button"
					on:click={() => load(nextCursor)}
					disabled={loadingMore}
					class="min-h-[44px] rounded-md bg-gray-100 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-200 disabled:opacity-40 sm:min-h-0"
				>
					{loadingMore ? 'Loading…' : 'Load more'}
				</button>
			</div>
		{/if}
	{/if}
</div>
