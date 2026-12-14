<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import Icon from '@iconify/svelte';
	import CustomSelect, { type SelectOption } from '../CustomSelect.svelte';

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

	const durationOptions: SelectOption[] = [
		{ value: 24, label: '24 hours', icon: 'mdi:clock-outline', description: 'Quick 1-day pulse poll' },
		{ value: 72, label: '3 days', icon: 'mdi:calendar-clock', description: 'Recommended community window' },
		{ value: 168, label: '7 days', icon: 'mdi:calendar-week', description: 'Full-week voting window' },
		{ value: 0, label: 'No expiry', icon: 'mdi:infinity', description: 'Open until closed manually' }
	];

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

	function close() {
		if (busy) return;
		onClose?.();
	}
</script>

{#if open}
	<!-- An open duration menu claims Escape first (GlassPopover stops it), so
	     one press closes the menu, not the composer. -->
	<div
		use:portal
		use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy, initialFocus: '#poll-question' }}
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="poll-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close"
			disabled={busy}
			onclick={close}
		></button>
		<div
			class="relative z-10 flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] shadow-2xl sm:rounded-[26px]"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="flex items-center justify-between border-b px-5 py-4" style="border-color: {themeColor.toggle};">
				<h2 id="poll-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
					Create Poll
				</h2>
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

			<div class="flex-1 space-y-4 overflow-y-auto p-5">
				<div>
					<label for="poll-question" class="mb-1.5 block text-xs font-medium" style="color: {themeColor.lightText};">
						Question
					</label>
					<input
						id="poll-question"
						bind:value={question}
						maxlength="200"
						placeholder="Ask the community…"
						class="min-h-[42px] w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none"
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
									aria-label="Option {idx + 1}"
									maxlength="120"
									class="min-h-[42px] min-w-0 flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none"
									style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
								/>
								{#if options.length > 2}
									<button
										type="button"
										aria-label="Remove option {idx + 1}"
										onclick={() => removeOption(idx)}
										class="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-red-500 hover:bg-red-50"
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
							class="mt-2 inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold"
							style="color: {themeColor.button};"
						>
							<Icon icon="mdi:plus" width="15" /> Add option
						</button>
					{/if}
				</div>

				<div>
					<label for="poll-duration" class="mb-1.5 block text-xs font-medium" style="color: {themeColor.lightText};">
						Duration
					</label>
					<CustomSelect
						id="poll-duration"
						bind:value={durationHours}
						options={durationOptions}
						ariaLabel="Poll duration"
						minWidth={220}
					/>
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
					class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-50"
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
