<script lang="ts">
	import { goto } from '$app/navigation';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import {
		createStandaloneCommunity,
		uploadCommunityImage,
		type CommunityJoinPolicy,
		type CommunityVisibility
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { colors, themeSwatch, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	let name = '';
	let description = '';
	let category = 'Technology';
	let visibility: CommunityVisibility = 'PUBLIC';
	let joinPolicy: CommunityJoinPolicy = 'OPEN';
	let themeColor = colors[0]?.name || 'Default';
	let currency: 'NGN' | 'USD' = 'NGN';

	let hashtagInput = '';
	let hashtags: string[] = [];
	let coverImageUrl = '';
	let avatarUrl = '';
	let uploadingCover = false;
	let uploadingAvatar = false;
	let submitting = false;

	const categoryOptions: SelectOption[] = [
		{ value: 'Technology', label: 'Technology', icon: 'mdi:laptop', description: 'Developers, AI, SaaS & builders' },
		{ value: 'Design', label: 'Design', icon: 'mdi:palette-outline', description: 'UI/UX, creative & product design' },
		{ value: 'Business', label: 'Business', icon: 'mdi:briefcase-outline', description: 'Founders, operators & growth' },
		{ value: 'Creator', label: 'Creator', icon: 'mdi:star-four-points-outline', description: 'Media, artists & fan clubs' },
		{ value: 'Culture', label: 'Culture', icon: 'mdi:earth', description: 'Lifestyle, social & local guilds' },
		{ value: 'Education', label: 'Education', icon: 'mdi:school-outline', description: 'Cohorts, workshops & learning' },
		{ value: 'General', label: 'General', icon: 'mdi:apps', description: 'All-purpose community hub' }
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

	async function submit() {
		if (!name.trim() || name.trim().length < 2) {
			toast.warning('Community name must be at least 2 characters.');
			return;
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
					visibility === 'PAID' ? { isPaid: true, currency } : { isPaid: false }
			});
			toast.success(`Created "${created.name}"!`);
			goto(`/community/${created._id}`);
		} catch (e: any) {
			toast.error(e?.message || 'Failed to create community');
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Create Community | Rondwell</title>
</svelte:head>

<div class="mx-auto w-full min-w-0 max-w-3xl pb-8">
	<!-- Page Header -->
	<div class="mb-5 flex items-start gap-3 sm:items-center">
		<a
			href="/community"
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-black/10 bg-white/90 text-[#17161E] shadow-2xs transition hover:bg-white"
			aria-label="Back to communities"
		>
			<Icon icon="mdi:arrow-left" width="18" />
		</a>
		<div class="min-w-0 flex-1">
			<h1 class="text-xl font-bold tracking-tight text-[#17161E] sm:text-2xl">
				Create Standalone Community
			</h1>
			<p class="mt-0.5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
				Launch your own forum, chat rooms, hashtags, and connected event ecosystem.
			</p>
		</div>
	</div>

	<!-- Single-layer Elevated Form Card -->
	<div class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_6px_28px_rgba(17,15,28,0.06)] sm:rounded-3xl">
		<!-- Edge-to-edge Cover + Overlapping Logo -->
		<div class="relative">
			<div
				class="relative h-36 w-full overflow-hidden sm:h-48"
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
					<div class="absolute inset-0 bg-gradient-to-br from-[#513BE2]/85 via-[#963DD4]/75 to-[#DB3EC6]/80"></div>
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
				class="relative z-10 -mt-10 ml-4 flex h-[72px] w-[72px] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg transition hover:scale-[1.02] sm:-mt-11 sm:ml-6 sm:h-20 sm:w-20"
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

		<!-- Form Body -->
		<div class="space-y-6 p-4 pt-4 sm:p-6 sm:pt-5">
			<!-- Name & Category -->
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

			<!-- Description -->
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

			<!-- Hashtags -->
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
				{:else}
					<div class="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
						<span class="shrink-0 text-[11px] font-medium text-[#8E8B9B]">Suggestions:</span>
						{#each suggestedTags as tag}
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

			<!-- Visibility & Access -->
			<div>
				<p class="mb-2 text-xs font-semibold text-[#17161E]">Access &amp; Monetization</p>
				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
					{#each [
						{ id: 'PUBLIC', title: 'Public', desc: 'Discoverable & open to browse', icon: 'mdi:earth' },
						{ id: 'PRIVATE', title: 'Private', desc: 'Invite or approval only', icon: 'mdi:lock-outline' },
						{ id: 'PAID', title: 'Paid Membership', desc: 'Gated behind paid tiers', icon: 'mdi:crown-outline' }
					] as vis}
						{@const active = visibility === vis.id}
						<button
							type="button"
							on:click={() => (visibility = vis.id as CommunityVisibility)}
							class="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition sm:flex-col sm:items-start {active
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
			</div>

			{#if visibility !== 'PAID'}
				<div>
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
				<div class="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div class="min-w-0">
							<p class="text-xs font-bold text-amber-900">Default Settlement Currency</p>
							<p class="mt-0.5 text-[11px] text-amber-800/85">
								Configure pricing tiers immediately after creating your community.
							</p>
						</div>
						<div class="grid grid-cols-2 gap-2 sm:flex">
							{#each [
								{ id: 'NGN', label: 'NGN · Paystack' },
								{ id: 'USD', label: 'USD · Stripe' }
							] as cur}
								<button
									type="button"
									on:click={() => (currency = cur.id as 'NGN' | 'USD')}
									class="min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition {currency === cur.id
										? 'bg-[#17161E] text-white shadow-xs'
										: 'border border-amber-300/70 bg-white text-[#17161E]'}"
								>
									{cur.label}
								</button>
							{/each}
						</div>
					</div>
				</div>
			{/if}

			<!-- Theme Palette -->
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

			<!-- Action Footer -->
			<div class="flex flex-col-reverse gap-2.5 border-t border-black/8 pt-5 sm:flex-row sm:items-center sm:justify-end">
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
						<Icon icon="mdi:loading" class="animate-spin" width="16" /> Creating...
					{:else}
						<Icon icon="mdi:rocket-launch-outline" width="16" /> Launch Community
					{/if}
				</button>
			</div>
		</div>
	</div>
</div>
