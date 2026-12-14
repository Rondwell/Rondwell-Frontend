<script lang="ts">
	/**
	 * FE-P1-15 (FA-10.3) — Custom callback domains management panel.
	 *
	 * Organizers running events on their own subdomain (events.acme.com)
	 * need to redirect attendees back to that domain after a Paystack /
	 * Flutterwave checkout. The backend extends the callback URL allow-list
	 * for any *verified* domain owned by an organizer — this panel is the
	 * UX that lets them register one, prove ownership via DNS TXT record,
	 * and remove old entries.
	 *
	 * Flow:
	 *   1. User submits `events.example.com`.
	 *   2. Server returns `{ challengeToken, dnsRecord: { name, type, value } }`.
	 *   3. User publishes the TXT record at their DNS provider.
	 *   4. User clicks Verify — server resolves the record and flips
	 *      `verified=true` if it matches.
	 */
	import {
		addCallbackDomain,
		listCallbackDomains,
		removeCallbackDomain,
		validateCallbackDomain,
		verifyCallbackDomain,
		type AddCallbackDomainResponse,
		type CallbackDomainEntry,
	} from '$lib/services/callbackDomain.services';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	let domains: CallbackDomainEntry[] = [];
	let loading = true;
	let loadError = '';

	let newDomain = '';
	let formError = '';
	let adding = false;
	let pendingChallenge: AddCallbackDomainResponse | null = null;

	let verifying = '';
	let verifyError = '';
	let removing = '';

	// Removal is confirmed first: dropping a *verified* domain takes it straight
	// off the payment service's callback allow-list, so checkouts that point
	// buyers back at it start getting rejected. One dialog for the whole list,
	// driven by `pendingRemoval` — never one per row.
	//
	// `as` rather than a `: CallbackDomainEntry | null` annotation on purpose:
	// with a bare `= null` initialiser, control-flow analysis pins the type to
	// `null` for every later read in this scope (every assignment lives inside a
	// handler), and `pendingRemoval.verified` stops compiling.
	let pendingRemoval = null as CallbackDomainEntry | null;
	let removeError = '';

	onMount(async () => {
		await refresh();
	});

	async function refresh() {
		loading = true;
		loadError = '';
		try {
			domains = await listCallbackDomains();
		} catch (e: any) {
			loadError = e?.message ?? 'Failed to load domains';
		} finally {
			loading = false;
		}
	}

	async function handleAdd() {
		formError = '';
		const validationErr = validateCallbackDomain(newDomain);
		if (validationErr) {
			formError = validationErr;
			return;
		}
		adding = true;
		try {
			pendingChallenge = await addCallbackDomain(newDomain.trim().toLowerCase());
			newDomain = '';
			await refresh();
		} catch (e: any) {
			formError = e?.message ?? 'Failed to add domain';
		} finally {
			adding = false;
		}
	}

	async function handleVerify(domain: string) {
		verifying = domain;
		verifyError = '';
		try {
			await verifyCallbackDomain(domain);
			pendingChallenge = null;
			await refresh();
		} catch (e: any) {
			verifyError = e?.message ?? 'DNS record not found yet — give propagation a few minutes.';
		} finally {
			verifying = '';
		}
	}

	function requestRemove(entry: CallbackDomainEntry) {
		pendingRemoval = entry;
		removeError = '';
	}

	function closeRemove() {
		if (removing) return;
		pendingRemoval = null;
		removeError = '';
	}

	async function confirmRemove() {
		const target = pendingRemoval;
		if (!target || removing) return;
		removing = target.domain;
		removeError = '';
		try {
			await removeCallbackDomain(target.domain);
			pendingRemoval = null;
			toast.success(`${target.domain} removed from your callback domains.`);
			await refresh();
		} catch (e: any) {
			// Stays in the dialog so the row is still in front of the user.
			removeError = e?.message ?? 'Failed to remove domain';
		} finally {
			removing = '';
		}
	}

	// A domain only reaches the payment allow-list once it is verified; an
	// unverified entry is invisible to the rest of the platform, so removing it
	// breaks nothing and should not be dressed up as if it does.
	$: removeTitle = pendingRemoval ? `Remove ${pendingRemoval.domain}?` : '';
	$: removeMessage = !pendingRemoval
		? ''
		: pendingRemoval.verified
			? `Rondwell will stop accepting ${pendingRemoval.domain} as a checkout redirect. Within about a minute, any new ticket purchase that sends buyers back to that domain is rejected before payment starts.`
			: `${pendingRemoval.domain} was never verified, so nothing uses it yet — checkout redirects to it are already being rejected.`;
	$: removeDetail = !pendingRemoval
		? ''
		: pendingRemoval.verified
			? 'Purchases already in progress still redirect normally. You can add the domain back, but you will have to publish a new DNS TXT record and verify it again.'
			: 'The DNS TXT record you were given is discarded. Adding the domain back issues a new record you will need to publish.';

	let copiedField: 'name' | 'value' | '' = '';

	async function copyToClipboard(value: string, field?: 'name' | 'value') {
		try {
			await navigator.clipboard.writeText(value);
			if (field) {
				copiedField = field;
				setTimeout(() => (copiedField = ''), 1800);
			}
		} catch (e) {
			// Clipboard access can be blocked; the record stays visible to copy by hand.
			reportNonFatal('settings-callback-domains:copy', e, { field });
			toast.error("Couldn't copy. Select the value and copy it manually.");
		}
	}

	function formatDate(iso: string | null | undefined): string {
		if (!iso) return '—';
		try {
			return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
		} catch {
			return '—';
		}
	}
</script>

<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
	<div class="mb-5 flex items-start gap-3">
		<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10">
			<Icon icon="mdi:web" class="text-xl" />
		</div>
		<div class="min-w-0 flex-1">
			<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Custom Callback Domains</h2>
			<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
				Redirect attendees back to your own subdomain after checkout. Verified domains are added to
				Rondwell's payment callback allow-list automatically.
			</p>
		</div>
	</div>

	{#if loadError}
		<p class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 sm:text-sm">{loadError}</p>
	{/if}

	<!-- Add domain form -->
	<div class="mb-5 rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-4">
		<h3 class="mb-1 text-xs font-semibold text-[#17161E] sm:text-sm">Add a new domain</h3>
		<p class="mb-3 text-xs text-[#6B6878]">
			Enter the hostname only — no URL scheme or path. Example:
			<code class="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#513BE2]">events.example.com</code>
		</p>
		<div class="flex flex-col gap-2.5 sm:flex-row">
			<input
				type="text"
				bind:value={newDomain}
				placeholder="events.example.com"
				class="flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 font-mono text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
			/>
			<button
				type="button"
				on:click={handleAdd}
				disabled={adding || !newDomain.trim()}
				class="min-h-[42px] w-full rounded-xl bg-[#17161E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:w-auto"
			>
				{adding ? 'Adding…' : 'Add Domain'}
			</button>
		</div>
		{#if formError}
			<p class="mt-2 text-xs font-medium text-red-600">{formError}</p>
		{/if}
	</div>

	<!-- Pending DNS challenge (shows the TXT record to publish) -->
	{#if pendingChallenge}
		<div class="mb-5 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
			<div class="mb-2.5 flex items-center gap-2">
				<Icon icon="mdi:dns-outline" class="shrink-0 text-xl text-amber-600" />
				<h3 class="text-sm font-bold text-amber-950">Verify ownership of {pendingChallenge.domain}</h3>
			</div>
			<p class="mb-3 text-xs leading-relaxed text-amber-900/80 sm:text-sm">
				Publish this TXT record at your DNS provider, then click <strong>Verify now</strong> below. DNS
				propagation can take a few minutes.
			</p>
			<div class="space-y-2">
				<div class="rounded-xl border border-amber-200/70 bg-white p-3 font-mono text-xs">
					<div class="flex items-center justify-between gap-2">
						<span class="font-sans text-[11px] font-semibold text-[#6B6878] uppercase">Name</span>
						<button
							type="button"
							on:click={() => copyToClipboard(pendingChallenge?.dnsRecord.name ?? '', 'name')}
							class="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#513BE2] hover:underline"
						>
							<Icon icon={copiedField === 'name' ? 'mdi:check' : 'mdi:content-copy'} class="text-sm" />
							{copiedField === 'name' ? 'Copied' : 'Copy'}
						</button>
					</div>
					<p class="mt-1 break-all text-[#17161E]">{pendingChallenge.dnsRecord.name}</p>
				</div>
				<div class="rounded-xl border border-amber-200/70 bg-white p-3 font-mono text-xs">
					<span class="font-sans text-[11px] font-semibold text-[#6B6878] uppercase">Type</span>
					<p class="mt-1 text-[#17161E]">{pendingChallenge.dnsRecord.type}</p>
				</div>
				<div class="rounded-xl border border-amber-200/70 bg-white p-3 font-mono text-xs">
					<div class="flex items-center justify-between gap-2">
						<span class="font-sans text-[11px] font-semibold text-[#6B6878] uppercase">Value</span>
						<button
							type="button"
							on:click={() => copyToClipboard(pendingChallenge?.dnsRecord.value ?? '', 'value')}
							class="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#513BE2] hover:underline"
						>
							<Icon icon={copiedField === 'value' ? 'mdi:check' : 'mdi:content-copy'} class="text-sm" />
							{copiedField === 'value' ? 'Copied' : 'Copy'}
						</button>
					</div>
					<p class="mt-1 break-all text-[#17161E]">{pendingChallenge.dnsRecord.value}</p>
				</div>
			</div>
			<div class="mt-3.5 flex flex-col gap-2 sm:flex-row sm:items-center">
				<button
					type="button"
					on:click={() => handleVerify(pendingChallenge?.domain ?? '')}
					disabled={verifying === pendingChallenge?.domain}
					class="min-h-[38px] rounded-xl bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
				>
					{verifying === pendingChallenge?.domain ? 'Checking DNS…' : 'Verify now'}
				</button>
				<button
					type="button"
					on:click={() => (pendingChallenge = null)}
					class="min-h-[38px] rounded-xl border border-amber-300 bg-white px-4 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
				>
					I'll verify later
				</button>
			</div>
			{#if verifyError}
				<p class="mt-2 text-xs font-medium text-red-600">{verifyError}</p>
			{/if}
		</div>
	{/if}

	<!-- Existing domains list -->
	<div class="overflow-hidden rounded-xl border border-gray-200/80 bg-[#FAFAFC]">
		<div class="border-b border-gray-200/70 bg-white px-4 py-3">
			<h3 class="text-xs font-semibold tracking-wider text-[#6B6878] uppercase">Your Domains</h3>
		</div>
		{#if loading}
			<div class="space-y-2 p-4">
				{#each [1, 2] as _}
					<div class="h-12 animate-pulse rounded-xl bg-gray-200/60"></div>
				{/each}
			</div>
		{:else if domains.length === 0}
			<div class="flex flex-col items-center gap-2 p-8 text-center text-sm text-[#6B6878]">
				<Icon icon="mdi:web" class="text-3xl text-gray-300" />
				<p class="font-medium text-[#17161E]">No custom domains yet.</p>
				<p class="text-xs">Until you add one, callbacks fall back to <code class="rounded bg-white px-1.5 py-0.5 font-mono">*.rondwell.com</code>.</p>
			</div>
		{:else}
			<div class="divide-y divide-gray-100">
				{#each domains as d}
					<div class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-2">
								<p class="truncate font-mono text-sm font-semibold text-[#17161E]">{d.domain}</p>
								{#if d.verified}
									<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
										<Icon icon="mdi:check-circle" class="text-xs" /> Verified
									</span>
								{:else}
									<span class="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
										<Icon icon="mdi:clock-outline" class="text-xs" /> Pending DNS
									</span>
								{/if}
							</div>
							<p class="mt-0.5 text-xs text-[#6B6878]">
								{#if d.verified}
									Verified {formatDate(d.verifiedAt)}
								{:else}
									Issued {formatDate(d.challengeIssuedAt)}
								{/if}
							</p>
						</div>
						<div class="flex w-full items-center gap-2 sm:w-auto">
							{#if !d.verified}
								<button
									type="button"
									on:click={() => handleVerify(d.domain)}
									disabled={verifying === d.domain}
									class="min-h-[38px] flex-1 rounded-xl bg-[#17161E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50 sm:flex-none"
								>
									{verifying === d.domain ? 'Checking…' : 'Verify'}
								</button>
							{/if}
							<button
								type="button"
								on:click={() => requestRemove(d)}
								disabled={removing === d.domain}
								class="min-h-[38px] flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17161E] hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 sm:flex-none"
							>
								{removing === d.domain ? 'Removing…' : 'Remove'}
							</button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</section>

<ConfirmModal
	open={!!pendingRemoval}
	title={removeTitle}
	message={removeMessage}
	detail={removeDetail}
	confirmLabel="Remove domain"
	tone={pendingRemoval?.verified ? 'danger' : 'warning'}
	busy={!!removing}
	errorMessage={removeError || null}
	onConfirm={confirmRemove}
	onCancel={closeRemove}
/>
