import { env } from '$env/dynamic/private';
import type { PageServerLoad } from './$types';
import { SITE, buildEventCommunitySeo, fallbackSeo, fetchSeoJson } from '$lib/seo';

const API_BASE = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;
	const path = `/event-page/${id}/community`;

	try {
		const data = await fetchSeoJson(`${API_BASE}/api/v1/events/${encodeURIComponent(id)}/public`);
		const event = data?.event;
		if (!event) return { seo: fallbackSeo(path) };

		const canonicalPath = event.customLinkSlug
			? `/e/${event.customLinkSlug}/community`
			: path;

		return { seo: buildEventCommunitySeo(event, canonicalPath, data.attendeeCount ?? 0) };
	} catch (err) {
		console.error('[SEO] event-page/[id]/community load failed:', err);
		return { seo: fallbackSeo(path) };
	}
};
