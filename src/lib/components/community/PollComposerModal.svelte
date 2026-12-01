<script lang="ts">
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	interface Props {
		open?: boolean;
		busy?: boolean;
		themeColor?: Color;
		onSubmit?: (payload: { question: string; options: string[]; endsAt?: string }) => void | Promise<void>;
		onClose?: () => void;
	}

	let {
		open = false,
		busy = false,
		themeColor = DEFAULT_THEME,
		onSubmit,
		onClose
	}: Props = $props();

	let question = $state('');
	let options = $state<string[]>(['', '']);
	let durationHours = $state<number>(72);
	let error = $state('');

	$effect(() => {
		if (open) {
			question = '';
			options = ['', ''];
			durationHours = 72;
			error = '';
		}
	});

	function addOption() {
		if (options.length >= 20) return;
		options = [...options, ''];
	}

	function removeOption(index: number) {
		if (options.length <= 2) return;
		options = options.filter((_, i) => i !== index);
	}

	function updateOption(index: number, value: string) {
		options = options.map((opt, i) => (i === index ? value : opt));
	}

	function handleSubmit() {
		error = '';
		const q = question.trim();
		const cleaned = options.map((o) => o.trim()).filter(Boolean);
		if (!q) {
			error = 'Please enter a poll question.';
			return;
		}
		if (cleaned.length < 2) {
			error = 'Add at least two poll options.';
			return;
		}
		const endsAt =
			durationHours > 0 ? new Date(Date.now() + durationHours * 3600 * 1000).toISOString() : undefined;
		onSubmit?.({ question: q, options: cleaned, endsAt });
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-[999] flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="poll-modal-title"
	>
		<button
			type="button"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close"
			disabled={busy}
			onclick={() => !busy && onClose?.()}
		></button>
		<div
			class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-5 shadow-2xl"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mb-4 flex items-center justify-between">
				<h2 id="poll-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
					Create Poll
				</h2>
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

			<div class="space-y-4">
				<div>
					<label for="poll-question" class="mb-1 block text-xs font-medium" style="color: {themeColor.lightText};">
						Question
					</label>
					<input
						id="poll-question"
						bind:value={question}
						maxlength="200"
						placeholder="Ask the community…"
						class="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					/>
				</div>

				<div>
					<div class="mb-1.5 flex items-center justify-between">
						<span class="text-xs font-medium" style="color: {themeColor.lightText};">Options</span>
						<span class="text-[11px]" style="color: {themeColor.lightText};">{options.length}/20</span>
					</div>
					<div class="space-y-2">
						{#each options as opt, idx (idx)}
							<div class="flex items-center gap-2">
								<input
									value={opt}
									oninput={(e) => updateOption(idx, e.currentTarget.value)}
									placeholder="Option {idx + 1}"
									maxlength="120"
									class="flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none"
									style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
								/>
								{#if options.length > 2}
									<button
										type="button"
										aria-label="Remove option {idx + 1}"
										onclick={() => removeOption(idx)}
										class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-red-500 hover:bg-red-50"
									>
										<Icon icon="mdi:minus-circle-outline" width="18" />
									</button>
								{/if}
							</div>
						{/each}
					</div>
					{#if options.length < 20}
						<button
							type="button"
							onclick={addOption}
							class="mt-2 inline-flex min-h-[36px] items-center gap-1 text-xs font-medium"
							style="color: {themeColor.button};"
						>
							<Icon icon="mdi:plus" width="15" /> Add option
						</button>
					{/if}
				</div>

				<div>
					<label for="poll-duration" class="mb-1 block text-xs font-medium" style="color: {themeColor.lightText};">
						Duration
					</label>
					<select
						id="poll-duration"
						bind:value={durationHours}
						class="w-full rounded-xl border px-3 py-2 text-sm outline-none"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<option value={24}>24 hours</option>
						<option value={72}>3 days</option>
						<option value={168}>7 days</option>
						<option value={0}>No expiry</option>
					</select>
				</div>

				{#if error}
					<p class="text-xs text-red-500">{error}</p>
				{/if}
			</div>

			<div class="mt-5 flex justify-end gap-2">
				<button
					type="button"
					class="min-h-[40px] rounded-xl px-4 py-2 text-sm"
					style="color: {themeColor.lightText};"
					disabled={busy}
					onclick={() => onClose?.()}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-medium disabled:opacity-50"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					disabled={busy}
					onclick={handleSubmit}
				>
					{#if busy}
						<Icon icon="mdi:loading" class="animate-spin" width="16" />
					{/if}
					Publish Poll
				</button>
			</div>
		</div>
	</div>
{/if}
