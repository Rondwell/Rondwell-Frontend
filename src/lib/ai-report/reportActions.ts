/**
 * Taking a report out of the app: to the clipboard, and to paper or PDF.
 *
 * Both are browser-only and both are written to fail soft. A report the user
 * can see but cannot copy is a nuisance; a report that throws an unhandled
 * error while they try is worse, so every entry point here resolves rather
 * than rejects and does nothing at all during server-side rendering.
 */
import { mount, unmount } from 'svelte';
import AiReportDocument from '$lib/components/ai-report/AiReportDocument.svelte';
import { blocksToHtml, blocksToText, parseMarkdown } from './markdown';
import type { AiAccent, AiEntityType } from './types';

export interface ReportExportInput {
	/** Markdown source. */
	content: string;
	title: string;
	subject?: string;
	entityType?: AiEntityType;
	generatedAt?: string | null;
	savedAt?: string | null;
	accent?: AiAccent;
}

/**
 * Wrap the HTML flavour so a paste lands in the host application's own body
 * font rather than its default serif. Word and Google Docs both honour a
 * font-family on a wrapping element; without it a pasted report arrives in
 * Times New Roman and looks nothing like what was on screen.
 */
function clipboardHtml(body: string): string {
	return (
		'<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;' +
		'font-size:11pt;line-height:1.5;color:#1f1d2b">' +
		body +
		'</div>'
	);
}

/**
 * Copy a report to the clipboard with both a rich and a plain flavour, so it
 * pastes as formatted text into Word, Docs, Notion or an email and as clean
 * text everywhere else.
 *
 * Resolves with how it was copied. Never throws.
 */
export async function copyReport(content: string): Promise<'rich' | 'plain' | 'failed'> {
	if (typeof window === 'undefined') return 'failed';

	const blocks = parseMarkdown(content);
	const plain = blocksToText(blocks);

	// `ClipboardItem` is the only way to put two flavours on the clipboard at
	// once, and it is absent on older Safari and on any non-secure origin.
	try {
		const ClipboardItemCtor = (window as unknown as { ClipboardItem?: typeof ClipboardItem })
			.ClipboardItem;
		if (ClipboardItemCtor && navigator.clipboard?.write) {
			const html = clipboardHtml(blocksToHtml(blocks));
			await navigator.clipboard.write([
				new ClipboardItemCtor({
					'text/html': new Blob([html], { type: 'text/html' }),
					'text/plain': new Blob([plain], { type: 'text/plain' })
				})
			]);
			return 'rich';
		}
	} catch {
		// Fall through: a denied permission or an unsupported flavour should
		// still leave the user with the text.
	}

	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(plain);
			return 'plain';
		}
	} catch {
		/* fall through to the legacy path */
	}

	// Last resort for browsers without the async clipboard API at all.
	try {
		const area = document.createElement('textarea');
		area.value = plain;
		area.setAttribute('readonly', '');
		area.style.position = 'fixed';
		area.style.left = '-10000px';
		area.style.top = '0';
		document.body.appendChild(area);
		area.select();
		const ok = document.execCommand('copy');
		document.body.removeChild(area);
		return ok ? 'plain' : 'failed';
	} catch {
		return 'failed';
	}
}

/* ─────────────────────────────── printing ─────────────────────────────── */

const PRINT_ROOT_ID = 'rondwell-ai-print-root';
const PRINTING_CLASS = 'printing-ai-report';

/**
 * Deliberately independent of `EventReportDocument`'s print machinery (which
 * owns `#rondwell-print-root` and `html.printing-report`).
 *
 * The two can be on the same page — the event insights page renders both — and
 * sharing a root would mean whichever printed second found the other's DOM.
 * The rules in `app.css` hide every body child except the one root that is
 * printing, so each is correct while the other is dormant.
 */
let activePrint: { root: HTMLElement; component: Record<string, unknown> } | null = null;

function teardown(): void {
	if (!activePrint) return;
	const { root, component } = activePrint;
	activePrint = null;
	try {
		unmount(component);
	} catch {
		/* the component may already be gone */
	}
	root.remove();
	document.documentElement.classList.remove(PRINTING_CLASS);
}

/**
 * Print a report on its own, through the browser's print dialog — which is
 * also how a user saves it as a PDF.
 *
 * Mounts a dedicated copy as a direct child of `<body>` rather than printing
 * the on-screen one: the on-screen report lives deep inside the app shell,
 * and the print rule hides every body-level sibling.
 */
export async function printReport(input: ReportExportInput): Promise<void> {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;

	// A second call while one is in flight replaces it rather than leaving two
	// print roots behind.
	teardown();

	const root = document.createElement('div');
	root.id = PRINT_ROOT_ID;
	document.body.appendChild(root);

	let component: Record<string, unknown>;
	try {
		component = mount(AiReportDocument, {
			target: root,
			props: {
				content: input.content,
				variant: 'document' as const,
				title: input.title,
				subject: input.subject ?? '',
				entityType: input.entityType,
				generatedAt: input.generatedAt ?? null,
				savedAt: input.savedAt ?? null,
				accent: input.accent ?? 'blue'
			}
		}) as Record<string, unknown>;
	} catch {
		root.remove();
		return;
	}

	activePrint = { root, component };
	document.documentElement.classList.add(PRINTING_CLASS);

	const cleanup = () => {
		window.removeEventListener('afterprint', cleanup);
		teardown();
	};
	window.addEventListener('afterprint', cleanup);

	try {
		// Let layout and webfonts settle, or the first page prints with fallback
		// metrics and the measure is wrong.
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		if (document.fonts?.ready) {
			try {
				await document.fonts.ready;
			} catch {
				/* printing with fallback fonts beats not printing */
			}
		}
		window.print();
	} catch {
		cleanup();
		return;
	}

	// Safety net: several browsers fire `afterprint` unreliably or not at all,
	// and a print root left mounted would hide the app on the next Ctrl+P.
	window.setTimeout(cleanup, 60_000);
}
