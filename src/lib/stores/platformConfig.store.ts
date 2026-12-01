import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import { fetchPublicRuntimeConfig } from '$lib/services/adminRbac.services';

export interface PlatformConfigState {
	loaded: boolean;
	flags: Record<string, { enabled: boolean; payload: Record<string, any> }>;
	modules: Record<
		string,
		{ enabled: boolean; status: string; lazyLoad: boolean; maintenanceMessage: string }
	>;
}

export const platformConfig = writable<PlatformConfigState>({
	loaded: false,
	flags: {},
	modules: {}
});

export async function loadPlatformConfig(params?: {
	userId?: string;
	plan?: string;
	force?: boolean;
}): Promise<void> {
	if (!browser) return;
	const current = get(platformConfig);
	if (current.loaded && !params?.force) return;

	try {
		const data = await fetchPublicRuntimeConfig(params);
		platformConfig.set({
			loaded: true,
			flags: data.flags || {},
			modules: data.modules || {}
		});
	} catch {
		platformConfig.update((s) => ({ ...s, loaded: true }));
	}
}

export function isPlatformFlagEnabled(key: string, fallback = true): boolean {
	const state = get(platformConfig);
	if (!state.loaded || !state.flags[key]) return fallback;
	return state.flags[key].enabled;
}

export function isPlatformModuleEnabled(key: string, fallback = true): boolean {
	const state = get(platformConfig);
	if (!state.loaded || !state.modules[key]) return fallback;
	return state.modules[key].enabled;
}
