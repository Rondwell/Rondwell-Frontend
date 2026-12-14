<script lang="ts">
	import { createEventDispatcher } from 'svelte';
	export let open = false;
	export let participant = 'speaker';

	const dispatch = createEventDispatcher();

	let items: any[];

	if (participant === 'speaker') {
		items = [
			{ label: 'All', icon: '/category.svg' },
			{ label: 'Assigned', icon: '/ticket-1.svg' },
			{ label: 'Unassigned', icon: '/ticket-2-1.svg' }
		];
	} else if (participant === 'exhibitor') {
		items = [
			{ label: 'All', icon: '/category.svg' },
			{ label: 'Set Up', icon: '/setting.svg' },
			{ label: 'Not Set Up', icon: '/setting-2.svg' },
			{ label: 'Published', icon: '/note-2.svg' },
			{ label: 'Draft', icon: '/bookmark.svg' }
		];
	} else if (participant === 'vendor') {
		items = [
			{ label: 'All', icon: '/category.svg' },
			{ label: 'With Orders', icon: '/box-tick.svg' },
			{ label: 'No Orders', icon: '/box-remove.svg' }
		];
	} else if (participant === 'cr') {
		items = [
			{ label: 'All', icon: '/category.svg' },
			{ label: 'Speaker', icon: '/speaker.svg' },
			{ label: 'Exhibitor', icon: '/shapes-1.svg' },
			{ label: 'Vendor', icon: '/vendor.svg' }
		];
	}

	/** Whatever had focus when the menu opened (its trigger, for keyboard users). */
	let returnFocusTo: HTMLElement | null = null;
	$: if (open && typeof document !== 'undefined') {
		const active = document.activeElement;
		returnFocusTo = active instanceof HTMLElement && active !== document.body ? active : null;
	}

	function select(label: string) {
		returnFocusTo?.focus();
		dispatch('select', label);
	}

	// Anchored menu, not a dialog: Escape closes it and returns focus to the trigger.
	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open || event.key !== 'Escape' || event.defaultPrevented) return;
		event.preventDefault();
		open = false;
		returnFocusTo?.focus();
	}
</script>

<svelte:window on:keydown={handleWindowKeydown} />

{#if open}
	<div class="absolute right-0 z-50 mt-2 w-48 rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg">
		{#each items as item}
			<button type="button" on:click={() => select(item.label)} class="flex min-h-[44px] w-full cursor-pointer items-center justify-between p-2 text-left hover:bg-[#EBECED]">
				<span>{item.label}</span>
				<img src={item.icon} alt="" />
			</button>
		{/each}
	</div>
{/if}
