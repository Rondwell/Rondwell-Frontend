import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import { authState, isAuthenticated } from '$lib/stores/auth.store';
import {
	checkNpsEligibility,
	dismissNpsSurvey,
	recordNpsImpression,
	submitNpsResponse,
	trackNpsAction,
	type NpsEligibilityResponse,
	type NpsSurveyPrompt
} from '$lib/services/nps.services';

export type NpsActionKey =
	| 'event_created'
	| 'event_registered'
	| 'collection_created'
	| 'community_created'
	| 'community_post_created'
	| 'attendee_checked_in'
	| 'report_exported'
	| 'event_updated'
	| 'app_session';

interface LocalNpsCache {
	nextEligibleAt: string | null;
	optedOut: boolean;
}

export interface NpsStoreState {
	visible: boolean;
	step: 1 | 2 | 3;
	survey: NpsSurveyPrompt | null;
	queuedSurvey: NpsSurveyPrompt | null;
	submitting: boolean;
	error: string;
}

const initialState: NpsStoreState = {
	visible: false,
	step: 1,
	survey: null,
	queuedSurvey: null,
	submitting: false,
	error: ''
};

export const npsState = writable<NpsStoreState>(initialState);

let scheduledTimer: ReturnType<typeof setTimeout> | null = null;
let autoCloseTimer: ReturnType<typeof setTimeout> | null = null;
let sessionCheckedForUser = '';
let currentPathname = '/';

function cacheKey(userId: string): string {
	return `rw_nps_state_${userId}`;
}

function sessionDayKey(userId: string): string {
	return `rw_nps_session_${userId}`;
}

function readLocalCache(userId: string): LocalNpsCache {
	if (!browser || !userId) return { nextEligibleAt: null, optedOut: false };
	try {
		const raw = localStorage.getItem(cacheKey(userId));
		if (!raw) return { nextEligibleAt: null, optedOut: false };
		const parsed = JSON.parse(raw);
		return {
			nextEligibleAt: parsed?.nextEligibleAt ?? null,
			optedOut: Boolean(parsed?.optedOut)
		};
	} catch {
		return { nextEligibleAt: null, optedOut: false };
	}
}

function writeLocalCache(userId: string, cache: LocalNpsCache): void {
	if (!browser || !userId) return;
	try {
		localStorage.setItem(cacheKey(userId), JSON.stringify(cache));
	} catch {
		// Ignore quota/storage errors
	}
}

function isLocallyLocked(userId: string): boolean {
	const c = readLocalCache(userId);
	if (c.optedOut) return true;
	if (!c.nextEligibleAt) return false;
	const ts = new Date(c.nextEligibleAt).getTime();
	return Number.isFinite(ts) && ts > Date.now();
}

function detectDeviceType(): 'mobile' | 'tablet' | 'desktop' {
	if (!browser) return 'desktop';
	const w = window.innerWidth;
	if (w < 640) return 'mobile';
	if (w < 1024) return 'tablet';
	return 'desktop';
}

const BLOCKED_PREFIXES = [
	'/auth',
	'/hq',
	'/embed',
	'/create-event',
	'/checkout',
	'/verify',
	'/reset-password',
	'/forgot-password',
	'/accept-invite'
];

export function isSafeRouteForNps(pathname: string): boolean {
	if (!pathname) return false;
	const lower = pathname.toLowerCase();
	if (BLOCKED_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))) {
		return false;
	}
	if (browser) {
		const activeModal = document.querySelector('[aria-modal="true"]');
		if (activeModal) return false;
	}
	return true;
}

function syncCacheFromServer(userId: string, res: NpsEligibilityResponse | null): void {
	if (!userId || !res) return;
	if (res.optedOut || res.nextEligibleAt) {
		writeLocalCache(userId, {
			optedOut: res.optedOut,
			nextEligibleAt: res.nextEligibleAt
		});
	} else if (res.eligible) {
		writeLocalCache(userId, { optedOut: false, nextEligibleAt: null });
	}
}

function scheduleSurveyDisplay(survey: NpsSurveyPrompt, delayMs = 2000): void {
	if (!browser) return;
	if (scheduledTimer) {
		clearTimeout(scheduledTimer);
		scheduledTimer = null;
	}

	const current = get(npsState);
	if (current.visible) return;

	npsState.update((s) => ({ ...s, queuedSurvey: survey }));

	scheduledTimer = setTimeout(() => {
		scheduledTimer = null;
		const st = get(npsState);
		const candidate = st.queuedSurvey || survey;
		if (!candidate || st.visible || !get(isAuthenticated)) return;
		if (!isSafeRouteForNps(currentPathname)) {
			// If the route itself is safe but a modal is open, re-check once it closes.
			const lower = currentPathname.toLowerCase();
			const routeBlocked = BLOCKED_PREFIXES.some(
				(prefix) => lower === prefix || lower.startsWith(`${prefix}/`)
			);
			if (!routeBlocked) {
				scheduleSurveyDisplay(candidate, 3000);
			}
			return;
		}
		npsState.set({
			visible: true,
			step: 1,
			survey: candidate,
			queuedSurvey: null,
			submitting: false,
			error: ''
		});
		void recordNpsImpression();
	}, delayMs);
}

export async function initNpsSession(pathname: string): Promise<void> {
	if (!browser) return;
	currentPathname = pathname;
	const auth = get(authState);
	const userId = auth.user?.id;
	if (!auth.token || !userId) {
		sessionCheckedForUser = '';
		return;
	}

	if (sessionCheckedForUser === userId) return;
	sessionCheckedForUser = userId;

	if (isLocallyLocked(userId)) {
		return;
	}

	const today = new Date().toISOString().slice(0, 10);
	const lastSent = localStorage.getItem(sessionDayKey(userId));
	const userName = auth.activeProfile?.name || '';

	let res: NpsEligibilityResponse | null = null;
	if (lastSent !== today) {
		localStorage.setItem(sessionDayKey(userId), today);
		res = await trackNpsAction('app_session', userName);
	} else {
		res = await checkNpsEligibility();
	}

	syncCacheFromServer(userId, res);
	if (res?.eligible && res.survey) {
		scheduleSurveyDisplay(res.survey, 2500);
	}
}

export function handleNpsRouteChange(pathname: string): void {
	currentPathname = pathname;
	if (!browser) return;
	const st = get(npsState);
	if (st.queuedSurvey && !st.visible && isSafeRouteForNps(pathname)) {
		scheduleSurveyDisplay(st.queuedSurvey, 1500);
	}
}

export async function trackUserAction(
	action: NpsActionKey,
	opts?: { pagePath?: string; delayMs?: number }
): Promise<void> {
	if (!browser || !get(isAuthenticated)) return;
	const auth = get(authState);
	const userId = auth.user?.id;
	if (!userId) return;

	if (opts?.pagePath) {
		currentPathname = opts.pagePath;
	}

	const userName = auth.activeProfile?.name || '';
	const res = await trackNpsAction(action, userName);
	syncCacheFromServer(userId, res);

	if (res?.eligible && res.survey && !isLocallyLocked(userId)) {
		scheduleSurveyDisplay(res.survey, opts?.delayMs ?? 2000);
	}
}

export async function submitActiveNps(params: {
	score: number;
	tags: string[];
	comment: string;
	followUpRequested: boolean;
}): Promise<boolean> {
	const st = get(npsState);
	const auth = get(authState);
	const userId = auth.user?.id || '';
	if (!st.survey || st.submitting) return false;

	npsState.update((s) => ({ ...s, submitting: true, error: '' }));

	const res = await submitNpsResponse({
		score: params.score,
		tags: params.tags,
		comment: params.comment,
		followUpRequested: params.followUpRequested,
		triggerAction: st.survey.triggerAction || 'app_session',
		pagePath: browser ? window.location.pathname : currentPathname,
		deviceType: detectDeviceType(),
		userName: auth.activeProfile?.name || ''
	});

	if (!res.ok) {
		if (res.nextEligibleAt && userId) {
			writeLocalCache(userId, { optedOut: false, nextEligibleAt: res.nextEligibleAt });
		}
		npsState.update((s) => ({
			...s,
			submitting: false,
			error: res.error || 'Failed to save feedback.'
		}));
		return false;
	}

	if (userId) {
		writeLocalCache(userId, {
			optedOut: false,
			nextEligibleAt:
				res.nextEligibleAt || new Date(Date.now() + 90 * 86_400_000).toISOString()
		});
	}

	npsState.update((s) => ({
		...s,
		step: 3,
		submitting: false,
		queuedSurvey: null,
		error: ''
	}));

	if (autoCloseTimer) clearTimeout(autoCloseTimer);
	autoCloseTimer = setTimeout(() => {
		closeNpsWidget();
	}, 3600);

	return true;
}

export async function dismissActiveNps(mode: 'dismiss' | 'opt_out'): Promise<void> {
	const auth = get(authState);
	const userId = auth.user?.id || '';
	closeNpsWidget();

	const res = await dismissNpsSurvey(mode);
	if (userId && res) {
		writeLocalCache(userId, {
			optedOut: res.optedOut,
			nextEligibleAt: res.nextEligibleAt
		});
	} else if (userId) {
		writeLocalCache(userId, {
			optedOut: mode === 'opt_out',
			nextEligibleAt:
				mode === 'opt_out' ? null : new Date(Date.now() + 14 * 86_400_000).toISOString()
		});
	}
}

export function closeNpsWidget(): void {
	if (scheduledTimer) {
		clearTimeout(scheduledTimer);
		scheduledTimer = null;
	}
	if (autoCloseTimer) {
		clearTimeout(autoCloseTimer);
		autoCloseTimer = null;
	}
	npsState.set(initialState);
}
