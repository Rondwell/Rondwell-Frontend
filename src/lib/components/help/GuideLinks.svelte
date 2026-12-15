<!--
	GuideLinks — "Jump straight there" deep links on a help article.

	A guide that explains ticket creation should be able to drop the reader ON
	their own ticket creation tab, not on a screenshot of someone else's. That
	means resolving `/events/<id>/...` at READ time, because the author has no id
	to hardcode: the id belongs to whoever is reading.

	Four link kinds, resolved here and nowhere else:

	  STATIC            -> the path as written ("/pricing")
	  CREATE_EVENT      -> /create-event
	  LATEST_EVENT      -> /events/<the reader's newest event> + the link's suffix
	  LATEST_COLLECTION -> /collection/<the reader's newest collection> + suffix

	── Why it never dead-ends ───────────────────────────────────────────────

	This renders on the PUBLIC marketing site, where most readers are signed out
	and some have no events yet. Every state resolves to a real destination:

	  signed out      -> /auth               ("Sign in to open this")
	  resolving       -> /overview           (subtle loading state, aria-busy)
	  no events yet   -> /create-event       (relabelled "Create your first event")
	  lookup failed   -> /overview           (never throws, never blanks the page)

	It reuses `getMyEvents()` / `getMyCollections()` from `event.services.ts` —
	the same calls the signed-in app already makes. No new endpoint exists for
	this and none should: a public page must not gain a way to ask the backend
	"whose events are these".

	SSR-safe: resolution is gated on `browser`, so the server renders the
	signed-out shape and hydration fills in the real ids.
-->
<script lang="ts">
	import { browser } from '$app/environment';
	import Icon from '@iconify/svelte';
	import { getMyCollections, getMyEvents } from '$lib/services/event.services';
	import type { HelpArticleLink } from '$lib/services/helpCenter.services';
	import { isAuthenticated } from '$lib/stores/auth.store';

	interface Props {
		links?: HelpArticleLink[];
		/** Heading above the list. Overridable so a guide can say something tighter. */
		heading?: string;
	}

	let { links = [], heading = 'Jump straight there' }: Props = $props();

	type ResolveState = 'idle' | 'loading' | 'ok' | 'empty' | 'error';

	let eventState = $state<ResolveState>('idle');
	let eventId = $state('');
	let eventTitle = $state('');

	let collectionState = $state<ResolveState>('idle');
	let collectionId = $state('');
	let collectionName = $state('');

	/**
	 * Plain variables, NOT `$state`.
	 *
	 * They guard the effect against firing the same lookup twice. Making them
	 * reactive would mean the effect writes something it also reads, which is the
	 * standard way to build an infinite effect loop in runes mode.
	 */
	let eventStarted = false;
	let collectionStarted = false;

	const safeLinks = $derived(
		(Array.isArray(links) ? links : []).filter((l) => !!l && !!String(l.label || '').trim())
	);

	const needsEvent = $derived(safeLinks.some((l) => l.kind === 'LATEST_EVENT'));
	const needsCollection = $derived(safeLinks.some((l) => l.kind === 'LATEST_COLLECTION'));

	/**
	 * Newest first.
	 *
	 * `getMyEvents()` returns whatever order the event service chose, so recency
	 * is decided here rather than assumed. Items with no parseable date sort last
	 * and the backend's own order breaks the tie, so a payload with no timestamps
	 * at all still yields the first item instead of nothing.
	 */
	function recencyOf(item: any): number {
		const candidates = [item?.createdAt, item?.updatedAt, item?.startDateTime, item?.createdDate];
		for (const c of candidates) {
			const t = Date.parse(String(c ?? ''));
			if (Number.isFinite(t)) return t;
		}
		return -1;
	}

	function pickMostRecent(list: any[]): any | null {
		if (!Array.isArray(list) || list.length === 0) return null;
		let best = list[0];
		let bestScore = recencyOf(best);
		for (let i = 1; i < list.length; i += 1) {
			const score = recencyOf(list[i]);
			if (score > bestScore) {
				best = list[i];
				bestScore = score;
			}
		}
		return best ?? null;
	}

	function idOf(item: any): string {
		return String(item?._id ?? item?.id ?? '').trim();
	}

	async function resolveEvent(): Promise<void> {
		eventState = 'loading';
		try {
			const list = await getMyEvents();
			const item = pickMostRecent(Array.isArray(list) ? list : []);
			const id = idOf(item);
			if (!id) {
				eventState = 'empty';
				return;
			}
			eventId = id;
			eventTitle = String(item?.title ?? '').trim();
			eventState = 'ok';
		} catch {
			// A failed lookup must not take the article down with it.
			eventState = 'error';
		}
	}

	async function resolveCollection(): Promise<void> {
		collectionState = 'loading';
		try {
			const list = await getMyCollections();
			const item = pickMostRecent(Array.isArray(list) ? list : []);
			const id = idOf(item);
			if (!id) {
				collectionState = 'empty';
				return;
			}
			collectionId = id;
			collectionName = String(item?.name ?? item?.title ?? '').trim();
			collectionState = 'ok';
		} catch {
			collectionState = 'error';
		}
	}

	$effect(() => {
		// Track exactly three things: auth, and whether anything needs resolving.
		const authed = $isAuthenticated;
		const wantsEvent = needsEvent;
		const wantsCollection = needsCollection;

		if (!browser) return;

		if (!authed) {
			// Signing out arms the lookups again, so signing back in re-resolves
			// against the new account rather than reusing the previous reader's id.
			eventStarted = false;
			collectionStarted = false;
			return;
		}

		if (wantsEvent && !eventStarted) {
			eventStarted = true;
			void resolveEvent();
		}
		if (wantsCollection && !collectionStarted) {
			collectionStarted = true;
			void resolveCollection();
		}
	});

	/** `/events/<id>` + this. Empty string when the link targets the root tab. */
	function suffixOf(raw: string): string {
		const v = String(raw ?? '').trim();
		if (!v || v === '/') return '';
		// Protocol-relative ("//evil.com") would leave the app entirely.
		if (v.startsWith('//')) return '';
		return v.startsWith('/') ? v : `/${v}`;
	}

	/** A STATIC path, forced to stay either in-app or an explicit http(s) URL. */
	function staticHref(raw: string): string {
		const v = String(raw ?? '').trim();
		if (!v) return '/';
		if (/^https?:\/\//i.test(v)) return v;
		if (v.startsWith('//')) return '/';
		return v.startsWith('/') ? v : `/${v}`;
	}

	function isExternal(href: string): boolean {
		return /^https?:\/\//i.test(href);
	}

	interface ResolvedLink {
		key: string;
		href: string;
		label: string;
		description: string;
		/** Short explanation of a fallback, shown under the label. */
		note: string;
		loading: boolean;
		icon: string;
		external: boolean;
	}

	function iconFor(kind: string): string {
		if (kind === 'LATEST_EVENT') return 'solar:calendar-bold-duotone';
		if (kind === 'LATEST_COLLECTION') return 'solar:folder-with-files-bold-duotone';
		if (kind === 'CREATE_EVENT') return 'solar:add-square-bold-duotone';
		return 'solar:link-round-angular-bold-duotone';
	}

	/**
	 * The whole fallback chain, in one place.
	 *
	 * `base` is the prefix for a resolved id, `createHref`/`createLabel` are what
	 * to offer when the reader owns nothing yet.
	 */
	function resolveDynamic(
		link: HelpArticleLink,
		state: ResolveState,
		id: string,
		ownerName: string,
		base: string,
		createHref: string,
		createLabel: string,
		emptyNote: string
	): Partial<ResolvedLink> {
		if (!$isAuthenticated) {
			return { href: '/auth', note: 'Sign in to open this', loading: false };
		}
		if (state === 'ok' && id) {
			return {
				href: `${base}/${encodeURIComponent(id)}${suffixOf(link.path)}`,
				note: ownerName ? `Opens ${ownerName}` : '',
				loading: false
			};
		}
		if (state === 'empty') {
			return { href: createHref, label: createLabel, note: emptyNote, loading: false };
		}
		if (state === 'error') {
			return {
				href: '/overview',
				note: 'We could not load that — opening your dashboard',
				loading: false
			};
		}
		// idle or loading — the lookup is in flight (or about to be).
		return { href: '/overview', note: '', loading: true };
	}

	const resolved = $derived(
		safeLinks.map((link, index): ResolvedLink => {
			const label = String(link.label || '').trim();
			const description = String(link.description || '').trim();
			const common = {
				key: `${link.kind}-${index}-${label}`,
				label,
				description,
				note: '',
				loading: false,
				icon: iconFor(link.kind),
				external: false
			};

			if (link.kind === 'CREATE_EVENT') {
				return { ...common, href: '/create-event' };
			}

			if (link.kind === 'LATEST_EVENT') {
				const r = resolveDynamic(
					link,
					eventState,
					eventId,
					eventTitle,
					'/events',
					'/create-event',
					'Create your first event',
					'You have no events yet — start one here'
				);
				return { ...common, href: '/overview', ...r } as ResolvedLink;
			}

			if (link.kind === 'LATEST_COLLECTION') {
				/**
				 * The empty fallback deliberately does NOT mirror the event one.
				 *
				 * `getMyEvents()` throws on failure, so an empty array there really
				 * means "no events" and "Create your first event" is true. But
				 * `getMyCollections()` swallows its own errors and returns `[]`, so
				 * empty and failed are indistinguishable from here — and telling an
				 * organizer with twelve collections to "create your first collection"
				 * because a request timed out is a visible lie on a public page.
				 *
				 * `/collection` is correct either way: it lists what they have, and
				 * shows its own create prompt when there is nothing.
				 */
				const r = resolveDynamic(
					link,
					collectionState,
					collectionId,
					collectionName,
					'/collection',
					'/collection',
					'Open your collections',
					'Pick the collection you want'
				);
				return { ...common, href: '/overview', ...r } as ResolvedLink;
			}

			const href = staticHref(link.path);
			return { ...common, href, external: isExternal(href) };
		})
	);
</script>

{#if resolved.length > 0}
	<section
		class="my-8 rounded-2xl border border-[#E8E4F7] bg-gradient-to-br from-[#FAF9FC] to-white p-5 sm:p-6"
		aria-labelledby="guide-links-heading"
	>
		<div class="flex items-start gap-3">
			<span
				class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] text-white"
			>
				<Icon icon="solar:cursor-square-bold-duotone" class="text-lg" aria-hidden="true" />
			</span>
			<div class="min-w-0">
				<h2 id="guide-links-heading" class="text-base font-semibold text-[#17161E]">
					{heading}
				</h2>
				<p class="mt-0.5 text-sm text-[#5F5C6D]">
					These open the exact screen this guide describes, in your own account.
				</p>
			</div>
		</div>

		<ul class="mt-4 space-y-2.5">
			{#each resolved as link (link.key)}
				<li>
					<a
						href={link.href}
						aria-label={link.note ? `${link.label} — ${link.note}` : link.label}
						aria-busy={link.loading ? 'true' : 'false'}
						target={link.external ? '_blank' : null}
						rel={link.external ? 'noopener noreferrer' : null}
						class="group flex min-h-[44px] items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 no-underline transition hover:border-[#513BE2] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#513BE2] {link.loading
							? 'opacity-70'
							: ''}"
					>
						<span
							class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4F1FE] text-[#513BE2]"
						>
							{#if link.loading}
								<Icon icon="mdi:loading" class="animate-spin text-base" aria-hidden="true" />
							{:else}
								<Icon icon={link.icon} class="text-base" aria-hidden="true" />
							{/if}
						</span>

						<span class="min-w-0 flex-1">
							<span class="block text-sm font-medium text-[#17161E] group-hover:text-[#513BE2]">
								{link.label}
							</span>
							{#if link.description}
								<span class="mt-0.5 block text-xs leading-snug text-[#5F5C6D]">
									{link.description}
								</span>
							{/if}
							{#if link.loading}
								<span class="mt-0.5 block text-xs text-[#949596]">Finding your latest…</span>
							{:else if link.note}
								<span class="mt-0.5 block text-xs text-[#949596]">{link.note}</span>
							{/if}
						</span>

						<Icon
							icon={link.external ? 'mdi:open-in-new' : 'mdi:arrow-right'}
							class="shrink-0 text-base text-[#949596] transition group-hover:translate-x-0.5 group-hover:text-[#513BE2]"
							aria-hidden="true"
						/>
					</a>
				</li>
			{/each}
		</ul>

		{#if !$isAuthenticated}
			<p class="mt-3 text-xs text-[#5F5C6D]">
				<a href="/auth" class="font-medium text-[#513BE2] underline">Sign in</a>
				to open these in your own account.
			</p>
		{/if}
	</section>
{/if}
