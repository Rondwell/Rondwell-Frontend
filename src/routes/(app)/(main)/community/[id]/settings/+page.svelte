<script lang="ts">
	import { goto } from '$app/navigation';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import { ConfirmModal } from '$lib/components/community';
	import {
		createCommunityTier,
		deleteCommunityTier,
		deleteStandaloneCommunity,
		listCommunityTiers,
		updateCommunityTier,
		updateStandaloneCommunity,
		uploadCommunityImage,
		type CommunityJoinPolicy,
		type CommunityTier,
		type CommunityTierBillingInterval,
		type CommunityVisibility,
		type StandaloneCommunity
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { colors, themeSwatch } from '$lib/utils/colors';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import Icon from '@iconify/svelte';
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';

	const communityStore = getContext<
		Writable<{
			community: StandaloneCommunity | null;
			viewerRole: string;
			reload: () => Promise<void>;
		}>
	>('standaloneCommunity');

	const categoryOptions: SelectOption[] = [
		{ value: 'General', label: 'General', icon: 'mdi:apps', description: 'All-purpose community hub' },
		{ value: 'Technology', label: 'Technology', icon: 'mdi:laptop', description: 'Developers, AI, SaaS & builders' },
		{ value: 'Design', label: 'Design', icon: 'mdi:palette-outline', description: 'UI/UX, creative & product design' },
		{ value: 'Business', label: 'Business', icon: 'mdi:briefcase-outline', description: 'Founders, operators & growth' },
		{ value: 'Creator', label: 'Creator', icon: 'mdi:star-four-points-outline', description: 'Media, artists & fan clubs' },
		{ value: 'Culture', label: 'Culture', icon: 'mdi:earth', description: 'Lifestyle, social & local guilds' },
		{ value: 'Education', label: 'Education', icon: 'mdi:school-outline', description: 'Cohorts, workshops & learning' }
	];

	const currencyOptions: SelectOption[] = [
		{ value: 'NGN', label: 'NGN (₦)', badge: 'NGN', badgeTone: 'emerald', description: 'Settled via Paystack' },
		{ value: 'USD', label: 'USD ($)', badge: 'USD', badgeTone: 'purple', description: 'Settled via Stripe' }
	];

	const intervalOptions: SelectOption[] = [
		{ value: 'MONTHLY', label: 'Monthly', icon: 'mdi:calendar-month-outline', description: 'Recurring every 30 days' },
		{ value: 'YEARLY', label: 'Yearly', icon: 'mdi:calendar-range-outline', description: 'Annual membership access' },
		{ value: 'ONE_TIME', label: 'One-Time', icon: 'mdi:infinity', description: 'Lifetime community pass' }
	];

	let initializedFor = '';
	let name = '';
	let description = '';
	let category = 'General';
	let visibility: CommunityVisibility = 'PUBLIC';
	let joinPolicy: CommunityJoinPolicy = 'OPEN';
	let themeColor = 'Default';
	let coverImageUrl = '';
	let avatarUrl = '';
	let uploadingCover = false;
	let uploadingAvatar = false;
	let hashtags: string[] = [];
	let hashtagInput = '';
	let saving = false;
	let showArchiveConfirm = false;

	// Paid Tiers state
	let tiers: CommunityTier[] = [];
	let tierName = '';
	let tierDescription = '';
	let tierPriceMajor = '';
	let tierCurrency: 'NGN' | 'USD' = 'NGN';
	let tierInterval: CommunityTierBillingInterval = 'MONTHLY';
	let tierPerksText = '';
	let creatingTier = false;

	$: community = $communityStore.community;
	$: viewerRole = $communityStore.viewerRole;
	$: isOwner = viewerRole === 'OWNER';
	$: isAdmin = viewerRole === 'OWNER' || viewerRole === 'ADMIN';

	$: if (community && community._id !== initializedFor) {
		initializedFor = community._id;
		name = community.name || '';
		description = community.description || '';
		category = community.category || 'General';
		visibility = community.visibility || 'PUBLIC';
		joinPolicy = community.joinPolicy || 'OPEN';
		themeColor = community.themeColor || 'Default';
		coverImageUrl = community.coverImageUrl || '';
		avatarUrl = community.avatarUrl || '';
		hashtags = [...(community.hashtags ?? [])];
		listCommunityTiers(community._id).then((res) => (tiers = res)).catch(() => {});
	}

	$: if (visibility === 'PAID') joinPolicy = 'PAID';
	else if (visibility === 'PRIVATE' && joinPolicy === 'PAID') joinPolicy = 'INVITE_ONLY';
	else if (visibility === 'PUBLIC' && joinPolicy === 'PAID') joinPolicy = 'OPEN';

	async function handleImagePick(e: Event, kind: 'cover' | 'avatar') {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (kind === 'cover') uploadingCover = true;
		else uploadingAvatar = true;
		try {
			const url = await uploadCommunityImage(file);
			if (kind === 'cover') coverImageUrl = url;
			else avatarUrl = url;
			toast.success(`${kind === 'cover' ? 'Cover image' : 'Logo'} uploaded — remember to save settings.`);
		} catch (err: any) {
			toast.error(err?.message || 'Image upload failed');
		} finally {
			if (kind === 'cover') uploadingCover = false;
			else uploadingAvatar = false;
			input.value = '';
		}
	}

	async function handleCreateTier() {
		if (!community || !isAdmin || creatingTier) return;
		const priceKobo = majorToKobo(tierPriceMajor, tierCurrency);
		if (!tierName.trim() || priceKobo < 100) {
			toast.error('Enter a tier name and valid price (at least 1.00).');
			return;
		}
		creatingTier = true;
		try {
			const perks = tierPerksText
				.split('\n')
				.map((s) => s.trim())
				.filter(Boolean);
			const created = await createCommunityTier(community._id, {
				name: tierName.trim(),
				description: tierDescription.trim() || undefined,
				currency: tierCurrency,
				priceKobo,
				billingInterval: tierInterval,
				perks
			});
			tiers = [...tiers, created];
			tierName = '';
			tierDescription = '';
			tierPriceMajor = '';
			tierPerksText = '';
			toast.success('Membership tier created');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to create tier');
		} finally {
			creatingTier = false;
		}
	}

	async function handleToggleTier(tier: CommunityTier) {
		if (!community) return;
		try {
			const updated = await updateCommunityTier(community._id, tier._id, {
				isActive: !tier.isActive
			});
			tiers = tiers.map((t) => (t._id === tier._id ? updated : t));
		} catch (e: any) {
			toast.error(e?.message || 'Failed to update tier');
		}
	}

	async function handleDeleteTier(tier: CommunityTier) {
		if (!community) return;
		try {
			await deleteCommunityTier(community._id, tier._id);
			tiers = tiers.filter((t) => t._id !== tier._id);
			toast.success('Tier removed');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to delete tier');
		}
	}

	function addHashtag() {
		const normalized = hashtagInput
			.trim()
			.replace(/^#+/, '')
			.toLowerCase()
			.replace(/[^a-z0-9_-]/g, '');
		if (!normalized) return;
		if (!hashtags.includes(normalized) && hashtags.length < 10) {
			hashtags = [...hashtags, normalized];
		}
		hashtagInput = '';
	}

	function removeHashtag(tag: string) {
		hashtags = hashtags.filter((t) => t !== tag);
	}

	async function handleSave() {
		if (!community || !isAdmin || saving) return;
		if (!name.trim()) {
			toast.error('Community name is required');
			return;
		}
		saving = true;
		try {
			await updateStandaloneCommunity(community._id, {
				name: name.trim(),
				description: description.trim(),
				category,
				visibility,
				joinPolicy,
				themeColor,
				coverImageUrl: coverImageUrl.trim() || undefined,
				avatarUrl: avatarUrl.trim() || undefined,
				hashtags,
				monetizationConfig: {
					isPaid: visibility === 'PAID',
					currency: community.monetizationConfig?.currency || 'NGN'
				}
			});
			toast.success('Community settings saved');
			await $communityStore.reload();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to save community settings');
		} finally {
			saving = false;
		}
	}

	async function handleArchive() {
		if (!community || !isOwner) return;
		try {
			await deleteStandaloneCommunity(community._id);
			toast.success('Community archived');
			goto('/community');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to archive community');
		}
	}
</script>

{#if community}
	<div class="mx-auto w-full min-w-0 max-w-4xl space-y-5 pb-10">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="min-w-0">
				<h1 class="text-xl font-bold text-[#17161E] sm:text-2xl">Community Settings</h1>
				<p class="text-xs text-[#6B6878] sm:text-sm">
					Configure branding, #hashtags, privacy policy, paid tiers, and storefront appearance.
				</p>
			</div>
			<a
				href={`/community/${community._id}`}
				class="inline-flex min-h-[38px] w-fit shrink-0 items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
			>
				<Icon icon="mdi:arrow-left" width="15" />
				Back to Workspace
			</a>
		</div>

		{#if !isAdmin}
			<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-800">
				Only community owners and admins can edit settings.
			</div>
		{:else}
			<form on:submit|preventDefault={handleSave} class="space-y-5">
				<!-- Branding & Identity Card -->
				<div class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-sm sm:rounded-3xl">
					<!-- Visual Cover & Avatar Uploader -->
					<div class="relative">
						<div class="relative h-32 w-full overflow-hidden bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6] sm:h-40">
							{#if coverImageUrl}
								<img src={coverImageUrl} alt="Community cover" class="h-full w-full object-cover" />
							{/if}
							<div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent"></div>
							<div class="absolute right-3 bottom-3 flex items-center gap-2">
								{#if coverImageUrl}
									<button
										type="button"
										on:click={() => (coverImageUrl = '')}
										class="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/75"
									>
										<Icon icon="mdi:close" width="14" />
										Remove
									</button>
								{/if}
								<label class="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/80">
									<Icon icon={uploadingCover ? 'mdi:loading' : 'mdi:image-plus'} class={uploadingCover ? 'animate-spin' : ''} width="15" />
									{uploadingCover ? 'Uploading...' : 'Change Cover'}
									<input type="file" accept="image/*" class="hidden" on:change={(e) => handleImagePick(e, 'cover')} />
								</label>
							</div>
						</div>

						<label
							class="relative z-10 -mt-10 ml-4 flex h-[72px] w-[72px] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg sm:ml-6 sm:h-20 sm:w-20"
							aria-label="Upload community logo"
						>
							{#if avatarUrl}
								<img src={avatarUrl} alt="Community logo" class="h-full w-full object-cover" />
							{:else}
								<div class="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-[#513BE2]">
									<Icon icon={uploadingAvatar ? 'mdi:loading' : 'mdi:camera-plus'} class={uploadingAvatar ? 'animate-spin' : ''} width="20" />
									<span>Logo</span>
								</div>
							{/if}
							<input type="file" accept="image/*" class="hidden" on:change={(e) => handleImagePick(e, 'avatar')} />
						</label>
					</div>

					<div class="p-4 pt-4 sm:p-6 sm:pt-5">
						<h2 class="text-sm font-bold text-[#17161E]">Identity &amp; Discovery</h2>
						<div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div class="min-w-0 sm:col-span-2">
								<label for="comm-name" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
									Community Name
								</label>
								<input
									id="comm-name"
									type="text"
									bind:value={name}
									maxlength="80"
									class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] outline-none transition focus:border-[#513BE2] focus:bg-white"
								/>
							</div>

							<div class="min-w-0 sm:col-span-2">
								<label for="comm-desc" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
									Description
								</label>
								<textarea
									id="comm-desc"
									bind:value={description}
									rows="3"
									maxlength="500"
									class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] outline-none transition focus:border-[#513BE2] focus:bg-white"
								></textarea>
							</div>

							<div class="min-w-0">
								<label for="comm-cat" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
									Category
								</label>
								<CustomSelect
									id="comm-cat"
									bind:value={category}
									options={categoryOptions}
									ariaLabel="Community category"
									minWidth={220}
								/>
							</div>

							<div class="min-w-0">
								<label for="comm-hashtag" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
									Community #Hashtags
								</label>
								<div class="flex items-center gap-2">
									<input
										id="comm-hashtag"
										type="text"
										bind:value={hashtagInput}
										on:keydown={(e) => {
											if (e.key === 'Enter') {
												e.preventDefault();
												addHashtag();
											}
										}}
										placeholder="e.g. devfest"
										class="min-h-[42px] min-w-0 flex-1 rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] outline-none transition focus:border-[#513BE2] focus:bg-white"
									/>
									<button
										type="button"
										on:click={addHashtag}
										class="min-h-[42px] shrink-0 rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
									>
										Add
									</button>
								</div>
								{#if hashtags.length > 0}
									<div class="mt-2.5 flex flex-wrap gap-1.5">
										{#each hashtags as tag}
											<button
												type="button"
												on:click={() => removeHashtag(tag)}
												class="inline-flex items-center gap-1 rounded-full bg-[#513BE2]/10 px-2.5 py-1 text-[11px] font-semibold text-[#513BE2] hover:bg-[#513BE2]/15"
											>
												#{tag}
												<Icon icon="mdi:close" width="12" />
											</button>
										{/each}
									</div>
								{/if}
							</div>
						</div>
					</div>
				</div>

				<!-- Access & Privacy -->
				<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
					<h2 class="text-sm font-bold text-[#17161E]">Visibility &amp; Join Policy</h2>
					<div class="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
						<div>
							<p class="mb-2 text-xs font-semibold text-[#17161E]">Visibility</p>
							<div class="space-y-2">
								{#each [
									{ id: 'PUBLIC', label: 'Public', desc: 'Discoverable on Discover & open storefront' },
									{ id: 'PRIVATE', label: 'Private', desc: 'Hidden from directory; members & invitees only' },
									{ id: 'PAID', label: 'Paid Membership', desc: 'Requires active paid tier to unlock member spaces' }
								] as opt}
									{@const active = visibility === opt.id}
									<button
										type="button"
										on:click={() => (visibility = opt.id as CommunityVisibility)}
										class="flex w-full items-start gap-2.5 rounded-2xl border p-3 text-left transition {active
											? 'border-[#513BE2] bg-[#513BE2]/6'
											: 'border-black/10 hover:bg-black/2'}"
									>
										<div class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 {active ? 'border-[#513BE2] bg-[#513BE2]' : 'border-black/25'}">
											{#if active}
												<div class="h-1.5 w-1.5 rounded-full bg-white"></div>
											{/if}
										</div>
										<div class="min-w-0 flex-1">
											<p class="text-xs font-bold text-[#17161E]">{opt.label}</p>
											<p class="text-[11px] text-[#6B6878]">{opt.desc}</p>
										</div>
									</button>
								{/each}
							</div>
						</div>

						<div>
							<p class="mb-2 text-xs font-semibold text-[#17161E]">Join Policy</p>
							{#if visibility === 'PAID'}
								<div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
									<p class="font-bold">Controlled by Paid Tiers</p>
									<p class="mt-1 text-[11px] leading-relaxed text-amber-800">
										Members automatically unlock access upon completing payment for an active membership tier below.
									</p>
								</div>
							{:else}
								<div class="space-y-2">
									{#each [
										{ id: 'OPEN', label: 'Open Join', desc: 'Any authenticated user can join immediately' },
										{ id: 'APPROVAL', label: 'Request Approval', desc: 'Organizers review & approve join requests' },
										{ id: 'INVITE_ONLY', label: 'Invite Only', desc: 'Joining requires an invitation link or email invite' }
									] as opt}
										{@const active = joinPolicy === opt.id}
										<button
											type="button"
											on:click={() => (joinPolicy = opt.id as CommunityJoinPolicy)}
											class="flex w-full items-start gap-2.5 rounded-2xl border p-3 text-left transition {active
												? 'border-[#513BE2] bg-[#513BE2]/6'
												: 'border-black/10 hover:bg-black/2'}"
										>
											<div class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 {active ? 'border-[#513BE2] bg-[#513BE2]' : 'border-black/25'}">
												{#if active}
													<div class="h-1.5 w-1.5 rounded-full bg-white"></div>
												{/if}
											</div>
											<div class="min-w-0 flex-1">
												<p class="text-xs font-bold text-[#17161E]">{opt.label}</p>
												<p class="text-[11px] text-[#6B6878]">{opt.desc}</p>
											</div>
										</button>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				</div>

				<!-- Theme Palette -->
				<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
					<h2 class="text-sm font-bold text-[#17161E]">Storefront Theme</h2>
					<div class="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap">
						{#each colors.slice(0, 10) as c (c.name)}
							<button
								type="button"
								on:click={() => (themeColor = c.name)}
								class="inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition {themeColor === c.name
									? 'border-[#513BE2] bg-[#F4F3FF] ring-2 ring-[#513BE2]/20'
									: 'border-black/10 bg-white'}"
							>
								<span
									class="h-4 w-4 shrink-0 rounded-full border border-black/10"
									style={`background: ${themeSwatch(c)};`}
								></span>
								<span>{c.name}</span>
							</button>
						{/each}
					</div>
				</div>

				<div class="flex justify-end">
					<button
						type="submit"
						disabled={saving}
						class="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-6 py-3 text-xs font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-50 sm:w-auto"
					>
						{saving ? 'Saving...' : 'Save Settings'}
					</button>
				</div>
			</form>

			<!-- Paid Membership Tiers Manager -->
			<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
				<div>
					<h2 class="text-sm font-bold text-[#17161E]">Paid Membership Tiers</h2>
					<p class="mt-0.5 text-xs text-[#6B6878]">
						Monetize your community with NGN (Paystack) or USD (Stripe) membership plans. Set Visibility to "Paid Membership" above to gate member rooms behind a tier.
					</p>
				</div>

				{#if tiers.length > 0}
					<div class="mt-4 space-y-2.5">
						{#each tiers as tier (tier._id)}
							<div class="flex flex-col gap-3 rounded-2xl border border-black/8 bg-[#FAFAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-2">
										<span class="text-sm font-bold text-[#17161E]">{tier.name}</span>
										<span class="rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#513BE2]">
											{formatMoney(tier.priceKobo, tier.currency)} · {tier.billingInterval}
										</span>
										{#if !tier.isActive}
											<span class="rounded-full bg-black/8 px-2 py-0.5 text-[10px] font-semibold text-[#6B6878]">
												Paused
											</span>
										{/if}
									</div>
									{#if tier.description}
										<p class="mt-1 text-xs text-[#6B6878]">{tier.description}</p>
									{/if}
									{#if tier.perks?.length > 0}
										<div class="mt-2 flex flex-wrap gap-1.5">
											{#each tier.perks as perk}
												<span class="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-[#4B4958] ring-1 ring-black/6">
													✓ {perk}
												</span>
											{/each}
										</div>
									{/if}
								</div>

								<div class="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
									<button
										type="button"
										on:click={() => handleToggleTier(tier)}
										class="min-h-[38px] rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] hover:bg-black/5"
									>
										{tier.isActive ? 'Pause' : 'Activate'}
									</button>
									<button
										type="button"
										on:click={() => handleDeleteTier(tier)}
										class="min-h-[38px] rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100"
									>
										Delete
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}

				<div class="mt-5 grid grid-cols-1 gap-4 border-t border-black/6 pt-5 sm:grid-cols-2">
					<div class="min-w-0 sm:col-span-2">
						<label for="tier-name" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Tier Name</label>
						<input
							id="tier-name"
							type="text"
							bind:value={tierName}
							placeholder="e.g. Pro Member"
							class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
						/>
					</div>

					<div class="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
						<div class="min-w-0">
							<label for="tier-currency" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Currency</label>
							<CustomSelect
								id="tier-currency"
								bind:value={tierCurrency}
								options={currencyOptions}
								ariaLabel="Tier currency"
								minWidth={190}
							/>
						</div>
						<div class="min-w-0">
							<label for="tier-price" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Price</label>
							<input
								id="tier-price"
								type="number"
								min="1"
								step="0.01"
								bind:value={tierPriceMajor}
								placeholder="5000"
								class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
							/>
						</div>
						<div class="min-w-0">
							<label for="tier-interval" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Billing Interval</label>
							<CustomSelect
								id="tier-interval"
								bind:value={tierInterval}
								options={intervalOptions}
								ariaLabel="Billing interval"
								minWidth={200}
							/>
						</div>
					</div>

					<div class="min-w-0 sm:col-span-2">
						<label for="tier-desc" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Description</label>
						<input
							id="tier-desc"
							type="text"
							bind:value={tierDescription}
							placeholder="Private rooms, direct AMA access, and early event invites"
							class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
						/>
					</div>

					<div class="min-w-0 sm:col-span-2">
						<label for="tier-perks" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Perks (one per line)</label>
						<textarea
							id="tier-perks"
							rows="2"
							bind:value={tierPerksText}
							placeholder="VIP Lounge access&#10;Monthly founders office hours"
							class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
						></textarea>
					</div>

					<div class="flex justify-end sm:col-span-2">
						<button
							type="button"
							disabled={creatingTier}
							on:click={handleCreateTier}
							class="min-h-[42px] w-full rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50 sm:w-auto"
						>
							{creatingTier ? 'Adding...' : 'Add Membership Tier'}
						</button>
					</div>
				</div>
			</div>

			<!-- Danger Zone -->
			{#if isOwner}
				<div class="rounded-2xl border border-red-200 bg-red-50/75 p-4 sm:rounded-3xl sm:p-6">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div class="min-w-0">
							<h3 class="text-sm font-bold text-red-700">Archive Community</h3>
							<p class="mt-0.5 text-xs text-red-600/90">
								Archiving hides the community from Discover and disables new joins.
							</p>
						</div>
						<button
							type="button"
							on:click={() => (showArchiveConfirm = true)}
							class="min-h-[42px] w-full shrink-0 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 sm:w-auto"
						>
							Archive Community
						</button>
					</div>
				</div>
			{/if}
		{/if}
	</div>
{/if}

<ConfirmModal
	open={showArchiveConfirm}
	title="Archive community?"
	message={`Archive "${community?.name}"? Members and visitors will no longer see it on Discover.`}
	confirmLabel="Archive Community"
	danger={true}
	onConfirm={async () => {
		showArchiveConfirm = false;
		await handleArchive();
	}}
	onCancel={() => (showArchiveConfirm = false)}
/>
