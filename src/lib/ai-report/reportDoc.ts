/**
 * The document model for an AI report: sections, their meaning, and the few
 * derived figures the UI shows (reading time, excerpt).
 *
 * Why a layer above the Markdown AST: the renderer treats "Executive Summary"
 * differently from "Recommendations" — a lead paragraph in a tinted panel
 * versus numbered steps with badges. That mapping has to be decided once, from
 * the heading text, rather than guessed at in the template. It also has to
 * survive the model paraphrasing its own headings, which is why
 * `classifySection` matches on a vocabulary rather than on exact titles.
 *
 * Pure and dependency-free, like `markdown.ts`: no DOM, no imports beyond the
 * sibling parser, so a `tsx` assertion script can exercise it directly.
 */
import {
	blocksToText,
	inlineToText,
	parseMarkdown,
	type BlockNode,
	type InlineNode
} from './markdown';

export type SectionKind = 'summary' | 'highlights' | 'concerns' | 'recommendations' | 'generic';

export interface ReportSection {
	/** URL-safe slug of the title, unique within the document. */
	id: string;
	kind: SectionKind;
	title: InlineNode[];
	titleText: string;
	/** Everything up to the next section heading, the heading itself excluded. */
	blocks: BlockNode[];
}

export interface ReportDoc {
	title: string | null;
	preamble: BlockNode[];
	sections: ReportSection[];
	wordCount: number;
	readingMinutes: number;
	excerpt: string;
	isEmpty: boolean;
}

const WORDS_PER_MINUTE = 220;
const EXCERPT_MAX = 200;

/**
 * Section vocabulary. Order matters and the first match wins — "Summary of
 * Risks" is a summary, not a list of concerns.
 *
 * Matched on word boundaries so "Issuer details" is not read as "issue".
 */
const CLASSIFIERS: Array<{ kind: SectionKind; pattern: RegExp }> = [
	{
		kind: 'summary',
		pattern: /\b(executive\s+summary|summary|overview|at\s+a\s+glance|tl;?dr|snapshot|big\s+picture)\b/i
	},
	{
		kind: 'concerns',
		pattern:
			/\b(concerns?|risks?|issues?|challenges?|weakness(?:es)?|warnings?|watch[-\s]?outs?|problems?|gaps?|red\s+flags?|what'?s\s+not\s+working|needs\s+attention)\b/i
	},
	{
		kind: 'recommendations',
		pattern:
			/\b(recommendations?|next\s+steps?|action\s+items?|action\s+plan|actions|suggestions?|what\s+to\s+do|opportunities|priorities)\b/i
	},
	{
		kind: 'highlights',
		pattern:
			/\b(highlights?|key\s+findings?|key\s+metrics?|key\s+takeaways?|wins|strengths?|bright\s+spots?|what'?s\s+working|what\s+went\s+well)\b/i
	}
];

export function classifySection(titleText: string): SectionKind {
	const text = (titleText ?? '').trim();
	if (!text) return 'generic';
	for (const { kind, pattern } of CLASSIFIERS) {
		if (pattern.test(text)) return kind;
	}
	return 'generic';
}

function slugify(text: string, used: Set<string>): string {
	const base =
		text
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[^\p{L}\p{N}]+/gu, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 60) || 'section';
	let id = base;
	let n = 2;
	while (used.has(id)) id = `${base}-${n++}`;
	used.add(id);
	return id;
}

/**
 * Promote "**Key Highlights**" paragraphs to headings.
 *
 * When the model ignores the format it does not drop structure entirely — it
 * writes the section names in bold on their own line. Without this rescue such
 * a report arrives as an undifferentiated stack of paragraphs and loses every
 * visual cue the renderer exists to provide.
 *
 * Only ever applied to a document with NO headings at all, so a report that
 * followed the format is never second-guessed.
 */
function rescueBoldHeadings(blocks: BlockNode[]): BlockNode[] {
	const out: BlockNode[] = [];
	for (const block of blocks) {
		if (block.type !== 'paragraph' || block.children.length === 0) {
			out.push(block);
			continue;
		}
		const children = block.children;
		const [first] = children;
		if (first.type !== 'strong') {
			out.push(block);
			continue;
		}

		// How much of the paragraph the pseudo-heading occupies. A trailing ":"
		// may sit inside or just outside the bold run, and the body frequently
		// follows on the next line of the SAME paragraph — "**Executive
		// Summary**\nYour storefront processed 42 orders" is the single most
		// common shape when the model ignores the format, so the paragraph has
		// to be split rather than skipped.
		let consumed = 1;
		const second = children[1];
		if (second && second.type === 'text' && second.value.trim() === ':') consumed = 2;

		const rest = children.slice(consumed);
		const headingEndsHere = rest.length === 0 || rest[0].type === 'br';
		if (!headingEndsHere) {
			out.push(block);
			continue;
		}

		const titleText = inlineToText([first]).trim().replace(/:$/, '').trim();
		// A whole sentence in bold is emphasis, not a heading.
		if (!titleText || titleText.length > 60) {
			out.push(block);
			continue;
		}

		out.push({ type: 'heading', level: 2, children: first.children });
		const body = rest.slice(1);
		if (body.length && !(body.length === 1 && body[0].type === 'text' && !body[0].value.trim())) {
			out.push({ type: 'paragraph', children: body });
		}
	}
	return out;
}

function firstParagraphText(blocks: BlockNode[]): string {
	for (const block of blocks) {
		if (block.type === 'paragraph') {
			const text = inlineToText(block.children).replace(/\s+/g, ' ').trim();
			if (text) return text;
		}
	}
	return '';
}

function truncate(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	const lastSpace = cut.lastIndexOf(' ');
	return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.–-]+$/, '') + '…';
}

function countWords(text: string): number {
	const matches = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu);
	return matches ? matches.length : 0;
}

/** Parse report Markdown into a structured document. Never throws. */
export function buildReportDoc(source: string | null | undefined): ReportDoc {
	const parsed = parseMarkdown(source);
	const hasHeading = parsed.some((b) => b.type === 'heading');
	const blocks = hasHeading ? parsed : rescueBoldHeadings(parsed);

	const headings = blocks.filter((b): b is Extract<BlockNode, { type: 'heading' }> => b.type === 'heading');

	let working = blocks;
	let title: string | null = null;

	// A lone leading heading that outranks every other one is the document's
	// title, not a section — the model occasionally adds one despite the prompt.
	if (headings.length > 1 && blocks[0]?.type === 'heading') {
		const lead = blocks[0];
		const outranksAll = headings.slice(1).every((h) => h.level > lead.level);
		if (outranksAll) {
			title = inlineToText(lead.children).trim() || null;
			working = blocks.slice(1);
		}
	}

	const remaining = working.filter((b): b is Extract<BlockNode, { type: 'heading' }> => b.type === 'heading');
	const sectionLevel = remaining.length ? Math.min(...remaining.map((h) => h.level)) : 0;

	const preamble: BlockNode[] = [];
	const sections: ReportSection[] = [];
	const used = new Set<string>();
	let current: ReportSection | null = null;

	for (const block of working) {
		if (block.type === 'heading' && sectionLevel > 0 && block.level === sectionLevel) {
			const titleText = inlineToText(block.children).trim();
			current = {
				id: slugify(titleText, used),
				kind: classifySection(titleText),
				title: block.children,
				titleText,
				blocks: []
			};
			sections.push(current);
			continue;
		}
		if (current) current.blocks.push(block);
		else preamble.push(block);
	}

	const fullText = blocksToText(working);
	const wordCount = countWords(fullText);

	const summarySection = sections.find((s) => s.kind === 'summary');
	const excerptSource =
		(summarySection ? firstParagraphText(summarySection.blocks) : '') ||
		firstParagraphText(preamble) ||
		sections.map((s) => firstParagraphText(s.blocks)).find(Boolean) ||
		fullText.replace(/\s+/g, ' ').trim();

	return {
		title,
		preamble,
		sections,
		wordCount,
		readingMinutes: wordCount === 0 ? 0 : Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE)),
		excerpt: truncate(excerptSource.replace(/\s+/g, ' ').trim(), EXCERPT_MAX),
		isEmpty: working.length === 0
	};
}
