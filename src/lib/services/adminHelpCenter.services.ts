/**
 * HQ "Help Center" admin API client.
 *
 * Talks to admin-service under `/api/v1/admin/help-center` (adminAuth + RBAC:
 * `help_center.view` / `help_center.create` / `help_center.publish` /
 * `help_center.delete`).
 *
 * ── Why `adminFetch` and not a local `request()` ─────────────────────────
 *
 * `$lib/services/admin.fetch` already does everything a hand-rolled wrapper
 * would — reads `admin_token`, throws "Not authenticated" when it is missing,
 * clears `admin_token` + `admin_user` and bounces to `/hq/login` on 401 — but
 * it MERGES caller headers via `new Headers(options.headers)` instead of
 * replacing them, and (critically for `uploadHelpImage` below) it only defaults
 * `Content-Type: application/json` when the body is NOT a `FormData`. See the
 * note on `uploadHelpImage`.
 *
 * Envelope: every endpoint answers `{ success, data }` or `{ success, message }`,
 * so unwrapping stays local to `request()`.
 */
import { adminFetch } from '$lib/services/admin.fetch';
import { throwApiError } from '$lib/utils/errorMessage';

const API_URL = import.meta.env.VITE_API_URL || '';
const BASE = `${API_URL}/api/v1/admin/help-center`;

/* ── Contract types (mirror the backend Mongoose model) ─────────────────── */

export type HelpArticleStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export type HelpLinkKind = 'STATIC' | 'LATEST_EVENT' | 'LATEST_COLLECTION' | 'CREATE_EVENT';

/**
 * A contextual deep link rendered under a published guide.
 *
 * `path` means different things per `kind`:
 *  - `STATIC`            → a full app path, e.g. `/pricing`
 *  - `LATEST_EVENT`      → the SUFFIX appended after the resolved event id,
 *                          e.g. `/registration` → `/events/<id>/registration`
 *  - `LATEST_COLLECTION` → the SUFFIX appended after the resolved collection id
 *  - `CREATE_EVENT`      → ignored; always resolves to `/create-event`
 */
export interface HelpArticleLink {
	kind: HelpLinkKind;
	label: string;
	path: string;
	description?: string;
}

export interface HelpArticleRevision {
	_id?: string;
	title: string;
	bodyHtml: string;
	editedByName?: string;
	editedAt: string;
}

export interface HelpArticleItem {
	_id: string;
	slug: string;
	title: string;
	excerpt: string;
	category: string;
	bodyHtml: string;
	status: HelpArticleStatus;

	coverImageUrl?: string;
	icon?: string;
	tags: string[];
	order: number;
	relatedLinks: HelpArticleLink[];

	seoTitle?: string;
	seoDescription?: string;

	authorAdminId?: string;
	authorName?: string;
	lastEditedByName?: string;

	publishedAt?: string | null;
	viewCount: number;
	isSystem: boolean;
	revisions?: HelpArticleRevision[];

	createdAt: string;
	updatedAt: string;
}

/** FLAT envelope — the backend returns these keys directly inside `data`. */
export interface HelpArticlesPage {
	items: HelpArticleItem[];
	total: number;
	page: number;
	limit: number;
	totalPages: number;
}

export interface HelpOverview {
	total: number;
	published: number;
	draft: number;
	archived: number;
	byCategory: Array<{ category: string; count: number }>;
	recent: HelpArticleItem[];
}

export interface HelpArticleListParams {
	page?: number;
	limit?: number;
	search?: string;
	status?: string;
	category?: string;
	sort?: string;
}

/** Writable shape for create / update. The backend forces DRAFT on create. */
export interface HelpArticleInput {
	title?: string;
	slug?: string;
	excerpt?: string;
	category?: string;
	bodyHtml?: string;
	coverImageUrl?: string;
	icon?: string;
	tags?: string[];
	order?: number;
	relatedLinks?: HelpArticleLink[];
	seoTitle?: string;
	seoDescription?: string;
}

export interface HelpSeedResult {
	created: number;
	skipped: number;
}

/**
 * The category allow-list shared with the backend model. Kept here so the HQ
 * composer and the public site never drift from the server's enum.
 */
export const HELP_CATEGORIES = [
	'Getting Started',
	'Events',
	'Ticketing',
	'Check-in',
	'Participants',
	'Seating',
	'Planning',
	'Collections',
	'Community',
	'Payments',
	'Analytics',
	'Account',
	'Vendors'
] as const;

export type HelpCategory = (typeof HELP_CATEGORIES)[number];

/* ── Internals ──────────────────────────────────────────────────────────── */

async function request<T>(
	path: string,
	options: RequestInit = {},
	fallback = 'Request failed'
): Promise<T> {
	const res = await adminFetch(`${BASE}${path}`, options);
	if (!res.ok) await throwApiError(res, fallback);
	const body = await res.json();
	return body?.data as T;
}

function buildListQuery(params: HelpArticleListParams = {}): URLSearchParams {
	const qs = new URLSearchParams();
	if (params.page) qs.set('page', String(params.page));
	if (params.limit) qs.set('limit', String(params.limit));
	if (params.search?.trim()) qs.set('search', params.search.trim());
	if (params.status && params.status !== 'ALL') qs.set('status', params.status);
	if (params.category && params.category !== 'ALL') qs.set('category', params.category);
	if (params.sort) qs.set('sort', params.sort);
	return qs;
}

/* ── Reads ──────────────────────────────────────────────────────────────── */

export async function getHelpOverview(): Promise<HelpOverview> {
	const data = await request<HelpOverview>('/overview', {}, 'Failed to load help centre stats');
	// Defensive: a malformed envelope must not crash `.byCategory.length` in the page.
	return {
		total: Number(data?.total ?? 0),
		published: Number(data?.published ?? 0),
		draft: Number(data?.draft ?? 0),
		archived: Number(data?.archived ?? 0),
		byCategory: Array.isArray(data?.byCategory) ? data.byCategory : [],
		recent: Array.isArray(data?.recent) ? data.recent : []
	};
}

export async function listHelpArticles(
	params: HelpArticleListParams = {}
): Promise<HelpArticlesPage> {
	const qs = buildListQuery(params);
	const query = qs.toString();
	const data = await request<HelpArticlesPage>(
		`/${query ? `?${query}` : ''}`,
		{},
		'Failed to load help articles'
	);
	return {
		items: Array.isArray(data?.items) ? data.items : [],
		total: Number(data?.total ?? 0),
		page: Number(data?.page ?? params.page ?? 1),
		limit: Number(data?.limit ?? params.limit ?? 20),
		totalPages: Number(data?.totalPages ?? 1)
	};
}

export async function getHelpArticle(id: string): Promise<HelpArticleItem> {
	return request<HelpArticleItem>(
		`/${encodeURIComponent(id)}`,
		{},
		'Failed to load this help article'
	);
}

/* ── Writes ─────────────────────────────────────────────────────────────── */

export async function createHelpArticle(body: HelpArticleInput): Promise<HelpArticleItem> {
	return request<HelpArticleItem>(
		'/',
		{ method: 'POST', body: JSON.stringify(body) },
		'Failed to create the article'
	);
}

export async function updateHelpArticle(
	id: string,
	body: HelpArticleInput
): Promise<HelpArticleItem> {
	return request<HelpArticleItem>(
		`/${encodeURIComponent(id)}`,
		{ method: 'PATCH', body: JSON.stringify(body) },
		'Failed to save the article'
	);
}

export async function publishHelpArticle(id: string): Promise<HelpArticleItem> {
	return request<HelpArticleItem>(
		`/${encodeURIComponent(id)}/publish`,
		{ method: 'PATCH' },
		'Failed to publish the article'
	);
}

export async function unpublishHelpArticle(id: string): Promise<HelpArticleItem> {
	return request<HelpArticleItem>(
		`/${encodeURIComponent(id)}/unpublish`,
		{ method: 'PATCH' },
		'Failed to unpublish the article'
	);
}

export async function archiveHelpArticle(id: string): Promise<HelpArticleItem> {
	return request<HelpArticleItem>(
		`/${encodeURIComponent(id)}/archive`,
		{ method: 'PATCH' },
		'Failed to archive the article'
	);
}

/** Refused with 409 by the backend when the article is a seeded built-in. */
export async function deleteHelpArticle(id: string): Promise<void> {
	await request<unknown>(
		`/${encodeURIComponent(id)}`,
		{ method: 'DELETE' },
		'Failed to delete the article'
	);
}

/** Idempotent: existing slugs are skipped rather than overwritten. */
export async function seedBuiltInArticles(): Promise<HelpSeedResult> {
	const data = await request<HelpSeedResult>(
		'/seed',
		{ method: 'POST' },
		'Failed to seed the built-in library'
	);
	return {
		created: Number(data?.created ?? 0),
		skipped: Number(data?.skipped ?? 0)
	};
}

/* ── Image upload ───────────────────────────────────────────────────────── */

/**
 * Uploads one image and returns its public URL.
 *
 * ── Why the Content-Type header is never set here ────────────────────────
 *
 * `multipart/form-data` is only parseable with the `boundary=` parameter the
 * browser generates when it serialises a `FormData`. Setting the header by
 * hand (or letting a helper default it to `application/json`) ships a body the
 * server's multer parser cannot read, and every upload fails with "Unexpected
 * end of form" / "image is required".
 *
 * `adminFetch` is safe for this because it guards its default:
 *   `if (!headers.has('Content-Type') && !(options.body instanceof FormData))`
 * so a FormData body travels with no Content-Type and the browser fills in the
 * boundary. We pass no `headers` at all to keep that guarantee explicit — if
 * that guard is ever removed, this call must switch to a bare `fetch()` with
 * only the Authorization header rather than gain a Content-Type here.
 *
 * The multipart field name is `image`, matching
 * `POST /api/v1/admin/help-center/images`.
 */
export async function uploadHelpImage(file: File): Promise<string> {
	const formData = new FormData();
	formData.append('image', file);

	const res = await adminFetch(`${BASE}/images`, {
		method: 'POST',
		body: formData
	});

	if (!res.ok) await throwApiError(res, 'Failed to upload image');

	const payload = await res.json();
	const url = payload?.data?.url ?? payload?.url;
	if (!url || typeof url !== 'string') {
		throw new Error('Upload succeeded without an image URL');
	}
	return url;
}
