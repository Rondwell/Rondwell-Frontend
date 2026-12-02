import { env } from '$env/dynamic/private';
import type { PageServerLoad } from './$types';
import { SITE, buildCommunitySeo, fallbackSeo, fetchSeoJson } from '$lib/seo';

const API_BASE = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

export const load: PageServerLoad = async ({ params }) => {
	const slug = params.slug;
	const path = slug ? `/communities/${slug}` : '/';
	if (!slug) {
		return {
			seo: fallbackSeo(path, { noindex: true }),
			initialCommunity: null,
			initialTiers: [],
			initialLinks: []
		};
	}

	try {
		const detail = await fetchSeoJson(
			`${API_BASE}/api/v1/community/communities/${encodeURIComponent(slug)}`
		);
		const community = detail?.community;
		if (!community) {
			return {
				seo: fallbackSeo(path, {
					title: `Community | ${SITE.name}`,
					description: `Discover and join vibrant event communities on ${SITE.name}.`,
					noindex: true
				}),
				initialCommunity: null,
				initialTiers: [],
				initialLinks: []
			};
		}

		const communityId = String(community._id || '');
		const canonicalSlug = community.slug || slug;

		const [tiersRes, linksRes] = communityId
			? await Promise.all([
					String(community.visibility || '').toUpperCase() === 'PAID'
						? fetchSeoJson(
								`${API_BASE}/api/v1/community/communities/${encodeURIComponent(communityId)}/tiers`,
								2000
							)
						: Promise.resolve(null),
					fetchSeoJson(
						`${API_BASE}/api/v1/community/communities/${encodeURIComponent(communityId)}/links`,
						2000
					)
				])
			: [null, null];

		const tiers = Array.isArray(tiersRes?.tiers) ? tiersRes.tiers : [];
		const links = Array.isArray(linksRes?.links) ? linksRes.links : [];

		return {
			seo: buildCommunitySeo(community, canonicalSlug, { tiers, links }),
			initialCommunity: community,
			initialTiers: tiers,
			initialLinks: links
		};
	} catch (err) {
		console.error('[SEO] communities/[slug] load failed:', err);
		return {
			seo: fallbackSeo(path),
			initialCommunity: null,
			initialTiers: [],
			initialLinks: []
		};
	}
};
