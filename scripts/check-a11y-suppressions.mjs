#!/usr/bin/env node
/**
 * Accessibility-suppression ratchet — fails the build when someone silences a
 * new `svelte-ignore a11y*` warning instead of fixing the markup.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * The December 2026 UI/UX audit found 74 `svelte-ignore a11y` directives and 96
 * clickable `<div>`/`<span>` elements with no role. The fix pass removed all of
 * them: clickable divs became real `<button>`s, icon-only controls got
 * `aria-label`, every `<img>` got `alt`. `svelte-check` went from 281 warnings
 * to 7, none of which are accessibility warnings.
 *
 * That state is cheap to hold and expensive to rebuild. The failure mode is not
 * someone deciding to make the app inaccessible — it is a hurried PR where the
 * compiler complains, `svelte-ignore` makes the complaint go away, and nobody
 * notices in review. This check makes that choice visible.
 *
 * ── How it ratchets ──────────────────────────────────────────────────────
 *
 * A hard "zero suppressions" rule would be a lie: four genuinely cannot be
 * fixed in markup, because they are `<video>` elements playing user-uploaded
 * media for which no caption track exists. Those are listed in ALLOWED below
 * with the reason.
 *
 * Anything NOT in that list fails. Removing a suppression is always fine — the
 * check only complains when the count at a path grows or a new path appears.
 * It never auto-updates itself: adding to ALLOWED is a deliberate edit a
 * reviewer sees in the diff, which is the entire point.
 *
 * ── What it does not do ──────────────────────────────────────────────────
 *
 * It does not re-implement `svelte-check`. `npm run check` already reports the
 * real warnings; this only guards the escape hatch.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

const c = process.stdout.isTTY
	? {
			red: (s) => `\x1b[31m${s}\x1b[0m`,
			green: (s) => `\x1b[32m${s}\x1b[0m`,
			yellow: (s) => `\x1b[33m${s}\x1b[0m`,
			bold: (s) => `\x1b[1m${s}\x1b[0m`,
			dim: (s) => `\x1b[2m${s}\x1b[0m`,
		}
	: { red: (s) => s, green: (s) => s, yellow: (s) => s, bold: (s) => s, dim: (s) => s };

/**
 * Paths permitted to carry a suppression, with the count allowed and why.
 *
 * Every entry here is a `<video>` of user-uploaded media: Svelte warns that a
 * media element needs a `<track kind="captions">`, and there is no caption data
 * to point one at. The honest options are a suppression or a fake empty track
 * that lies to assistive tech; the suppression is the lesser evil.
 */
const ALLOWED = new Map([
	['src/lib/components/MediaViewer.svelte', { count: 1, why: 'user-uploaded video, no caption track exists' }],
	['src/routes/(app)/s/[slug]/[portfolioSlug]/+page.svelte', { count: 1, why: 'speaker portfolio video upload' }],
	['src/routes/(app)/v/[slug]/[productSlug]/+page.svelte', { count: 1, why: 'vendor product video upload' }],
	['src/routes/(app)/x/[slug]/[boothSlug]/+page.svelte', { count: 1, why: 'exhibitor booth video upload' }],
]);

/**
 * `[\w-]` rather than a looser class so the closing `-->` of the HTML comment
 * is not swallowed into the reported rule name.
 */
const SUPPRESSION = /svelte-ignore\s+([\w-]*a11y[\w-]*(?:\s+[\w-]*a11y[\w-]*)*)/gi;

function walk(dir, out = []) {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		const st = statSync(full);
		if (st.isDirectory()) {
			if (name === 'node_modules' || name === '.svelte-kit') continue;
			walk(full, out);
		} else if (name.endsWith('.svelte')) {
			out.push(full);
		}
	}
	return out;
}

const found = new Map();

for (const file of walk(SRC)) {
	const rel = relative(ROOT, file).split(sep).join('/');
	const text = readFileSync(file, 'utf8');
	const lines = text.split('\n');

	lines.forEach((line, i) => {
		SUPPRESSION.lastIndex = 0;
		let m;
		while ((m = SUPPRESSION.exec(line)) !== null) {
			if (!found.has(rel)) found.set(rel, []);
			found.get(rel).push({ line: i + 1, rule: m[1].trim() });
		}
	});
}

const violations = [];

for (const [path, hits] of found) {
	const allowed = ALLOWED.get(path);
	if (!allowed) {
		violations.push({ path, hits, allowed: 0 });
	} else if (hits.length > allowed.count) {
		violations.push({ path, hits, allowed: allowed.count });
	}
}

const total = [...found.values()].reduce((n, h) => n + h.length, 0);

if (violations.length === 0) {
	console.log(
		c.green(`✓ No new a11y suppressions (${total} total, all ${ALLOWED.size} known exceptions accounted for)`)
	);
	process.exit(0);
}

const newCount = violations.reduce((n, v) => n + (v.hits.length - v.allowed), 0);

console.error(c.red(c.bold(`\n✗ ${newCount} new \`svelte-ignore a11y\` suppression(s).\n`)));
console.error('  A suppression hides the warning, not the problem: the control stays');
console.error('  unreachable by keyboard and unreadable by a screen reader.\n');

for (const v of violations) {
	console.error(`  ${c.red(v.path)}${v.allowed ? c.dim(`  (${v.allowed} allowed, ${v.hits.length} found)`) : ''}`);
	for (const h of v.hits.slice(0, 6)) {
		console.error(`      line ${String(h.line).padEnd(5)} ${c.dim(h.rule)}`);
	}
	if (v.hits.length > 6) console.error(c.dim(`      …and ${v.hits.length - 6} more`));
	console.error('');
}

console.error(`  ${c.bold('Fix the markup instead:')}`);
console.error('    clickable <div>/<span>  →  <button type="button"> or <a href>');
console.error('    icon-only control       →  add aria-label');
console.error('    <img> with no alt       →  add alt, or alt="" when decorative');
console.error('    label not tied to input →  wrap in <label> or use for=/id=\n');
console.error(c.dim('  If a suppression is genuinely unavoidable (e.g. a <video> with no'));
console.error(c.dim(`  caption data), add the path to ALLOWED in ${relative(ROOT, fileURLToPath(import.meta.url)).split(sep).join('/')}`));
console.error(c.dim('  with a one-line reason, so a reviewer sees the decision in the diff.\n'));

process.exit(1);
