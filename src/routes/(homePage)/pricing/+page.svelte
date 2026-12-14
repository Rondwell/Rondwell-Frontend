<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { onMount } from 'svelte';
	import Header from './components/Header.svelte';

	let isAnnual = false;
	let plansLoaded = false;
	// FE-P2-05: currency toggle on the pricing page.
	let currency: 'NGN' | 'USD' = 'NGN';

	let freePlan = {
		name: 'Rondwell',
		features: [],
		limits: { emails: 250, aiPrompts: 10, activePaidEvents: 10, maxParticipantsPerEvent: 50, maxVendorsPerEvent: 10, seatingLayoutEvents: 5 },
		commissionStructure: { ticketFees: { NGN: 0.04, USD: 0.04 }, vendorBookingFee: 0.04, exhibitorBookingFee: 0.04, withdrawalFee: 0.03, usdSettlementFee: 0.01 }
	};

	let plusPlan = {
		name: 'Rondwell Plus',
		pricing: { monthly: 1200000, yearly: 12000000, currency: 'NGN' },
		features: [],
		limits: { emails: 10000, aiPrompts: 50, activePaidEvents: 999999, maxParticipantsPerEvent: 999999, maxVendorsPerEvent: -1, seatingLayoutEvents: -1 },
		commissionStructure: { ticketFees: { NGN: 0.01, USD: 0.01 }, vendorBookingFee: 0.01, exhibitorBookingFee: 0.01, withdrawalFee: 0.03, usdSettlementFee: 0 }
	};

	// Set when the live plans could not be fetched: the built-in figures below
	// stay on screen, but are flagged as possibly out of date.
	let plansError = false;

	onMount(loadPlans);

	async function loadPlans() {
		plansError = false;
		try {
			const BASE_URL = import.meta.env.VITE_API_URL;
			const res = await fetch(`${BASE_URL}/api/v1/payment/subscription/plans`);
			if (!res.ok) throw new Error(`Plans request failed (${res.status})`);
			const data = await res.json();
			const plans = data.data ?? [];
			for (const p of plans) {
				if (p.planId === 'FREE') freePlan = Object.assign(freePlan, p);
				if (p.planId === 'PLUS') plusPlan = Object.assign(plusPlan, p);
			}
		} catch (e) {
			plansError = true;
			reportNonFatal('pricing:plans', e);
		}
		plansLoaded = true;
	}

	$: freeNGN = Math.round(freePlan.commissionStructure.ticketFees.NGN * 100);
	$: freeUSD = Math.round(freePlan.commissionStructure.ticketFees.USD * 100);
	$: plusNGN = Math.round(plusPlan.commissionStructure.ticketFees.NGN * 100);
	$: plusUSD = Math.round(plusPlan.commissionStructure.ticketFees.USD * 100);
	$: freeVendor = Math.round(freePlan.commissionStructure.vendorBookingFee * 100);
	$: plusVendor = Math.round(plusPlan.commissionStructure.vendorBookingFee * 100);
	$: freeExhibitor = Math.round(((freePlan.commissionStructure as any).exhibitorBookingFee ?? freePlan.commissionStructure.vendorBookingFee) * 100);
	$: plusExhibitor = Math.round(((plusPlan.commissionStructure as any).exhibitorBookingFee ?? plusPlan.commissionStructure.vendorBookingFee) * 100);
	$: freeWithdrawal = Math.round(freePlan.commissionStructure.withdrawalFee * 100);
	$: plusWithdrawal = Math.round(plusPlan.commissionStructure.withdrawalFee * 100);

	$: plusMonthlyUSD = '$8';
	$: plusAnnualUSD = '$80';

	// FE-P2-05: pull NGN / USD prices from the backend's `pricing.byCurrency`
	// envelope when present. Falls back to the legacy single `pricing` shape.
	$: plusByCurrency = (plusPlan as any).pricing?.byCurrency ?? null;
	$: plusMonthlyKoboNGN =
		plusByCurrency?.NGN?.monthly ?? (plusPlan as any).pricing?.monthly ?? 1_200_000;
	$: plusYearlyKoboNGN =
		plusByCurrency?.NGN?.yearly ?? (plusPlan as any).pricing?.yearly ?? 12_000_000;
	$: plusMonthlyKoboUSD = plusByCurrency?.USD?.monthly ?? 800; // $8 default fallback
	$: plusYearlyKoboUSD = plusByCurrency?.USD?.yearly ?? 8_000; // $80 default fallback

	function fmtMoneyMajor(kobo: number, ccy: 'NGN' | 'USD'): string {
		const major = (kobo ?? 0) / 100;
		const sym = ccy === 'NGN' ? '₦' : '$';
		return `${sym}${major.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
	}

	$: plusDisplayPrice = isAnnual
		? fmtMoneyMajor(currency === 'NGN' ? Math.round(plusYearlyKoboNGN / 12) : Math.round(plusYearlyKoboUSD / 12), currency)
		: fmtMoneyMajor(currency === 'NGN' ? plusMonthlyKoboNGN : plusMonthlyKoboUSD, currency);

	$: freeFeatures = [
		{ text: 'Unlimited free event creation' },
		{ text: 'AI Event Creation:', bold: `${freePlan.limits.aiPrompts} prompts/month` },
		{ text: 'Multi-currency ticketing: USD, NGN, EUR' },
		{ text: 'Unlimited Event collections' },
		{ text: '3D seating & capacity', bold: `(${freePlan.limits.seatingLayoutEvents} events / month)` },
		{ text: 'Community & real-time chat' },
		{ text: 'Attendees', bold: `up to ${freePlan.limits.maxParticipantsPerEvent} per event` },
		{ text: 'Vendor / Speaker / Exhibitor management', bold: `(max ${(freePlan.limits as any).maxVendorsPerEvent ?? 10} per event)`, separator: true },
		{ text: 'Wallets (NGN & USD)' },
		{ text: 'Unlimited forms & tickets', highlight: true, separator: true },
		{ text: 'Basic analytics' },
		{ text: 'Max', bold: `${freePlan.limits.activePaidEvents} active paid events` },
		{ text: 'Emails:', bold: `${freePlan.limits.emails.toLocaleString()}/month` },
		{ text: `Paid Events: NGN:`, bold: `${freeNGN}% + gateway,`, text2: ' USD/FX:', bold2: `${freeUSD}% + FX` },
		{ text: 'Vendor bookings:', bold: `${freeVendor}%` },
		{ text: 'Exhibitor booth payments:', bold: `${freeExhibitor}%` },
		{ text: 'FX conversion:', bold: '1–2%' },
		{ text: 'USD wallet settlement:', bold: `${Math.round((freePlan.commissionStructure.usdSettlementFee ?? 0.01) * 100)}%` },
		{ text: 'OTC withdrawal:', bold: `${freeWithdrawal}% (capped at ₦500)` }
	];

	$: plusFeatures = [
		{ text: 'Everything in Free, plus:', isBold: true },
		{ text: `AI Event Creation:`, bold: `${plusPlan.limits.aiPrompts} prompts/month` },
		{ text: 'Unlimited active paid events' },
		{ text: 'Unlimited attendees per event' },
		{ text: 'Unlimited 3D seating capacity/layout' },
		{ text: 'Unlimited vendors / speakers / exhibitors (participants)' },
		{ text: 'Advanced marketing tools' },
		{ text: 'Advanced budgeting & finance tools' },
		{ text: 'Advanced analytics & exports' },
		{ text: 'API + Webhooks', separator: true },
		{ text: 'Custom embeds' },
		{ text: 'Web & Mobile SDK (white-label lite)', highlight: true, separator: true },
		{ text: 'Priority support' },
		{ text: 'Emails:', bold: `Up to ${plusPlan.limits.emails.toLocaleString()}/month` },
		{ text: 'Higher revenue thresholds' },
		{ text: `Paid Events: NGN:`, bold: `${plusNGN}% + gateway,`, text2: ' USD/FX:', bold2: `${plusUSD}% + FX` },
		{ text: 'Vendor bookings:', bold: `${plusVendor}%` },
		{ text: 'Exhibitor booth payments:', bold: `${plusExhibitor}%` },
		{ text: 'FX conversion:', bold: '1%' },
		{ text: 'OTC withdrawal:', bold: `${plusWithdrawal}%` },
		{ text: 'USD wallet settlement:', bold: plusPlan.commissionStructure.usdSettlementFee === 0 ? 'No fee' : `${Math.round(plusPlan.commissionStructure.usdSettlementFee * 100)}%` }
	];

	const addOns = [
		{ guests: 10_000, price: 'Included' },
		{ guests: 25_000, price: '$26' },
		{ guests: 50_000, price: '$66' },
		{ guests: 75_000, price: '$111' },
		{ guests: 100_000, price: '$151' },
		{ guests: 150_000, price: '$191' }
	];

	/**
	 * Auth-aware CTA handler. If logged in, go to /subscription.
	 * If not, store the intended destination and redirect to /auth.
	 */
	function handleGetStarted() {
		if ($isAuthenticated) {
			goto('/overview');
		} else {
			if (browser) localStorage.setItem('post_auth_redirect', '/overview');
			goto('/auth');
		}
	}

	function handleGetPlus() {
		if ($isAuthenticated) {
			goto('/subscription');
		} else {
			if (browser) localStorage.setItem('post_auth_redirect', '/subscription');
			goto('/auth');
		}
	}
</script>

<svelte:head>
	<title>Pricing | Rondwell</title>
	<meta name="description" content="Explore Rondwell pricing plans. From free to enterprise, find the right plan for your event management needs." />
	<meta property="og:title" content="Pricing | Rondwell" />
	<meta property="og:description" content="Explore Rondwell pricing plans. From free to enterprise, find the right plan for your event management needs." />
	<meta property="og:url" content="https://rondwell.com/pricing" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Rondwell" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Pricing | Rondwell" />
	<meta name="twitter:description" content="Explore Rondwell pricing plans. From free to enterprise, find the right plan for your event management needs." />
	<meta name="twitter:site" content="@rondwellhq" />
	<link rel="canonical" href="https://rondwell.com/pricing" />
</svelte:head>

<section>
	<Header />
	<main class="bg-color px-6 py-8">
		<div class="mx-auto max-w-4xl py-10">
			<div class="mb-12 flex flex-col items-center gap-6 text-center">
				<img src="/logo.svg" alt="" class="h-8" />
				<h1 class="mb-4 text-5xl font-semibold">Pricing</h1>
				<p class="mx-auto max-w-xl text-lg font-semibold text-[#7A7B7D]">
					Use Rondwell for free with unlimited events and guests. Upgrade for more invites, 0% platform fee, and more.
				</p>
				<div class="mx-auto flex w-fit justify-center gap-2 rounded-full border-2 border-[#C0C1C1] p-1">
					<button type="button" class={`rounded-full px-4 py-2 transition ${!isAnnual ? 'bg-white text-black shadow-sm' : 'text-gray-600'}`} on:click={() => (isAnnual = false)}>Monthly</button>
					<button type="button" class={`rounded-full px-4 py-2 transition ${isAnnual ? 'bg-white text-black shadow-sm' : 'text-gray-600'}`} on:click={() => (isAnnual = true)}>Annual</button>
				</div>
				<!-- FE-P2-05: currency toggle (NGN / USD). Server picks the gateway from the chosen currency. -->
				<div class="mx-auto flex w-fit justify-center gap-1 rounded-full bg-[#F0EFF1] p-1 text-xs">
					<button type="button" class={`rounded-full px-3 py-1 transition ${currency === 'NGN' ? 'bg-white text-black shadow-sm' : 'text-gray-500'}`} on:click={() => (currency = 'NGN')}>NGN</button>
					<button type="button" class={`rounded-full px-3 py-1 transition ${currency === 'USD' ? 'bg-white text-black shadow-sm' : 'text-gray-500'}`} on:click={() => (currency = 'USD')}>USD</button>
				</div>
			</div>

			<div class="mb-8 grid grid-cols-1 gap-8 md:grid-cols-2">
				<!-- Free Plan -->
				<div class="rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
					<div class="mb-3">
						<h3 class="mb-2 text-sm font-bold">Rondwell</h3>
						<div class="mb-2 flex items-center gap-2">
							<span class="text-3xl font-bold">Free</span>
							<span class="rounded-md bg-[#FDE0EE] px-2 py-1 text-xs text-[#F31A7C]">Go nuts</span>
						</div>
						<span class="text-gray-500">Free forever</span>
					</div>
					<button type="button" on:click={handleGetStarted} class="block w-full rounded-md bg-gray-800 py-2 text-center text-white transition hover:bg-gray-700">Get Started</button>
					<p class="mt-3 text-sm text-gray-300">Use Rondwell for free with:</p>
					<ul class="mt-2 space-y-3">
						{#each freeFeatures as feature}
							<li class="flex items-center gap-2 text-sm {feature.separator ? 'border-b border-gray-300 pb-3' : ''} {feature.highlight ? 'text-[#F31A7C]' : ''}">
								<img src="/tick.png" alt="" class="h-4 w-4 flex-shrink-0 rounded-full" />
								<span>
									{feature.text}
									{#if feature.bold}<strong class="font-semibold">{feature.bold}</strong>{/if}
									{#if feature.text2}{feature.text2}{/if}
									{#if feature.bold2}<strong class="font-semibold">{feature.bold2}</strong>{/if}
								</span>
							</li>
						{/each}
					</ul>
				</div>

				<!-- Plus Plan -->
				<div class="relative rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
					{#if isAnnual}
						<div class="absolute top-4 right-4 rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">Save 17%</div>
					{/if}
					<div class="mb-3">
						<h3 class="mb-2 text-sm font-bold text-[#F31A7C]">Rondwell Plus</h3>
						<div class="mb-2 flex items-center gap-2">
							<span class="text-2xl font-bold">{plusDisplayPrice}</span>
							{#if isAnnual}<span class="rounded-md bg-[#FDE0EE] px-2 py-1 text-xs text-[#F31A7C]">Save 17%</span>{/if}
						</div>
						<span class="text-gray-500">
							Per month{isAnnual ? ', billed annually' : ''} · {currency}
						</span>
						{#if plansError}
							<InlineRetry
								class="mt-2"
								compact
								message="Live prices didn't load, so these figures may be out of date."
								onRetry={loadPlans}
							/>
						{/if}
					</div>
					<button type="button" on:click={handleGetPlus} class="block w-full rounded-md bg-pink-600 py-2 text-center text-white transition hover:bg-pink-700">Get Rondwell Plus</button>
					<p class="mt-3 text-sm text-gray-300">{isAnnual ? 'Per month, billed annually' : 'Billed monthly'}</p>
					<ul class="mt-6 space-y-3">
						{#each plusFeatures as feature}
							<li class="flex items-center gap-2 text-sm {feature.separator ? 'border-b border-gray-300 pb-3' : ''} {feature.highlight ? 'text-[#F31A7C]' : ''}">
								<img src="/tick.png" alt="" class="h-4 w-4 flex-shrink-0 rounded-full" />
								<span class="{feature.isBold ? 'font-semibold' : ''}">
									{feature.text}
									{#if feature.bold && typeof feature.bold === 'string'}<strong class="font-semibold">{feature.bold}</strong>{/if}
									{#if feature.text2}{feature.text2}{/if}
									{#if feature.bold2}<strong class="font-semibold">{feature.bold2}</strong>{/if}
								</span>
							</li>
						{/each}
					</ul>
				</div>
			</div>

			<div class="text-sm text-[#B9BABA]">
				<p>Stripe, Flutterwave and Paystack, our payment processor, charges a credit card fee (typically 2% - 5% plus caps). The platform fee is on top of the gateway fee. Rondwell Plus can be paid in NGN or USD — the naira price is set at parity with the dollar price.</p>
			</div>

			<!-- Add-Ons -->
			<div class="my-8 rounded-xl border border-gray-100 bg-white p-2 shadow-sm">
				<div class="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
					<div class="relative h-full p-6">
						<div class="flex items-start">
							<img src="/ads-on.png" alt="" class="mr-3 mt-3 h-8 w-8 opacity-40" />
							<div>
								<h3 class="text-lg font-semibold text-[#131517]">Add-Ons</h3>
								<span class="text-sm text-[#B0B1B1]">Rondwell Plus comes with 10,000 emails and newsletter sends per week. Need even more? We've got you covered.</span>
							</div>
						</div>
						<p class="bottom-0 mt-2 max-w-max text-center text-sm text-gray-500 md:absolute">You can always send unlimited marketing to event attendees.</p>
					</div>
					<div class="min-w-0 bg-[#F6F6F6] p-3">
						<div class="table-scroll">
						<table class="w-full min-w-[260px] text-left text-sm text-gray-400">
							<thead><tr><th class="pb-2 font-semibold">Weekly Send</th><th class="pb-2 text-right font-semibold">Price</th></tr></thead>
							<tbody>
								{#each addOns as addOn}
									<tr class="border-t border-gray-100 text-sm text-black">
										<td class="py-2">{addOn.guests.toLocaleString()}</td>
										<td class="py-2 text-right font-semibold">{addOn.price === 'Included' ? addOn.price : `${addOn.price}/mo`}</td>
									</tr>
								{/each}
							</tbody>
						</table>
						</div>
						<p class="mt-4 flex w-full justify-end text-xs text-gray-400 italic">Billed annually (save up to 18%)</p>
					</div>
				</div>
			</div>

			<!-- Enterprise -->
			<div>
				<div class="flex flex-col items-center justify-between gap-3 rounded-xl bg-[#FFFFFF] px-6 py-3 md:flex-row">
					<div class="flex flex-1 items-center gap-2">
						<img src="/diamond.png" alt="" />
						<span class="flex flex-col">
							<h3 class="text-lg font-semibold">Enterprise</h3>
							<p class="text-sm text-[#B0B1B1]">Need something else? Get in touch to request an enterprise plan.</p>
						</span>
					</div>
					<div class="flex w-full justify-end md:w-fit md:justify-start">
						<a class="flex cursor-pointer items-center gap-1 rounded-md bg-black px-4 md:px-6 py-2 text-white transition hover:bg-gray-800" href="/contact">
							<img src="/direct-normal.png" alt="" class="h-5 w-5" /> Contact Us
						</a>
					</div>
				</div>
				<p class="mt-2 text-xs text-[#949999]">Dedicated infrastructure - SLA & uptime guarantees - Advanced AI workflows - Blockchain ticketing & verification - Multi-org & role management - Admin dashboards - Custom integrations - Dedicated account manager - Onsite QR hardware (rental) - AR / VR & immersive integrations</p>
			</div>
		</div>
	</main>
</section>

<style>
	.bg-color {
		background: linear-gradient(180deg, #f5efec 0%, #f4edea 17%, #f4f5f6 43%);
	}
</style>
