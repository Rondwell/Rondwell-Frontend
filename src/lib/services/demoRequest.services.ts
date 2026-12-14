import { throwApiError } from '$lib/utils/errorMessage';

/**
 * Public (unauthenticated) demo / contact request service.
 *
 * These endpoints are mounted under the admin service's public prefix so no
 * gateway change is required, but they carry NO auth header — anything sent
 * here comes from an anonymous marketing visitor.
 */
const BASE = `${import.meta.env.VITE_API_URL || ''}/api/v1/admin`;

export type DemoRequestType = 'DEMO' | 'CONTACT';

export type DemoRequestSource =
	| 'REQUEST_DEMO_PAGE'
	| 'CONTACT_PAGE'
	| 'PRICING_PAGE'
	| 'EDGE_PANEL'
	| 'FOOTER'
	| 'OTHER';

export interface DemoRequestUtm {
	source?: string;
	medium?: string;
	campaign?: string;
	term?: string;
	content?: string;
}

export interface DemoRequestInput {
	requestType: DemoRequestType;
	name: string;
	email: string;
	company?: string;
	phone?: string;
	jobRole?: string;
	teamSize?: string;
	eventType?: string;
	estimatedAttendees?: string | number;
	preferredDate?: string;
	timezone?: string;
	message?: string;
	wantsAccount?: boolean;
	source: DemoRequestSource;
	pagePath?: string;
	utm?: DemoRequestUtm;
	referrer?: string;
	sessionId?: string;
	/**
	 * Honeypot. Must stay empty for real humans — the field is visually hidden
	 * and excluded from the tab order, so anything in here is a bot. The server
	 * still answers 200 but files the row as SPAM and sends no email.
	 */
	website?: string;
}

export interface DemoRequestResult {
	id: string;
	reference: string;
}

/**
 * Submit a demo or contact request from a public marketing page.
 * Throws an Error (with `.status`) when the request fails — callers should
 * surface `cleanErrorMessage(err.message)` and must never fake a success.
 */
export async function submitDemoRequest(input: DemoRequestInput): Promise<DemoRequestResult> {
	const res = await fetch(`${BASE}/demo-requests`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});

	if (!res.ok) await throwApiError(res, 'Could not submit your request');

	const json = await res.json().catch(() => null);
	const data = json?.data ?? {};
	return {
		id: String(data.id ?? ''),
		reference: String(data.reference ?? '')
	};
}

export interface CapturedAttribution {
	utm: DemoRequestUtm;
	referrer: string;
}

/**
 * Read UTM parameters off the current URL plus the document referrer so the
 * submission carries its own attribution. Safe to call during SSR — it only
 * touches `document` when it exists.
 */
export function captureUtm(url: URL): CapturedAttribution {
	const params = url?.searchParams;
	const read = (key: string): string | undefined => {
		const value = params?.get(key);
		const trimmed = String(value ?? '').trim();
		return trimmed ? trimmed.slice(0, 200) : undefined;
	};

	const utm: DemoRequestUtm = {
		source: read('utm_source'),
		medium: read('utm_medium'),
		campaign: read('utm_campaign'),
		term: read('utm_term'),
		content: read('utm_content')
	};

	let referrer = '';
	try {
		referrer = typeof document !== 'undefined' ? String(document.referrer || '').slice(0, 500) : '';
	} catch {
		referrer = '';
	}

	return { utm, referrer };
}
