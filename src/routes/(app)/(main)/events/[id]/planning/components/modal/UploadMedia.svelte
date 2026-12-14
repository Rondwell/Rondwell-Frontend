<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { uploadEventMedia } from '$lib/services/event.services';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, tick } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let eventId = '';

	let activeTab: 'upload' | 'album' = 'upload';
	let fileInput: HTMLInputElement;
	let saving = false;
	let error = '';
	let success = '';
	/** Set while jumping to Memories, so focus lands there instead of back on the trigger. */
	let leavingForMemories = false;

	// Upload form fields
	let selectedFile: File | null = null;
	let filePreview = '';
	let mediaTitle = '';
	let mediaDescription = '';
	let isPublic = true;

	$: if (open) { error = ''; success = ''; selectedFile = null; filePreview = ''; mediaTitle = ''; mediaDescription = ''; isPublic = true; }

	function close() {
		if (saving) return;
		open = false;
	}

	function handleFileSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (file.size > 100 * 1024 * 1024) { error = 'File size must be under 100 MB'; input.value = ''; return; }
		selectedFile = file;
		mediaTitle = file.name;
		if (file.type.startsWith('image/')) {
			const reader = new FileReader();
			reader.onload = (ev) => { filePreview = ev.target?.result as string; };
			reader.readAsDataURL(file);
		} else { filePreview = ''; }
		input.value = '';
	}

	function removeFile() { selectedFile = null; filePreview = ''; mediaTitle = ''; }

	async function handleSaveUpload() {
		if (!selectedFile) { error = 'Please select a file to upload'; return; }
		if (!mediaTitle.trim()) { error = 'Title is required'; return; }
		saving = true; error = '';
		try {
			await uploadEventMedia(eventId, selectedFile, mediaTitle.trim(), mediaDescription.trim() || undefined, isPublic);
			success = 'File uploaded successfully';
			setTimeout(() => { dispatch('saved'); open = false; }, 800);
		} catch (e: any) { error = e.message || 'Failed to upload'; }
		finally { saving = false; }
	}

	/**
	 * The album tab used to report success without calling any API (there is
	 * no album endpoint). Guest photo collection and approval is what Memories
	 * does, so the tab sends the organizer there.
	 */
	async function goToMemories() {
		leavingForMemories = true;
		await tick();
		open = false;
		await tick();
		leavingForMemories = false;
		const section = document.getElementById('event-memories');
		section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		document.getElementById('event-memories-title')?.focus({ preventScroll: true });
	}

	function getFileTypeLabel(file: File): string {
		if (file.type.startsWith('image/')) return 'Image';
		if (file.type.startsWith('video/')) return 'Video';
		if (file.type === 'application/pdf') return 'PDF';
		return 'Document';
	}
</script>

<input type="file" accept="image/*,video/*,application/pdf,.doc,.docx,.ppt,.pptx" class="hidden" bind:this={fileInput} on:change={handleFileSelect} />

{#if open}
<div
	use:modal={{ onClose: close, closeOnEscape: !saving, restoreFocus: !leavingForMemories, disabled: saving }}
	class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 px-3 py-10"
	role="dialog"
	aria-modal="true"
	aria-label="Upload media"
>
<button type="button" data-modal-backdrop tabindex="-1" class="fixed inset-0 cursor-default" aria-label="Close dialog" disabled={saving} on:click={close}></button>
<div class="relative z-10 w-full max-w-xl overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
	<!-- Header -->
	<div class="flex items-center justify-between border-b border-gray-200 px-6 py-4">
		<button type="button" aria-label="Close" disabled={saving} on:click={close} class="-m-[13px] p-[13px] disabled:opacity-50"><Icon icon="mdi:chevron-double-right" class="text-lg text-gray-500" /></button>
		<div class="flex items-center gap-2"><Icon icon="mdi:chevron-up" class="text-lg text-gray-400" /><Icon icon="mdi:chevron-down" class="text-lg text-gray-400" /></div>
	</div>

	<div class="custom-scrollbar max-h-[75vh] space-y-5 overflow-y-auto px-6 py-6">
		<!-- Tabs -->
		<div class="flex gap-2">
			<button type="button" aria-pressed={activeTab === 'upload'} on:click={() => (activeTab = 'upload')} class="rounded-lg px-4 py-2 text-sm font-medium {activeTab === 'upload' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'}">Upload Files</button>
			<button type="button" aria-pressed={activeTab === 'album'} on:click={() => (activeTab = 'album')} class="rounded-lg px-4 py-2 text-sm font-medium {activeTab === 'album' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'}">Guest Photo Album</button>
		</div>

		{#if error}<p class="rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</p>{/if}
		{#if success}<p class="rounded-md bg-green-50 p-3 text-sm text-green-600">{success}</p>{/if}

		{#if activeTab === 'upload'}
		<!-- File picker area -->
		{#if !selectedFile}
		<button type="button" on:click={() => fileInput?.click()} class="flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-white p-8 transition-colors hover:border-gray-400">
			<Icon icon="mdi:cloud-upload-outline" class="mb-2 text-3xl text-gray-400" />
			<p class="text-sm text-gray-600">Choose a file or drag & drop it here.</p>
			<p class="text-xs text-gray-400">JPEG, PNG, PDF, MP4, DOC formats, up to 100 MB.</p>
			<span class="mt-3 rounded-md border border-gray-300 px-4 py-1.5 text-sm text-gray-600">Browse File</span>
		</button>
		{:else}
		<!-- File preview -->
		<div class="rounded-lg border bg-white p-3">
			<div class="flex items-center justify-between">
				<div class="flex items-center gap-3">
					{#if filePreview}
					<img src={filePreview} alt="" class="h-14 w-14 rounded-lg object-cover" />
					{:else}
					<div class="flex h-14 w-14 items-center justify-center rounded-lg bg-gray-100"><Icon icon="mdi:file-outline" class="text-2xl text-gray-400" /></div>
					{/if}
					<div>
						<p class="text-sm font-medium text-gray-700">{selectedFile.name}</p>
						<p class="text-xs text-gray-400">{getFileTypeLabel(selectedFile)} · {Math.round(selectedFile.size / 1024)} KB</p>
					</div>
				</div>
				<button type="button" on:click={removeFile} disabled={saving} aria-label="Remove {selectedFile.name}" class="-m-[13px] p-[13px] text-gray-400 hover:text-gray-600 disabled:opacity-50"><Icon icon="mdi:close" class="text-lg" /></button>
			</div>
		</div>
		<button type="button" on:click={() => fileInput?.click()} disabled={saving} class="text-sm text-gray-500 underline disabled:opacity-50">Choose a different file</button>
		{/if}

		<!-- Title -->
		<div>
			<label for="upload-media-title" class="mb-1 flex items-center gap-1 text-sm font-medium text-gray-900">Media Title <Icon icon="mdi:information-outline" width="14" class="text-gray-400" /></label>
			<input id="upload-media-title" type="text" bind:value={mediaTitle} placeholder="Enter a title for this media" class="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:border-gray-400 focus:outline-none" />
		</div>

		<!-- Description -->
		<div>
			<label for="upload-media-description" class="mb-1 flex items-center gap-1 text-sm font-medium text-gray-900">Description <Icon icon="mdi:information-outline" width="14" class="text-gray-400" /></label>
			<div class="relative">
				<textarea id="upload-media-description" bind:value={mediaDescription} placeholder="Add a description for this media" rows="3" maxlength="200" class="w-full resize-none rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:border-gray-400 focus:outline-none"></textarea>
				<span class="absolute right-3 bottom-3 text-xs text-gray-400">{mediaDescription.length}/200</span>
			</div>
		</div>

		<!-- Make Public toggle -->
		<div class="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-4">
			<div><p id="upload-media-public-label" class="text-sm font-medium text-gray-900">Make Public</p><p id="upload-media-public-hint" class="text-xs text-gray-500">Visible to attendees on the event page</p></div>
			<button type="button" role="switch" aria-checked={isPublic} aria-labelledby="upload-media-public-label" aria-describedby="upload-media-public-hint" on:click={() => (isPublic = !isPublic)} class="relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-300" class:bg-gray-300={!isPublic} class:bg-gray-800={isPublic}>
				<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300" class:translate-x-4={isPublic}></span>
			</button>
		</div>

		<!-- Save -->
		<div class="flex items-center gap-3 pt-2">
			<button type="button" on:click={close} disabled={saving} class="flex items-center gap-1 rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-600 disabled:opacity-50"><Icon icon="mdi:close-circle-outline" class="text-lg" /> Cancel</button>
			<button type="button" on:click={handleSaveUpload} disabled={saving || !selectedFile} class="flex items-center gap-1 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"><Icon icon="mdi:check-circle-outline" class="text-lg" /> {saving ? 'Uploading...' : 'Save Media'}</button>
		</div>

		{:else}
		<!-- Guest photo album: collected and approved through Memories. -->
		<div class="flex items-center gap-2">
			<div class="flex h-10 w-10 items-center justify-center rounded-lg bg-[#E0F5DF]"><img src="/gallery.svg" alt="" class="h-6 w-6" /></div>
			<h3 class="text-xl font-semibold">Guest Photo Album</h3>
		</div>

		<div class="space-y-3 rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-600">
			<p>
				Your guests' photos are collected in <span class="font-medium text-gray-900">Memories</span>, further down
				this page. Open its Settings and turn on <span class="font-medium text-gray-900">Collect guest photos</span>,
				and attendees can add photos from a Memories tab on your event page.
			</p>
			<p>
				Turn on <span class="font-medium text-gray-900">Review before showing</span> to approve each photo before it
				appears, and choose whether only attendees or anyone with the link can see them.
			</p>
		</div>

		<div class="flex items-center gap-3 pt-2">
			<button type="button" on:click={close} class="flex items-center gap-1 rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-600"><Icon icon="mdi:close-circle-outline" class="text-lg" /> Close</button>
			<button type="button" on:click={goToMemories} class="flex items-center gap-1 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white"><Icon icon="mdi:arrow-down-circle-outline" class="text-lg" /> Go to Memories</button>
		</div>
		{/if}
	</div>
</div>
</div>
{/if}
