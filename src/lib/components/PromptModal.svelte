<script lang="ts">
	/**
	 * Reason / free-text capture dialog — the replacement for `window.prompt()`.
	 *
	 * Built for audit-grade flows (HQ beneficiary rejection, AML review
	 * rejection) where the typed reason is persisted and later read by a human:
	 *   - required / min-length validation before the action can fire,
	 *   - optional one-tap preset reasons so operators stay consistent,
	 *   - character counter and max length,
	 *   - Escape-to-close, focus trap, scroll lock (via `use:modal`).
	 *
	 *   <PromptModal
	 *     open={rejecting}
	 *     title="Reject beneficiary"
	 *     label="Reason for rejection"
	 *     presets={['Name mismatch', 'Invalid account number', 'Suspected fraud']}
	 *     required
	 *     minLength={8}
	 *     confirmLabel="Reject"
	 *     danger
	 *     busy={submitting}
	 *     onSubmit={(reason) => doReject(reason)}
	 *     onCancel={() => (rejecting = false)}
	 *   />
	 */
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import { modal } from '$lib/actions/modal';
	import Icon from '@iconify/svelte';

	interface Props {
		open?: boolean;
		title?: string;
		message?: string;
		label?: string;
		placeholder?: string;
		initialValue?: string;
		/** One-tap canned reasons; tapping one fills the textarea. */
		presets?: string[];
		required?: boolean;
		minLength?: number;
		maxLength?: number;
		multiline?: boolean;
		confirmLabel?: string;
		cancelLabel?: string;
		danger?: boolean;
		busy?: boolean;
		themeColor?: Color;
		errorMessage?: string | null;
		onSubmit?: (value: string) => void | Promise<void>;
		onCancel?: () => void;
	}

	let {
		open = false,
		title = 'Add a reason',
		message = '',
		label = 'Reason',
		placeholder = 'Type your reason…',
		initialValue = '',
		presets = [],
		required = true,
		minLength = 0,
		maxLength = 500,
		multiline = true,
		confirmLabel = 'Submit',
		cancelLabel = 'Cancel',
		danger = false,
		busy = false,
		themeColor = DEFAULT_THEME,
		errorMessage = null,
		onSubmit,
		onCancel,
	}: Props = $props();

	let value = $state('');
	let touched = $state(false);

	const trimmed = $derived(value.trim());
	const validationError = $derived(
		required && trimmed.length === 0
			? `${label} is required.`
			: minLength > 0 && trimmed.length > 0 && trimmed.length < minLength
				? `Please write at least ${minLength} characters (${trimmed.length} so far).`
				: null
	);
	const canSubmit = $derived(!busy && !validationError);

	$effect(() => {
		if (open) {
			value = initialValue;
			touched = false;
		}
	});

	function cancel() {
		if (busy) return;
		onCancel?.();
	}

	function submit() {
		touched = true;
		if (!canSubmit) return;
		onSubmit?.(trimmed);
	}

	function handleKeydown(event: KeyboardEvent) {
		// Ctrl/Cmd+Enter submits from the textarea; plain Enter submits a single line.
		if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			submit();
		}
	}

	function applyPreset(preset: string) {
		value = preset;
		touched = true;
	}
</script>

{#if open}
	<div
		use:portal
		use:modal={{ onClose: cancel, closeOnEscape: !busy, initialFocus: '[data-prompt-input]', disabled: busy }}
		class="fixed inset-0 z-[950] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="prompt-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close dialog"
			disabled={busy}
			onclick={cancel}
		></button>

		<div
			class="relative z-10 flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-[26px] sm:p-6"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mx-auto mb-3 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="mb-3 flex items-start justify-between gap-3">
				<div class="flex min-w-0 items-center gap-3">
					<div
						class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full {danger
							? 'bg-red-100 text-red-600'
							: 'bg-indigo-100 text-indigo-600'}"
					>
						<Icon icon={danger ? 'mdi:comment-alert-outline' : 'mdi:comment-text-outline'} width="22" />
					</div>
					<h3 id="prompt-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
						{title}
					</h3>
				</div>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					disabled={busy}
					onclick={cancel}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto">
				{#if message}
					<p class="mb-3 text-sm leading-relaxed" style="color: {themeColor.lightText};">{message}</p>
				{/if}

				{#if presets.length}
					<div class="mb-3 flex flex-wrap gap-1.5">
						{#each presets as preset (preset)}
							<button
								type="button"
								class="min-h-[32px] rounded-full px-3 py-1 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
								style="background-color: {trimmed === preset
									? themeColor.button
									: themeColor.smallCover}; color: {trimmed === preset
									? themeColor.buttonText
									: themeColor.text};"
								disabled={busy}
								onclick={() => applyPreset(preset)}
							>
								{preset}
							</button>
						{/each}
					</div>
				{/if}

				<label class="block">
					<span class="text-xs font-medium" style="color: {themeColor.lightText};">
						{label}{#if required}<span class="text-red-500"> *</span>{/if}
					</span>
					{#if multiline}
						<textarea
							data-prompt-input
							bind:value
							{placeholder}
							maxlength={maxLength}
							rows="4"
							disabled={busy}
							aria-invalid={touched && !!validationError}
							aria-describedby="prompt-modal-help"
							onblur={() => (touched = true)}
							onkeydown={handleKeydown}
							class="mt-1.5 w-full resize-y rounded-xl border px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-indigo-500/40 sm:text-sm"
							style="background-color: {themeColor.smallCover}; border-color: {touched &&
							validationError
								? '#ef4444'
								: themeColor.toggle}; color: {themeColor.text};"
						></textarea>
					{:else}
						<input
							data-prompt-input
							type="text"
							bind:value
							{placeholder}
							maxlength={maxLength}
							disabled={busy}
							aria-invalid={touched && !!validationError}
							aria-describedby="prompt-modal-help"
							onblur={() => (touched = true)}
							onkeydown={handleKeydown}
							class="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-indigo-500/40 sm:text-sm"
							style="background-color: {themeColor.smallCover}; border-color: {touched &&
							validationError
								? '#ef4444'
								: themeColor.toggle}; color: {themeColor.text};"
						/>
					{/if}
				</label>

				<div id="prompt-modal-help" class="mt-1.5 flex items-start justify-between gap-2">
					<span class="text-xs {touched && validationError ? 'text-red-600' : ''}" style={touched && validationError ? '' : `color: ${themeColor.lightText}; opacity: 0.8;`}>
						{touched && validationError ? validationError : minLength > 0 ? `Minimum ${minLength} characters.` : ''}
					</span>
					<span class="shrink-0 text-xs tabular-nums" style="color: {themeColor.lightText}; opacity: 0.7;">
						{value.length}/{maxLength}
					</span>
				</div>

				{#if errorMessage}
					<p
						class="mt-3 flex items-start gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700"
						role="alert"
					>
						<Icon icon="mdi:alert-circle-outline" width="15" class="mt-px shrink-0" />
						<span>{errorMessage}</span>
					</p>
				{/if}
			</div>

			<div class="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
				<button
					type="button"
					class="min-h-[44px] rounded-xl px-4 py-2 text-base font-medium transition-opacity hover:opacity-80 disabled:opacity-50 sm:text-sm"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={busy}
					onclick={cancel}
				>
					{cancelLabel}
				</button>
				<button
					type="button"
					class="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-50 sm:text-sm {danger
						? 'bg-red-600 text-white hover:bg-red-700'
						: ''}"
					style={danger ? '' : `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`}
					disabled={!canSubmit}
					onclick={submit}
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
