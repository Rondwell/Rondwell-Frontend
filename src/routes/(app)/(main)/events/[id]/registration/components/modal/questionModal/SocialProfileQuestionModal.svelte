<!-- src/lib/components/SocialProfileQuestionModal.svelte -->
<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { clickOutside } from '$lib/utils/constant';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';
	import { writable } from 'svelte/store';

	const dispatch = createEventDispatcher();

	// Mounted twice (add flow + edit flow), so element ids carry an instance suffix.
	const uid = `social-question-${++instanceCount}`;

	type QuestionData = {
		id: number | null;
		type: string;
		platform: string;
		question: string;
		isRequired: boolean;
		helpText: string;
		ticketIds: string[];
		ticketOptions: string[];
	};

	export let open = false;
	export let isEditing = false;
	export let ticketOptions: string[] = [];
	export let questionData: QuestionData = {
		id: null,
		type: 'social',
		platform: 'instagram',
		question: '',
		isRequired: false,
		helpText: "We'll automatically get this information from their profile if available",
		ticketIds: [],
		ticketOptions: []
	};

	$: questionData.ticketOptions = ticketOptions;

	// Reset form when modal opens
	$: if (open && !isEditing) {
		questionData = {
			id: null,
			type: 'social',
			platform: 'instagram',
			question: '',
			isRequired: false,
			helpText: "We'll automatically get this information from their profile if available",
			ticketIds: [],
			ticketOptions
		};
	}

	let showPlatformDropdown = false;

	// Available social platforms
	const socialPlatforms = ['Instagram', 'LinkedIn', 'X (Twitter)', 'Youtube', 'Facebook', 'TikTok'];

	function selectPlatform(platform: string) {
		questionData.platform = platform;
		updateQuestionText(platform);
	}

	// For edit mode, we need to track original data for comparison
	let originalData = {};

	function closeModal() {
		open = false;
		dispatch('close');
	}

	function toggleRequired() {
		questionData.isRequired = !questionData.isRequired;
	}

	function updatePlatform(e: any) {
		questionData.platform = e.target.value;
		// Update question text based on selected platform
		updateQuestionText(questionData.platform);
	}

	function updateQuestion(e: any) {
		questionData.question = e.target.value;
	}

	let buttonOpen = false;

	let addingQuestion = false;

	async function saveQuestion() {
		addingQuestion = true;
		await new Promise((r) => setTimeout(r, 600));
		if (isEditing) {
			dispatch('save', questionData);
		} else {
			dispatch('add', questionData);
		}
		addingQuestion = false;
		closeModal();
	}

	// Update question text based on selected platform
	function updateQuestionText(platform: string) {
		const platformLabel = platform;
		if (
			!questionData.question ||
			questionData.question.includes('username') ||
			questionData.question.includes('link')
		) {
			questionData.question = `What is your ${platformLabel} username?`;
		}
	}

	function deleteQuestion() {
		dispatch('delete', questionData.id);
		closeModal();
	}

	function toggleTicket(opt: any) {
		if (questionData.ticketIds.includes(opt)) {
			questionData.ticketIds = questionData.ticketIds.filter((t) => t !== opt);
		} else {
			questionData.ticketIds = [...questionData.ticketIds, opt];
		}
	}

	function handleReturn() {
		open = false;
		dispatch('return');
	}

	/** Escape folds an open list first; use:modal ignores the handled event. */
	function handleDialogKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || (!buttonOpen && !showPlatformDropdown)) return;
		e.preventDefault();
		buttonOpen = false;
		showPlatformDropdown = false;
	}
</script>

{#if open}
	<div
		use:modal={{ onClose: closeModal, closeOnEscape: !addingQuestion, disabled: addingQuestion }}
		on:keydown={handleDialogKeydown}
		class="fixed inset-0 z-50 flex items-center justify-center px-3 bg-black/50 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-labelledby="{uid}-title"
		tabindex="-1"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={addingQuestion}
			on:click={closeModal}
		></button>
		<div
			class="custom-scrollbar relative z-10 h-full max-h-120 w-full max-w-md overflow-y-auto rounded-lg bg-white p-4 shadow-xl"
		>
			<!-- Header -->
			<div class="mb-2 flex items-start justify-between">
				<button
					type="button"
					on:click={handleReturn}
					disabled={addingQuestion}
					aria-label="Back"
					class="relative flex h-[29px] w-[29px] items-center justify-center rounded-full bg-[#EBECED] text-[#616265] after:absolute after:-inset-2"
				>
					<img src="/arrow-right.svg" alt="" />
				</button>

				<h2 id="{uid}-title" class="text-xl font-bold">{isEditing ? 'Edit Question' : 'Add Question'}</h2>

				<button
					type="button"
					on:click={closeModal}
					disabled={addingQuestion}
					aria-label="Close"
					class="relative flex h-[29px] w-[29px] items-center justify-center rounded-full bg-[#EBECED] text-[#616265] after:absolute after:-inset-2"
				>
					<Icon icon="mdi:close" class="text-xl" />
				</button>
			</div>

			<!-- Content -->
			<div class="space-y-6">
				<div class="flex items-center space-x-3">
					<div
						class="flex h-[29px] w-[29px] items-center justify-center rounded-sm bg-[#F0F0F0] text-[#616265]"
					>
						<img src="/user-octagon.svg" alt="" />
					</div>
					<div>
						<h3 class="font-medium">Social Profile</h3>
						<p class="text-sm text-gray-600">Ask for a social network username or link</p>
					</div>
				</div>

				<div class="space-y-4">
					<div>
						<span id="{uid}-platform-label" class="mb-1 block text-sm font-medium text-[#696B6D]"
							>Platform</span
						>
						<div use:clickOutside={() => (showPlatformDropdown = false)} class="relative w-full">
							<button
								type="button"
								aria-labelledby="{uid}-platform-label {uid}-platform-value"
								aria-expanded={showPlatformDropdown}
								aria-controls="{uid}-platforms"
								class="mb-2 flex w-full cursor-pointer items-center justify-between rounded-lg border border-[#ECEDED] bg-[#FDFDFD] p-3 text-sm font-medium text-[#B3B5B7]"
								on:click={() => (showPlatformDropdown = !showPlatformDropdown)}
							>
								<span id="{uid}-platform-value" class="">
									{questionData.platform}
								</span>
								<img src="/arrow-left.svg" alt="" class="rotate-90 transform" />
							</button>

							{#if showPlatformDropdown}
								<div
									id="{uid}-platforms"
									class="absolute left-0 z-10 w-full rounded-lg border border-gray-200 bg-white p-2 shadow-lg"
								>
									<div class="flex flex-col">
										{#each socialPlatforms as platform}
											<button
												type="button"
												aria-pressed={questionData.platform === platform}
												on:click={() => selectPlatform(platform)}
												class="flex w-full items-center justify-between rounded-sm p-2
											{questionData.platform === platform ? 'bg-[#F0F0F0]' : ''}"
											>
												<p>{platform}</p>

												{#if questionData.platform === platform}
													<Icon icon="mdi:check" class="inline h-4 w-4 text-black" />
												{/if}
											</button>
										{/each}
									</div>
								</div>
							{/if}
						</div>
					</div>

					<div>
						<label for="{uid}-question" class="mb-1 block text-sm font-medium text-[#696B6D]"
							>Question</label
						>
						<input
							id="{uid}-question"
							type="text"
							bind:value={questionData.question}
							on:input={updateQuestion}
							class="w-full rounded-sm border border-gray-300 px-3 py-2 focus:ring-0"
						/>
						<div class="mt-2 text-xs text-gray-400">{questionData.helpText}</div>
					</div>
				</div>

				<div class="inline-flex cursor-pointer items-center">
					<button
						type="button"
						role="switch"
						aria-checked={questionData.isRequired}
						aria-label="Required"
						class="relative h-6 w-10 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5"
						class:bg-gray-300={!questionData.isRequired}
						class:bg-gray-800={questionData.isRequired}
						on:click={toggleRequired}
					>
						<span
							class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
							class:translate-x-4={questionData.isRequired}
						></span>
					</button>
					<span class="ml-3 text-sm font-medium text-gray-700">Required</span>
				</div>

				<div use:clickOutside={() => (buttonOpen = false)} class="relative w-full">
					<button
						type="button"
						aria-expanded={buttonOpen}
						aria-controls="{uid}-tickets"
						class="mb-2 flex w-full cursor-pointer items-center justify-between rounded-lg border border-[#ECEDED] bg-[#FDFDFD] p-3 text-sm font-medium text-[#B3B5B7]"
						on:click={() => (buttonOpen = !buttonOpen)}
					>
						<span class="flex items-center gap-1">
							Choose Ticket
							<img src="/information.svg" alt="" />
						</span>
						<img src="/arrow-left.svg" alt="" class="rotate-90 transform" />
					</button>

					{#if buttonOpen}
						<div
							id="{uid}-tickets"
							class="absolute left-0 z-10 w-full rounded-lg border border-gray-200 bg-white p-2 shadow-lg"
						>
							<div class="flex flex-col gap-2">
								{#each questionData.ticketOptions as option, i}
									<button
										type="button"
										aria-pressed={questionData.ticketIds.includes(option)}
										on:click={() => toggleTicket(option)}
										class="flex w-full items-center justify-between rounded-sm p-2
				{questionData.ticketIds.includes(option) ? 'bg-[#F0F0F0]' : ''}"
									>
										<div
											class="max-w-60 flex-1 truncate rounded-2xl px-2 py-1 text-xs font-medium"
											class:bg-[#F4E1D5]={i === 0}
											class:text-[#D79813]={i === 0}
											class:bg-[#E3F4E1]={i === 1}
											class:text-[#3CBD2C]={i === 1}
											class:bg-[#E9DAE4]={i === 2}
											class:text-[#94748D]={i === 2}
											class:bg-[#E2E8FC]={i === 3}
											class:text-[#146AEB]={i === 3}
										>
											{option}
										</div>

										{#if questionData.ticketIds.includes(option)}
											<Icon icon="mdi:check" class="inline h-4 w-4 text-black" />
										{/if}
									</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>

				<!-- Action Buttons -->
				<div class="flex items-center justify-between">
					{#if isEditing}
						<div class="flex items-center space-x-2">
							<button
								type="button"
								on:click={deleteQuestion}
								class="flex items-center space-x-1 rounded-md bg-gray-200 px-3 py-2 text-gray-700 transition-colors hover:bg-gray-300"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									class="h-5 w-5"
									fill="none"
									viewBox="0 0 24 24"
									stroke="currentColor"
									aria-hidden="true"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M19 7l-.867 12.142A1 1 0 0117.133 21H6.867A1 1 0 016 19.95L5.133 7.808A1 1 0 016 7h12a1 1 0 011 1z"
									/>
								</svg>
								<span>Delete</span>
							</button>
						</div>
					{/if}

					<div class="flex-1"></div>

					<button
						type="button"
						on:click={saveQuestion}
						disabled={addingQuestion}
						class="w-full rounded-md bg-black px-4 py-3 font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-60"
					>
						{#if addingQuestion}
							<span class="flex items-center justify-center gap-2">
								<Icon icon="mdi:loading" class="h-5 w-5 animate-spin" />
								Adding...
							</span>
						{:else}
							{isEditing ? 'Save Changes' : 'Add Question'}
						{/if}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
