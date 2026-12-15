import { throwApiError } from '$lib/utils/errorMessage';

/**
 * Public (unauthenticated) Help Center reader.
 *
 * The Help Center is authored in the admin HQ (`/hq/help-center`) and stored in
 * the admin service. These two endpoints are the PUBLIC face of that library —
 * they are mounted under the admin service's prefix so no gateway change is
 * required, but they carry NO auth header and serve PUBLISHED articles only.
 *
 * Deliberately separate from `adminHelpCenter.services.ts`: that module attaches
 * an admin bearer token to everything. Reusing it here would make a marketing
 * visitor's request look like a failed admin call (and 401 them) instead of
 * simply returning the published library.
 *
 * Not to be confused with `$lib/content/helpCenter.ts`, which is the STATIC
 * manifest the Edge Panel imports synchronously during SSR. That file stays.
 */
const BASE = `${import.meta.env.VITE_API_URL || ''}/api/v1/admin/help-articles`;

/** Mirrors `HelpLinkKind` on the admin service's `HelpArticle` model. */
export type HelpLinkKind = 'STATIC' | 'LATEST_EVENT' | 'LATEST_COLLECTION' | 'CREATE_EVENT';

export interface HelpArticleLink {
	kind: HelpLinkKind;
	label: string;
	/**
	 * For `STATIC` this is a full app path (`/pricing`).
	 * For `LATEST_EVENT` / `LATEST_COLLECTION` it is the SUFFIX appended after
	 * the resolved id (`/registration`). Ignored for `CREATE_EVENT`.
	 */
	path: string;
	description?: string;
}

/** The card-sized shape returned by the index endpoint. */
export interface HelpArticleSummary {
	slug: string;
	title: string;
	excerpt: string;
	category: string;
	icon: string;
	tags: string[];
	order: number;
}

/** The full article returned by the detail endpoint. */
export interface HelpArticleDetail extends HelpArticleSummary {
	bodyHtml: string;
	coverImageUrl: string;
	relatedLinks: HelpArticleLink[];
	seoTitle: string;
	seoDescription: string;
	authorName: string;
	publishedAt: string;
	updatedAt: string;
	viewCount: number;
}

const LINK_KINDS: HelpLinkKind[] = ['STATIC', 'LATEST_EVENT', 'LATEST_COLLECTION', 'CREATE_EVENT'];

function str(value: unknown): string {
	return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function strArray(value: unknown): string[] {
	return Array.isArray(value) ? value.map(str).filter(Boolean) : [];
}

/**
 * Normalise one related link.
 *
 * An unrecognised `kind` is coerced to `STATIC` rather than dropped — a link
 * written by a newer admin build should still render as a plain path instead of
 * silently disappearing from the published guide.
 */
function normalizeLink(raw: any): HelpArticleLink {
	const kind = str(raw?.kind).toUpperCase() as HelpLinkKind;
	return {
		kind: LINK_KINDS.includes(kind) ? kind : 'STATIC',
		label: str(raw?.label),
		path: str(raw?.path),
		description: str(raw?.description) || undefined
	};
}

function normalizeSummary(raw: any): HelpArticleSummary {
	return {
		slug: str(raw?.slug),
		title: str(raw?.title),
		excerpt: str(raw?.excerpt),
		category: str(raw?.category),
		icon: str(raw?.icon),
		tags: strArray(raw?.tags),
		order: Number.isFinite(Number(raw?.order)) ? Number(raw.order) : 100
	};
}

function normalizeDetail(raw: any): HelpArticleDetail {
	return {
		...normalizeSummary(raw),
		bodyHtml: str(raw?.bodyHtml),
		coverImageUrl: str(raw?.coverImageUrl),
		relatedLinks: Array.isArray(raw?.relatedLinks)
			? raw.relatedLinks.map(normalizeLink).filter((l: HelpArticleLink) => !!l.label)
			: [],
		seoTitle: str(raw?.seoTitle),
		seoDescription: str(raw?.seoDescription),
		authorName: str(raw?.authorName),
		publishedAt: str(raw?.publishedAt),
		updatedAt: str(raw?.updatedAt),
		viewCount: Number.isFinite(Number(raw?.viewCount)) ? Number(raw.viewCount) : 0
	};
}

/**
 * Every published article, card-sized.
 *
 * Throws on a real failure so the index can show an error state with a retry
 * rather than an empty library that looks like "we have no help articles".
 */
export async function listPublishedArticles(): Promise<HelpArticleSummary[]> {
	const res = await fetch(BASE, { headers: { Accept: 'application/json' } });

	if (!res.ok) await throwApiError(res, 'Could not load help articles');

	const json = await res.json().catch(() => null);
	const items = json?.data?.items;
	return Array.isArray(items) ? items.map(normalizeSummary).filter((a) => !!a.slug) : [];
}

/**
 * One published article by slug.
 *
 * Returns `null` for 404 instead of throwing: "this article does not exist" is a
 * page state, not an error. Anything else (500, offline) still throws so the
 * caller can tell a missing article apart from a broken backend.
 */
export async function getPublishedArticle(slug: string): Promise<HelpArticleDetail | null> {
	const clean = str(slug).trim();
	if (!clean) return null;

	const res = await fetch(`${BASE}/${encodeURIComponent(clean)}`, {
		headers: { Accept: 'application/json' }
	});

	if (res.status === 404) return null;
	if (!res.ok) await throwApiError(res, 'Could not load this help article');

	const json = await res.json().catch(() => null);
	const data = json?.data;
	if (!data || !str(data.slug)) return null;

	return normalizeDetail(data);
}
