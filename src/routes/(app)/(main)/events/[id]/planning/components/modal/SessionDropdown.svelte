<script lang="ts">
	import { deleteEventSession, updateEventSession } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount, tick } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let buttonEl: HTMLElement;
	export let session: any = null;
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
	let linkCopied = false;

	const items = [
		{ label: 'Edit Session', icon: 'mdi:pencil-outline', action: 'edit' },
		{ label: 'Assign Speaker', icon: 'mdi:account-voice', action: 'assignSpeaker' },
		{ label: 'Move to Different Room', icon: 'mdi:swap-horizontal', action: 'moveRoom' },
		{ label: 'Toggle Visibility', icon: 'mdi:eye-outline', action: 'toggleVisibility' },
		{ label: 'Copy Session Link', icon: 'mdi:link-variant', action: 'copyLink' },
		{ label: 'Duplicate Session', icon: 'mdi:content-copy', action: 'duplicate' },
		{ label: 'Delete Session', icon: 'mdi:trash-can-outline', action: 'delete', danger: true },
	];

	async function handleAction(action: string) {
		if (action === 'edit') {
			closeMenu();
			dispatch('action', { type: 'edit', session });
		} else if (action === 'assignSpeaker') {
			closeMenu();
			dispatch('action', { type: 'assignSpeaker', session });
		} else if (action === 'moveRoom') {
			closeMenu();
			dispatch('action', { type: 'moveRoom', session });
		} else if (action === 'toggleVisibility') {
			if (toggling) return;
			const next = !(session?.isPublic ?? true);
			toggling = true;
			try {
				await updateEventSession(eventId, session.roomId, session.id, { isPublic: next });
				toast.success(next ? 'Session is now visible on your agenda' : 'Session hidden from your agenda');
				dispatch('updated');
			} catch (e: any) {
				toast.error(e?.message || 'Could not change the session visibility');
			} finally {
				toggling = false;
			}
			closeMenu();
		} else if (action === 'copyLink') {
			const link = session?.sessionLink || `https://rondwell.com/event/${eventId}/session/${session?.id}`;
			navigator.clipboard
				.writeText(link)
				.then(() => { linkCopied = true; setTimeout(() => (linkCopied = false), 2000); })
				.catch(() => toast.error('Could not copy the session link'));
		} else if (action === 'duplicate') {
			closeMenu();
			dispatch('action', { type: 'duplicate', session });
		} else if (action === 'delete') {
			showDeleteConfirm = true; open = true;
		}
	}

	async function confirmDelete() {
		if (deleting) return;
		deleting = true;
		try {
			await deleteEventSession(eventId, session.roomId, session.id);
			toast.success('Session deleted');
			showDeleteConfirm = false;
			closeMenu();
			dispatch('updated');
		} catch (e: any) {
			// Stay open on failure so they can retry; the old alert closed the
			// menu and left the session in place with no explanation on screen.
			toast.error(e?.message || 'Could not delete the session');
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

	onMount(() => {
		window.addEventListener('resize', updatePosition);
		window.addEventListener('scroll', updatePosition, true);
		return () => { window.removeEventListener('resize', updatePosition); window.removeEventListener('scroll', updatePosition, true); };
	});
</script>

<svelte:window on:keydown={handleKeydown} />

{#if open}
	<div bind:this={dropdownEl} class="custom-scrollbar absolute right-0 z-50 w-64 rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg" class:bottom-full={positionAbove} class:top-full={!positionAbove} style="margin-top: 8px; margin-bottom: 8px;">
		{#if showDeleteConfirm}
			<div class="p-3">
				<p class="mb-2 text-sm text-gray-700">
					Delete <span class="font-medium">{session?.title}</span>? It is removed from the agenda for
					everyone, along with its speaker assignments. This cannot be undone.
				</p>
				<div class="flex gap-2">
					<button type="button" on:click={cancelDelete} disabled={deleting} class="min-h-[44px] flex-1 rounded-md bg-gray-100 px-3 py-1.5 text-sm disabled:opacity-50">Cancel</button>
					<button type="button" on:click={confirmDelete} disabled={deleting} class="min-h-[44px] flex-1 rounded-md bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-60">{deleting ? 'Deleting…' : 'Delete Session'}</button>
				</div>
			</div>
		{:else}
			{#each items as item}
				<button type="button" on:click={() => handleAction(item.action)} disabled={item.action === 'toggleVisibility' && toggling} class="flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-md p-2 hover:bg-[#EBECED] disabled:opacity-60 {item.danger ? 'text-red-500' : ''}">
					<span class="flex items-center gap-2">
						<Icon icon={item.icon} class="text-lg" />
						{item.label}
					</span>
					{#if item.action === 'copyLink' && linkCopied}
						<span class="rounded bg-gray-100 px-2 py-0.5 text-xs text-green-600">Copied!</span>
					{:else if item.action === 'copyLink'}
						<span class="flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-500">
							<Icon icon="mdi:content-copy" class="text-xs" /> Copy
						</span>
					{/if}
				</button>
			{/each}
		{/if}
	</div>
{/if}
