<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import Icon from '@iconify/svelte';

	export let show = false;
	export let title = 'Confirm Action';
	export let message = 'Are you sure you want to proceed?';
	export let confirmLabel = 'Confirm';
	export let cancelLabel = 'Cancel';
	export let confirmColor: 'red' | 'black' = 'black';
	export let icon = 'mdi:alert-circle-outline';
	export let iconColor = 'text-gray-500';
	export let loading = false;
	/** Shown inside the dialog when the action fails; the dialog stays open so the user can retry. */
	export let errorMessage = '';
	export let onConfirm: () => void = () => {};
	export let onCancel: () => void = () => {};

	// The booths page mounts two of these (delete + duplicate); ids must not collide.
	const uid = `exhibitor-confirm-action-${++instanceCount}`;

	function handleCancel() {
		if (loading) return;
		show = false;
		onCancel();
	}

	function handleConfirm() {
		onConfirm();
	}

	const confirmBtnClass: Record<string, string> = {
		red: 'bg-red-600 hover:bg-red-700 text-white',
		black: 'bg-black hover:bg-gray-800 text-white'
	};
</script>

{#if show}
<div
	use:modal={{ onClose: handleCancel, closeOnEscape: !loading, disabled: loading, initialFocus: '[data-confirm-cancel]' }}
	class="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
	role="alertdialog"
	aria-modal="true"
	aria-labelledby="{uid}-title"
	aria-describedby="{uid}-message"
>
	<button
		type="button"
		data-modal-backdrop
		tabindex="-1"
		aria-label="Close dialog"
		class="fixed inset-0 cursor-default"
		disabled={loading}
		on:click={handleCancel}
	></button>
	<div class="relative z-10 w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
		<!-- Icon -->
		<div class="mb-4 flex justify-center">
			<div class="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
				<Icon {icon} class="h-7 w-7 {iconColor}" aria-hidden="true" />
			</div>
		</div>

		<!-- Title & Message -->
		<div class="mb-6 text-center">
			<h3 id="{uid}-title" class="mb-2 text-lg font-semibold text-[#171717]">{title}</h3>
			<p id="{uid}-message" class="text-sm text-[#5C5C5C] leading-relaxed">{message}</p>
			{#if errorMessage}
				<p role="alert" class="mt-3 rounded-lg bg-red-50 px-3 py-2 text-left text-xs font-medium text-red-600">{errorMessage}</p>
			{/if}
		</div>

		<!-- Actions -->
		<div class="flex items-center justify-center gap-3">
			<button
				type="button"
				data-confirm-cancel
				on:click={handleCancel}
				disabled={loading}
				class="min-h-[44px] flex-1 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-[#5C5C5C] transition hover:bg-gray-50 disabled:opacity-50"
			>
				{cancelLabel}
			</button>
			<button
				type="button"
				on:click={handleConfirm}
				disabled={loading}
				class="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold transition disabled:opacity-50 disabled:cursor-not-allowed {confirmBtnClass[confirmColor]}"
			>
				{#if loading}
					<Icon icon="mdi:loading" class="h-4 w-4 animate-spin" aria-hidden="true" />
				{/if}
				{confirmLabel}
			</button>
		</div>
	</div>
</div>
{/if}
