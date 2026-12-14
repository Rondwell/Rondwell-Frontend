<script lang="ts">
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getActiveProfile, type UserProfileData } from '$lib/services/profile.services';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import Notifications from './Components/Notifications.svelte';
	import Payment from './Components/Payment.svelte';
	import Profile from './Components/Profile.svelte';
	import { getPersistedTab, persistTab } from '$lib/utils/tabPersistence';

	let activeTab = 'profile';
	let speakerName = '';
	let photoUrl = '';
	let profileData: UserProfileData | null = null;
	let headerLoading = true;
	let profileError = '';

	const tabs = [
		{ id: 'profile', label: 'Profile Details', icon: 'mdi:account-circle-outline' },
		{ id: 'payment', label: 'Payment & Financial', icon: 'mdi:credit-card-outline' },
		{ id: 'notifications', label: 'Notifications', icon: 'mdi:bell-outline' },
	];

	// Restore the active tab from the URL so it survives a refresh.
	activeTab = getPersistedTab(tabs.map((t) => t.id), activeTab);

	function selectTab(id: string) {
		activeTab = id;
		persistTab(id);
	}

	async function loadProfile() {
		headerLoading = true;
		profileError = '';
		try {
			const profile = await getActiveProfile();
			profileData = profile;
			const sd = (profile as any)?.speakerDetails;
			speakerName = sd?.fullName || profile?.name || 'Speaker';
			photoUrl = sd?.profilePhotoUrl || profile?.profilePictureUrl || '';
		} catch (err: any) {
			// Payment and Notifications load their own data, so the page stays
			// usable; the header falls back to the role name and the Profile tab
			// offers a retry instead of an empty form.
			reportNonFatal('speaker-settings:profile', err);
			profileError = err?.message || 'Please try again.';
			speakerName = 'Speaker';
		} finally {
			headerLoading = false;
		}
	}

	onMount(() => {
		void loadProfile();
	});
</script>

<div class="w-full">
	<!-- Page Header -->
	<div class="mb-6 flex items-center gap-3.5 rounded-2xl border border-white/85 bg-white/80 p-4 shadow-[0_1px_3px_rgba(19,21,23,0.04)] backdrop-blur-md sm:px-5">
		{#if headerLoading}
			<div class="h-10 w-10 animate-pulse rounded-2xl bg-black/8"></div>
			<div class="space-y-1.5">
				<div class="h-2.5 w-16 animate-pulse rounded bg-black/6"></div>
				<div class="h-5 w-40 animate-pulse rounded bg-black/8"></div>
			</div>
		{:else}
			{#if photoUrl}
				<img src={photoUrl} alt="" class="h-10 w-10 rounded-2xl object-cover ring-1 ring-black/8 shadow-xs" />
			{:else}
				<div class="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#EC4899] to-[#8B5CF6] text-white shadow-xs ring-1 ring-white/40">
					<Icon icon="solar:microphone-3-bold-duotone" class="h-5 w-5" />
				</div>
			{/if}
			<div>
				<p class="text-[11px] font-semibold tracking-wider text-[#6E6B7B] uppercase">Settings</p>
				<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">{speakerName}</h1>
			</div>
		{/if}
	</div>

	<!-- Navigation Tabs -->
	<div class="mb-7">
		<div class="custom-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
			<nav class="inline-flex min-w-max items-center gap-1 rounded-full bg-white/75 p-1 ring-1 ring-black/8 backdrop-blur-md">
				{#each tabs as tab}
					<button
						type="button"
						aria-current={activeTab === tab.id ? 'true' : undefined}
						on:click={() => selectTab(tab.id)}
						class="inline-flex flex-shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all sm:text-sm
							{activeTab === tab.id
							? 'bg-[#17161E] text-white shadow-xs'
							: 'text-[#5F5C6D] hover:text-[#17161E]'}"
					>
						<Icon icon={tab.icon} class="h-4 w-4" />
						{tab.label}
					</button>
				{/each}
			</nav>
		</div>
	</div>

	<!-- Content Area -->
	{#if activeTab === 'profile'}
		{#if profileError}
			<InlineRetry
				message="We couldn't load your speaker profile."
				detail={profileError}
				onRetry={loadProfile}
			/>
		{:else}
			<Profile profile={profileData} />
		{/if}
	{:else if activeTab === 'payment'}
		<Payment />
	{:else if activeTab === 'notifications'}
		<Notifications />
	{/if}
</div>

<style>
	.custom-scrollbar::-webkit-scrollbar { height: 0; }
	.custom-scrollbar { scrollbar-width: none; }
</style>
