import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { SITE, fetchSeoJson, stripHtml } from '$lib/seo';
import { renderCommunityOgPng } from '$lib/server/og/communityCard';

const API_BASE = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

export const GET: RequestHandler = async ({ params }) => {
	const id = params.id ?? '';

	let cardInput = {
		name: 'Event Community',
		description: 'Join attendees for live discussions, Q&A, polls, and announcements on Rondwell.',
		category: 'Event Community',
		visibility: 'PUBLIC',
		memberCount: 0,
		roomCount: 0,
		hashtags: [] as string[],
		themeColor: 'Default',
		kind: 'event-community' as const
	};

	if (id) {
		const data = await fetchSeoJson(`${API_BASE}/api/v1/events/${encodeURIComponent(id)}/public`, 3000);
		const event = data?.event;
		if (event?.title) {
			cardInput = {
				name: `${event.title} Community`,
				description: stripHtml(event.description),
				category: event.category || 'Event Community',
				visibility: event.visibility || 'PUBLIC',
				memberCount: data?.attendeeCount ?? 0,
				roomCount: 0,
				hashtags: [],
				themeColor: event.themeColor || 'Default',
				kind: 'event-community'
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
