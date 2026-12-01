<script lang="ts">
	import { goto } from '$app/navigation';
	import { ConfirmModal } from '$lib/components/community';
	import {
		createCommunityTier,
		deleteCommunityTier,
		deleteStandaloneCommunity,
		listCommunityTiers,
		updateCommunityTier,
		updateStandaloneCommunity,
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

	const categories = ['General', 'Technology', 'Design', 'Business', 'Creator', 'Culture', 'Education'];

	let initializedFor = '';
	let name = '';
	let description = '';
	let category = 'General';
	let visibility: CommunityVisibility = 'PUBLIC';
	let joinPolicy: CommunityJoinPolicy = 'OPEN';
	let themeColor = 'Default';
	let coverImageUrl = '';
	let avatarUrl = '';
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
	<div class="mx-auto w-full max-w-4xl space-y-6 pb-12">
		<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<h1 class="text-xl font-bold text-[#17161E] sm:text-2xl">Community Settings</h1>
				<p class="text-xs text-[#6B6878]">
					Configure identity, #hashtags, privacy policy, and storefront appearance.
				</p>
			</div>
			<a
				href={`/community/${community._id}`}
				class="inline-flex items-center gap-1.5 self-start rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#17161E] hover:bg-black/5"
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
			<form on:submit|preventDefault={handleSave} class="space-y-6">
				<!-- Identity -->
				<div class="rounded-3xl border border-black/8 bg-white/95 p-5 shadow-sm sm:p-6">
					<h2 class="text-sm font-bold text-[#17161E]">Identity &amp; Discovery</h2>
					<div class="mt-4 grid gap-4 sm:grid-cols-2">
						<div class="sm:col-span-2">
							<label for="comm-name" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Community Name
							</label>
							<input
								id="comm-name"
								type="text"
								bind:value={name}
								maxlength="80"
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] outline-none focus:border-[#513BE2]"
							/>
						</div>

						<div class="sm:col-span-2">
							<label for="comm-desc" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Description
							</label>
							<textarea
								id="comm-desc"
								bind:value={description}
								rows="3"
								maxlength="500"
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] outline-none focus:border-[#513BE2]"
							></textarea>
						</div>

						<div>
							<label for="comm-cat" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Category
							</label>
							<select
								id="comm-cat"
								bind:value={category}
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] outline-none focus:border-[#513BE2]"
							>
								{#each categories as cat}
									<option value={cat}>{cat}</option>
								{/each}
							</select>
						</div>

						<div>
							<label for="comm-hashtag" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Community #Hashtags
							</label>
							<div class="flex gap-2">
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
									class="flex-1 rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2]"
								/>
								<button
									type="button"
									on:click={addHashtag}
									class="rounded-xl bg-[#17161E] px-3.5 py-2 text-xs font-semibold text-white"
								>
									Add
								</button>
							</div>
							{#if hashtags.length > 0}
								<div class="mt-2 flex flex-wrap gap-1.5">
									{#each hashtags as tag}
										<button
											type="button"
											on:click={() => removeHashtag(tag)}
											class="inline-flex items-center gap-1 rounded-full bg-[#513BE2]/10 px-2.5 py-1 text-[11px] font-semibold text-[#513BE2]"
										>
											#{tag}
											<Icon icon="mdi:close" width="12" />
										</button>
									{/each}
								</div>
							{/if}
						</div>

						<div>
							<label for="comm-cover" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Cover Image URL
							</label>
							<input
								id="comm-cover"
								type="url"
								bind:value={coverImageUrl}
								placeholder="https://..."
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-xs text-[#17161E] outline-none focus:border-[#513BE2]"
							/>
						</div>

						<div>
							<label for="comm-avatar" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Avatar URL
							</label>
							<input
								id="comm-avatar"
								type="url"
								bind:value={avatarUrl}
								placeholder="https://..."
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-xs text-[#17161E] outline-none focus:border-[#513BE2]"
							/>
						</div>
					</div>
				</div>

				<!-- Access & Privacy -->
				<div class="rounded-3xl border border-black/8 bg-white/95 p-5 shadow-sm sm:p-6">
					<h2 class="text-sm font-bold text-[#17161E]">Visibility &amp; Join Policy</h2>
					<div class="mt-4 grid gap-4 sm:grid-cols-2">
						<div>
							<p class="mb-2 text-xs font-semibold text-[#17161E]">Visibility</p>
							<div class="space-y-2">
								{#each [
									{ id: 'PUBLIC', label: 'Public', desc: 'Discoverable on Discover & open storefront' },
									{ id: 'PRIVATE', label: 'Private', desc: 'Hidden from directory; members & invitees only' },
									{ id: 'PAID', label: 'Paid Membership', desc: 'Requires active paid tier to unlock member spaces' }
								] as opt}
									<button
										type="button"
										on:click={() => (visibility = opt.id as CommunityVisibility)}
										class="flex w-full items-start gap-2.5 rounded-2xl border p-3 text-left transition {visibility === opt.id
											? 'border-[#513BE2] bg-[#513BE2]/6'
											: 'border-black/10 hover:bg-black/2'}"
									>
										<div class="mt-0.5 h-4 w-4 rounded-full border-2 {visibility === opt.id ? 'border-[#513BE2] bg-[#513BE2]' : 'border-black/25'}"></div>
										<div>
											<p class="text-xs font-bold text-[#17161E]">{opt.label}</p>
											<p class="text-[11px] text-[#6B6878]">{opt.desc}</p>
										</div>
									</button>
								{/each}
							</div>
						</div>

						<div>
							<p class="mb-2 text-xs font-semibold text-[#17161E]">Join Policy</p>
							<div class="space-y-2">
								{#each [
									{ id: 'OPEN', label: 'Open Join', desc: 'Any authenticated user can join immediately' },
									{ id: 'APPROVAL', label: 'Request Approval', desc: 'Organizers review & approve join requests' },
									{ id: 'INVITE_ONLY', label: 'Invite Only', desc: 'Joining requires an invitation link or email invite' }
								] as opt}
									<button
										type="button"
										on:click={() => (joinPolicy = opt.id as CommunityJoinPolicy)}
										class="flex w-full items-start gap-2.5 rounded-2xl border p-3 text-left transition {joinPolicy === opt.id
											? 'border-[#513BE2] bg-[#513BE2]/6'
											: 'border-black/10 hover:bg-black/2'}"
									>
										<div class="mt-0.5 h-4 w-4 rounded-full border-2 {joinPolicy === opt.id ? 'border-[#513BE2] bg-[#513BE2]' : 'border-black/25'}"></div>
										<div>
											<p class="text-xs font-bold text-[#17161E]">{opt.label}</p>
											<p class="text-[11px] text-[#6B6878]">{opt.desc}</p>
										</div>
									</button>
								{/each}
							</div>
						</div>
					</div>
				</div>

				<!-- Theme Palette -->
				<div class="rounded-3xl border border-black/8 bg-white/95 p-5 shadow-sm sm:p-6">
					<h2 class="text-sm font-bold text-[#17161E]">Storefront Theme</h2>
					<div class="mt-3 flex flex-wrap gap-2.5">
						{#each colors.slice(0, 10) as c (c.name)}
							<button
								type="button"
								on:click={() => (themeColor = c.name)}
								class="flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition {themeColor === c.name
									? 'border-[#513BE2] ring-2 ring-[#513BE2]/25'
									: 'border-black/10'}"
							>
								<span
									class="h-4 w-4 rounded-full border border-black/10"
									style={`background: ${themeSwatch(c)};`}
								></span>
								{c.name}
							</button>
						{/each}
					</div>
				</div>

				<div class="flex justify-end">
					<button
						type="submit"
						disabled={saving}
						class="rounded-xl bg-gradient-to-r from-[#513BE2] to-[#DB3EC6] px-6 py-3 text-xs font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-50"
					>
						{saving ? 'Saving...' : 'Save Settings'}
					</button>
				</div>
			</form>

			<!-- Paid Membership Tiers Manager -->
			<div class="rounded-3xl border border-black/8 bg-white/95 p-5 shadow-sm sm:p-6">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h2 class="text-sm font-bold text-[#17161E]">Paid Membership Tiers</h2>
						<p class="text-xs text-[#6B6878]">
							Monetize your community with NGN (Paystack) or USD (Stripe) membership plans. Set Visibility to "Paid Membership" above to gate member rooms behind a tier.
						</p>
					</div>
				</div>

				{#if tiers.length > 0}
					<div class="mt-4 space-y-2.5">
						{#each tiers as tier (tier._id)}
							<div class="flex flex-col gap-3 rounded-2xl border border-black/8 bg-[#FAFAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
								<div>
									<div class="flex items-center gap-2">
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
										<p class="mt-0.5 text-xs text-[#6B6878]">{tier.description}</p>
									{/if}
								</div>

								<div class="flex items-center gap-2">
									<button
										type="button"
										on:click={() => handleToggleTier(tier)}
										class="rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#17161E] hover:bg-black/5"
									>
										{tier.isActive ? 'Pause' : 'Activate'}
									</button>
									<button
										type="button"
										on:click={() => handleDeleteTier(tier)}
										class="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100"
									>
										Delete
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}

				<div class="mt-5 grid gap-3 border-t border-black/6 pt-5 sm:grid-cols-2">
					<div>
						<label for="tier-name" class="mb-1 block text-xs font-semibold text-[#17161E]">Tier Name</label>
						<input
							id="tier-name"
							type="text"
							bind:value={tierName}
							placeholder="e.g. Pro Member"
							class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-2 text-xs text-[#17161E] outline-none focus:border-[#513BE2]"
						/>
					</div>
					<div class="grid grid-cols-3 gap-2">
						<div>
							<label for="tier-currency" class="mb-1 block text-xs font-semibold text-[#17161E]">Currency</label>
							<select
								id="tier-currency"
								bind:value={tierCurrency}
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-2.5 py-2 text-xs text-[#17161E]"
							>
								<option value="NGN">NGN</option>
								<option value="USD">USD</option>
							</select>
						</div>
						<div>
							<label for="tier-price" class="mb-1 block text-xs font-semibold text-[#17161E]">Price</label>
							<input
								id="tier-price"
								type="number"
								min="1"
								step="0.01"
								bind:value={tierPriceMajor}
								placeholder="5000"
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-2.5 py-2 text-xs text-[#17161E]"
							/>
						</div>
						<div>
							<label for="tier-interval" class="mb-1 block text-xs font-semibold text-[#17161E]">Interval</label>
							<select
								id="tier-interval"
								bind:value={tierInterval}
								class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-2 py-2 text-xs text-[#17161E]"
							>
								<option value="MONTHLY">Monthly</option>
								<option value="YEARLY">Yearly</option>
								<option value="ONE_TIME">One-Time</option>
							</select>
						</div>
					</div>
					<div class="sm:col-span-2">
						<label for="tier-desc" class="mb-1 block text-xs font-semibold text-[#17161E]">Description</label>
						<input
							id="tier-desc"
							type="text"
							bind:value={tierDescription}
							placeholder="Private rooms, direct AMA access, and early event invites"
							class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-2 text-xs text-[#17161E]"
						/>
					</div>
					<div class="sm:col-span-2">
						<label for="tier-perks" class="mb-1 block text-xs font-semibold text-[#17161E]">Perks (one per line)</label>
						<textarea
							id="tier-perks"
							rows="2"
							bind:value={tierPerksText}
							placeholder="VIP Lounge access&#10;Monthly founders office hours"
							class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-2 text-xs text-[#17161E]"
						></textarea>
					</div>
					<div class="sm:col-span-2 flex justify-end">
						<button
							type="button"
							disabled={creatingTier}
							on:click={handleCreateTier}
							class="rounded-xl bg-[#17161E] px-5 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
						>
							{creatingTier ? 'Adding...' : 'Add Membership Tier'}
						</button>
					</div>
				</div>
			</div>

			<!-- Danger Zone -->
			{#if isOwner}
				<div class="rounded-3xl border border-red-200 bg-red-50/70 p-5 sm:p-6">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div>
							<h3 class="text-sm font-bold text-red-700">Archive Community</h3>
							<p class="mt-0.5 text-xs text-red-600/90">
								Archiving hides the community from Discover and disables new joins.
							</p>
						</div>
						<button
							type="button"
							on:click={() => (showArchiveConfirm = true)}
							class="self-start rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700"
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
