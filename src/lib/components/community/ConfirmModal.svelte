<script lang="ts">
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	interface Props {
		open?: boolean;
		title?: string;
		message?: string;
		confirmLabel?: string;
		cancelLabel?: string;
		danger?: boolean;
		busy?: boolean;
		themeColor?: Color;
		onConfirm?: () => void | Promise<void>;
		onCancel?: () => void;
	}

	let {
		open = false,
		title = 'Confirm action',
		message = 'Are you sure you want to continue?',
		confirmLabel = 'Confirm',
		cancelLabel = 'Cancel',
		danger = false,
		busy = false,
		themeColor = DEFAULT_THEME,
		onConfirm,
		onCancel
	}: Props = $props();

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape' && !busy) {
			onCancel?.();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-[1000] flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="confirm-modal-title"
	>
		<button
			type="button"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close confirmation dialog"
			disabled={busy}
			onclick={() => !busy && onCancel?.()}
		></button>
		<div
			class="relative z-10 w-full max-w-md rounded-2xl p-6 shadow-2xl"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mb-3 flex items-start justify-between gap-3">
				<div class="flex items-center gap-3">
					<div
						class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full {danger
							? 'bg-red-100 text-red-600'
							: 'bg-indigo-100 text-indigo-600'}"
					>
						<Icon
							icon={danger ? 'mdi:alert-circle-outline' : 'mdi:help-circle-outline'}
							width="22"
						/>
					</div>
					<h3 id="confirm-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
						{title}
					</h3>
				</div>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					disabled={busy}
					onclick={() => !busy && onCancel?.()}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<p class="text-sm leading-relaxed" style="color: {themeColor.lightText};">
				{message}
			</p>

			<div class="mt-6 flex flex-wrap items-center justify-end gap-2">
				<button
					type="button"
					class="min-h-[40px] rounded-xl px-4 py-2 text-sm font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={busy}
					onclick={() => onCancel?.()}
				>
					{cancelLabel}
				</button>
				<button
					type="button"
					class="flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50 {danger
						? 'bg-red-600 text-white'
						: ''}"
					style={danger ? '' : `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`}
					disabled={busy}
					onclick={() => onConfirm?.()}
				>
					{#if busy}
						<Icon icon="mdi:loading" class="animate-spin" width="16" />
					{/if}
					{confirmLabel}
				</button>
			</div>
		</div>
	</div>
{/if}
