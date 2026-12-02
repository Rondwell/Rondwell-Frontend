import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { SITE, fetchSeoJson, stripHtml, truncate } from '$lib/seo';

const API = env.PRIVATE_API_URL || env.VITE_API_URL || SITE.api;

export const GET: RequestHandler = async () => {
	let communities: any[] = [];
	try {
		const data = await fetchSeoJson(
			`${API}/api/v1/community/communities?limit=30&page=1`,
			3000
		);
		if (Array.isArray(data?.communities)) {
			communities = data.communities;
		}
	} catch {
		/* fail soft with core directory info */
	}

	const lines: string[] = [
		`# ${SITE.name}`,
		'',
		`> Rondwell is an event and community platform where organizers host live & virtual events, evergreen event collections, and standalone communities with rich-text discussions, real-time chat rooms, polls, and NGN paid memberships.`,
		'',
		'## Public Surfaces & Canonical URLs',
		`- [Discover Events & Communities](${SITE.url}/discover?tab=community): Public directory searchable by category, trending #hashtags, and keywords.`,
		`- Standalone Community Storefronts: \`${SITE.url}/communities/{slug}\` — Structured community profiles with Organization, CollectionPage, BreadcrumbList, NGN Offer tiers, and FAQPage Schema.org metadata.`,
		`- Event Pages & Event Communities: \`${SITE.url}/e/{slug}\` and \`${SITE.url}/e/{slug}/community\` — Public event details and attendee community forums.`,
		`- Collection Hubs & Evergreen Communities: \`${SITE.url}/c/{slug}\` — Curated multi-event series and persistent community forums.`,
		`- [Sitemap](${SITE.url}/sitemap.xml): XML index of public events, collections, communities, vendors, speakers, and exhibitors.`,
		''
	];

	if (communities.length > 0) {
		lines.push('## Featured Public Communities');
		for (const c of communities) {
			if (!c?.slug || !c?.name) continue;
			const name = stripHtml(c.name);
			const desc = truncate(stripHtml(c.description), 140);
			const cat = stripHtml(c.category) || 'Community';
			const members = Number(c.stats?.memberCount ?? 0);
			const vis = String(c.visibility || 'PUBLIC').toUpperCase() === 'PAID' ? 'Paid · NGN' : 'Public';
			lines.push(
				`- [${name}](${SITE.url}/communities/${c.slug}) (${cat} · ${vis}${members > 0 ? ` · ${members} members` : ''})${desc ? `: ${desc}` : ''}`
			);
		}
		lines.push('');
	}

	return new Response(lines.join('\n'), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=0, s-maxage=3600'
		}
	});
};
