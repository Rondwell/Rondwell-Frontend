<script lang="ts">
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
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

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape' && !busy) {
			onClose?.();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-[1000] flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="report-modal-title"
	>
		<button
			type="button"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close report dialog"
			disabled={busy}
			onclick={() => !busy && onClose?.()}
		></button>
		<div
			class="relative z-10 w-full max-w-md rounded-2xl p-6 shadow-2xl"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mb-4 flex items-center justify-between gap-2">
				<div>
					<h3 id="report-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
						Report {targetLabel}
					</h3>
					<p class="mt-0.5 text-xs" style="color: {themeColor.lightText};">
						Help organizers keep the community safe and constructive.
					</p>
				</div>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					disabled={busy}
					onclick={() => !busy && onClose?.()}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<div class="space-y-2">
				{#each PRESETS as preset (preset)}
					<label
						class="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors"
						style="background-color: {selectedPreset === preset
							? themeColor.smallCover
							: themeColor.cover}; border-color: {selectedPreset === preset
							? themeColor.button
							: themeColor.toggle}; color: {themeColor.text};"
					>
						<input
							type="radio"
							name="report-reason"
							value={preset}
							bind:group={selectedPreset}
							class="h-4 w-4 accent-[#513BE2]"
						/>
						<span>{preset}</span>
					</label>
				{/each}
			</div>

			<div class="mt-4">
				<label for="report-details" class="mb-1 block text-xs font-medium" style="color: {themeColor.lightText};">
					Additional details {selectedPreset === 'Other' ? '(required)' : '(optional)'}
				</label>
				<textarea
					id="report-details"
					bind:value={details}
					rows="3"
					maxlength="500"
					placeholder="Add context for moderators…"
					class="w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none"
					style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
				></textarea>
			</div>

			{#if error}
				<p class="mt-2 text-xs text-red-500">{error}</p>
			{/if}

			<div class="mt-5 flex items-center justify-end gap-2">
				<button
					type="button"
					class="min-h-[40px] rounded-xl px-4 py-2 text-sm font-medium"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={busy}
					onclick={() => onClose?.()}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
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
