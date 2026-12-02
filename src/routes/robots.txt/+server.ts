import type { RequestHandler } from './$types';

const SITE = 'https://rondwell.com';

// Keep crawl budget on public content (events, collections, communities, OG images);
// block private workspace/dashboard/studio & auth areas.
const body = `User-agent: *
Allow: /
Allow: /communities/
Allow: /api/og/
Disallow: /create-event
Disallow: /subscription
Disallow: /onboarding
Disallow: /community/create
Disallow: /community/*/settings
Disallow: /community/*/members
Disallow: /community/*/linked
Disallow: /hq

Sitemap: ${SITE}/sitemap.xml
`;

export const GET: RequestHandler = async () => {
	return new Response(body, {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=0, s-maxage=86400'
		}
	});
};
