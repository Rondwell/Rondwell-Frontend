<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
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
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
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

	const intervalOptions: SelectOption[] = [
		{ value: 'MONTHLY', label: 'Monthly', icon: 'mdi:calendar-month-outline', description: 'Recurring every 30 days' },
		{ value: 'YEARLY', label: 'Yearly', icon: 'mdi:calendar-range-outline', description: 'Annual membership access' },
		{ value: 'ONE_TIME', label: 'One-Time Pass', icon: 'mdi:infinity', description: 'Single unlock payment' }
	];

	type SettingsSection = 'identity' | 'access' | 'tiers' | 'danger';
	let activeSection: SettingsSection = 'identity';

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

	// NGN Paid Tiers state
	let tiers: CommunityTier[] = [];
	/** The plans list failed — shown as such, never as "no plans published yet". */
	let tiersFailed = false;
	let tierName = '';
	let tierDescription = '';
	let tierPriceMajor = '';
	let tierInterval: CommunityTierBillingInterval = 'MONTHLY';
	let tierPerks: string[] = [];
	let tierPerkInput = '';
	let creatingTier = false;

	$: community = $communityStore.community;
	$: viewerRole = $communityStore.viewerRole;
	$: isOwner = viewerRole === 'OWNER';
	$: isAdmin = viewerRole === 'OWNER' || viewerRole === 'ADMIN';

	// Honor deep links (?section=tiers or #tiers)
	$: {
		const sec = $page.url.searchParams.get('section');
		const hash = $page.url.hash?.replace('#', '');
		const requested = sec || hash;
		if (requested === 'tiers' || requested === 'access' || requested === 'identity' || (requested === 'danger' && isOwner)) {
			activeSection = requested as SettingsSection;
		}
	}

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
		void loadTiers(community._id);
	}

	function loadTiers(communityId: string) {
		return listCommunityTiers(communityId)
			.then((res) => {
				tiers = res;
				tiersFailed = false;
			})
			.catch((e) => {
				reportNonFatal('community-settings:tiers', e, { communityId });
				tiersFailed = true;
			});
	}

	function retryTiers() {
		if (community) return loadTiers(community._id);
	}

	/** Plan count for labels: "—" when the list failed to load. */
	$: tierCount = tiersFailed ? '—' : String(tiers.length);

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
			toast.success(`${kind === 'cover' ? 'Cover image' : 'Logo'} uploaded — save changes to publish.`);
		} catch (err: any) {
			toast.error(err?.message || 'Image upload failed');
		} finally {
			if (kind === 'cover') uploadingCover = false;
			else uploadingAvatar = false;
			input.value = '';
		}
	}

	function addTierPerk() {
		const lines = tierPerkInput
			.split('\n')
			.map((s) => s.trim())
			.filter(Boolean);
		if (lines.length === 0) return;
		const next = [...tierPerks];
		for (const item of lines) {
			if (!next.includes(item)) next.push(item);
		}
		tierPerks = next;
		tierPerkInput = '';
	}

	function removeTierPerk(perk: string) {
		tierPerks = tierPerks.filter((p) => p !== perk);
	}

	async function handleCreateTier() {
		if (!community || !isAdmin || creatingTier) return;
		if (tierPerkInput.trim()) addTierPerk();
		const priceKobo = majorToKobo(tierPriceMajor, 'NGN');
		if (!tierName.trim() || priceKobo < 10000) {
			toast.error('Enter a plan name and valid NGN price (at least ₦100).');
			return;
		}
		creatingTier = true;
		try {
			const created = await createCommunityTier(community._id, {
				name: tierName.trim(),
				description: tierDescription.trim() || undefined,
				currency: 'NGN',
				priceKobo,
				billingInterval: tierInterval,
				perks: tierPerks
			});
			tiers = [...tiers, created];
			tierName = '';
			tierDescription = '';
			tierPriceMajor = '';
			tierPerks = [];
			toast.success('Membership plan published');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to create plan');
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
			toast.error(e?.message || 'Failed to update plan');
		}
	}

	async function handleDeleteTier(tier: CommunityTier) {
		if (!community) return;
		try {
			await deleteCommunityTier(community._id, tier._id);
			tiers = tiers.filter((t) => t._id !== tier._id);
			toast.success('Membership plan removed');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to delete plan');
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
					currency: 'NGN'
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

	function formatInterval(interval: string): string {
		if (interval === 'ONE_TIME') return 'One-Time';
		if (interval === 'YEARLY') return 'Yearly';
		return 'Monthly';
	}
</script>

{#if community}
	<div class="mx-auto w-full min-w-0 max-w-4xl space-y-5 pb-10">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="min-w-0">
				<h1 class="text-xl font-bold text-[#17161E] sm:text-2xl">Community Settings &amp; Plans</h1>
				<p class="text-xs text-[#6B6878] sm:text-sm">
					Configure branding, privacy policy, NGN membership plans, and storefront theme.
				</p>
			</div>
			<a
				href={`/community/${community._id}`}
				class="inline-flex min-h-[38px] w-fit shrink-0 items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
			>
				<Icon icon="mdi:arrow-left" width="15" />
				Back to Spaces
			</a>
		</div>

		{#if !isAdmin}
			<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-800">
				Only community owners and admins can edit settings.
			</div>
		{:else}
			<!-- Segmented Studio Tabs -->
			<div class="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl border border-black/[0.07] bg-white p-1.5 shadow-2xs">
				{#each [
					{ id: 'identity', label: 'Identity & Brand', icon: 'mdi:palette-outline' },
					{ id: 'access', label: 'Access & Privacy', icon: 'mdi:shield-lock-outline' },
					{ id: 'tiers', label: `Membership Plans (${tierCount})`, icon: 'mdi:crown-outline' },
					...(isOwner ? [{ id: 'danger', label: 'Archive', icon: 'mdi:archive-outline' }] : [])
				] as sec (sec.id)}
					<button
						type="button"
						on:click={() => (activeSection = sec.id as SettingsSection)}
						class="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition {activeSection === sec.id
							? 'bg-[#17161E] text-white shadow-xs'
							: 'text-[#6B6878] hover:bg-black/5 hover:text-[#17161E]'}"
					>
						<Icon icon={sec.icon} width="15" />
						{sec.label}
					</button>
				{/each}
			</div>

			{#if activeSection === 'identity' || activeSection === 'access'}
				<form on:submit|preventDefault={handleSave} class="space-y-5">
					{#if activeSection === 'identity'}
						<!-- Branding & Identity Card -->
						<div class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-sm sm:rounded-3xl">
							<div class="relative">
								<div class="relative h-32 w-full overflow-hidden bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6] sm:h-40">
									{#if coverImageUrl}
										<img src={coverImageUrl} alt="Community cover" class="h-full w-full object-cover" />
									{:else}
										<div
											class="pointer-events-none absolute inset-0 opacity-25"
											style="background-image: radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px); background-size: 16px 16px;"
										></div>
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
					{:else if activeSection === 'access'}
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
											{ id: 'PAID', label: 'Paid Membership', desc: 'Requires an active NGN membership plan' }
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
										<div class="rounded-2xl border border-amber-200 bg-amber-50/75 p-4 text-xs text-amber-900">
											<p class="font-bold">Controlled by NGN Membership Plans</p>
											<p class="mt-1 text-[11px] leading-relaxed text-amber-800">
												Members automatically unlock access upon completing payment for an active NGN membership plan.
											</p>
											<button
												type="button"
												on:click={() => (activeSection = 'tiers')}
												class="mt-3 inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-amber-900 px-3 py-1.5 text-[11px] font-semibold text-white"
											>
												Manage Plans ({tierCount}) →
											</button>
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
					{/if}

					<div class="flex justify-end">
						<button
							type="submit"
							disabled={saving}
							class="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-6 py-3 text-xs font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-50 sm:w-auto"
						>
							{saving ? 'Saving...' : 'Save Changes'}
						</button>
					</div>
				</form>
			{:else if activeSection === 'tiers'}
				<!-- Paid Membership Tiers Manager (NGN only) -->
				<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
					<div class="flex flex-wrap items-start justify-between gap-2">
						<div>
							<div class="flex items-center gap-2">
								<h2 class="text-sm font-bold text-[#17161E]">Membership Plans</h2>
								<span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
									₦ NGN Only
								</span>
							</div>
							<p class="mt-0.5 text-xs text-[#6B6878]">
								Create recurring or one-time membership plans in NGN (₦). Set Visibility to Paid Membership to require an active plan for member spaces.
							</p>
						</div>
					</div>

					{#if tiersFailed}
						<InlineRetry
							class="mt-4"
							message="Couldn't load your membership plans."
							detail="Retry before publishing a new plan so you don't create a duplicate."
							onRetry={retryTiers}
						/>
					{:else if tiers.length > 0}
						<div class="mt-4 space-y-2.5">
							{#each tiers as tier (tier._id)}
								<div class="flex flex-col gap-3 rounded-2xl border border-black/8 bg-[#FAFAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
									<div class="min-w-0 flex-1">
										<div class="flex flex-wrap items-center gap-2">
											<span class="text-sm font-bold text-[#17161E]">{tier.name}</span>
											<span class="rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#513BE2]">
												{formatMoney(tier.priceKobo, 'NGN')} · {formatInterval(tier.billingInterval)}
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
					{:else}
						<div class="mt-4 rounded-2xl border border-dashed border-[#513BE2]/25 bg-[#F8F7FF] p-5 text-center">
							<p class="text-xs font-bold text-[#17161E]">No NGN membership plans published yet</p>
							<p class="mt-0.5 text-[11px] text-[#6B6878]">
								Publish your first membership plan below so visitors can unlock member access.
							</p>
						</div>
					{/if}

					<div class="mt-5 grid grid-cols-1 gap-4 border-t border-black/6 pt-5 sm:grid-cols-2">
						<div class="min-w-0 sm:col-span-2">
							<div class="mb-1.5 flex flex-wrap items-center justify-between gap-2">
								<label for="tier-name" class="text-xs font-semibold text-[#17161E]">Plan Name *</label>
								{#if majorToKobo(tierPriceMajor, 'NGN') >= 10000}
									<span class="rounded-full bg-[#F4F3FF] px-2.5 py-0.5 text-[11px] font-bold text-[#513BE2]">
										Preview: {formatMoney(majorToKobo(tierPriceMajor, 'NGN'), 'NGN')} · {formatInterval(tierInterval)}
									</span>
								{/if}
							</div>
							<input
								id="tier-name"
								type="text"
								bind:value={tierName}
								placeholder="e.g. All-Access Membership"
								class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
							/>
						</div>

						<div class="min-w-0">
							<label for="tier-price" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Price (NGN) *</label>
							<div class="flex min-h-[42px] items-center overflow-hidden rounded-xl border border-black/10 bg-[#FAFAFC] focus-within:border-[#513BE2] focus-within:bg-white">
								<span class="flex h-full shrink-0 items-center border-r border-black/8 bg-black/[0.03] px-3 text-xs font-bold text-[#17161E]">
									₦ NGN
								</span>
								<input
									id="tier-price"
									type="number"
									min="100"
									step="50"
									bind:value={tierPriceMajor}
									placeholder="5000"
									class="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm font-semibold text-[#17161E] outline-none"
								/>
							</div>
						</div>

						<div class="min-w-0">
							<label for="tier-interval" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Billing Cadence</label>
							<CustomSelect
								id="tier-interval"
								bind:value={tierInterval}
								options={intervalOptions}
								ariaLabel="Billing interval"
								minWidth={200}
							/>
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
							<label for="tier-perk-input" class="mb-1.5 block text-xs font-semibold text-[#17161E]">Member Perks</label>
							<div class="flex items-center gap-2">
								<input
									id="tier-perk-input"
									type="text"
									bind:value={tierPerkInput}
									placeholder="e.g. VIP Lounge access"
									on:keydown={(e) => {
										if (e.key === 'Enter') {
											e.preventDefault();
											addTierPerk();
										}
									}}
									class="min-h-[40px] min-w-0 flex-1 rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-xs text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
								/>
								<button
									type="button"
									on:click={addTierPerk}
									class="min-h-[40px] shrink-0 rounded-xl bg-[#F4F3FF] px-3.5 py-2 text-xs font-semibold text-[#513BE2] hover:bg-[#EAE7FF]"
								>
									Add Perk
								</button>
							</div>
							{#if tierPerks.length > 0}
								<div class="mt-2.5 flex flex-wrap gap-1.5">
									{#each tierPerks as perk}
										<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200/70">
											<Icon icon="mdi:check" width="12" class="text-emerald-600" />
											<span>{perk}</span>
											<button
												type="button"
												on:click={() => removeTierPerk(perk)}
												aria-label="Remove perk"
												class="ml-0.5 rounded-full p-0.5 hover:bg-emerald-200/60"
											>
												<Icon icon="mdi:close" width="11" />
											</button>
										</span>
									{/each}
								</div>
							{/if}
						</div>

						<div class="flex justify-end sm:col-span-2">
							<button
								type="button"
								disabled={creatingTier}
								on:click={handleCreateTier}
								class="min-h-[42px] w-full rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50 sm:w-auto"
							>
								{creatingTier ? 'Publishing...' : 'Publish Membership Plan'}
							</button>
						</div>
					</div>
				</div>
			{:else if activeSection === 'danger' && isOwner}
				<!-- Danger Zone -->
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
