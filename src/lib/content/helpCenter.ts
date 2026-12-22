/**
 * Help Center article manifest.
 *
 * Extracted from `src/routes/(homePage)/help-center/+page.svelte` so the same
 * list can power the Help Center page, the Edge Panel and anything else that
 * needs to link to a support article. Pure data + pure functions only: this
 * module is imported during SSR, so it must never touch `window`,
 * `localStorage` or any other browser global.
 */

export interface HelpArticle {
	title: string;
	excerpt: string;
	category: string;
	slug: string;
	href: string;
	icon?: string;
}

export const HELP_ARTICLES: HelpArticle[] = [
	{
		title: 'Creating Your First Event',
		excerpt:
			'Learn how to create an event on Rondwell — from setting a title and date to configuring tickets, themes, and publishing your event page.',
		category: 'Events',
		slug: 'creating-your-first-event',
		href: '/help-center/creating-your-first-event',
		icon: 'solar:calendar-add-bold-duotone',
	},
	{
		title: 'Event Quick Settings & Where to Change Them',
		excerpt:
			'What each of the eleven event quick settings does — attendee count, waitlist, contributions, gift registry, memories, promoters, budget, age restriction and community — and the exact screen for changing it later.',
		category: 'Events',
		slug: 'event-quick-settings',
		href: '/help-center/event-quick-settings',
		icon: 'solar:tuning-square-bold-duotone',
	},
	{
		title: 'Selling Tickets & Managing Registrations',
		excerpt:
			'Set up free or paid tickets, configure multi-currency pricing (NGN, USD, EUR), manage attendee registrations, and handle check-ins.',
		category: 'Ticketing',
		slug: 'selling-tickets',
		href: '/help-center/selling-tickets',
		icon: 'solar:ticket-bold-duotone',
	},
	{
		title: 'Withdrawals & Wallet Management',
		excerpt:
			'Understand how your Rondwell wallet works, add bank accounts, request withdrawals in NGN or USD, and track your earnings.',
		category: 'Payments',
		slug: 'withdrawals-and-wallets',
		href: '/help-center/withdrawals-and-wallets',
		icon: 'solar:wallet-money-bold-duotone',
	},
	{
		title: 'Setting Up a Vendor Profile',
		excerpt:
			'Create your public vendor profile, list your services, set pricing, and get discovered by event organizers on the Rondwell marketplace.',
		category: 'Vendors',
		slug: 'vendor-profile-setup',
		href: '/help-center/vendor-profile-setup',
		icon: 'solar:shop-bold-duotone',
	},
	{
		title: 'Managing Event Collections',
		excerpt:
			'Group related events into collections, customize collection themes, manage subscribers, and send newsletters to your audience.',
		category: 'Collections',
		slug: 'managing-collections',
		href: '/help-center/managing-collections',
		icon: 'solar:folder-with-files-bold-duotone',
	},
	{
		title: 'Inviting Event Admins & Collaborators',
		excerpt:
			'Invite team members to help manage your event with role-based permissions — assign roles like Registration Manager or Support Manager.',
		category: 'Team',
		slug: 'inviting-event-admins',
		href: '/help-center/inviting-event-admins',
		icon: 'solar:users-group-rounded-bold-duotone',
	},
	{
		title: 'Understanding Analytics & Insights',
		excerpt:
			"Track ticket sales, revenue, attendee demographics, and event performance with Rondwell's real-time analytics dashboard.",
		category: 'Analytics',
		slug: 'understanding-analytics',
		href: '/help-center/understanding-analytics',
		icon: 'solar:chart-square-bold-duotone',
	},
	{
		title: 'Account Security & Verification',
		excerpt:
			'Enable two-factor authentication, complete KYC identity verification, manage connected devices, and keep your account secure.',
		category: 'Account',
		slug: 'account-security',
		href: '/help-center/account-security',
		icon: 'solar:shield-check-bold-duotone',
	},
];

/** Fast slug lookup — built once at module load. */
const BY_SLUG: Record<string, HelpArticle> = HELP_ARTICLES.reduce<Record<string, HelpArticle>>(
	(acc, article) => {
		acc[article.slug] = article;
		return acc;
	},
	{}
);

/** Fallback trio when a route has no specific mapping. */
const DEFAULT_SLUGS = [
	'creating-your-first-event',
	'selling-tickets',
	'withdrawals-and-wallets',
] as const;

/**
 * Route prefix → the three most relevant articles.
 *
 * Matched longest-prefix-first, so `/event-page` wins over `/events` and
 * `/settings` wins over `/s`. Prefixes are written without a trailing slash;
 * a rule matches an exact path or any deeper segment of it.
 */
const ROUTE_RULES: ReadonlyArray<{ prefix: string; slugs: string[] }> = [
	// `/events/<id>/registration` and `/events/<id>/settings` both land on the
	// `/events` rule — the id is dynamic, so no narrower prefix can ever match —
	// and both are where the eleven quick settings are actually hunted for.
	// `articlesForPath` returns exactly three, so `inviting-event-admins` gives
	// way; it is still reachable from the `/dashboard` and `/event` rules.
	{
		prefix: '/create-event',
		slugs: ['creating-your-first-event', 'event-quick-settings', 'selling-tickets'],
	},
	{
		prefix: '/events',
		slugs: ['creating-your-first-event', 'event-quick-settings', 'selling-tickets'],
	},
	{
		prefix: '/event',
		slugs: ['creating-your-first-event', 'selling-tickets', 'inviting-event-admins'],
	},
	{
		prefix: '/dashboard',
		slugs: ['creating-your-first-event', 'understanding-analytics', 'inviting-event-admins'],
	},
	{
		prefix: '/pricing',
		slugs: ['withdrawals-and-wallets', 'selling-tickets', 'account-security'],
	},
	{
		prefix: '/account',
		slugs: ['withdrawals-and-wallets', 'selling-tickets', 'account-security'],
	},
	{
		prefix: '/settings',
		slugs: ['withdrawals-and-wallets', 'selling-tickets', 'account-security'],
	},
	{
		prefix: '/wallet',
		slugs: ['withdrawals-and-wallets', 'selling-tickets', 'account-security'],
	},
	{
		prefix: '/collection',
		slugs: ['managing-collections', 'creating-your-first-event', 'understanding-analytics'],
	},
	{
		prefix: '/collections',
		slugs: ['managing-collections', 'creating-your-first-event', 'understanding-analytics'],
	},
	{
		prefix: '/vendor',
		slugs: ['vendor-profile-setup', 'managing-collections', 'withdrawals-and-wallets'],
	},
	{
		prefix: '/vendors',
		slugs: ['vendor-profile-setup', 'managing-collections', 'withdrawals-and-wallets'],
	},
	{
		prefix: '/marketplace',
		slugs: ['vendor-profile-setup', 'managing-collections', 'withdrawals-and-wallets'],
	},
	{ prefix: '/x', slugs: ['vendor-profile-setup', 'managing-collections', 'withdrawals-and-wallets'] },
	{ prefix: '/v', slugs: ['vendor-profile-setup', 'managing-collections', 'withdrawals-and-wallets'] },
	{
		prefix: '/event-page',
		slugs: ['selling-tickets', 'creating-your-first-event', 'account-security'],
	},
	{
		prefix: '/register',
		slugs: ['selling-tickets', 'creating-your-first-event', 'account-security'],
	},
	{
		prefix: '/checkout',
		slugs: ['selling-tickets', 'withdrawals-and-wallets', 'account-security'],
	},
	{
		prefix: '/tickets',
		slugs: ['selling-tickets', 'creating-your-first-event', 'account-security'],
	},
	{
		prefix: '/discover',
		slugs: ['creating-your-first-event', 'vendor-profile-setup', 'managing-collections'],
	},
	{
		prefix: '/hq',
		slugs: ['understanding-analytics', 'selling-tickets', 'account-security'],
	},
	{
		prefix: '/help-center',
		slugs: ['creating-your-first-event', 'selling-tickets', 'withdrawals-and-wallets'],
	},
	{
		prefix: '/contact',
		slugs: ['creating-your-first-event', 'selling-tickets', 'account-security'],
	},
	{
		prefix: '/request-demo',
		slugs: ['creating-your-first-event', 'selling-tickets', 'understanding-analytics'],
	},
	{
		prefix: '/auth',
		slugs: ['account-security', 'creating-your-first-event', 'selling-tickets'],
	},
	{
		prefix: '/login',
		slugs: ['account-security', 'creating-your-first-event', 'selling-tickets'],
	},
	{
		prefix: '/signup',
		slugs: ['account-security', 'creating-your-first-event', 'selling-tickets'],
	},
];

/** Longest prefix first, so the most specific rule always wins. */
const SORTED_RULES = [...ROUTE_RULES].sort((a, b) => b.prefix.length - a.prefix.length);

/** `/Events/Foo/` → `/events/foo`; anything falsy → `/`. */
function normalizePath(pathname: string): string {
	let path = String(pathname ?? '').trim().toLowerCase();
	// Defensive: callers sometimes hand us a full href or a path with a query.
	const hashAt = path.indexOf('#');
	if (hashAt !== -1) path = path.slice(0, hashAt);
	const queryAt = path.indexOf('?');
	if (queryAt !== -1) path = path.slice(0, queryAt);
	if (!path.startsWith('/')) path = `/${path}`;
	while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
	return path || '/';
}

function matchesPrefix(path: string, prefix: string): boolean {
	return path === prefix || path.startsWith(`${prefix}/`);
}

/**
 * The three articles most relevant to the route the visitor is on.
 *
 * Always returns exactly three entries: unknown slugs are dropped and the list
 * is padded from the default trio, then from the full manifest, so callers can
 * render a fixed-size block without guarding for short arrays.
 */
export function articlesForPath(pathname: string): HelpArticle[] {
	const path = normalizePath(pathname);
	const rule = SORTED_RULES.find((candidate) => matchesPrefix(path, candidate.prefix));

	const picked: HelpArticle[] = [];
	const seen = new Set<string>();

	const push = (slug: string) => {
		if (picked.length >= 3 || seen.has(slug)) return;
		const article = BY_SLUG[slug];
		if (!article) return;
		seen.add(slug);
		picked.push(article);
	};

	for (const slug of rule?.slugs ?? DEFAULT_SLUGS) push(slug);
	for (const slug of DEFAULT_SLUGS) push(slug);
	for (const article of HELP_ARTICLES) push(article.slug);

	return picked.slice(0, 3);
}

/** Single-article lookup for deep links (returns `undefined` when unknown). */
export function articleBySlug(slug: string): HelpArticle | undefined {
	return BY_SLUG[String(slug ?? '').trim().toLowerCase()];
}
