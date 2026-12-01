<script lang="ts">
	import {
		deleteCommunityImage,
		uploadCommunityAttachment,
		uploadCommunityImage,
		type CommunityAttachment,
		type CommunityPostType
	} from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import Icon from '@iconify/svelte';
	import Image from '@tiptap/extension-image';
	import Link from '@tiptap/extension-link';
	import PlaceholderExtension from '@tiptap/extension-placeholder';
	import StarterKit from '@tiptap/starter-kit';
	import { onDestroy, onMount, tick } from 'svelte';
	import { createEditor, Editor, EditorContent } from 'svelte-tiptap';
	import { SvelteSet } from 'svelte/reactivity';
	import type { Readable } from 'svelte/store';

	interface Props {
		open?: boolean;
		roomName?: string;
		allowFileSharing?: boolean;
		showCommunityOptions?: boolean;
		defaultPostType?: CommunityPostType;
		themeColor?: Color;
		submitting?: boolean;
		onSubmit?: (payload: {
			title: string;
			content?: string;
			mediaUrl?: string;
			attachments?: CommunityAttachment[];
			postType?: CommunityPostType;
			hashtags?: string[];
		}) => void | Promise<void>;
		onClose?: () => void;
	}

	let {
		open = false,
		roomName = '',
		allowFileSharing = false,
		showCommunityOptions = false,
		defaultPostType = 'DISCUSSION',
		themeColor = DEFAULT_THEME,
		submitting = false,
		onSubmit,
		onClose
	}: Props = $props();

	let title = $state('');
	let content = $state('');
	let coverUrl = $state('');
	let attachments = $state<CommunityAttachment[]>([]);
	let postType = $state<CommunityPostType>('DISCUSSION');
	let hashtagInput = $state('');
	let hashtags = $state<string[]>([]);
	let coverUploading = $state(false);
	let inlineUploading = $state(false);
	let fileUploading = $state(false);
	let error = $state('');

	let draftImages = new SvelteSet<string>();
	let coverInput = $state<HTMLInputElement | undefined>(undefined);
	let inlineInput = $state<HTMLInputElement | undefined>(undefined);
	let attachmentInput = $state<HTMLInputElement | undefined>(undefined);
	let showLinkInput = $state(false);
	let linkUrl = $state('');
	let editor = $state<Readable<Editor> | undefined>(undefined);
	let prevOpen = false;

	function trackDraft(url: string) {
		if (url) draftImages.add(url);
	}

	function discardDraft(url: string) {
		if (!url) return;
		draftImages.delete(url);
		deleteCommunityImage(url);
	}

	function discardAllDrafts() {
		for (const url of draftImages) deleteCommunityImage(url);
		draftImages.clear();
	}

	onMount(() => {
		editor = createEditor({
			extensions: [
				StarterKit,
				PlaceholderExtension.configure({ placeholder: 'Share something with the community…' }),
				Image.configure({ inline: false, allowBase64: false, HTMLAttributes: { class: 'post-img' } }),
				Link.configure({
					openOnClick: false,
					autolink: true,
					HTMLAttributes: { rel: 'noopener noreferrer nofollow' }
				})
			],
			content: '',
			onUpdate: ({ editor: ed }) => {
				content = ed.getHTML();
			}
		});
	});

	onDestroy(() => {
		if (editor) {
			let instance: Editor | undefined;
			const unsub = editor.subscribe((v) => {
				instance = v;
			});
			unsub();
			instance?.destroy();
		}
	});

	$effect(() => {
		if (open && !prevOpen) {
			title = '';
			content = '';
			coverUrl = '';
			attachments = [];
			postType = defaultPostType;
			hashtagInput = '';
			hashtags = [];
			error = '';
			draftImages.clear();
			tick().then(() => $editor?.commands.clearContent());
		}
		prevOpen = open;
	});

	function reset(keepDrafts = false) {
		if (!keepDrafts) discardAllDrafts();
		else draftImages.clear();
		title = '';
		content = '';
		coverUrl = '';
		attachments = [];
		error = '';
		$editor?.commands.clearContent();
	}

	function close() {
		reset(false);
		onClose?.();
	}

	async function handleCover(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (!file.type.startsWith('image/')) {
			error = 'Please select an image file.';
			return;
		}
		if (file.size > 5 * 1024 * 1024) {
			error = 'Image must be 5MB or smaller.';
			return;
		}
		coverUploading = true;
		error = '';
		try {
			const previous = coverUrl;
			const url = await uploadCommunityImage(file);
			if (previous) discardDraft(previous);
			coverUrl = url;
			trackDraft(url);
		} catch (err: unknown) {
			error = err instanceof Error ? err.message : 'Failed to upload cover image.';
		} finally {
			coverUploading = false;
			input.value = '';
		}
	}

	async function handleInlineImage(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (!file.type.startsWith('image/')) {
			error = 'Please select an image file.';
			return;
		}
		if (file.size > 5 * 1024 * 1024) {
			error = 'Image must be 5MB or smaller.';
			return;
		}
		inlineUploading = true;
		error = '';
		try {
			const url = await uploadCommunityImage(file);
			trackDraft(url);
			$editor?.chain().focus().setImage({ src: url }).run();
		} catch (err: unknown) {
			error = err instanceof Error ? err.message : 'Failed to upload image.';
		} finally {
			inlineUploading = false;
			input.value = '';
		}
	}

	async function handleAttachment(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (file.size > 5 * 1024 * 1024) {
			error = 'File must be 5MB or smaller.';
			return;
		}
		fileUploading = true;
		error = '';
		try {
			const uploaded = await uploadCommunityAttachment(file);
			attachments = [...attachments, uploaded];
		} catch (err: unknown) {
			error = err instanceof Error ? err.message : 'Failed to upload attachment.';
		} finally {
			fileUploading = false;
			input.value = '';
		}
	}

	function removeAttachment(index: number) {
		attachments = attachments.filter((_, i) => i !== index);
	}

	function insertLink() {
		const value = linkUrl.trim();
		if (!value) {
			$editor?.chain().focus().extendMarkRange('link').unsetLink().run();
			showLinkInput = false;
			return;
		}
		const href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
		$editor?.chain().focus().extendMarkRange('link').setLink({ href }).run();
		linkUrl = '';
		showLinkInput = false;
	}

	function addHashtagFromInput() {
		const clean = hashtagInput
			.trim()
			.replace(/^#+/, '')
			.toLowerCase()
			.replace(/[^a-z0-9_-]/g, '');
		if (clean.length >= 2 && !hashtags.includes(clean) && hashtags.length < 10) {
			hashtags = [...hashtags, clean];
		}
		hashtagInput = '';
	}

	function removeHashtag(tag: string) {
		hashtags = hashtags.filter((t) => t !== tag);
	}

	function submit() {
		error = '';
		if (!title.trim()) {
			error = 'Please add a title.';
			return;
		}
		if (hashtagInput.trim()) addHashtagFromInput();
		onSubmit?.({
			title: title.trim(),
			content: content && content !== '<p></p>' ? content : undefined,
			mediaUrl: coverUrl || undefined,
			attachments: attachments.length > 0 ? attachments : undefined,
			...(showCommunityOptions ? { postType } : {}),
			...(hashtags.length > 0 ? { hashtags } : {})
		});
	}

	export function resetAfterSubmit() {
		reset(true);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape' && !submitting) {
			close();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		use:portal
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="post-composer-title"
	>
		<button
			type="button"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close"
			onclick={close}
		></button>

		<div
			class="relative z-10 flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] shadow-2xl sm:rounded-[26px]"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle};"
		>
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<!-- Header -->
			<div
				class="flex items-center justify-between border-b px-5 py-4"
				style="border-color: {themeColor.toggle};"
			>
				<div class="min-w-0">
					<h2 id="post-composer-title" class="text-base font-semibold" style="color: {themeColor.text};">
						Create Post
					</h2>
					{#if roomName}
						<p class="truncate text-xs" style="color: {themeColor.lightText};">in {roomName}</p>
					{/if}
				</div>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					onclick={close}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<!-- Body -->
			<div class="flex-1 overflow-y-auto p-5">
				<input
					bind:value={title}
					placeholder="Post title"
					maxlength="200"
					class="mb-4 w-full rounded-xl border px-4 py-3 text-sm font-medium outline-none"
					style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
				/>

				{#if coverUrl}
					<div class="relative mb-4 overflow-hidden rounded-xl">
						<img src={coverUrl} alt="cover" class="max-h-56 w-full object-cover" />
						<button
							type="button"
							aria-label="Remove cover image"
							class="absolute right-2 top-2 flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full bg-black/60 text-white"
							onclick={() => {
								discardDraft(coverUrl);
								coverUrl = '';
							}}
						>
							<Icon icon="mdi:close" width="16" />
						</button>
					</div>
				{:else}
					<button
						type="button"
						class="mb-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed py-3 text-sm transition-colors"
						style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
						onclick={() => coverInput?.click()}
						disabled={coverUploading}
					>
						{#if coverUploading}
							<Icon icon="mdi:loading" class="animate-spin" width="18" /> Uploading…
						{:else}
							<Icon icon="solar:gallery-add-linear" width="18" /> Add cover image
						{/if}
					</button>
				{/if}
				<input type="file" accept="image/*" class="hidden" bind:this={coverInput} onchange={handleCover} />

				{#if editor && $editor}
					<div
						class="flex flex-wrap items-center gap-0.5 rounded-t-xl border px-2 py-1.5"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
					>
						<button
							type="button"
							title="Bold"
							onclick={() => $editor.chain().focus().toggleBold().run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-sm font-bold"
							style="color: {themeColor.text}; {$editor.isActive('bold')
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							B
						</button>
						<button
							type="button"
							title="Italic"
							onclick={() => $editor.chain().focus().toggleItalic().run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-sm italic"
							style="color: {themeColor.text}; {$editor.isActive('italic')
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							I
						</button>
						<button
							type="button"
							title="Strike"
							onclick={() => $editor.chain().focus().toggleStrike().run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-sm line-through"
							style="color: {themeColor.text}; {$editor.isActive('strike')
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							S
						</button>
						<div class="mx-1 h-4 w-px" style="background-color: {themeColor.toggle};"></div>
						<button
							type="button"
							title="Heading"
							onclick={() => $editor.chain().focus().toggleHeading({ level: 2 }).run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-xs font-semibold"
							style="color: {themeColor.text}; {$editor.isActive('heading', { level: 2 })
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							H
						</button>
						<button
							type="button"
							title="Bullet list"
							onclick={() => $editor.chain().focus().toggleBulletList().run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-xs"
							style="color: {themeColor.text}; {$editor.isActive('bulletList')
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							• List
						</button>
						<button
							type="button"
							title="Numbered list"
							onclick={() => $editor.chain().focus().toggleOrderedList().run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-xs"
							style="color: {themeColor.text}; {$editor.isActive('orderedList')
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							1. List
						</button>
						<button
							type="button"
							title="Quote"
							onclick={() => $editor.chain().focus().toggleBlockquote().run()}
							class="min-h-[34px] rounded px-2.5 py-1 text-xs"
							style="color: {themeColor.text}; {$editor.isActive('blockquote')
								? `background-color:${themeColor.smallCover};`
								: ''}"
						>
							❝
						</button>
						<div class="mx-1 h-4 w-px" style="background-color: {themeColor.toggle};"></div>
						<button
							type="button"
							title="Link"
							onclick={() => (showLinkInput = !showLinkInput)}
							class="min-h-[34px] rounded px-2.5 py-1"
							style="color: {themeColor.text};"
						>
							<Icon icon="mdi:link-variant" width="16" />
						</button>
						<button
							type="button"
							title="Image"
							onclick={() => inlineInput?.click()}
							disabled={inlineUploading}
							class="min-h-[34px] rounded px-2.5 py-1"
							style="color: {themeColor.text};"
						>
							{#if inlineUploading}
								<Icon icon="mdi:loading" class="animate-spin" width="16" />
							{:else}
								<Icon icon="mdi:image-outline" width="16" />
							{/if}
						</button>
						<div class="mx-1 h-4 w-px" style="background-color: {themeColor.toggle};"></div>
						<button
							type="button"
							title="Undo"
							onclick={() => $editor.chain().focus().undo().run()}
							class="min-h-[34px] rounded px-2 py-1 text-sm"
							style="color: {themeColor.text};"
						>
							↩
						</button>
						<button
							type="button"
							title="Redo"
							onclick={() => $editor.chain().focus().redo().run()}
							class="min-h-[34px] rounded px-2 py-1 text-sm"
							style="color: {themeColor.text};"
						>
							↪
						</button>
					</div>

					{#if showLinkInput}
						<div
							class="flex items-center gap-2 border-x px-2 py-2"
							style="border-color: {themeColor.toggle}; background-color: {themeColor.cover};"
						>
							<input
								type="url"
								bind:value={linkUrl}
								placeholder="https://example.com"
								class="min-w-0 flex-1 rounded-md border px-2 py-1 text-sm outline-none"
								style="border-color: {themeColor.toggle}; background-color: {themeColor.bg}; color: {themeColor.text};"
								onkeydown={(e) => e.key === 'Enter' && insertLink()}
							/>
							<button
								type="button"
								class="min-h-[34px] shrink-0 rounded-md px-3 py-1 text-xs font-medium"
								style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
								onclick={insertLink}
							>
								Apply
							</button>
						</div>
					{/if}

					<input type="file" accept="image/*" class="hidden" bind:this={inlineInput} onchange={handleInlineImage} />

					<div
						class="post-editor max-h-[260px] min-h-[150px] overflow-y-auto rounded-b-xl border border-t-0 p-4 text-sm"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<EditorContent editor={$editor} />
					</div>
				{/if}

				{#if allowFileSharing}
					<div class="mt-4">
						<div class="flex items-center justify-between gap-2">
							<button
								type="button"
								onclick={() => attachmentInput?.click()}
								disabled={fileUploading}
								class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
								style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
							>
								{#if fileUploading}
									<Icon icon="mdi:loading" class="animate-spin" width="15" /> Uploading file…
								{:else}
									<Icon icon="mdi:paperclip" width="15" /> Attach file
								{/if}
							</button>
							<span class="text-[11px]" style="color: {themeColor.lightText};">Max 5MB per file</span>
						</div>
						<input type="file" class="hidden" bind:this={attachmentInput} onchange={handleAttachment} />

						{#if attachments.length > 0}
							<div class="mt-2 flex flex-wrap gap-2">
								{#each attachments as att, idx (`${att.url}-${idx}`)}
									<div
										class="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs"
										style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
									>
										<Icon icon="mdi:file-outline" width="14" />
										<span class="max-w-[160px] truncate">{att.fileName}</span>
										<button
											type="button"
											aria-label="Remove attachment"
											onclick={() => removeAttachment(idx)}
											class="ml-1 text-red-500 hover:text-red-700"
										>
											<Icon icon="mdi:close" width="14" />
										</button>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				{#if showCommunityOptions}
					<div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div>
							<p class="mb-1 text-xs font-medium" style="color: {themeColor.lightText};">Post Format</p>
							<div class="grid grid-cols-3 gap-1.5">
								{#each [
									{ id: 'DISCUSSION', label: 'Discussion' },
									{ id: 'THREAD', label: 'Thread' },
									{ id: 'ANNOUNCEMENT', label: 'Update' }
								] as pt (pt.id)}
									<button
										type="button"
										onclick={() => (postType = pt.id as CommunityPostType)}
										class="min-h-[38px] rounded-xl border px-2 py-1 text-xs font-medium transition-colors"
										style="background-color: {postType === pt.id
											? themeColor.smallCover
											: themeColor.cover}; border-color: {postType === pt.id
											? themeColor.button
											: themeColor.toggle}; color: {themeColor.text};"
									>
										{pt.label}
									</button>
								{/each}
							</div>
						</div>
						<div>
							<p class="mb-1 text-xs font-medium" style="color: {themeColor.lightText};">Hashtags</p>
							<div class="flex items-center gap-1.5">
								<input
									bind:value={hashtagInput}
									placeholder="#devfest, #networking"
									onkeydown={(e) => {
										if (e.key === 'Enter' || e.key === ',') {
											e.preventDefault();
											addHashtagFromInput();
										}
									}}
									class="min-h-[38px] min-w-0 flex-1 rounded-xl border px-3 py-1 text-xs outline-none"
									style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
								/>
								<button
									type="button"
									onclick={addHashtagFromInput}
									class="min-h-[38px] shrink-0 rounded-xl px-3 py-1 text-xs font-semibold"
									style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
								>
									Add
								</button>
							</div>
							{#if hashtags.length > 0}
								<div class="mt-1.5 flex flex-wrap gap-1.5">
									{#each hashtags as tag (tag)}
										<span
											class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
											style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
										>
											#{tag}
											<button type="button" onclick={() => removeHashtag(tag)} aria-label="Remove #{tag}">
												<Icon icon="mdi:close" width="12" />
											</button>
										</span>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				{/if}

				{#if error}
					<p class="mt-3 text-xs text-red-500">{error}</p>
				{/if}
			</div>

			<!-- Footer -->
			<div
				class="grid grid-cols-2 gap-2 border-t px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex sm:items-center sm:justify-end"
				style="border-color: {themeColor.toggle};"
			>
				<button
					type="button"
					class="min-h-[42px] rounded-xl px-4 py-2 text-sm font-medium"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					onclick={close}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-50"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					onclick={submit}
					disabled={submitting || !title.trim()}
				>
					{#if submitting}
						<Icon icon="mdi:loading" class="animate-spin" width="16" />
					{/if}
					{submitting ? 'Posting…' : 'Post'}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	:global(.post-editor .ProseMirror) {
		outline: none;
		min-height: 130px;
		line-height: 1.6;
	}
	:global(.post-editor .ProseMirror p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		color: #9ca3af;
		pointer-events: none;
		float: left;
		height: 0;
	}
	:global(.post-editor .ProseMirror h1) {
		font-size: 1.4rem;
		font-weight: 700;
		margin-bottom: 0.5rem;
	}
	:global(.post-editor .ProseMirror h2) {
		font-size: 1.15rem;
		font-weight: 600;
		margin-bottom: 0.4rem;
	}
	:global(.post-editor .ProseMirror p) {
		margin-bottom: 0.5rem;
	}
	:global(.post-editor .ProseMirror ul) {
		list-style: disc;
		padding-left: 1.5rem;
		margin-bottom: 0.5rem;
	}
	:global(.post-editor .ProseMirror ol) {
		list-style: decimal;
		padding-left: 1.5rem;
		margin-bottom: 0.5rem;
	}
	:global(.post-editor .ProseMirror blockquote) {
		border-left: 3px solid #cbd5e1;
		padding-left: 0.75rem;
		color: #64748b;
		margin: 0.5rem 0;
	}
	:global(.post-editor .ProseMirror a) {
		color: #7c3aed;
		text-decoration: underline;
	}
	:global(.post-editor .ProseMirror img) {
		max-width: 100%;
		height: auto;
		border-radius: 0.5rem;
		margin: 0.5rem 0;
		display: block;
	}
</style>
