/**
 * `use:rowClick` — whole-row click as a MOUSE convenience for data tables.
 *
 * Audit P1-9: HQ tables made `<tr on:click>` the only way to open a record,
 * which keyboard and screen-reader users cannot reach (and `role="button"` on
 * a `<tr>` destroys table semantics). The accessible pattern is:
 *
 *   1. Put a real `<button type="button">` or `<a href>` in the row's primary
 *      cell (the name / id) that performs the action. That is the control.
 *   2. Optionally add `use:rowClick={() => open(item)}` to the `<tr>` so a
 *      mouse click anywhere on the row does the same thing.
 *
 *   <tr use:rowClick={() => openDetail(item)}>
 *     <td><button type="button" on:click={() => openDetail(item)}>{item.name}</button></td>
 *     …
 *   </tr>
 *
 * Clicks that start on (or inside) an interactive element are ignored, so the
 * row never double-fires with the cell's own button, link, checkbox or menu,
 * and a click that ends a text selection does not navigate away.
 */

const INTERACTIVE =
	'a[href], button, input, select, textarea, label, summary, [role="button"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="link"], [contenteditable="true"]';

export function rowClick(node: HTMLElement, handler: (() => void) | null | undefined) {
	let current = handler;

	function onClick(event: MouseEvent) {
		if (!current || event.defaultPrevented || event.button !== 0) return;
		const target = event.target as Element | null;
		if (target && target !== node && target.closest(INTERACTIVE)) return;
		const selection = typeof window !== 'undefined' ? window.getSelection?.() : null;
		if (selection && selection.toString().length > 0) return;
		current();
	}

	node.addEventListener('click', onClick);
	node.style.cursor = current ? 'pointer' : '';

	return {
		update(next: (() => void) | null | undefined) {
			current = next;
			node.style.cursor = current ? 'pointer' : '';
		},
		destroy() {
			node.removeEventListener('click', onClick);
		}
	};
}

export default rowClick;
