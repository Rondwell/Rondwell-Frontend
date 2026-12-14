import { authFetch } from '$lib/services/api.client';
import { adminFetch } from '$lib/services/admin.fetch';
import { throwApiError } from '$lib/utils/errorMessage';
import { getBrowserTz } from '$lib/utils/tz';
const BASE_URL = import.meta.env.VITE_API_URL;

/**
 * FE-P0-04 note — wallet flows do NOT use the ticket-payment HMAC
 * `verificationToken` / `x-verification-token` header. That header is
 * specific to the Paystack-inline `verify-and-settle` callback in
 * `RegistrationModal`. When future wallet-pays-for-ticket helpers land in
 * this file, do NOT add the header — the wallet path is server-authenticated
 * by the JWT and settles on the spot. See `payment.services.ts` for the
 * gateway-callback flow.
 */

// ==================== WALLET ====================

export async function getWalletBalance(): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/wallet/balance`);
	if (!res.ok) await throwApiError(res, 'Failed to fetch wallet balance');
	const data = await res.json();
	return data.data ?? data;
}

// ==================== BANK / BENEFICIARY ====================

export async function getBankList(): Promise<any[]> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/transaction/bank/`);
	if (!res.ok) await throwApiError(res, 'Failed to fetch bank list');
	const data = await res.json();
	return data.data ?? data ?? [];
}

export async function resolveBankAccount(accountNumber: string, bankCode: string): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/transaction/bank/resolve-account/`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ accountNumber, bankCode })
	});
	if (!res.ok) await throwApiError(res, 'Failed to resolve bank account');
	const data = await res.json();
	return data.data ?? data;
}

export async function addBankAccount(accountNumber: string, bankCode: string, bankName: string): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/beneficiary/`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ accountNumber, bankCode, bankName })
	});
	if (!res.ok) await throwApiError(res, 'Failed to add bank account');
	const data = await res.json();
	return data.data ?? data;
}

export async function getBankAccounts(): Promise<any[]> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/beneficiary/`);
	if (!res.ok) await throwApiError(res, 'Failed to fetch bank accounts');
	const data = await res.json();
	return data.data ?? data ?? [];
}

export async function removeBankAccount(beneficiaryId: string): Promise<void> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/beneficiary/${beneficiaryId}/`, {
		method: 'DELETE'
	});
	if (!res.ok) await throwApiError(res, 'Failed to remove bank account');
}

// ==================== WALLET TOPUP ====================

/**
 * FE-P1-09 (FA-8.1) — Initiate a wallet top-up checkout.
 *
 * The backend accepts an `Idempotency-Key` header on this route. Pass a
 * stable key per logical intent (see `$lib/utils/idempotency`) so a flaky
 * network or mid-flight refresh re-uses the same in-flight transaction
 * instead of opening a duplicate.
 */
export async function topUpWallet(
	amount: number,
	currency: string,
	idempotencyKey?: string
): Promise<any> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
	const res = await authFetch(`${BASE_URL}/api/v1/payment/wallet/topup/checkout-url`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ amount, currency, payment_gateway: 'PAYSTACK' })
	});
	if (!res.ok) await throwApiError(res, 'Failed to start wallet top-up');
	const data = await res.json();
	return data.data ?? data;
}

// ==================== WITHDRAWAL ====================

/**
 * FE-P1-07 — Request a withdrawal OTP. Server-side rate limit is 3/hour per
 * `ip+userId`; 11th request returns 429 with code `OTP_REQUEST_RATE_LIMIT`.
 * The thrown Error from `throwApiError` carries `.status` and `.code` so the
 * caller can branch on the rate-limit case.
 */
export async function requestWithdrawalOtp(amount: number): Promise<void> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/wallet/withdrawal/request-otp`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ amount })
	});
	if (!res.ok) await throwApiError(res, 'Failed to send OTP');
	await res.json().catch(() => ({}));
}

/**
 * Whether the current user has already set a wallet PIN. Drives the withdraw
 * modal's "Set PIN" vs "Enter PIN" UX.
 */
export async function getWalletPinStatus(): Promise<{ hasPin: boolean }> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/pin/status`);
	if (!res.ok) await throwApiError(res, 'Failed to fetch PIN status');
	const data = await res.json();
	return { hasPin: !!(data?.data?.hasPin ?? data?.hasPin) };
}

/**
 * Create the user's 4-digit wallet PIN. The backend resolves the user's single
 * wallet server-side, so no walletId is required from the client.
 */
export async function createWalletPin(pin: string): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/pin`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ pin })
	});
	if (!res.ok) await throwApiError(res, 'Failed to set PIN');
	return await res.json();
}

/**
 * Forgot-PIN flow, step 1: email an OTP that authorises a PIN reset.
 */
export async function requestPinResetOtp(): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/pin/reset/request-otp`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({})
	});
	if (!res.ok) await throwApiError(res, 'Failed to send reset code');
	return await res.json();
}

/**
 * Forgot-PIN flow, step 2: verify the emailed OTP and set a new 4-digit PIN.
 */
export async function resetWalletPin(otp: string, newPin: string): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/pin/reset`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ otp, newPin })
	});
	if (!res.ok) await throwApiError(res, 'Failed to reset PIN');
	return await res.json();
}

/**
 * FE-P1-07 / FE-P1-08 — Verify withdrawal OTP and process the withdrawal.
 *
 * The backend (P1-07 step 4) rejects any verify-otp call without a `userPin`
 * with a structured 400 (`code: 'PIN_REQUIRED'`). PIN is verified atomically
 * (P1-08); 5 wrong tries lock the row and the next call returns 423 with
 * `code: 'PIN_LOCKED'`. OTP failures return their own reason codes
 * (`NO_OTP / EXPIRED / LOCKED / INVALID / ALREADY_USED`).
 *
 * Callers should pipe the thrown Error through `mapWithdrawalError(...)` from
 * `$lib/utils/withdrawalErrors` to render specific copy per code.
 */
export async function verifyWithdrawalOtp(
	otp: string,
	amount: number,
	currency: string,
	beneficiaryId: string,
	userPin: string
): Promise<any> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/wallet/withdrawal/verify-otp`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ otp, amount, currency, beneficiaryId, userPin })
	});
	if (!res.ok) await throwApiError(res, 'Withdrawal failed');
	return await res.json();
}

// `withdrawFunds` was removed: it targeted the legacy
// `/transaction/disbursement/` endpoint, which the backend has permanently
// closed (410) because it bypassed the OTP/KYC/AML/beneficiary gates. All
// withdrawals go through `requestWithdrawalOtp` + `verifyWithdrawalOtp`.

// ==================== TRANSACTIONS ====================

export async function getEarningsSummary(opts?: { tz?: string }): Promise<any[]> {
	const params = new URLSearchParams();
	params.set('tz', opts?.tz ?? getBrowserTz());
	const res = await authFetch(`${BASE_URL}/api/v1/payment/wallet/earnings-summary?${params.toString()}`);
	if (!res.ok) await throwApiError(res, 'Failed to fetch earnings summary');
	const data = await res.json();
	return data.data ?? [];
}

export async function getUserTransactions(options?: {
	skip?: number;
	limit?: number;
	status?: string;
	type?: string;
	startDate?: string;
	endDate?: string;
	tz?: string;
}): Promise<any> {
	const params = new URLSearchParams();
	if (options?.skip !== undefined) params.set('skip', String(options.skip));
	if (options?.limit !== undefined) params.set('limit', String(options.limit));
	if (options?.status) params.set('status', options.status);
	if (options?.type) params.set('type', options.type);
	if (options?.startDate) params.set('startDate', options.startDate);
	if (options?.endDate) params.set('endDate', options.endDate);
	// FE-P3-07: pass the resolved zone so day-buckets match the org's locale.
	params.set('tz', options?.tz ?? getBrowserTz());

	const res = await authFetch(`${BASE_URL}/api/v1/payment/transaction/list?${params.toString()}`);
	if (!res.ok) await throwApiError(res, 'Failed to fetch transactions');
	const data = await res.json();
	return data;
}

// ==================== EVENT EARNINGS ====================

export async function getEventEarnings(
	eventId: string,
	options?: {
		skip?: number;
		limit?: number;
		status?: string;
		search?: string;
		startDate?: string;
		endDate?: string;
		tz?: string;
	}
): Promise<any> {
	const params = new URLSearchParams();
	if (options?.skip !== undefined) params.set('skip', String(options.skip));
	if (options?.limit !== undefined) params.set('limit', String(options.limit));
	if (options?.status) params.set('status', options.status);
	if (options?.search) params.set('search', options.search);
	if (options?.startDate) params.set('startDate', options.startDate);
	if (options?.endDate) params.set('endDate', options.endDate);
	// FE-P3-07: tz drives day-bucket boundaries on the server.
	params.set('tz', options?.tz ?? getBrowserTz());

	const res = await authFetch(
		`${BASE_URL}/api/v1/payment/transaction/event/${eventId}/earnings?${params.toString()}`
	);
	if (!res.ok) await throwApiError(res, 'Failed to fetch event earnings');
	const data = await res.json();
	return data;
}

// ==================== SUBSCRIPTION ====================

/**
 * FE-P1-12 (FA-5.5) — Returns the user's live tier + fee rates from the
 * backend. `calculatePlatformFee` is the single source of truth on the
 * server, so this endpoint always reflects the actual plan configuration
 * (not a frontend-side hardcoded ladder).
 *
 * The fallback below exists only for graceful degradation on a flaky
 * network — we emit a `console.warn` so devs notice when production traffic
 * is silently routing through the FREE-tier defaults.
 */
export async function getUserSubscriptionInfo(): Promise<{ tier: string; feeRate: number; feePercent: number; withdrawalFeeRate: number; withdrawalFeeCap: number }> {
	try {
		const res = await authFetch(`${BASE_URL}/api/v1/payment/subscription/my-tier`);
		if (!res.ok) await throwApiError(res, 'Failed to fetch subscription info');
		const data = await res.json();
		const d = data.data ?? {};
		return {
			tier: d.tier ?? 'FREE',
			feeRate: d.feeRate ?? 0.04,
			feePercent: d.feePercent ?? 4,
			withdrawalFeeRate: d.withdrawalFeeRate ?? 0.03,
			withdrawalFeeCap: d.withdrawalFeeCap ?? 500
		};
	} catch (err) {
		// FE-P1-12 — network failed. The hardcoded FREE-tier ladder below is a
		// last-ditch fallback; log loudly so we notice when production isn't
		// reading the live plan.
		console.warn('[wallet.services] getUserSubscriptionInfo fell back to FREE defaults:', (err as any)?.message);
		return { tier: 'FREE', feeRate: 0.04, feePercent: 4, withdrawalFeeRate: 0.03, withdrawalFeeCap: 500 };
	}
}


// ==================== FE-P3-12 — UNIFIED SALES + WALLET FEEDS ====================

/**
 * FE-P3-12 (NEW-1.4 / FA-9.1) — Event sales summary.
 *
 * Backend reference: GET /api/v1/payment/events/:eventId/sales-summary
 *
 * Returns the ledger-backed truth for an event's revenue, replacing the
 * three-endpoint client-side merge that the old earnings page used. The
 * response shape:
 *
 *   {
 *     gross, gatewayFee, platformFee, refunded, net,           // kobo
 *     currency,
 *     ticketsSold, ticketsRefunded, ticketsAvailable,
 *     byTicketType: [{ ticketTypeId, name, sold, refunded, gross, net, currency }],
 *     timeline:     [{ day: 'YYYY-MM-DD', gross, net, count }]
 *   }
 *
 * `tz` controls the boundary the server uses to bucket the timeline rows
 * (defaults to the browser's IANA zone via `getBrowserTz`). `from` / `to`
 * are ISO-8601 timestamps; the server treats them as UTC instants.
 */
export interface SalesSummary {
	gross: number;
	gatewayFee: number;
	platformFee: number;
	/**
	 * H-83 — how `platformFee` was arrived at.
	 *
	 * `LEDGER` is what was actually charged, summed from the immutable
	 * WalletEntry ledger. `ESTIMATED` means no ledger rows cover the event and
	 * the figure is the organizer's CURRENT rate applied to gross — a
	 * present-tense estimate of a past charge, which the UI marks.
	 *
	 * Optional because a cached or older API response may omit it; absent is
	 * treated as not-estimated so the badge never appears spuriously.
	 */
	platformFeeBasis?: 'LEDGER' | 'ESTIMATED';
	refunded: number;
	net: number;
	currency: string;
	ticketsSold: number;
	ticketsRefunded: number;
	ticketsAvailable: number;
	byTicketType: Array<{
		ticketTypeId: string;
		name: string;
		sold: number;
		refunded: number;
		gross: number;
		net: number;
		currency: string;
	}>;
	timeline: Array<{ day: string; gross: number; net: number; count: number }>;
	/**
	 * Celebration layer — non-ticket revenue, broken out by source.
	 *
	 * Every key above still means TICKET revenue only, exactly as before.
	 * `contributions` is additive and `totals` is where the two combine, so
	 * a deploy where the backend is older simply yields zeroes here rather
	 * than breaking the page.
	 */
	contributions: {
		gross: number;
		platformFee: number;
		net: number;
		refunded: number;
		count: number;
		bySource: Array<{
			source: ContributionSource;
			gross: number;
			platformFee: number;
			net: number;
			count: number;
		}>;
	};
	/** Tickets + contributions combined. */
	totals: { gross: number; platformFee: number; net: number; refunded: number };
}

/** Revenue sources an earnings row can carry. */
export type ContributionSource = 'WISHLIST' | 'RSVP_CONTRIBUTION' | 'GIFT_LINK';
export type EarningsSource = 'TICKET' | ContributionSource;

/** Display metadata for each revenue source. Single source of truth for the UI. */
export const EARNINGS_SOURCE_META: Record<
	EarningsSource,
	{ label: string; short: string; bg: string; fg: string; icon: string }
> = {
	TICKET: { label: 'Ticket sale', short: 'Ticket', bg: '#F0EFF1', fg: '#5D646F', icon: 'mdi:ticket-confirmation-outline' },
	WISHLIST: { label: 'Gift (registry)', short: 'Gift', bg: '#F2E4F8', fg: '#AB46DD', icon: 'mdi:gift-outline' },
	RSVP_CONTRIBUTION: { label: 'Guest contribution', short: 'Contribution', bg: '#E3F4E1', fg: '#3CBD2C', icon: 'mdi:hand-heart-outline' },
	GIFT_LINK: { label: 'Gift link', short: 'Gift link', bg: '#E2E8FC', fg: '#146AEB', icon: 'mdi:link-variant' }
};

export function earningsSourceMeta(source?: string) {
	return EARNINGS_SOURCE_META[(source as EarningsSource) ?? 'TICKET'] ?? EARNINGS_SOURCE_META.TICKET;
}

export async function getEventSalesSummary(
	eventId: string,
	opts?: { tz?: string; from?: string; to?: string }
): Promise<SalesSummary> {
	const params = new URLSearchParams();
	params.set('tz', opts?.tz ?? getBrowserTz());
	if (opts?.from) params.set('from', opts.from);
	if (opts?.to) params.set('to', opts.to);
	const res = await authFetch(
		`${BASE_URL}/api/v1/payment/events/${eventId}/sales-summary?${params.toString()}`
	);
	if (!res.ok) await throwApiError(res, 'Failed to fetch sales summary');
	const data = await res.json();
	const d = data?.data ?? data ?? {};

	const gross = Number(d.gross ?? 0);
	const platformFee = Number(d.platformFee ?? 0);
	const net = Number(d.net ?? 0);
	const refunded = Number(d.refunded ?? 0);

	const contributions = {
		gross: Number(d.contributions?.gross ?? 0),
		platformFee: Number(d.contributions?.platformFee ?? 0),
		net: Number(d.contributions?.net ?? 0),
		refunded: Number(d.contributions?.refunded ?? 0),
		count: Number(d.contributions?.count ?? 0),
		bySource: Array.isArray(d.contributions?.bySource) ? d.contributions.bySource : []
	};

	return {
		gross,
		gatewayFee: Number(d.gatewayFee ?? 0),
		platformFee,
		refunded,
		net,
		currency: d.currency ?? 'NGN',
		ticketsSold: Number(d.ticketsSold ?? 0),
		ticketsRefunded: Number(d.ticketsRefunded ?? 0),
		ticketsAvailable: Number(d.ticketsAvailable ?? 0),
		byTicketType: Array.isArray(d.byTicketType) ? d.byTicketType : [],
		timeline: Array.isArray(d.timeline) ? d.timeline : [],
		contributions,
		// Fall back to deriving totals when talking to an older backend, so
		// the combined cards never read zero against real ticket revenue.
		totals: {
			gross: Number(d.totals?.gross ?? gross + contributions.gross),
			platformFee: Number(d.totals?.platformFee ?? platformFee + contributions.platformFee),
			net: Number(d.totals?.net ?? net + contributions.net),
			refunded: Number(d.totals?.refunded ?? refunded + contributions.refunded)
		}
	};
}

/**
 * FE-P3-12 (NEW-2.1 / FA-9.3) — Cursor-paginated wallet transactions.
 *
 * Backend reference: GET /api/v1/payment/wallet/me/transactions
 *
 * Replaces the legacy skip/limit `getUserTransactions` for the account
 * wallet. Returns ledger entries (the canonical source) instead of the
 * old transaction-list view. Cursor-paginated so very long histories
 * stay responsive.
 */
export interface WalletTransactionPage {
	items: any[];
	nextCursor: string | null;
	hasMore: boolean;
}

export async function getMyWalletTransactions(opts?: {
	cursor?: string | null;
	limit?: number;
	type?: string;
	from?: string;
	to?: string;
	currency?: string;
	tz?: string;
}): Promise<WalletTransactionPage> {
	const params = new URLSearchParams();
	if (opts?.cursor) params.set('cursor', opts.cursor);
	if (opts?.limit) params.set('limit', String(opts.limit));
	if (opts?.type) params.set('type', opts.type);
	if (opts?.from) params.set('from', opts.from);
	if (opts?.to) params.set('to', opts.to);
	if (opts?.currency) params.set('currency', opts.currency);
	params.set('tz', opts?.tz ?? getBrowserTz());

	const res = await authFetch(
		`${BASE_URL}/api/v1/payment/wallet/me/transactions?${params.toString()}`
	);
	if (!res.ok) await throwApiError(res, 'Failed to fetch wallet transactions');
	const data = await res.json();
	const d = data?.data ?? data ?? {};
	return {
		items: Array.isArray(d.items) ? d.items : Array.isArray(d) ? d : [],
		nextCursor: d.nextCursor ?? null,
		hasMore: Boolean(d.hasMore ?? d.nextCursor),
	};
}

// ==================== FE-P3-09 — HASH-CHAINED AUDIT LOG (admin) ====================

/**
 * FE-P3-09 (NEW-9.1) — Wallet audit log.
 *
 * Backend reference:
 *   GET  /api/v1/payment/admin/wallet/:walletId/audit
 *   POST /api/v1/payment/admin/wallet/:walletId/audit/verify?fromGenesis=true
 *
 * Verified response contract (`api/controllers/walletAudit.controller.ts`):
 *
 *   data: {
 *     walletId, tz,
 *     verifier: {                      // null when no checkpoint row exists
 *       lastVerifiedAt, lastVerifiedHash, lastVerifiedEntryId,
 *       chainTampered: boolean, lastError
 *     } | null,
 *     entries: WalletEntry[],          // NOT `items`
 *     nextCursor: string | null        // non-null exactly when another page exists
 *   }
 *
 * P0-4 — this mapper used to read `d.items` and `d.chainStatus`, neither of
 * which the controller has ever emitted: the admin audit table therefore
 * rendered empty ("No audit entries for this filter") on every wallet and the
 * chain-integrity badge was permanently "unknown". Chain status is *derived*
 * from the verifier checkpoint — there is no `chainStatus` field to read:
 *
 *   verifier == null              -> UNKNOWN   (hourly sweep has never run here)
 *   verifier.chainTampered = true -> TAMPERED
 *   otherwise                     -> VERIFIED
 */

/** Direction of a ledger leg — the sign lives here, `amountKobo` is positive. */
export type WalletEntryDirection = 'CREDIT' | 'DEBIT';

/** C-11 — which wallet pool a leg moved (mirrors payment-service `WalletBucket`). */
export type WalletBucket =
	| 'BALANCE'
	| 'RESERVED'
	| 'DISPUTED'
	| 'PAYOUT_RESERVE'
	| 'UNRECOVERED';

/**
 * One `WalletEntry` row as returned by the audit endpoint. Field names mirror
 * `services/payment/src/models/walletEntry.ts` exactly — do not invent aliases
 * here, the ledger is the audit evidence.
 */
export interface WalletAuditEntry {
	/** Mongo `_id`, stringified (the endpoint returns lean docs). */
	id: string;
	walletId: string;
	userId?: string;
	/**
	 * `CREDIT` / `DEBIT`. `null` only when a row omits it — never guessed,
	 * because labelling a debit as a credit in an audit viewer is worse than
	 * showing "—".
	 */
	direction: WalletEntryDirection | null;
	/** `TRANS_TYPE` — the intent behind the leg (TICKET_PURCHASE, REFUND, …). */
	reason: string;
	/** Always a non-negative integer in minor units. */
	amountKobo: number;
	currency: string;
	balanceAfterKobo: number;
	/** C-11 — pool this leg moved. Absent on pre-C-11 rows (all BALANCE). */
	bucket?: WalletBucket;
	bucketAfterKobo?: number;
	reserveAfterKobo?: number;
	/** C-11 — per-wallet monotonic sequence. Absent on pre-C-11 rows. */
	seq?: number;
	transactionId?: string;
	transferGroupId?: string;
	/** `select: false` on the model; the audit endpoint opts both in. */
	previousHash?: string;
	entryHash?: string;
	chainVersion?: number;
	metadata?: Record<string, any>;
	createdAt: string;
}

/** The most recent `HashChainCheckpoint` sweep for this wallet. */
export interface WalletAuditVerifier {
	lastVerifiedAt: string | null;
	lastVerifiedHash: string | null;
	lastVerifiedEntryId: string | null;
	chainTampered: boolean;
	lastError: {
		entryId?: string;
		expectedHash?: string;
		storedHash?: string | null;
		observedAt?: string;
	} | null;
}

export interface WalletAuditPage {
	walletId: string;
	/** The zone the server bucketed `from`/`to` day-keys in. */
	tz: string;
	entries: WalletAuditEntry[];
	/** @deprecated alias of `entries`, kept so older call sites keep compiling. */
	items: WalletAuditEntry[];
	nextCursor: string | null;
	/** Derived — the backend signals "another page exists" via `nextCursor`. */
	hasMore: boolean;
	verifier: WalletAuditVerifier | null;
	/** Derived from `verifier`; the endpoint has no `chainStatus` field. */
	chainStatus: 'VERIFIED' | 'TAMPERED' | 'UNKNOWN';
}

function normaliseAuditDirection(raw: any): WalletEntryDirection | null {
	return raw === 'CREDIT' || raw === 'DEBIT' ? raw : null;
}

function normaliseAuditEntry(raw: any): WalletAuditEntry {
	const e = raw ?? {};
	return {
		id: String(e._id ?? e.id ?? ''),
		walletId: String(e.walletId ?? ''),
		userId: e.userId ? String(e.userId) : undefined,
		direction: normaliseAuditDirection(e.direction),
		reason: typeof e.reason === 'string' ? e.reason : '',
		amountKobo: Number(e.amountKobo ?? 0),
		currency: e.currency ?? 'NGN',
		balanceAfterKobo: Number(e.balanceAfterKobo ?? 0),
		bucket: e.bucket ?? undefined,
		bucketAfterKobo: e.bucketAfterKobo == null ? undefined : Number(e.bucketAfterKobo),
		reserveAfterKobo: e.reserveAfterKobo == null ? undefined : Number(e.reserveAfterKobo),
		seq: e.seq == null ? undefined : Number(e.seq),
		transactionId: e.transactionId ? String(e.transactionId) : undefined,
		transferGroupId: e.transferGroupId ? String(e.transferGroupId) : undefined,
		previousHash: e.previousHash ?? undefined,
		entryHash: e.entryHash ?? undefined,
		chainVersion: e.chainVersion == null ? undefined : Number(e.chainVersion),
		metadata: e.metadata ?? undefined,
		createdAt: e.createdAt ? String(e.createdAt) : '',
	};
}

function normaliseAuditVerifier(raw: any): WalletAuditVerifier | null {
	if (!raw || typeof raw !== 'object') return null;
	return {
		lastVerifiedAt: raw.lastVerifiedAt ? String(raw.lastVerifiedAt) : null,
		lastVerifiedHash: raw.lastVerifiedHash ? String(raw.lastVerifiedHash) : null,
		lastVerifiedEntryId: raw.lastVerifiedEntryId ? String(raw.lastVerifiedEntryId) : null,
		chainTampered: raw.chainTampered === true,
		lastError: raw.lastError
			? {
					entryId: raw.lastError.entryId ? String(raw.lastError.entryId) : undefined,
					expectedHash: raw.lastError.expectedHash ?? undefined,
					storedHash: raw.lastError.storedHash ?? null,
					observedAt: raw.lastError.observedAt ? String(raw.lastError.observedAt) : undefined,
				}
			: null,
	};
}

export async function getWalletAudit(
	walletId: string,
	opts?: { from?: string; to?: string; tz?: string; cursor?: string | null; limit?: number }
): Promise<WalletAuditPage> {
	const params = new URLSearchParams();
	if (opts?.from) params.set('from', opts.from);
	if (opts?.to) params.set('to', opts.to);
	const tz = opts?.tz ?? getBrowserTz();
	params.set('tz', tz);
	if (opts?.cursor) params.set('cursor', opts.cursor);
	if (opts?.limit) params.set('limit', String(opts.limit));
	const res = await adminFetch(
		`${BASE_URL}/api/v1/payment/admin/wallet/${walletId}/audit?${params.toString()}`
	);
	if (!res.ok) await throwApiError(res, 'Failed to fetch audit log');
	const data = await res.json();
	const d = data?.data ?? data ?? {};

	// `entries` is the live contract; `items` is tolerated so a rollback of the
	// controller (or a cached older response) still renders rows.
	const rawEntries: any[] = Array.isArray(d.entries)
		? d.entries
		: Array.isArray(d.items)
			? d.items
			: [];
	const entries = rawEntries.map(normaliseAuditEntry);
	const verifier = normaliseAuditVerifier(d.verifier);
	const nextCursor = d.nextCursor ?? null;

	return {
		walletId: String(d.walletId ?? walletId),
		tz: String(d.tz ?? tz),
		entries,
		items: entries,
		nextCursor,
		hasMore: Boolean(nextCursor),
		verifier,
		chainStatus: verifier === null ? 'UNKNOWN' : verifier.chainTampered ? 'TAMPERED' : 'VERIFIED',
	};
}

/**
 * Result of a forced re-verification sweep.
 *
 * Mirrors `HashChainVerifier.verifyWalletChain`'s `VerifyResult`
 * (`{ walletId, entriesChecked, advancedTo, tampered, breakAt? }`). The old
 * mapper read `d.status` / `d.tamperedAt` — neither exists — so a **tampered
 * chain was reported to the admin as VERIFIED**. `breakAt` is the `_id` of the
 * first entry whose stored hash did not match, not a timestamp.
 */
export interface WalletChainVerifyResult {
	status: 'VERIFIED' | 'TAMPERED';
	/** `_id` of the first diverging entry; `null` when the chain is clean. */
	breakAtEntryId: string | null;
	entriesChecked: number;
	/** Chain anchor (last known-good `entryHash`) the sweep advanced to. */
	advancedTo: string | null;
}

export async function verifyWalletAuditChain(
	walletId: string,
	fromGenesis = true
): Promise<WalletChainVerifyResult> {
	const url = `${BASE_URL}/api/v1/payment/admin/wallet/${walletId}/audit/verify?fromGenesis=${fromGenesis}`;
	const res = await adminFetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({}),
	});
	if (!res.ok) await throwApiError(res, 'Failed to verify audit chain');
	const data = await res.json();
	const d = data?.data ?? {};

	// A tampered chain still returns HTTP 200 — the envelope carries
	// `status: false` + `message: "CHAIN TAMPERED"`. Never default this to
	// VERIFIED: a silent all-clear on an unreadable payload is the one failure
	// mode an integrity check must not have.
	const tampered =
		typeof d.tampered === 'boolean'
			? d.tampered
			: data?.status === false
				? true
				: data?.status === true
					? false
					: null;
	if (tampered === null) {
		throw new Error('Verifier returned an unrecognised response — chain status unknown.');
	}

	return {
		status: tampered ? 'TAMPERED' : 'VERIFIED',
		breakAtEntryId: d.breakAt ? String(d.breakAt) : null,
		entriesChecked: Number(d.entriesChecked ?? 0),
		advancedTo: d.advancedTo ? String(d.advancedTo) : null,
	};
}

// ==================== FE-P3-10 — SOFT-DELETE / ANONYMISE ====================

/**
 * Self-service account deletion — OTP-confirmed, immediate.
 *
 * Step 1: `requestAccountDeletion` asks the backend to email a 6-digit
 * confirmation code. Returns the masked email the code was sent to.
 *
 * Step 2: `confirmAccountDeletion` submits the code. On success the account
 * is closed immediately (sessions revoked, PII anonymised, email freed for
 * reuse; financial records retained 7y). The caller must then clear local
 * auth state and redirect to the auth screen.
 */
export async function requestAccountDeletion(reason?: string): Promise<{ email: string }> {
	const res = await authFetch(`${BASE_URL}/api/v1/profile/me/deletion/request`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ reason: reason ?? '' }),
	});
	if (!res.ok) await throwApiError(res, 'Failed to start account deletion');
	const data = await res.json();
	const d = data?.data ?? data ?? {};
	return { email: d.email ?? '' };
}

export async function confirmAccountDeletion(otp: string): Promise<void> {
	const res = await authFetch(`${BASE_URL}/api/v1/profile/me/deletion/confirm`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ otp }),
	});
	if (!res.ok) await throwApiError(res, 'Failed to confirm account deletion');
}

/** Super-admin: anonymise a user's PII immediately (P3-10). */
export async function adminAnonymiseUser(userId: string): Promise<void> {
	const res = await authFetch(`${BASE_URL}/api/v1/payment/admin/users/${userId}/anonymise`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({}),
	});
	if (!res.ok) await throwApiError(res, 'Failed to anonymise user');
}
