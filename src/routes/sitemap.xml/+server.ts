import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { SITE as SEO_SITE, fetchSeoJson } from '$lib/seo';

// Canonical public origins (match the SEO loaders in /e/[slug]).
const SITE = SEO_SITE.url;
const API = env.PRIVATE_API_URL || env.VITE_API_URL || SEO_SITE.api;

interface SitemapEntry {
	slug: string;
	updatedAt?: string;
}

// Public marketing / discovery pages that should always be indexed.
const STATIC_PATHS: Array<{ path: string; changefreq: string; priority: string }> = [
	{ path: '/', changefreq: 'daily', priority: '1.0' },
	{ path: '/intro', changefreq: 'weekly', priority: '0.8' },
	{ path: '/discover', changefreq: 'daily', priority: '0.9' },
	{ path: '/discover?tab=community', changefreq: 'daily', priority: '0.9' },
	// Conversion + support surfaces. These were all missing from the sitemap,
	// so none of them were discoverable through it.
	{ path: '/request-demo', changefreq: 'monthly', priority: '0.9' },
	{ path: '/pricing', changefreq: 'monthly', priority: '0.8' },
	{ path: '/contact', changefreq: 'monthly', priority: '0.7' },
	{ path: '/faq', changefreq: 'monthly', priority: '0.6' },
	{ path: '/help-center', changefreq: 'weekly', priority: '0.7' },
	{ path: '/terms', changefreq: 'yearly', priority: '0.4' },
	{ path: '/privacy', changefreq: 'yearly', priority: '0.4' },
	{ path: '/legal/refund-policy', changefreq: 'yearly', priority: '0.5' },
	{ path: '/legal/kyc-policy', changefreq: 'yearly', priority: '0.4' },
	{ path: '/legal/data-retention', changefreq: 'yearly', priority: '0.4' },
	{ path: '/legal/vendor-payout-policy', changefreq: 'yearly', priority: '0.4' },
	{ path: '/legal/pci-scope', changefreq: 'yearly', priority: '0.4' }
];

function xmlEscape(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function toLastmod(value?: string): string | null {
	if (!value) return null;
	const d = new Date(value);
	return isNaN(d.getTime()) ? null : d.toISOString();
}

function urlNode(loc: string, lastmod: string | null, changefreq: string, priority: string): string {
	return (
		'  <url>\n' +
		`    <loc>${xmlEscape(loc)}</loc>\n` +
		(lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : '') +
		`    <changefreq>${changefreq}</changefreq>\n` +
		`    <priority>${priority}</priority>\n` +
		'  </url>'
	);
}

export const GET: RequestHandler = async () => {
	let events: SitemapEntry[] = [];
	let collections: SitemapEntry[] = [];
	let vendors: SitemapEntry[] = [];
	let speakers: SitemapEntry[] = [];
	let exhibitors: SitemapEntry[] = [];
	const communities: SitemapEntry[] = [];

	try {
		const [sitemapRes, commPage1] = await Promise.all([
			fetchSeoJson(`${API}/api/v1/events/sitemap`, 3500),
			fetchSeoJson(`${API}/api/v1/community/communities?limit=50&page=1`, 3000)
		]);
		if (sitemapRes) {
			events = Array.isArray(sitemapRes.events) ? sitemapRes.events : [];
			collections = Array.isArray(sitemapRes.collections) ? sitemapRes.collections : [];
			vendors = Array.isArray(sitemapRes.vendors) ? sitemapRes.vendors : [];
			speakers = Array.isArray(sitemapRes.speakers) ? sitemapRes.speakers : [];
			exhibitors = Array.isArray(sitemapRes.exhibitors) ? sitemapRes.exhibitors : [];
		}
		if (Array.isArray(commPage1?.communities)) {
			for (const c of commPage1.communities) {
				if (c?.slug) communities.push({ slug: c.slug, updatedAt: c.updatedAt });
			}
			let hasMore = Boolean(commPage1.hasMore);
			for (let p = 2; hasMore && p <= 5; p++) {
				const next = await fetchSeoJson(
					`${API}/api/v1/community/communities?limit=50&page=${p}`,
					2500
				);
				if (!Array.isArray(next?.communities) || next.communities.length === 0) break;
				for (const c of next.communities) {
					if (c?.slug) communities.push({ slug: c.slug, updatedAt: c.updatedAt });
				}
				hasMore = Boolean(next.hasMore);
			}
		}
	} catch {
		// On API failure still return a valid sitemap with the static pages.
	}

	const nodes: string[] = [];

	for (const s of STATIC_PATHS) {
		nodes.push(urlNode(`${SITE}${s.path}`, null, s.changefreq, s.priority));
	}
	for (const e of events) {
		if (!e.slug) continue;
		nodes.push(urlNode(`${SITE}/e/${e.slug}`, toLastmod(e.updatedAt), 'weekly', '0.8'));
	}
	for (const c of collections) {
		if (!c.slug) continue;
		nodes.push(urlNode(`${SITE}/c/${c.slug}`, toLastmod(c.updatedAt), 'weekly', '0.7'));
	}
	for (const v of vendors) {
		if (!v.slug) continue;
		nodes.push(urlNode(`${SITE}/v/${v.slug}`, toLastmod(v.updatedAt), 'weekly', '0.6'));
	}
	for (const sp of speakers) {
		if (!sp.slug) continue;
		nodes.push(urlNode(`${SITE}/s/${sp.slug}`, toLastmod(sp.updatedAt), 'weekly', '0.6'));
	}
	for (const x of exhibitors) {
		if (!x.slug) continue;
		nodes.push(urlNode(`${SITE}/x/${x.slug}`, toLastmod(x.updatedAt), 'weekly', '0.6'));
	}
	for (const cm of communities) {
		if (!cm.slug) continue;
		nodes.push(urlNode(`${SITE}/communities/${cm.slug}`, toLastmod(cm.updatedAt), 'daily', '0.8'));
	}

	const xml =
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
		nodes.join('\n') +
		'\n</urlset>';

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			// Cache at the edge/CDN for an hour; browsers revalidate.
			'Cache-Control': 'public, max-age=0, s-maxage=3600'
		}
	});
};
