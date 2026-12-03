<script lang="ts">
	import { isAuthenticated } from '$lib/stores/auth.store';
	import {
		dismissActiveNps,
		npsState,
		submitActiveNps
	} from '$lib/stores/nps.store';
	import { fly, fade } from 'svelte/transition';

	let selectedScore: number | null = null;
	let hoveredScore: number | null = null;
	let selectedTags: string[] = [];
	let comment = '';
	let followUpRequested = false;

	const DETRACTOR_TAGS = [
		'Bugs & Reliability',
		'Hard to Use',
		'Pricing & Fees',
		'Missing Features',
		'Payments & Payouts',
		'Customer Support'
	];

	const PASSIVE_TAGS = [
		'More Features',
		'Faster Performance',
		'Better Mobile Experience',
		'Lower Fees',
		'Better Analytics',
		'Easier Setup'
	];

	const PROMOTER_TAGS = [
		'Easy Event Setup',
		'Smooth Ticketing',
		'Community Features',
		'Clean Design',
		'Fast Payouts',
		'Great Support'
	];

	// Reset local form inputs whenever a fresh prompt opens on step 1
	$: if (!$npsState.visible) {
		selectedScore = null;
		hoveredScore = null;
		selectedTags = [];
		comment = '';
		followUpRequested = false;
	}

	$: segment =
		selectedScore === null
			? null
			: selectedScore >= 9
				? 'PROMOTER'
				: selectedScore >= 7
					? 'PASSIVE'
					: 'DETRACTOR';

	$: availableTags =
		segment === 'PROMOTER'
			? PROMOTER_TAGS
			: segment === 'PASSIVE'
				? PASSIVE_TAGS
				: DETRACTOR_TAGS;

	$: followUpQuestion =
		segment === 'PROMOTER'
			? 'Awesome to hear! What do you love most about Rondwell?'
			: segment === 'PASSIVE'
				? 'Thanks! What would make Rondwell a 10 for you?'
				: 'We appreciate your honesty. What frustrated you or needs improvement?';

	function pickScore(score: number) {
		selectedScore = score;
		selectedTags = [];
		followUpRequested = score <= 6;
		npsState.update((s) => ({ ...s, step: 2, error: '' }));
	}

	function backToScores() {
		npsState.update((s) => ({ ...s, step: 1, error: '' }));
	}

	function toggleTag(tag: string) {
		if (selectedTags.includes(tag)) {
			selectedTags = selectedTags.filter((t) => t !== tag);
		} else if (selectedTags.length < 6) {
			selectedTags = [...selectedTags, tag];
		}
	}

	async function handleSubmit() {
		if (selectedScore === null) return;
		await submitActiveNps({
			score: selectedScore,
			tags: selectedTags,
			comment,
			followUpRequested
		});
	}

	function scoreToneClass(score: number, active: boolean): string {
		if (score <= 6) {
			return active
				? 'border-rose-500 bg-rose-500 text-white shadow-sm'
				: 'border-gray-200 bg-white text-gray-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700';
		}
		if (score <= 8) {
			return active
				? 'border-amber-500 bg-amber-500 text-white shadow-sm'
				: 'border-gray-200 bg-white text-gray-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700';
		}
		return active
			? 'border-emerald-500 bg-emerald-600 text-white shadow-sm'
			: 'border-gray-200 bg-white text-gray-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700';
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && $npsState.visible && $npsState.step !== 3) {
			void dismissActiveNps('dismiss');
		}
	}
</script>

<svelte:window on:keydown={handleKeydown} />

{#if $npsState.visible && $npsState.survey && $isAuthenticated}
	<div
		role="dialog"
		tabindex="-1"
		aria-label="Rondwell Feedback Survey"
		transition:fly={{ y: 24, duration: 240 }}
		class="fixed inset-x-3 bottom-[84px] z-[85] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[408px] sm:max-w-[calc(100vw-2rem)]"
	>
		<div
			class="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_20px_50px_-12px_rgba(17,24,39,0.22),0_0_0_1px_rgba(81,59,226,0.06)]"
		>
			<!-- Rondwell gradient accent bar -->
			<div
				class="h-1 w-full"
				style="background: linear-gradient(90deg, #DB3EC6 0%, #8B3AD4 50%, #513BE2 100%);"
			></div>

			<!-- Mobile pull indicator -->
			<div class="flex justify-center pt-2 sm:hidden">
				<div class="h-1 w-10 rounded-full bg-gray-200"></div>
			</div>

			<div class="p-4 sm:p-5">
				{#if $npsState.step === 1}
					<!-- STEP 1: 0-10 Score -->
					<div class="flex items-start justify-between gap-3">
						<div>
							<span
								class="inline-flex items-center gap-1.5 rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#513BE2]"
							>
								<span class="h-1.5 w-1.5 rounded-full bg-[#DB3EC6]"></span>
								Quick feedback
							</span>
							<h3 class="mt-2 text-sm leading-snug font-semibold text-gray-900 sm:text-[15px]">
								{$npsState.survey.question}
							</h3>
						</div>
						<button
							type="button"
							on:click={() => dismissActiveNps('dismiss')}
							aria-label="Close survey"
							class="-mt-0.5 -mr-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
						>
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
								<path
									d="M12 4L4 12M4 4l8 8"
									stroke="currentColor"
									stroke-width="1.6"
									stroke-linecap="round"
								/>
							</svg>
						</button>
					</div>

					<!-- Responsive 0-10 Number Scale: 6 cols on small mobile (2 clean rows), 11 cols on desktop -->
					<div class="mt-4">
						<div class="grid grid-cols-6 gap-1.5 sm:grid-cols-11 sm:gap-1">
							{#each Array.from({ length: 11 }, (_, i) => i) as score}
								<button
									type="button"
									on:click={() => pickScore(score)}
									on:mouseenter={() => (hoveredScore = score)}
									on:mouseleave={() => (hoveredScore = null)}
									aria-label="Rate {score} out of 10"
									class="flex h-10 items-center justify-center rounded-lg border text-xs font-semibold transition-all active:scale-95 sm:h-9 {scoreToneClass(
										score,
										selectedScore === score || hoveredScore === score
									)}"
								>
									{score}
								</button>
							{/each}
						</div>
						<div class="mt-2 flex items-center justify-between text-[11px] text-gray-400">
							<span>0 · Not at all likely</span>
							<span>10 · Extremely likely</span>
						</div>
					</div>

					<div class="mt-4 flex items-center justify-between border-t border-gray-100 pt-3">
						<button
							type="button"
							on:click={() => dismissActiveNps('opt_out')}
							class="text-[11px] text-gray-400 transition hover:text-gray-600"
						>
							Don't ask again
						</button>
						<button
							type="button"
							on:click={() => dismissActiveNps('dismiss')}
							class="text-xs font-medium text-gray-500 transition hover:text-gray-800"
						>
							Ask me later
						</button>
					</div>
				{:else if $npsState.step === 2}
					<!-- STEP 2: Contextual Drivers & Verbatim -->
					<div in:fade={{ duration: 150 }}>
						<div class="flex items-start justify-between gap-2">
							<div class="flex flex-wrap items-center gap-2">
								<span
									class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold
										{segment === 'PROMOTER'
										? 'bg-emerald-50 text-emerald-700'
										: segment === 'PASSIVE'
											? 'bg-amber-50 text-amber-700'
											: 'bg-rose-50 text-rose-700'}"
								>
									{selectedScore} / 10 · {segment === 'PROMOTER'
										? 'Promoter'
										: segment === 'PASSIVE'
											? 'Passive'
											: 'Detractor'}
								</span>
								<button
									type="button"
									on:click={backToScores}
									class="text-xs font-medium text-[#513BE2] hover:underline"
								>
									Change
								</button>
							</div>
							<button
								type="button"
								on:click={() => dismissActiveNps('dismiss')}
								aria-label="Close survey"
								class="-mt-0.5 -mr-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
							>
								<svg width="16" height="16" viewBox="0 0 16 16" fill="none">
									<path
										d="M12 4L4 12M4 4l8 8"
										stroke="currentColor"
										stroke-width="1.6"
										stroke-linecap="round"
									/>
								</svg>
							</button>
						</div>

						<h3 class="mt-2.5 text-sm leading-snug font-semibold text-gray-900">
							{followUpQuestion}
						</h3>

						<!-- Driver Tag Pills -->
						<div class="mt-3 flex flex-wrap gap-1.5">
							{#each availableTags as tag}
								{@const active = selectedTags.includes(tag)}
								<button
									type="button"
									on:click={() => toggleTag(tag)}
									class="rounded-full border px-2.5 py-1 text-xs font-medium transition
										{active
										? 'border-[#513BE2] bg-[#513BE2]/10 text-[#513BE2]'
										: 'border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:bg-gray-100'}"
								>
									{tag}
								</button>
							{/each}
						</div>

						<!-- Comment Box -->
						<div class="mt-3">
							<textarea
								bind:value={comment}
								rows="3"
								maxlength="2000"
								placeholder="Share a quick note (optional)..."
								class="w-full resize-none rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2 text-xs text-gray-800 placeholder-gray-400 transition focus:border-[#513BE2] focus:bg-white focus:outline-none sm:text-sm"
							></textarea>
						</div>

						{#if segment !== 'PROMOTER'}
							<label class="mt-2 flex cursor-pointer items-center gap-2 text-xs text-gray-600">
								<input
									type="checkbox"
									bind:checked={followUpRequested}
									class="h-3.5 w-3.5 rounded border-gray-300 text-[#513BE2] focus:ring-[#513BE2]"
								/>
								<span>Have the Rondwell team follow up with me</span>
							</label>
						{/if}

						{#if $npsState.error}
							<p class="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-600">
								{$npsState.error}
							</p>
						{/if}

						<div class="mt-3.5 flex items-center justify-between gap-2">
							<button
								type="button"
								on:click={() => dismissActiveNps('opt_out')}
								class="text-[11px] text-gray-400 hover:text-gray-600"
							>
								Don't ask again
							</button>
							<div class="flex items-center gap-2">
								<button
									type="button"
									on:click={() => dismissActiveNps('dismiss')}
									class="rounded-xl px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100"
								>
									Skip
								</button>
								<button
									type="button"
									disabled={$npsState.submitting}
									on:click={handleSubmit}
									class="rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-gray-800 disabled:opacity-50"
								>
									{$npsState.submitting ? 'Sending…' : 'Submit Feedback'}
								</button>
							</div>
						</div>
					</div>
				{:else}
					<!-- STEP 3: Thank You -->
					<div in:fade={{ duration: 150 }} class="py-3 text-center">
						<div
							class="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"
						>
							<svg width="22" height="22" viewBox="0 0 24 24" fill="none">
								<path
									d="M20 6L9 17l-5-5"
									stroke="currentColor"
									stroke-width="2.2"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
						</div>
						<h3 class="mt-2.5 text-sm font-semibold text-gray-900">
							Thank you for your feedback!
						</h3>
						<p class="mt-1 text-xs text-gray-500">
							Your response helps us build a better Rondwell. We won't ask again for a while.
						</p>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
