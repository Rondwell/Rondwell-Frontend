/**
 * HQ "Demo Requests" admin API client.
 *
 * Talks to admin-service under `/api/v1/admin/demos` (adminAuth + RBAC:
 * `demos.view` / `demos.manage` / `demos.export`).
 *
 * ── Why `adminFetch` and not a local `request()` ─────────────────────────
 *
 * `adminNps.services.ts` hand-rolls its own wrapper whose `authHeaders()`
 * REPLACES `options.headers` wholesale, so a caller can never add a header
 * (every call silently gets `Content-Type: application/json`, even a GET, and
 * an `Accept: text/csv` would be dropped on the floor). `$lib/services/admin.fetch`
 * already does everything that wrapper does — reads `admin_token`, throws
 * "Not authenticated" when it is missing, clears `admin_token` + `admin_user`
 * and bounces to `/hq/login` on 401 — but MERGES caller headers via
 * `new Headers(options.headers)` and only defaults `Content-Type` when the
 * caller did not set one. So this module uses `adminFetch` and keeps the
 * envelope unwrapping local.
 */
import { browser } from '$app/environment';
import { adminFetch } from '$lib/services/admin.fetch';
import { throwApiError } from '$lib/utils/errorMessage';

const API_URL = import.meta.env.VITE_API_URL || '';
const BASE = `${API_URL}/api/v1/admin/demos`;

/* ── Contract types (mirror the backend Mongoose model) ─────────────────── */

export type DemoRequestType = 'DEMO' | 'CONTACT';
export type DemoRequestStatus =
	| 'NEW'
	| 'CONTACTED'
	| 'QUALIFIED'
	| 'SCHEDULED'
	| 'WON'
	| 'LOST'
	| 'SPAM';
export type DemoRequestSource =
	| 'REQUEST_DEMO_PAGE'
	| 'CONTACT_PAGE'
	| 'PRICING_PAGE'
	| 'EDGE_PANEL'
	| 'FOOTER'
	| 'OTHER';
export type DemoDeviceType = 'desktop' | 'mobile' | 'tablet';
export type DemoDateRange = '7d' | '30d' | '90d' | '6m' | '12m' | 'all';

export interface DemoUtm {
	source?: string;
	medium?: string;
	campaign?: string;
	term?: string;
	content?: string;
}

export interface DemoRequestNote {
	_id?: string;
	adminId?: string;
	adminName?: string;
	adminEmail?: string;
	note: string;
	createdAt: string;
}

export interface DemoStatusHistoryEntry {
	_id?: string;
	from: DemoRequestStatus | string;
	to: DemoRequestStatus | string;
	adminEmail?: string;
	adminName?: string;
	note?: string;
	at: string;
}

export interface DemoRequestItem {
	_id: string;
	requestType: DemoRequestType;
	status: DemoRequestStatus;
	source: DemoRequestSource;
	reference: string;

	name: string;
	email: string;
	company?: string;
	phone?: string;
	jobRole?: string;
	teamSize?: string;
	eventType?: string;
	estimatedAttendees?: number;
	preferredDate?: string | null;
	timezone?: string;
	message?: string;
	wantsAccount: boolean;

	utm?: DemoUtm;
	referrer?: string;
	landingPath?: string;
	pagePath?: string;
	deviceType: DemoDeviceType;
	country?: string;
	sessionId?: string;

	notes: DemoRequestNote[];
	assignedToAdminId?: string | null;
	assignedToName?: string;
	assignedToEmail?: string;
	statusHistory: DemoStatusHistoryEntry[];

	closedAt?: string | null;
	lostReason?: string;
	confirmationEmailSent: boolean;
	adminAlertEmailSent: boolean;

	createdAt: string;
	updatedAt: string;
}

/** FLAT envelope — the backend returns these keys directly inside `data`. */
export interface DemoRequestsPage {
	items: DemoRequestItem[];
	total: number;
	page: number;
	limit: number;
	totalPages: number;
}

export interface DemoOverview {
	range: DemoDateRange | string;
	total: number;
	demoCount: number;
	contactCount: number;
	newCount: number;
	contactedCount: number;
	qualifiedCount: number;
	scheduledCount: number;
	wonCount: number;
	lostCount: number;
	spamCount: number;
	conversionRatePct: number;
	avgResponseHours: number | null;
	unassignedCount: number;
	byStatus: Array<{ status: DemoRequestStatus | string; count: number }>;
	bySource: Array<{ source: DemoRequestSource | string; count: number }>;
	byType: Array<{ requestType: DemoRequestType | string; count: number }>;
	trend: Array<{ period: string; total: number; demos: number; contacts: number; won: number }>;
}

export interface VisitorOverview {
	range: DemoDateRange | string;
	pageViews: number;
	uniqueVisitors: number;
	sessions: number;
	ctaClicks: number;
	requestDemoClicks: number;
	clickThroughRatePct: number;
	topPages: Array<{ path: string; views: number; uniqueVisitors: number }>;
	topSources: Array<{ source: string; visits: number }>;
	topCtas: Array<{ name: string; clicks: number }>;
	byDevice: Array<{ deviceType: DemoDeviceType | string; count: number }>;
	trend: Array<{ period: string; pageViews: number; uniqueVisitors: number; ctaClicks: number }>;
	retentionDays: number;
}

export interface DemoRequestListParams {
	page?: number;
	limit?: number;
	search?: string;
	requestType?: string;
	status?: string;
	source?: string;
	assigned?: string;
	from?: string;
	to?: string;
	range?: string;
	sort?: string;
}

/* ── Internals ──────────────────────────────────────────────────────────── */

async function request<T>(path: string, options: RequestInit = {}, fallback = 'Request failed'): Promise<T> {
	const res = await adminFetch(`${BASE}${path}`, options);
	if (!res.ok) await throwApiError(res, fallback);
	const body = await res.json();
	return body?.data as T;
}

/** Shared query-string builder so the list and the CSV export never drift. */
function buildListQuery(params: DemoRequestListParams = {}): URLSearchParams {
	const qs = new URLSearchParams();
	if (params.page) qs.set('page', String(params.page));
	if (params.limit) qs.set('limit', String(params.limit));
	if (params.search?.trim()) qs.set('search', params.search.trim());
	if (params.requestType && params.requestType !== 'ALL') qs.set('requestType', params.requestType);
	if (params.status && params.status !== 'ALL') qs.set('status', params.status);
	if (params.source && params.source !== 'ALL') qs.set('source', params.source);
	if (params.assigned && params.assigned !== 'ALL') qs.set('assigned', params.assigned);
	if (params.from) qs.set('from', params.from);
	if (params.to) qs.set('to', params.to);
	if (params.range && params.range !== 'ALL') qs.set('range', params.range);
	if (params.sort) qs.set('sort', params.sort);
	return qs;
}

/* ── Reads ──────────────────────────────────────────────────────────────── */

export async function getDemoOverview(range: DemoDateRange = '30d'): Promise<DemoOverview> {
	return request<DemoOverview>(
		`/overview?range=${encodeURIComponent(range)}`,
		{},
		'Failed to load demo request analytics'
	);
}

export async function getVisitorOverview(range: DemoDateRange = '30d'): Promise<VisitorOverview> {
	return request<VisitorOverview>(
		`/metrics/visitors?range=${encodeURIComponent(range)}`,
		{},
		'Failed to load visitor analytics'
	);
}

export async function getDemoRequests(params: DemoRequestListParams = {}): Promise<DemoRequestsPage> {
	const qs = buildListQuery(params);
	const page = await request<DemoRequestsPage>(
		`/?${qs.toString()}`,
		{},
		'Failed to load demo requests'
	);
	// Defensive: a malformed envelope must not crash `.items.length` in the page.
	return {
		items: Array.isArray(page?.items) ? page.items : [],
		total: Number(page?.total ?? 0),
		page: Number(page?.page ?? params.page ?? 1),
		limit: Number(page?.limit ?? params.limit ?? 20),
		totalPages: Number(page?.totalPages ?? 1)
	};
}

export async function getDemoRequest(id: string): Promise<DemoRequestItem> {
	return request<DemoRequestItem>(
		`/${encodeURIComponent(id)}`,
		{},
		'Failed to load demo request'
	);
}

/* ── Writes ─────────────────────────────────────────────────────────────── */

export async function updateDemoStatus(
	id: string,
	body: { status: DemoRequestStatus; note?: string; lostReason?: string }
): Promise<DemoRequestItem> {
	return request<DemoRequestItem>(
		`/${encodeURIComponent(id)}/status`,
		{ method: 'PATCH', body: JSON.stringify(body) },
		'Failed to update status'
	);
}

export async function addDemoNote(id: string, note: string): Promise<DemoRequestItem> {
	return request<DemoRequestItem>(
		`/${encodeURIComponent(id)}/notes`,
		{ method: 'POST', body: JSON.stringify({ note }) },
		'Failed to add note'
	);
}

export async function assignDemo(
	id: string,
	body: { adminId?: string; name?: string; email?: string }
): Promise<DemoRequestItem> {
	return request<DemoRequestItem>(
		`/${encodeURIComponent(id)}/assign`,
		{ method: 'PATCH', body: JSON.stringify(body) },
		'Failed to assign request'
	);
}

/* ── CSV export ─────────────────────────────────────────────────────────── */

/**
 * Streams `/export.csv` with the admin bearer token and saves it via an object
 * URL. `adminFetch` is reused so a 401 still bounces to login; `Accept` is
 * merged (not overwritten) because this wrapper respects caller headers.
 */
export async function exportDemoRequestsCsv(params: DemoRequestListParams = {}): Promise<void> {
	if (!browser) return;

	const qs = buildListQuery({ ...params, page: undefined, limit: undefined });
	const query = qs.toString();

	const res = await adminFetch(`${BASE}/export.csv${query ? `?${query}` : ''}`, {
		headers: { Accept: 'text/csv' }
	});
	if (!res.ok) await throwApiError(res, 'Failed to export CSV');

	const blob = await res.blob();
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = `rondwell-demo-requests-${new Date().toISOString().slice(0, 10)}.csv`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(url);
}
