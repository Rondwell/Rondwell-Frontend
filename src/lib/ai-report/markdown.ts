/**
 * Markdown → AST for AI-generated reports.
 *
 * ── Why an AST and not HTML ──────────────────────────────────────────────
 *
 * The previous renderer (`$lib/utils/markdown.ts`) produced an HTML STRING that
 * every dashboard dropped into `{@html …}`. That is an HTML sink fed by model
 * output, and the model's input includes attendee- and vendor-supplied text —
 * so a prompt injection reached a sink. Auth tokens live in `localStorage`
 * (see `$lib/security/sanitizeHtml.ts`), which makes any XSS here persistent
 * account takeover rather than session hijack.
 *
 * This module returns a typed tree instead. The Svelte components render that
 * tree with ordinary markup, so there is no `{@html}` anywhere in the feature
 * and no sanitizer to get wrong. `blocksToHtml` exists only for the clipboard's
 * `text/html` flavour and is escape-first by construction.
 *
 * ── Security posture ─────────────────────────────────────────────────────
 *
 *   · Raw HTML in the source is NEVER interpreted; it stays literal text.
 *     `<br>` is the single exception, because models use it inside table cells.
 *   · Images are never rendered at all — `![alt](url)` degrades to its alt
 *     text. A browser fetches an image URL with no click, so an injected image
 *     is an exfiltration channel that needs no user action.
 *   · Every URL passes `safeHref`: an allow-list of http, https and mailto.
 *     There is exactly one code path that builds a `link` node, and it cannot
 *     be reached without `safeHref` returning non-null.
 *   · Entities are decoded into TEXT. Decoding runs before URL validation so
 *     `&#106;avascript:` cannot smuggle a scheme past the check.
 *
 * ── Why not CommonMark to the letter ─────────────────────────────────────
 *
 * The input is not hand-written Markdown; it is LLM output, which is
 * consistently loose in the same few ways. The deliberate departures are each
 * commented where they occur. The biggest: a newline inside a paragraph becomes
 * a hard break, because models do not hard-wrap and a stack of
 * "**Label:** value" lines must not collapse into one run of prose.
 *
 * ── Robustness ───────────────────────────────────────────────────────────
 *
 * The source is attacker-influenced, so every scan here is linear: hand-written
 * loops over nested-quantifier regexes, a bounded nesting depth, and hard caps
 * on input size, table size and delimiter work. `parseMarkdown` never throws
 * and always terminates.
 */

export type InlineNode =
	| { type: 'text'; value: string }
	| { type: 'strong'; children: InlineNode[] }
	| { type: 'em'; children: InlineNode[] }
	| { type: 'del'; children: InlineNode[] }
	| { type: 'code'; value: string }
	| { type: 'link'; href: string; children: InlineNode[] }
	| { type: 'br' };

export type TableAlign = 'left' | 'center' | 'right' | null;
export type CalloutTone = 'note' | 'tip' | 'important' | 'warning' | 'caution';

/** `checked: null` means the item is not a task-list item. */
export interface ListItemNode {
	checked: boolean | null;
	children: BlockNode[];
}

export type BlockNode =
	| { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
	| { type: 'paragraph'; children: InlineNode[] }
	| { type: 'list'; ordered: boolean; start: number; tight: boolean; items: ListItemNode[] }
	| { type: 'blockquote'; children: BlockNode[] }
	| { type: 'callout'; tone: CalloutTone; children: BlockNode[] }
	| { type: 'code'; lang: string; value: string }
	| { type: 'table'; align: TableAlign[]; header: InlineNode[][]; rows: InlineNode[][][] }
	| { type: 'hr' };

/* ─────────────────────────────── limits ─────────────────────────────── */

/** Beyond this the input is truncated. A report is a page, not a book. */
const MAX_INPUT = 200_000;
/** Deeper structures degrade to text rather than recursing. Guards the stack. */
const MAX_DEPTH = 8;
const MAX_TABLE_COLS = 24;
const MAX_TABLE_ROWS = 400;
/** A fence info string longer or odder than this is treated as absent. */
const MAX_LANG = 30;
const MAX_HREF = 2048;

/* ───────────────────────────── normalisation ────────────────────────── */

function normalise(source: string): string {
	let s = source.length > MAX_INPUT ? source.slice(0, MAX_INPUT) : source;
	if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
	s = s.replace(/\r\n?/g, '\n');
	// A tab is four columns for indentation purposes. Done up front so every
	// later indent comparison is a plain character count.
	if (s.indexOf('\t') !== -1) s = s.replace(/\t/g, '    ');
	return s;
}

/** Leading-space count of a line. */
function indentOf(line: string): number {
	let i = 0;
	while (i < line.length && line.charCodeAt(i) === 32) i++;
	return i;
}

const isBlank = (line: string): boolean => line.trim().length === 0;

/* ─────────────────────────── entity decoding ────────────────────────── */

const NAMED_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: '\u00a0',
	hellip: '\u2026',
	mdash: '\u2014',
	ndash: '\u2013',
	rsquo: '\u2019',
	lsquo: '\u2018',
	ldquo: '\u201c',
	rdquo: '\u201d',
	times: '\u00d7',
	middot: '\u00b7',
	bull: '\u2022',
	deg: '\u00b0',
	euro: '\u20ac',
	pound: '\u00a3',
	yen: '\u00a5',
	cent: '\u00a2',
	copy: '\u00a9',
	reg: '\u00ae',
	trade: '\u2122',
	check: '\u2713',
	colon: ':'
};

function codePointToString(code: number): string | null {
	if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return null;
	// Surrogate halves are not scalar values; emitting one produces a lone
	// surrogate that breaks downstream string handling.
	if (code >= 0xd800 && code <= 0xdfff) return null;
	try {
		return String.fromCodePoint(code);
	} catch {
		return null;
	}
}

/**
 * Decode the HTML entities models emit, into TEXT.
 *
 * Safe by position, not by filtering: the result only ever becomes a text node
 * or an attribute value that is re-escaped, and URL validation always runs on
 * the decoded string — so `&#106;avascript:` is rejected as `javascript:`.
 */
function decodeEntities(input: string): string {
	if (input.indexOf('&') === -1) return input;
	let out = '';
	let i = 0;
	while (i < input.length) {
		const amp = input.indexOf('&', i);
		if (amp === -1) {
			out += input.slice(i);
			break;
		}
		out += input.slice(i, amp);
		// A BOUNDED scan, not `indexOf(';')`. An input of 80,000 "&#" pairs has
		// no semicolon at all, and `indexOf` would walk to the end of the string
		// from every one of them — quadratic, and a hang rather than a slowdown.
		let semi = -1;
		const limit = Math.min(input.length, amp + 13);
		for (let k = amp + 1; k < limit; k++) {
			if (input.charCodeAt(k) === 59 /* ; */) {
				semi = k;
				break;
			}
		}
		if (semi === -1) {
			out += '&';
			i = amp + 1;
			continue;
		}
		const body = input.slice(amp + 1, semi);
		let decoded: string | null = null;
		if (body.charCodeAt(0) === 35 /* # */) {
			const rest = body.slice(1);
			if (/^[0-9]{1,7}$/.test(rest)) decoded = codePointToString(Number(rest));
			else if (/^[xX][0-9a-fA-F]{1,6}$/.test(rest)) decoded = codePointToString(parseInt(rest.slice(1), 16));
		} else if (/^[a-zA-Z][a-zA-Z0-9]{1,10}$/.test(body)) {
			decoded = NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? null;
		}
		if (decoded === null) {
			out += '&';
			i = amp + 1;
		} else {
			out += decoded;
			i = semi + 1;
		}
	}
	return out;
}

/* ───────────────────────────────  URLs  ─────────────────────────────── */

/**
 * The only gate through which a URL becomes a link.
 *
 * An allow-list of schemes, not a deny-list: the community service's sanitizer
 * used a deny-list and `&#106;avascript:` walked through it. Whitespace and
 * control characters are rejected outright rather than stripped, because
 * stripping is how `java\tscript:` becomes `javascript:` after the check.
 */
export function safeHref(raw: string | null | undefined): string | null {
	if (typeof raw !== 'string') return null;
	const url = raw.trim();
	if (url.length === 0 || url.length > MAX_HREF) return null;
	for (let i = 0; i < url.length; i++) {
		const c = url.charCodeAt(i);
		// Any whitespace or C0/C1 control character disqualifies the whole URL.
		if (c <= 0x20 || c === 0x7f || (c >= 0x80 && c <= 0x9f)) return null;
	}
	const lower = url.toLowerCase();
	if (lower.startsWith('http://') || lower.startsWith('https://')) return url;
	if (lower.startsWith('mailto:') && url.length > 7) return url;
	return null;
}

/* ────────────────────────────── inline scan ─────────────────────────── */

const ASCII_PUNCT = new Set('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'.split(''));

/*
 * Both of these run once per delimiter character, so a document of 200,000
 * alternating `*_` calls them 400,000 times. A `/[\p{L}\p{N}]/u` test per call
 * is what pushed that input over its time budget; the ASCII fast path keeps
 * the Unicode property escape for the cases that actually need it.
 */
function isWordChar(ch: string | undefined): boolean {
	if (!ch) return false;
	const c = ch.charCodeAt(0);
	if (c < 128) {
		return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
	}
	return /[\p{L}\p{N}]/u.test(ch);
}

function isSpaceChar(ch: string | undefined): boolean {
	if (ch === undefined) return false;
	const c = ch.charCodeAt(0);
	if (c < 128) return c === 32 || (c >= 9 && c <= 13);
	return /\s/.test(ch);
}

type Frame = { ch: string; count: number; children: InlineNode[]; literal: string };

function pushText(out: InlineNode[], value: string): void {
	if (!value) return;
	const last = out[out.length - 1];
	if (last && last.type === 'text') last.value += value;
	else out.push({ type: 'text', value });
}

/**
 * Parse inline Markdown.
 *
 * One left-to-right pass. Emphasis uses a frame stack rather than a
 * delimiter-matching search, so a pathological `*_*_*_…` input costs O(n)
 * instead of O(n²). A delimiter that never closes is unwound back into
 * literal text at the end, which is also what a reader expects.
 */
export function parseInline(source: string): InlineNode[] {
	const root: InlineNode[] = [];
	const stack: Frame[] = [];
	let out = root;
	const s = source;
	let i = 0;
	let pending = '';

	/**
	 * Cheap "is it even possible" bounds, computed once.
	 *
	 * Without them, a string of 200,000 "[" characters calls `scanLink` at every
	 * position and each call walks to the end looking for a "]" that is not
	 * there — 2×10^10 character comparisons, which presents as a frozen tab
	 * rather than a slow one. An attacker-influenced document must not be able
	 * to buy that, so every forward scan below is bounded twice: by these marks
	 * and by an explicit window.
	 */
	const lastCloseBracket = s.lastIndexOf(']');
	const lastCloseParen = s.lastIndexOf(')');
	const lastGreaterThan = s.lastIndexOf('>');

	const flush = () => {
		if (pending) {
			pushText(out, decodeEntities(pending));
			pending = '';
		}
	};
	const emit = (node: InlineNode) => {
		flush();
		out.push(node);
	};

	while (i < s.length) {
		const ch = s[i];

		// ── escapes ──
		if (ch === '\\' && i + 1 < s.length && ASCII_PUNCT.has(s[i + 1])) {
			pending += s[i + 1];
			i += 2;
			continue;
		}

		// ── hard break (a newline inside a paragraph) ──
		if (ch === '\n') {
			emit({ type: 'br' });
			i++;
			continue;
		}

		// ── code span ──
		if (ch === '`') {
			let run = 0;
			while (s[i + run] === '`') run++;
			const open = '`'.repeat(run);
			let search = i + run;
			let close = -1;
			while (search < s.length) {
				const found = s.indexOf(open, search);
				if (found === -1) break;
				let after = found + run;
				// A longer run is not a match for a shorter opener.
				if (s[after] === '`') {
					while (s[after] === '`') after++;
					search = after;
					continue;
				}
				close = found;
				break;
			}
			if (close === -1) {
				pending += open;
				i += run;
				continue;
			}
			let value = s.slice(i + run, close);
			if (value.length > 2 && value.startsWith(' ') && value.endsWith(' ')) value = value.slice(1, -1);
			// Code is verbatim: no entity decoding, no emphasis, no links.
			emit({ type: 'code', value: value.replace(/\n/g, ' ') });
			i = close + run;
			continue;
		}

		// ── <br> (the one raw tag honoured) and <https://autolink> ──
		if (ch === '<') {
			const next = s[i + 1];
			if (next === 'b' || next === 'B') {
				const brMatch = /^<br\s*\/?>/i.exec(s.slice(i, i + 8));
				if (brMatch) {
					emit({ type: 'br' });
					i += brMatch[0].length;
					continue;
				}
			}
			// Only a character that could begin an allowed scheme is worth a
			// forward scan; this alone turns 100,000 stray "<" from quadratic
			// into linear. The window caps what a crafted document can cost.
			if (
				i < lastGreaterThan &&
				(next === 'h' || next === 'H' || next === 'm' || next === 'M')
			) {
				let gt = -1;
				const limit = Math.min(s.length, i + 512);
				for (let k = i + 1; k < limit; k++) {
					if (s.charCodeAt(k) === 62 /* > */) {
						gt = k;
						break;
					}
				}
				if (gt !== -1) {
					const inner = s.slice(i + 1, gt);
					if (inner.length > 0 && !/[\s<]/.test(inner)) {
						const href = safeHref(decodeEntities(inner));
						if (href) {
							emit({ type: 'link', href, children: [{ type: 'text', value: href }] });
							i = gt + 1;
							continue;
						}
					}
				}
			}
			// Everything else stays literal — `<script>` is text, not a tag.
			pending += '<';
			i++;
			continue;
		}

		// ── image: rendered as its alt text, never as an <img> ──
		if (ch === '!' && s[i + 1] === '[' && i < lastCloseBracket && i < lastCloseParen) {
			const parsedImg = scanLink(s, i + 1);
			if (parsedImg) {
				const alt = parsedImg.label.trim();
				if (alt) pending += decodeEntities(alt);
				i = parsedImg.end;
				continue;
			}
			pending += '!';
			i++;
			continue;
		}

		// ── link ──
		if (ch === '[' && i < lastCloseBracket && i < lastCloseParen) {
			const parsed = scanLink(s, i);
			if (parsed) {
				const href = safeHref(decodeEntities(parsed.href));
				if (href) {
					// Labels never contain links, so recursion here is depth-1.
					const children = parseInline(parsed.label).filter((n) => n.type !== 'link');
					emit({
						type: 'link',
						href,
						children: children.length ? children : [{ type: 'text', value: href }]
					});
				} else {
					// A rejected URL collapses to its label rather than vanishing.
					flush();
					for (const n of parseInline(parsed.label)) out.push(n);
				}
				i = parsed.end;
				continue;
			}
			pending += '[';
			i++;
			continue;
		}

		// ── bare autolink ──
		// Not directly after `=`, `"` or `'`: that shape is an attribute value
		// inside markup we have deliberately left as literal text, and
		// linkifying it would quietly hand a neutralised `<a href="…">` back a
		// working link.
		const beforeUrl = i > 0 ? s[i - 1] : '';
		if (
			(ch === 'h' || ch === 'H') &&
			beforeUrl !== '=' &&
			beforeUrl !== '"' &&
			beforeUrl !== "'" &&
			/^https?:\/\//i.test(s.slice(i, i + 8))
		) {
			let end = i;
			// A bare URL in prose ends at whitespace or at a character no prose
			// would put inside one. Quotes and backticks matter: without them a
			// URL swallows the closing quote of the text around it.
			while (end < s.length && !/[\s<>"'`]/.test(s[end])) end++;
			let raw = s.slice(i, end);
			// Trailing sentence punctuation belongs to the prose, not the URL.
			let trimmed = 0;
			while (raw.length > 0) {
				const last = raw[raw.length - 1];
				if ('.,;:!?'.includes(last)) {
					raw = raw.slice(0, -1);
					trimmed++;
				} else if (last === ')' && countChar(raw, ')') > countChar(raw, '(')) {
					raw = raw.slice(0, -1);
					trimmed++;
				} else break;
			}
			const href = safeHref(decodeEntities(raw));
			if (href) {
				emit({ type: 'link', href, children: [{ type: 'text', value: href }] });
				i = end - trimmed;
				continue;
			}
		}

		// ── emphasis delimiters ──
		if (ch === '*' || ch === '_' || ch === '~') {
			let run = 0;
			while (s[i + run] === ch) run++;
			const before = i > 0 ? s[i - 1] : undefined;
			const after = s[i + run];
			const leftFlanking = after !== undefined && !isSpaceChar(after);
			const rightFlanking = before !== undefined && !isSpaceChar(before);

			let canOpen: boolean;
			let canClose: boolean;
			if (ch === '_') {
				// Intraword underscores stay literal, so `avg_order_value` and
				// `__init__` survive a report unchanged.
				canOpen = leftFlanking && !isWordChar(before);
				canClose = rightFlanking && !isWordChar(after);
			} else if (ch === '~') {
				canOpen = run === 2 && leftFlanking;
				canClose = run === 2 && rightFlanking;
			} else {
				canOpen = leftFlanking;
				canClose = rightFlanking;
			}

			const top = stack[stack.length - 1];
			if (canClose && top && top.ch === ch) {
				// Close as many frames of this character as the run allows.
				let remaining = run;
				while (remaining > 0 && stack.length > 0 && stack[stack.length - 1].ch === ch) {
					const frame = stack.pop() as Frame;
					const parent = stack.length ? stack[stack.length - 1].children : root;
					const type = ch === '~' ? 'del' : frame.count >= 2 ? 'strong' : 'em';
					const used = ch === '~' ? 2 : Math.min(frame.count, 2);
					flushInto(frame.children, pending);
					pending = '';
					if (frame.children.length) {
						parent.push({ type, children: frame.children } as InlineNode);
					}
					out = parent;
					remaining -= used;
				}
				if (remaining > 0) pending += ch.repeat(remaining);
				i += run;
				continue;
			}
			if (canOpen && stack.length < 12) {
				flush();
				if (ch !== '~' && run >= 3) {
					// `***x***` is strong wrapping em.
					const strongFrame: Frame = { ch, count: 2, children: [], literal: ch.repeat(2) };
					stack.push(strongFrame);
					out = strongFrame.children;
					const emFrame: Frame = { ch, count: 1, children: [], literal: ch };
					stack.push(emFrame);
					out = emFrame.children;
				} else {
					const frame: Frame = { ch, count: run, children: [], literal: ch.repeat(run) };
					stack.push(frame);
					out = frame.children;
				}
				i += run;
				continue;
			}
			pending += ch.repeat(run);
			i += run;
			continue;
		}

		pending += ch;
		i++;
	}

	flush();

	// Unwind anything still open: its delimiter becomes literal text again.
	while (stack.length) {
		const frame = stack.pop() as Frame;
		const parent = stack.length ? stack[stack.length - 1].children : root;
		pushText(parent, frame.literal);
		for (const node of frame.children) {
			if (node.type === 'text') pushText(parent, node.value);
			else parent.push(node);
		}
	}

	return compactInline(root);
}

function flushInto(target: InlineNode[], pending: string): void {
	if (pending) pushText(target, decodeEntities(pending));
}

function countChar(s: string, ch: string): number {
	let n = 0;
	for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
	return n;
}

function compactInline(nodes: InlineNode[]): InlineNode[] {
	const out: InlineNode[] = [];
	for (const node of nodes) {
		if (node.type === 'text') {
			if (!node.value) continue;
			pushText(out, node.value);
			continue;
		}
		if (node.type === 'strong' || node.type === 'em' || node.type === 'del' || node.type === 'link') {
			const children = compactInline(node.children);
			if (!children.length && node.type !== 'link') continue;
			out.push({ ...node, children } as InlineNode);
			continue;
		}
		out.push(node);
	}
	return out;
}

/**
 * `[label](href "title")` starting at `[`.
 *
 * Both scans are windowed. A label or URL longer than these windows is not a
 * link anyone meant to write, and leaving them unbounded is what lets
 * `"[".repeat(200000)` cost quadratic time.
 */
const MAX_LABEL_SCAN = 512;
const MAX_HREF_SCAN = MAX_HREF + 64;

function scanLink(s: string, start: number): { label: string; href: string; end: number } | null {
	if (s[start] !== '[') return null;
	let depth = 0;
	let i = start;
	let labelEnd = -1;
	const labelLimit = Math.min(s.length, start + MAX_LABEL_SCAN);
	for (; i < labelLimit; i++) {
		const c = s[i];
		if (c === '\\') {
			i++;
			continue;
		}
		if (c === '[') {
			depth++;
			// Nesting this deep is not a label; bail rather than keep counting.
			if (depth > 16) return null;
		} else if (c === ']') {
			depth--;
			if (depth === 0) {
				labelEnd = i;
				break;
			}
		}
	}
	if (labelEnd === -1 || s[labelEnd + 1] !== '(') return null;

	let j = labelEnd + 2;
	let parens = 1;
	let hrefEnd = -1;
	const hrefLimit = Math.min(s.length, labelEnd + MAX_HREF_SCAN);
	for (; j < hrefLimit; j++) {
		const c = s[j];
		if (c === '\\') {
			j++;
			continue;
		}
		if (c === '(') parens++;
		else if (c === ')') {
			parens--;
			if (parens === 0) {
				hrefEnd = j;
				break;
			}
		} else if (c === '\n') return null;
	}
	if (hrefEnd === -1) return null;

	let href = s.slice(labelEnd + 2, hrefEnd).trim();
	// Drop an optional title: `(url "Title")` / `(url 'Title')`.
	const titleMatch = /^(\S+)\s+(?:"[^"]*"|'[^']*')$/.exec(href);
	if (titleMatch) href = titleMatch[1];
	if (href.startsWith('<') && href.endsWith('>')) href = href.slice(1, -1);

	return { label: s.slice(start + 1, labelEnd), href, end: hrefEnd + 1 };
}

/* ───────────────────────────── block scan ───────────────────────────── */

const FENCE_RE = /^(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^(#{1,6})(?:\s+(.*))?$/;

/**
 * Horizontal rule, hand-written rather than
 * `/^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/`.
 *
 * That regex is linear when it matches and quadratic when it very nearly
 * matches: on 200,000 asterisks followed by one other character the engine
 * gives back one repetition at a time, which is a hang on an input the model
 * could be talked into producing. This loop cannot backtrack.
 */
function isHr(line: string): boolean {
	const marker = line[0];
	if (marker !== '-' && marker !== '*' && marker !== '_') return false;
	let count = 0;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === marker) count++;
		else if (ch !== ' ') return false;
	}
	return count >= 3;
}
const BULLET_RE = /^([-*+•–])(\s+)(.*)$/;
const ORDERED_RE = /^(\d{1,9})([.)])(\s+)(.*)$/;
const TASK_RE = /^\[([ xX])\]\s+(.*)$/;
const ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;

function isTableDelimiterRow(line: string): boolean {
	const t = line.trim();
	if (!t || t.indexOf('-') === -1) return false;
	const cells = splitTableRow(t);
	if (!cells.length) return false;
	for (const cell of cells) {
		if (!/^:?-{1,}:?$/.test(cell.trim())) return false;
	}
	return true;
}

/** Split on unescaped pipes, dropping one optional leading and trailing pipe. */
function splitTableRow(line: string): string[] {
	let s = line.trim();
	if (s.startsWith('|')) s = s.slice(1);
	if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
	const cells: string[] = [];
	let current = '';
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '\\' && s[i + 1] === '|') {
			current += '|';
			i++;
			continue;
		}
		if (c === '|') {
			cells.push(current);
			current = '';
			continue;
		}
		current += c;
	}
	cells.push(current);
	return cells;
}

/** Does this line begin a block that a paragraph or list item cannot absorb? */
function startsBlock(line: string): boolean {
	const t = line.trim();
	if (!t) return true;
	if (HEADING_RE.test(t)) return true;
	if (isHr(t)) return true;
	if (FENCE_RE.test(t)) return true;
	if (t.startsWith('>')) return true;
	if (BULLET_RE.test(t)) return true;
	if (ORDERED_RE.test(t)) return true;
	return false;
}

function normaliseLang(info: string): string {
	const first = info.trim().split(/\s+/)[0] ?? '';
	const lang = first.toLowerCase();
	if (!lang || lang.length > MAX_LANG) return '';
	return /^[a-z0-9+#._-]+$/.test(lang) ? lang : '';
}

function parseBlocks(lines: string[], depth: number): BlockNode[] {
	const blocks: BlockNode[] = [];
	let i = 0;

	while (i < lines.length) {
		const raw = lines[i];

		if (isBlank(raw)) {
			i++;
			continue;
		}

		const trimmed = raw.trim();

		// ── fenced code ──
		const fence = FENCE_RE.exec(trimmed);
		if (fence) {
			const marker = fence[1];
			const lang = normaliseLang(fence[2] ?? '');
			const body: string[] = [];
			i++;
			while (i < lines.length) {
				const candidate = lines[i].trim();
				if (
					candidate.startsWith(marker[0].repeat(3)) &&
					candidate.length >= marker.length &&
					/^(`{3,}|~{3,})\s*$/.test(candidate) &&
					candidate[0] === marker[0]
				) {
					i++;
					break;
				}
				body.push(lines[i]);
				i++;
			}
			blocks.push({ type: 'code', lang, value: body.join('\n') });
			continue;
		}

		// ── horizontal rule ──
		// Checked BEFORE setext: models use `---` as a divider far more often
		// than as an underline, and a divider misread as a heading silently
		// promotes the paragraph above it.
		if (isHr(trimmed)) {
			blocks.push({ type: 'hr' });
			i++;
			continue;
		}

		// ── ATX heading ──
		const heading = HEADING_RE.exec(trimmed);
		if (heading) {
			const level = Math.min(6, heading[1].length) as 1 | 2 | 3 | 4 | 5 | 6;
			const text = (heading[2] ?? '').replace(/\s+#+\s*$/, '').trim();
			blocks.push({ type: 'heading', level, children: parseInline(text) });
			i++;
			continue;
		}

		// ── blockquote / callout ──
		if (trimmed.startsWith('>')) {
			const quoted: string[] = [];
			while (i < lines.length && lines[i].trim().startsWith('>')) {
				let line = lines[i].trim().slice(1);
				if (line.startsWith(' ')) line = line.slice(1);
				quoted.push(line);
				i++;
			}
			if (depth >= MAX_DEPTH) {
				blocks.push({ type: 'paragraph', children: parseInline(quoted.join('\n')) });
				continue;
			}
			const alert = ALERT_RE.exec(quoted[0]?.trim() ?? '');
			if (alert) {
				const rest = [alert[2] ?? '', ...quoted.slice(1)];
				blocks.push({
					type: 'callout',
					tone: alert[1].toLowerCase() as CalloutTone,
					children: parseBlocks(rest, depth + 1)
				});
			} else {
				blocks.push({ type: 'blockquote', children: parseBlocks(quoted, depth + 1) });
			}
			continue;
		}

		// ── table ──
		if (trimmed.indexOf('|') !== -1 && i + 1 < lines.length && isTableDelimiterRow(lines[i + 1])) {
			const header = splitTableRow(trimmed).slice(0, MAX_TABLE_COLS);
			const delimiters = splitTableRow(lines[i + 1].trim()).slice(0, MAX_TABLE_COLS);
			const align: TableAlign[] = header.map((_, c) => {
				const spec = (delimiters[c] ?? '').trim();
				const left = spec.startsWith(':');
				const right = spec.endsWith(':');
				if (left && right) return 'center';
				if (right) return 'right';
				if (left) return 'left';
				return null;
			});
			i += 2;
			const rows: InlineNode[][][] = [];
			while (i < lines.length && rows.length < MAX_TABLE_ROWS) {
				const line = lines[i];
				if (isBlank(line) || line.indexOf('|') === -1) break;
				const cells = splitTableRow(line.trim());
				const row: InlineNode[][] = [];
				for (let c = 0; c < header.length; c++) row.push(parseInline((cells[c] ?? '').trim()));
				rows.push(row);
				i++;
			}
			blocks.push({
				type: 'table',
				align,
				header: header.map((cell) => parseInline(cell.trim())),
				rows
			});
			continue;
		}

		// ── list ──
		const listResult = tryParseList(lines, i, depth);
		if (listResult) {
			blocks.push(listResult.node);
			i = listResult.next;
			continue;
		}

		// ── setext h1 (`===` under a line) ──
		if (i + 1 < lines.length && /^=+\s*$/.test(lines[i + 1].trim())) {
			blocks.push({ type: 'heading', level: 1, children: parseInline(trimmed) });
			i += 2;
			continue;
		}

		// ── paragraph ──
		const paragraph: string[] = [trimmed];
		i++;
		while (i < lines.length) {
			const next = lines[i];
			if (isBlank(next)) break;
			if (startsBlock(next)) break;
			if (next.indexOf('|') !== -1 && i + 1 < lines.length && isTableDelimiterRow(lines[i + 1])) break;
			if (/^=+\s*$/.test(next.trim())) break;
			paragraph.push(next.trim());
			i++;
		}
		// Joined with "\n", which `parseInline` turns into hard breaks — see the
		// module header for why a newline is deliberate here.
		blocks.push({ type: 'paragraph', children: parseInline(paragraph.join('\n')) });
	}

	return blocks;
}

interface ListMarker {
	ordered: boolean;
	start: number;
	indent: number;
	contentCol: number;
	text: string;
}

function matchMarker(line: string): ListMarker | null {
	const indent = indentOf(line);
	const rest = line.slice(indent);
	const ordered = ORDERED_RE.exec(rest);
	if (ordered) {
		return {
			ordered: true,
			start: Number(ordered[1]),
			indent,
			contentCol: indent + ordered[1].length + 1 + ordered[3].length,
			text: ordered[4]
		};
	}
	const bullet = BULLET_RE.exec(rest);
	if (bullet) {
		// `•` and `–` are not Markdown, but models emit them constantly and a
		// reader plainly means a list.
		return {
			ordered: false,
			start: 1,
			indent,
			contentCol: indent + 1 + bullet[2].length,
			text: bullet[3]
		};
	}
	return null;
}

function tryParseList(
	lines: string[],
	from: number,
	depth: number
): { node: BlockNode; next: number } | null {
	const first = matchMarker(lines[from]);
	if (!first) return null;

	const ordered = first.ordered;
	const baseIndent = first.indent;
	const items: ListItemNode[] = [];
	let tight = true;
	let i = from;
	let sawBlankBetweenItems = false;

	while (i < lines.length) {
		const marker = matchMarker(lines[i]);
		if (!marker || marker.indent > baseIndent + 3 || marker.indent < baseIndent) break;
		// A switch between bullets and numbers starts a different list.
		if (marker.ordered !== ordered) break;

		const itemLines: string[] = [marker.text];
		i++;
		let blanksPending = 0;

		while (i < lines.length) {
			const line = lines[i];
			if (isBlank(line)) {
				blanksPending++;
				i++;
				// Two blank lines end the list outright.
				if (blanksPending >= 2) break;
				continue;
			}
			const lineIndent = indentOf(line);
			if (lineIndent >= marker.contentCol) {
				for (let b = 0; b < blanksPending; b++) itemLines.push('');
				if (blanksPending) sawBlankBetweenItems = true;
				blanksPending = 0;
				itemLines.push(line.slice(marker.contentCol));
				i++;
				continue;
			}
			// A nested list can be indented less than the content column but more
			// than this marker — still ours.
			const nested = matchMarker(line);
			if (nested && nested.indent > marker.indent && nested.indent < marker.contentCol) {
				for (let b = 0; b < blanksPending; b++) itemLines.push('');
				blanksPending = 0;
				itemLines.push(line.slice(Math.min(nested.indent, marker.contentCol)));
				i++;
				continue;
			}
			// Lazy continuation: an unindented wrapped line that starts nothing.
			if (blanksPending === 0 && !startsBlock(line)) {
				itemLines.push(line.trim());
				i++;
				continue;
			}
			break;
		}

		if (blanksPending > 0 && i < lines.length && matchMarker(lines[i])) sawBlankBetweenItems = true;

		let checked: boolean | null = null;
		const task = TASK_RE.exec(itemLines[0] ?? '');
		if (task) {
			checked = task[1].toLowerCase() === 'x';
			itemLines[0] = task[2];
		}

		const children =
			depth >= MAX_DEPTH
				? [{ type: 'paragraph', children: parseInline(itemLines.join('\n').trim()) } as BlockNode]
				: parseBlocks(itemLines, depth + 1);

		items.push({ checked, children });

		if (blanksPending >= 2) break;
	}

	if (!items.length) return null;
	tight = !sawBlankBetweenItems;
	return {
		node: { type: 'list', ordered, start: ordered ? first.start : 1, tight, items },
		next: i
	};
}

/**
 * Models are told not to wrap the response in a code block, and sometimes do it
 * anyway. An entire document inside one fence would otherwise render as a grey
 * monospace slab.
 */
function unwrapWholeDocumentFence(source: string): string {
	const trimmed = source.trim();
	// Split the first line by hand. `/^(`{3,})([^\n]*)\n/` looks equivalent and
	// is quadratic on a line of 50,000 backticks with no newline after it: the
	// engine surrenders one backtick per attempt looking for a `\n` that is not
	// there.
	const firstBreak = trimmed.indexOf('\n');
	if (firstBreak === -1) return source;
	const open = /^(`{3,}|~{3,})/.exec(trimmed.slice(0, firstBreak));
	if (!open) return source;
	// Tested on the RAW info string, not on `normaliseLang`, which collapses
	// both "no info string" and "an info string we could not parse" to "".
	// Unwrapping on the second of those would silently strip a genuine code
	// block whose info string happened to be odd.
	const info = trimmed.slice(open[1].length, firstBreak).trim();
	if (info && info.toLowerCase() !== 'markdown' && info.toLowerCase() !== 'md') return source;
	const marker = open[1];
	const rest = trimmed.slice(firstBreak + 1);
	const closeIndex = rest.lastIndexOf(marker);
	if (closeIndex === -1) return source;
	// Only unwrap when the fence really does close at the very end.
	if (rest.slice(closeIndex + marker.length).trim().length > 0) return source;
	const inner = rest.slice(0, closeIndex);
	// A fence inside the unwrapped content means it was a genuine code block.
	if (/^(`{3,}|~{3,})/m.test(inner)) return source;
	return inner;
}

/** Parse a Markdown document into blocks. Never throws. */
export function parseMarkdown(source: string | null | undefined): BlockNode[] {
	if (typeof source !== 'string' || source.length === 0) return [];
	try {
		const normalised = unwrapWholeDocumentFence(normalise(source));
		return parseBlocks(normalised.split('\n'), 0);
	} catch {
		// A parser failure must never take a dashboard down with it; the raw text
		// is still more useful to the reader than an error boundary.
		return [{ type: 'paragraph', children: [{ type: 'text', value: String(source).slice(0, MAX_INPUT) }] }];
	}
}

/* ───────────────────────────── serialisers ──────────────────────────── */

export function inlineToText(nodes: InlineNode[]): string {
	let out = '';
	for (const node of nodes) {
		switch (node.type) {
			case 'text':
				out += node.value;
				break;
			case 'code':
				out += node.value;
				break;
			case 'br':
				out += '\n';
				break;
			default:
				out += inlineToText(node.children);
		}
	}
	return out;
}

const TONE_LABEL: Record<CalloutTone, string> = {
	note: 'Note',
	tip: 'Tip',
	important: 'Important',
	warning: 'Warning',
	caution: 'Caution'
};

function blocksToTextLines(blocks: BlockNode[], indent: string, out: string[]): void {
	for (const block of blocks) {
		switch (block.type) {
			case 'heading':
				out.push('');
				out.push(indent + inlineToText(block.children));
				out.push('');
				break;
			case 'paragraph':
				out.push(indent + inlineToText(block.children).replace(/\n/g, '\n' + indent));
				out.push('');
				break;
			case 'hr':
				out.push(indent + '———');
				out.push('');
				break;
			case 'code':
				for (const line of block.value.split('\n')) out.push(indent + line);
				out.push('');
				break;
			case 'blockquote':
				blocksToTextLines(block.children, indent, out);
				break;
			case 'callout': {
				const inner: string[] = [];
				blocksToTextLines(block.children, '', inner);
				const body = inner.join('\n').trim();
				out.push(indent + TONE_LABEL[block.tone] + ': ' + body.replace(/\n/g, '\n' + indent));
				out.push('');
				break;
			}
			case 'list': {
				let n = block.start;
				for (const item of block.items) {
					const marker =
						item.checked === null
							? block.ordered
								? `${n}. `
								: '• '
							: item.checked
								? '[x] '
								: '[ ] ';
					const inner: string[] = [];
					blocksToTextLines(item.children, '', inner);
					const text = inner.join('\n').trim();
					const [head, ...tail] = text.split('\n');
					out.push(indent + marker + (head ?? ''));
					for (const line of tail) out.push(indent + '  ' + line);
					n++;
				}
				out.push('');
				break;
			}
			case 'table': {
				out.push(indent + block.header.map((c) => inlineToText(c)).join(' | '));
				for (const row of block.rows) {
					out.push(indent + row.map((c) => inlineToText(c).replace(/\n/g, ' ')).join(' | '));
				}
				out.push('');
				break;
			}
		}
	}
}

/** Readable plain text — the clipboard's `text/plain` flavour and previews. */
export function blocksToText(blocks: BlockNode[]): string {
	const out: string[] = [];
	blocksToTextLines(blocks, '', out);
	const cleaned: string[] = [];
	for (const line of out) {
		const trimmedEnd = line.replace(/\s+$/, '');
		if (trimmedEnd === '' && cleaned[cleaned.length - 1] === '') continue;
		cleaned.push(trimmedEnd);
	}
	while (cleaned.length && cleaned[0] === '') cleaned.shift();
	while (cleaned.length && cleaned[cleaned.length - 1] === '') cleaned.pop();
	return cleaned.join('\n');
}

/**
 * HTML for the clipboard's `text/html` flavour, so a paste into Word, Google
 * Docs, Notion or an email keeps its headings, lists and tables.
 *
 * ESCAPE-FIRST: every text and attribute value goes through `esc`, and the only
 * tags this function can emit are the ones written literally below. There is no
 * pass-through of source HTML, so nothing the model wrote can become markup.
 */
function esc(value: string): string {
	let out = '';
	for (let i = 0; i < value.length; i++) {
		const c = value[i];
		if (c === '&') out += '&amp;';
		else if (c === '<') out += '&lt;';
		else if (c === '>') out += '&gt;';
		else if (c === '"') out += '&quot;';
		else if (c === "'") out += '&#39;';
		else out += c;
	}
	return out;
}

function inlineToHtml(nodes: InlineNode[]): string {
	let out = '';
	for (const node of nodes) {
		switch (node.type) {
			case 'text':
				out += esc(node.value);
				break;
			case 'strong':
				out += `<strong>${inlineToHtml(node.children)}</strong>`;
				break;
			case 'em':
				out += `<em>${inlineToHtml(node.children)}</em>`;
				break;
			case 'del':
				out += `<del>${inlineToHtml(node.children)}</del>`;
				break;
			case 'code':
				out += `<code>${esc(node.value)}</code>`;
				break;
			case 'br':
				out += '<br />';
				break;
			case 'link': {
				// Re-validated rather than trusted: this is the last gate before an
				// href reaches a document the user may paste anywhere.
				const href = safeHref(node.href);
				const label = inlineToHtml(node.children);
				out += href
					? `<a href="${esc(href)}" rel="noopener noreferrer">${label}</a>`
					: label;
				break;
			}
		}
	}
	return out;
}

function blocksToHtmlParts(blocks: BlockNode[], out: string[]): void {
	for (const block of blocks) {
		switch (block.type) {
			case 'heading':
				out.push(`<h${block.level}>${inlineToHtml(block.children)}</h${block.level}>`);
				break;
			case 'paragraph':
				out.push(`<p>${inlineToHtml(block.children)}</p>`);
				break;
			case 'hr':
				out.push('<hr />');
				break;
			case 'code':
				out.push(`<pre><code>${esc(block.value)}</code></pre>`);
				break;
			case 'blockquote': {
				const inner: string[] = [];
				blocksToHtmlParts(block.children, inner);
				out.push(`<blockquote>${inner.join('')}</blockquote>`);
				break;
			}
			case 'callout': {
				const inner: string[] = [];
				blocksToHtmlParts(block.children, inner);
				out.push(
					`<blockquote><p><strong>${esc(TONE_LABEL[block.tone])}</strong></p>${inner.join('')}</blockquote>`
				);
				break;
			}
			case 'list': {
				const tag = block.ordered ? 'ol' : 'ul';
				const startAttr = block.ordered && block.start !== 1 ? ` start="${esc(String(block.start))}"` : '';
				const parts: string[] = [];
				for (const item of block.items) {
					const inner: string[] = [];
					blocksToHtmlParts(item.children, inner);
					const marker = item.checked === null ? '' : item.checked ? '\u2611 ' : '\u2610 ';
					parts.push(`<li>${marker}${inner.join('')}</li>`);
				}
				out.push(`<${tag}${startAttr}>${parts.join('')}</${tag}>`);
				break;
			}
			case 'table': {
				const head = block.header
					.map((cell, c) => {
						const a = block.align[c];
						return `<th${a ? ` align="${a}"` : ''}>${inlineToHtml(cell)}</th>`;
					})
					.join('');
				const body = block.rows
					.map((row) => {
						const cells = row
							.map((cell, c) => {
								const a = block.align[c];
								return `<td${a ? ` align="${a}"` : ''}>${inlineToHtml(cell)}</td>`;
							})
							.join('');
						return `<tr>${cells}</tr>`;
					})
					.join('');
				out.push(`<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
				break;
			}
		}
	}
}

export function blocksToHtml(blocks: BlockNode[]): string {
	const out: string[] = [];
	blocksToHtmlParts(blocks, out);
	return out.join('\n');
}
