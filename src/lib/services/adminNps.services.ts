import { browser } from '$app/environment';
import { throwApiError } from '$lib/utils/errorMessage';

const API_URL = import.meta.env.VITE_API_URL || '';
const BASE = `${API_URL}/api/v1/admin/nps`;

export type NpsDateRange = '30d' | '90d' | '6m' | '12m' | 'all';
export type NpsCategory = 'DETRACTOR' | 'PASSIVE' | 'PROMOTER';
export type NpsTriageStatus = 'NEW' | 'REVIEWED' | 'FOLLOWED_UP' | 'RESOLVED';

export interface NpsTriggerRule {
	action: string;
	label: string;
	enabled: boolean;
	weight: number;
	immediateTrigger: boolean;
}

export interface NpsConfig {
	_id: string;
	key: string;
	enabled: boolean;
	campaignVersion: number;
	campaignName: string;
	question: string;
	completedCooldownDays: number;
	dismissCooldownDays: number;
	impressionCooldownHours: number;
	maxDismissalsBeforeLongSnooze: number;
	longSnoozeDays: number;
	minAccountAgeDays: number;
	minEngagementPoints: number;
	sampleRatePercent: number;
	triggers: NpsTriggerRule[];
	updatedByAdminEmail?: string;
	updatedAt?: string;
}

export interface NpsOverview {
	range: NpsDateRange;
	enabled: boolean;
	campaignVersion: number;
	campaignName: string;
	nps: number | null;
	previousNps: number | null;
	delta: number | null;
	totalResponses: number;
	promoters: number;
	passives: number;
	detractors: number;
	promoterPct: number;
	passivePct: number;
	detractorPct: number;
	totalImpressions: number;
	responseRatePct: number;
	activeCooldownUsers: number;
	optedOutUsers: number;
	openActionableCount: number;
	histogram: Array<{ score: number; count: number; category: NpsCategory }>;
	trend: Array<{
		period: string;
		nps: number;
		responses: number;
		promoters: number;
		passives: number;
		detractors: number;
	}>;
	byRole: Array<{
		role: string;
		nps: number;
		total: number;
		promoters: number;
		passives: number;
		detractors: number;
	}>;
	byTrigger: Array<{
		triggerAction: string;
		label: string;
		nps: number;
		total: number;
		promoters: number;
		passives: number;
		detractors: number;
	}>;
	promoterDrivers: Array<{ tag: string; count: number }>;
	detractorDrivers: Array<{ tag: string; count: number }>;
}

export interface NpsResponseItem {
	_id: string;
	userId: string;
	userEmail: string;
	userName: string;
	userRole: string;
	score: number;
	category: NpsCategory;
	tags: string[];
	comment: string;
	followUpRequested: boolean;
	triggerAction: string;
	pagePath: string;
	deviceType: 'mobile' | 'tablet' | 'desktop';
	campaignVersion: number;
	campaignName: string;
	status: NpsTriageStatus;
	adminNotes: Array<{
		_id: string;
		note: string;
		adminId: string;
		adminName: string;
		adminEmail: string;
		createdAt: string;
	}>;
	resolvedByAdminEmail?: string | null;
	resolvedAt?: string | null;
	createdAt: string;
}

export interface NpsResponsesPage {
	items: NpsResponseItem[];
	total: number;
	page: number;
	limit: number;
	totalPages: number;
}

function authHeaders(): Headers {
	const headers = new Headers({ 'Content-Type': 'application/json' });
	const token = browser ? localStorage.getItem('admin_token') : null;
	if (!token) throw new Error('Not authenticated');
	headers.set('Authorization', `Bearer ${token}`);
	return headers;
}

async function request(path: string, options: RequestInit = {}): Promise<any> {
	const res = await fetch(`${BASE}${path}`, { ...options, headers: authHeaders() });

	if (res.status === 401 && browser) {
		localStorage.removeItem('admin_token');
		localStorage.removeItem('admin_user');
		window.location.href = '/hq/login';
		throw new Error('Session expired');
	}

	if (!res.ok) await throwApiError(res, 'NPS request failed');
	return res.json();
}

export async function getNpsOverview(range: NpsDateRange = '90d'): Promise<NpsOverview> {
	const res = await request(`/overview?range=${encodeURIComponent(range)}`);
	return res.data;
}

export async function getNpsResponses(params: {
	page?: number;
	limit?: number;
	category?: string;
	status?: string;
	userRole?: string;
	triggerAction?: string;
	followUpOnly?: boolean;
	hasCommentOnly?: boolean;
	search?: string;
	range?: string;
} = {}): Promise<NpsResponsesPage> {
	const qs = new URLSearchParams();
	if (params.page) qs.set('page', String(params.page));
	if (params.limit) qs.set('limit', String(params.limit));
	if (params.category && params.category !== 'ALL') qs.set('category', params.category);
	if (params.status && params.status !== 'ALL') qs.set('status', params.status);
	if (params.userRole && params.userRole !== 'ALL') qs.set('userRole', params.userRole);
	if (params.triggerAction && params.triggerAction !== 'ALL') qs.set('triggerAction', params.triggerAction);
	if (params.followUpOnly) qs.set('followUpOnly', 'true');
	if (params.hasCommentOnly) qs.set('hasCommentOnly', 'true');
	if (params.search?.trim()) qs.set('search', params.search.trim());
	if (params.range) qs.set('range', params.range);

	const res = await request(`/responses?${qs.toString()}`);
	return res.data;
}

export async function updateNpsResponseTriage(
	id: string,
	payload: { status?: NpsTriageStatus; note?: string }
): Promise<NpsResponseItem> {
	const res = await request(`/responses/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
	return res.data;
}

export async function getNpsConfig(): Promise<NpsConfig> {
	const res = await request('/config');
	return res.data;
}

export async function updateNpsConfig(payload: Partial<NpsConfig>): Promise<NpsConfig> {
	const res = await request('/config', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
	return res.data;
}

export async function startNewNpsWave(payload: {
	campaignName?: string;
	resetDismissals?: boolean;
}): Promise<{ config: NpsConfig; dismissalsCleared: number }> {
	const res = await request('/config/new-wave', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
	return {
		config: res.data,
		dismissalsCleared: Number(res.dismissalsCleared || 0)
	};
}

export async function exportNpsResponsesCsv(params: {
	category?: string;
	status?: string;
	userRole?: string;
	triggerAction?: string;
	followUpOnly?: boolean;
	hasCommentOnly?: boolean;
	search?: string;
	range?: string;
} = {}): Promise<void> {
	if (!browser) return;
	const qs = new URLSearchParams();
	if (params.category && params.category !== 'ALL') qs.set('category', params.category);
	if (params.status && params.status !== 'ALL') qs.set('status', params.status);
	if (params.userRole && params.userRole !== 'ALL') qs.set('userRole', params.userRole);
	if (params.triggerAction && params.triggerAction !== 'ALL') qs.set('triggerAction', params.triggerAction);
	if (params.followUpOnly) qs.set('followUpOnly', 'true');
	if (params.hasCommentOnly) qs.set('hasCommentOnly', 'true');
	if (params.search?.trim()) qs.set('search', params.search.trim());
	if (params.range) qs.set('range', params.range);

	const token = localStorage.getItem('admin_token');
	if (!token) throw new Error('Not authenticated');

	const res = await fetch(`${BASE}/responses/export?${qs.toString()}`, {
		headers: { Authorization: `Bearer ${token}` }
	});
	if (!res.ok) await throwApiError(res, 'Failed to export CSV');

	const blob = await res.blob();
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = `rondwell-nps-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(url);
}
