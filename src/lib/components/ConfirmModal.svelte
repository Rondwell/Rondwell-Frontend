<script lang="ts">
	/**
	 * Canonical confirmation dialog — the replacement for every `window.confirm()`
	 * in the app.
	 *
	 *   <ConfirmModal
	 *     open={showDelete}
	 *     title="Delete this ticket?"
	 *     message="Attendees holding this ticket keep their orders."
	 *     confirmLabel="Delete"
	 *     danger
	 *     busy={deleting}
	 *     onConfirm={reallyDelete}
	 *     onCancel={() => (showDelete = false)}
	 *   />
	 *
	 * Beyond `confirm()` it gives: Escape-to-close, focus trap + restore, body
	 * scroll lock, ARIA wiring, a busy state so the dialog stays up during the
	 * request, and an optional type-to-confirm phrase for irreversible actions.
	 */
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import { modal } from '$lib/actions/modal';
	import Icon from '@iconify/svelte';

	type Tone = 'danger' | 'warning' | 'info';

	interface Props {
		open?: boolean;
		title?: string;
		message?: string;
		/** Extra detail rendered under the message (plain text). */
		detail?: string;
		confirmLabel?: string;
		cancelLabel?: string;
		/** Shorthand for `tone="danger"`. */
		danger?: boolean;
		tone?: Tone;
		busy?: boolean;
		themeColor?: Color;
		/**
		 * When set, the confirm button stays disabled until the user types this
		 * exact phrase. Use for irreversible, high-blast-radius actions.
		 */
		confirmPhrase?: string;
		/** Error text to surface in-dialog when the action fails. */
		errorMessage?: string | null;
		onConfirm?: () => void | Promise<void>;
		onCancel?: () => void;
		children?: import('svelte').Snippet;
	}

	let {
		open = false,
		title = 'Confirm action',
		message = 'Are you sure you want to continue?',
		detail = '',
		confirmLabel = 'Confirm',
		cancelLabel = 'Cancel',
		danger = false,
		tone = danger ? 'danger' : 'info',
		busy = false,
		themeColor = DEFAULT_THEME,
		confirmPhrase = '',
		errorMessage = null,
		onConfirm,
		onCancel,
		children,
	}: Props = $props();

	let typed = $state('');

	const resolvedTone: Tone = $derived(danger ? 'danger' : tone);
	const phraseSatisfied = $derived(!confirmPhrase || typed.trim() === confirmPhrase);
	const canConfirm = $derived(!busy && phraseSatisfied);

	const TONES: Record<Tone, { icon: string; chip: string; button: string }> = {
		danger: {
			icon: 'mdi:alert-circle-outline',
			chip: 'bg-red-100 text-red-600',
			button: 'bg-red-600 text-white hover:bg-red-700',
		},
		warning: {
			icon: 'mdi:alert-outline',
			chip: 'bg-amber-100 text-amber-600',
			button: 'bg-amber-500 text-white hover:bg-amber-600',
		},
		info: {
			icon: 'mdi:help-circle-outline',
			chip: 'bg-indigo-100 text-indigo-600',
			button: '',
		},
	};

	// Reset the typed phrase whenever the dialog reopens.
	$effect(() => {
		if (open) typed = '';
	});

	function cancel() {
		if (busy) return;
		onCancel?.();
	}

	function confirm() {
		if (!canConfirm) return;
		onConfirm?.();
	}
</script>

{#if open}
	<div
		use:portal
		use:modal={{
			onClose: cancel,
			closeOnEscape: !busy,
			initialFocus: confirmPhrase ? '[data-confirm-phrase-input]' : '[data-confirm-cancel]',
			disabled: busy,
		}}
		class="fixed inset-0 z-[950] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="confirm-modal-title"
		aria-describedby="confirm-modal-message"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close confirmation dialog"
			disabled={busy}
			onclick={cancel}
		></button>

		<div
			class="relative z-10 w-full max-w-md overflow-hidden rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-[26px] sm:p-6"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mx-auto mb-3 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="mb-3 flex items-start justify-between gap-3">
				<div class="flex min-w-0 items-center gap-3">
					<div
						class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full {TONES[resolvedTone]
							.chip}"
					>
						<Icon icon={TONES[resolvedTone].icon} width="22" />
					</div>
					<h3
						id="confirm-modal-title"
						class="text-base font-semibold"
						style="color: {themeColor.text};"
					>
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

			<p id="confirm-modal-message" class="text-sm leading-relaxed" style="color: {themeColor.lightText};">
				{message}
			</p>

			{#if detail}
				<p class="mt-2 text-xs leading-relaxed" style="color: {themeColor.lightText}; opacity: 0.85;">
					{detail}
				</p>
			{/if}

			{#if children}
				<div class="mt-3">{@render children()}</div>
			{/if}

			{#if confirmPhrase}
				<label class="mt-4 block">
					<span class="text-xs font-medium" style="color: {themeColor.lightText};">
						Type <span class="font-mono font-semibold" style="color: {themeColor.text};"
							>{confirmPhrase}</span
						> to continue
					</span>
					<input
						data-confirm-phrase-input
						type="text"
						bind:value={typed}
						autocomplete="off"
						autocapitalize="none"
						spellcheck="false"
						disabled={busy}
						class="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-red-500/40 sm:text-sm"
						style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					/>
				</label>
			{/if}

			{#if errorMessage}
				<p
					class="mt-3 flex items-start gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700"
					role="alert"
				>
					<Icon icon="mdi:alert-circle-outline" width="15" class="mt-px shrink-0" />
					<span>{errorMessage}</span>
				</p>
			{/if}

			<div class="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
				<button
					type="button"
					data-confirm-cancel
					class="min-h-[44px] rounded-xl px-4 py-2 text-base font-medium transition-opacity hover:opacity-80 disabled:opacity-50 sm:text-sm"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={busy}
					onclick={cancel}
				>
					{cancelLabel}
				</button>
				<button
					type="button"
					class="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-50 sm:text-sm {TONES[
						resolvedTone
					].button}"
					style={TONES[resolvedTone].button
						? ''
						: `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`}
					disabled={!canConfirm}
					onclick={confirm}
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
