<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import Icon from '@iconify/svelte';

	interface Props {
		open?: boolean;
		targetLabel?: string;
		busy?: boolean;
		themeColor?: Color;
		onSubmit?: (reason: string) => void | Promise<void>;
		onClose?: () => void;
	}

	let {
		open = false,
		targetLabel = 'content',
		busy = false,
		themeColor = DEFAULT_THEME,
		onSubmit,
		onClose
	}: Props = $props();

	const PRESETS = [
		'Spam or misleading',
		'Harassment or hate speech',
		'Inappropriate content',
		'Off-topic',
		'Other'
	];

	let selectedPreset = $state(PRESETS[0]);
	let details = $state('');
	let error = $state('');

	$effect(() => {
		if (open) {
			selectedPreset = PRESETS[0];
			details = '';
			error = '';
		}
	});

	function handleSubmit() {
		const extra = details.trim();
		if (selectedPreset === 'Other' && !extra) {
			error = 'Please describe why you are reporting this.';
			return;
		}
		error = '';
		const reason = extra ? `${selectedPreset}: ${extra}` : selectedPreset;
		onSubmit?.(reason);
	}

	function close() {
		if (busy) return;
		onClose?.();
	}
</script>

{#if open}
	<div
		use:portal
		use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy }}
		class="fixed inset-0 z-[950] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="report-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close report dialog"
			disabled={busy}
			onclick={close}
		></button>
		<div
			class="relative z-10 flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] shadow-2xl sm:rounded-[26px]"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="flex items-center justify-between gap-2 border-b px-5 py-4" style="border-color: {themeColor.toggle};">
				<div class="min-w-0">
					<h3 id="report-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
						Report {targetLabel}
					</h3>
					<p class="mt-0.5 text-xs" style="color: {themeColor.lightText};">
						Help organizers keep the community safe and constructive.
					</p>
				</div>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					disabled={busy}
					onclick={close}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<div class="flex-1 space-y-2 overflow-y-auto p-5">
				{#each PRESETS as preset (preset)}
					{@const active = selectedPreset === preset}
					<label
						class="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition-colors"
						style="background-color: {active
							? themeColor.smallCover
							: themeColor.cover}; border-color: {active
							? themeColor.button
							: themeColor.toggle}; color: {themeColor.text};"
					>
						<input
							type="radio"
							name="report-reason"
							value={preset}
							bind:group={selectedPreset}
							class="sr-only"
						/>
						<span
							class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2"
							style="border-color: {active ? themeColor.button : themeColor.toggle}; background-color: {active
								? themeColor.button
								: 'transparent'};"
						>
							{#if active}
								<span class="h-1.5 w-1.5 rounded-full bg-white"></span>
							{/if}
						</span>
						<span>{preset}</span>
					</label>
				{/each}

				<div class="pt-2">
					<label for="report-details" class="mb-1.5 block text-xs font-medium" style="color: {themeColor.lightText};">
						Additional details {selectedPreset === 'Other' ? '(required)' : '(optional)'}
					</label>
					<textarea
						id="report-details"
						bind:value={details}
						rows="3"
						maxlength="500"
						placeholder="Add context for moderators…"
						class="w-full resize-none rounded-xl border px-3.5 py-2.5 text-sm outline-none"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					></textarea>
				</div>

				{#if error}
					<p class="text-xs font-medium text-red-500">{error}</p>
				{/if}
			</div>

			<div
				class="grid grid-cols-2 gap-2 border-t px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex sm:items-center sm:justify-end"
				style="border-color: {themeColor.toggle};"
			>
				<button
					type="button"
					class="min-h-[42px] rounded-xl px-4 py-2 text-sm font-medium"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={busy}
					onclick={() => onClose?.()}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
					disabled={busy}
					onclick={handleSubmit}
				>
					{#if busy}
						<Icon icon="mdi:loading" class="animate-spin" width="16" />
					{/if}
					Submit Report
				</button>
			</div>
		</div>
	</div>
{/if}
