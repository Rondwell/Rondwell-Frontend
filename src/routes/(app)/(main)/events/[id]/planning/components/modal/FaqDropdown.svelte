<script lang="ts">
	import { deleteEventFaq, updateEventFaq } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount, tick } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let buttonEl: HTMLElement;
	export let faq: any = null;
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
	let toggling = false;

	type MenuItem = { label: string; icon: string; action: string; danger?: boolean };

	/**
	 * The visibility row is labelled from the FAQ's current state — a fixed
	 * "Make Public" lies as soon as the FAQ is already public.
	 */
	let items: MenuItem[] = [];
	$: items = [
		{ label: 'Create FAQ', icon: 'mdi:plus', action: 'create' },
		{ label: 'Edit FAQ', icon: 'mdi:pencil-outline', action: 'edit' },
		faq?.isPublic
			? { label: 'Make Private', icon: 'mdi:eye-off-outline', action: 'togglePublic' }
			: { label: 'Make Public', icon: 'mdi:eye-outline', action: 'togglePublic' },
		{ label: 'Delete FAQ', icon: 'mdi:trash-can-outline', action: 'delete', danger: true },
	];

	async function handleAction(action: string) {
		if (action === 'create') { dispatch('action', { type: 'create' }); closeMenu(); }
		else if (action === 'edit') { dispatch('action', { type: 'edit', faq }); closeMenu(); }
		else if (action === 'togglePublic') {
			if (toggling) return;
			const next = !faq?.isPublic;
			toggling = true;
			try {
				await updateEventFaq(eventId, faq._id || faq.id, { isPublic: next });
				toast.success(next ? 'FAQ is now visible on your event page' : 'FAQ hidden from your event page');
				dispatch('updated');
			} catch (e: any) {
				toast.error(e?.message || 'Could not update the FAQ');
			} finally {
				toggling = false;
			}
			closeMenu();
		} else if (action === 'delete') { showDeleteConfirm = true; open = true; }
	}

	async function confirmDelete() {
		if (deleting) return;
		deleting = true;
		try {
			await deleteEventFaq(eventId, faq._id || faq.id);
			toast.success('FAQ deleted');
			showDeleteConfirm = false;
			closeMenu();
			dispatch('updated');
		} catch (e: any) {
			// Stay open on failure so the organizer can retry or cancel — closing
			// here used to leave them with nothing but a dismissed alert.
			toast.error(e?.message || 'Could not delete the FAQ');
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
<div bind:this={dropdownEl} class="absolute right-0 z-50 w-48 rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg" class:bottom-full={positionAbove} class:top-full={!positionAbove} style="margin-top: 8px;">
	{#if showDeleteConfirm}
	<div class="p-3">
		<p class="mb-2 text-sm text-gray-700">Delete this FAQ? It is removed from your event page for everyone. This cannot be undone.</p>
		<div class="flex gap-2">
			<button type="button" on:click={cancelDelete} disabled={deleting} class="min-h-[44px] flex-1 rounded-md bg-gray-100 px-3 py-1.5 text-sm disabled:opacity-50">Cancel</button>
			<button type="button" on:click={confirmDelete} disabled={deleting} class="min-h-[44px] flex-1 rounded-md bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-60">{deleting ? 'Deleting…' : 'Delete'}</button>
		</div>
	</div>
	{:else}
	{#each items as item}
	<button type="button" on:click={() => handleAction(item.action)} disabled={item.action === 'togglePublic' && toggling} class="flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-md p-2 hover:bg-[#EBECED] disabled:opacity-60 {item.danger ? 'text-red-500' : ''}">
		<Icon icon={item.icon} class="text-lg" /> {item.label}
	</button>
	{/each}
	{/if}
</div>
{/if}
