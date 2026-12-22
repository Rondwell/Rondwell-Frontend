/**
 * Per-entity SEO builders.
 *
 * Each builder takes the raw public API payload and returns a fully-formed
 * SeoMeta object (clean description, optimised share image, canonical URL and
 * JSON-LD). Server load functions stay tiny and every page emits identical,
 * WhatsApp-safe metadata.
 */

import { formatMoney, majorToKobo } from '$lib/utils/money';
import { OG_IMAGE, SITE } from './config';
import type { SeoMeta } from './types';
import {
	buildDescription,
	canonical,
	isTransformableImageSource,
	ogImageUrl,
	resolveOgImage,
	stripHtml,
	truncate
} from './utils';

const titleOf = (name: string) => `${name} | ${SITE.name}`;

/**
 * Resolve a share image from the first non-empty candidate and render it
 * through the Image CDN.
 *
 * The output is always a 1200x630 JPEG regardless of what the source was, so
 * the MIME type is a constant rather than something guessed from the source
 * extension — no more declaring "image/png" for bytes that are actually JPEG,
 * which is a mismatch WhatsApp and Facebook both punish by dropping the image.
 */
function pickImage(...candidates: Array<string | null | undefined>): {
	image: string;
	imageType: string;
} {
	const source = candidates.find((c) => c && String(c).trim());
	return { image: ogImageUrl(resolveOgImage(source)), imageType: OG_IMAGE.mime };
}

/* ───────────────────────── Event pricing ───────────────────────── */

/**
 * Last-resort currency, reached only when there is no ticket row to read one
 * from. The platform settles in NGN; `'USD'` was hardcoded here and published
 * a dollar price for every naira event on the site.
 */
const DEFAULT_CURRENCY = 'NGN';

type EventPricing =
	| { kind: 'free'; currency: string }
	| { kind: 'paid'; currency: string; low: number; high: number; offerCount: number }
	| { kind: 'unknown' };

/**
 * What this event actually charges, read from its ticket types.
 *
 * `registrationType` is deliberately NOT the price source. It is written once
 * by the create flow and never again, and the create flow makes no ticket types
 * at all — so a "Free" event that later gained paid tickets went on publishing
 * `price: '0'` in its JSON-LD and "Free entry" in its share description, while
 * a "Paid" one launched with nothing to sell.
 *
 * `ticketTypes` must be the REAL rows (`payload.ticketTypes` from
 * `GET /api/v1/events/:id/public`). The `ticketTypes` array on the event
 * document itself is an array of ids whose writers are commented out, so it is
 * read only when it happens to carry objects and is otherwise ignored rather
 * than mistaken for a set of free tickets.
 *
 * Sold-out and out-of-window tickets still count towards the range: this
 * payload is cached and crawled, and a time-dependent filter would make the
 * published price flap between crawls for no gain.
 */
function resolveEventPricing(event: any, ticketTypes: any[]): EventPricing {
	const source: any[] =
		Array.isArray(ticketTypes) && ticketTypes.length
			? ticketTypes
			: Array.isArray(event?.ticketTypes)
				? event.ticketTypes
				: [];
	const rows = source.filter((t: any) => t && typeof t === 'object');

	if (rows.length === 0) {
		// Nothing to read. A FREE-marked event does register guests for free, so
		// that claim stays safe. A PAID-marked one with no tickets is the broken
		// state the audit describes — neither "free" nor any price is true of it,
		// so no price claim is published at all.
		return (event?.registrationType || 'FREE') === 'FREE'
			? { kind: 'free', currency: DEFAULT_CURRENCY }
			: { kind: 'unknown' };
	}

	const prices: Array<{ amount: number; currency: string }> = rows.map((t: any) => ({
		amount: t.isFree === true ? 0 : Number(t.price) || 0,
		currency: String(t.currency || DEFAULT_CURRENCY).toUpperCase()
	}));

	if (!prices.some((p) => p.amount > 0)) return { kind: 'free', currency: prices[0].currency };

	const sorted = [...prices].sort((a, b) => a.amount - b.amount);
	const dearest = sorted[sorted.length - 1];
	return {
		kind: 'paid',
		// The dearest ticket's own currency: a `lowPrice` of 0 carries no
		// currency of its own, and a mixed-currency event is really priced in
		// whatever its top tier charges.
		currency: dearest.currency,
		// A free tier alongside paid ones belongs IN the range rather than being
		// filtered out of it — "from ₦5,000" overstates an event anyone can
		// attend for nothing.
		low: sorted[0].amount,
		high: dearest.amount,
		offerCount: rows.length
	};
}

/* ───────────────────────────── Event ───────────────────────────── */

export function buildEventSeo(
	event: any,
	canonicalPath: string,
	_attendeeCount = 0,
	ticketTypes: any[] = []
): SeoMeta {
	const title = event.title || 'Event';
	const rawDesc = stripHtml(event.description);
	const url = canonical(canonicalPath);
	const { image, imageType } = pickImage(event.coverPictureUrl, event.displayPictureUrl);

	const eventType = event.eventType || 'PHYSICAL';
	const pricing = resolveEventPricing(event, ticketTypes);
	const priceFact =
		pricing.kind === 'free'
			? 'Free entry'
			: pricing.kind !== 'paid'
				? '' // No ticket data to quote — say nothing rather than guess.
				: pricing.low === 0
					? 'Free & paid tickets'
					: `From ${formatMoney(majorToKobo(pricing.low, pricing.currency), pricing.currency, {
							minimumFractionDigits: 0
						})}`;

	const startDt = event.startDateTime ? new Date(event.startDateTime) : null;
	const startDate = startDt ? startDt.toISOString() : '';
	const endDate = event.endDateTime ? new Date(event.endDateTime).toISOString() : '';
	const dateLabel = startDt
		? startDt.toLocaleDateString('en-US', {
				weekday: 'long',
				month: 'long',
				day: 'numeric',
				year: 'numeric'
			})
		: '';
	const timeLabel = startDt
		? startDt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
		: '';

	const physical = event.locationDetails?.physical;
	const virtual = event.locationDetails?.virtual;
	const locationLabel =
		physical?.venueName ||
		physical?.resolvedAddress?.formatted_address ||
		(eventType === 'VIRTUAL' ? virtual?.platform || 'Online' : 'TBD');

	const description = buildDescription(
		rawDesc,
		[dateLabel, timeLabel, priceFact, locationLabel],
		`Join ${title} on ${SITE.name}`
	);

	// ── JSON-LD (schema.org/Event) ──
	let locationSchema: unknown = null;
	if (eventType === 'VIRTUAL' || eventType === 'HYBRID') {
		locationSchema = { '@type': 'VirtualLocation', url: virtual?.meetingLink || url };
	}
	if (eventType === 'PHYSICAL' || eventType === 'HYBRID') {
		const place: Record<string, unknown> = {
			'@type': 'Place',
			name: physical?.venueName || 'Venue',
			address: physical?.resolvedAddress?.formatted_address || physical?.venueAddress || ''
		};
		if (physical?.resolvedAddress?.lat && physical?.resolvedAddress?.lng) {
			place.geo = {
				'@type': 'GeoCoordinates',
				latitude: physical.resolvedAddress.lat,
				longitude: physical.resolvedAddress.lng
			};
		}
		locationSchema =
			eventType === 'HYBRID'
				? [place, { '@type': 'VirtualLocation', url: virtual?.meetingLink || url }]
				: place;
	}

	const jsonLd: Record<string, unknown> = {
		'@context': 'https://schema.org',
		'@type': 'Event',
		name: title,
		description: truncate(rawDesc, 160) || description,
		image: [image],
		url,
		eventStatus:
			event.eventStatus === 'CANCELLED'
				? 'https://schema.org/EventCancelled'
				: 'https://schema.org/EventScheduled',
		eventAttendanceMode:
			eventType === 'VIRTUAL'
				? 'https://schema.org/OnlineEventAttendanceMode'
				: eventType === 'HYBRID'
					? 'https://schema.org/MixedEventAttendanceMode'
					: 'https://schema.org/OfflineEventAttendanceMode',
		organizer: {
			'@type': 'Organization',
			name: event.eventOrganizerName || SITE.name,
			url: SITE.url
		},
		// A priceless `Offer` is the honest shape for an event whose tickets we
		// cannot see: search engines read it as "check the page", where a
		// fabricated `price: '0'` would publish a free event that charges.
		offers:
			pricing.kind === 'free'
				? {
						'@type': 'Offer',
						url,
						availability: 'https://schema.org/InStock',
						price: '0',
						priceCurrency: pricing.currency
					}
				: pricing.kind === 'paid' && pricing.low !== pricing.high
					? {
							'@type': 'AggregateOffer',
							url,
							availability: 'https://schema.org/InStock',
							lowPrice: String(pricing.low),
							highPrice: String(pricing.high),
							priceCurrency: pricing.currency,
							offerCount: pricing.offerCount
						}
					: pricing.kind === 'paid'
						? {
								'@type': 'Offer',
								url,
								availability: 'https://schema.org/InStock',
								price: String(pricing.low),
								priceCurrency: pricing.currency
							}
						: { '@type': 'Offer', url, availability: 'https://schema.org/InStock' }
	};
	if (startDate) jsonLd.startDate = startDate;
	if (endDate) jsonLd.endDate = endDate;
	if (locationSchema) jsonLd.location = locationSchema;

	return {
		title: titleOf(title),
		description,
		image,
		imageType,
		url,
		ogType: 'article',
		imageAlt: title,
		event: { startDate, endDate, location: locationLabel },
		jsonLd
	};
}

/* ─────────────────────────── Collection ─────────────────────────── */

export function buildCollectionSeo(collection: any, events: any[], slug: string): SeoMeta {
	const name = collection.name || 'Collection';
	const rawDesc = stripHtml(collection.description);
	const url = canonical(`/c/${slug}`);
	const { image, imageType } = pickImage(collection.coverBannerUrl, collection.profilePictureUrl);

	const eventCount = events.length;
	const subscriberCount = collection.subscriberCount ?? 0;

	const description = buildDescription(
		rawDesc,
		[
			eventCount > 0 ? `${eventCount} event${eventCount !== 1 ? 's' : ''}` : '',
			subscriberCount > 0 ? `${subscriberCount} subscriber${subscriberCount !== 1 ? 's' : ''}` : ''
		],
		`Explore ${name} -- a curated collection of events on ${SITE.name}`
	);

	const eventItems = events.slice(0, 10).map((e: any, i: number) => ({
		'@type': 'ListItem',
		position: i + 1,
		item: {
			'@type': 'Event',
			name: e.title || 'Event',
			url: e.customLinkSlug
				? canonical(`/e/${e.customLinkSlug}`)
				: canonical(`/event-page/${e._id}`),
			...(e.startDateTime ? { startDate: new Date(e.startDateTime).toISOString() } : {}),
			eventStatus: 'https://schema.org/EventScheduled'
		}
	}));

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'CollectionPage',
		name,
		description: truncate(rawDesc, 160) || description,
		url,
		image,
		publisher: { '@type': 'Organization', name: SITE.name, url: SITE.url },
		mainEntity: {
			'@type': 'ItemList',
			name,
			numberOfItems: eventCount,
			itemListElement: eventItems
		}
	};

	return {
		title: titleOf(name),
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: name,
		jsonLd
	};
}

/* ───────────────────────────── Vendor ───────────────────────────── */

export function buildVendorSeo(vendor: any, products: any[], slug: string): SeoMeta {
	const name = vendor.businessName || vendor.name || 'Vendor';
	const rawDesc = stripHtml(vendor.businessDescription || vendor.bio);
	const url = canonical(`/v/${slug}`);
	const { image, imageType } = pickImage(
		vendor.coverImageUrl,
		vendor.logoUrl,
		vendor.profilePictureUrl
	);
	const productCount = products.length;

	const description = buildDescription(
		rawDesc,
		[
			vendor.businessType || '',
			vendor.businessLocation || '',
			productCount > 0 ? `${productCount} product${productCount !== 1 ? 's' : ''}` : ''
		],
		`Explore ${name} -- a vendor on ${SITE.name}`
	);

	const productItems = products.slice(0, 10).map((p: any, i: number) => ({
		'@type': 'ListItem',
		position: i + 1,
		item: {
			'@type': 'Product',
			name: p.productName || 'Product',
			url: p.slug ? canonical(`/v/${slug}/${p.slug}`) : url,
			...(p.description ? { description: truncate(stripHtml(p.description), 100) } : {})
		}
	}));

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'LocalBusiness',
		name,
		description: truncate(rawDesc, 160) || description,
		url,
		image,
		...(vendor.businessLocation ? { address: vendor.businessLocation } : {}),
		...(vendor.contactInfo?.website ? { sameAs: [vendor.contactInfo.website] } : {}),
		publisher: { '@type': 'Organization', name: SITE.name, url: SITE.url },
		...(productCount > 0
			? {
					makesOffer: {
						'@type': 'ItemList',
						name: `Products by ${name}`,
						numberOfItems: productCount,
						itemListElement: productItems
					}
				}
			: {})
	};

	return {
		title: titleOf(name),
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: name,
		jsonLd
	};
}

/* ───────────────────────────── Speaker ───────────────────────────── */

export function buildSpeakerSeo(speaker: any, portfolios: any[], slug: string): SeoMeta {
	const name = speaker.fullName || speaker.name || 'Speaker';
	const rawDesc = stripHtml(speaker.speakerBio || speaker.bio);
	const url = canonical(`/s/${slug}`);
	const { image, imageType } = pickImage(speaker.profilePhotoUrl, speaker.profilePictureUrl);
	const portfolioCount = portfolios.length;

	const description = buildDescription(
		rawDesc,
		[
			speaker.expertise || '',
			speaker.title || '',
			portfolioCount > 0 ? `${portfolioCount} portfolio item${portfolioCount !== 1 ? 's' : ''}` : ''
		],
		`${name} -- Speaker on ${SITE.name}`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'Person',
		name,
		description: truncate(rawDesc, 160) || description,
		image,
		url,
		...(speaker.title ? { jobTitle: speaker.title } : {}),
		...(speaker.affiliation
			? { worksFor: { '@type': 'Organization', name: speaker.affiliation } }
			: {}),
		...(speaker.expertise ? { knowsAbout: speaker.expertise } : {})
	};

	return {
		title: titleOf(name),
		description,
		image,
		imageType,
		url,
		ogType: 'profile',
		imageAlt: name,
		jsonLd
	};
}

/* ──────────────────────────── Exhibitor ──────────────────────────── */

export function buildExhibitorSeo(exhibitor: any, booths: any[], slug: string): SeoMeta {
	const name = exhibitor.companyName || exhibitor.name || 'Exhibitor';
	const rawDesc = stripHtml(exhibitor.companyDescription || exhibitor.bio);
	const url = canonical(`/x/${slug}`);
	const { image, imageType } = pickImage(
		exhibitor.coverImageUrl,
		exhibitor.logoUrl,
		exhibitor.digitalBoothCoverImageUrl,
		exhibitor.profilePictureUrl
	);
	const boothCount = booths.length;

	const description = buildDescription(
		rawDesc,
		[
			exhibitor.industry || '',
			exhibitor.businessLocation || '',
			boothCount > 0 ? `${boothCount} booth${boothCount !== 1 ? 's' : ''}` : ''
		],
		`${name} -- Exhibitor on ${SITE.name}`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'Organization',
		name,
		description: truncate(rawDesc, 160) || description,
		image,
		url,
		...(exhibitor.industry ? { knowsAbout: exhibitor.industry } : {}),
		...(exhibitor.businessLocation ? { address: exhibitor.businessLocation } : {}),
		publisher: { '@type': 'Organization', name: SITE.name, url: SITE.url }
	};

	return {
		title: titleOf(name),
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: name,
		jsonLd
	};
}

/* ─────────────────────── Vendor product (detail) ─────────────────────── */

export function buildProductSeo(
	product: any,
	vendor: any,
	vendorSlug: string,
	productSlug: string
): SeoMeta {
	const name = product.productName || 'Product';
	const vendorName = vendor?.businessName || vendor?.name || 'Vendor';
	const rawDesc = stripHtml(product.description);
	const url = canonical(`/v/${vendorSlug}/${productSlug}`);
	const { image, imageType } = pickImage(product.media?.[0]?.url, vendor?.coverImageUrl);

	const description = buildDescription(
		rawDesc,
		[`By ${vendorName}`, product.pricingType === 'CUSTOM_QUOTE' ? 'Custom quote' : ''],
		`${name} by ${vendorName} on ${SITE.name}`
	);

	const jsonLd: Record<string, unknown> = {
		'@context': 'https://schema.org',
		'@type': 'Product',
		name,
		description: truncate(rawDesc, 160) || description,
		image,
		url,
		brand: { '@type': 'Organization', name: vendorName }
	};
	if (product.price) {
		jsonLd.offers = {
			'@type': 'Offer',
			url,
			priceCurrency: product.currency || 'USD',
			price: String(product.price?.$numberDecimal || product.price),
			availability: 'https://schema.org/InStock'
		};
	}

	return {
		title: `${name} - ${vendorName} | ${SITE.name}`,
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: name,
		jsonLd
	};
}

/* ───────────────────── Speaker portfolio (detail) ───────────────────── */

export function buildPortfolioSeo(
	portfolio: any,
	speaker: any,
	speakerSlug: string,
	portfolioSlug: string
): SeoMeta {
	const title = portfolio.title || 'Portfolio';
	const speakerName = speaker?.fullName || speaker?.name || 'Speaker';
	const rawDesc = stripHtml(portfolio.description);
	const url = canonical(`/s/${speakerSlug}/${portfolioSlug}`);
	const { image, imageType } = pickImage(portfolio.media?.[0]?.url, speaker?.profilePhotoUrl);

	const description = buildDescription(
		rawDesc,
		[`By ${speakerName}`, portfolio.category || ''],
		`${title} by ${speakerName} on ${SITE.name}`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'CreativeWork',
		name: title,
		description: truncate(rawDesc, 160) || description,
		image,
		url,
		author: { '@type': 'Person', name: speakerName },
		...(portfolio.category ? { genre: portfolio.category } : {})
	};

	return {
		title: `${title} - ${speakerName} | ${SITE.name}`,
		description,
		image,
		imageType,
		url,
		ogType: 'article',
		imageAlt: title,
		jsonLd
	};
}

/* ───────────────────── Exhibitor booth (detail) ───────────────────── */

export function buildBoothSeo(
	booth: any,
	exhibitor: any,
	exhibitorSlug: string,
	boothSlug: string
): SeoMeta {
	const title = booth.title || 'Digital Booth';
	const exhibitorName = exhibitor?.companyName || exhibitor?.name || 'Exhibitor';
	const rawDesc = stripHtml(booth.description);
	const url = canonical(`/x/${exhibitorSlug}/${boothSlug}`);
	const { image, imageType } = pickImage(
		booth.bannerUrl,
		booth.media?.[0]?.url,
		exhibitor?.coverImageUrl
	);

	const description = buildDescription(
		rawDesc,
		[`By ${exhibitorName}`],
		`${title} by ${exhibitorName} on ${SITE.name}`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'ExhibitionEvent',
		name: title,
		description: truncate(rawDesc, 160) || description,
		image,
		url,
		organizer: { '@type': 'Organization', name: exhibitorName }
	};

	return {
		title: `${title} - ${exhibitorName} | ${SITE.name}`,
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: title,
		jsonLd
	};
}

/* ────────────────── Gift registry / wishlist (GAP 3) ────────────────── */

/**
 * F5 — WhatsApp-first metadata for a shared registry.
 *
 * These links are pasted into group chats, not indexed by Google, so the
 * description carries the two things that make someone tap: how much is still
 * needed, and how many gifts are left. A generic "view this registry" card
 * gets ignored.
 */
export function buildWishlistSeo(registry: any, itemCount: number, slug: string): SeoMeta {
	const title = registry?.title || 'Gift Registry';
	const rawDesc = stripHtml(registry?.description);
	const url = canonical(`/w/${slug}`);
	const { image, imageType } = pickImage(registry?.coverImageUrl);

	const remaining = Math.max(0, itemCount - (registry?.totals?.fulfilledCount ?? 0));
	const description = buildDescription(
		rawDesc,
		[
			remaining > 0 ? `${remaining} gift${remaining === 1 ? '' : 's'} still available` : 'Every gift claimed',
			registry?.isOpen === false ? 'Closed' : ''
		],
		`Pick a gift from ${title} on ${SITE.name}`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'ItemList',
		name: title,
		description: truncate(rawDesc, 160) || description,
		url,
		image,
		numberOfItems: itemCount,
		publisher: { '@type': 'Organization', name: SITE.name, url: SITE.url }
	};

	return {
		title: titleOf(title),
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: title,
		jsonLd
	};
}

/* ───────────────────────── Gift link (GAP 4) ───────────────────────── */

/**
 * F5 — metadata for a standalone gift link.
 *
 * The single most-shared surface in the celebration layer: someone posts
 * "it's my birthday 🎉" with this URL and the preview is what decides whether
 * anyone taps. The occasion and the recipient's name do more work than any
 * description, so they lead.
 *
 * The amount RAISED is deliberately omitted from the card. Publishing a
 * running total on a link that lands in a group chat invites judgement about
 * who gave what — and no competitor does it either.
 */
export function buildGiftLinkSeo(link: any, slug: string): SeoMeta {
	const title = link?.title || 'Send a gift';
	const rawDesc = stripHtml(link?.message);
	const url = canonical(`/gift/${slug}`);
	const ownerName = stripHtml(link?.ownerName).trim();

	/**
	 * The owner's uploaded cover, or the platform default.
	 *
	 * This is the whole reason someone bothers to set a cover: a gift link is
	 * posted into a group chat and the card is what people see before they
	 * decide to tap. `pickImage` renders it through the Image CDN at exactly
	 * 1200x630, which is what lets us declare truthful og:image dimensions —
	 * the tags WhatsApp needs to lay out a large card without downloading the
	 * file first.
	 */
	const { image, imageType } = pickImage(link?.coverImageUrl);

	const occasionLabel: Record<string, string> = {
		BIRTHDAY: 'Birthday',
		WEDDING: 'Wedding',
		GRADUATION: 'Graduation',
		BABY: 'New baby',
		THANK_YOU: 'Thank you',
		OTHER: ''
	};

	/**
	 * The fallback used to read "Send {title} a gift on Rondwell", which put
	 * the PAGE title where a person's name belongs — "Send Ada's 30th 🎉 a
	 * gift on Rondwell". `ownerName` is the field that actually holds a
	 * person, and the public payload already returns it.
	 */
	const description = buildDescription(
		rawDesc,
		[occasionLabel[link?.occasion] || '', ownerName && `For ${ownerName}`, 'Send a gift in seconds'],
		ownerName ? `Send ${ownerName} a gift on ${SITE.name}` : `Send a gift on ${SITE.name}`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'WebPage',
		name: title,
		description: truncate(rawDesc, 160) || description,
		url,
		image,
		publisher: { '@type': 'Organization', name: SITE.name, url: SITE.url }
	};

	return {
		title: titleOf(title),
		description,
		image,
		imageType,
		url,
		ogType: 'website',
		imageAlt: ownerName ? `${title} — a gift link for ${ownerName}` : title,
		jsonLd
	};
}

function shortCacheTag(seed: string): string {
	let h = 2166136261;
	for (let i = 0; i < seed.length; i++) {
		h ^= seed.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0).toString(36);
}

/* ───────────────────── Standalone Community ───────────────────── */

export function buildCommunitySeo(
	community: any,
	slug: string,
	opts: { tiers?: any[]; links?: any[] } = {}
): SeoMeta {
	const name = stripHtml(community?.name) || 'Community';
	const rawDesc = stripHtml(community?.description);
	const url = canonical(`/communities/${slug}`);
	const category = stripHtml(community?.category) || 'Community';
	const visibility = String(community?.visibility || 'PUBLIC').toUpperCase();
	const joinPolicy = String(community?.joinPolicy || 'OPEN').toUpperCase();
	const hashtags: string[] = Array.isArray(community?.hashtags)
		? community.hashtags
				.map((t: unknown) => stripHtml(String(t ?? '')).replace(/^#+/, ''))
				.filter(Boolean)
		: [];
	const memberCount = Number(community?.stats?.memberCount ?? 0);
	const followerCount = Number(community?.stats?.followerCount ?? 0);
	const roomCount = Number(community?.stats?.roomCount ?? 0);

	const rawCover = community?.coverImageUrl ? String(community.coverImageUrl).trim() : '';
	const resolvedCover = rawCover ? resolveOgImage(rawCover) : '';
	const hasUsableCustomCover = Boolean(rawCover && isTransformableImageSource(resolvedCover));
	const versionTag = shortCacheTag(
		`${community?.updatedAt ?? ''}|${name}|${category}|${community?.themeColor ?? ''}|${visibility}|${memberCount}`
	);
	const image = hasUsableCustomCover
		? ogImageUrl(resolvedCover)
		: `${SITE.url}/api/og/community/${encodeURIComponent(slug)}.png?v=${versionTag}`;
	const imageType = hasUsableCustomCover ? OG_IMAGE.mime : 'image/png';

	const accessLabel =
		visibility === 'PAID'
			? 'Paid membership (NGN)'
			: joinPolicy === 'APPROVAL_REQUIRED'
				? 'Approval-based membership'
				: 'Open membership';

	const membersFact =
		memberCount > 0 ? `${memberCount} member${memberCount === 1 ? '' : 's'}` : '';
	const roomsFact = roomCount > 0 ? `${roomCount} space${roomCount === 1 ? '' : 's'}` : '';
	const hashtagFact = hashtags.length > 0 ? `#${hashtags[0]}` : '';

	const description = buildDescription(
		rawDesc,
		[category, accessLabel, membersFact, roomsFact, hashtagFact],
		`Join ${name} on ${SITE.name} -- discussions, live chat rooms, polls, and connected events.`
	);

	const tiers = Array.isArray(opts.tiers) ? opts.tiers.filter((t) => t?.isActive !== false) : [];
	const links = Array.isArray(opts.links) ? opts.links : [];

	const offers = tiers.map((tier: any) => ({
		'@type': 'Offer',
		name: stripHtml(tier.name) || 'Membership',
		description: stripHtml(tier.description) || `${name} paid membership tier`,
		price: String(tier.price ?? 0),
		priceCurrency: tier.currency || 'NGN',
		availability: 'https://schema.org/InStock',
		url
	}));

	const linkedEvents = links
		.filter((l: any) => l?.targetType === 'EVENT' && l?.targetId)
		.slice(0, 8)
		.map((l: any) => ({
			'@type': 'Event',
			name: stripHtml(l.targetTitle) || 'Connected Event',
			url: canonical(`/event-page/${l.targetId}`)
		}));

	const membershipAnswer =
		visibility === 'PAID'
			? tiers.length > 0
				? `${name} is a paid NGN community on ${SITE.name} with plans starting at NGN ${Math.min(...tiers.map((t: any) => Number(t.price ?? 0))).toLocaleString('en-NG')}. Visit ${url} to subscribe and unlock member rooms.`
				: `${name} is a paid community on ${SITE.name}. Visit ${url} to follow updates or check available NGN membership plans.`
			: joinPolicy === 'APPROVAL_REQUIRED'
				? `${name} uses approval-based membership on ${SITE.name}. Sign in at ${url} and click Request to Join for organizer review.`
				: `${name} is open to join on ${SITE.name}. Sign in at ${url} and click Join to enter its rooms, live chat, polls, and discussions.`;

	const keywords = [
		name,
		category,
		...hashtags.slice(0, 6),
		`${name} community`,
		`${SITE.name} community`
	].filter(Boolean);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'CollectionPage',
				'@id': `${url}#webpage`,
				url,
				name: `${name} | ${SITE.name}`,
				description,
				inLanguage: 'en',
				keywords: keywords.join(', '),
				...(community?.updatedAt ? { dateModified: new Date(community.updatedAt).toISOString() } : {}),
				primaryImageOfPage: {
					'@type': 'ImageObject',
					url: image,
					width: OG_IMAGE.width,
					height: OG_IMAGE.height
				},
				about: { '@id': `${url}#community` }
			},
			{
				'@type': 'Organization',
				'@id': `${url}#community`,
				name,
				description: truncate(rawDesc, 200) || description,
				url,
				image,
				...(community?.avatarUrl ? { logo: resolveOgImage(community.avatarUrl) } : {}),
				knowsAbout: [category, ...hashtags],
				parentOrganization: { '@type': 'Organization', name: SITE.name, url: SITE.url },
				interactionStatistic: [
					{
						'@type': 'InteractionCounter',
						interactionType: 'https://schema.org/JoinAction',
						userInteractionCount: memberCount
					},
					{
						'@type': 'InteractionCounter',
						interactionType: 'https://schema.org/FollowAction',
						userInteractionCount: followerCount
					}
				],
				...(offers.length > 0 ? { makesOffer: offers } : {}),
				...(linkedEvents.length > 0 ? { event: linkedEvents } : {})
			},
			{
				'@type': 'BreadcrumbList',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: SITE.name, item: SITE.url },
					{
						'@type': 'ListItem',
						position: 2,
						name: 'Discover Communities',
						item: canonical('/discover?tab=community')
					},
					{ '@type': 'ListItem', position: 3, name, item: url }
				]
			},
			{
				'@type': 'FAQPage',
				mainEntity: [
					{
						'@type': 'Question',
						name: `What is ${name}?`,
						acceptedAnswer: {
							'@type': 'Answer',
							text:
								rawDesc ||
								`${name} is a ${category.toLowerCase()} community on ${SITE.name} with discussion forums, live chat spaces, polls, and connected events.`
						}
					},
					{
						'@type': 'Question',
						name: `How do I join ${name}?`,
						acceptedAnswer: {
							'@type': 'Answer',
							text: membershipAnswer
						}
					},
					{
						'@type': 'Question',
						name: `What can members do inside ${name}?`,
						acceptedAnswer: {
							'@type': 'Answer',
							text: `${name} features ${roomCount > 0 ? `${roomCount} active spaces` : 'dedicated community spaces'} for formatted discussions, photo threads, real-time live chat, community polls, and connected event updates.`
						}
					}
				]
			}
		]
	};

	return {
		title: titleOf(`${name} — Community`),
		description,
		image,
		imageType,
		imageWidth: OG_IMAGE.width,
		imageHeight: OG_IMAGE.height,
		url,
		ogType: 'website',
		imageAlt: `${name} — Rondwell Community`,
		noindex: visibility === 'PRIVATE',
		keywords,
		jsonLd
	};
}

/* ─────────────────────── Event Community Forum ─────────────────────── */

export function buildEventCommunitySeo(
	event: any,
	canonicalPath: string,
	attendeeCount = 0
): SeoMeta {
	const eventName = stripHtml(event?.title) || 'Event';
	const communityTitle = `${eventName} Community`;
	const rawDesc = stripHtml(event?.description);
	const url = canonical(canonicalPath);
	const eventId = String(event?._id || event?.id || '');
	const eventUrl = event?.customLinkSlug
		? canonical(`/e/${event.customLinkSlug}`)
		: canonical(`/event-page/${eventId}`);

	const rawCover = event?.coverPictureUrl || event?.displayPictureUrl || '';
	const resolvedCover = rawCover ? resolveOgImage(rawCover) : '';
	const hasUsableCustomCover = Boolean(rawCover && isTransformableImageSource(resolvedCover));
	const versionTag = shortCacheTag(
		`${event?.updatedAt ?? ''}|${eventName}|${event?.themeColor ?? ''}`
	);
	const image = hasUsableCustomCover
		? ogImageUrl(resolvedCover)
		: `${SITE.url}/api/og/event-community/${encodeURIComponent(eventId)}.png?v=${versionTag}`;
	const imageType = hasUsableCustomCover ? OG_IMAGE.mime : 'image/png';

	const description = buildDescription(
		rawDesc,
		[
			'Event Community Forum',
			attendeeCount > 0 ? `${attendeeCount} attendees` : '',
			event?.category ? stripHtml(event.category) : ''
		],
		`Join the ${communityTitle} on ${SITE.name} for live attendee discussions, Q&A threads, polls, and event updates.`
	);

	const jsonLd = {
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'WebPage',
				'@id': `${url}#webpage`,
				url,
				name: `${communityTitle} | ${SITE.name}`,
				description,
				inLanguage: 'en',
				primaryImageOfPage: {
					'@type': 'ImageObject',
					url: image,
					width: OG_IMAGE.width,
					height: OG_IMAGE.height
				},
				about: {
					'@type': 'Event',
					name: eventName,
					url: eventUrl,
					...(event?.startDateTime
						? { startDate: new Date(event.startDateTime).toISOString() }
						: {})
				}
			},
			{
				'@type': 'BreadcrumbList',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: SITE.name, item: SITE.url },
					{ '@type': 'ListItem', position: 2, name: eventName, item: eventUrl },
					{ '@type': 'ListItem', position: 3, name: 'Community', item: url }
				]
			}
		]
	};

	return {
		title: titleOf(communityTitle),
		description,
		image,
		imageType,
		imageWidth: OG_IMAGE.width,
		imageHeight: OG_IMAGE.height,
		url,
		ogType: 'website',
		imageAlt: `${communityTitle} — Rondwell`,
		noindex: String(event?.visibility || '').toUpperCase() === 'PRIVATE',
		keywords: [communityTitle, eventName, 'Event Community', `${SITE.name} Community`],
		jsonLd
	};
}
