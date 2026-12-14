<script lang="ts">
	import {
		deleteCommunityImage,
		uploadCommunityAttachment,
		uploadCommunityImage,
		type CommunityAttachment,
		type CommunityPostType
	} from '$lib/services/community.services';
	import { modal } from '$lib/actions/modal';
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
	import CommunityRichContent from './CommunityRichContent.svelte';

	interface Props {
		open?: boolean;
		roomName?: string;
		allowFileSharing?: boolean;
		showCommunityOptions?: boolean;
		canModerate?: boolean;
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
		showCommunityOptions = true,
		canModerate = false,
		defaultPostType = 'DISCUSSION',
		themeColor = DEFAULT_THEME,
		submitting = false,
		onSubmit,
		onClose
	}: Props = $props();

	const ALLOWED_IMAGE_MIMES = new Set([
		'image/jpeg',
		'image/jpg',
		'image/png',
		'image/gif',
		'image/webp'
	]);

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
	let isDraggingImage = $state(false);
	let composerTab = $state<'write' | 'preview'>('write');
	let error = $state('');

	let draftImages = new SvelteSet<string>();
	let coverInput = $state<HTMLInputElement | undefined>(undefined);
	let inlineInput = $state<HTMLInputElement | undefined>(undefined);
	let attachmentInput = $state<HTMLInputElement | undefined>(undefined);
	let showLinkInput = $state(false);
	let linkUrl = $state('');
	let editor = $state<Readable<Editor> | undefined>(undefined);
	let prevOpen = false;

	const postTypeChoices = $derived.by(() => {
		const base: Array<{ id: CommunityPostType; label: string; emoji: string }> = [
			{ id: 'DISCUSSION', label: 'Discussion', emoji: '💬' },
			{ id: 'THREAD', label: 'Thread', emoji: '🗣️' }
		];
		if (canModerate) {
			base.push({ id: 'ANNOUNCEMENT', label: 'Update', emoji: '📢' });
		}
		return base;
	});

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

	function validateRasterImage(file: File): string | null {
		const mime = String(file.type || '').toLowerCase();
		if (!ALLOWED_IMAGE_MIMES.has(mime)) {
			return 'Please select a PNG, JPEG, GIF, or WebP image.';
		}
		if (file.size > 5 * 1024 * 1024) {
			return 'Image must be 5MB or smaller.';
		}
		return null;
	}

	async function uploadInlineFiles(files: FileList | File[]) {
		const list = Array.from(files || []).filter(Boolean);
		if (list.length === 0) return;

		inlineUploading = true;
		error = '';
		try {
			for (const file of list) {
				const validationErr = validateRasterImage(file);
				if (validationErr) {
					error = validationErr;
					continue;
				}
				const url = await uploadCommunityImage(file);
				trackDraft(url);
				$editor
					?.chain()
					.focus()
					.setImage({ src: url, alt: file.name.replace(/\.[^/.]+$/, '') })
					.run();
			}
		} catch (err: unknown) {
			error = err instanceof Error ? err.message : 'Failed to upload image.';
		} finally {
			inlineUploading = false;
			isDraggingImage = false;
		}
	}

	onMount(() => {
		editor = createEditor({
			extensions: [
				StarterKit.configure({
					link: false,
					heading: { levels: [1, 2, 3] }
				}),
				PlaceholderExtension.configure({
					placeholder: 'Write with headings, lists, quotes, or drag & drop photos here…'
				}),
				Image.configure({
					inline: false,
					allowBase64: false,
					HTMLAttributes: { class: 'post-img' }
				}),
				Link.configure({
					openOnClick: false,
					autolink: true,
					HTMLAttributes: { rel: 'noopener noreferrer nofollow' }
				})
			],
			editorProps: {
				handleDrop: (_view, event) => {
					isDraggingImage = false;
					const files = event?.dataTransfer?.files;
					if (!files || files.length === 0) return false;
					const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
					if (imgs.length === 0) return false;
					event.preventDefault();
					void uploadInlineFiles(imgs);
					return true;
				},
				handlePaste: (_view, event) => {
					const items = event?.clipboardData?.items;
					if (!items) return false;
					const imgs: File[] = [];
					for (const item of Array.from(items)) {
						if (item.kind === 'file' && item.type.startsWith('image/')) {
							const f = item.getAsFile();
							if (f) imgs.push(f);
						}
					}
					if (imgs.length === 0) return false;
					event.preventDefault();
					void uploadInlineFiles(imgs);
					return true;
				}
			},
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
			postType = defaultPostType === 'ANNOUNCEMENT' && !canModerate ? 'DISCUSSION' : defaultPostType;
			hashtagInput = '';
			hashtags = [];
			composerTab = 'write';
			showLinkInput = false;
			linkUrl = '';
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
		composerTab = 'write';
		error = '';
		$editor?.commands.clearContent();
	}

	function close() {
		// Closing discards uploaded draft images; mid-submit the post being
		// created still references them.
		if (submitting) return;
		reset(false);
		onClose?.();
	}

	async function handleCover(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const validationErr = validateRasterImage(file);
		if (validationErr) {
			error = validationErr;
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
		}
	}

	async function handleInlineImage(e: Event) {
		const input = e.target as HTMLInputElement;
		const files = input.files;
		if (files && files.length > 0) {
			await uploadInlineFiles(files);
		}
		input.value = '';
	}

	async function handleAttachment(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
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
			composerTab = 'write';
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
</script>

{#if open}
	<div
		use:portal
		use:modal={{
			onClose: close,
			closeOnEscape: !submitting,
			disabled: submitting,
			initialFocus: '#post-composer-headline'
		}}
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="post-composer-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close"
			disabled={submitting}
			onclick={close}
		></button>

		<div
			class="relative z-10 flex max-h-[93dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] shadow-2xl sm:rounded-[26px]"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle};"
		>
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<!-- Header -->
			<div
				class="flex items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5"
				style="border-color: {themeColor.toggle};"
			>
				<div class="min-w-0">
					<h2 id="post-composer-title" class="text-base font-bold" style="color: {themeColor.text};">
						Create Post
					</h2>
					{#if roomName}
						<p class="truncate text-xs" style="color: {themeColor.lightText};">in {roomName}</p>
					{/if}
				</div>

				<div class="flex shrink-0 items-center gap-2">
					<!-- Write / Preview switcher -->
					<div
						class="flex rounded-xl border p-0.5"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
					>
						<button
							type="button"
							onclick={() => (composerTab = 'write')}
							class="min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition"
							style={composerTab === 'write'
								? `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`
								: `color: ${themeColor.lightText};`}
						>
							Write
						</button>
						<button
							type="button"
							onclick={() => (composerTab = 'preview')}
							class="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition"
							style={composerTab === 'preview'
								? `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`
								: `color: ${themeColor.lightText};`}
						>
							<Icon icon="mdi:eye-outline" width="14" />
							Preview
						</button>
					</div>

					<button
						type="button"
						class="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full disabled:opacity-50"
						style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
						aria-label="Close"
						disabled={submitting}
						onclick={close}
					>
						<Icon icon="mdi:close" width="18" />
					</button>
				</div>
			</div>

			<!-- Body -->
			<div class="flex-1 overflow-y-auto p-4 sm:p-5">
				{#if composerTab === 'preview'}
					<!-- Live WYSIWYG Post Preview -->
					<div
						class="overflow-hidden rounded-2xl border shadow-xs"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
					>
						{#if coverUrl}
							<img src={coverUrl} alt="Post cover preview" class="max-h-72 w-full object-cover" />
						{/if}
						<div class="p-4 sm:p-5">
							<div class="mb-2 flex items-center gap-2">
								<span
									class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
									style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
								>
									{postTypeChoices.find((p) => p.id === postType)?.emoji ?? '💬'}
									{postTypeChoices.find((p) => p.id === postType)?.label ?? 'Discussion'}
								</span>
								<span class="text-[11px]" style="color: {themeColor.lightText};">Preview</span>
							</div>

							<h3 class="mb-3 text-lg font-bold leading-snug sm:text-xl" style="color: {themeColor.text};">
								{title.trim() || 'Untitled post'}
							</h3>

							{#if content && content !== '<p></p>'}
								<CommunityRichContent {content} {themeColor} collapsed={false} />
							{:else}
								<p class="text-xs italic" style="color: {themeColor.lightText};">
									No post body added yet.
								</p>
							{/if}

							{#if hashtags.length > 0}
								<div class="mt-3 flex flex-wrap gap-1.5">
									{#each hashtags as tag (tag)}
										<span
											class="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
											style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
										>
											#{tag}
										</span>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				{:else}
					{#if showCommunityOptions}
						<div class="mb-3 flex flex-wrap items-center gap-1.5">
							{#each postTypeChoices as pt (pt.id)}
								<button
									type="button"
									onclick={() => (postType = pt.id)}
									class="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition"
									style="background-color: {postType === pt.id
										? themeColor.smallCover
										: themeColor.cover}; border-color: {postType === pt.id
										? themeColor.button
										: themeColor.toggle}; color: {postType === pt.id ? themeColor.button : themeColor.text};"
								>
									<span>{pt.emoji}</span>
									{pt.label}
								</button>
							{/each}
						</div>
					{/if}

					<!-- Title -->
					<div class="mb-3.5">
						<div class="relative">
							<input
								id="post-composer-headline"
								bind:value={title}
								placeholder="Give your post a clear headline…"
								aria-label="Post title"
								maxlength="200"
								class="w-full rounded-xl border px-4 py-3 pr-14 text-base font-bold outline-none transition sm:text-[17px]"
								style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
							/>
							<span
								class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[10px] font-medium"
								style="color: {themeColor.lightText};"
							>
								{title.length}/200
							</span>
						</div>
					</div>

					<!-- Optional Cover Photo preview -->
					{#if coverUrl}
						<div class="relative mb-3.5 overflow-hidden rounded-2xl border" style="border-color: {themeColor.toggle};">
							<img src={coverUrl} alt="cover" class="max-h-56 w-full object-cover" />
							<div class="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
								<button
									type="button"
									onclick={() => coverInput?.click()}
									disabled={coverUploading}
									class="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-black/65 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs hover:bg-black/80"
								>
									<Icon icon="mdi:image-edit-outline" width="14" /> Replace
								</button>
								<button
									type="button"
									aria-label="Remove cover image"
									class="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs hover:bg-red-600"
									onclick={() => {
										discardDraft(coverUrl);
										coverUrl = '';
									}}
								>
									<Icon icon="mdi:close" width="16" />
								</button>
							</div>
						</div>
					{/if}

					<input
						type="file"
						accept="image/png,image/jpeg,image/webp,image/gif"
						class="hidden"
						bind:this={coverInput}
						onchange={handleCover}
					/>
					<input
						type="file"
						accept="image/png,image/jpeg,image/webp,image/gif"
						multiple
						class="hidden"
						bind:this={inlineInput}
						onchange={handleInlineImage}
					/>

					{#if editor && $editor}
						<!-- Formatting Toolbar + Rich Editor -->
						<div
							role="region"
							aria-label="Community post editor"
							ondragover={(e) => {
								if (e.dataTransfer?.types?.includes('Files')) {
									e.preventDefault();
									isDraggingImage = true;
								}
							}}
							ondragleave={() => (isDraggingImage = false)}
							class="overflow-hidden rounded-2xl border transition"
							style="border-color: {isDraggingImage ? themeColor.button : themeColor.toggle}; {isDraggingImage
								? `box-shadow: 0 0 0 2px ${themeColor.button}33;`
								: ''}"
						>
							<div
								class="no-scrollbar flex items-center gap-0.5 overflow-x-auto border-b px-2 py-1.5 sm:flex-wrap"
								style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
							>
								<button
									type="button"
									title="Bold"
									onclick={() => $editor.chain().focus().toggleBold().run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2.5 py-1 text-sm font-bold"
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
									class="min-h-[34px] shrink-0 rounded-lg px-2.5 py-1 text-sm italic"
									style="color: {themeColor.text}; {$editor.isActive('italic')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									I
								</button>
								<button
									type="button"
									title="Underline"
									onclick={() => $editor.chain().focus().toggleUnderline().run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2.5 py-1 text-sm underline"
									style="color: {themeColor.text}; {$editor.isActive('underline')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									U
								</button>
								<button
									type="button"
									title="Strikethrough"
									onclick={() => $editor.chain().focus().toggleStrike().run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2.5 py-1 text-sm line-through"
									style="color: {themeColor.text}; {$editor.isActive('strike')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									S
								</button>

								<div class="mx-1 h-4 w-px shrink-0" style="background-color: {themeColor.toggle};"></div>

								<button
									type="button"
									title="Heading 1"
									onclick={() => $editor.chain().focus().toggleHeading({ level: 1 }).run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2 py-1 text-xs font-bold"
									style="color: {themeColor.text}; {$editor.isActive('heading', { level: 1 })
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									H1
								</button>
								<button
									type="button"
									title="Heading 2"
									onclick={() => $editor.chain().focus().toggleHeading({ level: 2 }).run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2 py-1 text-xs font-bold"
									style="color: {themeColor.text}; {$editor.isActive('heading', { level: 2 })
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									H2
								</button>
								<button
									type="button"
									title="Heading 3"
									onclick={() => $editor.chain().focus().toggleHeading({ level: 3 }).run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2 py-1 text-xs font-bold"
									style="color: {themeColor.text}; {$editor.isActive('heading', { level: 3 })
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									H3
								</button>

								<div class="mx-1 h-4 w-px shrink-0" style="background-color: {themeColor.toggle};"></div>

								<button
									type="button"
									title="Bullet list"
									aria-label="Bullet list"
									onclick={() => $editor.chain().focus().toggleBulletList().run()}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text}; {$editor.isActive('bulletList')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									<Icon icon="mdi:format-list-bulleted" width="17" />
								</button>
								<button
									type="button"
									title="Numbered list"
									aria-label="Numbered list"
									onclick={() => $editor.chain().focus().toggleOrderedList().run()}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text}; {$editor.isActive('orderedList')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									<Icon icon="mdi:format-list-numbered" width="17" />
								</button>
								<button
									type="button"
									title="Quote"
									aria-label="Quote"
									onclick={() => $editor.chain().focus().toggleBlockquote().run()}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text}; {$editor.isActive('blockquote')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									<Icon icon="mdi:format-quote-close" width="17" />
								</button>
								<button
									type="button"
									title="Inline code"
									aria-label="Inline code"
									onclick={() => $editor.chain().focus().toggleCode().run()}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text}; {$editor.isActive('code')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									<Icon icon="mdi:code-tags" width="17" />
								</button>
								<button
									type="button"
									title="Code block"
									aria-label="Code block"
									onclick={() => $editor.chain().focus().toggleCodeBlock().run()}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text}; {$editor.isActive('codeBlock')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									<Icon icon="mdi:code-braces-box" width="17" />
								</button>
								<button
									type="button"
									title="Divider"
									aria-label="Divider"
									onclick={() => $editor.chain().focus().setHorizontalRule().run()}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text};"
								>
									<Icon icon="mdi:minus" width="17" />
								</button>

								<div class="mx-1 h-4 w-px shrink-0" style="background-color: {themeColor.toggle};"></div>

								<button
									type="button"
									title="Link"
									aria-label="Insert link"
									onclick={() => (showLinkInput = !showLinkInput)}
									class="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg px-2 py-1"
									style="color: {themeColor.text}; {$editor.isActive('link')
										? `background-color:${themeColor.smallCover};`
										: ''}"
								>
									<Icon icon="mdi:link-variant" width="17" />
								</button>
								<button
									type="button"
									title="Insert photo"
									aria-label="Insert photo"
									onclick={() => inlineInput?.click()}
									disabled={inlineUploading}
									class="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold disabled:opacity-50"
									style="color: {themeColor.button}; background-color: {themeColor.smallCover};"
								>
									{#if inlineUploading}
										<Icon icon="mdi:loading" class="animate-spin" width="16" />
									{:else}
										<Icon icon="mdi:image-plus-outline" width="16" />
									{/if}
									<span>Photo</span>
								</button>

								<div class="mx-1 h-4 w-px shrink-0" style="background-color: {themeColor.toggle};"></div>

								<button
									type="button"
									title="Undo"
									onclick={() => $editor.chain().focus().undo().run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2 py-1 text-sm"
									style="color: {themeColor.text};"
								>
									↩
								</button>
								<button
									type="button"
									title="Redo"
									onclick={() => $editor.chain().focus().redo().run()}
									class="min-h-[34px] shrink-0 rounded-lg px-2 py-1 text-sm"
									style="color: {themeColor.text};"
								>
									↪
								</button>
							</div>

							{#if showLinkInput}
								<div
									class="flex items-center gap-2 border-b px-3 py-2"
									style="border-color: {themeColor.toggle}; background-color: {themeColor.cover};"
								>
									<input
										type="url"
										bind:value={linkUrl}
										placeholder="https://example.com"
										aria-label="Link URL"
										class="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
										style="border-color: {themeColor.toggle}; background-color: {themeColor.bg}; color: {themeColor.text};"
										onkeydown={(e) => e.key === 'Enter' && insertLink()}
									/>
									<button
										type="button"
										class="min-h-[32px] shrink-0 rounded-lg px-3 py-1 text-xs font-semibold"
										style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
										onclick={insertLink}
									>
										Apply
									</button>
								</div>
							{/if}

							{#if inlineUploading}
								<div
									class="flex items-center gap-2 border-b px-4 py-2 text-xs font-semibold"
									style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle}; color: {themeColor.button};"
								>
									<Icon icon="mdi:loading" class="animate-spin" width="15" />
									Uploading photo…
								</div>
							{/if}

							<div
								class="post-editor max-h-[300px] min-h-[180px] overflow-y-auto p-4 text-[14.5px] leading-[1.7] sm:text-[15px]"
								style="--rw-text: {themeColor.text}; --rw-muted: {themeColor.lightText}; --rw-accent: {themeColor.button}; --rw-border: {themeColor.toggle}; --rw-surface: {themeColor.smallCover}; --rw-bg: {themeColor.bg}; background-color: {themeColor.cover}; color: {themeColor.text};"
							>
								<EditorContent editor={$editor} />
							</div>
						</div>
					{/if}

					<!-- Quick Media & Hashtag Action Bar -->
					<div class="mt-3.5 space-y-3">
						<div class="flex flex-wrap items-center gap-2">
							<button
								type="button"
								onclick={() => inlineInput?.click()}
								disabled={inlineUploading}
								class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-50"
								style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
							>
								<Icon icon="solar:gallery-add-linear" width="16" style="color: {themeColor.button};" />
								{inlineUploading ? 'Uploading…' : 'Add Photo'}
							</button>

							<button
								type="button"
								onclick={() => coverInput?.click()}
								disabled={coverUploading}
								class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-50"
								style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
							>
								{#if coverUploading}
									<Icon icon="mdi:loading" class="animate-spin" width="15" />
									Uploading cover…
								{:else}
									<Icon icon="mdi:panorama-outline" width="16" style="color: {themeColor.button};" />
									{coverUrl ? 'Change Cover' : 'Cover Photo'}
								{/if}
							</button>

							{#if allowFileSharing}
								<button
									type="button"
									onclick={() => attachmentInput?.click()}
									disabled={fileUploading}
									class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-50"
									style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
								>
									{#if fileUploading}
										<Icon icon="mdi:loading" class="animate-spin" width="15" /> Uploading…
									{:else}
										<Icon icon="mdi:paperclip" width="15" /> Attach File
									{/if}
								</button>
								<input type="file" class="hidden" bind:this={attachmentInput} onchange={handleAttachment} />
							{/if}
						</div>

						{#if attachments.length > 0}
							<div class="flex flex-wrap gap-2">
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

						<!-- Hashtags -->
						<div>
							<div class="flex items-center gap-1.5">
								<input
									bind:value={hashtagInput}
									placeholder="Add #hashtags (e.g. devfest, demo)"
									aria-label="Add hashtags"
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
									class="min-h-[38px] shrink-0 rounded-xl px-3.5 py-1 text-xs font-semibold"
									style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
								>
									Add Tag
								</button>
							</div>
							{#if hashtags.length > 0}
								<div class="mt-2 flex flex-wrap gap-1.5">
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
					<p class="mt-3 text-xs font-medium text-red-500">{error}</p>
				{/if}
			</div>

			<!-- Footer -->
			<div
				class="grid grid-cols-2 gap-2 border-t px-4 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex sm:items-center sm:justify-end sm:px-5"
				style="border-color: {themeColor.toggle};"
			>
				<button
					type="button"
					class="min-h-[42px] rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-50"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={submitting}
					onclick={close}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-50"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					onclick={submit}
					disabled={submitting || inlineUploading || coverUploading || fileUploading || !title.trim()}
				>
					{#if submitting}
						<Icon icon="mdi:loading" class="animate-spin" width="16" />
					{/if}
					{submitting ? 'Posting…' : 'Publish Post'}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	:global(.post-editor .ProseMirror) {
		outline: none;
		min-height: 150px;
		line-height: 1.7;
		color: var(--rw-text);
	}
	:global(.post-editor .ProseMirror p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		color: #9ca3af;
		pointer-events: none;
		float: left;
		height: 0;
	}
	:global(.post-editor .ProseMirror h1) {
		font-size: 1.35rem;
		font-weight: 700;
		line-height: 1.3;
		margin: 0.9rem 0 0.45rem;
	}
	:global(.post-editor .ProseMirror h2) {
		font-size: 1.15rem;
		font-weight: 700;
		line-height: 1.35;
		margin: 0.8rem 0 0.4rem;
	}
	:global(.post-editor .ProseMirror h3) {
		font-size: 1.02rem;
		font-weight: 600;
		line-height: 1.4;
		margin: 0.7rem 0 0.35rem;
	}
	:global(.post-editor .ProseMirror p) {
		min-height: 1.1em;
		margin: 0 0 0.65rem;
	}
	:global(.post-editor .ProseMirror u) {
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	:global(.post-editor .ProseMirror ul) {
		list-style: disc;
		padding-left: 1.4rem;
		margin: 0.25rem 0 0.7rem;
	}
	:global(.post-editor .ProseMirror ol) {
		list-style: decimal;
		padding-left: 1.4rem;
		margin: 0.25rem 0 0.7rem;
	}
	:global(.post-editor .ProseMirror blockquote) {
		border-left: 3px solid var(--rw-accent);
		background-color: var(--rw-surface);
		border-radius: 0 0.75rem 0.75rem 0;
		padding: 0.6rem 0.95rem;
		color: var(--rw-muted);
		margin: 0.7rem 0;
	}
	:global(.post-editor .ProseMirror code) {
		background-color: var(--rw-surface);
		border: 1px solid var(--rw-border);
		border-radius: 0.35rem;
		padding: 0.1rem 0.35rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.85em;
	}
	:global(.post-editor .ProseMirror pre) {
		background-color: var(--rw-bg);
		border: 1px solid var(--rw-border);
		border-radius: 0.75rem;
		padding: 0.85rem 1rem;
		overflow-x: auto;
		margin: 0.7rem 0;
	}
	:global(.post-editor .ProseMirror pre code) {
		background: transparent;
		border: 0;
		padding: 0;
	}
	:global(.post-editor .ProseMirror hr) {
		border: 0;
		border-top: 1px solid var(--rw-border);
		margin: 1rem 0;
	}
	:global(.post-editor .ProseMirror a) {
		color: var(--rw-accent);
		text-decoration: underline;
	}
	:global(.post-editor .ProseMirror img) {
		display: block;
		max-width: 100%;
		max-height: 360px;
		width: auto;
		height: auto;
		object-fit: contain;
		border-radius: 0.85rem;
		border: 1px solid var(--rw-border);
		margin: 0.8rem 0;
	}
</style>
