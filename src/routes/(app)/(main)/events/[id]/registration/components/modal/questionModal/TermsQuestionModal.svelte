<!-- src/lib/components/TermsQuestionModal.svelte -->
<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { clickOutside } from '$lib/utils/constant';
	import Icon from '@iconify/svelte';
	import PlaceholderExtension from '@tiptap/extension-placeholder';
	import StarterKit from '@tiptap/starter-kit';
	import { createEventDispatcher, onDestroy } from 'svelte';
	import { createEditor, Editor, EditorContent } from 'svelte-tiptap';
	import type { Readable } from 'svelte/store';

	const dispatch = createEventDispatcher();

	// Mounted twice (add flow + edit flow), so element ids carry an instance suffix.
	const uid = `terms-question-${++instanceCount}`;

	type QuestionData = {
		contentType: string;
		termsContent: string;
		termsLink: string;
		collectSignature: boolean;
		helpText: string;
		ticketIds: string[];
		ticketOptions: string[];
	};

	export let open = false;
	export let isEditing = false;
	export let questionData: QuestionData = {
		contentType: 'text',
		termsContent: '',
		termsLink: '',
		collectSignature: false,
		helpText: 'Guests will type their signature to agree',
		ticketIds: [],
		ticketOptions: []
	};

	// TipTap editor for terms content
	let termsEditor: Readable<Editor>;
	let editorInitialized = false;

	function initEditor(content: string = '') {
		if (termsEditor && $termsEditor) $termsEditor.destroy();
		termsEditor = createEditor({
			extensions: [
				StarterKit,
				PlaceholderExtension.configure({
					placeholder: 'Enter your terms and conditions...'
				})
			],
			content,
			onUpdate: ({ editor }) => {
				questionData.termsContent = editor.getHTML();
			}
		});
		editorInitialized = true;
	}

	$: if (open && questionData.contentType === 'text' && !editorInitialized) {
		initEditor(questionData.termsContent || '');
	}

	// Reset when modal closes so it re-inits next time
	$: if (!open) {
		editorInitialized = false;
	}

	onDestroy(() => {
		if (termsEditor && $termsEditor) $termsEditor.destroy();
	});

	function closeModal() {
		open = false;
		dispatch('close');
	}

	let addingQuestion = false;

	async function addQuestion() {
		addingQuestion = true;
		// Get latest content from editor
		if (termsEditor && $termsEditor && questionData.contentType === 'text') {
			questionData.termsContent = $termsEditor.getHTML();
		}
		await new Promise((r) => setTimeout(r, 600));
		const payload = { ...questionData, type: 'terms', question: 'Terms and Conditions', fieldName: 'Terms and Conditions' };
		if (isEditing) {
			dispatch('save', payload);
		} else {
			dispatch('add', payload);
		}
		addingQuestion = false;
		closeModal();
	}

	function updateContentType(type: string) {
		questionData.contentType = type;
		if (type === 'text') {
			editorInitialized = false; // will trigger re-init
		}
	}

	function toggleSignature() {
		questionData.collectSignature = !questionData.collectSignature;
	}

	let buttonOpen = false;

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

	/** Escape folds an open ticket list first; use:modal ignores the handled event. */
	function handleDialogKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && buttonOpen) {
			e.preventDefault();
			buttonOpen = false;
		}
	}
</script>

{#if open}
	<div
		use:modal={{ onClose: closeModal, closeOnEscape: !addingQuestion, disabled: addingQuestion }}
		on:keydown={handleDialogKeydown}
		class="fixed inset-0 px-3 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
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
			class="custom-scrollbar relative z-10 h-full max-h-127 w-full max-w-md overflow-y-auto rounded-lg bg-white p-4 shadow-xl"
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
						<img src="/terms-icon.svg" alt="" />
					</div>
					<div>
						<h3 class="font-medium">Terms</h3>
						<p class="text-sm text-gray-600">Collect consent to terms and conditions</p>
					</div>
				</div>

				<div>
					<span id="{uid}-content-type" class="mb-2 block text-sm font-medium text-gray-700"
						>Content Type</span
					>
					<div
						role="group"
						aria-labelledby="{uid}-content-type"
						class="flex h-[50px] w-full items-center rounded bg-[#F0F0F0] p-1 text-[#98A1A4]"
					>
						<button
							type="button"
							aria-pressed={questionData.contentType === 'text'}
							class={`flex h-full w-full cursor-pointer items-center justify-center gap-1 rounded px-3 py-1 text-sm ${
								questionData.contentType === 'text' ? 'bg-white text-black shadow-md' : ''
							}`}
							on:click={() => updateContentType('text')}
						>
							<svg
								width="15"
								height="14"
								viewBox="0 0 15 14"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
								aria-hidden="true"
							>
								<rect width="15.0004" height="2.25006" rx="1.12503" fill="currentColor" />
								<rect y="5.25" width="10.5003" height="2.25006" rx="1.12503" fill="currentColor" />
								<rect y="11.25" width="6.00015" height="2.25006" rx="1.12503" fill="currentColor" />
							</svg>

							Text
						</button>
						<button
							type="button"
							aria-pressed={questionData.contentType === 'link'}
							class={`flex h-full w-full cursor-pointer items-center justify-center gap-1 rounded px-3 py-1 text-sm ${
								questionData.contentType === 'link' ? 'bg-white text-black shadow-md' : ''
							}`}
							on:click={() => updateContentType('link')}
						>
							<img src="/link-2.svg" alt="" />
							Link
						</button>
					</div>
				</div>

				{#if questionData.contentType === 'text'}
					<div>
						<span id="{uid}-terms-content" class="mb-1 block text-sm font-medium text-[#696B6D]"
							>Terms Content</span
						>
						<div
							role="group"
							aria-labelledby="{uid}-terms-content"
							class="overflow-hidden rounded-md border border-gray-200"
						>
							<!-- Toolbar -->
							<div class="flex flex-wrap items-center gap-0.5 border-b border-gray-100 bg-[#F8F9FA] px-2 py-1">
								{#if termsEditor && $termsEditor}
									<button type="button" title="Bold"
										on:click={() => $termsEditor.chain().focus().toggleBold().run()}
										class="rounded px-2 py-1 text-sm font-bold hover:bg-gray-200 {$termsEditor.isActive('bold') ? 'bg-gray-800 text-white' : 'text-gray-700'}">B</button>
									<button type="button" title="Italic"
										on:click={() => $termsEditor.chain().focus().toggleItalic().run()}
										class="rounded px-2 py-1 text-sm italic hover:bg-gray-200 {$termsEditor.isActive('italic') ? 'bg-gray-800 text-white' : 'text-gray-700'}">I</button>
									<div class="mx-1 h-4 w-px bg-gray-300"></div>
									<button type="button" title="Bullet list" aria-label="Bullet list"
										on:click={() => $termsEditor.chain().focus().toggleBulletList().run()}
										class="rounded px-2 py-1 text-xs hover:bg-gray-200 {$termsEditor.isActive('bulletList') ? 'bg-gray-800 text-white' : 'text-gray-700'}">
										<Icon icon="mdi:format-list-bulleted" class="text-base" />
									</button>
									<button type="button" title="Ordered list" aria-label="Ordered list"
										on:click={() => $termsEditor.chain().focus().toggleOrderedList().run()}
										class="rounded px-2 py-1 text-xs hover:bg-gray-200 {$termsEditor.isActive('orderedList') ? 'bg-gray-800 text-white' : 'text-gray-700'}">
										<Icon icon="mdi:format-list-numbered" class="text-base" />
									</button>
									<div class="mx-1 h-4 w-px bg-gray-300"></div>
									<button type="button" title="Heading" aria-label="Heading"
										on:click={() => $termsEditor.chain().focus().toggleHeading({ level: 3 }).run()}
										class="rounded px-2 py-1 text-xs hover:bg-gray-200 {$termsEditor.isActive('heading', { level: 3 }) ? 'bg-gray-800 text-white' : 'text-gray-700'}">
										<Icon icon="mdi:format-header-3" class="text-base" />
									</button>
									<button type="button" title="Undo" aria-label="Undo"
										on:click={() => $termsEditor.chain().focus().undo().run()}
										class="rounded px-2 py-1 text-sm text-gray-700 hover:bg-gray-200">↩</button>
									<button type="button" title="Redo" aria-label="Redo"
										on:click={() => $termsEditor.chain().focus().redo().run()}
										class="rounded px-2 py-1 text-sm text-gray-700 hover:bg-gray-200">↪</button>
								{/if}
							</div>
							<!-- Editor area -->
							<div class="min-h-[120px] max-h-[200px] overflow-y-auto p-3 text-sm text-gray-800">
								<EditorContent editor={$termsEditor} />
							</div>
						</div>
					</div>
				{:else}
					<div>
						<label for="{uid}-terms-link" class="mb-1 block text-sm font-medium text-[#696B6D]"
							>Terms Link</label
						>
						<input
							id="{uid}-terms-link"
							type="url"
							bind:value={questionData.termsLink}
							placeholder="https://example.com/terms"
							class="w-full rounded-sm border border-gray-300 p-3 focus:ring-0 focus:outline-none"
						/>
					</div>
				{/if}

				<div class="">
					<div class="flex items-center justify-between space-x-2">
						<span class="text-sm font-medium text-gray-700">Collect Signature</span>
						<button
							type="button"
							role="switch"
							aria-checked={questionData.collectSignature}
							aria-label="Collect signature"
							class="relative h-6 w-10 rounded-full transition-colors duration-300 after:absolute after:-inset-2.5"
							class:bg-gray-300={!questionData.collectSignature}
							class:bg-gray-800={questionData.collectSignature}
							on:click={toggleSignature}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
								class:translate-x-4={questionData.collectSignature}
							></span>
						</button>
					</div>
					<div class="text-sm text-gray-600">{questionData.helpText}</div>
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

				<button
					type="button"
					on:click={addQuestion}
					disabled={addingQuestion}
					class="w-full rounded-md bg-black px-4 py-3 font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-60"
				>
					{#if addingQuestion}
						<span class="flex items-center justify-center gap-2">
							<Icon icon="mdi:loading" class="h-5 w-5 animate-spin" />
							{isEditing ? 'Saving...' : 'Adding...'}
						</span>
					{:else}
						{isEditing ? 'Save Changes' : 'Add Question'}
					{/if}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	:global(.ProseMirror) {
		outline: none;
		min-height: 100px;
		font-weight: 300;
		color: #4b5563;
	}
	:global(.ProseMirror p) {
		margin: 0 0 0.5em;
		font-weight: 300;
	}
	:global(.ProseMirror p.is-editor-empty:first-child::before) {
		color: #adb5bd;
		content: attr(data-placeholder);
		float: left;
		height: 0;
		pointer-events: none;
	}
	:global(.ProseMirror strong) {
		font-weight: 600;
	}
	:global(.ProseMirror h3) {
		font-size: 1.05rem;
		font-weight: 700;
		margin: 0.75em 0 0.375em;
		color: #1f2937;
	}
	:global(.ProseMirror ul) {
		list-style: disc;
		padding-left: 1.25rem;
		font-weight: 300;
	}
	:global(.ProseMirror ol) {
		list-style: decimal;
		padding-left: 1.25rem;
		font-weight: 300;
	}
	:global(.ProseMirror li) {
		margin-bottom: 0.2em;
	}
	:global(.ProseMirror a) {
		color: #6d28d9;
		text-decoration: underline;
	}
</style>
