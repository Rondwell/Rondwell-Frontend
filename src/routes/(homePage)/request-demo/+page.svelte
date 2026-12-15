<!-- src/routes/(homePage)/request-demo/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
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

	const teamSizeOptions: SelectOption[] = [
		{ value: '1-10', label: '1–10 people' },
		{ value: '11-50', label: '11–50 people' },
		{ value: '51-200', label: '51–200 people' },
		{ value: '201-1000', label: '201–1000 people' },
		{ value: '1000+', label: '1000+ people' }
	];

	const eventTypeOptions: SelectOption[] = [
		{ value: 'CONFERENCE', label: 'Conference' },
		{ value: 'CONCERT', label: 'Concert / Show' },
		{ value: 'FESTIVAL', label: 'Festival' },
		{ value: 'CORPORATE', label: 'Corporate / Internal' },
		{ value: 'WEDDING', label: 'Wedding / Private' },
		{ value: 'COMMUNITY', label: 'Community / Meetup' },
		{ value: 'EXHIBITION', label: 'Exhibition / Trade show' },
		{ value: 'TRAINING', label: 'Training / Workshop' },
		{ value: 'OTHER', label: 'Something else' }
	];

	let formData = {
		name: '',
		email: '',
		company: '',
		phone: '',
		jobRole: '',
		teamSize: '',
		eventType: '',
		estimatedAttendees: '',
		preferredDate: '',
		message: ''
	};

	/** Honeypot — hidden from humans, irresistible to bots. */
	let website = '';

	let agreeToPolicy = false;
	let isSubmitting = false;
	let submitError = '';
	let reference = '';
	let submitted = false;

	let errors: Record<string, string> = {};

	let utm: DemoRequestUtm = {};
	let referrer = '';
	let timezone = '';
	/** Today in the visitor's local timezone — stops them picking a past date. */
	let minDate = '';

	const validateEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

	function validateField(field: string) {
		if (field === 'name') {
			errors.name = formData.name.trim().length < 2 ? 'Please tell us your name.' : '';
		}
		if (field === 'email') {
			if (!formData.email.trim()) errors.email = 'Please enter your work email.';
			else if (!validateEmail(formData.email)) errors.email = 'Please enter a valid email address.';
			else errors.email = '';
		}
		errors = { ...errors };
	}

	function validateAll(): boolean {
		validateField('name');
		validateField('email');
		return !errors.name && !errors.email && agreeToPolicy;
	}

	onMount(() => {
		// No trackPageView here — (homePage)/+layout.svelte already records a
		// PAGE_VIEW for every marketing route. Calling it again doubled this
		// page's view count and skewed the demo-page conversion rate.
		const captured = captureUtm($page.url);
		utm = captured.utm;
		referrer = captured.referrer;

		try {
			timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
		} catch {
			timezone = '';
		}

		// Built from local date parts, not toISOString() — the latter converts to
		// UTC and would offer "yesterday" to anyone east of UTC.
		const now = new Date();
		const pad = (n: number) => String(n).padStart(2, '0');
		minDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	});

	async function handleSubmit(e: Event) {
		e.preventDefault();
		submitError = '';

		if (!validateAll()) {
			if (!agreeToPolicy) submitError = 'Please accept the privacy policy to continue.';
			return;
		}

		isSubmitting = true;
		const path = $page.url.pathname;

		try {
			trackCta('request_demo_submit', path);

			const result = await submitDemoRequest({
				requestType: 'DEMO',
				source: 'REQUEST_DEMO_PAGE',
				name: formData.name.trim(),
				email: formData.email.trim(),
				company: formData.company.trim(),
				phone: formData.phone.trim(),
				jobRole: formData.jobRole.trim(),
				teamSize: formData.teamSize,
				eventType: formData.eventType,
				estimatedAttendees: formData.estimatedAttendees,
				preferredDate: formData.preferredDate,
				timezone,
				message: formData.message.trim(),
				pagePath: path,
				utm,
				referrer,
				sessionId: getSessionId(),
				website
			});

			reference = result.reference;
			submitted = true;
			toast.success("Thanks! Your demo request is in — we'll be in touch shortly.");
		} catch (err: any) {
			// Never a fake success: the inline panel and the toast both reflect
			// what actually happened on the wire.
			submitError = cleanErrorMessage(err?.message || 'Could not submit your request.');
			toast.error(submitError);
		} finally {
			isSubmitting = false;
		}
	}
</script>

<svelte:head>
	<title>Request a Demo | Rondwell</title>
	<meta
		name="description"
		content="See Rondwell with your own events in mind. Book a guided walkthrough of ticketing, spatial seating, exhibitor management, payouts and analytics."
	/>
	<meta property="og:title" content="Request a Demo | Rondwell" />
	<meta
		property="og:description"
		content="See Rondwell with your own events in mind. Book a guided walkthrough of ticketing, spatial seating, exhibitor management, payouts and analytics."
	/>
	<meta property="og:url" content="https://rondwell.com/request-demo" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Rondwell" />
	<meta property="og:image" content={OG_IMAGE} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Request a Demo | Rondwell" />
	<meta
		name="twitter:description"
		content="See Rondwell with your own events in mind. Book a guided walkthrough."
	/>
	<meta name="twitter:image" content={OG_IMAGE} />
	<meta name="twitter:site" content="@rondwellhq" />
	<link rel="canonical" href="https://rondwell.com/request-demo" />
</svelte:head>

<main class="bg-[#FAF9FC] px-4 py-10 sm:px-6 sm:py-14">
	<div class="mx-auto w-full max-w-6xl">
		<!-- Hero -->
		<div class="mb-10 flex flex-col items-center gap-4 text-center">
			<span
				class="inline-flex items-center gap-1.5 rounded-full border border-black/8 bg-white px-3 py-1 text-[11px] font-semibold tracking-[0.12em] text-[#7A7787] uppercase"
			>
				<Icon icon="solar:play-circle-bold-duotone" class="h-3.5 w-3.5 text-[#DB3E6C]" />
				<span>Guided walkthrough</span>
			</span>
			<h1
				class="max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-[#17161E] sm:text-4xl lg:text-5xl"
			>
				See Rondwell with <span
					class="bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] bg-clip-text text-transparent"
					>your own events</span
				> in mind
			</h1>
			<p class="max-w-2xl text-sm leading-relaxed text-[#5F5C6D] sm:text-base">
				Tell us a little about what you run. We'll walk you through the parts that matter — ticketing,
				spatial seating, exhibitors, payouts, analytics — and answer anything else live.
			</p>
		</div>

		<div class="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
			<!-- Form -->
			<div class="lg:col-span-7">
				<div
					class="rounded-[24px] border border-black/8 bg-white p-5 shadow-[0_18px_50px_-24px_rgba(20,19,26,0.25)] sm:p-7"
				>
					{#if submitted}
						<div class="flex flex-col items-center gap-4 py-10 text-center">
							<span
								class="inline-flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"
							>
								<Icon icon="solar:check-circle-bold-duotone" class="h-8 w-8" />
							</span>
							<h2 class="text-xl font-bold text-[#17161E] sm:text-2xl">Your request is in</h2>
							<p class="max-w-md text-sm leading-relaxed text-[#5F5C6D]">
								Thanks — someone from our team will reach out within one business day. We've emailed
								you a confirmation.
							</p>
							{#if reference}
								<div
									class="rounded-xl border border-black/8 bg-[#FAF9FC] px-4 py-3 text-sm text-[#3D3A49]"
								>
									Your reference: <strong class="font-semibold text-[#17161E]">{reference}</strong>
								</div>
							{/if}
							<div class="mt-2 flex flex-col gap-2.5 sm:flex-row">
								<a
									href="/help-center"
									class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#17161E] px-5 py-2.5 text-sm font-semibold text-white no-underline transition hover:bg-[#2D2D2D]"
								>
									Browse Help Center
								</a>
								<a
									href="/"
									class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-2.5 text-sm font-semibold text-[#3D3A49] no-underline transition hover:bg-[#FAF9FC]"
								>
									Back to home
								</a>
							</div>
						</div>
					{:else}
						<h2 class="mb-5 text-lg font-bold text-[#17161E] sm:text-xl">Request your demo</h2>

						<form on:submit={handleSubmit} class="space-y-5" novalidate>
							<!-- Honeypot: off-screen, not focusable, hidden from assistive tech -->
							<div
								class="absolute -left-[9999px] h-0 w-0 overflow-hidden"
								aria-hidden="true"
							>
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

							<div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
								<div>
									<label for="name" class="mb-2 block text-sm font-medium text-[#17161E]">
										Name <span class="text-[#DB3E6C]">*</span>
									</label>
									<input
										type="text"
										id="name"
										bind:value={formData.name}
										on:blur={() => validateField('name')}
										required
										placeholder="Ada Okafor"
										aria-invalid={errors.name ? 'true' : 'false'}
										aria-describedby={errors.name ? 'name-error' : undefined}
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
									{#if errors.name}
										<p id="name-error" class="mt-2 text-sm font-medium text-[#DB3E6C]">
											{errors.name}
										</p>
									{/if}
								</div>

								<div>
									<label for="email" class="mb-2 block text-sm font-medium text-[#17161E]">
										Work email <span class="text-[#DB3E6C]">*</span>
									</label>
									<input
										type="email"
										id="email"
										bind:value={formData.email}
										on:blur={() => validateField('email')}
										required
										placeholder="ada@company.com"
										aria-invalid={errors.email ? 'true' : 'false'}
										aria-describedby={errors.email ? 'email-error' : undefined}
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
									{#if errors.email}
										<p id="email-error" class="mt-2 text-sm font-medium text-[#DB3E6C]">
											{errors.email}
										</p>
									{/if}
								</div>

								<div>
									<label for="company" class="mb-2 block text-sm font-medium text-[#17161E]">
										Company
									</label>
									<input
										type="text"
										id="company"
										bind:value={formData.company}
										placeholder="Rondwell Inc."
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
								</div>

								<div>
									<label for="phone" class="mb-2 block text-sm font-medium text-[#17161E]">
										Phone
									</label>
									<input
										type="tel"
										id="phone"
										bind:value={formData.phone}
										placeholder="+234 916 590 4428"
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
								</div>

								<div>
									<label for="jobRole" class="mb-2 block text-sm font-medium text-[#17161E]">
										Your role
									</label>
									<input
										type="text"
										id="jobRole"
										bind:value={formData.jobRole}
										placeholder="Head of Events"
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
								</div>

								<div>
									<span id="teamSize-label" class="mb-2 block text-sm font-medium text-[#17161E]">
										Team size
									</span>
									<CustomSelect
										id="teamSize"
										bind:value={formData.teamSize}
										options={teamSizeOptions}
										placeholder="Select team size"
										ariaLabel="Team size"
										triggerClass="w-full"
									/>
								</div>

								<div>
									<span id="eventType-label" class="mb-2 block text-sm font-medium text-[#17161E]">
										What do you run?
									</span>
									<CustomSelect
										id="eventType"
										bind:value={formData.eventType}
										options={eventTypeOptions}
										placeholder="Select event type"
										ariaLabel="Event type"
										triggerClass="w-full"
									/>
								</div>

								<div>
									<label
										for="estimatedAttendees"
										class="mb-2 block text-sm font-medium text-[#17161E]"
									>
										Typical attendance
									</label>
									<input
										type="number"
										id="estimatedAttendees"
										bind:value={formData.estimatedAttendees}
										min="0"
										placeholder="500"
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
								</div>

								<div class="sm:col-span-2">
									<label for="preferredDate" class="mb-2 block text-sm font-medium text-[#17161E]">
										Preferred date
									</label>
									<input
										type="date"
										id="preferredDate"
										bind:value={formData.preferredDate}
										min={minDate}
										class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
									/>
									{#if timezone}
										<p class="mt-1.5 text-xs text-[#7A7787]">
											We'll assume your timezone ({timezone}).
										</p>
									{/if}
								</div>
							</div>

							<div>
								<label for="message" class="mb-2 block text-sm font-medium text-[#17161E]">
									Anything you'd like us to focus on?
								</label>
								<textarea
									id="message"
									bind:value={formData.message}
									rows="4"
									placeholder="We sell reserved seating for a 3,000-capacity theatre and need exhibitor invoicing…"
									class="w-full rounded-lg border border-black/10 bg-white px-4 py-3 text-base text-[#17161E] placeholder-[#9A98A5] transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/20 focus:outline-none md:text-sm"
								></textarea>
							</div>

							<label class="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
								<input
									type="checkbox"
									bind:checked={agreeToPolicy}
									class="mt-0.5 h-4 w-4 rounded border-gray-300 accent-[#513BE2]"
								/>
								<span class="text-sm text-[#3D3A49]">
									I agree to
									<a href="/privacy" class="font-semibold text-[#17161E] underline">
										Rondwell's privacy policy
									</a>
								</span>
							</label>

							<button
								type="submit"
								disabled={isSubmitting || !agreeToPolicy}
								class="mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] px-6 py-3 text-sm font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
							>
								{#if isSubmitting}
									<Icon icon="svg-spinners:ring-resize" class="h-4 w-4" />
									<span>Sending…</span>
								{:else}
									<Icon icon="solar:calendar-add-bold-duotone" class="h-4 w-4" />
									<span>Request my demo</span>
								{/if}
							</button>

							{#if submitError}
								<div
									class="flex w-full items-start gap-2 rounded-lg bg-red-50 px-4 py-3 text-red-800"
									role="alert"
								>
									<Icon
										icon="solar:danger-triangle-bold-duotone"
										class="mt-0.5 h-4 w-4 shrink-0"
									/>
									<span class="text-sm font-medium">{submitError}</span>
								</div>
							{/if}
						</form>
					{/if}
				</div>
			</div>

			<!-- Value rail -->
			<aside class="lg:col-span-5">
				<div class="rounded-[24px] border border-black/8 bg-white p-5 sm:p-7">
					<h2 class="text-base font-bold text-[#17161E] sm:text-lg">What to expect</h2>
					<ul class="mt-5 space-y-5">
						<li class="flex items-start gap-3">
							<span
								class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF9FC] text-[#DB3E6C]"
							>
								<Icon icon="solar:clock-circle-bold-duotone" class="h-5 w-5" />
							</span>
							<div>
								<p class="text-sm font-semibold text-[#17161E]">A reply within one business day</p>
								<p class="mt-0.5 text-xs leading-relaxed text-[#5F5C6D]">
									A real person reads every request — no autoresponder loop.
								</p>
							</div>
						</li>
						<li class="flex items-start gap-3">
							<span
								class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF9FC] text-[#AB46DD]"
							>
								<Icon icon="solar:monitor-smartphone-bold-duotone" class="h-5 w-5" />
							</span>
							<div>
								<p class="text-sm font-semibold text-[#17161E]">A walkthrough built on your setup</p>
								<p class="mt-0.5 text-xs leading-relaxed text-[#5F5C6D]">
									We demo against the event types you actually run, not a generic sandbox.
								</p>
							</div>
						</li>
						<li class="flex items-start gap-3">
							<span
								class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF9FC] text-[#513BE2]"
							>
								<Icon icon="solar:code-square-bold-duotone" class="h-5 w-5" />
							</span>
							<div>
								<p class="text-sm font-semibold text-[#17161E]">Straight answers on APIs & payouts</p>
								<p class="mt-0.5 text-xs leading-relaxed text-[#5F5C6D]">
									Including settlement timelines, fees, SDK embedding and data export.
								</p>
							</div>
						</li>
					</ul>

					<div class="mt-7 border-t border-black/8 pt-5">
						<p class="text-xs leading-relaxed text-[#5F5C6D]">
							Prefer to look around first?
							<a href="/pricing" class="font-semibold text-[#513BE2] no-underline hover:underline">
								See pricing
							</a>
							or
							<a href="/contact" class="font-semibold text-[#513BE2] no-underline hover:underline">
								send us a message
							</a>.
						</p>
					</div>

					<div class="mt-5 flex flex-wrap items-center gap-2">
						<span
							class="inline-flex items-center gap-1 rounded-full border border-black/8 bg-[#FAF9FC] px-2.5 py-1 text-[11px] font-medium text-[#4A4754]"
						>
							<Icon icon="solar:shield-check-bold-duotone" class="h-3.5 w-3.5 text-emerald-600" />
							PCI-scoped checkout
						</span>
						<span
							class="inline-flex items-center gap-1 rounded-full border border-black/8 bg-[#FAF9FC] px-2.5 py-1 text-[11px] font-medium text-[#4A4754]"
						>
							NGN · USD multi-currency
						</span>
					</div>
				</div>
			</aside>
		</div>
	</div>
</main>
