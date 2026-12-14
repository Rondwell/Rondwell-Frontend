<script lang="ts">
	import { sanitizeHtml } from '$lib/security/sanitizeHtml';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	interface Props {
		content?: string;
		themeColor?: Color;
		collapsed?: boolean;
		maxHeightPx?: number;
		onImageClick?: (src: string, alt?: string) => void;
		onExpand?: () => void;
	}

	let {
		content = '',
		themeColor = DEFAULT_THEME,
		collapsed = false,
		maxHeightPx = 440,
		onImageClick,
		onExpand
	}: Props = $props();

	let proseEl = $state<HTMLDivElement | null>(null);
	let inlineExpanded = $state(false);
	let isOverflowing = $state(false);

	const htmlContent = $derived(!!content && /<[a-z][\s\S]*>/i.test(content));
	const safeMarkup = $derived(htmlContent ? sanitizeHtml(content) : '');
	const shouldCap = $derived(collapsed && !inlineExpanded);

	function measureOverflow() {
		if (!proseEl || !collapsed) {
			isOverflowing = false;
			return;
		}
		isOverflowing = proseEl.scrollHeight > maxHeightPx + 24;
	}

	$effect(() => {
		// Re-measure whenever content or collapsed state changes.
		void safeMarkup;
		void content;
		void collapsed;

		const el = proseEl;
		if (!el || !collapsed) {
			isOverflowing = false;
			return;
		}

		const raf = requestAnimationFrame(measureOverflow);
		const onImgLoad = () => measureOverflow();
		el.addEventListener('load', onImgLoad, true);

		let ro: ResizeObserver | undefined;
		if (typeof ResizeObserver !== 'undefined') {
			ro = new ResizeObserver(() => measureOverflow());
			ro.observe(el);
		}

		return () => {
			cancelAnimationFrame(raf);
			el.removeEventListener('load', onImgLoad, true);
			ro?.disconnect();
		};
	});

	type ImageZoomHandler = ((src: string, alt?: string) => void) | undefined;

	/**
	 * Delegated image zoom for the rendered body.
	 *
	 * Images arrive through `{@html}`, so they can't carry their own handlers:
	 * one listener on the container catches their clicks. When zoom is wired
	 * up, each image is also made focusable and Enter/Space-operable so the
	 * lightbox isn't mouse-only. Links are native `<a>` elements and are left
	 * alone, as are images inside them (the link owns the keyboard there) and
	 * images marked decorative with `alt=""`.
	 */
	function imageZoom(node: HTMLElement, initial: ImageZoomHandler) {
		let onZoom = initial;

		function imageFrom(target: EventTarget | null): HTMLImageElement | null {
			const img = target instanceof Element ? target.closest('img') : null;
			return img && img.src && node.contains(img) ? img : null;
		}

		function handleClick(e: MouseEvent) {
			const img = imageFrom(e.target);
			if (!img) return;
			e.stopPropagation();
			onZoom?.(img.src, img.alt || undefined);
		}

		function handleKeydown(e: KeyboardEvent) {
			if (!onZoom || (e.key !== 'Enter' && e.key !== ' ')) return;
			const img = imageFrom(e.target);
			if (!img || img.getAttribute('role') !== 'button') return;
			e.preventDefault();
			onZoom(img.src, img.alt || undefined);
		}

		function decorate() {
			for (const img of node.querySelectorAll('img')) {
				const zoomable = !!onZoom && !img.closest('a') && img.getAttribute('alt') !== '';
				if (zoomable) {
					img.tabIndex = 0;
					img.setAttribute('role', 'button');
					img.setAttribute('aria-label', img.alt ? `Enlarge image: ${img.alt}` : 'Enlarge image');
				} else if (img.getAttribute('role') === 'button') {
					img.removeAttribute('tabindex');
					img.removeAttribute('role');
					img.removeAttribute('aria-label');
				}
			}
		}

		node.addEventListener('click', handleClick);
		node.addEventListener('keydown', handleKeydown);
		// `{@html}` swaps the subtree when the content changes.
		const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(decorate);
		observer?.observe(node, { childList: true, subtree: true });
		decorate();

		return {
			update(next: ImageZoomHandler) {
				onZoom = next;
				decorate();
			},
			destroy() {
				node.removeEventListener('click', handleClick);
				node.removeEventListener('keydown', handleKeydown);
				observer?.disconnect();
			}
		};
	}

	function handleExpandClick() {
		if (onExpand) {
			onExpand();
		} else {
			inlineExpanded = true;
		}
	}
</script>

{#if content}
	<div class="relative">
		<div
			bind:this={proseEl}
			use:imageZoom={onImageClick}
			class="rw-community-prose text-[14.5px] leading-[1.7] break-words sm:text-[15px]"
			style={`--rw-text: ${themeColor.text}; --rw-muted: ${themeColor.lightText}; --rw-accent: ${themeColor.button}; --rw-border: ${themeColor.toggle}; --rw-surface: ${themeColor.smallCover}; --rw-bg: ${themeColor.bg}; color: ${themeColor.text}; ${
				shouldCap && isOverflowing ? `max-height: ${maxHeightPx}px; overflow: hidden;` : ''
			}`}
		>
			{#if htmlContent}
				{@html safeMarkup}
			{:else}
				<div class="whitespace-pre-wrap break-words">{content}</div>
			{/if}
		</div>

		{#if shouldCap && isOverflowing}
			<div
				class="pointer-events-none absolute inset-x-0 bottom-0 h-20"
				style={`background: linear-gradient(to bottom, transparent, ${themeColor.cover});`}
			></div>
		{/if}
	</div>

	{#if collapsed && isOverflowing}
		<button
			type="button"
			onclick={handleExpandClick}
			class="mt-2 inline-flex min-h-[34px] items-center gap-1 text-xs font-semibold transition-opacity hover:opacity-80"
			style={`color: ${themeColor.button};`}
		>
			<span>{onExpand ? 'Read full post' : inlineExpanded ? 'Show less' : 'Read full post'}</span>
			<Icon icon="mdi:arrow-right" width="14" />
		</button>
	{/if}
{/if}

<style>
	.rw-community-prose > :global(*:first-child) {
		margin-top: 0;
	}
	.rw-community-prose > :global(*:last-child) {
		margin-bottom: 0;
	}
	.rw-community-prose :global(h1) {
		font-size: 1.35rem;
		font-weight: 700;
		line-height: 1.3;
		letter-spacing: -0.015em;
		margin: 1rem 0 0.5rem;
		color: var(--rw-text);
	}
	.rw-community-prose :global(h2) {
		font-size: 1.15rem;
		font-weight: 700;
		line-height: 1.35;
		letter-spacing: -0.01em;
		margin: 0.9rem 0 0.45rem;
		color: var(--rw-text);
	}
	.rw-community-prose :global(h3),
	.rw-community-prose :global(h4) {
		font-size: 1.02rem;
		font-weight: 600;
		line-height: 1.4;
		margin: 0.75rem 0 0.35rem;
		color: var(--rw-text);
	}
	.rw-community-prose :global(p) {
		margin: 0 0 0.7rem;
		min-height: 1.1em;
		line-height: 1.7;
		color: var(--rw-text);
	}
	.rw-community-prose :global(strong),
	.rw-community-prose :global(b) {
		font-weight: 700;
		color: var(--rw-text);
	}
	.rw-community-prose :global(em),
	.rw-community-prose :global(i) {
		font-style: italic;
	}
	.rw-community-prose :global(u) {
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.rw-community-prose :global(s),
	.rw-community-prose :global(del) {
		text-decoration: line-through;
		opacity: 0.75;
	}
	.rw-community-prose :global(ul) {
		list-style-type: disc;
		padding-left: 1.4rem;
		margin: 0.25rem 0 0.75rem;
	}
	.rw-community-prose :global(ol) {
		list-style-type: decimal;
		padding-left: 1.4rem;
		margin: 0.25rem 0 0.75rem;
	}
	.rw-community-prose :global(li) {
		margin-bottom: 0.3rem;
		line-height: 1.65;
	}
	.rw-community-prose :global(li > p) {
		margin-bottom: 0.25rem;
	}
	.rw-community-prose :global(ul ul),
	.rw-community-prose :global(ol ol),
	.rw-community-prose :global(ul ol),
	.rw-community-prose :global(ol ul) {
		margin: 0.25rem 0;
	}
	.rw-community-prose :global(blockquote) {
		border-left: 3px solid var(--rw-accent);
		background-color: var(--rw-surface);
		border-radius: 0 0.75rem 0.75rem 0;
		padding: 0.65rem 1rem;
		margin: 0.75rem 0;
		color: var(--rw-muted);
	}
	.rw-community-prose :global(blockquote p) {
		margin-bottom: 0;
		color: var(--rw-muted);
	}
	.rw-community-prose :global(code) {
		background-color: var(--rw-surface);
		border: 1px solid var(--rw-border);
		border-radius: 0.35rem;
		padding: 0.1rem 0.35rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.85em;
	}
	.rw-community-prose :global(pre) {
		background-color: var(--rw-bg);
		border: 1px solid var(--rw-border);
		border-radius: 0.75rem;
		padding: 0.85rem 1rem;
		overflow-x: auto;
		margin: 0.75rem 0;
		font-size: 0.84rem;
		line-height: 1.55;
	}
	.rw-community-prose :global(pre code) {
		background: transparent;
		border: 0;
		padding: 0;
		font-size: inherit;
	}
	.rw-community-prose :global(hr) {
		border: 0;
		border-top: 1px solid var(--rw-border);
		margin: 1rem 0;
	}
	.rw-community-prose :global(a) {
		color: var(--rw-accent);
		text-decoration: underline;
		text-underline-offset: 2px;
		word-break: break-word;
	}
	.rw-community-prose :global(table) {
		width: 100%;
		border-collapse: collapse;
		margin: 0.8rem 0;
		font-size: 0.9em;
	}
	.rw-community-prose :global(th),
	.rw-community-prose :global(td) {
		border-bottom: 1px solid var(--rw-border);
		padding: 0.5rem 0.65rem;
		text-align: left;
	}
	.rw-community-prose :global(th) {
		font-weight: 700;
		font-size: 0.8em;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--rw-muted);
	}
	.rw-community-prose :global(img) {
		display: block;
		max-width: 100%;
		max-height: 460px;
		width: auto;
		height: auto;
		object-fit: contain;
		border-radius: 0.85rem;
		border: 1px solid var(--rw-border);
		margin: 0.85rem 0;
		cursor: zoom-in;
		transition: transform 0.15s ease, box-shadow 0.15s ease;
	}
	.rw-community-prose :global(img:hover) {
		box-shadow: 0 8px 24px rgba(17, 15, 28, 0.1);
	}
	.rw-community-prose :global(img[role='button']:focus-visible) {
		outline: 2px solid var(--rw-accent);
		outline-offset: 2px;
	}
</style>
