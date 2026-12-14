<script lang="ts">
	import { uploadExhibitorCover, uploadExhibitorLogo } from '$lib/services/exhibitor.services';
	import {
		type UserProfileData,
		updateExhibitorDetails,
		updateSocialLinks
	} from '$lib/services/profile.services';
	import PublicPageSlug from '$lib/components/PublicPageSlug.svelte';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	export let profile: UserProfileData | null = null;

	let loading = true;
	let saving = false;
	let saveSuccess = false;
	let saveError = '';

	// ─── Form State ───────────────────────────────────────────────────────
	let companyName = '';
	let industry = '';
	let companyDescription = '';
	let businessLocation = '';
	let contactEmail = '';
	let contactPhone = '';
	let contactWebsite = '';

	// Social links
	let socialInstagram = '';
	let socialX = '';
	let socialLinkedin = '';
	let socialWebsite = '';
	let socialYoutube = '';
	let socialTiktok = '';

	// Images
	let logoUrl = '';
	let coverImageUrl = '';
	let logoUploading = false;
	let coverUploading = false;
	let logoInput: HTMLInputElement;
	let coverInput: HTMLInputElement;

	const INDUSTRY_TYPES = [
		'Technology', 'Healthcare', 'Education', 'Finance & Banking',
		'Real Estate', 'Manufacturing', 'Retail & E-commerce', 'Media & Entertainment',
		'Telecommunications', 'Energy & Utilities', 'Agriculture', 'Automotive',
		'Aerospace & Defense', 'Hospitality & Tourism', 'Food & Beverage',
		'Fashion & Apparel', 'Construction', 'Logistics & Transportation',
		'Pharmaceuticals', 'Insurance', 'Legal Services', 'Consulting',
		'Non-Profit', 'Government', 'Sports & Recreation', 'Art & Design',
		'Environmental Services', 'Mining & Resources', 'Venue Rental', 'Other'
	];

	let showIndustryDropdown = false;
	let industryTrigger: HTMLButtonElement;

	// Anchored dropdown: Escape closes it and returns focus to its trigger.
	function onWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && showIndustryDropdown) {
			showIndustryDropdown = false;
			industryTrigger?.focus();
		}
	}

	function populateForm(p: any) {
		if (!p) return;
		const ed = p.exhibitorDetails || {};
		companyName = ed.companyName || p.name || '';
		industry = ed.industry || '';
		companyDescription = ed.companyDescription || p.bio || '';
		businessLocation = ed.businessLocation || '';
		contactEmail = ed.contactInfo?.email || '';
		contactPhone = ed.contactInfo?.phone || '';
		contactWebsite = ed.contactInfo?.website || '';
		logoUrl = ed.logoUrl || p.profilePictureUrl || '';
		coverImageUrl = ed.coverImageUrl || '';

		const sl = p.socialLinks || {};
		socialInstagram = sl.instagram || '';
		socialX = sl.x || '';
		socialLinkedin = sl.linkedin || '';
		socialWebsite = sl.website || '';
		socialYoutube = sl.youtube || '';
		socialTiktok = sl.tiktok || '';
	}

	// Stay on the skeleton until the profile arrives. This used to give up after
	// 2s and show an empty form that, once saved, overwrote the real details with
	// blanks; the settings page now shows a retry if the profile fails to load.
	onMount(() => {
		if (profile) {
			populateForm(profile);
			loading = false;
		}
	});

	$: if (profile && loading) {
		populateForm(profile);
		loading = false;
	}

	// ─── Logo Upload ──────────────────────────────────────────────────────
	async function handleLogoUpload(e: Event) {
		const file = (e.target as HTMLInputElement).files?.[0];
		if (!file || !profile) return;
		logoUploading = true;
		try {
			const result = await uploadExhibitorLogo(profile._id, file);
			logoUrl = result.logoUrl || result.profilePictureUrl || logoUrl;
		} catch (err: any) {
			saveError = err.message || 'Failed to upload logo';
		} finally {
			logoUploading = false;
		}
	}

	// ─── Cover Upload ─────────────────────────────────────────────────────
	async function handleCoverUpload(e: Event) {
		const file = (e.target as HTMLInputElement).files?.[0];
		if (!file || !profile) return;
		coverUploading = true;
		try {
			const result = await uploadExhibitorCover(profile._id, file);
			coverImageUrl = result.coverImageUrl || coverImageUrl;
		} catch (err: any) {
			saveError = err.message || 'Failed to upload cover image';
		} finally {
			coverUploading = false;
		}
	}

	// ─── Save ─────────────────────────────────────────────────────────────
	async function handleSave() {
		if (!profile) {
			saveError = 'Your profile has not loaded yet, so there is nothing to save.';
			return;
		}
		saving = true;
		saveError = '';
		saveSuccess = false;
		try {
			await updateExhibitorDetails(profile._id, {
				companyName: companyName.trim(),
				industry,
				companyDescription: companyDescription.trim(),
				businessLocation: businessLocation.trim(),
				contactInfo: {
					email: contactEmail.trim(),
					phone: contactPhone.trim(),
					website: contactWebsite.trim(),
				},
			});

			await updateSocialLinks(profile._id, {
				instagram: socialInstagram.trim(),
				x: socialX.trim(),
				linkedin: socialLinkedin.trim(),
				website: socialWebsite.trim(),
				youtube: socialYoutube.trim(),
				tiktok: socialTiktok.trim(),
			});

			saveSuccess = true;
			setTimeout(() => (saveSuccess = false), 3000);
		} catch (err: any) {
			saveError = err.message || 'Failed to save changes';
		} finally {
			saving = false;
		}
	}
</script>

<svelte:window on:keydown={onWindowKeydown} />

{#if loading}
	<!-- Skeleton Loader -->
	<div class="animate-pulse space-y-6">
		<div class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
			<div class="mb-6">
				<div class="h-5 w-40 rounded bg-gray-200"></div>
				<div class="mt-2 h-3 w-64 rounded bg-gray-100"></div>
			</div>
			<div class="grid gap-6 md:grid-cols-10">
				<div class="space-y-5 md:col-span-4">
					{#each [1, 2, 3] as _}
						<div>
							<div class="mb-2 h-3 w-24 rounded bg-gray-200"></div>
							<div class="h-10 w-full rounded-lg bg-gray-100"></div>
						</div>
					{/each}
				</div>
				<div class="md:col-span-6">
					<div class="h-56 w-full rounded-xl bg-gray-100"></div>
				</div>
			</div>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
			<div class="mb-4 h-5 w-32 rounded bg-gray-200"></div>
			<div class="grid gap-4 sm:grid-cols-2">
				{#each [1, 2, 3, 4] as _}
					<div class="h-10 rounded-lg bg-gray-100"></div>
				{/each}
			</div>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
			<div class="mb-4 h-5 w-28 rounded bg-gray-200"></div>
			<div class="grid gap-4 sm:grid-cols-2">
				{#each [1, 2, 3, 4] as _}
					<div class="h-10 rounded-lg bg-gray-100"></div>
				{/each}
			</div>
		</div>
	</div>

{:else}
	<div class="space-y-6">
		<!-- Success / Error Banners -->
		{#if saveSuccess}
			<div class="flex items-center gap-2 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">
				<Icon icon="mdi:check-circle" class="h-4 w-4" /> Changes saved successfully.
			</div>
		{/if}
		{#if saveError}
			<div class="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">
				<Icon icon="mdi:alert-circle" class="h-4 w-4" /> {saveError}
			</div>
		{/if}

		<!-- ═══ SECTION 1: Company Info + Cover/Logo ═══ -->
		<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm md:p-6">
			<div class="mb-6">
				<h2 class="text-lg font-bold text-gray-900">Business Details</h2>
				<p class="mt-1 text-sm text-gray-400">Manage your exhibitor company information and branding.</p>
			</div>

			<div class="grid gap-6 lg:grid-cols-10">
				<!-- Left: Form Fields -->
				<div class="space-y-5 lg:col-span-4">
					<!-- Company Name -->
					<div>
						<label for="company-name" class="mb-1.5 block text-sm font-medium text-gray-700">Company Name</label>
						<input id="company-name" type="text" bind:value={companyName} placeholder="Your company name" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
					</div>

					<!-- Industry -->
					<div>
						<span id="company-industry-label" class="mb-1.5 block text-sm font-medium text-gray-700">Industry</span>
						<div class="relative">
							<button type="button" bind:this={industryTrigger} on:click={() => (showIndustryDropdown = !showIndustryDropdown)} aria-labelledby="company-industry-label company-industry-value" aria-expanded={showIndustryDropdown} aria-controls="company-industry-options" class="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left text-sm text-gray-900 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300">
								<span id="company-industry-value" class={industry ? 'text-gray-900' : 'text-gray-400'}>{industry || 'Select industry'}</span>
								<Icon icon="mdi:chevron-down" class="h-4 w-4 text-gray-400 transition {showIndustryDropdown ? 'rotate-180' : ''}" />
							</button>
							{#if showIndustryDropdown}
								<button type="button" tabindex="-1" class="fixed inset-0 z-10 cursor-default" on:click={() => (showIndustryDropdown = false)} aria-label="Close"></button>
								<div id="company-industry-options" class="absolute left-0 z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">
									{#each INDUSTRY_TYPES as type}
										<button type="button" aria-pressed={industry === type} on:click={() => { industry = type; showIndustryDropdown = false; industryTrigger?.focus(); }} class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50 {industry === type ? 'bg-gray-50 font-medium' : ''}">
											{type}
											{#if industry === type}<Icon icon="mdi:check" class="ml-auto h-3.5 w-3.5 text-gray-500" />{/if}
										</button>
									{/each}
								</div>
							{/if}
						</div>
					</div>

					<!-- Description -->
					<div>
						<label for="company-desc" class="mb-1.5 block text-sm font-medium text-gray-700">Company Description</label>
						<div class="relative">
							<textarea id="company-desc" bind:value={companyDescription} maxlength="500" rows="4" placeholder="Describe what your company does..." class="w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2.5 pr-14 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300"></textarea>
							<span class="pointer-events-none absolute right-3 bottom-2 text-[10px] text-gray-400">{companyDescription.length}/500</span>
						</div>
					</div>
				</div>

				<!-- Right: Cover Image + Logo -->
				<div class="lg:col-span-6">
					<div class="relative h-56 w-full overflow-hidden rounded-xl bg-gray-100 sm:h-64 lg:h-72">
						{#if coverImageUrl}
							<img src={coverImageUrl} alt="Business cover" class="h-full w-full object-cover" />
						{:else}
							<div class="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200">
								<Icon icon="mdi:image-outline" class="h-16 w-16 text-gray-300" />
							</div>
						{/if}

						<!-- Logo overlay -->
						<div class="absolute left-3 top-3">
							<div class="relative h-14 w-14">
								{#if logoUrl}
									<img src={logoUrl} alt="Logo" class="h-full w-full rounded-full border-2 border-white object-cover shadow-sm" />
								{:else}
									<img src="/loader.svg" alt="" class="h-full w-full rounded-full border-2 border-white object-cover shadow-sm" />
								{/if}
								<!-- before: pseudo-element widens the 24px badge to a 44px touch target. -->
								<button type="button" on:click={() => logoInput?.click()} disabled={logoUploading} class="absolute -right-1 -bottom-1 flex h-6 w-6 items-center justify-center rounded-full bg-black text-white shadow before:absolute before:-inset-2.5 before:content-[''] hover:bg-gray-800 disabled:opacity-50" aria-label="Upload logo">
									{#if logoUploading}
										<Icon icon="mdi:loading" class="h-3 w-3 animate-spin" />
									{:else}
										<Icon icon="mdi:camera" class="h-3 w-3" />
									{/if}
								</button>
								<input bind:this={logoInput} type="file" class="hidden" accept=".jpg,.jpeg,.png,.webp" on:change={handleLogoUpload} />
							</div>
						</div>

						<!-- Cover upload button -->
						<button type="button" on:click={() => coverInput?.click()} disabled={coverUploading} class="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-lg bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm before:absolute before:-inset-2 before:content-[''] hover:bg-black/80 disabled:opacity-50">
							{#if coverUploading}
								<Icon icon="mdi:loading" class="h-3.5 w-3.5 animate-spin" />
								Uploading...
							{:else}
								<Icon icon="mdi:camera" class="h-3.5 w-3.5" />
								Change Cover
							{/if}
						</button>
						<input bind:this={coverInput} type="file" class="hidden" accept=".jpg,.jpeg,.png,.webp" on:change={handleCoverUpload} />
					</div>
					<p class="mt-2 text-[10px] text-gray-400">Recommended: 1200×400px. JPG, PNG or WebP.</p>
				</div>
			</div>
		</div>

		<!-- ═══ PUBLIC PAGE URL ═══ -->
		<PublicPageSlug slug={profile?.publicProfileSlug || ''} prefix="x" label="Exhibitor" />

		<!-- ═══ SECTION 2: Location & Contact ═══ -->
		<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm md:p-6">
			<div class="mb-5">
				<h3 class="text-base font-bold text-gray-900">Location & Contact</h3>
				<p class="mt-1 text-sm text-gray-400">How clients and organizers can reach and find your company.</p>
			</div>

			<!-- Business Location -->
			<div class="mb-5">
				<label for="biz-location" class="mb-1.5 block text-sm font-medium text-gray-700">Business Location / Service Area</label>
				<div class="relative">
					<Icon icon="mdi:map-marker-outline" class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
					<input id="biz-location" type="text" bind:value={businessLocation} placeholder="e.g. Lagos, Nigeria or Virtual" class="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
			</div>

			<!-- Contact Grid -->
			<div class="grid gap-4 sm:grid-cols-2">
				<div>
					<label for="contact-email" class="mb-1.5 block text-sm font-medium text-gray-700">Contact Email</label>
					<div class="relative">
						<Icon icon="mdi:email-outline" class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
						<input id="contact-email" type="email" bind:value={contactEmail} placeholder="hello@yourcompany.com" class="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
					</div>
				</div>
				<div>
					<label for="contact-phone" class="mb-1.5 block text-sm font-medium text-gray-700">Contact Phone</label>
					<div class="relative">
						<Icon icon="mdi:phone-outline" class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
						<input id="contact-phone" type="tel" bind:value={contactPhone} placeholder="+234 800 000 0000" class="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
					</div>
				</div>
				<div class="sm:col-span-2">
					<label for="contact-website" class="mb-1.5 block text-sm font-medium text-gray-700">Company Website</label>
					<div class="relative">
						<Icon icon="mdi:web" class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
						<input id="contact-website" type="url" bind:value={contactWebsite} placeholder="https://yourcompany.com" class="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
					</div>
				</div>
			</div>
		</div>

		<!-- ═══ SECTION 3: Social Links ═══ -->
		<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm md:p-6">
			<div class="mb-5">
				<h3 class="text-base font-bold text-gray-900">Social Links</h3>
				<p class="mt-1 text-sm text-gray-400">Connect your social media profiles so organizers and attendees can find you.</p>
			</div>

			<div class="grid gap-4 sm:grid-cols-2">
				<div>
					<label for="social-ig" class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700">
						<Icon icon="mdi:instagram" class="h-4 w-4 text-pink-500" /> Instagram
					</label>
					<input id="social-ig" type="url" bind:value={socialInstagram} placeholder="https://instagram.com/yourcompany" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
				<div>
					<label for="social-x" class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700">
						<Icon icon="ri:twitter-x-fill" class="h-3.5 w-3.5 text-gray-800" /> X (Twitter)
					</label>
					<input id="social-x" type="url" bind:value={socialX} placeholder="https://x.com/yourcompany" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
				<div>
					<label for="social-li" class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700">
						<Icon icon="mdi:linkedin" class="h-4 w-4 text-blue-600" /> LinkedIn
					</label>
					<input id="social-li" type="url" bind:value={socialLinkedin} placeholder="https://linkedin.com/company/yourcompany" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
				<div>
					<label for="social-yt" class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700">
						<Icon icon="mdi:youtube" class="h-4 w-4 text-red-600" /> YouTube
					</label>
					<input id="social-yt" type="url" bind:value={socialYoutube} placeholder="https://youtube.com/@yourcompany" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
				<div>
					<label for="social-tt" class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700">
						<Icon icon="ic:baseline-tiktok" class="h-4 w-4 text-gray-800" /> TikTok
					</label>
					<input id="social-tt" type="url" bind:value={socialTiktok} placeholder="https://tiktok.com/@yourcompany" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
				<div>
					<label for="social-web" class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700">
						<Icon icon="mdi:web" class="h-4 w-4 text-gray-500" /> Website
					</label>
					<input id="social-web" type="url" bind:value={socialWebsite} placeholder="https://yourcompany.com" class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-1 focus:ring-gray-300" />
				</div>
			</div>
		</div>

		<!-- ═══ SAVE BUTTON ═══ -->
		<div class="flex items-center justify-end gap-3 pb-4">
			<button
				type="button"
				on:click={handleSave}
				disabled={saving}
				class="flex items-center gap-2 rounded-lg bg-black px-6 py-2.5 text-sm font-bold text-white transition hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed"
			>
				{#if saving}
					<Icon icon="mdi:loading" class="h-4 w-4 animate-spin" />
					Saving...
				{:else}
					<Icon icon="mdi:content-save-outline" class="h-4 w-4" />
					Save Changes
				{/if}
			</button>
		</div>
	</div>
{/if}
