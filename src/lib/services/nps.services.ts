import { browser } from '$app/environment';
import { authFetch } from '$lib/services/api.client';

const BASE_URL = import.meta.env.VITE_API_URL || '';
const NPS_BASE = `${BASE_URL}/api/v1/feedback/nps`;

export interface NpsSurveyPrompt {
	campaignVersion: number;
	campaignName: string;
	question: string;
	triggerAction: string;
}

export interface NpsEligibilityResponse {
	eligible: boolean;
	reason: string;
	nextEligibleAt: string | null;
	engagementPoints: number;
	optedOut: boolean;
	survey?: NpsSurveyPrompt;
}

export async function trackNpsAction(
	action: string,
	userName?: string
): Promise<NpsEligibilityResponse | null> {
	if (!browser || !localStorage.getItem('auth_token')) return null;
	try {
		const res = await authFetch(`${NPS_BASE}/track`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action, userName })
		});
		if (!res.ok) return null;
		const json = await res.json();
		return json?.data ?? null;
	} catch {
		return null;
	}
}

export async function checkNpsEligibility(): Promise<NpsEligibilityResponse | null> {
	if (!browser || !localStorage.getItem('auth_token')) return null;
	try {
		const res = await authFetch(`${NPS_BASE}/eligibility`);
		if (!res.ok) return null;
		const json = await res.json();
		return json?.data ?? null;
	} catch {
		return null;
	}
}

export async function recordNpsImpression(): Promise<void> {
	if (!browser || !localStorage.getItem('auth_token')) return;
	try {
		await authFetch(`${NPS_BASE}/impression`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({})
		});
	} catch {
		// Non-critical telemetry
	}
}

export async function submitNpsResponse(payload: {
	score: number;
	tags: string[];
	comment: string;
	followUpRequested: boolean;
	triggerAction: string;
	pagePath: string;
	deviceType: 'mobile' | 'tablet' | 'desktop';
	userName?: string;
}): Promise<{ ok: boolean; error?: string; nextEligibleAt?: string | null }> {
	if (!browser || !localStorage.getItem('auth_token')) {
		return { ok: false, error: 'Please sign in to submit feedback.' };
	}
	try {
		const res = await authFetch(`${NPS_BASE}/respond`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		});
		const json = await res.json().catch(() => null);
		if (!res.ok) {
			return {
				ok: false,
				error: json?.message || 'Could not submit your feedback.',
				nextEligibleAt: json?.nextEligibleAt ?? null
			};
		}
		return {
			ok: true,
			nextEligibleAt: json?.data?.nextEligibleAt ?? null
		};
	} catch {
		return { ok: false, error: 'Network error while saving feedback. Please try again.' };
	}
}

export async function dismissNpsSurvey(action: 'dismiss' | 'opt_out'): Promise<{
	nextEligibleAt: string | null;
	optedOut: boolean;
} | null> {
	if (!browser || !localStorage.getItem('auth_token')) return null;
	try {
		const res = await authFetch(`${NPS_BASE}/dismiss`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action })
		});
		if (!res.ok) return null;
		const json = await res.json();
		return json?.data ?? null;
	} catch {
		return null;
	}
}
