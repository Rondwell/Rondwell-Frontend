/**
 * `use:modal` — shared dialog behaviour for every overlay in the app.
 *
 * Supplies the four things hand-rolled `fixed inset-0` overlays keep missing:
 *   1. `Escape` closes the top-most modal (nested modals close innermost-first).
 *   2. Background scroll lock that actually holds on iOS Safari.
 *   3. Focus trap — `Tab` / `Shift+Tab` cycle inside the dialog.
 *   4. Focus restoration back to the trigger element on close.
 *
 * It does NOT render markup, so it drops into existing overlays without a
 * rewrite. The canonical overlay shape in this codebase is:
 *
 *   {#if open}
 *     <div
 *       use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy }}
 *       class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"
 *       role="dialog" aria-modal="true" aria-labelledby="thing-title"
 *     >
 *       <!-- click-outside target: a real button, out of the tab order.
 *            `fixed` (not `absolute`) so it still covers the screen when the
 *            overlay itself scrolls a tall panel. -->
 *       <button type="button" data-modal-backdrop tabindex="-1"
 *         class="fixed inset-0 cursor-default" aria-label="Close dialog"
 *         on:click={close}></button>
 *       <div class="relative z-10 …panel…">
 *         <h2 id="thing-title">…</h2> …
 *       </div>
 *     </div>
 *   {/if}
 *
 * The sibling backdrop replaces the old `<div on:click={close}>` wrapper +
 * `<div on:click|stopPropagation role="document">` panel pair, which needed
 * `svelte-ignore a11y_*` suppressions and gave keyboard users nothing.
 *
 * `role` / `aria-modal` are filled in by the action when missing, but set them
 * in markup anyway so SSR output is correct before hydration.
 */

export interface ModalOptions {
	/** Called when the user presses Escape or the action otherwise requests close. */
	onClose?: () => void;
	/** Set false to opt out of Escape-to-close (e.g. a blocking busy state). */
	closeOnEscape?: boolean;
	/** Set false to leave background scrolling alone (e.g. non-blocking popovers). */
	lockScroll?: boolean;
	/** Set false to leave focus where it is (e.g. an anchored menu). */
	trapFocus?: boolean;
	/** Set false to skip returning focus to the trigger on unmount. */
	restoreFocus?: boolean;
	/**
	 * Where to put focus on open: a selector resolved inside the modal, an
	 * element, or `false` to focus the dialog container itself.
	 */
	initialFocus?: string | HTMLElement | false | null;
	/** Pause all behaviour without tearing the action down (e.g. while `busy`). */
	disabled?: boolean;
	/**
	 * Extra CSS selector naming containers outside the dialog where focus is
	 * still legitimate — e.g. a third-party widget that portals itself to
	 * `<body>` and cannot be given `data-modal-focus-exempt`.
	 *
	 * Panels rendered by our own popovers already opt out via that attribute,
	 * so most dialogs never need this.
	 */
	allowOutside?: string;
}

const FOCUSABLE = [
	'a[href]',
	'area[href]',
	'button:not([disabled])',
	'input:not([disabled]):not([type="hidden"])',
	'select:not([disabled])',
	'textarea:not([disabled])',
	'iframe',
	'object',
	'embed',
	'[contenteditable]:not([contenteditable="false"])',
	'[tabindex]:not([tabindex="-1"])',
].join(',');

/** Open modals, innermost last. Only the last one reacts to Escape. */
const stack: HTMLElement[] = [];

/* ---------------------------------------------------------------------- */
/* Background scroll lock (ref-counted so nested modals don't fight)       */
/* ---------------------------------------------------------------------- */

let lockCount = 0;
let savedScrollY = 0;
let savedBody: { overflow: string; position: string; top: string; width: string; paddingRight: string } | null =
	null;

function lockBodyScroll() {
	if (typeof document === 'undefined') return;
	lockCount += 1;
	if (lockCount > 1) return;

	const body = document.body;
	savedScrollY = window.scrollY || window.pageYOffset || 0;
	savedBody = {
		overflow: body.style.overflow,
		position: body.style.position,
		top: body.style.top,
		width: body.style.width,
		paddingRight: body.style.paddingRight,
	};

	// Compensate for the disappearing scrollbar so the page doesn't shift.
	const scrollbar = window.innerWidth - document.documentElement.clientWidth;
	if (scrollbar > 0) {
		const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
		body.style.paddingRight = `${current + scrollbar}px`;
	}

	// `overflow: hidden` alone is ignored by iOS Safari; pinning the body is the
	// only reliable cross-browser lock.
	body.style.overflow = 'hidden';
	body.style.position = 'fixed';
	body.style.top = `-${savedScrollY}px`;
	body.style.width = '100%';
}

function unlockBodyScroll() {
	if (typeof document === 'undefined') return;
	lockCount = Math.max(0, lockCount - 1);
	if (lockCount > 0 || !savedBody) return;

	const body = document.body;
	body.style.overflow = savedBody.overflow;
	body.style.position = savedBody.position;
	body.style.top = savedBody.top;
	body.style.width = savedBody.width;
	body.style.paddingRight = savedBody.paddingRight;
	savedBody = null;

	// Restore the scroll position the fixed-body trick threw away.
	window.scrollTo(0, savedScrollY);
}

/* ---------------------------------------------------------------------- */
/* Focus helpers                                                           */
/* ---------------------------------------------------------------------- */

/**
 * Elements the user can reach with Tab, in DOM order.
 *
 * "Tabbable", not merely "focusable": `tabindex="-1"` elements and the
 * full-bleed `[data-modal-backdrop]` click target are skipped, so the trap
 * cycles through the dialog's real controls instead of parking focus on an
 * invisible overlay.
 */
function focusableWithin(node: HTMLElement): HTMLElement[] {
	return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
		(el) =>
			!el.hasAttribute('disabled') &&
			!el.hasAttribute('data-modal-backdrop') &&
			el.getAttribute('tabindex') !== '-1' &&
			el.getAttribute('aria-hidden') !== 'true' &&
			// offsetParent is null for display:none; also covers detached subtrees.
			(el.offsetParent !== null || el.getClientRects().length > 0)
	);
}

/**
 * Attribute a portalled popover sets on its panel to say "I logically belong to
 * whichever dialog opened me, even though the DOM says otherwise."
 *
 * Needed because `use:portal` moves a panel to `<body>`, which puts it outside
 * the dialog's `node`. Without this, the focus trap treats the panel as "the
 * outside world" and yanks focus straight back into the dialog — which made
 * every `<CustomSelect>` (via `GlassPopover`) and the Add-to-calendar menu
 * impossible to operate inside a modal, checkout included.
 */
const FOCUS_EXEMPT_ATTR = 'data-modal-focus-exempt';

/**
 * Is this element somewhere the focus trap should tolerate, even though it sits
 * outside the dialog subtree?
 *
 * Three cases count as "inside":
 *   - genuinely inside the dialog node;
 *   - inside a portalled panel that opted out via `[data-modal-focus-exempt]`;
 *   - inside a container named by the dialog's own `allowOutside` selector.
 */
function isFocusAllowed(node: HTMLElement, target: Node | null, allowOutside?: string): boolean {
	if (!target) return false;
	if (node.contains(target)) return true;

	const el = target instanceof HTMLElement ? target : (target.parentElement ?? null);
	if (!el) return false;

	if (el.closest(`[${FOCUS_EXEMPT_ATTR}]`)) return true;
	if (allowOutside && el.closest(allowOutside)) return true;

	return false;
}

function resolveInitialFocus(node: HTMLElement, initialFocus: ModalOptions['initialFocus']): HTMLElement | null {
	if (initialFocus === false) return node;
	if (initialFocus instanceof HTMLElement) return initialFocus;
	if (typeof initialFocus === 'string') {
		const found = node.querySelector<HTMLElement>(initialFocus);
		if (found) return found;
	}
	const candidates = focusableWithin(node);
	// Skip a leading full-bleed backdrop button — focusing it means the first
	// Enter press closes the dialog the user just opened.
	const meaningful = candidates.find((el) => !el.hasAttribute('data-modal-backdrop'));
	return meaningful ?? candidates[0] ?? node;
}

/* ---------------------------------------------------------------------- */
/* The action                                                              */
/* ---------------------------------------------------------------------- */

export function modal(node: HTMLElement, options: ModalOptions = {}) {
	let opts: ModalOptions = { ...options };
	let locked = false;
	const previouslyFocused =
		typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
			? document.activeElement
			: null;

	function isTopMost() {
		return stack[stack.length - 1] === node;
	}

	/**
	 * Escape — bubble phase on `document`.
	 *
	 * Bubble, not capture, on purpose: a widget INSIDE the dialog (an open
	 * combobox, a nested menu, a date picker) gets the key first and can claim
	 * it with `event.preventDefault()`, so one Escape collapses the inner popup
	 * instead of throwing away the whole dialog. Stopping propagation here keeps
	 * page-level `<svelte:window onkeydown>` Escape handlers from also firing.
	 */
	function handleEscape(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		if (opts.disabled || opts.closeOnEscape === false) return;
		if (!isTopMost()) return;
		if (event.defaultPrevented || event.isComposing) return;
		event.preventDefault();
		event.stopPropagation();
		opts.onClose?.();
	}

	/**
	 * Tab trap — capture phase on `document`, so a `keydown|stopPropagation`
	 * left on some inner element can't let focus escape the dialog.
	 */
	function handleKeydown(event: KeyboardEvent) {
		if (opts.disabled) return;

		if (event.key === 'Tab' && opts.trapFocus !== false && isTopMost()) {
			const items = focusableWithin(node);
			if (items.length === 0) {
				event.preventDefault();
				node.focus();
				return;
			}
			const first = items[0];
			const last = items[items.length - 1];
			const active = document.activeElement as HTMLElement | null;

			// Focus sitting in a portalled popover that belongs to this dialog is
			// legitimate — let the popover handle Tab itself rather than snapping
			// focus back and making the control unusable.
			if (active && active !== node && isFocusAllowed(node, active, opts.allowOutside) && !node.contains(active)) {
				return;
			}

			if (!node.contains(active)) {
				event.preventDefault();
				(event.shiftKey ? last : first).focus();
				return;
			}
			if (event.shiftKey && active === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && active === last) {
				event.preventDefault();
				first.focus();
			}
		}
	}

	/** Pull focus back if something outside steals it (e.g. a stray autofocus). */
	function handleFocusIn(event: FocusEvent) {
		if (opts.disabled || opts.trapFocus === false || !isTopMost()) return;
		const target = event.target as Node | null;
		if (target && !isFocusAllowed(node, target, opts.allowOutside)) {
			const items = focusableWithin(node);
			(items[0] ?? node).focus();
		}
	}

	function activate() {
		stack.push(node);

		if (!node.hasAttribute('role')) node.setAttribute('role', 'dialog');
		if (!node.hasAttribute('aria-modal')) node.setAttribute('aria-modal', 'true');
		if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');

		if (opts.lockScroll !== false) {
			lockBodyScroll();
			locked = true;
		}

		document.addEventListener('keydown', handleKeydown, true);
		document.addEventListener('keydown', handleEscape);
		document.addEventListener('focusin', handleFocusIn, true);

		if (opts.trapFocus !== false) {
			// Defer a frame so children (and portalled content) have mounted.
			requestAnimationFrame(() => {
				if (!node.isConnected) return;
				if (node.contains(document.activeElement)) return;
				resolveInitialFocus(node, opts.initialFocus)?.focus({ preventScroll: true });
			});
		}
	}

	function deactivate() {
		const i = stack.indexOf(node);
		if (i !== -1) stack.splice(i, 1);

		document.removeEventListener('keydown', handleKeydown, true);
		document.removeEventListener('keydown', handleEscape);
		document.removeEventListener('focusin', handleFocusIn, true);

		if (locked) {
			unlockBodyScroll();
			locked = false;
		}

		if (opts.restoreFocus !== false && previouslyFocused?.isConnected) {
			// Defer so we don't fight whatever Svelte is tearing down this tick.
			requestAnimationFrame(() => previouslyFocused.focus({ preventScroll: true }));
		}
	}

	activate();

	return {
		update(next: ModalOptions = {}) {
			const wasLocking = opts.lockScroll !== false;
			opts = { ...next };
			const nowLocking = opts.lockScroll !== false;

			if (wasLocking !== nowLocking) {
				if (nowLocking && !locked) {
					lockBodyScroll();
					locked = true;
				} else if (!nowLocking && locked) {
					unlockBodyScroll();
					locked = false;
				}
			}
		},
		destroy: deactivate,
	};
}

export default modal;
