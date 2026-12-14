<script lang="ts">
	import { openExternal } from '$lib/utils/openExternal';
	import { deleteEventMedia } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount, tick } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let buttonEl: HTMLElement;
	export let media: any = null;
	export let eventId = '';

	/**
	 * `open` is a one-way prop: each parent passes `open={showX === id}` and owns
	 * the state. Setting the local copy to `false` therefore closed the menu
	 * visually while the parent still believed it was open, so the next click on
	 * the trigger just toggled the parent back to `null` — and nothing appeared.
	 * Dispatching `close` lets the parent clear its own state, which is the only
	 * thing that actually reopens the menu on the following click.
	 */
	function closeMenu() {
		open = false;
		dispatch('close');
	}

	let dropdownEl: HTMLElement;
	let positionAbove = false;
	let showDeleteConfirm = false;
	let deleting = false;
	let linkCopied = false;

	const items = [
		{ label: 'View Full Size', icon: 'mdi:eye-outline', action: 'view' },
		{ label: 'Download', icon: 'mdi:download-outline', action: 'download' },
		{ label: 'Copy Link', icon: 'mdi:content-copy', action: 'copyLink' },
		{ label: 'Add to Photo Album', icon: 'mdi:plus', action: 'addAlbum' },
		{ label: 'Delete File', icon: 'mdi:trash-can-outline', action: 'delete', danger: true },
	];

	/**
	 * Same scheme check `openExternal` makes, for the download path: `media.url`
	 * is organizer-supplied and `createEventMedia` accepts any string.
	 */
	function isWebUrl(url: string | null | undefined): boolean {
		if (!url) return false;
		try {
			const parsed = new URL(url, window.location.href);
			return parsed.protocol === 'http:' || parsed.protocol === 'https:';
		} catch {
			return false;
		}
	}

	async function handleAction(action: string) {
		// M-138 + M-137 — one edit covers both: `noopener,noreferrer`, AND a
		// scheme check. `media.url` is organizer-supplied and `createEventMedia`
		// accepts any string, so `javascript:` here would be stored XSS with a
		// click as the trigger.
		if (action === 'view') { openExternal(media?.url, { onError: (m) => toast.error(m) }); closeMenu(); }
		else if (action === 'download') {
			if (!isWebUrl(media?.url)) {
				toast.error('That file link is not a web address, so it was not downloaded.');
				closeMenu();
				return;
			}
			const a = document.createElement('a'); a.href = media.url; a.download = media?.title || 'download'; a.click();
			closeMenu();
		} else if (action === 'copyLink') {
			navigator.clipboard
				.writeText(media?.url || '')
				.then(() => { linkCopied = true; setTimeout(() => (linkCopied = false), 2000); })
				.catch(() => toast.error('Could not copy the link'));
		} else if (action === 'delete') { showDeleteConfirm = true; open = true; }
		else { closeMenu(); }
	}

	async function confirmDelete() {
		if (deleting) return;
		deleting = true;
		try {
			await deleteEventMedia(eventId, media._id || media.id);
			toast.success('File deleted');
			showDeleteConfirm = false;
			closeMenu();
			dispatch('updated');
		} catch (e: any) {
			// Stay open on failure so they can retry — the old alert dismissed
			// itself and left the menu closed with the file still there.
			toast.error(e?.message || 'Could not delete the file');
		} finally {
			deleting = false;
		}
	}

	function cancelDelete() {
		if (deleting) return;
		showDeleteConfirm = false;
		closeMenu();
	}

	/** Escape closes the menu (and backs out of the delete step first). */
	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || deleting) return;
		if (!open && !showDeleteConfirm) return;
		event.preventDefault();
		if (showDeleteConfirm) {
			showDeleteConfirm = false;
			closeMenu();
			buttonEl?.focus();
			return;
		}
		closeMenu();
		// Escape should hand focus back to the trigger, not strand it on <body>.
		buttonEl?.focus();
	}

	function updatePosition() {
		if (!dropdownEl || !buttonEl) return;
		const r = buttonEl.getBoundingClientRect();
		positionAbove = window.innerHeight - r.bottom < dropdownEl.offsetHeight + 100;
	}

	$: if (open) { tick().then(updatePosition); }
	onMount(() => { window.addEventListener('resize', updatePosition); window.addEventListener('scroll', updatePosition, true); return () => { window.removeEventListener('resize', updatePosition); window.removeEventListener('scroll', updatePosition, true); }; });
</script>

<svelte:window on:keydown={handleKeydown} />

{#if open}
<div bind:this={dropdownEl} class="absolute right-0 z-50 w-56 rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg" class:bottom-full={positionAbove} class:top-full={!positionAbove} style="margin-top: 8px;">
	{#if showDeleteConfirm}
	<div class="p-3">
		<p class="mb-2 text-sm text-gray-700">Delete this file? It is removed from your event page for everyone. This cannot be undone.</p>
		<div class="flex gap-2">
			<button type="button" on:click={cancelDelete} disabled={deleting} class="min-h-[44px] flex-1 rounded-md bg-gray-100 px-3 py-1.5 text-sm disabled:opacity-50">Cancel</button>
			<button type="button" on:click={confirmDelete} disabled={deleting} class="min-h-[44px] flex-1 rounded-md bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-60">{deleting ? 'Deleting…' : 'Delete'}</button>
		</div>
	</div>
	{:else}
	{#each items as item}
	<button type="button" on:click={() => handleAction(item.action)} class="flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-md p-2 hover:bg-[#EBECED] {item.danger ? 'text-red-500' : ''}">
		<span class="flex items-center gap-2"><Icon icon={item.icon} class="text-lg" /> {item.label}</span>
		{#if item.action === 'copyLink' && linkCopied}<span class="rounded bg-gray-100 px-2 py-0.5 text-xs text-green-600">Copied!</span>{/if}
	</button>
	{/each}
	{/if}
</div>
{/if}
