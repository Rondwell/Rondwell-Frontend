<script lang="ts">
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getActiveProfile } from '$lib/services/profile.services';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import AcceptedCollaborations from './Components/AcceptedCollaborations.svelte';
	import InboundInvitations from './Components/InboundInvitations.svelte';
	import PaymentHistory from './Components/PaymentHistory.svelte';
	import SentRequests from './Components/SentRequests.svelte';
	import { getPersistedTab, persistTab } from '$lib/utils/tabPersistence';

	let exhibitorName = 'Exhibitor';
	let logoUrl = '';
	let exhibitorProfilePictureUrl = '';
	let headerLoading = true;
	let headerError = false;
	let activeTab = 'inbound';

	const tabs = [
		{ id: 'inbound', label: 'Inbound Invitations', icon: 'mdi:inbox-arrow-down' },
		{ id: 'sent', label: 'Sent Collaboration Requests', icon: 'mdi:send-outline' },
		{ id: 'accepted', label: 'Accepted Collaborations', icon: 'mdi:check-decagram-outline' },
		{ id: 'payments', label: 'Payment History', icon: 'mdi:receipt-text-outline' },
	];

	// Restore the active tab from the URL so it survives a refresh.
	activeTab = getPersistedTab(tabs.map((t) => t.id), activeTab);

	async function loadHeader() {
		headerLoading = true;
		headerError = false;
		try {
			const profile = await getActiveProfile();
			const ed = (profile as any)?.exhibitorDetails;
			exhibitorName = ed?.companyName || ed?.businessName || profile?.name || 'Exhibitor';
			logoUrl = ed?.logoUrl || profile?.profilePictureUrl || '';
			exhibitorProfilePictureUrl = profile?.profilePictureUrl || ed?.logoUrl || '';
		} catch (e) {
			// The tabs below load on their own; only the header (and the sender
			// details prefilled on new requests) depends on this.
			headerError = true;
			reportNonFatal('exhibitor-collab:profile', e);
		} finally {
			headerLoading = false;
		}
	}

	onMount(loadHeader);
</script>

<div class="w-full">
	<!-- Header -->
	<div class="mb-6 flex items-center gap-3.5 rounded-2xl border border-white/85 bg-white/80 p-4 shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md sm:px-5">
		{#if headerLoading}
			<div class="h-10 w-10 animate-pulse rounded-2xl bg-black/8"></div>
			<div class="space-y-1.5">
				<div class="h-2.5 w-20 animate-pulse rounded bg-black/6"></div>
				<div class="h-5 w-40 animate-pulse rounded bg-black/8"></div>
			</div>
		{:else}
			{#if logoUrl}
				<img src={logoUrl} alt="" class="h-10 w-10 rounded-2xl object-cover ring-1 ring-black/8 shadow-xs" />
			{:else}
				<div class="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0EA5E9] to-[#6366F1] text-white shadow-xs ring-1 ring-white/40">
					<Icon icon="solar:buildings-2-bold-duotone" class="h-5 w-5" aria-hidden="true" />
				</div>
			{/if}
			<div>
				<p class="text-[11px] font-semibold tracking-wider text-[#6E6B7B] uppercase">Collaborations</p>
				{#if headerError}
					<h1 class="sr-only">Collaborations</h1>
					<InlineRetry compact message="Couldn't load your business profile." onRetry={loadHeader} />
				{:else}
					<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">{exhibitorName}</h1>
				{/if}
			</div>
		{/if}
	</div>

	<!-- Tabs -->
	<div class="mb-7">
		<div class="custom-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
			<nav class="inline-flex min-w-max items-center gap-1 rounded-full bg-white/75 p-1 ring-1 ring-black/8 backdrop-blur-md">
				{#each tabs as tab}
					<button
						type="button"
						aria-pressed={activeTab === tab.id}
						on:click={() => { activeTab = tab.id; persistTab(tab.id); }}
						class="inline-flex flex-shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all sm:text-sm
							{activeTab === tab.id
							? 'bg-[#17161E] text-white shadow-xs'
							: 'text-[#5F5C6D] hover:text-[#17161E]'}"
					>
						<Icon icon={tab.icon} class="h-4 w-4" aria-hidden="true" />
						{tab.label}
					</button>
				{/each}
			</nav>
		</div>
	</div>

	<!-- Content -->
	{#if activeTab === 'inbound'}
		<InboundInvitations />
	{:else if activeTab === 'sent'}
		<SentRequests {exhibitorName} {exhibitorProfilePictureUrl} />
	{:else if activeTab === 'accepted'}
		<AcceptedCollaborations />
	{:else if activeTab === 'payments'}
		<PaymentHistory />
	{/if}
</div>

<style>
	.custom-scrollbar::-webkit-scrollbar { height: 0; }
	.custom-scrollbar { scrollbar-width: none; }
</style>
