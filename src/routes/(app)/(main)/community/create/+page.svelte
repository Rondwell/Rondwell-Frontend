<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		createStandaloneCommunity,
		uploadCommunityImage,
		type CommunityJoinPolicy,
		type CommunityVisibility
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { colors } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	let name = '';
	let description = '';
	let category = 'Technology';
	let visibility: CommunityVisibility = 'PUBLIC';
	let joinPolicy: CommunityJoinPolicy = 'OPEN';
	let themeColor = colors[0]?.name || 'Minimal';
	let currency: 'NGN' | 'USD' = 'NGN';

	let hashtagInput = '';
	let hashtags: string[] = [];
	let coverImageUrl = '';
	let avatarUrl = '';
	let uploadingCover = false;
	let uploadingAvatar = false;
	let submitting = false;

	const categories = ['Technology', 'Design', 'Business', 'Creator', 'Culture', 'Education', 'General'];

	function addHashtag() {
		const clean = hashtagInput
			.trim()
			.replace(/^#+/, '')
			.toLowerCase()
			.replace(/[^a-z0-9_-]/g, '');
		if (clean.length >= 2 && !hashtags.includes(clean) && hashtags.length < 15) {
			hashtags = [...hashtags, clean];
		}
		hashtagInput = '';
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

<div class="mx-auto max-w-3xl pb-16">
	<div class="mb-6 flex items-center gap-3">
		<a
			href="/community"
			class="flex h-9 w-9 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[#17161E] hover:bg-white"
			aria-label="Back to communities"
		>
			<Icon icon="mdi:arrow-left" width="18" />
		</a>
		<div>
			<h1 class="text-2xl font-bold text-[#17161E]">Create Standalone Community</h1>
			<p class="text-sm text-[#6B6878]">
				Launch your own forum, chat rooms, hashtags, and connected event ecosystem.
			</p>
		</div>
	</div>

	<div class="space-y-6 rounded-[24px] border border-black/8 bg-white/85 p-6 shadow-sm backdrop-blur-md">
		<!-- Cover & Avatar -->
		<div class="relative mb-10 rounded-2xl border border-black/8 bg-gradient-to-r from-[#513BE2]/15 via-[#963DD4]/15 to-[#DB3EC6]/15 p-4">
			<div class="relative h-36 w-full overflow-hidden rounded-xl bg-gradient-to-br from-[#513BE2] via-[#963DD4] to-[#DB3EC6]">
				{#if coverImageUrl}
					<img src={coverImageUrl} alt="Cover preview" class="h-full w-full object-cover" />
				{/if}
				<label class="absolute right-3 bottom-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/80">
					<Icon icon={uploadingCover ? 'mdi:loading' : 'mdi:image-plus'} class={uploadingCover ? 'animate-spin' : ''} width="15" />
					{uploadingCover ? 'Uploading...' : 'Upload Cover'}
					<input type="file" accept="image/*" class="hidden" on:change={(e) => handleImagePick(e, 'cover')} />
				</label>
			</div>

			<label class="absolute -bottom-6 left-8 flex h-16 w-16 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-white shadow-md">
				{#if avatarUrl}
					<img src={avatarUrl} alt="Avatar" class="h-full w-full object-cover" />
				{:else}
					<div class="flex flex-col items-center text-[10px] font-semibold text-[#513BE2]">
						<Icon icon={uploadingAvatar ? 'mdi:loading' : 'mdi:camera-plus'} class={uploadingAvatar ? 'animate-spin' : ''} width="20" />
						<span>Logo</span>
					</div>
				{/if}
				<input type="file" accept="image/*" class="hidden" on:change={(e) => handleImagePick(e, 'avatar')} />
			</label>
		</div>

		<!-- Name & Category -->
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
			<div class="sm:col-span-2">
				<label for="comm-name" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
					Community Name *
				</label>
				<input
					id="comm-name"
					type="text"
					bind:value={name}
					maxlength="120"
					placeholder="e.g. Lagos Tech Builders Guild"
					class="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-sm text-[#17161E] focus:border-[#513BE2] focus:outline-none"
				/>
			</div>
			<div>
				<label for="comm-cat" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
					Category
				</label>
				<select
					id="comm-cat"
					bind:value={category}
					class="w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm text-[#17161E] focus:border-[#513BE2] focus:outline-none"
				>
					{#each categories as cat}
						<option value={cat}>{cat}</option>
					{/each}
				</select>
			</div>
		</div>

		<!-- Description -->
		<div>
			<label for="comm-desc" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
				Description
			</label>
			<textarea
				id="comm-desc"
				bind:value={description}
				rows="3"
				maxlength="2000"
				placeholder="Tell members what discussions, events, and resources they will find here..."
				class="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-sm text-[#17161E] focus:border-[#513BE2] focus:outline-none"
			></textarea>
		</div>

		<!-- Hashtags -->
		<div>
			<label for="comm-tags" class="mb-1.5 block text-xs font-semibold text-[#17161E]">
				Community Hashtags
			</label>
			<div class="flex gap-2">
				<input
					id="comm-tags"
					type="text"
					bind:value={hashtagInput}
					placeholder="Add #hashtag (e.g. devfest, founders, web3)"
					on:keydown={(e) => {
						if (e.key === 'Enter' || e.key === ',') {
							e.preventDefault();
							addHashtag();
						}
					}}
					class="flex-1 rounded-xl border border-black/10 bg-white px-4 py-2 text-sm text-[#17161E] focus:border-[#513BE2] focus:outline-none"
				/>
				<button
					type="button"
					on:click={addHashtag}
					class="rounded-xl bg-[#F4F3FF] px-4 py-2 text-xs font-semibold text-[#513BE2] hover:bg-[#EAE7FF]"
				>
					Add Tag
				</button>
			</div>
			{#if hashtags.length > 0}
				<div class="mt-2 flex flex-wrap gap-1.5">
					{#each hashtags as tag (tag)}
						<span class="inline-flex items-center gap-1 rounded-full bg-[#F4F3FF] px-3 py-1 text-xs font-semibold text-[#513BE2]">
							#{tag}
							<button type="button" on:click={() => removeHashtag(tag)} aria-label="Remove #{tag}">
								<Icon icon="mdi:close" width="13" />
							</button>
						</span>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Visibility & Access -->
		<div>
			<p class="mb-2 text-xs font-semibold text-[#17161E]">Access & Monetization</p>
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				{#each [
					{ id: 'PUBLIC', title: 'Public', desc: 'Discoverable & open to browse', icon: 'mdi:earth' },
					{ id: 'PRIVATE', title: 'Private', desc: 'Invite or approval only', icon: 'mdi:lock-outline' },
					{ id: 'PAID', title: 'Paid Membership', desc: 'Gated behind paid tiers', icon: 'mdi:crown-outline' }
				] as vis}
					<button
						type="button"
						on:click={() => (visibility = vis.id as CommunityVisibility)}
						class="flex flex-col items-start rounded-2xl border p-3.5 text-left transition {visibility === vis.id
							? 'border-[#513BE2] bg-[#F4F3FF]'
							: 'border-black/10 bg-white hover:bg-black/2'}"
					>
						<Icon icon={vis.icon} width="18" class={visibility === vis.id ? 'text-[#513BE2]' : 'text-[#6B6878]'} />
						<span class="mt-1.5 text-sm font-bold text-[#17161E]">{vis.title}</span>
						<span class="text-[11px] text-[#6B6878]">{vis.desc}</span>
					</button>
				{/each}
			</div>
		</div>

		{#if visibility !== 'PAID'}
			<div>
				<p class="mb-2 text-xs font-semibold text-[#17161E]">Join Policy</p>
				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
					{#each [
						{ id: 'OPEN', label: 'Instant Join' },
						{ id: 'APPROVAL', label: 'Require Approval' },
						{ id: 'INVITE_ONLY', label: 'Invite Only' }
					] as jp}
						<button
							type="button"
							on:click={() => (joinPolicy = jp.id as CommunityJoinPolicy)}
							class="rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition {joinPolicy === jp.id
								? 'border-[#17161E] bg-[#17161E] text-white'
								: 'border-black/10 bg-white text-[#6B6878] hover:bg-black/5'}"
						>
							{jp.label}
						</button>
					{/each}
				</div>
			</div>
		{:else}
			<div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div>
						<p class="text-xs font-bold text-amber-900">Default Settlement Currency</p>
						<p class="text-[11px] text-amber-700">You can create pricing tiers right after creating the community.</p>
					</div>
					<div class="flex gap-2">
						{#each ['NGN', 'USD'] as cur}
							<button
								type="button"
								on:click={() => (currency = cur as 'NGN' | 'USD')}
								class="rounded-lg px-3 py-1.5 text-xs font-bold {currency === cur ? 'bg-[#17161E] text-white' : 'bg-white text-[#17161E]'}"
							>
								{cur}
							</button>
						{/each}
					</div>
				</div>
			</div>
		{/if}

		<!-- Theme Palette -->
		<div>
			<p class="mb-2 text-xs font-semibold text-[#17161E]">Theme Palette</p>
			<div class="flex flex-wrap gap-2">
				{#each colors.slice(0, 8) as c (c.name)}
					<button
						type="button"
						on:click={() => (themeColor = c.name)}
						class="flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition {themeColor === c.name
							? 'border-[#513BE2] ring-2 ring-[#513BE2]/25'
							: 'border-black/10'}"
						style="background-color: {c.bg}; color: {c.text};"
					>
						<span class="h-3 w-3 rounded-full" style="background-color: {c.button};"></span>
						{c.name}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex items-center justify-end gap-3 border-t border-black/8 pt-4">
			<a
				href="/community"
				class="rounded-xl border border-black/10 px-5 py-2.5 text-sm font-medium text-[#6B6878] hover:bg-black/5"
			>
				Cancel
			</a>
			<button
				type="button"
				disabled={submitting || !name.trim()}
				on:click={submit}
				class="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#513BE2] to-[#963DD4] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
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
