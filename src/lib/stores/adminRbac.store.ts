import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import {
	fetchAdminMe,
	type AdminMePayload,
	type HqModuleItem
} from '$lib/services/adminRbac.services';

export interface AdminRbacState {
	loaded: boolean;
	loading: boolean;
	error: string;
	admin: AdminMePayload | null;
	permissions: string[];
	isSuperAdmin: boolean;
	modules: HqModuleItem[];
	featureFlags: Record<string, { enabled: boolean; payload: Record<string, any>; reason: string }>;
}

const initialState: AdminRbacState = {
	loaded: false,
	loading: false,
	error: '',
	admin: null,
	permissions: [],
	isSuperAdmin: false,
	modules: [],
	featureFlags: {}
};

export const adminRbac = writable<AdminRbacState>(initialState);

let inFlightHydration: Promise<AdminMePayload | null> | null = null;

export async function hydrateAdminRbac(force = false): Promise<AdminMePayload | null> {
	if (!browser) return null;
	const token = localStorage.getItem('admin_token');
	if (!token) {
		adminRbac.set(initialState);
		return null;
	}

	const current = get(adminRbac);
	if (current.loaded && !force) {
		return current.admin;
	}
	if (inFlightHydration && !force) {
		return inFlightHydration;
	}

	adminRbac.update((s) => ({ ...s, loading: true, error: '' }));

	inFlightHydration = (async () => {
		try {
			const me = await fetchAdminMe();
			localStorage.setItem('admin_user', JSON.stringify(me));
			adminRbac.set({
				loaded: true,
				loading: false,
				error: '',
				admin: me,
				permissions: me.permissions || [],
				isSuperAdmin: Boolean(me.isSuperAdmin || me.role === 'super_admin'),
				modules: me.modules || [],
				featureFlags: me.featureFlags || {}
			});
			return me;
		} catch (err: any) {
			adminRbac.update((s) => ({
				...s,
				loading: false,
				error: err?.message || 'Failed to load RBAC context'
			}));
			return null;
		} finally {
			inFlightHydration = null;
		}
	})();

	return inFlightHydration;
}

export function resetAdminRbac(): void {
	inFlightHydration = null;
	adminRbac.set(initialState);
}

export function hasAdminPermission(state: AdminRbacState, perm: string): boolean {
	if (!state.loaded) {
		// Fall back to cached admin_user before hydration finishes
		if (browser) {
			try {
				const raw = localStorage.getItem('admin_user');
				if (raw) {
					const parsed = JSON.parse(raw);
					if (parsed?.isSuperAdmin || parsed?.role === 'super_admin') return true;
					if (Array.isArray(parsed?.permissions)) {
						return parsed.permissions.includes('*') || parsed.permissions.includes(perm);
					}
				}
			} catch {
				/* ignore */
			}
		}
		return false;
	}
	if (state.isSuperAdmin || state.permissions.includes('*')) return true;
	return state.permissions.includes(perm);
}

export function hasAnyAdminPermission(state: AdminRbacState, perms: string[]): boolean {
	if (!perms.length) return true;
	return perms.some((p) => hasAdminPermission(state, p));
}

export function hasAllAdminPermissions(state: AdminRbacState, perms: string[]): boolean {
	if (!perms.length) return true;
	return perms.every((p) => hasAdminPermission(state, p));
}

export function isHqFlagEnabled(state: AdminRbacState, key: string, fallback = false): boolean {
	if (!state.loaded) return fallback;
	return state.featureFlags[key]?.enabled ?? fallback;
}

export function resolveModuleForPath(
	modules: HqModuleItem[],
	pathname: string
): HqModuleItem | null {
	if (!modules.length) return null;
	if (pathname === '/hq' || pathname === '/hq/') {
		return modules.find((m) => m.key === 'dashboard') || null;
	}

	// Longest matching routePath wins (e.g. /hq/finance/disputes before /hq/finance)
	let best: HqModuleItem | null = null;
	for (const mod of modules) {
		if (!mod.routePath || mod.routePath === '/hq') continue;
		if (pathname === mod.routePath || pathname.startsWith(`${mod.routePath}/`)) {
			if (!best || mod.routePath.length > best.routePath.length) {
				best = mod;
			}
		}
	}

	// Alias sub-routes under /hq/wallets -> finance.wallet_audit, /hq/recon-backfill -> finance.reconciliation, /hq/alerts -> finance.slo
	if (!best) {
		if (pathname.startsWith('/hq/wallets')) {
			best = modules.find((m) => m.key === 'finance.wallet_audit') || null;
		} else if (pathname.startsWith('/hq/recon-backfill')) {
			best = modules.find((m) => m.key === 'finance.reconciliation') || null;
		} else if (pathname.startsWith('/hq/alerts')) {
			best = modules.find((m) => m.key === 'finance.slo') || null;
		}
	}

	return best;
}
