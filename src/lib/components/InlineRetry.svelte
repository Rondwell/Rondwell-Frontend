<script lang="ts">
	/**
	 * "Unavailable — Retry" state for a widget whose data failed to load.
	 *
	 * Audit P1-10: a failed request used to render as `0`, an empty list, or
	 * nothing at all, which reads as real data. Drop this in where the content
	 * would have been:
	 *
	 *   {#if budgetError}
	 *     <InlineRetry compact message="Budget unavailable" onRetry={loadBudget} />
	 *   {:else} …
	 *
	 * `compact` renders a one-line chip for stat tiles and table cells; the
	 * default renders a small block for panels and lists. When `onRetry`
	 * returns a promise the button shows its own busy state, unless the parent
	 * drives `retrying` itself.
	 */
	import type { Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	interface Props {
		message?: string;
		/** Optional second line (block layout only). */
		detail?: string;
		onRetry?: () => void | Promise<unknown>;
		/** Parent-controlled busy flag; overrides the internal one when set. */
		retrying?: boolean;
		retryLabel?: string;
		compact?: boolean;
		/** Event-themed surfaces pass their theme so the state blends in. */
		themeColor?: Color | null;
		class?: string;
	}

	let {
		message = 'Unavailable right now.',
		detail = '',
		onRetry,
		retrying,
		retryLabel = 'Retry',
		compact = false,
		themeColor = null,
		class: className = '',
	}: Props = $props();

	let internalBusy = $state(false);
	const busy = $derived(retrying ?? internalBusy);

	async function retry() {
		if (!onRetry || busy) return;
		const result = onRetry();
		if (result && typeof (result as Promise<unknown>).then === 'function') {
			internalBusy = true;
			try {
				await result;
			} catch {
				// The caller owns error state; a rejected retry simply leaves this
				// component on screen for another attempt.
			} finally {
				internalBusy = false;
			}
		}
	}

	const textStyle = $derived(themeColor ? `color: ${themeColor.lightText};` : '');
	const boxStyle = $derived(
		themeColor
			? `background-color: ${themeColor.smallCover}; border-color: ${themeColor.toggle}; color: ${themeColor.text};`
			: ''
	);
	const buttonStyle = $derived(
		themeColor ? `background-color: ${themeColor.button}; color: ${themeColor.buttonText};` : ''
	);
</script>

{#if compact}
	<span
		class="inline-flex flex-wrap items-center gap-1 text-xs {themeColor
			? ''
			: 'text-gray-500'} {className}"
		style={textStyle}
		role="status"
	>
		<Icon icon="mdi:cloud-alert-outline" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
		<span>{message}</span>
		{#if onRetry}
			<button
				type="button"
				class="inline-flex min-h-[32px] items-center gap-1 rounded-md px-1.5 font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-50 {themeColor
					? ''
					: 'text-[#513BE2]'}"
				disabled={busy}
				onclick={retry}
			>
				{#if busy}
					<Icon icon="mdi:loading" class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
				{/if}
				{retryLabel}
			</button>
		{/if}
	</span>
{:else}
	<div
		class="flex flex-col items-start gap-2 rounded-xl border p-3 text-sm sm:flex-row sm:items-center sm:justify-between {themeColor
			? ''
			: 'border-gray-200 bg-gray-50 text-gray-700'} {className}"
		style={boxStyle}
		role="status"
	>
		<div class="flex min-w-0 items-start gap-2">
			<Icon icon="mdi:cloud-alert-outline" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
			<div class="min-w-0">
				<p class="font-medium">{message}</p>
				{#if detail}
					<p class="mt-0.5 text-xs {themeColor ? '' : 'text-gray-500'}" style={textStyle}>{detail}</p>
				{/if}
			</div>
		</div>
		{#if onRetry}
			<button
				type="button"
				class="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50 {themeColor
					? ''
					: 'border border-gray-200 bg-white text-gray-800'}"
				style={buttonStyle}
				disabled={busy}
				onclick={retry}
			>
				<Icon
					icon={busy ? 'mdi:loading' : 'mdi:refresh'}
					class="h-4 w-4 {busy ? 'animate-spin' : ''}"
					aria-hidden="true"
				/>
				{retryLabel}
			</button>
		{/if}
	</div>
{/if}
