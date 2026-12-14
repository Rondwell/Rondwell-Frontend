<script lang="ts">
	/**
	 * Anchored single-select dropdown for HQ forms and filters (a popover, not a
	 * modal). Escape closes the list, arrow keys move between options, and focus
	 * returns to the trigger. It is used inside `use:modal` dialogs, so Escape is
	 * claimed in the capture phase while the list is open: the first press
	 * closes the list, not the dialog around it.
	 */
	import { createEventDispatcher, tick } from 'svelte';

	export let value: string;
	export let options: { label: string; value: string }[] = [];
	export let label = '';
	export let disabled = false;

	let open = false;
	let trigger: HTMLButtonElement;
	let list: HTMLDivElement;
	const dispatch = createEventDispatcher();

	$: selected = options.find((o) => o.value === value);

	function optionButtons(): HTMLButtonElement[] {
		return list ? Array.from(list.querySelectorAll<HTMLButtonElement>('[role="option"]')) : [];
	}

	async function openList() {
		open = true;
		await tick();
		const index = Math.max(
			0,
			options.findIndex((o) => o.value === value)
		);
		optionButtons()[index]?.focus();
	}

	function closeList(restoreFocus = true) {
		open = false;
		if (restoreFocus) trigger?.focus();
	}

	function toggle() {
		if (open) closeList();
		else void openList();
	}

	function choose(v: string) {
		value = v;
		closeList();
		dispatch('change', v);
	}

	function handleListKeydown(event: KeyboardEvent) {
		const buttons = optionButtons();
		if (buttons.length === 0) return;
		const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
		let next = -1;
		if (event.key === 'ArrowDown') next = Math.min(current + 1, buttons.length - 1);
		else if (event.key === 'ArrowUp') next = Math.max(current - 1, 0);
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = buttons.length - 1;
		if (next === -1) return;
		event.preventDefault();
		buttons[next]?.focus();
	}

	function handleTriggerKeydown(event: KeyboardEvent) {
		if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			event.preventDefault();
			void openList();
		}
	}

	function handleDocumentKeydown(event: KeyboardEvent) {
		if (!open || event.key !== 'Escape') return;
		// preventDefault tells an enclosing `use:modal` to leave this Escape alone.
		event.preventDefault();
		closeList();
	}

	function handleFocusOut(event: FocusEvent) {
		// Tabbing out of the list closes it without pulling focus back.
		const next = event.relatedTarget as Node | null;
		if (open && next && !(event.currentTarget as HTMLElement).contains(next)) closeList(false);
	}
</script>

<svelte:document on:keydown|capture={handleDocumentKeydown} />

<div class="relative" on:focusout={handleFocusOut}>
	{#if label}
		<span class="mb-1 block text-xs text-[#C1C2C2]">{label}</span>
	{/if}

	<button
		bind:this={trigger}
		type="button"
		{disabled}
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-label={label ? `${label}: ${selected?.label ?? 'Select'}` : undefined}
		on:click={toggle}
		on:keydown={handleTriggerKeydown}
		class="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 transition hover:border-gray-300 focus:ring-1 focus:ring-[#513BE2] focus:outline-none disabled:opacity-50"
	>
		<span>{selected?.label ?? 'Select'}</span>
		<svg
			class="ml-2 flex-shrink-0 transition-transform {open ? 'rotate-180' : ''}"
			width="10"
			height="6"
			viewBox="0 0 10 6"
			fill="none"
			aria-hidden="true"
		>
			<path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
		</svg>
	</button>

	{#if open}
		<!-- Click-away catcher: mouse only, kept out of the tab order and the accessibility tree. -->
		<button
			type="button"
			aria-hidden="true"
			tabindex="-1"
			class="fixed inset-0 z-10 cursor-default"
			on:click={() => closeList(false)}
		></button>
		<div
			bind:this={list}
			role="listbox"
			tabindex="-1"
			aria-label={label || 'Options'}
			class="absolute left-0 z-20 mt-1 w-full rounded-xl border border-gray-100 bg-white p-1 shadow-lg"
			on:keydown={handleListKeydown}
		>
			{#each options as o}
				<button
					type="button"
					role="option"
					aria-selected={value === o.value}
					on:click={() => choose(o.value)}
					class="flex w-full rounded-lg px-3 py-2 text-left text-sm transition hover:bg-gray-50 focus:bg-gray-50 {value ===
					o.value
						? 'font-medium text-[#513BE2]'
						: 'text-gray-700'}"
				>
					{o.label}
				</button>
			{/each}
		</div>
	{/if}
</div>
