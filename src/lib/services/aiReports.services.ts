/**
 * Client for the AI analytics endpoints: generate a report, save it, list and
 * manage saved ones, and ask a one-off question.
 *
 * Supersedes `generateAnalyticsSummary` / `chatWithAnalytics` in
 * `analytics.services.ts`, which the five dashboards each called directly.
 *
 * Two rules the components depend on:
 *
 *   1. NOTHING HERE THROWS. Every method resolves to an `AiResult`, so a
 *      caller can never render a rejected promise as if it were a report. The
 *      old pages did `aiSummary = result.summary || result.error`, which put
 *      the error text where the report goes — harmless when the report was
 *      read-only, and a trap now that a report can be SAVED.
 *   2. Responses are shaped before they are returned. A field the backend
 *      omits becomes a sane default rather than `undefined` reaching the DOM.
 */
import { authFetch } from '$lib/services/api.client';
import type {
	AiChatAnswer,
	AiEntityType,
	AiReportsApi,
	AiResult,
	GeneratedAiReport,
	SavedAiReport,
	SavedAiReportPage
} from '$lib/ai-report/types';

const BASE_URL = import.meta.env.VITE_API_URL;
const AI_API = `${BASE_URL}/api/ai/analytics`;

const NETWORK_ERROR = "Couldn't reach the AI service. Check your connection and try again.";

function ok<T>(data: T): AiResult<T> {
	return { ok: true, data };
}

function fail(error: string, status?: number, code?: string): AiResult<never> {
	return { ok: false, error, status, code };
}

/**
 * Read the server's own explanation out of a failed response.
 *
 * The AI service deliberately sends a message that is safe to display — "no
 * analytics data for this event yet", "the assistant is busy" — and the status
 * fallbacks here only cover the cases where it cannot (a gateway 502, say).
 */
async function failureFrom(res: Response, fallback: string): Promise<AiResult<never>> {
	let message = '';
	let code: string | undefined;
	try {
		const body = await res.json();
		const candidate = body?.error ?? body?.message;
		if (typeof candidate === 'string' && candidate.trim()) message = candidate.trim();
		if (typeof body?.code === 'string') code = body.code;
	} catch {
		/* not JSON — fall back on the status */
	}
	if (!message) {
		if (res.status === 401) message = 'Please sign in again to use AI insights.';
		else if (res.status === 403) message = "You don't have access to these insights.";
		else if (res.status === 429)
			message = 'The AI assistant is busy right now. Please try again in a minute.';
		else if (res.status >= 500)
			message = 'AI insights are temporarily unavailable. Please try again shortly.';
		else message = fallback;
	}
	return fail(message, res.status, code);
}

function asString(value: unknown, fallback = ''): string {
	return typeof value === 'string' ? value : fallback;
}

/** A saved report, or `null` when the payload is too malformed to render. */
function toSavedReport(raw: unknown): SavedAiReport | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	const id = asString(r.id) || asString(r._id);
	const content = asString(r.content);
	if (!id || !content) return null;
	return {
		id,
		entityType: asString(r.entityType, 'event') as AiEntityType,
		entityId: asString(r.entityId),
		title: asString(r.title) || 'Untitled report',
		content,
		generatedAt: asString(r.generatedAt) || asString(r.savedAt),
		savedAt: asString(r.savedAt) || asString(r.generatedAt)
	};
}

async function postJson(path: string, body: unknown): Promise<Response> {
	return authFetch(AI_API + path, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
}

export const aiReportsApi: AiReportsApi = {
	async generate(entityType: AiEntityType, entityId: string) {
		try {
			const res = await postJson('/summary', { entityType, entityId });
			if (!res.ok) return await failureFrom(res, 'Unable to generate a summary right now.');
			const json = await res.json();
			const data = json?.data ?? json;
			const content = asString(data?.summary);
			if (!content.trim()) return fail('The AI returned an empty summary. Please try again.');
			// A backend that predates saved reports sends no `reportId` at all.
			// Normalising to null is what makes the Save button disable itself
			// rather than post to an endpoint that is not there.
			const rawId = data?.reportId;
			return ok<GeneratedAiReport>({
				content,
				generatedAt: asString(data?.generatedAt) || new Date().toISOString(),
				reportId: typeof rawId === 'string' && rawId.length > 0 ? rawId : null
			});
		} catch {
			return fail(NETWORK_ERROR);
		}
	},

	async list(entityType: AiEntityType, entityId: string, opts = {}) {
		try {
			const params = new URLSearchParams({ entityType, entityId });
			if (opts.cursor) params.set('cursor', opts.cursor);
			if (opts.limit) params.set('limit', String(opts.limit));
			const res = await authFetch(`${AI_API}/reports?${params.toString()}`);
			if (res.status === 404) {
				// The endpoint itself is missing, which is a deployment skew rather
				// than "this entity has none". Saying so beats showing an empty
				// list that silently loses the user's saved work.
				return fail('Saved reports are not available yet.', 404);
			}
			if (!res.ok) return await failureFrom(res, "Saved reports couldn't be loaded.");
			const json = await res.json();
			const data = json?.data ?? json;
			const reports = Array.isArray(data?.reports)
				? (data.reports.map(toSavedReport).filter(Boolean) as SavedAiReport[])
				: [];
			const total = typeof data?.total === 'number' ? data.total : reports.length;
			const maxSaved = typeof data?.maxSaved === 'number' ? data.maxSaved : 50;
			const nextCursor = typeof data?.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
			return ok<SavedAiReportPage>({ reports, nextCursor, total, maxSaved });
		} catch {
			return fail(NETWORK_ERROR);
		}
	},

	async save(reportId: string, title?: string) {
		try {
			const res = await postJson(`/reports/${encodeURIComponent(reportId)}/save`, title ? { title } : {});
			if (!res.ok) return await failureFrom(res, "The report couldn't be saved.");
			const json = await res.json();
			const report = toSavedReport((json?.data ?? json)?.report ?? json?.data ?? json);
			if (!report) return fail("The report was saved but couldn't be read back. Reload to see it.");
			return ok(report);
		} catch {
			return fail(NETWORK_ERROR);
		}
	},

	async rename(id: string, title: string) {
		try {
			const res = await authFetch(`${AI_API}/reports/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ title })
			});
			if (!res.ok) return await failureFrom(res, "The report couldn't be renamed.");
			const json = await res.json();
			const report = toSavedReport((json?.data ?? json)?.report ?? json?.data ?? json);
			if (!report) return fail("The report couldn't be renamed.");
			return ok(report);
		} catch {
			return fail(NETWORK_ERROR);
		}
	},

	async remove(id: string) {
		try {
			const res = await authFetch(`${AI_API}/reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
			if (!res.ok) return await failureFrom(res, "The report couldn't be deleted.");
			return ok(null);
		} catch {
			return fail(NETWORK_ERROR);
		}
	},

	async ask(entityType: AiEntityType, entityId: string, question: string) {
		try {
			const res = await postJson('/chat', { entityType, entityId, question });
			if (!res.ok) return await failureFrom(res, 'Unable to answer that right now.');
			const json = await res.json();
			const data = json?.data ?? json;
			const answer = asString(data?.answer);
			if (!answer.trim()) return fail('The AI returned an empty answer. Please try again.');
			return ok<AiChatAnswer>({
				answer,
				generatedAt: asString(data?.generatedAt) || new Date().toISOString()
			});
		} catch {
			return fail(NETWORK_ERROR);
		}
	}
};

export default aiReportsApi;
