<script lang="ts">
	/**
	 * Shared rich-text editor (TipTap 3 + svelte-tiptap).
	 *
	 * Backward compatible with the original three props — `content`, `onChange`,
	 * `placeholder` — so any existing call site keeps working untouched. Everything
	 * else is additive and optional.
	 *
	 * Deliberate house-rule notes:
	 *  - No `window.prompt` for links or image URLs. Native dialogs are banned, so
	 *    both are inline rows rendered inside the component.
	 *  - Toggle controls carry `aria-pressed` bound to their TipTap `isActive`
	 *    state. Pure actions (undo, redo, divider, insert image, unlink) do NOT:
	 *    `aria-pressed` on a non-toggle tells a screen reader it is a switch that
	 *    is "off", which is a lie. They carry `aria-label` plus a real `disabled`
	 *    state instead.
	 *  - ProseMirror styling is scoped under `.rw-rte` rather than leaking a bare
	 *    `:global(.ProseMirror)` rule into every page that happens to load this
	 *    component — hq/blasts and the community composer ship their own.
	 */
	import { onDestroy, onMount } from 'svelte';
	import type { Readable } from 'svelte/store';
	import Icon from '@iconify/svelte';
	import { createEditor, Editor, EditorContent } from 'svelte-tiptap';
	import StarterKit from '@tiptap/starter-kit';
	import PlaceholderExtension from '@tiptap/extension-placeholder';
	import ImageExtension from '@tiptap/extension-image';
	import LinkExtension from '@tiptap/extension-link';
	import { toast } from '$lib/stores/toast.store';

	interface Props {
		/** HTML body. Safe to drive from parent state — see the sync guard below. */
		content?: string;
		/** Fired on every user edit with the editor's current HTML. */
		onChange?: (html: string) => void;
		placeholder?: string;
		/**
		 * Upload handler for the image button, drag-drop and paste. Receives the
		 * File, resolves with the hosted URL. When absent the image button falls
		 * back to an inline "paste a URL" row instead.
		 */
		onImageUpload?: (file: File) => Promise<string>;
		/** Minimum height of the writing surface. */
		minHeight?: string;
		/** Read-only mode hides the toolbar and locks the document. */
		editable?: boolean;
	}

	let {
		content = '',
		onChange,
		placeholder = 'Start writing...',
		onImageUpload,
		minHeight = '240px',
		editable = true
	}: Props = $props();

	/** Matches the ceiling the admin/community upload endpoints enforce. */
	const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
	/** SVG is deliberately excluded — it executes script when served inline. */
	const ALLOWED_IMAGE_MIMES = new Set([
		'image/jpeg',
		'image/jpg',
		'image/png',
		'image/gif',
		'image/webp'
	]);

	let editor = $state() as Readable<Editor>;

	/**
	 * Non-reactive handle on the same instance. Reading `$editor` inside an
	 * `$effect` would re-run that effect on every keystroke (the store emits on
	 * each transaction); this one is a plain `let`, so the content-sync effect
	 * depends only on the `content` prop.
	 */
	let instance: Editor | undefined;
	let unsubscribe: (() => void) | undefined;
	/** Last HTML this component emitted or applied — the anti-echo guard. */
	let lastHtml = '';

	let fileInput = $state<HTMLInputElement | undefined>(undefined);
	let showLinkRow = $state(false);
	let linkValue = $state('');
	let showImageRow = $state(false);
	let imageUrlValue = $state('');
	let uploading = $state(false);
	let dragActive = $state(false);

	/** `''` and TipTap's empty-document HTML must compare equal. */
	function normalize(html: string): string {
		const trimmed = String(html ?? '').trim();
		if (trimmed === '<p></p>' || trimmed === '<p><br></p>' || trimmed === '<p><br/></p>') return '';
		return trimmed;
	}

	function normalizeUrl(raw: string): string | null {
		const value = String(raw ?? '').trim();
		if (!value) return null;
		if (/^(javascript|data|vbscript):/i.test(value.replace(/\s+/g, ''))) return null;
		if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(value)) return value;
		return `https://${value}`;
	}

	function altFromName(name: string): string {
		const base = String(name ?? '')
			.split(/[\\/]/)
			.pop()
			?.replace(/\.[^/.]+$/, '')
			.replace(/[-_]+/g, ' ')
			.trim();
		return base && base.length > 0 ? base.slice(0, 120) : 'Embedded image';
	}

	function validateImage(file: File): string | null {
		if (!ALLOWED_IMAGE_MIMES.has(String(file.type || '').toLowerCase())) {
			return 'Choose a PNG, JPEG, GIF or WebP image.';
		}
		if (file.size > MAX_IMAGE_BYTES) {
			return 'Images must be 5MB or smaller.';
		}
		return null;
	}

	async function uploadFiles(files: File[]) {
		const list = files.filter(Boolean);
		if (list.length === 0) return;

		const upload = onImageUpload;
		if (!upload) {
			showImageRow = true;
			showLinkRow = false;
			toast.error('Image upload is not available here. Paste an image URL instead.');
			return;
		}

		uploading = true;
		try {
			for (const file of list) {
				const invalid = validateImage(file);
				if (invalid) {
					toast.error(invalid);
					continue;
				}
				const url = await upload(file);
				const src = String(url ?? '').trim();
				if (!src) {
					toast.error('Upload finished but returned no image URL.');
					continue;
				}
				instance?.chain().focus().setImage({ src, alt: altFromName(file.name) }).run();
			}
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to upload image.');
		} finally {
			uploading = false;
			dragActive = false;
		}
	}

	onMount(() => {
		const store = createEditor({
			extensions: [
				// StarterKit 3 ships Link; disable it so the configured one below is
				// the only link mark in the schema (duplicate-extension warning).
				StarterKit.configure({
					link: false,
					heading: { levels: [1, 2, 3] }
				}),
				PlaceholderExtension.configure({ placeholder: () => placeholder }),
				ImageExtension.configure({
					inline: false,
					allowBase64: false,
					HTMLAttributes: { class: 'rw-rte-img' }
				}),
				LinkExtension.configure({
					openOnClick: false,
					autolink: true,
					HTMLAttributes: { rel: 'noopener noreferrer' }
				})
			],
			editorProps: {
				attributes: {
					role: 'textbox',
					'aria-multiline': 'true',
					'aria-label': 'Rich text editor'
				},
				handleDrop: (_view, event) => {
					dragActive = false;
					const files = event?.dataTransfer?.files;
					if (!files || files.length === 0) return false;
					const images = Array.from(files).filter((f) => f.type.startsWith('image/'));
					if (images.length === 0) return false;
					event.preventDefault();
					void uploadFiles(images);
					return true;
				},
				handlePaste: (_view, event) => {
					const items = event?.clipboardData?.items;
					if (!items) return false;
					const images: File[] = [];
					for (const item of Array.from(items)) {
						if (item.kind === 'file' && item.type.startsWith('image/')) {
							const f = item.getAsFile();
							if (f) images.push(f);
						}
					}
					if (images.length === 0) return false;
					event.preventDefault();
					void uploadFiles(images);
					return true;
				}
			},
			content,
			editable,
			onUpdate: ({ editor: ed }) => {
				lastHtml = ed.getHTML();
				onChange?.(lastHtml);
			}
		});

		unsubscribe = store.subscribe((ed) => {
			instance = ed;
		});
		editor = store;
		lastHtml = instance ? instance.getHTML() : (content ?? '');
	});

	onDestroy(() => {
		const ed = instance;
		instance = undefined;
		if (unsubscribe) {
			unsubscribe();
			unsubscribe = undefined;
		}
		if (ed && !ed.isDestroyed) ed.destroy();
	});

	/**
	 * Pull the `content` prop into the document WITHOUT fighting the typist.
	 * `setContent` only runs when the incoming value differs from both what we
	 * last emitted and what the document currently holds, so an uncontrolled
	 * parent (never echoes `content` back) and a controlled one both behave.
	 */
	$effect(() => {
		// Depend on the store holder so this re-runs once the editor exists.
		const ready = editor;
		const incoming = content ?? '';
		if (!ready || !instance) return;
		if (normalize(incoming) === normalize(lastHtml)) return;
		if (normalize(incoming) === normalize(instance.getHTML())) {
			lastHtml = incoming;
			return;
		}
		lastHtml = incoming;
		instance.commands.setContent(incoming, { emitUpdate: false });
	});

	$effect(() => {
		const ready = editor;
		const nextEditable = editable;
		if (!ready || !instance) return;
		if (instance.isEditable !== nextEditable) instance.setEditable(nextEditable);
	});

	function openLinkRow() {
		if (!instance) return;
		linkValue = String(instance.getAttributes('link')?.href ?? '');
		showImageRow = false;
		showLinkRow = !showLinkRow;
	}

	function applyLink() {
		if (!instance) return;
		const href = normalizeUrl(linkValue);
		if (!href) {
			toast.error('Enter a valid link, for example https://rondwell.com or /pricing.');
			return;
		}
		instance.chain().focus().extendMarkRange('link').setLink({ href }).run();
		linkValue = '';
		showLinkRow = false;
	}

	function removeLink() {
		instance?.chain().focus().extendMarkRange('link').unsetLink().run();
		linkValue = '';
		showLinkRow = false;
	}

	function handleImageButton() {
		if (onImageUpload) {
			fileInput?.click();
			return;
		}
		showLinkRow = false;
		showImageRow = !showImageRow;
	}

	async function handleFileChange(event: Event) {
		const input = event.target as HTMLInputElement;
		const files = input.files ? Array.from(input.files) : [];
		input.value = '';
		if (files.length > 0) await uploadFiles(files);
	}

	function insertImageUrl() {
		if (!instance) return;
		const src = normalizeUrl(imageUrlValue);
		if (!src) {
			toast.error('Enter a valid image URL.');
			return;
		}
		instance.chain().focus().setImage({ src, alt: altFromName(src) }).run();
		imageUrlValue = '';
		showImageRow = false;
	}

	const BTN =
		'inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg px-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-40';

	function btn(active: boolean): string {
		return `${BTN} ${active ? 'bg-[#513BE2] text-white' : 'text-[#3D3A49] hover:bg-[#EFEDF8]'}`;
	}
</script>

<div
	class="rw-rte overflow-hidden rounded-xl border bg-white transition {dragActive
		? 'border-[#513BE2] shadow-[0_0_0_3px_rgba(81,59,226,0.15)]'
		: 'border-gray-300'}"
	style="--rw-rte-min-h: {minHeight};"
	role="presentation"
	ondragover={(e) => {
		if (editable && onImageUpload && e.dataTransfer?.types?.includes('Files')) {
			e.preventDefault();
			dragActive = true;
		}
	}}
	ondragleave={() => (dragActive = false)}
	ondrop={(e) => {
		dragActive = false;
		// A drop that landed inside ProseMirror was already handled (and
		// preventDefault-ed) by `handleDrop`. This catches the rest of the
		// wrapper — the toolbar, the counter row — where an unhandled file drop
		// would make the browser navigate to the file and discard the draft.
		if (e.defaultPrevented) return;
		const files = e.dataTransfer?.files;
		if (!files || files.length === 0) return;
		e.preventDefault();
		const images = Array.from(files).filter((f) => f.type.startsWith('image/'));
		if (images.length > 0 && editable && onImageUpload) void uploadFiles(images);
	}}
>
	{#if $editor && editable}
		<!-- Toolbar -->
		<div class="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-[#FAF9FC] p-1.5">
			<button
				type="button"
				class={btn(false)}
				aria-label="Undo"
				title="Undo"
				disabled={!$editor.can().undo()}
				onclick={() => $editor.chain().focus().undo().run()}
			>
				<Icon icon="mdi:undo" width="18" />
			</button>
			<button
				type="button"
				class={btn(false)}
				aria-label="Redo"
				title="Redo"
				disabled={!$editor.can().redo()}
				onclick={() => $editor.chain().focus().redo().run()}
			>
				<Icon icon="mdi:redo" width="18" />
			</button>

			<div class="mx-1 h-6 w-px shrink-0 bg-gray-300" aria-hidden="true"></div>

			<button
				type="button"
				class="{btn($editor.isActive('paragraph'))} font-semibold"
				aria-label="Paragraph"
				aria-pressed={$editor.isActive('paragraph')}
				title="Paragraph"
				onclick={() => $editor.chain().focus().setParagraph().run()}
			>
				P
			</button>
			<button
				type="button"
				class="{btn($editor.isActive('heading', { level: 1 }))} font-bold"
				aria-label="Heading 1"
				aria-pressed={$editor.isActive('heading', { level: 1 })}
				title="Heading 1"
				onclick={() => $editor.chain().focus().toggleHeading({ level: 1 }).run()}
			>
				H1
			</button>
			<button
				type="button"
				class="{btn($editor.isActive('heading', { level: 2 }))} font-bold"
				aria-label="Heading 2"
				aria-pressed={$editor.isActive('heading', { level: 2 })}
				title="Heading 2"
				onclick={() => $editor.chain().focus().toggleHeading({ level: 2 }).run()}
			>
				H2
			</button>
			<button
				type="button"
				class="{btn($editor.isActive('heading', { level: 3 }))} font-bold"
				aria-label="Heading 3"
				aria-pressed={$editor.isActive('heading', { level: 3 })}
				title="Heading 3"
				onclick={() => $editor.chain().focus().toggleHeading({ level: 3 }).run()}
			>
				H3
			</button>

			<div class="mx-1 h-6 w-px shrink-0 bg-gray-300" aria-hidden="true"></div>

			<button
				type="button"
				class={btn($editor.isActive('bold'))}
				aria-label="Bold"
				aria-pressed={$editor.isActive('bold')}
				title="Bold"
				onclick={() => $editor.chain().focus().toggleBold().run()}
			>
				<Icon icon="mdi:format-bold" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('italic'))}
				aria-label="Italic"
				aria-pressed={$editor.isActive('italic')}
				title="Italic"
				onclick={() => $editor.chain().focus().toggleItalic().run()}
			>
				<Icon icon="mdi:format-italic" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('underline'))}
				aria-label="Underline"
				aria-pressed={$editor.isActive('underline')}
				title="Underline"
				onclick={() => $editor.chain().focus().toggleUnderline().run()}
			>
				<Icon icon="mdi:format-underline" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('strike'))}
				aria-label="Strikethrough"
				aria-pressed={$editor.isActive('strike')}
				title="Strikethrough"
				onclick={() => $editor.chain().focus().toggleStrike().run()}
			>
				<Icon icon="mdi:format-strikethrough" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('code'))}
				aria-label="Inline code"
				aria-pressed={$editor.isActive('code')}
				title="Inline code"
				onclick={() => $editor.chain().focus().toggleCode().run()}
			>
				<Icon icon="mdi:code-tags" width="18" />
			</button>

			<div class="mx-1 h-6 w-px shrink-0 bg-gray-300" aria-hidden="true"></div>

			<button
				type="button"
				class={btn($editor.isActive('bulletList'))}
				aria-label="Bullet list"
				aria-pressed={$editor.isActive('bulletList')}
				title="Bullet list"
				onclick={() => $editor.chain().focus().toggleBulletList().run()}
			>
				<Icon icon="mdi:format-list-bulleted" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('orderedList'))}
				aria-label="Numbered list"
				aria-pressed={$editor.isActive('orderedList')}
				title="Numbered list"
				onclick={() => $editor.chain().focus().toggleOrderedList().run()}
			>
				<Icon icon="mdi:format-list-numbered" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('blockquote'))}
				aria-label="Blockquote"
				aria-pressed={$editor.isActive('blockquote')}
				title="Blockquote"
				onclick={() => $editor.chain().focus().toggleBlockquote().run()}
			>
				<Icon icon="mdi:format-quote-close" width="18" />
			</button>
			<button
				type="button"
				class={btn($editor.isActive('codeBlock'))}
				aria-label="Code block"
				aria-pressed={$editor.isActive('codeBlock')}
				title="Code block"
				onclick={() => $editor.chain().focus().toggleCodeBlock().run()}
			>
				<Icon icon="mdi:code-braces-box" width="18" />
			</button>
			<button
				type="button"
				class={btn(false)}
				aria-label="Insert divider"
				title="Insert divider"
				onclick={() => $editor.chain().focus().setHorizontalRule().run()}
			>
				<Icon icon="mdi:minus" width="18" />
			</button>

			<div class="mx-1 h-6 w-px shrink-0 bg-gray-300" aria-hidden="true"></div>

			<button
				type="button"
				class={btn($editor.isActive('link'))}
				aria-label="Insert or edit link"
				aria-pressed={$editor.isActive('link')}
				aria-expanded={showLinkRow}
				title="Insert or edit link"
				onclick={openLinkRow}
			>
				<Icon icon="mdi:link-variant" width="18" />
			</button>
			{#if $editor.isActive('link')}
				<button
					type="button"
					class={btn(false)}
					aria-label="Remove link"
					title="Remove link"
					onclick={removeLink}
				>
					<Icon icon="mdi:link-variant-off" width="18" />
				</button>
			{/if}
			<button
				type="button"
				class={btn(showImageRow)}
				aria-label={onImageUpload ? 'Upload image' : 'Insert image by URL'}
				aria-expanded={onImageUpload ? undefined : showImageRow}
				title={onImageUpload ? 'Upload image' : 'Insert image by URL'}
				disabled={uploading}
				onclick={handleImageButton}
			>
				{#if uploading}
					<Icon icon="mdi:loading" class="animate-spin" width="18" />
				{:else}
					<Icon icon="mdi:image-plus-outline" width="18" />
				{/if}
			</button>
		</div>

		<!-- Link row (no native prompt) -->
		{#if showLinkRow}
			<div class="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-2 py-2">
				<input
					type="url"
					bind:value={linkValue}
					placeholder="https://rondwell.com or /pricing"
					aria-label="Link URL"
					class="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-base text-[#17161E] outline-none focus:border-[#513BE2] md:text-sm"
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							applyLink();
						}
					}}
				/>
				<button
					type="button"
					class="min-h-[44px] shrink-0 rounded-lg bg-[#513BE2] px-4 text-sm font-semibold text-white hover:opacity-90"
					onclick={applyLink}
				>
					Apply
				</button>
				<button
					type="button"
					class="min-h-[44px] shrink-0 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-[#5F5C6D] hover:bg-gray-50"
					onclick={() => {
						showLinkRow = false;
						linkValue = '';
					}}
				>
					Cancel
				</button>
			</div>
		{/if}

		<!-- Image URL row — fallback when no upload handler was supplied -->
		{#if showImageRow}
			<div class="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-2 py-2">
				<input
					type="url"
					bind:value={imageUrlValue}
					placeholder="https://cdn.example.com/photo.png"
					aria-label="Image URL"
					class="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-base text-[#17161E] outline-none focus:border-[#513BE2] md:text-sm"
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							insertImageUrl();
						}
					}}
				/>
				<button
					type="button"
					class="min-h-[44px] shrink-0 rounded-lg bg-[#513BE2] px-4 text-sm font-semibold text-white hover:opacity-90"
					onclick={insertImageUrl}
				>
					Insert
				</button>
				<button
					type="button"
					class="min-h-[44px] shrink-0 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-[#5F5C6D] hover:bg-gray-50"
					onclick={() => {
						showImageRow = false;
						imageUrlValue = '';
					}}
				>
					Cancel
				</button>
			</div>
		{/if}

		{#if uploading}
			<div
				class="flex items-center gap-2 border-b border-gray-200 bg-[#F3F0FD] px-3 py-2 text-xs font-semibold text-[#513BE2]"
			>
				<Icon icon="mdi:loading" class="animate-spin" width="15" />
				Uploading image…
			</div>
		{/if}
	{/if}

	<!-- Writing surface -->
	<div class="rw-rte-body px-3 py-3 text-[15px] leading-relaxed text-[#3D3A49]">
		<EditorContent editor={$editor} />
	</div>

	{#if $editor}
		{@const plain = $editor.getText({ blockSeparator: '\n' })}
		{@const trimmed = plain.trim()}
		<div
			class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-[#FAF9FC] px-3 py-2 text-[11px] font-medium text-[#5F5C6D]"
		>
			<span>
				{plain.length.toLocaleString()}
				{plain.length === 1 ? 'character' : 'characters'}
				·
				{trimmed ? trimmed.split(/\s+/).length.toLocaleString() : 0}
				{trimmed && trimmed.split(/\s+/).length === 1 ? 'word' : 'words'}
			</span>
			{#if editable && onImageUpload}
				<span class="hidden sm:inline">Drag, drop or paste an image to upload</span>
			{/if}
		</div>
	{/if}

	<input
		type="file"
		accept="image/png,image/jpeg,image/gif,image/webp"
		class="hidden"
		aria-label="Upload an image"
		bind:this={fileInput}
		onchange={handleFileChange}
	/>
</div>

<style>
	:global(.rw-rte .ProseMirror) {
		outline: none;
		min-height: var(--rw-rte-min-h, 240px);
	}
	:global(.rw-rte .ProseMirror p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		color: #9ca3af;
		pointer-events: none;
		float: left;
		height: 0;
	}
	:global(.rw-rte .ProseMirror h1) {
		font-size: 1.5rem;
		font-weight: 700;
		line-height: 1.3;
		color: #17161e;
		margin: 1rem 0 0.5rem;
	}
	:global(.rw-rte .ProseMirror h2) {
		font-size: 1.25rem;
		font-weight: 700;
		line-height: 1.35;
		color: #17161e;
		margin: 0.9rem 0 0.45rem;
	}
	:global(.rw-rte .ProseMirror h3) {
		font-size: 1.08rem;
		font-weight: 600;
		line-height: 1.4;
		color: #17161e;
		margin: 0.8rem 0 0.4rem;
	}
	:global(.rw-rte .ProseMirror p) {
		min-height: 1.1em;
		margin: 0 0 0.7rem;
	}
	:global(.rw-rte .ProseMirror ul) {
		list-style: disc;
		padding-left: 1.5rem;
		margin: 0.3rem 0 0.75rem;
	}
	:global(.rw-rte .ProseMirror ol) {
		list-style: decimal;
		padding-left: 1.5rem;
		margin: 0.3rem 0 0.75rem;
	}
	:global(.rw-rte .ProseMirror li p) {
		margin: 0 0 0.25rem;
	}
	:global(.rw-rte .ProseMirror blockquote) {
		border-left: 3px solid #513be2;
		background-color: #faf9fc;
		border-radius: 0 0.75rem 0.75rem 0;
		padding: 0.65rem 1rem;
		color: #5f5c6d;
		margin: 0.8rem 0;
	}
	:global(.rw-rte .ProseMirror code) {
		background-color: #faf9fc;
		border: 1px solid #e5e7eb;
		border-radius: 0.35rem;
		padding: 0.1rem 0.35rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.85em;
	}
	:global(.rw-rte .ProseMirror pre) {
		background-color: #17161e;
		color: #faf9fc;
		border-radius: 0.75rem;
		padding: 0.9rem 1rem;
		overflow-x: auto;
		margin: 0.8rem 0;
	}
	:global(.rw-rte .ProseMirror pre code) {
		background: transparent;
		border: 0;
		padding: 0;
		color: inherit;
	}
	:global(.rw-rte .ProseMirror hr) {
		border: 0;
		border-top: 1px solid #e5e7eb;
		margin: 1.1rem 0;
	}
	:global(.rw-rte .ProseMirror a) {
		color: #513be2;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	:global(.rw-rte .ProseMirror u) {
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	:global(.rw-rte .ProseMirror img) {
		display: block;
		max-width: 100%;
		height: auto;
		border-radius: 0.85rem;
		border: 1px solid #e5e7eb;
		margin: 0.9rem 0;
	}
	:global(.rw-rte .ProseMirror img.ProseMirror-selectednode) {
		outline: 2px solid #513be2;
		outline-offset: 2px;
	}
</style>
