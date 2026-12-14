<script lang="ts">
	/**
	 * "Add to calendar" — a themed split button with a provider menu.
	 *
	 * ── Design notes ────────────────────────────────────────────────────────
	 *
	 * Takes its colours from the event's resolved theme tokens (`cover`,
	 * `toggle`, `text`, `lightText`) exactly like the rest of the event page, so
	 * it sits inside a themed page rather than on top of it. The provider rows
	 * use each vendor's own glyph at 18px — recognisable, but small enough that
	 * four different brand colours in a list still read as one menu.
	 *
	 * Interaction follows the existing dropdowns in this app: click to open,
	 * click-outside and Escape to close, and the trigger keeps focus so a
	 * keyboard user lands back where they started. The menu is a real
	 * `role="menu"` with `menuitem` children, because an attendee using a screen
	 * reader is exactly the person most likely to want a calendar reminder.
	 *
	 * ── Why Apple/ICS is the first row ──────────────────────────────────────
	 *
	 * It is the only option that carries the reminders and the join link, since
	 * the hosted deep links cannot express a `VALARM` or a conference property.
	 * It is also the one that works on a phone, which is where calendar entries
	 * actually get used.
	 */
	import Icon from '@iconify/svelte';
	import { onDestroy, tick } from 'svelte';
	import { browser } from '$app/environment';
	import {
		downloadIcs,
		getCalendarLinks,
		icsFileName,
		type CalendarLinks
	} from '$lib/services/calendar.services';
	import { toast } from '$lib/stores/toast.store';
	import { modal } from '$lib/actions/modal';
	import { listNav, portal } from '$lib/utils/portal';

	export let eventId: string;
	export let eventTitle = 'Event';
	/** Resolved theme tokens from the host page. */
	export let themeColor: {
		cover: string;
		smallCover: string;
		toggle: string;
		text: string;
		lightText: string;
		button: string;
		buttonText: string;
	};
	/** `solid` for a primary CTA, `ghost` to sit quietly beside one. */
	export let variant: 'solid' | 'ghost' = 'ghost';
	export let fullWidth = false;
	/** Horizontal anchor alignment on non-mobile viewports; `'auto'` chooses whichever side stays inside the viewport. */
	export let align: 'auto' | 'start' | 'end' = 'auto';
	/** Shown instead of the default label. */
	export let label = 'Add to calendar';

	let open = false;
	let loading = false;
	let links: CalendarLinks | null = null;
	let triggerEl: HTMLButtonElement | null = null;
	let menuEl: HTMLDivElement | null = null;
	/** Portaled host for the menu (and, as a sheet, its backdrop). */
	let hostEl: HTMLDivElement | null = null;
	let isSheet = false;
	let positionStyle = '';
	let resizeObserver: ResizeObserver | null = null;
	let rafId = 0;

	const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

	type Provider = {
		id: keyof CalendarLinks | 'ics' | 'icsPerDay';
		label: string;
		hint?: string;
		icon: string;
		color: string;
	};

	const PROVIDERS: Provider[] = [
		{
			id: 'ics',
			label: 'Apple Calendar & others',
			hint: 'Includes reminders',
			icon: 'mdi:calendar-heart',
			color: '#111111'
		},
		{ id: 'google', label: 'Google Calendar', icon: 'logos:google-calendar', color: '#4285F4' },
		{ id: 'outlook', label: 'Outlook.com', icon: 'logos:microsoft-icon', color: '#0078D4' },
		{
			id: 'office365',
			label: 'Outlook (work or school)',
			icon: 'logos:microsoft-icon',
			color: '#0078D4'
		},
		{ id: 'yahoo', label: 'Yahoo Calendar', icon: 'logos:yahoo', color: '#6001D2' }
	];

	/**
	 * Links are fetched on first open rather than on mount.
	 *
	 * The event page already makes several calls on load, and most visitors never
	 * open this menu — fetching eagerly would add a request to every page view to
	 * serve a minority of them.
	 */
	async function ensureLinks() {
		if (links || loading) return;
		loading = true;
		links = await getCalendarLinks(eventId);
		loading = false;
		if (open) {
			await tick();
			measure();
		}
	}

	async function toggle() {
		// Decide sheet vs anchored menu before mounting, so the host opens with
		// the right modal behaviour instead of switching a frame later.
		if (!open && browser) isSheet = window.innerWidth < 640;
		open = !open;
		if (open) await ensureLinks();
	}

	function close() {
		open = false;
		triggerEl?.focus();
	}

	function measure() {
		if (!open || !browser) return;

		const vw = window.innerWidth;
		const vh = window.innerHeight;

		isSheet = vw < 640;
		if (isSheet) {
			positionStyle = '';
			return;
		}

		if (!triggerEl) return;
		const rect = triggerEl.getBoundingClientRect();

		const hardMax = Math.max(220, vw - 24);
		const width = fullWidth
			? clamp(rect.width, Math.min(268, hardMax), Math.min(380, hardMax))
			: clamp(menuEl?.offsetWidth || 268, Math.min(268, hardMax), Math.min(320, hardMax));

		const offset = 8;
		const spaceBelow = vh - rect.bottom - offset - 12;
		const spaceAbove = rect.top - offset - 12;
		const estimatedHeight = menuEl?.scrollHeight || 310;
		const placeBottom = spaceBelow >= Math.min(estimatedHeight, 320) || spaceBelow >= spaceAbove;
		const maxH = clamp(placeBottom ? spaceBelow : spaceAbove, 180, 420);

		let left =
			align === 'end'
				? rect.right - width
				: align === 'start'
					? rect.left
					: rect.left + width <= vw - 12
						? rect.left
						: rect.right - width;
		left = clamp(left, 12, Math.max(12, vw - width - 12));

		const vertical = placeBottom
			? `top:${Math.round(rect.bottom + offset)}px;`
			: `bottom:${Math.round(vh - rect.top + offset)}px;`;

		positionStyle = `left:${Math.round(left)}px;${vertical}width:${Math.round(width)}px;max-height:${Math.round(maxH)}px;`;
	}

	function scheduleMeasure() {
		if (rafId) return;
		rafId = requestAnimationFrame(() => {
			rafId = 0;
			measure();
		});
	}

	async function choose(provider: Provider) {
		// The ICS path streams through `fetch` so the viewer's Authorization
		// header is attached — that header is what decides whether the file
		// contains the join link.
		if (provider.id === 'ics' || provider.id === 'icsPerDay') {
			const ok = await downloadIcs(
				eventId,
				icsFileName(eventTitle),
				provider.id === 'icsPerDay'
			);
			if (!ok) {
				toast.error('Could not build the calendar file. Try Google or Outlook instead.');
				return;
			}
			toast.success('Added to your downloads — open it to save the event.');
			open = false;
			return;
		}

		const href = links?.[provider.id as keyof CalendarLinks];
		if (typeof href !== 'string' || !href) {
			toast.error('That calendar is unavailable right now.');
			return;
		}
		// `noopener` on a user-triggered new tab: without it the opened page can
		// reach back through `window.opener`.
		window.open(href, '_blank', 'noopener,noreferrer');
		open = false;
	}

	function onDocumentPointerDown(event: PointerEvent) {
		if (!open) return;
		const target = event.target as Node | null;
		// The sheet backdrop closes on its own click. Closing here, on
		// pointerdown, removed it before the click landed, so the tap fell
		// through to whatever was underneath.
		if (!target || hostEl?.contains(target) || triggerEl?.contains(target)) return;
		open = false;
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && open) {
			event.stopPropagation();
			close();
		}
	}

	function attach() {
		if (!browser) return;
		window.addEventListener('scroll', scheduleMeasure, true);
		window.addEventListener('resize', scheduleMeasure);
		document.addEventListener('pointerdown', onDocumentPointerDown, true);
		window.addEventListener('keydown', onKeydown, true);

		if ('ResizeObserver' in window) {
			resizeObserver = new ResizeObserver(scheduleMeasure);
			if (triggerEl) resizeObserver.observe(triggerEl);
			if (menuEl) resizeObserver.observe(menuEl);
		}
	}

	function detach() {
		if (!browser) return;
		window.removeEventListener('scroll', scheduleMeasure, true);
		window.removeEventListener('resize', scheduleMeasure);
		document.removeEventListener('pointerdown', onDocumentPointerDown, true);
		window.removeEventListener('keydown', onKeydown, true);
		resizeObserver?.disconnect();
		resizeObserver = null;
		if (rafId) {
			cancelAnimationFrame(rafId);
			rafId = 0;
		}
	}

	$: if (browser) {
		// Listeners attach only while the menu is open, so a page with several of
		// these does not carry global listeners per instance.
		if (open) {
			tick().then(() => {
				if (!open) return;
				measure();
				detach();
				attach();
				requestAnimationFrame(measure);
			});
		} else {
			detach();
			positionStyle = '';
		}
	}

	onDestroy(detach);
</script>

<div class="relative {fullWidth ? 'w-full' : 'inline-block'}">
	<button
		bind:this={triggerEl}
		type="button"
		on:click={toggle}
		aria-haspopup="menu"
		aria-expanded={open}
		class="group flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold
		       transition-all duration-200 active:scale-[0.98] {fullWidth ? 'w-full' : ''}"
		style={variant === 'solid'
			? `background-color:${themeColor.button};color:${themeColor.buttonText};`
			: `background-color:${themeColor.smallCover};color:${themeColor.text};border:1px solid ${themeColor.toggle};`}
	>
		<Icon icon="mdi:calendar-plus-outline" class="text-[18px]" />
		<span>{label}</span>
		<Icon
			icon="mdi:chevron-down"
			class="text-[16px] transition-transform duration-200 {open ? 'rotate-180' : ''}"
		/>
	</button>

	{#if open}
		<!--
			Portaled to <body> so parent overflow-hidden cards, registration modals,
			and narrow mobile columns never clip the menu. On viewports < 640px it
			becomes a safe-area-aware bottom sheet; on larger screens it anchors to
			the trigger and clamps cleanly inside the viewport.

			`use:modal` puts the open menu on top of the modal stack, so a host
			dialog (the registration modal) stops pulling focus back out of this
			portaled menu. As a sheet it is also a real modal: the page behind is
			scroll-locked and Tab stays inside. Escape is handled by `onKeydown`.
		-->
		<div
			bind:this={hostEl}
			use:portal
			use:modal={{
				lockScroll: isSheet,
				trapFocus: isSheet,
				closeOnEscape: false,
				restoreFocus: false
			}}
			class={isSheet ? 'fixed inset-0 z-[1000]' : 'contents'}
			role={isSheet ? 'dialog' : 'presentation'}
			aria-modal={isSheet ? 'true' : 'false'}
			aria-label={isSheet ? 'Add to calendar' : undefined}
		>
		{#if isSheet}
			<button
				type="button"
				data-modal-backdrop
				tabindex="-1"
				aria-label="Close calendar menu"
				class="fixed inset-0 cursor-default bg-black/35 backdrop-blur-[2px]"
				on:click={close}
			></button>
		{/if}
		<div
			bind:this={menuEl}
			use:listNav
			role="menu"
			aria-label="Choose a calendar"
			class={isSheet
				? 'fixed inset-x-3 bottom-3 z-[1000] mx-auto flex max-w-[420px] flex-col overflow-hidden rounded-2xl border shadow-2xl ring-1 ring-black/10'
				: 'fixed z-[1000] flex flex-col overflow-y-auto rounded-2xl border shadow-xl ring-1 ring-black/5 backdrop-blur-sm'}
			style="background-color:{themeColor.cover};border-color:{themeColor.toggle};{isSheet
				? 'margin-bottom:env(safe-area-inset-bottom,0px);max-height:min(78vh,460px);'
				: positionStyle || 'left:-9999px;top:0;opacity:0;min-width:268px;'}"
		>
			{#if isSheet}
				<div
					class="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full"
					style="background-color:{themeColor.toggle};"
					aria-hidden="true"
				></div>
			{/if}

			<div class="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-3">
				<div
					class="text-[11px] font-semibold uppercase tracking-wider"
					style="color:{themeColor.lightText};"
				>
					Add this event to
				</div>
				{#if isSheet}
					<button
						type="button"
						on:click={close}
						aria-label="Close calendar menu"
						class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full transition-opacity hover:opacity-75"
						style="background-color:{themeColor.smallCover};color:{themeColor.text};"
					>
						<Icon icon="mdi:close" class="text-[18px]" />
					</button>
				{/if}
			</div>

			<div class="overflow-y-auto pb-2">
				{#if loading}
					<!-- Skeleton rows rather than a spinner: the menu keeps its final
					     height, so the list does not jump when the links arrive. -->
					{#each Array(3) as _, i (i)}
						<div class="flex items-center gap-3 px-4 py-2.5">
							<div
								class="h-[18px] w-[18px] animate-pulse rounded"
								style="background-color:{themeColor.smallCover};"
							></div>
							<div
								class="h-3 flex-1 animate-pulse rounded"
								style="background-color:{themeColor.smallCover};"
							></div>
						</div>
					{/each}
				{:else}
					{#each PROVIDERS as provider (provider.id)}
						{@const unavailable =
							provider.id !== 'ics' && !links?.[provider.id as keyof CalendarLinks]}
						<button
							type="button"
							role="menuitem"
							data-option
							disabled={unavailable}
							on:click={() => choose(provider)}
							class="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors
							       disabled:cursor-not-allowed disabled:opacity-40 {isSheet ? 'min-h-[48px]' : ''}"
							style="color:{themeColor.text};"
							on:mouseenter={(e) =>
								(e.currentTarget.style.backgroundColor = themeColor.smallCover)}
							on:mouseleave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
							on:focus={(e) => (e.currentTarget.style.backgroundColor = themeColor.smallCover)}
							on:blur={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
						>
							<Icon icon={provider.icon} class="shrink-0 text-[18px]" />
							<span class="flex-1 leading-tight">
								{provider.label}
								{#if provider.hint}
									<span class="block text-[11px]" style="color:{themeColor.lightText};">
										{provider.hint}
									</span>
								{/if}
							</span>
						</button>
					{/each}

					{#if links?.isMultiDay && links?.icsPerDay}
						<div class="border-t" style="border-color:{themeColor.toggle};">
							<button
								type="button"
								role="menuitem"
								data-option
								on:click={() => choose({ ...PROVIDERS[0], id: 'icsPerDay' })}
								class="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors {isSheet
									? 'min-h-[48px]'
									: ''}"
								style="color:{themeColor.text};"
								on:mouseenter={(e) =>
									(e.currentTarget.style.backgroundColor = themeColor.smallCover)}
								on:mouseleave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
								on:focus={(e) =>
									(e.currentTarget.style.backgroundColor = themeColor.smallCover)}
								on:blur={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
							>
								<Icon icon="mdi:calendar-multiple" class="shrink-0 text-[18px]" />
								<span class="flex-1 leading-tight">
									Each day separately
									<span class="block text-[11px]" style="color:{themeColor.lightText};">
										One entry per day instead of one long block
									</span>
								</span>
							</button>
						</div>
					{/if}

					{#if !links}
						<!-- The link request failed (the service returns null), which is why
						     the hosted calendars above are greyed out. Say so, and retry. -->
						<div class="border-t" style="border-color:{themeColor.toggle};">
							<button
								type="button"
								role="menuitem"
								data-option
								on:click={ensureLinks}
								class="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors {isSheet
									? 'min-h-[48px]'
									: ''}"
								style="color:{themeColor.text};"
								on:mouseenter={(e) =>
									(e.currentTarget.style.backgroundColor = themeColor.smallCover)}
								on:mouseleave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
								on:focus={(e) =>
									(e.currentTarget.style.backgroundColor = themeColor.smallCover)}
								on:blur={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
							>
								<Icon icon="mdi:refresh" class="shrink-0 text-[18px]" />
								<span class="flex-1 leading-tight">
									Try loading the other calendars again
									<span class="block text-[11px]" style="color:{themeColor.lightText};">
										Google, Outlook and Yahoo links didn’t load
									</span>
								</span>
							</button>
						</div>
					{/if}
				{/if}
			</div>
		</div>
		</div>
	{/if}
</div>
