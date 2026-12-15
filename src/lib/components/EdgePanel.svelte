<!--
	EdgePanel — a Samsung-style edge panel for contextual help.

	A slim handle lives on the right edge of every marketing page. Tapping it (or
	dragging it left) opens a side sheet with a demo CTA, the three support
	shortcuts people actually ask for, and the Help Center articles relevant to
	the route the visitor is currently on.

	Legacy Svelte 4 syntax on purpose: this component reads `$page` from
	`$app/stores` and drives several `$:` derivations off it, so it stays
	consistent with the marketing pages it is mounted beside. No runes here.
-->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import { modal } from '$lib/actions/modal';
	import { articlesForPath, type HelpArticle } from '$lib/content/helpCenter';
	import { trackCta } from '$lib/services/track.services';

	const SEEN_KEY = 'rw_edge_seen';
	const OPEN_DRAG_PX = 40;
	const CLOSE_DRAG_PX = 80;
	const SLIDE_MS = 260;
	const TITLE_ID = 'rw-edge-panel-title';
	const PANEL_ID = 'rw-edge-panel';

	const shortcuts = [
		{ href: '/help-center', label: 'Help Center', icon: 'solar:book-bookmark-bold-duotone', aria: 'Open the Help Center' },
		{ href: '/contact', label: 'Contact', icon: 'solar:chat-round-dots-bold-duotone', aria: 'Contact Rondwell support' },
		{ href: '/faq', label: 'FAQ', icon: 'solar:question-circle-bold-duotone', aria: 'Read frequently asked questions' },
	];

	let open = false;
	/** Drives the slide-in transform once the panel has mounted. */
	let shown = false;
	let pulse = false;
	let closeTimer: ReturnType<typeof setTimeout> | null = null;
	let pulseTimer: ReturnType<typeof setTimeout> | null = null;

	/** Pointer-drag state for the handle (drag left to open). */
	let handleDragging = false;
	let handleStartX = 0;
	let handleStartY = 0;
	let suppressNextClick = false;

	/** Pointer-drag state for the open panel (drag right to close). */
	let panelTracking = false;
	let panelCaptured = false;
	let panelStartX = 0;
	let panelStartY = 0;
	let dragX = 0;

	$: path = $page.url.pathname;
	$: hidden = /^\/(hq|embed|auth)(\/|$)/i.test(path);
	$: articles = articlesForPath(path) as HelpArticle[];
	$: dragging = panelCaptured;
	$: panelTransform = panelCaptured
		? `translateX(${dragX}px)`
		: shown
			? 'translateX(0px)'
			: 'translateX(110%)';

	function reducedMotion(): boolean {
		if (!browser || typeof window.matchMedia !== 'function') return false;
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	function markSeen() {
		pulse = false;
		if (pulseTimer) {
			clearTimeout(pulseTimer);
			pulseTimer = null;
		}
		if (!browser) return;
		try {
			window.localStorage.setItem(SEEN_KEY, '1');
		} catch {
			/* private mode / storage disabled — the hint simply shows again */
		}
	}

	function openPanel() {
		if (open) return;
		if (closeTimer) {
			clearTimeout(closeTimer);
			closeTimer = null;
		}
		markSeen();
		dragX = 0;
		open = true;
		if (reducedMotion()) {
			shown = true;
			return;
		}
		shown = false;
		// Two frames: one for the node to mount, one for the browser to paint the
		// off-screen start position so the transition actually runs.
		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				if (open) shown = true;
			});
		});
	}

	function close() {
		if (!open) return;
		shown = false;
		dragX = 0;
		panelTracking = false;
		panelCaptured = false;
		if (reducedMotion()) {
			open = false;
			return;
		}
		if (closeTimer) clearTimeout(closeTimer);
		closeTimer = setTimeout(() => {
			open = false;
			closeTimer = null;
		}, SLIDE_MS);
	}

	function toggle() {
		if (suppressNextClick) {
			suppressNextClick = false;
			return;
		}
		if (open) close();
		else openPanel();
	}

	function releaseCapture(event: PointerEvent) {
		const target = event.currentTarget as HTMLElement | null;
		if (!target || typeof target.releasePointerCapture !== 'function') return;
		try {
			if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
		} catch {
			/* pointer already released */
		}
	}

	/* ---- handle: drag left past 40px to open ---- */

	function onHandlePointerDown(event: PointerEvent) {
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		handleDragging = true;
		handleStartX = event.clientX;
		handleStartY = event.clientY;
		const target = event.currentTarget as HTMLElement | null;
		try {
			target?.setPointerCapture?.(event.pointerId);
		} catch {
			/* capture unsupported — plain move tracking still works */
		}
	}

	function onHandlePointerMove(event: PointerEvent) {
		if (!handleDragging || open) return;
		const dx = event.clientX - handleStartX;
		const dy = event.clientY - handleStartY;
		if (dx <= -OPEN_DRAG_PX && Math.abs(dx) > Math.abs(dy)) {
			handleDragging = false;
			suppressNextClick = true;
			releaseCapture(event);
			openPanel();
		}
	}

	function onHandlePointerUp(event: PointerEvent) {
		if (!handleDragging) return;
		handleDragging = false;
		releaseCapture(event);
	}

	function onHandlePointerCancel(event: PointerEvent) {
		handleDragging = false;
		suppressNextClick = false;
		releaseCapture(event);
	}

	/* ---- open panel: drag right past 80px to close ---- */

	function onPanelPointerDown(event: PointerEvent) {
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		panelTracking = true;
		panelCaptured = false;
		panelStartX = event.clientX;
		panelStartY = event.clientY;
		dragX = 0;
	}

	function onPanelPointerMove(event: PointerEvent) {
		if (!panelTracking) return;
		const dx = event.clientX - panelStartX;
		const dy = event.clientY - panelStartY;
		if (!panelCaptured) {
			// Only claim the gesture once it is clearly a horizontal swipe, so taps
			// on links and vertical scrolling inside the panel keep working.
			if (dx < 12 || Math.abs(dx) <= Math.abs(dy)) return;
			panelCaptured = true;
			const target = event.currentTarget as HTMLElement | null;
			try {
				target?.setPointerCapture?.(event.pointerId);
			} catch {
				/* capture unsupported */
			}
		}
		dragX = Math.max(0, dx);
	}

	function onPanelPointerUp(event: PointerEvent) {
		if (!panelTracking) return;
		const wasDragging = panelCaptured;
		const travelled = dragX;
		panelTracking = false;
		panelCaptured = false;
		if (wasDragging) releaseCapture(event);
		if (wasDragging && travelled >= CLOSE_DRAG_PX) close();
		else dragX = 0;
	}

	function onPanelPointerCancel(event: PointerEvent) {
		if (panelCaptured) releaseCapture(event);
		panelTracking = false;
		panelCaptured = false;
		dragX = 0;
	}

	function onDemoClick() {
		// Fired before navigation on purpose: the tracker uses sendBeacon, which
		// survives the page change.
		try {
			trackCta('request_demo_click', path);
		} catch {
			/* analytics must never block the CTA */
		}
		close();
	}

	onMount(() => {
		let seen = true;
		try {
			seen = window.localStorage.getItem(SEEN_KEY) === '1';
		} catch {
			seen = true;
		}
		if (!seen && !reducedMotion()) {
			pulse = true;
			pulseTimer = setTimeout(() => {
				pulse = false;
				pulseTimer = null;
			}, 6000);
		}
	});

	onDestroy(() => {
		if (closeTimer) clearTimeout(closeTimer);
		if (pulseTimer) clearTimeout(pulseTimer);
	});
</script>

{#if !hidden}
	<!-- Handle: a real button, so click, Enter and Space all open the panel. -->
	<button
		type="button"
		class="edge-handle group fixed right-0 top-1/2 z-40 flex h-24 w-[26px] -translate-y-1/2 flex-col items-center justify-center gap-[5px] rounded-l-2xl border border-r-0 border-white/60 bg-white/70 shadow-[0_8px_28px_-10px_rgba(23,22,30,0.45)] backdrop-blur-md transition-all duration-200 hover:w-[32px] hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2] focus-visible:ring-offset-2"
		class:edge-pulse={pulse && !open}
		aria-label="Open quick help panel"
		aria-expanded={open}
		aria-controls={PANEL_ID}
		on:click={toggle}
		on:pointerdown={onHandlePointerDown}
		on:pointermove={onHandlePointerMove}
		on:pointerup={onHandlePointerUp}
		on:pointercancel={onHandlePointerCancel}
	>
		<span
			class="pointer-events-none absolute left-[3px] top-1/2 h-12 w-[3px] -translate-y-1/2 rounded-full bg-gradient-to-b from-[#DB3E6C] via-[#AB46DD] to-[#513BE2]"
			aria-hidden="true"
		></span>
		<span class="pointer-events-none h-[2px] w-[9px] rounded-full bg-[#7A7787]/70 transition-colors group-hover:bg-[#513BE2]" aria-hidden="true"></span>
		<span class="pointer-events-none h-[2px] w-[9px] rounded-full bg-[#7A7787]/70 transition-colors group-hover:bg-[#513BE2]" aria-hidden="true"></span>
		<span class="pointer-events-none h-[2px] w-[9px] rounded-full bg-[#7A7787]/70 transition-colors group-hover:bg-[#513BE2]" aria-hidden="true"></span>
	</button>

	{#if open}
		<div
			use:modal={{ onClose: close, initialFocus: '[data-edge-first]', lockScroll: false }}
			class="fixed inset-0 z-50 flex items-center justify-end"
			role="dialog"
			aria-modal="true"
			aria-labelledby={TITLE_ID}
		>
			<!-- Click-outside target: a real button, kept out of the tab order. -->
			<button
				type="button"
				data-modal-backdrop
				tabindex="-1"
				aria-label="Close quick help panel"
				class="fixed inset-0 cursor-default bg-black/20 backdrop-blur-[2px] transition-opacity duration-200"
				class:opacity-0={!shown}
				on:click={close}
			></button>

			<div
				id={PANEL_ID}
				class="edge-panel relative z-10 mr-3 flex max-h-[85vh] w-[calc(100vw-48px)] max-w-[360px] flex-col overflow-y-auto rounded-3xl border border-white/70 bg-white/95 p-4 shadow-[0_24px_60px_-18px_rgba(23,22,30,0.45)] backdrop-blur-xl sm:w-[320px]"
				style="transform: {panelTransform}; {dragging ? 'transition: none;' : ''}"
				on:pointerdown={onPanelPointerDown}
				on:pointermove={onPanelPointerMove}
				on:pointerup={onPanelPointerUp}
				on:pointercancel={onPanelPointerCancel}
			>
				<!-- 1. Header -->
				<div class="flex items-start justify-between gap-2">
					<div>
						<h2 id={TITLE_ID} class="text-base font-semibold text-[#17161E]">Need a hand?</h2>
						<p class="mt-0.5 text-xs text-[#7A7787]">Answers and a human, one tap away.</p>
					</div>
					<button
						type="button"
						class="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#5F5C6D] transition hover:bg-[#FAF9FC] hover:text-[#17161E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2]"
						aria-label="Close quick help panel"
						on:click={close}
					>
						<Icon icon="solar:close-circle-linear" class="h-5 w-5" />
					</button>
				</div>

				<!-- 2. Primary CTA -->
				<a
					href="/request-demo"
					data-edge-first
					class="mt-4 flex min-h-[44px] items-center gap-3 rounded-2xl bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] px-4 py-3 text-white no-underline shadow-lg transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2] focus-visible:ring-offset-2"
					on:click={onDemoClick}
				>
					<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20" aria-hidden="true">
						<Icon icon="solar:magic-stick-3-bold-duotone" class="h-5 w-5" />
					</span>
					<span class="min-w-0 flex-1">
						<span class="block text-sm font-semibold leading-tight">Book a demo</span>
						<span class="block truncate text-xs text-white/85">Talk to our team</span>
					</span>
					<Icon icon="solar:alt-arrow-right-linear" class="ml-auto h-4 w-4 shrink-0" aria-hidden="true" />
				</a>

				<!-- 3. Shortcuts -->
				<div class="mt-4 grid grid-cols-3 gap-2">
					{#each shortcuts as shortcut (shortcut.href)}
						<a
							href={shortcut.href}
							aria-label={shortcut.aria}
							class="flex min-h-[44px] flex-col items-center gap-1.5 rounded-2xl border border-[#17161E]/5 bg-[#FAF9FC] px-2 py-3 no-underline transition hover:-translate-y-0.5 hover:border-[#513BE2]/30 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2]"
							on:click={close}
						>
							<span class="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#513BE2] shadow-sm" aria-hidden="true">
								<Icon icon={shortcut.icon} class="h-[18px] w-[18px]" />
							</span>
							<span class="text-[11px] font-medium leading-tight text-[#3D3A49]">{shortcut.label}</span>
						</a>
					{/each}
				</div>

				<!-- 4. Contextual articles -->
				<div class="mt-5">
					<h3 class="text-[11px] font-semibold uppercase tracking-wider text-[#7A7787]">
						Relevant to this page
					</h3>
					<ul class="mt-2 flex flex-col gap-2">
						{#each articles as article (article.slug)}
							<li>
								<a
									href={article.href}
									class="flex min-h-[44px] items-start gap-3 rounded-2xl border border-[#17161E]/5 bg-white px-3 py-2.5 no-underline transition hover:border-[#513BE2]/30 hover:bg-[#FAF9FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2]"
									on:click={close}
								>
									<span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FAF9FC] text-[#AB46DD]" aria-hidden="true">
										<Icon icon={article.icon ?? 'solar:document-text-bold-duotone'} class="h-4 w-4" />
									</span>
									<span class="min-w-0">
										<span class="block text-[13px] font-semibold leading-snug text-[#17161E]">{article.title}</span>
										<span class="edge-clamp-2 mt-0.5 block text-[11px] leading-snug text-[#5F5C6D]">{article.excerpt}</span>
									</span>
								</a>
							</li>
						{/each}
					</ul>
				</div>

				<!-- 5. Footer -->
				<p class="mt-4 border-t border-[#17161E]/5 pt-3 text-[11px] text-[#7A7787]">
					Still stuck?
					<a
						href="mailto:info@rondwell.com"
						class="font-semibold text-[#513BE2] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2]"
					>
						info@rondwell.com
					</a>
				</p>
			</div>
		</div>
	{/if}
{/if}

<style>
	.edge-handle {
		touch-action: pan-y;
	}

	.edge-panel {
		touch-action: pan-y;
		transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
		overscroll-behavior: contain;
	}

	.edge-clamp-2 {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}

	/* One gentle nudge on a visitor's first ever page, then it stays calm. */
	.edge-pulse {
		animation: edge-pulse 2.4s cubic-bezier(0.22, 1, 0.36, 1) 2;
	}

	@keyframes edge-pulse {
		0%,
		100% {
			transform: translate(0, -50%);
			box-shadow: 0 8px 28px -10px rgba(23, 22, 30, 0.45);
		}
		35% {
			transform: translate(-6px, -50%);
			box-shadow: 0 10px 34px -8px rgba(81, 59, 226, 0.5);
		}
		70% {
			transform: translate(0, -50%);
			box-shadow: 0 8px 28px -10px rgba(23, 22, 30, 0.45);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.edge-panel,
		.edge-handle {
			transition: none !important;
			animation: none !important;
		}
		.edge-pulse {
			animation: none !important;
		}
	}
</style>
