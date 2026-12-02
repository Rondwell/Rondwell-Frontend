import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { SITE, fetchSeoJson, stripHtml } from '$lib/seo';
import { renderCommunityOgPng } from '$lib/server/og/communityCard';

const API_BASE = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

function slugToTitle(slug: string): string {
	const clean = String(slug || '')
		.replace(/[^a-zA-Z0-9-_ ]/g, ' ')
		.replace(/[-_]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!clean) return 'Rondwell Community';
	return clean
		.split(' ')
		.slice(0, 6)
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(' ');
}

export const GET: RequestHandler = async ({ params }) => {
	const slug = params.slug ?? '';

	let cardInput = {
		name: slugToTitle(slug),
		description: 'Discussions, live chat rooms, polls, and connected events on Rondwell.',
		category: 'Community',
		visibility: 'PUBLIC',
		memberCount: 0,
		roomCount: 0,
		hashtags: [] as string[],
		themeColor: 'Default',
		kind: 'community' as const
	};

	if (slug) {
		const data = await fetchSeoJson(
			`${API_BASE}/api/v1/community/communities/${encodeURIComponent(slug)}`,
			3000
		);
		const community = data?.community;
		if (community?.name) {
			cardInput = {
				name: community.name,
				description: stripHtml(community.description),
				category: community.category || 'Community',
				visibility: community.visibility || 'PUBLIC',
				memberCount: community.stats?.memberCount ?? 0,
				roomCount: community.stats?.roomCount ?? 0,
				hashtags: Array.isArray(community.hashtags) ? community.hashtags : [],
				themeColor: community.themeColor || 'Default',
				kind: 'community'
			};
		}
	}

	const png = await renderCommunityOgPng(cardInput);
	return new Response(Buffer.from(png), {
		status: 200,
		headers: {
			'Content-Type': 'image/png',
			'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
