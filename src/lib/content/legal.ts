/**
 * Public compliance documents, served as STATIC frontend content.
 *
 * These used to be fetched from `GET /api/v1/profile/legal/:slug`. That
 * endpoint was never built in any backend service, so every page in this
 * section rendered the "This document is being finalised" stub — publicly,
 * since launch.
 *
 * Serving them statically is also the better architecture regardless:
 *  - A legal page must ALWAYS render. A backend outage that replaces your
 *    refund policy with a placeholder is itself a compliance problem.
 *  - The content is static. There is no reason for a network round-trip.
 *  - Static content prerenders, so it indexes properly for SEO.
 *
 * Source of truth for the operational facts in these documents is
 * `Rondwell Backend/docs/compliance/*.md`. If the platform's behaviour
 * changes (escrow window, KYC tiers, retention periods), update BOTH.
 *
 * NOTE: `aml-policy` is deliberately absent. An AML policy is a regulated
 * financial-crime document governed by CBN AML/CFT regulations and NFIU
 * reporting obligations; it is normally furnished to regulators rather than
 * published, and an unreviewed public version carries real legal exposure.
 * The route redirects to this index instead — see legal/[slug]/+page.svelte.
 */

export type LegalSlug =
	| 'refund-policy'
	| 'kyc-policy'
	| 'data-retention'
	| 'vendor-payout-policy'
	| 'pci-scope';

export interface LegalDoc {
	slug: LegalSlug;
	title: string;
	description: string;
	/** ISO date — rendered as "Last updated". */
	lastUpdated: string;
	/** Markdown. Rendered by the viewer's inline renderer. */
	body: string;
}

const REFUND_POLICY = `
Rondwell processes refunds for tickets, vendor invoices, product orders and
wallet top-ups. This page explains when you are entitled to a refund, how long
it takes, and what to do if something goes wrong.

## When you can get a refund

| Situation | Window | What it costs you |
|---|---|---|
| The organizer cancels the event | Full refund, issued within 14 days of cancellation | Nothing |
| You cancel your own booking | Up to 24 hours after the event start time, unless the organizer set a different window | Full refund, less any non-refundable booking fee the organizer has set |
| Group bookings | Same window as an individual cancellation, but every member of the group must agree | Same |
| Wallet top-up reversal | Up to 30 days, provided the funds have not been spent | Nothing |
| Subscription | Pro-rated for the unused portion, within 7 days of the charge | Nothing |

Organizers can change the refund window for their own events. The window that
applies to your booking is always shown on the event page before you pay.
An organizer may set refunds to close at the event start time, to stay open for
a fixed number of hours afterwards, or to be unavailable entirely.

## How your money comes back

**Paid by card.** The refund is returned to the card you paid with, through the
same payment provider that took the payment. Most banks release card refunds
within **5–10 business days**. That timing is set by your bank, not by Rondwell.

**Paid from your Rondwell wallet.** The refund is credited back to your wallet
**immediately** and is available to spend again straight away.

## Partial refunds

Where only part of a purchase is refunded, our commission is reduced in
proportion. Organizers are never charged a platform fee on money they have
refunded to a customer.

## Requesting a refund

1. Open the booking from **My tickets** or your confirmation email.
2. Choose **Request refund** and confirm.
3. You will receive an email with a refund reference as soon as it is issued.

If the refund option is not available, the organizer's refund window for that
event has closed. Contact the organizer directly from the event page — they can
still issue a refund manually.

## If a refund has not arrived

If **10 business days** have passed since you received a refund confirmation and
the money has not reached your account, contact us at
[info@rondwell.com](mailto:info@rondwell.com) with your refund reference. We will:

- verify the refund against the payment provider's records;
- give you the expected arrival date for your specific bank;
- where the organizer agrees, offer to re-route the refund to your Rondwell
  wallet instead, which is instant.

## Chargebacks

If you raise a chargeback with your bank, the disputed amount is held while the
payment provider investigates. We would always rather resolve it directly and
faster — please contact us first.
`.trim();

const KYC_POLICY = `
Rondwell is a payments platform operating in Nigeria. Before you can withdraw
money, we are required to confirm who you are. This page explains what we ask
for, why, and what we do with it.

## Who needs to verify

You need to complete identity verification if you:

- withdraw money from your Rondwell wallet;
- receive payouts as a vendor or an event organizer; or
- hold a balance above **₦100,000**.

You do **not** need to verify to buy a ticket, attend an event, or browse the
platform.

## Verification tiers

| Tier | How you reach it | Daily withdrawal limit |
|---|---|---|
| **Unverified** | Default when you sign up | Cannot withdraw |
| **Basic** | Confirm your email and your phone number by OTP | ₦50,000 |
| **Verified** | Basic, plus BVN or NIN, a government-issued ID, and a selfie | No daily limit |

Withdrawals of **more than ₦5,000,000 in a single transaction** are referred for
an additional compliance check before they are released. This is a per-transaction
review threshold, not a cap — the withdrawal still proceeds once the check clears.

## What we ask for at Verified tier

- **BVN or NIN** — checked against the phone number registered to you.
- **A government-issued ID** — driver's licence, international passport, or
  national ID card.
- **A selfie** — matched against the photo on your ID to confirm it is you.

Verification usually takes about **5 minutes**. Where an automated check is
inconclusive, a member of our compliance team reviews it manually, which can
take up to 2 business days.

## How we handle your documents

- Identity documents are stored **encrypted**, and are accessible only to our
  compliance team.
- We never share your documents with other users, organizers, or vendors.
- We do not sell or use your identity documents for marketing.
- Documents are retained for the period required by financial regulation — see
  our [Data Retention Policy](/legal/data-retention).

## Keeping your verification current

- Verified users repeat the selfie check every **24 months**.
- If an identity document expires and is not renewed within **60 days**, your
  tier may be reduced until you update it.

## If verification fails

You will be told which check did not pass and can re-submit. If we are unable to
verify you, we will explain why, and your funds remain yours — contact
[info@rondwell.com](mailto:info@rondwell.com) and we will work through it with you.

Certain outcomes, such as a match against an international sanctions list,
require compliance review before an account can be upgraded.
`.trim();

const DATA_RETENTION = `
This policy explains how long Rondwell keeps your data, and what happens when
you ask us to delete it. It applies to every record that contains personal or
financial information.

## How long we keep things

| What | How long | Why |
|---|---|---|
| Wallet ledger entries | 7 years | Financial audit and tax obligations |
| Transactions, refunds, withdrawals | 7 years | Same |
| Subscription and VAT records | 7 years | FIRS reporting |
| Your profile details | Until you ask us to erase them | Your right to erasure |
| Sign-in and security logs | 90 days | Investigating account compromise |
| Aggregated event analytics | Indefinite | Contains no individual identifiers |
| Webhook delivery logs | 30 days | Operational replay window only |

## Deleting your account

You can request erasure at any time from your account settings, or by emailing
[info@rondwell.com](mailto:info@rondwell.com). We act on requests within
**30 days**.

Here is what we want to be straightforward about: **financial records are
anonymised, not deleted.**

When you request erasure:

1. Your profile is closed and your wallet is frozen against further movement.
2. Your name, email address and phone number are replaced with irreversible
   hashes across your profile and every related transaction record.
3. The underlying financial ledger entries are preserved.

We cannot delete financial ledger entries inside the 7-year retention window.
Nigerian financial regulation requires us to retain them, and the ledger is
append-only and tamper-evident by design — removing entries would break the
integrity chain that protects every other user on the platform. What we can and
do remove is the link between those entries and **you**.

## Your rights

At any time, you may:

- **Request a copy of your data** — a machine-readable export of your personal
  information.
- **Request erasure** — the anonymisation process described above.
- **Object to direct marketing** — manage this from your notification
  preferences; it takes effect immediately.

To exercise any of these, use your account settings or email
[info@rondwell.com](mailto:info@rondwell.com).

## Where your data is held

Data is encrypted at rest and in transit. Access is restricted to staff who need
it to operate the platform, and administrative access requires multi-factor
authentication.
`.trim();

const VENDOR_PAYOUT = `
When an organizer pays a vendor through Rondwell, the money is held safely on the
platform for a short period before it is released. This page explains that
window, how disputes work, and when vendors get paid.

## Escrow, in plain terms

Payment from an organizer to a vendor is **held by Rondwell for 7 days** by
default. It is not with the organizer, and not yet with the vendor.

This protects both sides: the organizer is not paying in advance for a service
that may not be delivered, and the vendor has a guarantee that the money exists
and is committed.

Organizers may set a different window of between **1 and 14 days** on their
event. The window that applies is shown before payment is confirmed.

## For vendors

Your money is released **automatically** when the window ends — you do not need
to request it. Once released, it lands in your Rondwell wallet and you can
withdraw it at any time, subject to completing identity verification
(see our [KYC Policy](/legal/kyc-policy)).

Your wallet shows two separate figures:

- **Available balance** — what you can withdraw right now.
- **Pending payouts** — money held in escrow that has not yet reached its
  release date.

**Your obligations as a vendor:**

- Deliver the agreed service before the escrow window ends.
- Declare your own earnings for tax. Rondwell does not withhold tax on vendor
  payouts.
- Complete identity verification before withdrawing.

## For organizers

If something goes wrong — a no-show, the wrong service, or a serious quality
problem — you can **raise a dispute** from your dashboard at any point before the
escrow window ends. Raising a dispute immediately pauses the automatic release,
so the money stays on the platform while we look into it.

**Your obligations as an organizer:**

- Raise any dispute **before** the release window closes. Once funds are
  released to a vendor, we cannot reverse them.
- Provide evidence when you open the dispute — messages, photographs, your
  contract, anything that shows what was agreed and what happened.

## How disputes are resolved

Our team reviews the evidence from both sides and aims to resolve within
**5 business days**. The outcome is one of:

- **Full refund to the organizer** — the vendor receives nothing, and Rondwell
  takes no commission.
- **Full release to the vendor** — the payment proceeds as normal.
- **Partial release** — the vendor receives an agreed portion and the organizer
  receives the remainder. Commission applies only to the released portion.

Both parties are notified of the outcome and the reasons for it. Dispute
decisions made by our team are final.
`.trim();

const PCI_SCOPE = `
This page sets out how Rondwell handles card data, and why.

## The short version

**Rondwell does not store, process, or transmit card numbers.**

When you pay by card, the card details are entered directly into a payment form
hosted by our payment provider — Paystack, Stripe, or Flutterwave. Your card
number never reaches a Rondwell server.

This places Rondwell in **PCI-DSS SAQ-A** scope, the category that applies to
businesses that fully outsource card handling to PCI-DSS-validated providers.

## What we store

When you save a card, we keep:

- An opaque token issued by the payment provider, which lets you pay again
  without re-entering your card. The token is meaningless outside that
  provider's systems and cannot be converted back into a card number.
- The **last 4 digits**, card brand, and expiry month and year — so you can tell
  your saved cards apart.
- The issuing **bank** and the card's **country of issue**, used for fraud checks
  and to show the right currency.
- Your name and billing email address.

## What we never store

- Full card numbers.
- CVV / CVC security codes.
- Card PINs.
- Magnetic-stripe data.
- 3-D Secure authentication cryptograms.

Our card records have no field for a card number, CVV or PIN, and our payment
code never receives those values — they go directly from your browser to the
payment provider.

## Supporting controls

- Card entry happens only within the payment provider's own hosted form.
- Application logs are filtered so card-like values are never written to them.
- Data is encrypted at rest and in transit.
- Administrative access requires multi-factor authentication.
- We run external vulnerability scans quarterly and a penetration test of
  customer-facing systems annually.

## Reporting a security issue

If you believe you have found a vulnerability, please report it to
[info@rondwell.com](mailto:info@rondwell.com). We investigate every report and
will keep you updated on what we find.
`.trim();

export const LEGAL_DOCS: LegalDoc[] = [
	{
		slug: 'refund-policy',
		title: 'Refund Policy',
		description: 'Refund windows, how long money takes to arrive, and what to do if it does not.',
		lastUpdated: '2026-12-14',
		body: REFUND_POLICY,
	},
	{
		slug: 'kyc-policy',
		title: 'KYC & Identity Verification',
		description: 'What we ask for before you withdraw, why, and how your documents are handled.',
		lastUpdated: '2026-12-14',
		body: KYC_POLICY,
	},
	{
		slug: 'data-retention',
		title: 'Data Retention Policy',
		description: 'How long we keep your data, and what happens when you ask us to erase it.',
		lastUpdated: '2026-12-14',
		body: DATA_RETENTION,
	},
	{
		slug: 'vendor-payout-policy',
		title: 'Vendor Payout Policy',
		description: 'The escrow window, dispute process, and when vendors are paid.',
		lastUpdated: '2026-12-14',
		body: VENDOR_PAYOUT,
	},
	{
		slug: 'pci-scope',
		title: 'Card Data & PCI Scope',
		description: 'Why your card number never touches a Rondwell server.',
		lastUpdated: '2026-12-14',
		body: PCI_SCOPE,
	},
];

const BY_SLUG = new Map<string, LegalDoc>(LEGAL_DOCS.map((d) => [d.slug, d]));

export function getLegalDoc(slug: string): LegalDoc | undefined {
	return BY_SLUG.get(String(slug || '').trim());
}

/**
 * Slugs that were published before but have been withdrawn. Hitting one is not
 * a 404 — it redirects to the legal index, so any existing inbound link or
 * search result still lands somewhere useful.
 */
export const RETIRED_LEGAL_SLUGS = new Set<string>(['aml-policy']);
