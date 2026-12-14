<script lang="ts">
	import { page } from '$app/stores';
	import {
		getCollectionById,
		updateCollection,
		uploadCollectionCoverBanner,
		uploadCollectionProfilePicture
	} from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { colors, DEFAULT_THEME_NAME, resolveTheme, themeSwatch } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import PlaceholderExtension from '@tiptap/extension-placeholder';
	import StarterKit from '@tiptap/starter-kit';
	import { onDestroy, onMount } from 'svelte';
	import { createEditor, Editor, EditorContent } from 'svelte-tiptap';
	import type { Readable } from 'svelte/store';

	$: collectionId = $page.params.id;

	type SocialLinkKey = 'instagram' | 'x' | 'youtube' | 'tiktok' | 'linkedin' | 'website';
	const socialLinksMeta: { key: SocialLinkKey; icon: string; label: string; prefix: string }[] = [
		{ key: 'instagram', icon: 'mdi:instagram', label: 'instagram.com/', prefix: '' },
		{ key: 'x', icon: 'mdi:twitter', label: 'x.com/', prefix: '' },
		{ key: 'youtube', icon: 'mdi:youtube', label: 'youtube.com/@', prefix: '' },
		{ key: 'tiktok', icon: 'simple-icons:tiktok', label: 'tiktok.com/@', prefix: '' },
		{ key: 'linkedin', icon: 'mdi:linkedin', label: 'linkedin.com/in/', prefix: '' },
		{ key: 'website', icon: 'mdi:web', label: '', prefix: 'Your website' }
	];

	interface Profile {
		name: string;
		username: string;
		bio: string;
		profilePicture: string;
		socialLinks: Record<SocialLinkKey, string>;
	}
	function handleDragOver(event: DragEvent) {
		event.preventDefault();
	}

	let uploadingProfile = false;
	let uploadingCover = false;
	let saving = false;
	let saveMessage = '';
	let pageLoading = true;
	let showDescEditor = false;
	let descEditor: Readable<Editor>;

	function stripHtml(html: string): string {
		return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
	}

	$: descPreview = stripHtml(eventData.description) || 'Add a short description';

	async function handleCoverUpload(event: Event) {
		const input = event.target as HTMLInputElement | null;
		if (!input?.files?.[0] || !collectionId) return;
		uploadingCover = true;
		try {
			const result = await uploadCollectionCoverBanner(collectionId, input.files[0]);
			eventData.coverBannerUrl = result.coverBannerUrl;
		} catch (e: any) {
			console.error('Cover upload failed:', e);
		} finally {
			uploadingCover = false;
		}
	}

	async function handleProfileUpload(event: Event) {
		const input = event.target as HTMLInputElement | null;
		if (!input?.files?.[0] || !collectionId) return;
		uploadingProfile = true;
		try {
			const result = await uploadCollectionProfilePicture(collectionId, input.files[0]);
			profile.profilePicture = result.profilePictureUrl;
		} catch (e: any) {
			console.error('Profile upload failed:', e);
		} finally {
			uploadingProfile = false;
		}
	}

	/**
	 * Set when the collection could not be read. The form would otherwise
	 * render empty, and "Save" would write that empty name and description
	 * over the real ones, so it is replaced by a retry state instead.
	 */
	let loadError = '';

	async function loadCollection(): Promise<boolean> {
		if (!collectionId) {
			loadError = 'Missing collection ID in URL.';
			return false;
		}
		try {
			const c = await getCollectionById(collectionId);
			eventData.name = c.name ?? '';
			eventData.description = c.description ?? '';
			// Normalise legacy values (hex, retired "White Black") to a palette name.
			eventData.tintColor = resolveTheme(c.themeColor).name;
			eventData.publicUrl = c.slug ?? c.customLink ?? '';
			eventData.coverBannerUrl = c.coverBannerUrl ?? '';
			profile.profilePicture = c.profilePictureUrl ?? '';
			profile.name = c.name ?? '';
			if (c.socialLinks) {
				profile.socialLinks = {
					instagram: c.socialLinks.instagram ?? '',
					x: c.socialLinks.twitter ?? c.socialLinks.x ?? '',
					youtube: c.socialLinks.youtube ?? '',
					tiktok: c.socialLinks.tiktok ?? '',
					linkedin: c.socialLinks.linkedin ?? '',
					website: c.socialLinks.website ?? ''
				};
			}
			loadError = '';
			return true;
		} catch (e) {
			reportNonFatal('collection-settings:display-load', e, { collectionId });
			loadError = "Couldn't load this collection's details.";
			return false;
		}
	}

	async function retryLoad() {
		if (await loadCollection()) {
			// The editor was created empty while the load was failing.
			$descEditor?.commands.setContent(eventData.description || '');
		}
	}

	// Load existing collection data
	onMount(async () => {
		await loadCollection();
		pageLoading = false;

		descEditor = createEditor({
			extensions: [
				StarterKit,
				PlaceholderExtension.configure({ placeholder: 'Describe your collection...' }),
			],
			content: eventData.description || '',
			onUpdate: ({ editor }) => {
				eventData.description = editor.getHTML();
			},
		});
	});

	onDestroy(() => {
		$descEditor?.destroy();
	});

	function handleFileUpload(event: Event) {
		const input = event.target as HTMLInputElement | null;
		if (!input?.files?.[0]) return;
		const file = input.files[0];
		const reader = new FileReader();
		reader.onload = (e: ProgressEvent<FileReader>) => {
			const result = e.target?.result;
			if (typeof result === 'string') eventData.socialPreviewImage = result;
		};
		reader.readAsDataURL(file);
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		const file = event.dataTransfer?.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = (e: ProgressEvent<FileReader>) => {
			const result = e.target?.result;
			if (typeof result === 'string') eventData.socialPreviewImage = result;
		};
		reader.readAsDataURL(file);
	}

	// Collection data — starts empty, populated from API
	let profile: Profile = {
		name: '',
		username: '',
		bio: '',
		socialLinks: {
			instagram: '',
			x: '',
			youtube: '',
			tiktok: '',
			linkedin: '',
			website: ''
		},
		profilePicture: ''
	};
	type EventData = {
		name: string;
		description: string;
		tintColor: string;
		publicUrl: string;
		coverBannerUrl: string;
		location: {
			type: 'City' | 'Global';
			city: string;
		};
		socialPreviewImage: string | null;
	};

	let eventData: EventData = {
		name: '',
		description: '',
		tintColor: DEFAULT_THEME_NAME,
		publicUrl: '',
		coverBannerUrl: '',
		location: { type: 'City', city: '' },
		socialPreviewImage: null
	};

	function selectTintColor(colorName: string) {
		eventData.tintColor = colorName;
	}

	let search = '';
	let activeTab = 'City';

	type Location = { name: string; region: string };

	const cityLocations: Location[] = [
		{ name: 'Lagos', region: 'Portugal' },
		{ name: 'Laguna Beach', region: 'CA, USA' }
	];

	const globalLocations: Location[] = [
		{ name: 'Laguna Beach', region: '' },
		{ name: 'Berlin', region: 'Germany' }
	];

	let selectedLocations: Location[] = [];
	let filteredLocations: Location[] = [];

	$: selectedLocations = activeTab === 'City' ? cityLocations : globalLocations;

	$: filteredLocations = search
		? selectedLocations.filter((loc) => loc.name.toLowerCase().startsWith(search.toLowerCase()))
		: selectedLocations;

	function selectLocation(loc: Location) {
		// dispatch('select', loc);
		// dispatch('close');
	}

	function handlePublicUrlInput(e: Event) {
		const value = (e.target as HTMLInputElement).value;
		eventData.publicUrl = value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
	}

	async function saveChanges() {
		if (!collectionId || loadError) return;
		saving = true;
		saveMessage = '';
		try {
			await updateCollection(collectionId, {
				name: eventData.name,
				description: eventData.description,
				themeColor: eventData.tintColor,
				socialLinks: {
					instagram: profile.socialLinks.instagram || undefined,
					twitter: profile.socialLinks.x || undefined,
					youtube: profile.socialLinks.youtube || undefined,
					tiktok: profile.socialLinks.tiktok || undefined,
					linkedin: profile.socialLinks.linkedin || undefined,
					website: profile.socialLinks.website || undefined,
				},
			});
			saveMessage = 'Changes saved successfully';
			setTimeout(() => (saveMessage = ''), 3000);
		} catch (error: any) {
			saveMessage = error.message ?? 'Failed to save changes';
		} finally {
			saving = false;
		}
	}
</script>

<div class="w-full space-y-5 overflow-x-hidden">
	{#if pageLoading}
		<!-- Skeleton loader -->
		<div class="animate-pulse rounded-lg">
			<div class="rounded-t-lg bg-[#FDFDFD]">
				<div class="h-[191px] rounded-t-lg bg-gray-200"></div>
				<div class="relative ml-5 -mt-8">
					<div class="h-16 w-16 rounded-lg bg-gray-300"></div>
				</div>
				<div class="ml-4 mt-4 space-y-3 pb-4">
					<div class="h-8 w-48 rounded bg-gray-200"></div>
					<div class="h-5 w-72 rounded bg-gray-200"></div>
				</div>
			</div>
			<div class="mt-4 rounded-lg bg-[#FDFDFD] p-4 space-y-4">
				<div class="h-6 w-36 rounded bg-gray-200"></div>
				<div class="flex gap-3">
					{#each [1,2,3,4,5,6,7] as _}<div class="h-8 w-8 rounded-full bg-gray-200"></div>{/each}
				</div>
				<div class="h-5 w-24 rounded bg-gray-200"></div>
				<div class="h-10 w-80 rounded bg-gray-200"></div>
			</div>
			<div class="mt-4 rounded-lg bg-[#FDFDFD] p-4 space-y-4">
				<div class="h-5 w-24 rounded bg-gray-200"></div>
				{#each [1,2,3] as _}<div class="h-10 w-full max-w-md rounded bg-gray-200"></div>{/each}
			</div>
		</div>
	{:else if loadError}
		<InlineRetry
			message={loadError}
			detail="The form stays hidden until the current details load, so Save can't overwrite them with blanks."
			onRetry={retryLoad}
		/>
	{:else}
	<!-- HEADER CARD -->
	<div class="rounded-lg">
		<!-- Cover area with overlapping avatar -->
		<div class="relative mb-10 rounded-t-lg bg-[#FDFDFD]">
			<!-- Cover Banner -->
			<div class="h-[191px] overflow-hidden rounded-t-lg bg-[#D8D8DD]">
				{#if eventData.coverBannerUrl}
					<img src={eventData.coverBannerUrl} alt="Cover" class="h-full w-full object-cover" />
				{/if}
			</div>
			<label for="settings-cover-upload"
				class="absolute right-3 top-2 z-10 cursor-pointer rounded-md bg-[#E4E4E5] px-3 py-2 text-sm font-medium text-[#5D5E61] transition hover:bg-[#d4d4d5]">
				{uploadingCover ? 'Uploading...' : 'Change Cover'}
			</label>
			<input id="settings-cover-upload" type="file" accept="image/*" class="hidden" on:change={handleCoverUpload} />

			<!-- Profile Picture — positioned at bottom-left of cover, overlapping -->
			<div class="absolute left-5 z-20" style="top: 159px;">
				<label for="settings-profile-upload" class="group relative block cursor-pointer">
					<div class="h-16 w-16 overflow-hidden rounded-lg border-3 border-white bg-[#EBECED] shadow-md">
						{#if profile.profilePicture}
							<img src={profile.profilePicture} alt="Profile" class="h-full w-full object-cover" />
						{:else}
							<img src="/edit-cover-photo.svg" alt="Upload" class="h-full w-full p-2" />
						{/if}
					</div>
					<div class="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-white shadow">
						<Icon icon="mdi:camera" class="h-3 w-3 text-gray-500" />
					</div>
				</label>
				<input id="settings-profile-upload" type="file" accept="image/*" class="hidden" on:change={handleProfileUpload} />
			</div>

			<div class="mt-12 w-full pr-4 pl-4">
				<input
					type="text"
					placeholder="Collection name"
					bind:value={eventData.name}
					class="h-12 w-full px-4 py-2 text-2xl font-semibold focus:outline-none focus:ring-0 sm:text-3xl"
				/>
				<div class="relative mt-2 border-t">
					<button type="button"
						class="flex h-12 w-full items-center px-4 py-2 text-left text-sm hover:bg-gray-50 focus:outline-none"
						on:click={() => (showDescEditor = !showDescEditor)}>
						<span class="truncate pr-6 {eventData.description ? 'text-gray-700' : 'text-gray-400'}">{descPreview}</span>
						<Icon icon={showDescEditor ? 'mdi:chevron-up' : 'mdi:chevron-down'} class="absolute right-4 text-gray-400" />
					</button>

					{#if showDescEditor && descEditor}
						<div class="absolute left-0 top-full z-40 w-full rounded-b-xl border border-t-0 border-gray-100 bg-white shadow-xl">
							<div class="flex flex-wrap items-center gap-0.5 border-b border-gray-100 bg-[#F8F9FA] px-3 py-1.5">
								{#if $descEditor}
									<button type="button" on:click={() => $descEditor.chain().focus().toggleBold().run()}
										class="rounded px-2 py-1 text-sm font-bold hover:bg-gray-200 {$descEditor.isActive('bold') ? 'bg-gray-800 text-white' : 'text-gray-700'}">B</button>
									<button type="button" on:click={() => $descEditor.chain().focus().toggleItalic().run()}
										class="rounded px-2 py-1 text-sm italic hover:bg-gray-200 {$descEditor.isActive('italic') ? 'bg-gray-800 text-white' : 'text-gray-700'}">I</button>
									<button type="button" on:click={() => $descEditor.chain().focus().toggleStrike().run()}
										class="rounded px-2 py-1 text-sm line-through hover:bg-gray-200 {$descEditor.isActive('strike') ? 'bg-gray-800 text-white' : 'text-gray-700'}">S</button>
									<div class="mx-1 h-4 w-px bg-gray-300"></div>
									<button type="button" on:click={() => $descEditor.chain().focus().toggleHeading({ level: 1 }).run()}
										class="rounded px-2 py-1 text-xs font-semibold hover:bg-gray-200 {$descEditor.isActive('heading', { level: 1 }) ? 'bg-gray-800 text-white' : 'text-gray-700'}">H1</button>
									<button type="button" on:click={() => $descEditor.chain().focus().toggleHeading({ level: 2 }).run()}
										class="rounded px-2 py-1 text-xs font-semibold hover:bg-gray-200 {$descEditor.isActive('heading', { level: 2 }) ? 'bg-gray-800 text-white' : 'text-gray-700'}">H2</button>
									<div class="mx-1 h-4 w-px bg-gray-300"></div>
									<button type="button" on:click={() => $descEditor.chain().focus().toggleBulletList().run()}
										class="rounded px-2 py-1 text-xs hover:bg-gray-200 {$descEditor.isActive('bulletList') ? 'bg-gray-800 text-white' : 'text-gray-700'}">• List</button>
									<button type="button" on:click={() => $descEditor.chain().focus().toggleOrderedList().run()}
										class="rounded px-2 py-1 text-xs hover:bg-gray-200 {$descEditor.isActive('orderedList') ? 'bg-gray-800 text-white' : 'text-gray-700'}">1. List</button>
									<div class="mx-1 h-4 w-px bg-gray-300"></div>
									<button type="button" on:click={() => $descEditor.chain().focus().undo().run()}
										class="rounded px-2 py-1 text-sm hover:bg-gray-200 text-gray-700">↩</button>
									<button type="button" on:click={() => $descEditor.chain().focus().redo().run()}
										class="rounded px-2 py-1 text-sm hover:bg-gray-200 text-gray-700">↪</button>
								{/if}
							</div>
							<div class="min-h-[160px] max-h-[280px] overflow-y-auto p-4 text-sm text-gray-800">
								<EditorContent editor={$descEditor} />
							</div>
							<div class="flex justify-end border-t border-gray-100 bg-[#F8F9FA] px-4 py-2">
								<button class="rounded-lg bg-gray-900 px-5 py-1.5 text-sm font-medium text-white hover:bg-gray-700"
									on:click={() => (showDescEditor = false)}>Done</button>
							</div>
						</div>
					{/if}
				</div>
			</div>
		</div>

		<!-- Customization -->
		<div class="mb-6 rounded-lg bg-[#FDFDFD] p-4">
			<h2 class="mb-3 text-2xl font-semibold">Customization</h2>

			<!-- Tint Color -->
			<div class="mb-4">
				<label for="color" class="mb-2 block text-sm font-medium text-gray-700">Tint Color</label>
				<div class="flex flex-wrap items-center justify-start gap-3">
					{#each colors as color (color.name)}
						<button
							type="button"
							title={color.name}
							class="h-8 w-8 rounded-full border-2"
							style="background: {themeSwatch(color)};"
							class:border-black={resolveTheme(eventData.tintColor).name === color.name}
							on:click={() => selectTintColor(color.name)}
							aria-label={`Select color ${color.name}`}
						></button>
					{/each}
				</div>
			</div>

			<!-- Public URL -->
			<div class="mb-4">
				<div class="mb-2 flex items-center justify-between">
					<label for="collection-display-slug" class="text-sm font-medium text-gray-700">Public URL (Slug)</label>
					<button
						type="button"
						class="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-gray-500 transition-colors hover:bg-gray-100"
						on:click={() => {
							const url = `rondwell.com/c/${eventData.publicUrl}`;
							navigator.clipboard.writeText(`https://${url}`);
							toast.success('Collection URL copied!');
						}}
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
						Copy URL
					</button>
				</div>
				<div class="max-w-xl">
					<p class="mb-1 text-xs text-gray-400">rondwell.com/c/</p>
					<input
						id="collection-display-slug"
						type="text"
						placeholder="my-collection"
						value={eventData.publicUrl}
						disabled
						class="h-[42px] w-full cursor-not-allowed rounded-md border border-gray-200 bg-gray-50 px-3 text-xs text-gray-500 focus:outline-none sm:text-sm"
					/>
				</div>
				<p class="mt-1 text-xs text-gray-400">The collection slug cannot be changed after creation.</p>
			</div>

			<!-- Location -->
			<div class="mb-4">
				<label for="location" class="mb-2 block text-sm font-medium text-gray-700">Location</label>

				<div class="relative w-full rounded-lg bg-white shadow-lg">
					<!-- Tabs -->
					<div
						class="mb-3 flex h-[175px] flex-col justify-between gap-2 p-2"
						style="background: url('/map.png'); background-size: cover;"
					>
						<div class="h-[40px] w-fit rounded bg-[#DCDCDC] p-1 text-[#A1A2A2]">
							<button
								class={`h-full cursor-pointer rounded px-3 py-1 text-sm ${
									activeTab === 'City' ? 'bg-white text-black' : ''
								}`}
								on:click={() => (activeTab = 'City')}
							>
								City
							</button>
							<button
								class={`h-full cursor-pointer rounded px-3 py-1 text-sm ${
									activeTab === 'Global' ? 'bg-white text-black' : ''
								}`}
								on:click={() => (activeTab = 'Global')}
							>
								Global
							</button>
						</div>

						<!-- Input -->
						<div class="relative z-10">
							<input
								type="text"
								placeholder="Search location"
								bind:value={search}
								class="w-full rounded-md border border-black px-10 py-2 text-sm focus:outline-none"
							/>
							<span class="absolute left-3 top-2.5 text-gray-500">
								<svg
									width="19"
									height="19"
									viewBox="0 0 19 19"
									fill="none"
									xmlns="http://www.w3.org/2000/svg"
								>
									<path
										d="M7.4375 8.75391H11.5626"
										stroke="#141415"
										stroke-width="1.50004"
										stroke-linecap="round"
									/>
									<path
										d="M9.5 10.8165V6.69141"
										stroke="#141415"
										stroke-width="1.50004"
										stroke-linecap="round"
									/>
									<path
										d="M4.98575 3.72997C8.26334 0.647395 14.616 1.70492 15.786 6.88755C16.6485 10.6976 14.2785 13.9227 12.2009 15.9178C10.6934 17.3728 8.30834 17.3728 6.7933 15.9178C4.72325 13.9152 2.34569 10.6901 3.21571 6.88005"
										stroke="#141415"
										stroke-width="1.50004"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>
							</span>

							{#if search}
								<button
									aria-label="button"
									class="absolute right-3 top-1.5 text-gray-400"
									on:click={() => (search = '')}
								>
									<svg
										width="26"
										height="27"
										viewBox="0 0 26 27"
										fill="none"
										xmlns="http://www.w3.org/2000/svg"
									>
										<rect
											x="0.0078125"
											y="13.4473"
											width="17.9532"
											height="17.9532"
											rx="8.97661"
											transform="rotate(-45 0.0078125 13.4473)"
											fill="#C7C7C8"
										/>
										<g opacity="0.4">
											<path
												d="M10.0312 16.1191L15.3764 10.7739"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
											<path
												d="M15.3764 16.1206L10.0312 10.7754"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
										</g>
										<g opacity="0.4">
											<path
												d="M10.0312 16.1191L15.3764 10.7739"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
											<path
												d="M15.3764 16.1206L10.0312 10.7754"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
										</g>
										<g opacity="0.4">
											<path
												d="M10.0312 10.7754L15.3764 16.1206"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
											<path
												d="M10.0298 16.1206L15.375 10.7754"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
										</g>
										<g opacity="0.4">
											<path
												d="M10.0312 10.7754L15.3764 16.1206"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
											<path
												d="M10.0298 16.1206L15.375 10.7754"
												stroke="white"
												stroke-width="2.25006"
												stroke-linecap="round"
											/>
										</g>
									</svg>
								</button>
							{/if}
						</div>
					</div>

					<!-- Suggestions -->
					<div class="relative z-10 hidden max-h-40 overflow-y-auto rounded-md bg-white">
						{#each filteredLocations as loc (loc.name)}
							<button
								class="flex w-full flex-col items-start px-4 py-2 text-left hover:bg-gray-100"
								on:click={() => selectLocation(loc)}
							>
								<span class="text-sm font-medium text-gray-800">{loc.name}</span>
								{#if loc.region}
									<span class="text-xs text-gray-500">{loc.region}</span>
								{/if}
							</button>
						{/each}
					</div>
				</div>
			</div>
		</div>

		<div class="mt-6 flex flex-col bg-[#FDFDFD] p-4">
			<h3 class="mb-3 text-sm font-medium text-[#000]">Links</h3>
			<div class="flex w-full flex-col gap-6">
				{#each socialLinksMeta as { key, icon, label, prefix }}
					<div class="flex items-center gap-2">
						<!-- Icon -->
						<div class="flex h-8 w-8 items-center justify-center rounded bg-gray-100">
							<Icon {icon} class="h-4 w-4" />
						</div>

						<div class="flex h-[42px] w-full items-center shadow-sm">
							<!-- Label (optional) -->
							{#if label}
								<div
									class="pointer-events-none flex h-full items-center rounded-bl-[7.5px] rounded-tl-[7.5px] bg-[#EBECED] p-3 text-xs text-[#84857A]"
								>
									{label}
								</div>
							{/if}

							<!-- Input -->
							<input
								type="text"
								bind:value={profile.socialLinks[key]}
								placeholder={prefix || 'username'}
								class="h-full w-full {key === 'website'
									? 'rounded-[7.5px]'
									: 'rounded-br-[7.5px] rounded-tr-[7.5px]'} bg-[#FFFFFF] px-3 py-2 focus:outline-none focus:ring-0"
							/>
						</div>
					</div>
				{/each}
			</div>
		</div>
		<!-- Social Preview -->
		<div class="rounded-lg border border-gray-200 bg-white p-4">
			<h2 class="mb-3 font-semibold">Sharing</h2>
			<p class="mb-4 text-sm text-gray-600">Social Preview Image</p>

			<button
				on:dragover={handleDragOver}
				on:drop={handleDrop}
				on:click={() => document.getElementById('social-preview-image')?.click()}
				class="h-[332.25px] w-full cursor-pointer items-center justify-center rounded-lg bg-[#F4F4F4] p-8 text-center"
			>
				{#if eventData.socialPreviewImage}
					<img
						src={eventData.socialPreviewImage}
						alt="Social Preview"
						class="mx-auto max-w-full rounded"
					/>
				{:else}
					<div class="flex flex-col items-center justify-center">
						<img src="/gallery-edit.svg" alt="" />
						<p class="text-sm text-gray-500">Drag & Drop or Click to Upload</p>
					</div>
				{/if}
				<input
					id="social-preview-image"
					type="file"
					accept="image/*"
					on:change={handleFileUpload}
					class="hidden"
				/>
			</button>

			<p class="mt-2 text-sm text-[#B3B4B4]">
				You can use images of any size. For best result, choose asn aspect ration close to 1.9:1.
			</p>
		</div>

		<!-- Save -->
		<div class="mt-6">
			{#if saveMessage}
				<p class="mb-3 text-sm {saveMessage.includes('success') ? 'text-green-600' : 'text-red-500'}">{saveMessage}</p>
			{/if}
			<button
				on:click={saveChanges}
				disabled={saving}
				class="flex items-center gap-2 rounded-md bg-black px-4 py-2 font-medium text-white hover:bg-gray-800 disabled:opacity-50"
			>
				<svg
					width="19"
					height="18"
					viewBox="0 0 19 18"
					fill="none"
					xmlns="http://www.w3.org/2000/svg"
				>
					<path
						d="M5.30273 2.8125H6.63184V4.125C6.63184 4.50932 6.86845 4.8386 7.2002 4.9834V6.51367C6.86849 6.65838 6.63201 6.98787 6.63184 7.37207V10.6279C6.63201 11.012 6.86868 11.3406 7.2002 11.4854V13.0156C6.86826 13.1603 6.63184 13.4905 6.63184 13.875V15.1875H5.30273C3.64484 15.1875 2.693 14.9316 2.13574 14.3799C1.57986 13.8292 1.32227 12.8899 1.32227 11.25V10.875C1.32227 10.7781 1.40865 10.6875 1.51562 10.6875C2.44628 10.6874 3.21582 9.93052 3.21582 9C3.21582 8.06948 2.44628 7.31264 1.51562 7.3125C1.40865 7.3125 1.32227 7.22189 1.32227 7.125V6.75C1.32227 5.11009 1.57986 4.17077 2.13574 3.62012C2.693 3.06836 3.64484 2.8125 5.30273 2.8125Z"
						fill="white"
						stroke="white"
						stroke-width="0.75"
					/>
					<path
						d="M5.25977 3.375H6.05371V4.54297C6.05373 4.7594 6.12159 4.96875 6.24512 5.13184C6.2977 5.20121 6.36486 5.26483 6.44336 5.31641V6.7373C6.36468 6.78891 6.2978 6.85336 6.24512 6.92285C6.12162 7.08589 6.05377 7.29535 6.05371 7.51172V10.4883C6.05377 10.7047 6.12162 10.9141 6.24512 11.0771C6.2977 11.1465 6.36487 11.2102 6.44336 11.2617V12.6826C6.36467 12.7342 6.2978 12.7987 6.24512 12.8682C6.12159 13.0312 6.05373 13.2406 6.05371 13.457V14.625H5.25977C4.15078 14.625 3.55859 14.4003 3.20703 13.9365C2.82921 13.4377 2.64848 12.5685 2.64844 11.0576V10.7139C2.64853 10.6494 2.66955 10.6018 2.6875 10.5781C2.68894 10.5762 2.69025 10.5746 2.69141 10.5732C3.07256 10.5632 3.39106 10.3537 3.60352 10.0732C3.8215 9.78542 3.94727 9.40442 3.94727 9C3.94727 8.59558 3.8215 8.21458 3.60352 7.92676C3.39106 7.64628 3.07257 7.4358 2.69141 7.42578C2.69037 7.42454 2.68874 7.42352 2.6875 7.42188C2.66955 7.39818 2.64853 7.35059 2.64844 7.28613V6.94238C2.64848 5.43148 2.82921 4.56227 3.20703 4.06348C3.55859 3.59968 4.15078 3.37504 5.25977 3.375Z"
						fill="#858687"
						stroke="#858687"
						stroke-width="0.75"
					/>
					<path
						opacity="0.4"
						d="M12.8789 2.8125C14.5366 2.81254 15.4877 3.0684 16.0449 3.62012C16.601 4.17073 16.8594 5.10977 16.8594 6.75V7.5C16.8594 7.59687 16.773 7.68745 16.666 7.6875C15.7352 7.6875 14.9658 8.44439 14.9658 9.375C14.9658 10.3056 15.7352 11.0625 16.666 11.0625C16.773 11.0625 16.8594 11.1531 16.8594 11.25C16.8594 12.8902 16.601 13.8293 16.0449 14.3799C15.4877 14.9316 14.5366 15.1875 12.8789 15.1875H8.51953V13.875C8.51953 13.4905 8.28312 13.1603 7.95117 13.0156V11.4854C8.2827 11.3406 8.51936 11.012 8.51953 10.6279V7.37207C8.51936 6.98787 8.28289 6.65838 7.95117 6.51367V4.9834C8.28293 4.8386 8.51953 4.50933 8.51953 4.125V2.8125H12.8789Z"
						fill="white"
						stroke="white"
						stroke-width="0.75"
					/>
					<path
						d="M9.84375 5.98509L11.359 7.48535L14.619 4.5"
						stroke="white"
						stroke-width="1.125"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>

				Save Changes
			</button>
		</div>
	</div>
{/if}
</div>


<style>
	:global(.ProseMirror) { outline: none; min-height: 80px; line-height: 1.6; }
	:global(.ProseMirror p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder); color: #9ca3af; pointer-events: none; float: left; height: 0;
	}
	:global(.ProseMirror h1) { font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem; }
	:global(.ProseMirror h2) { font-size: 1.15rem; font-weight: 600; margin-bottom: 0.4rem; }
	:global(.ProseMirror ul) { list-style: disc; padding-left: 1.5rem; }
	:global(.ProseMirror ol) { list-style: decimal; padding-left: 1.5rem; }
</style>
