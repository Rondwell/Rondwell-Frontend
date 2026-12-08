import type { Handle } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import { verifySession, SESSION_COOKIE } from '$lib/server/session';

/**
 * H-13 — server-side route protection and session.
 *
 * **This file did not exist.** Every authenticated page was protected only by a
 * client-side check, because the token lived in `localStorage` where the server
 * cannot read it. Protected pages were served to anyone; the only enforcement
 * was the API returning 401 *after* the shell had rendered, so content flashed
 * before the redirect, every dashboard load was a client-side data waterfall,
 * and no per-request CSP nonce was possible (which is what **M-07** needs).
 *
 * The API remains the authority on data. What this adds is that an
 * unauthenticated request for an authenticated page never gets a rendered shell
 * back.
 */

/**
 * Path prefixes that require a session.
 *
 * A DENY-list of protected prefixes rather than an allow-list of public ones,
 * deliberately: the public surface (event pages, storefronts, collections,
 * `/discover`, the auth flow, invitation links) is large, varied and growing,
 * and an allow-list that fell behind would take a *public* page offline —
 * visible immediately and damaging. A protected prefix that fell behind leaves
 * a page guarded only by the API, which is where it was before this change.
 * Every entry below is a page whose entire purpose requires a session.
 */
const PROTECTED_PREFIXES = [
	'/dashboard',
	'/overview',
	'/events',
	'/collection',
	'/community',
	'/promotions',
	'/subscription',
	'/settings',
	'/account',
	'/wallet',
	'/my-events',
	'/my-tickets',
	'/create-event',
	'/manage',
	'/organizer',
	'/vendor',
	'/speaker',
	'/exhibitor',
	'/collection-admin'
];

/**
 * `/hq` is the admin console and has its own admin-token session, issued by the
 * admin service rather than the user service. Guarding it with the user session
 * here would lock every admin out, so it is deliberately excluded and left to
 * its own client-side check until the admin session moves to a cookie too.
 */
const EXCLUDED_PREFIXES = ['/hq'];

function isProtected(pathname: string): boolean {
	if (EXCLUDED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
		return false;
	}
	return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE);
	const secure = event.url.protocol === 'https:';

	/**
	 * `true` when we hold a session cookie but could not get an answer about it.
	 * Not the same as being signed out — see the `status` docblock in
	 * `$lib/server/session`.
	 */
	let unverified = false;

	if (token) {
		const session = await verifySession(token);
		event.locals.user = session.user ?? undefined;
		unverified = session.status === 'unverifiable';

		/**
		 * Drop the cookie ONLY on a verdict, never on a shrug.
		 *
		 * This was `if (!session.user)`, which deleted the session cookie whenever
		 * verification came back empty — including when the auth service was
		 * simply unreachable. Combined with `session.ts` resolving its URL to
		 * `http://localhost:3001` on Netlify, that meant every single request to
		 * the deployed site destroyed the user's session cookie and then
		 * redirected them to `/auth`. People signed in, browsed on the access
		 * token in `localStorage`, and got thrown out the moment anything
		 * server-rendered — which reads exactly like "it logs me out if I sit
		 * still for a minute".
		 */
		if (session.status === 'invalid') {
			event.cookies.delete(SESSION_COOKIE, { path: '/', httpOnly: true, secure, sameSite: 'lax' });
		}
	}

	/**
	 * The guard redirects when we KNOW there is no session — not when we merely
	 * failed to check one.
	 *
	 * `unverified` means the browser presented a session cookie and the auth
	 * service did not answer. Redirecting on that turns any auth-service hiccup
	 * into a forced sign-out for every user mid-session, which is the outage this
	 * platform just had. Instead we degrade to the behaviour that predates this
	 * hook: serve the page shell and let the API — which still requires a valid
	 * access token for every byte of data — be the authority.
	 *
	 * Nothing leaks by doing so. The shell is the same markup an anonymous
	 * visitor can already fetch; `locals.user` stays undefined, so no
	 * server-rendered page gets user data, and any `+page.server.ts` fetch that
	 * needs a credential still fails. The cost of this branch is a logged-out
	 * visitor occasionally seeing an empty dashboard frame instead of the login
	 * page. The cost of the alternative is ejecting every signed-in organizer the
	 * moment the user service blinks.
	 */
	if (!event.locals.user && !unverified && isProtected(event.url.pathname)) {
		// Carry the destination so the user lands where they were going after
		// signing in. `pathname + search` only — never a caller-supplied absolute
		// URL, which is the open-redirect shape H-73 covers on `/welcome`.
		const returnTo = `${event.url.pathname}${event.url.search}`;
		throw redirect(302, `/auth?returnUrl=${encodeURIComponent(returnTo)}`);
	}

	const isEmbed = event.url.pathname.startsWith('/embed/');
	const isCheckinEmbed = event.url.pathname.startsWith('/embed/checkin');

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => {
			const chrome = event.locals.ssrThemeChrome;
			const color = chrome?.color ?? '#ffffff';
			const appleBarStyle = chrome?.isDark ? 'black-translucent' : 'default';
			const colorScheme = chrome?.isDark ? 'dark' : 'light';
			const ssrLocked = chrome ? 'true' : 'false';
			return html
				.replaceAll('%rondwell.themeColor%', color)
				.replaceAll('%rondwell.appleBarStyle%', appleBarStyle)
				.replaceAll('%rondwell.colorScheme%', colorScheme)
				.replaceAll('%rondwell.ssrLocked%', ssrLocked);
		}
	});

	/**
	 * M-07 — the security headers a CSP does not cover.
	 *
	 * Embed routes (`/embed/*`) intentionally run inside partner iframes, so we
	 * omit `X-Frame-Options: DENY` and relax `frame-ancestors` strictly for `/embed/*`
	 * while keeping full clickjacking protection everywhere else.
	 */
	if (isEmbed) {
		response.headers.delete('X-Frame-Options');
		const csp = response.headers.get('Content-Security-Policy');
		if (csp) {
			response.headers.set(
				'Content-Security-Policy',
				csp.replace(
					/frame-ancestors\s+'none'/i,
					"frame-ancestors 'self' https: http://localhost:* http://127.0.0.1:*"
				)
			);
		}
	} else {
		response.headers.set('X-Frame-Options', 'DENY');
	}

	// Stops a browser MIME-sniffing a JSON or text response into something
	// executable — the classic way an upload endpoint becomes an XSS vector.
	response.headers.set('X-Content-Type-Options', 'nosniff');

	// `strict-origin-when-cross-origin`: full URL on same-origin navigations,
	// origin only cross-origin, nothing at all on HTTPS→HTTP. Rondwell URLs
	// carry event, invoice and registration ids, and those should not travel
	// to third-party sites in a Referer header.
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

	// Allow first-party pages (`camera=(self)`) to request camera permission for
	// QR check-in scanning while keeping cross-origin frames blocked. Because
	// SvelteKit uses client-side SPA transitions, the browser retains the
	// initial document's Permissions-Policy across routes; restricting camera
	// only to /embed/checkin blocked /events/[id]/check-in whenever reached via
	// SPA navigation.
	response.headers.set(
		'Permissions-Policy',
		[
			'camera=(self)',
			'microphone=()',
			'usb=()',
			'geolocation=(self)',
			'payment=(self "https://js.paystack.co" "https://js.stripe.com")'
		].join(', ')
	);

	// HSTS only over HTTPS. Sending it over plain HTTP is meaningless, and in
	// local development it would pin `localhost` to HTTPS in the developer's
	// browser — a genuinely annoying thing to undo.
	if (event.url.protocol === 'https:') {
		response.headers.set(
			'Strict-Transport-Security',
			'max-age=31536000; includeSubDomains'
		);
	}

	return response;
};
