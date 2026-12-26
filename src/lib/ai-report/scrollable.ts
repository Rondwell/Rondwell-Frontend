/**
 * `use:scrollableRegion` — make an element a keyboard-reachable scroll region,
 * but only while it actually scrolls.
 *
 * WCAG 2.1.1 requires that anything scrollable by mouse or touch is also
 * operable from the keyboard, which for a plain overflow container means a tab
 * stop. Writing `tabindex="0"` in the markup would satisfy that and introduce
 * two problems of its own:
 *
 *   1. a table that fits its container becomes an empty tab stop — a keyboard
 *      user tabs onto something with nothing to do and no visible purpose;
 *   2. Svelte's `a11y_no_noninteractive_tabindex` rule fires, and silencing it
 *      with `svelte-ignore` is exactly what `scripts/check-a11y-suppressions.mjs`
 *      exists to prevent.
 *
 * Measuring instead resolves both. The attributes appear when the content
 * overflows and are removed when it stops, so the tab order always reflects
 * what is really on screen.
 */
export function scrollableRegion(node: HTMLElement, label = 'Scrollable content') {
	let observer: ResizeObserver | null = null;

	function sync() {
		// A sub-pixel difference is a rounding artefact, not overflow.
		const overflows = node.scrollWidth - node.clientWidth > 1;
		if (overflows) {
			node.setAttribute('tabindex', '0');
			node.setAttribute('role', 'region');
			node.setAttribute('aria-label', label);
		} else {
			node.removeAttribute('tabindex');
			node.removeAttribute('role');
			node.removeAttribute('aria-label');
		}
	}

	if (typeof ResizeObserver !== 'undefined') {
		observer = new ResizeObserver(sync);
		observer.observe(node);
		// The first child is the table itself: the container's own box does not
		// change when the table inside it grows.
		if (node.firstElementChild) observer.observe(node.firstElementChild);
	}
	sync();

	return {
		update(nextLabel: string) {
			label = nextLabel;
			sync();
		},
		destroy() {
			observer?.disconnect();
		}
	};
}
