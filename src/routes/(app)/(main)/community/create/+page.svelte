<script lang="ts">
	import { goto } from '$app/navigation';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import {
		createCommunityRoom,
		createCommunityTier,
		createStandaloneCommunity,
		uploadCommunityImage,
		type CommunityJoinPolicy,
		type CommunityRoomType,
		type CommunityTierBillingInterval,
		type CommunityVisibility
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { colors, themeSwatch, type Color } from '$lib/utils/colors';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import Icon from '@iconify/svelte';

	interface TierDraft {
		id: string;
		name: string;
		priceMajor: string;
		billingInterval: CommunityTierBillingInterval;
		description: string;
		perks: string[];
		perkInput: string;
	}

	interface StarterSpace {
		id: string;
		name: string;
		emoji: string;
		roomType: CommunityRoomType;
		description: string;
		locked?: boolean;
		enabled: boolean;
	}

	let name = '';
	let description = '';
	let category = 'Technology';
	let visibility: CommunityVisibility = 'PUBLIC';
	let joinPolicy: CommunityJoinPolicy = 'OPEN';
	let themeColor = colors[0]?.name || 'Default';

	let hashtagInput = '';
	let hashtags: string[] = [];
	let coverImageUrl = '';
	let avatarUrl = '';
	let uploadingCover = false;
	let uploadingAvatar = false;
	let submitting = false;
	let mobilePreviewOpen = false;

	let starterSpaces: StarterSpace[] = [
		{
			id: 'general',
			name: 'General Lounge',
			emoji: '💬',
			roomType: 'CHAT',
			description: 'Core hangout and introductions space (provisioned automatically).',
			locked: true,
			enabled: true
		},
		{
			id: 'announcements',
			name: 'Announcements',
			emoji: '📢',
			roomType: 'ANNOUNCEMENT',
			description: 'Official updates, pinned milestones, and organizer broadcasts.',
			enabled: true
		},
		{
			id: 'discussions',
			name: 'Discussions & Q&A',
			emoji: '🗣️',
			roomType: 'FORUM',
			description: 'Structured topic threads, feedback, and deep-dive conversations.',
			enabled: true
		},
		{
			id: 'intros',
			name: 'Introductions',
			emoji: '🤝',
			roomType: 'CHAT',
			description: 'Welcome channel for members to share what they are building.',
			enabled: false
		}
	];

	let tierDrafts: TierDraft[] = [
		{
			id: 'draft-1',
			name: 'All-Access Membership',
			priceMajor: '5000',
			billingInterval: 'MONTHLY',
			description: 'Full access to all community spaces, threads, live chat, and member events.',
			perks: ['Access all discussion & chat spaces', 'Member-only updates & resources'],
			perkInput: ''
		}
	];

	const categoryOptions: SelectOption[] = [
		{ value: 'Technology', label: 'Technology', icon: 'mdi:laptop', description: 'Developers, AI, SaaS & builders' },
		{ value: 'Design', label: 'Design', icon: 'mdi:palette-outline', description: 'UI/UX, creative & product design' },
		{ value: 'Business', label: 'Business', icon: 'mdi:briefcase-outline', description: 'Founders, operators & growth' },
		{ value: 'Creator', label: 'Creator', icon: 'mdi:star-four-points-outline', description: 'Media, artists & fan clubs' },
		{ value: 'Culture', label: 'Culture', icon: 'mdi:earth', description: 'Lifestyle, social & local guilds' },
		{ value: 'Education', label: 'Education', icon: 'mdi:school-outline', description: 'Cohorts, workshops & learning' },
		{ value: 'General', label: 'General', icon: 'mdi:apps', description: 'All-purpose community hub' }
	];

	const billingIntervalOptions: SelectOption[] = [
		{ value: 'MONTHLY', label: 'Monthly', icon: 'mdi:calendar-month-outline', description: 'Bills every 30 days' },
		{ value: 'YEARLY', label: 'Yearly', icon: 'mdi:calendar-range-outline', description: 'Annual membership' },
		{ value: 'ONE_TIME', label: 'One-Time Pass', icon: 'mdi:infinity', description: 'Single unlock payment' }
	];

	const suggestedTags = ['devfest', 'founders', 'tech', 'design', 'networking'];

	function addHashtag(raw?: string) {
		const source = typeof raw === 'string' ? raw : hashtagInput;
		const clean = source
			.trim()
			.replace(/^#+/, '')
			.toLowerCase()
			.replace(/[^a-z0-9_-]/g, '');
		if (clean.length >= 2 && !hashtags.includes(clean) && hashtags.length < 15) {
			hashtags = [...hashtags, clean];
		}
		if (typeof raw !== 'string') hashtagInput = '';
	}

	function removeHashtag(tag: string) {
		hashtags = hashtags.filter((t) => t !== tag);
	}

	function toggleStarterSpace(id: string) {
		starterSpaces = starterSpaces.map((s) =>
			s.id === id && !s.locked ? { ...s, enabled: !s.enabled } : s
		);
	}

	function addTierDraft() {
		if (tierDrafts.length >= 5) return;
		const idx = tierDrafts.length + 1;
		tierDrafts = [
			...tierDrafts,
			{
				id: `draft-${Date.now()}-${idx}`,
				name: idx === 2 ? 'Annual VIP Pass' : `Tier ${idx}`,
				priceMajor: idx === 2 ? '50000' : '10000',
				billingInterval: idx === 2 ? 'YEARLY' : 'MONTHLY',
				description: 'Priority access, private roundtables, and exclusive community perks.',
				perks: ['Everything in All-Access', 'Priority event access'],
				perkInput: ''
			}
		];
	}

	function removeTierDraft(id: string) {
		if (tierDrafts.length <= 1) return;
		tierDrafts = tierDrafts.filter((t) => t.id !== id);
	}

	function addPerkToDraft(id: string) {
		tierDrafts = tierDrafts.map((t) => {
			if (t.id !== id) return t;
			const clean = t.perkInput.trim();
			if (!clean || t.perks.includes(clean)) return { ...t, perkInput: '' };
			return { ...t, perks: [...t.perks, clean], perkInput: '' };
		});
	}

	function removePerkFromDraft(id: string, perk: string) {
		tierDrafts = tierDrafts.map((t) =>
			t.id === id ? { ...t, perks: t.perks.filter((p) => p !== perk) } : t
		);
	}

	function intervalSuffix(interval: CommunityTierBillingInterval): string {
		if (interval === 'ONE_TIME') return 'one-time';
		if (interval === 'YEARLY') return '/yr';
		return '/mo';
	}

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
		} catch (err: any) {
			toast.error(err?.message || 'Image upload failed');
		} finally {
			if (kind === 'cover') uploadingCover = false;
			else uploadingAvatar = false;
			input.value = '';
		}
	}

	$: if (visibility === 'PAID') joinPolicy = 'PAID';
	else if (visibility === 'PRIVATE' && joinPolicy === 'PAID') joinPolicy = 'INVITE_ONLY';
	else if (visibility === 'PUBLIC' && joinPolicy === 'PAID') joinPolicy = 'OPEN';

	$: previewSlug =
		name
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'your-community';

	$: selectedThemeObj = colors.find((c: Color) => c.name === themeColor) ?? colors[0];
	$: enabledSpaces = starterSpaces.filter((s) => s.enabled);
	$: firstValidTier = tierDrafts.find((t) => majorToKobo(t.priceMajor, 'NGN') >= 10000) ?? tierDrafts[0];

	async function submit() {
		if (!name.trim() || name.trim().length < 2) {
			toast.warning('Community name must be at least 2 characters.');
			return;
		}

		if (visibility === 'PAID') {
			if (tierDrafts.length === 0) {
				toast.warning('Add at least one NGN membership plan for a Paid Community.');
				return;
			}
			for (const t of tierDrafts) {
				if (!t.name.trim() || t.name.trim().length < 2) {
					toast.warning('Every membership plan needs a name (at least 2 characters).');
					return;
				}
				if (majorToKobo(t.priceMajor, 'NGN') < 10000) {
					toast.warning(`Plan "${t.name.trim()}" must be at least ₦100.`);
					return;
				}
			}
		}

		if (hashtagInput.trim()) addHashtag();
		submitting = true;
		try {
			const created = await createStandaloneCommunity({
				name: name.trim(),
				description: description.trim() || undefined,
				category,
				visibility,
				joinPolicy,
				themeColor,
				hashtags,
				coverImageUrl: coverImageUrl || undefined,
				avatarUrl: avatarUrl || undefined,
				monetizationConfig:
					visibility === 'PAID' ? { isPaid: true, currency: 'NGN' } : { isPaid: false }
			});

			// Provision selected non-default starter spaces
			const extraSpaces = starterSpaces.filter((s) => s.enabled && !s.locked);
			const spaceTasks = extraSpaces.map((s) =>
				createCommunityRoom(
					created._id,
					{
						name: s.name,
						description: s.description,
						emoji: s.emoji,
						visibility: 'PUBLIC',
						roomType: s.roomType
					},
					'COMMUNITY'
				)
			);

			// Provision NGN membership plans immediately when visibility === 'PAID'
			let tierFailureCount = 0;
			if (visibility === 'PAID') {
				const tierResults = await Promise.allSettled(
					tierDrafts.map((t) =>
						createCommunityTier(created._id, {
							name: t.name.trim(),
							description: t.description.trim() || undefined,
							currency: 'NGN',
							priceKobo: majorToKobo(t.priceMajor, 'NGN'),
							billingInterval: t.billingInterval,
							perks: t.perks
						})
					)
				);
				tierFailureCount = tierResults.filter((r) => r.status === 'rejected').length;
			}

			if (spaceTasks.length > 0) {
				await Promise.allSettled(spaceTasks);
			}

			if (tierFailureCount > 0) {
				toast.warning(
					`Created "${created.name}", though ${tierFailureCount} membership plan(s) could not be saved. Review in Settings.`
				);
				goto(`/community/${created._id}/settings?section=tiers`);
				return;
			}

			toast.success(
				visibility === 'PAID'
					? `Launched "${created.name}" with ${tierDrafts.length} NGN membership plan${tierDrafts.length === 1 ? '' : 's'}!`
					: `Launched "${created.name}"!`
			);
			void trackUserAction('community_created', { delayMs: 2500 });
			goto(`/community/${created._id}`);
		} catch (e: any) {
			toast.error(e?.message || 'Failed to create community');
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Create Community Studio | Rondwell</title>
</svelte:head>

<div class="mx-auto w-full min-w-0 max-w-6xl pb-10">
	<!-- Studio Header -->
	<div class="mb-6 flex items-start gap-3 sm:items-center">
		<a
			href="/community"
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-black/10 bg-white/95 text-[#17161E] shadow-2xs transition hover:bg-white"
			aria-label="Back to communities"
		>
			<Icon icon="mdi:arrow-left" width="18" />
		</a>
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-2">
				<span class="inline-flex items-center gap-1 rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-[#513BE2] uppercase">
					Community Launch Studio
				</span>
			</div>
			<h1 class="mt-1 text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">
				Create Standalone Community
			</h1>
			<p class="mt-0.5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
				Design your brand, pick starter discussion spaces, configure NGN membership plans, and launch instantly.
			</p>
		</div>
	</div>

	<div class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
		<!-- LEFT: Guided Setup Steps -->
		<div class="min-w-0 space-y-5">
			<!-- STEP 01: Brand & Identity -->
			<section class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_6px_28px_rgba(17,15,28,0.05)] sm:rounded-3xl">
				<div class="flex items-center justify-between border-b border-black/6 px-4 py-3 sm:px-6">
					<div class="flex items-center gap-2.5">
						<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#17161E] text-[11px] font-bold text-white">
							01
						</span>
						<h2 class="text-sm font-bold text-[#17161E]">Brand &amp; Discovery Identity</h2>
					</div>
					<span class="text-[11px] font-medium text-[#6B6878]">Storefront details</span>
				</div>

				<!-- Edge-to-edge Cover + Overlapping Logo -->
				<div class="relative">
					<div
						class="relative h-36 w-full overflow-hidden sm:h-44"
						style={`background: ${
							coverImageUrl
								? '#17161E'
								: selectedThemeObj?.backdrop ||
									'linear-gradient(135deg, #513BE2 0%, #963DD4 52%, #DB3EC6 100%)'
						};`}
					>
						{#if coverImageUrl}
							<img src={coverImageUrl} alt="Cover preview" class="h-full w-full object-cover" />
						{:else}
							<div class="absolute inset-0 bg-gradient-to-br from-[#513BE2]/90 via-[#963DD4]/80 to-[#DB3EC6]/85"></div>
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
									class="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-black/75"
								>
									<Icon icon="mdi:close" width="14" />
									Remove
								</button>
							{/if}
							<label class="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm backdrop-blur-md transition hover:bg-black/80">
								<Icon icon={uploadingCover ? 'mdi:loading' : 'mdi:image-plus'} class={uploadingCover ? 'animate-spin' : ''} width="15" />
								{uploadingCover ? 'Uploading...' : 'Upload Cover'}
								<input type="file" accept="image/*" class="hidden" on:change={(e) => handleImagePick(e, 'cover')} />
							</label>
						</div>
					</div>

					<label
						class="relative z-10 -mt-10 ml-4 flex h-[72px] w-[72px] shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg transition hover:scale-[1.02] sm:-mt-11 sm:ml-6 sm:h-20 sm:w-20"
						aria-label="Upload community logo"
					>
						{#if avatarUrl}
							<img src={avatarUrl} alt="Avatar preview" class="h-full w-full object-cover" />
						{:else}
							<div class="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-[#513BE2]">
								<Icon icon={uploadingAvatar ? 'mdi:loading' : 'mdi:camera-plus'} class={uploadingAvatar ? 'animate-spin' : ''} width="20" />
								<span>Logo</span>
							</div>
						{/if}
						<input type="file" accept="image/*" class="hidden" on:change={(e) => handleImagePick(e, 'avatar')} />
					</label>
				</div>

				<div class="space-y-5 p-4 pt-4 sm:p-6 sm:pt-5">
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
						<div class="min-w-0 sm:col-span-2">
							<label for="comm-name" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Community Name *
							</label>
							<input
								id="comm-name"
								type="text"
								bind:value={name}
								maxlength="120"
								placeholder="e.g. Lagos Tech Builders Guild"
								class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] transition focus:border-[#513BE2] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#513BE2]/15"
							/>
							<p class="mt-1.5 flex items-center gap-1 truncate text-[11px] text-[#6B6878]">
								<Icon icon="mdi:link-variant" width="13" class="shrink-0 text-[#513BE2]" />
								<span class="truncate">rondwell.com/communities/<strong class="font-semibold text-[#17161E]">{previewSlug}</strong></span>
							</p>
						</div>

						<div class="min-w-0">
							<label for="comm-cat" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
								Category
							</label>
							<CustomSelect
								id="comm-cat"
								bind:value={category}
								options={categoryOptions}
								placeholder="Select category"
								ariaLabel="Community category"
								minWidth={220}
							/>
						</div>
					</div>

					<div>
						<div class="mb-1.5 flex items-center justify-between">
							<label for="comm-desc" class="block text-xs font-semibold text-[#17161E]">
								Description
							</label>
							<span class="text-[11px] text-[#8E8B9B]">{description.length}/2000</span>
						</div>
						<textarea
							id="comm-desc"
							bind:value={description}
							rows="3"
							maxlength="2000"
							placeholder="Tell members what discussions, events, and resources they will find here..."
							class="w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] transition focus:border-[#513BE2] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#513BE2]/15"
						></textarea>
					</div>

					<div>
						<label for="comm-tags" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
							Community Hashtags
						</label>
						<div class="flex items-center gap-2">
							<input
								id="comm-tags"
								type="text"
								bind:value={hashtagInput}
								placeholder="Add #hashtag (e.g. devfest, founders)"
								on:keydown={(e) => {
									if (e.key === 'Enter' || e.key === ',') {
										e.preventDefault();
										addHashtag();
									}
								}}
								class="min-h-[42px] min-w-0 flex-1 rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2 text-sm text-[#17161E] transition focus:border-[#513BE2] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#513BE2]/15"
							/>
							<button
								type="button"
								on:click={() => addHashtag()}
								class="min-h-[42px] shrink-0 rounded-xl bg-[#F4F3FF] px-4 py-2 text-xs font-semibold text-[#513BE2] transition hover:bg-[#EAE7FF]"
							>
								Add Tag
							</button>
						</div>

						{#if hashtags.length > 0}
							<div class="mt-2.5 flex flex-wrap gap-1.5">
								{#each hashtags as tag (tag)}
									<span class="inline-flex items-center gap-1 rounded-full bg-[#F4F3FF] px-3 py-1 text-xs font-semibold text-[#513BE2]">
										#{tag}
										<button
											type="button"
											on:click={() => removeHashtag(tag)}
											aria-label="Remove #{tag}"
											class="rounded-full p-0.5 hover:bg-[#513BE2]/15"
										>
											<Icon icon="mdi:close" width="13" />
										</button>
									</span>
								{/each}
							</div>
						{/if}

						{#if hashtags.length < 5}
							<div class="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
								<span class="shrink-0 text-[11px] font-medium text-[#8E8B9B]">Quick topics:</span>
								{#each suggestedTags.filter((t) => !hashtags.includes(t)) as tag}
									<button
										type="button"
										on:click={() => addHashtag(tag)}
										class="shrink-0 rounded-full border border-black/8 bg-[#FAFAFC] px-2.5 py-1 text-[11px] font-medium text-[#5F5C6D] transition hover:border-[#513BE2]/30 hover:text-[#513BE2]"
									>
										+{tag}
									</button>
								{/each}
							</div>
						{/if}
					</div>

					<div>
						<p class="mb-2 text-xs font-semibold text-[#17161E]">Storefront Theme Palette</p>
						<div class="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap">
							{#each colors.slice(0, 10) as c (c.name)}
								<button
									type="button"
									on:click={() => (themeColor = c.name)}
									class="inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition {themeColor === c.name
										? 'border-[#513BE2] bg-[#F4F3FF] text-[#17161E] ring-2 ring-[#513BE2]/20'
										: 'border-black/10 bg-white text-[#4B4958] hover:bg-[#FAFAFC]'}"
								>
									<span
										class="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
										style={`background: ${themeSwatch(c)};`}
									></span>
									<span>{c.name}</span>
								</button>
							{/each}
						</div>
					</div>
				</div>
			</section>

			<!-- STEP 02: Starter Spaces Blueprint -->
			<section class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-[0_6px_28px_rgba(17,15,28,0.05)] sm:rounded-3xl sm:p-6">
				<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2.5">
						<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#17161E] text-[11px] font-bold text-white">
							02
						</span>
						<div>
							<h2 class="text-sm font-bold text-[#17161E]">Starter Spaces Blueprint</h2>
							<p class="text-[11px] text-[#6B6878]">
								Pre-populate your community with organized discussion &amp; chat rooms.
							</p>
						</div>
					</div>
					<span class="rounded-full bg-[#513BE2]/10 px-2.5 py-1 text-[11px] font-bold text-[#513BE2]">
						{enabledSpaces.length} selected
					</span>
				</div>

				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
					{#each starterSpaces as space (space.id)}
						<button
							type="button"
							disabled={space.locked}
							on:click={() => toggleStarterSpace(space.id)}
							class="flex min-h-[68px] items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition {space.enabled
								? 'border-[#513BE2]/45 bg-[#F8F7FF]'
								: 'border-black/10 bg-[#FAFAFC] opacity-80 hover:opacity-100'} {space.locked ? 'cursor-default' : ''}"
						>
							<div class="flex min-w-0 items-start gap-2.5">
								<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-lg shadow-2xs ring-1 ring-black/6">
									{space.emoji}
								</span>
								<div class="min-w-0">
									<div class="flex flex-wrap items-center gap-1.5">
										<p class="text-xs font-bold text-[#17161E]">{space.name}</p>
										<span class="rounded-md bg-black/5 px-1.5 py-0.5 text-[10px] font-semibold text-[#5F5C6D]">
											{space.roomType === 'ANNOUNCEMENT' ? 'Updates' : space.roomType === 'FORUM' ? 'Forum' : 'Chat'}
										</span>
									</div>
									<p class="mt-0.5 text-[11px] leading-snug text-[#6B6878]">
										{space.description}
									</p>
								</div>
							</div>

							<span
								class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition {space.enabled
									? 'border-[#513BE2] bg-[#513BE2] text-white'
									: 'border-black/20 bg-white'}"
							>
								{#if space.enabled}
									<Icon icon={space.locked ? 'mdi:lock-outline' : 'mdi:check'} width="12" />
								{/if}
							</span>
						</button>
					{/each}
				</div>
			</section>

			<!-- STEP 03: Access & NGN Monetization -->
			<section class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-[0_6px_28px_rgba(17,15,28,0.05)] sm:rounded-3xl sm:p-6">
				<div class="mb-4 flex items-center justify-between gap-2">
					<div class="flex items-center gap-2.5">
						<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#17161E] text-[11px] font-bold text-white">
							03
						</span>
						<div>
							<h2 class="text-sm font-bold text-[#17161E]">Access &amp; Membership Plans</h2>
							<p class="text-[11px] text-[#6B6878]">
								Choose who can enter and optionally launch paid plans in NGN (₦).
							</p>
						</div>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
					{#each [
						{ id: 'PUBLIC', title: 'Public', desc: 'Discoverable & open to browse', icon: 'mdi:earth' },
						{ id: 'PRIVATE', title: 'Private', desc: 'Invite or approval only', icon: 'mdi:lock-outline' },
						{ id: 'PAID', title: 'Paid Membership', desc: 'Monetize with NGN plans', icon: 'mdi:crown-outline' }
					] as vis}
						{@const active = visibility === vis.id}
						<button
							type="button"
							on:click={() => (visibility = vis.id as CommunityVisibility)}
							class="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition sm:flex-col sm:items-start {active
								? 'border-[#513BE2] bg-[#F4F3FF] ring-2 ring-[#513BE2]/12'
								: 'border-black/10 bg-white hover:bg-[#FAFAFC]'}"
						>
							<div class="flex min-w-0 items-center gap-3 sm:w-full sm:items-start sm:justify-between">
								<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl {active ? 'bg-[#513BE2] text-white' : 'bg-black/5 text-[#6B6878]'}">
									<Icon icon={vis.icon} width="18" />
								</div>
								<div class="min-w-0 flex-1 sm:hidden">
									<p class="text-sm font-bold text-[#17161E]">{vis.title}</p>
									<p class="text-[11px] text-[#6B6878]">{vis.desc}</p>
								</div>
								{#if active}
									<Icon icon="solar:check-circle-bold" width="18" class="hidden shrink-0 text-[#513BE2] sm:block" />
								{/if}
							</div>
							<div class="hidden sm:block">
								<p class="text-sm font-bold text-[#17161E]">{vis.title}</p>
								<p class="mt-0.5 text-[11px] leading-snug text-[#6B6878]">{vis.desc}</p>
							</div>
							{#if active}
								<Icon icon="solar:check-circle-bold" width="18" class="shrink-0 text-[#513BE2] sm:hidden" />
							{/if}
						</button>
					{/each}
				</div>

				{#if visibility !== 'PAID'}
					<div class="mt-4">
						<p class="mb-2 text-xs font-semibold text-[#17161E]">Join Policy</p>
						<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
							{#each [
								{ id: 'OPEN', label: 'Instant Join', desc: 'Anyone can enter immediately' },
								{ id: 'APPROVAL', label: 'Require Approval', desc: 'Review join requests first' },
								{ id: 'INVITE_ONLY', label: 'Invite Only', desc: 'Private links or email invites' }
							] as jp}
								{@const active = joinPolicy === jp.id}
								<button
									type="button"
									on:click={() => (joinPolicy = jp.id as CommunityJoinPolicy)}
									class="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition sm:flex-col sm:items-start {active
										? 'border-[#17161E] bg-[#17161E] text-white shadow-xs'
										: 'border-black/10 bg-[#FAFAFC] text-[#17161E] hover:bg-black/5'}"
								>
									<span class="text-xs font-semibold">{jp.label}</span>
									<span class="text-[11px] {active ? 'text-white/75' : 'text-[#6B6878]'}">{jp.desc}</span>
								</button>
							{/each}
						</div>
					</div>
				{:else}
					<!-- Inline NGN Membership Plans Builder -->
					<div class="mt-5 rounded-2xl border border-[#513BE2]/25 bg-gradient-to-b from-[#F7F5FF] to-white p-4 sm:p-5">
						<div class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
							<div>
								<div class="flex flex-wrap items-center gap-2">
									<h3 class="text-sm font-bold text-[#17161E]">Membership Plans</h3>
									<span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
										₦ NGN Supported
									</span>
								</div>
								<p class="mt-0.5 text-[11px] text-[#6B6878]">
									Configure at least one plan below so visitors can join &amp; unlock member spaces immediately at launch.
								</p>
							</div>
							{#if tierDrafts.length < 5}
								<button
									type="button"
									on:click={addTierDraft}
									class="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1 rounded-xl border border-[#513BE2]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#513BE2] transition hover:bg-[#513BE2]/8"
								>
									<Icon icon="mdi:plus" width="15" />
									Add Another Plan
								</button>
							{/if}
						</div>

						<div class="space-y-4">
							{#each tierDrafts as tier, idx (tier.id)}
								{@const liveKobo = majorToKobo(tier.priceMajor, 'NGN')}
								<div class="rounded-2xl border border-black/10 bg-white p-4 shadow-2xs">
									<div class="mb-3 flex items-center justify-between gap-2">
										<div class="flex items-center gap-2">
											<span class="flex h-6 w-6 items-center justify-center rounded-lg bg-[#513BE2]/10 text-[11px] font-bold text-[#513BE2]">
												#{idx + 1}
											</span>
											<span class="text-xs font-bold text-[#17161E]">
												{tier.name.trim() || `Plan ${idx + 1}`}
											</span>
											{#if liveKobo >= 10000}
												<span class="rounded-full bg-[#F4F3FF] px-2.5 py-0.5 text-[11px] font-bold text-[#513BE2]">
													{formatMoney(liveKobo, 'NGN')} {intervalSuffix(tier.billingInterval)}
												</span>
											{/if}
										</div>
										{#if tierDrafts.length > 1}
											<button
												type="button"
												on:click={() => removeTierDraft(tier.id)}
												class="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
											>
												<Icon icon="mdi:trash-can-outline" width="14" />
												Remove
											</button>
										{/if}
									</div>

									<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
										<div class="min-w-0 sm:col-span-1">
											<label for={`tier-name-${tier.id}`} class="mb-1 block text-[11px] font-semibold text-[#17161E]">
												Plan Name *
											</label>
											<input
												id={`tier-name-${tier.id}`}
												type="text"
												bind:value={tier.name}
												maxlength="80"
												placeholder="e.g. All-Access"
												class="min-h-[42px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-2 text-sm text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
											/>
										</div>

										<div class="min-w-0">
											<label for={`tier-price-${tier.id}`} class="mb-1 block text-[11px] font-semibold text-[#17161E]">
												Price (NGN) *
											</label>
											<div class="flex min-h-[42px] items-center overflow-hidden rounded-xl border border-black/10 bg-[#FAFAFC] focus-within:border-[#513BE2] focus-within:bg-white">
												<span class="flex h-full shrink-0 items-center border-r border-black/8 bg-black/[0.03] px-3 text-xs font-bold text-[#17161E]">
													₦ NGN
												</span>
												<input
													id={`tier-price-${tier.id}`}
													type="number"
													min="100"
													step="50"
													bind:value={tier.priceMajor}
													placeholder="5000"
													class="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm font-semibold text-[#17161E] outline-none"
												/>
											</div>
										</div>

										<div class="min-w-0">
											<label for={`tier-interval-${tier.id}`} class="mb-1 block text-[11px] font-semibold text-[#17161E]">
												Billing Cadence
											</label>
											<CustomSelect
												id={`tier-interval-${tier.id}`}
												bind:value={tier.billingInterval}
												options={billingIntervalOptions}
												ariaLabel="Billing cadence"
												minWidth={200}
											/>
										</div>
									</div>

									<div class="mt-3">
										<label for={`tier-desc-${tier.id}`} class="mb-1 block text-[11px] font-semibold text-[#17161E]">
											Plan Summary
										</label>
										<input
											id={`tier-desc-${tier.id}`}
											type="text"
											bind:value={tier.description}
											maxlength="240"
											placeholder="Describe what members unlock with this tier..."
											class="min-h-[40px] w-full rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-2 text-xs text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
										/>
									</div>

									<div class="mt-3">
										<label for={`tier-perk-${tier.id}`} class="mb-1 block text-[11px] font-semibold text-[#17161E]">
											Member Perks
										</label>
										<div class="flex items-center gap-2">
											<input
												id={`tier-perk-${tier.id}`}
												type="text"
												bind:value={tier.perkInput}
												placeholder="e.g. Monthly office hours"
												on:keydown={(e) => {
													if (e.key === 'Enter') {
														e.preventDefault();
														addPerkToDraft(tier.id);
													}
												}}
												class="min-h-[38px] min-w-0 flex-1 rounded-xl border border-black/10 bg-[#FAFAFC] px-3 py-1.5 text-xs text-[#17161E] outline-none focus:border-[#513BE2] focus:bg-white"
											/>
											<button
												type="button"
												on:click={() => addPerkToDraft(tier.id)}
												class="min-h-[38px] shrink-0 rounded-xl bg-[#17161E] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
											>
												Add Perk
											</button>
										</div>

										{#if tier.perks.length > 0}
											<div class="mt-2 flex flex-wrap gap-1.5">
												{#each tier.perks as perk}
													<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200/70">
														<Icon icon="mdi:check" width="12" class="text-emerald-600" />
														<span>{perk}</span>
														<button
															type="button"
															on:click={() => removePerkFromDraft(tier.id, perk)}
															aria-label="Remove perk"
															class="ml-0.5 rounded-full p-0.5 text-emerald-700 hover:bg-emerald-200/60"
														>
															<Icon icon="mdi:close" width="11" />
														</button>
													</span>
												{/each}
											</div>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Mobile Collapsible Storefront Preview -->
				<div class="mt-5 lg:hidden">
					<button
						type="button"
						on:click={() => (mobilePreviewOpen = !mobilePreviewOpen)}
						class="flex min-h-[42px] w-full items-center justify-between rounded-xl border border-black/10 bg-[#FAFAFC] px-4 py-2.5 text-xs font-semibold text-[#17161E]"
					>
						<span class="inline-flex items-center gap-2">
							<Icon icon="mdi:eye-outline" width="16" class="text-[#513BE2]" />
							Preview Storefront Card
						</span>
						<Icon icon={mobilePreviewOpen ? 'mdi:chevron-up' : 'mdi:chevron-down'} width="18" />
					</button>

					{#if mobilePreviewOpen}
						<div class="mt-3 overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm">
							<div
								class="relative h-24 w-full"
								style={`background: ${
									coverImageUrl
										? '#17161E'
										: selectedThemeObj?.backdrop ||
											'linear-gradient(135deg, #513BE2 0%, #963DD4 52%, #DB3EC6 100%)'
								};`}
							>
								{#if coverImageUrl}
									<img src={coverImageUrl} alt="Preview" class="h-full w-full object-cover" />
								{:else}
									<div class="absolute inset-0 bg-gradient-to-br from-[#513BE2]/85 via-[#963DD4]/80 to-[#DB3EC6]/85"></div>
								{/if}
								<span class="absolute top-2.5 right-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-bold text-[#17161E]">
									{visibility === 'PAID'
										? firstValidTier
											? `₦${Number(firstValidTier.priceMajor || 0).toLocaleString()} ${intervalSuffix(firstValidTier.billingInterval)}`
											: 'Paid · NGN'
										: category}
								</span>
							</div>
							<div class="p-4 pt-2">
								<div class="relative z-10 -mt-9 mb-2 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-md">
									{#if avatarUrl}
										<img src={avatarUrl} alt="Logo" class="h-full w-full object-cover" />
									{:else}
										<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-lg font-bold text-white">
											{(name.trim() || 'C').charAt(0).toUpperCase()}
										</div>
									{/if}
								</div>
								<p class="truncate text-sm font-bold text-[#17161E]">{name.trim() || 'Your Community Name'}</p>
								<p class="mt-0.5 line-clamp-2 text-xs text-[#6B6878]">
									{description.trim() || 'Describe your community discussions, events, and member benefits.'}
								</p>
							</div>
						</div>
					{/if}
				</div>

				<!-- Launch Footer -->
				<div class="mt-6 flex flex-col-reverse gap-2.5 border-t border-black/8 pt-5 sm:flex-row sm:items-center sm:justify-end">
					<a
						href="/community"
						class="flex min-h-[44px] items-center justify-center rounded-xl border border-black/10 px-5 py-2.5 text-sm font-medium text-[#6B6878] transition hover:bg-black/5 sm:w-auto"
					>
						Cancel
					</a>
					<button
						type="button"
						disabled={submitting || !name.trim()}
						on:click={submit}
						class="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#513BE2] via-[#963DD4] to-[#DB3EC6] px-6 py-2.5 text-sm font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-50 sm:w-auto"
					>
						{#if submitting}
							<Icon icon="mdi:loading" class="animate-spin" width="16" /> Launching Studio...
						{:else}
							<Icon icon="mdi:rocket-launch-outline" width="16" />
							{visibility === 'PAID' ? 'Launch Paid Community' : 'Launch Community'}
						{/if}
					</button>
				</div>
			</section>
		</div>

		<!-- RIGHT: Sticky Live Storefront Preview (Desktop) -->
		<aside class="hidden lg:block">
			<div class="sticky top-6 space-y-4">
				<div class="overflow-hidden rounded-3xl border border-black/[0.08] bg-white shadow-[0_12px_36px_rgba(17,15,28,0.07)]">
					<div class="border-b border-black/6 bg-[#FAFAFC] px-4 py-2.5">
						<p class="text-[11px] font-bold tracking-wide text-[#6B6878] uppercase">
							Live Storefront Preview
						</p>
					</div>

					<div
						class="relative h-28 w-full overflow-hidden"
						style={`background: ${
							coverImageUrl
								? '#17161E'
								: selectedThemeObj?.backdrop ||
									'linear-gradient(135deg, #513BE2 0%, #963DD4 52%, #DB3EC6 100%)'
						};`}
					>
						{#if coverImageUrl}
							<img src={coverImageUrl} alt="Preview" class="h-full w-full object-cover" />
						{:else}
							<div class="absolute inset-0 bg-gradient-to-br from-[#513BE2]/90 via-[#963DD4]/80 to-[#DB3EC6]/85"></div>
							<div
								class="pointer-events-none absolute inset-0 opacity-25"
								style="background-image: radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px); background-size: 14px 14px;"
							></div>
						{/if}
						<div class="absolute top-2.5 right-2.5">
							{#if visibility === 'PAID'}
								<span class="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-bold text-[#17161E] shadow-xs">
									<Icon icon="mdi:crown" width="12" /> Paid
								</span>
							{:else if visibility === 'PRIVATE'}
								<span class="inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-[10px] font-semibold text-white">
									<Icon icon="mdi:lock-outline" width="11" /> Private
								</span>
							{:else}
								<span class="rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#17161E]">
									{category}
								</span>
							{/if}
						</div>
					</div>

					<div class="p-4 pt-2">
						<div class="relative z-10 -mt-9 mb-2.5 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-md">
							{#if avatarUrl}
								<img src={avatarUrl} alt="Logo" class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-xl font-bold text-white">
									{(name.trim() || 'C').charAt(0).toUpperCase()}
								</div>
							{/if}
						</div>

						<h3 class="truncate text-base font-bold text-[#17161E]">
							{name.trim() || 'Your Community Name'}
						</h3>
						<p class="mt-1 line-clamp-3 text-xs leading-relaxed text-[#6B6878]">
							{description.trim() || 'Share your mission, discussions, live rooms, and connected events with members.'}
						</p>

						{#if hashtags.length > 0}
							<div class="mt-3 flex flex-wrap gap-1">
								{#each hashtags.slice(0, 5) as tag}
									<span class="rounded-full bg-[#F4F3FF] px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]">
										#{tag}
									</span>
								{/each}
							</div>
						{/if}

						<!-- Starter Spaces Preview -->
						<div class="mt-4 border-t border-black/6 pt-3">
							<p class="mb-2 text-[10px] font-bold tracking-wide text-[#6B6878] uppercase">
								Included Spaces ({enabledSpaces.length})
							</p>
							<div class="space-y-1.5">
								{#each enabledSpaces as sp (sp.id)}
									<div class="flex items-center justify-between rounded-xl bg-[#FAFAFC] px-2.5 py-1.5 text-xs">
										<span class="flex items-center gap-1.5 font-medium text-[#17161E]">
											<span>{sp.emoji}</span>
											<span class="truncate">{sp.name}</span>
										</span>
										{#if visibility === 'PAID'}
											<Icon icon="mdi:lock-outline" width="13" class="text-[#8E8B9B]" />
										{/if}
									</div>
								{/each}
							</div>
						</div>

						{#if visibility === 'PAID' && tierDrafts.length > 0}
							<div class="mt-4 border-t border-black/6 pt-3">
								<p class="mb-2 text-[10px] font-bold tracking-wide text-[#6B6878] uppercase">
									NGN Membership Plans ({tierDrafts.length})
								</p>
								<div class="space-y-1.5">
									{#each tierDrafts as t (t.id)}
										<div class="flex items-center justify-between rounded-xl border border-[#513BE2]/20 bg-[#F7F5FF] px-3 py-2 text-xs">
											<span class="truncate font-semibold text-[#17161E]">
												{t.name.trim() || 'Plan'}
											</span>
											<span class="shrink-0 font-bold text-[#513BE2]">
												{formatMoney(majorToKobo(t.priceMajor, 'NGN'), 'NGN')}
												<span class="font-normal text-[#6B6878]">{intervalSuffix(t.billingInterval)}</span>
											</span>
										</div>
									{/each}
								</div>
							</div>
						{/if}
					</div>
				</div>
			</div>
		</aside>
	</div>
</div>
