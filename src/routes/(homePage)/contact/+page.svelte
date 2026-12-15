<!-- src/routes/(homePage)/contact/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		captureUtm,
		submitDemoRequest,
		type DemoRequestUtm
	} from '$lib/services/demoRequest.services';
	import { getSessionId, trackCta } from '$lib/services/track.services';
	import { toast } from '$lib/stores/toast.store';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';

	const OG_IMAGE =
		'https://res.cloudinary.com/dksfuytfd/image/upload/v1747893120/Rodwell_uedn7l.png';

	let formData = {
		name: '',
		email: '',
		company: '',
		message: ''
	};

	/** Honeypot — hidden from humans, filled by bots. */
	let website = '';

	let agreeToPolicy = false;
	let createAccount = true;
	let isSubmitting = false;
	/** @type {string | null} */
	let submitStatus: string | null = null;
	let emailError = '';
	let submitError = '';
	let reference = '';

	let utm: DemoRequestUtm = {};
	let referrer = '';

	const validateEmail = (email: string) => {
		const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
		return emailRegex.test(email);
	};

	const handleEmailBlur = () => {
		if (formData.email && !validateEmail(formData.email)) {
			emailError = 'Please enter a valid email address.';
		} else {
			emailError = '';
		}
	};

	onMount(() => {
		// (homePage)/+layout.svelte already records the PAGE_VIEW for this route.
		const captured = captureUtm($page.url);
		utm = captured.utm;
		referrer = captured.referrer;
	});

	const handleSubmit = async (e: Event) => {
		e.preventDefault();
		submitError = '';
		// Clear the previous outcome BEFORE the validation guards below, not
		// after. Otherwise a rejected re-submit left the old green "sent
		// successfully" banner on screen next to the new validation error.
		submitStatus = null;

		if (!validateEmail(formData.email)) {
			emailError = 'Please enter a valid email address.';
			return;
		}

		if (!formData.message.trim()) {
			submitError = 'Please include a message so we know how to help.';
			return;
		}

		if (!agreeToPolicy) {
			submitError = 'Please accept the privacy policy to continue.';
			return;
		}

		isSubmitting = true;
		submitStatus = null;

		try {
			const result = await submitDemoRequest({
				requestType: 'CONTACT',
				source: 'CONTACT_PAGE',
				name: formData.name.trim(),
				email: formData.email.trim(),
				company: formData.company.trim(),
				message: formData.message.trim(),
				wantsAccount: createAccount,
				pagePath: $page.url.pathname,
				utm,
				referrer,
				sessionId: getSessionId(),
				website
			});

			reference = result.reference;

			formData = {
				name: '',
				email: '',
				company: '',
				message: ''
			};
			agreeToPolicy = false;
			createAccount = true;
			submitStatus = 'success';
			toast.success("Thanks — we've received your message.");
		} catch (error: any) {
			// Real failures now surface. Previously this page faked a 1.5s delay
			// and always showed success, so every message was silently discarded.
			submitStatus = 'error';
			submitError = cleanErrorMessage(error?.message || 'Something went wrong. Please try again.');
			toast.error(submitError);
		} finally {
			isSubmitting = false;
		}
	};
</script>

<svelte:head>
	<title>Contact Us | Rondwell</title>
	<meta name="description" content="Get in touch with the Rondwell team. We're here to help with your event management needs." />
	<meta property="og:title" content="Contact Us | Rondwell" />
	<meta property="og:description" content="Get in touch with the Rondwell team. We're here to help with your event management needs." />
	<meta property="og:url" content="https://rondwell.com/contact" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Rondwell" />
	<meta property="og:image" content={OG_IMAGE} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Contact Us | Rondwell" />
	<meta name="twitter:description" content="Get in touch with the Rondwell team. We're here to help with your event management needs." />
	<meta name="twitter:image" content={OG_IMAGE} />
	<meta name="twitter:site" content="@rondwellhq" />
	<link rel="canonical" href="https://rondwell.com/contact" />
</svelte:head>

	<main class="bg-color px-6 py-8">
	<div class="mx-auto max-w-lg">
		<!-- Logo and Title -->
		<div class="mb-12 flex flex-col items-center gap-6 text-center">
			<img src="/logo.svg" alt="Rondwell" class="h-8" />
			<h1 class="text-4xl font-semibold leading-tight tracking-wide text-[#192226] sm:text-5xl">Get in touch with us</h1>
		</div>

		<!-- Demo cross-link -->
		<a
			href="/request-demo"
			on:click={() => trackCta('request_demo_click', $page.url.pathname)}
			class="mb-6 flex items-center justify-between gap-3 rounded-xl border border-black/8 bg-white px-4 py-3 no-underline transition hover:border-[#513BE2]/30 hover:shadow-sm"
		>
			<span class="flex flex-col">
				<span class="text-sm font-semibold text-[#192226]">Want a guided walkthrough?</span>
				<span class="text-xs text-[#696B6D]">Request a demo and we'll tailor it to your events.</span>
			</span>
			<span
				class="inline-flex shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] px-3 py-1.5 text-xs font-semibold text-white"
			>
				Request a demo
			</span>
		</a>

		<!-- Contact Form -->
		<div class="p-0 sm:p-4">
			<h2 class="mb-4 sm:mb-6 text-lg sm:text-xl font-bold text-[#192226]">
			Fill Contact form
			</h2>

			<form on:submit={handleSubmit} class="space-y-5" novalidate>
				<!-- Honeypot: off-screen, not focusable, hidden from assistive tech -->
				<div class="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
					<label for="website">Website</label>
					<input
						type="text"
						id="website"
						name="website"
						bind:value={website}
						tabindex="-1"
						autocomplete="off"
					/>
				</div>

				<!-- Name -->
				<div>
					<label for="name" class="mb-2 block text-sm font-normal text-[#192226]">
						Name <span class="text-[#696B6D]">*</span>
					</label>
					<input
						type="text"
						id="name"
						bind:value={formData.name}
						required
						placeholder="John Mebosn"
						class="w-full rounded-lg border-0 bg-[#EFEFEF] px-4 py-2.5 sm:py-3 text-base md:text-sm text-[#192226] placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-200"
					/>
				</div>

				<!-- Email -->
				<div>
					<label for="email" class="mb-2 block text-sm font-normal text-[#192226]">
						Email <span class="text-[#696B6D]">*</span>
					</label>
					<input
						type="email"
						id="email"
						bind:value={formData.email}
						on:blur={handleEmailBlur}
						required
						placeholder="johnebosn@gmail.com"
						aria-invalid={emailError ? 'true' : 'false'}
						aria-describedby={emailError ? 'contact-email-error' : undefined}
						class="w-full rounded-lg border-0 bg-[#EFEFEF] px-4 py-3 text-base md:text-sm text-[#192226] placeholder-gray-500 transition focus:outline-none focus:ring-2 focus:ring-gray-200"
					/>
					{#if emailError}
						<p id="contact-email-error" class="mt-2 text-sm font-medium text-[#F31A7C]">{emailError}</p>
					{/if}
				</div>

				<!-- Company -->
				<div>
					<label for="company" class="mb-2 block text-sm font-normal text-[#192226]">
						What is the name of your company?
					</label>
					<input
						type="text"
						id="company"
						bind:value={formData.company}
						placeholder="Rondwell Inc."
						class="w-full rounded-lg border-0 bg-[#EFEFEF] px-4 py-3 text-base md:text-sm text-[#192226] placeholder-gray-500 transition focus:outline-none focus:ring-2 focus:ring-gray-200"
					/>
				</div>

				<!-- Message -->
				<div>
					<label for="message" class="mb-2 block text-sm font-normal text-[#192226]">
						Message <span class="text-[#696B6D]">*</span>
					</label>
					<textarea
						id="message"
						bind:value={formData.message}
						rows="4"
						required
						placeholder="Share a message with our team..."
						class="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-base md:text-sm text-[#192226] placeholder-gray-400 transition focus:outline-none focus:ring-2 focus:ring-gray-200"
					></textarea>
				</div>

				<!-- Checkboxes -->
				<div class="space-y-3 pt-2">
					<label class="flex items-start gap-3 text-sm leading-relaxed">
						<input
							type="checkbox"
							bind:checked={agreeToPolicy}
							class="mt-0.5 h-4 w-4 rounded border-gray-300 text-[#131517] accent-[#131517] focus:ring-[#131517]"
						/>
						<span class="text-sm text-[#192226]">
							I agree to <a href="/privacy" class="font-semibold text-[#192226] underline hover:text-[#131517]"
								>Rondwell's privacy policy</a
							>
						</span>
					</label>

					<label class="flex cursor-pointer items-start gap-3">
						<input
							type="checkbox"
							bind:checked={createAccount}
							class="mt-0.5 h-4 w-4 rounded border-gray-300 text-[#131517] accent-[#131517] focus:ring-[#131517]"
						/>
						<span class="text-sm text-[#192226]">
							Create a free Rondwell account for me
							<span class="mt-0.5 block text-xs text-[#696B6D]">We'll email you a setup link.</span>
						</span>
					</label>
				</div>

				<!-- Submit Button -->
				<button
				type="submit"
				disabled={isSubmitting || !agreeToPolicy}
				class="mt-6 min-h-[44px] w-full rounded-lg bg-[#3D3D3D] px-6 py-3 sm:py-3.5 font-semibold text-white transition hover:bg-[#2D2D2D] disabled:cursor-not-allowed disabled:opacity-50"
				>

					{isSubmitting ? 'Submitting...' : 'Submit'}
				</button>

				<!-- Success/Error Messages -->
				{#if submitStatus === 'success'}
					<div
						class="flex w-full items-center gap-2 rounded-lg bg-green-50 px-4 py-3 text-green-800"
						role="status"
					>
						<img src="/tick.png" alt="" class="h-5 w-5" />
						<span class="text-sm font-medium">
							Thank you! Your message has been sent successfully.{reference
								? ` Reference: ${reference}`
								: ''}
						</span>
					</div>
				{/if}

				{#if submitStatus === 'error' || submitError}
					<div
						class="flex w-full items-start gap-2 rounded-lg bg-red-50 px-4 py-3 text-red-800"
						role="alert"
					>
						<span class="text-sm font-medium"
							>{submitError || 'Oops! Something went wrong. Please try again.'}</span
						>
					</div>
				{/if}
			</form>
		</div>
	</div>
</main>


<style>
	/* .bg-color {
		background: linear-gradient(180deg, #f5efec 0%, #f4edea 17%, #f4f5f6 43%);
	} */
</style>
