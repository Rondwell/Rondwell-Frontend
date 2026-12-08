import { redirect, isRedirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { PageServerLoad } from './$types';
import { SITE, buildEventSeo, fallbackSeo, fetchSeoJson } from '$lib/seo';
import { resolveTheme, themeChrome } from '$lib/utils/colors';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { slug } = params;
	if (!slug) return { eventId: null, serverThemeColor: null, seo: fallbackSeo('/') };

	const path = `/e/${slug}`;
	const API_BASE = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

	try {
		// 1. Resolve slug → eventId (use global fetch, not SvelteKit's)
		const slugData = await fetchSeoJson(
			`${API_BASE}/api/v1/events/by-slug/${encodeURIComponent(slug)}`
		);
		if (!slugData) return { eventId: null, serverThemeColor: null, seo: fallbackSeo(path) };

		// Retired slug → 301 to the current canonical slug so old links, emails
		// and QR codes keep working and SEO equity consolidates on the new URL.
		if (slugData.redirect && slugData.canonicalSlug && slugData.canonicalSlug !== slug) {
			throw redirect(301, `/e/${slugData.canonicalSlug}`);
		}

		const eventId = slugData.event?._id || slugData.event?.id || slugData.eventId;
		if (!eventId) return { eventId: null, serverThemeColor: null, seo: fallbackSeo(path) };

		// 2. Fetch full event data for rich SEO and SSR theme chrome
		const eventData = await fetchSeoJson(`${API_BASE}/api/v1/events/${eventId}/public`);
		const event = eventData?.event;
		if (!event) return { eventId, serverThemeColor: null, seo: fallbackSeo(path) };

		const resolved = resolveTheme(event.themeColor);
		locals.ssrThemeChrome = {
			color: themeChrome(resolved),
			isDark: resolved.scheme === 'dark'
		};

		return {
			eventId,
			serverThemeColor: event.themeColor ?? null,
			seo: buildEventSeo(event, path, eventData.attendeeCount ?? 0)
		};
	} catch (err) {
		// Never swallow the 301 redirect thrown for retired slugs.
		if (isRedirect(err)) throw err;
		console.error('[SEO] e/[slug] load failed:', err);
		return { eventId: null, serverThemeColor: null, seo: fallbackSeo(path) };
	}
};
