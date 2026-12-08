import type { LayoutServerLoad } from './$types';
import { env } from '$env/dynamic/private';
import { SITE } from '$lib/seo';
import { resolveTheme, themeChrome } from '$lib/utils/colors';
import { isDarkHex } from '$lib/stores/themeColor';

export const prerender = false;

const API_BASE = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

export const load: LayoutServerLoad = async ({ params, locals }) => {
	const { id } = params;
	try {
		const res = await globalThis.fetch(`${API_BASE}/api/v1/events/${id}/public`);
		if (!res.ok) {
			return {
				serverThemeColor: null,
				serverThemeFont: null,
				slug: null,
				features: null,
				communityEnabled: null,
				publicEventData: null
			};
		}
		const data = await res.json();
		const themeColor = data.event?.themeColor ?? null;
		const resolved = resolveTheme(themeColor);
		const chromeColor = themeChrome(resolved);
		locals.ssrThemeChrome = {
			color: chromeColor,
			isDark: isDarkHex(chromeColor)
		};
		return {
			serverThemeColor: themeColor,
			// Loaded server-side so the font stylesheet is in the first paint
			// rather than swapping in after the client fetch.
			serverThemeFont: data.event?.themeFont ?? null,
			// Expose the pretty slug so the layout can rewrite sub-tab URLs
			// consistently — even on a cold refresh where the overview page
			// (the only other place that sets the slug map) never ran.
			slug: data.event?.customLinkSlug ?? null,
			/**
			 * Celebration-layer flags, RESOLVED server-side.
			 */
			features: data.features ?? null,
			communityEnabled: data.event?.communityEnabled ?? null,
			publicEventData: data
		};
	} catch {
		return {
			serverThemeColor: null,
			serverThemeFont: null,
			slug: null,
			features: null,
			communityEnabled: null,
			publicEventData: null
		};
	}
};
