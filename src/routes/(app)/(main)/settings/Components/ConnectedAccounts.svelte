<script lang="ts">
	/**
	 * Connected calendar & conferencing accounts.
	 *
	 * ── What this is for ────────────────────────────────────────────────────
	 *
	 * Connecting Google, Microsoft or Zoom lets Rondwell write an event straight
	 * into an organizer's calendar and — once meeting provisioning ships — create
	 * the meeting room for them instead of asking them to paste a link.
	 *
	 * ── Design ──────────────────────────────────────────────────────────────
	 *
	 * Matches the other settings sections: `mb-12 border-t pt-12` wrapper, an
	 * `text-lg font-semibold` heading, and `rounded-xl border bg-white` cards.
	 * Each provider is one row, so the list reads at a glance and the state —
	 * connected, needs reconnecting, unavailable on this deployment — is on the
	 * row rather than hidden in a modal.
	 *
	 * The three states that are easy to get wrong and are handled explicitly:
	 *
	 *   - **Not configured on this deployment.** The OAuth credentials are
	 *     optional server config, so a provider may genuinely have none. The row
	 *     is disabled with an explanation instead of offering a button that 503s.
	 *   - **Connected but expired.** A refresh fails when the user revokes access
	 *     at the provider. The row says "reconnect needed" rather than silently
	 *     looking fine while writing nothing.
	 *   - **Returning from the consent screen.** The callback redirects back here
	 *     with `?integration=…&status=…`, which is read once and cleared from the
	 *     URL so a refresh does not re-toast.
	 */
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { replaceState } from '$app/navigation';
	import { browser } from '$app/environment';
	import {
		connectIntegration,
		disconnectIntegration,
		listIntegrations,
		type IntegrationEntry,
		type IntegrationPlatform
	} from '$lib/services/integration.services';
	import { toast } from '$lib/stores/toast.store';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';

	interface ProviderMeta {
		id: IntegrationPlatform;
		label: string;
		description: string;
		icon: string;
		color: string;
	}

	const PROVIDERS: ProviderMeta[] = [
		{
			id: 'GOOGLE',
			label: 'Google Calendar',
			description: 'Add events to your calendar and create Google Meet links automatically.',
			icon: 'logos:google-calendar',
			color: '#4285F4'
		},
		{
			id: 'OUTLOOK',
			label: 'Microsoft 365',
			description: 'Outlook calendar, plus Microsoft Teams meeting links.',
			icon: 'logos:microsoft-icon',
			color: '#0078D4'
		},
		{
			id: 'ZOOM',
			label: 'Zoom',
			description: 'Create Zoom meetings for your events and import attendance afterwards.',
			icon: 'logos:zoom-icon',
			color: '#2D8CFF'
		}
	];

	let integrations: IntegrationEntry[] = [];
	let available: Record<string, boolean> = {};
	let loading = true;
	let loadError = '';
	let busy: string | null = null;

	/**
	 * Disconnect is confirmed in-app. What the server does differs by provider:
	 * Google and Zoom tokens are revoked at the provider, Microsoft has no
	 * revocation endpoint, and in every case the stored link is deleted while
	 * calendar entries and meeting links already created are left in place.
	 */
	let disconnectTarget: { provider: ProviderMeta; entry: IntegrationEntry } | null = null;
	let disconnecting = false;
	let disconnectError = '';

	const DISCONNECT_COPY: Record<IntegrationPlatform, { message: string; detail: string }> = {
		GOOGLE: {
			message:
				'Rondwell stops adding your events to Google Calendar, deletes its stored access and asks Google to revoke it.',
			detail: 'Calendar entries and meeting links that were already created stay as they are.'
		},
		OUTLOOK: {
			message: 'Rondwell stops adding your events to your Outlook calendar and deletes its stored access.',
			detail:
				"Microsoft doesn't let apps revoke their own access, so also remove Rondwell under App permissions in your Microsoft account. Existing calendar entries and meeting links stay as they are."
		},
		ZOOM: {
			message:
				'Rondwell can no longer create Zoom meetings for you. It deletes its stored access and asks Zoom to revoke it.',
			detail: 'Meeting links already added to your events stay as they are.'
		}
	};

	onMount(async () => {
		readCallbackResult();
		await refresh();
	});

	/**
	 * Surface the outcome of a consent round trip, then clean the URL.
	 *
	 * Without the cleanup, a refresh or a back-navigation re-shows the toast —
	 * and "Connected!" appearing again on a page the user has merely revisited
	 * is the kind of thing that makes people doubt whether it worked.
	 */
	function readCallbackResult() {
		if (!browser) return;
		const params = $page.url.searchParams;
		const platform = params.get('integration');
		const status = params.get('status');
		if (!platform || !status) return;

		const label = PROVIDERS.find((p) => p.id === platform.toUpperCase())?.label ?? platform;
		if (status === 'connected') {
			toast.success(`${label} connected.`);
		} else {
			const reason = params.get('reason');
			toast.error(
				reason === 'access_denied'
					? `You declined the ${label} permission request.`
					: `Could not connect ${label}. Please try again.`
			);
		}

		const cleaned = new URL($page.url);
		cleaned.searchParams.delete('integration');
		cleaned.searchParams.delete('status');
		cleaned.searchParams.delete('reason');
		replaceState(cleaned.pathname + cleaned.search, {});
	}

	async function refresh() {
		loading = true;
		loadError = '';
		try {
			const res = await listIntegrations();
			integrations = res.integrations;
			available = res.available;
		} catch (e: any) {
			loadError = e?.message ?? 'Could not load your connected accounts';
		} finally {
			loading = false;
		}
	}

	function connectedFor(id: IntegrationPlatform): IntegrationEntry | undefined {
		return integrations.find((i) => i.platform === id);
	}

	async function handleConnect(provider: ProviderMeta) {
		busy = provider.id;
		try {
			const url = await connectIntegration(provider.id);
			// A full navigation, not a popup: the consent screens block framing,
			// and a popup blocked by the browser is a dead end with no feedback.
			window.location.href = url;
		} catch (e: any) {
			toast.error(e?.message ?? `Could not start the ${provider.label} connection`);
			busy = null;
		}
	}

	function handleDisconnect(provider: ProviderMeta, entry: IntegrationEntry) {
		disconnectError = '';
		disconnectTarget = { provider, entry };
	}

	function cancelDisconnect() {
		if (disconnecting) return;
		disconnectTarget = null;
		disconnectError = '';
	}

	async function confirmDisconnect() {
		const target = disconnectTarget;
		if (!target || disconnecting) return;
		disconnecting = true;
		busy = target.provider.id;
		disconnectError = '';
		try {
			await disconnectIntegration(target.entry.id);
			toast.success(`${target.provider.label} disconnected.`);
			disconnectTarget = null;
			await refresh();
		} catch (e: any) {
			// Stay open with the reason so the user can retry.
			disconnectError = e?.message ?? 'Could not disconnect that account';
		} finally {
			disconnecting = false;
			busy = null;
		}
	}

	function formatDate(iso: string): string {
		try {
			return new Date(iso).toLocaleDateString(undefined, {
				month: 'short',
				day: 'numeric',
				year: 'numeric'
			});
		} catch {
			return '';
		}
	}
</script>

<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
	<div class="mb-5 flex items-start gap-3">
		<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:h-10 sm:w-10">
			<Icon icon="mdi:link-variant" class="text-xl" />
		</div>
		<div class="min-w-0 flex-1">
			<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Connected Accounts</h2>
			<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
				Link your calendar so Rondwell can add your events to it, and your conferencing
				account so it can create meeting rooms for you.
			</p>
		</div>
	</div>

	{#if loadError}
		<p class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 sm:text-sm">{loadError}</p>
	{/if}

	<div class="divide-y divide-gray-100 rounded-xl border border-gray-200/80 bg-[#FAFAFC]">
		{#each PROVIDERS as provider (provider.id)}
			{@const entry = connectedFor(provider.id)}
			{@const isAvailable = available[provider.id] !== false}
			<div class="flex flex-col gap-3.5 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-5">
				<div class="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center">
					<div
						class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gray-200/80 bg-white shadow-xs"
					>
						<Icon icon={provider.icon} class="text-[22px]" />
					</div>

					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-sm font-semibold text-[#17161E]">{provider.label}</span>

							{#if loading}
								<span class="h-4 w-16 animate-pulse rounded bg-gray-200"></span>
							{:else if !isAvailable}
								<span
									class="rounded-full bg-gray-200/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-600"
								>
									Unavailable
								</span>
							{:else if entry && entry.needsRefresh}
								<span
									class="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700"
								>
									Reconnect needed
								</span>
							{:else if entry}
								<span
									class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700"
								>
									<Icon icon="mdi:check-circle" class="text-[11px]" />
									Connected
								</span>
							{/if}
						</div>

						<p class="mt-0.5 text-xs leading-relaxed text-[#6B6878]">
							{#if !isAvailable}
								This provider isn’t set up on Rondwell yet.
							{:else if entry && entry.needsRefresh}
								Access expired or was revoked. Reconnect to resume syncing.
							{:else if entry}
								Connected {formatDate(entry.connectedAt)}
							{:else}
								{provider.description}
							{/if}
						</p>
					</div>
				</div>

				<div class="flex w-full shrink-0 sm:w-auto sm:justify-end">
					{#if loading}
						<div class="h-10 w-full animate-pulse rounded-xl bg-gray-200 sm:w-24"></div>
					{:else if !isAvailable}
						<button
							type="button"
							disabled
							class="min-h-[40px] w-full cursor-not-allowed rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-400 sm:w-auto"
						>
							Connect
						</button>
					{:else if entry}
						<div class="flex w-full items-center gap-2 sm:w-auto">
							{#if entry.needsRefresh}
								<button
									type="button"
									disabled={busy === provider.id}
									on:click={() => handleConnect(provider)}
									class="min-h-[40px] flex-1 rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:flex-none"
								>
									Reconnect
								</button>
							{/if}
							<button
								type="button"
								disabled={busy === provider.id}
								on:click={() => handleDisconnect(provider, entry)}
								class="min-h-[40px] flex-1 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-[#17161E] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 sm:flex-none"
							>
								{busy === provider.id ? 'Working…' : 'Disconnect'}
							</button>
						</div>
					{:else}
						<button
							type="button"
							disabled={busy === provider.id}
							on:click={() => handleConnect(provider)}
							class="min-h-[40px] w-full rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:w-auto"
						>
							{busy === provider.id ? 'Redirecting…' : 'Connect'}
						</button>
					{/if}
				</div>
			</div>
		{/each}
	</div>

	<!--
		Scope disclosure. Users consent to these on the provider's screen, but
		that screen lists raw scope names; saying plainly what we do with the
		access is the difference between a connection people accept and one they
		revoke a week later.
	-->
	<div class="mt-4 rounded-xl border border-gray-200/70 bg-[#FAFAFC] p-4">
		<div class="flex items-start gap-2.5">
			<Icon icon="mdi:shield-check-outline" class="mt-0.5 shrink-0 text-base text-[#513BE2]" />
			<div class="text-xs leading-relaxed text-[#6B6878]">
				<p class="font-semibold text-[#17161E]">What Rondwell does with this access</p>
				<ul class="mt-1.5 list-disc space-y-1 pl-4">
					<li>Creates and updates calendar entries for events you organize or attend.</li>
					<li>Creates meeting rooms when you ask it to, on events you organize.</li>
					<li>Reads your upcoming events only to show you that the link is working.</li>
					<li>Never posts, never emails on your behalf, and never shares your calendar.</li>
				</ul>
				<p class="mt-2">
					You can disconnect at any time here. For Google and Zoom that also revokes
					Rondwell's access at the provider; for Microsoft, remove Rondwell under App
					permissions in your Microsoft account.
				</p>
			</div>
		</div>
	</div>
</section>

<ConfirmModal
	open={disconnectTarget !== null}
	title={disconnectTarget ? `Disconnect ${disconnectTarget.provider.label}?` : 'Disconnect account?'}
	message={disconnectTarget ? DISCONNECT_COPY[disconnectTarget.provider.id].message : ''}
	detail={disconnectTarget ? DISCONNECT_COPY[disconnectTarget.provider.id].detail : ''}
	confirmLabel={disconnecting ? 'Disconnecting…' : 'Disconnect'}
	cancelLabel="Stay connected"
	tone="warning"
	busy={disconnecting}
	errorMessage={disconnectError || null}
	onConfirm={confirmDisconnect}
	onCancel={cancelDisconnect}
/>
