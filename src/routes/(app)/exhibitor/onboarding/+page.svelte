<script lang="ts">
	import { goto } from '$app/navigation';
	import { modal } from '$lib/actions/modal';
	import OnboardingNavButtons from '$lib/components/onboarding/OnboardingNavButtons.svelte';
	import OnboardingProgressBar from '$lib/components/onboarding/OnboardingProgressBar.svelte';
	import PaymentPricingStep from '$lib/components/onboarding/PaymentPricingStep.svelte';
	import SummaryRow from '$lib/components/onboarding/SummaryRow.svelte';
	import TaxRateModal from '$lib/components/onboarding/TaxRateModal.svelte';
	import { uploadExhibitorCover, uploadExhibitorLogo } from '$lib/services/exhibitor.services';
	import { completeOnboarding } from '$lib/services/profile.services';
	import { setActiveProfile } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import countries from '$lib/utils/countries.json';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import OnboardingNavbar from '../../components/OnboardingNavbar.svelte';

	// ============================================
	// INTERFACES
	// ============================================
	interface BusinessType {
		label: string;
		icon: string;
	}

	// ============================================
	// THEME
	// ============================================
	// The onboarding look IS the Default event theme (light-ray artwork + its
	// tokens). Never index the palette by position — it was `colors[7]`, the
	// now-retired "White Black" palette.
	let selectedColor: Color = DEFAULT_THEME;

	// ============================================
	// STEP CONTROL
	// ============================================
	const totalSteps = 3;
	const steps = ['Exhibitor Details', 'Payment & Pricing Setup', 'Summary'];
	let currentStep = $state(1);
	let isSubmitting = $state(false);

	// ============================================
	// STEP 1: EXHIBITOR DETAILS
	// ============================================
	let businessLogo = $state<File | null>(null);
	let businessLogoPreview = $state('');
	let logoError = $state('');
	let coverImage = $state<File | null>(null);
	let coverImagePreview = $state('');
	let coverError = $state('');
	let isCoverDragging = $state(false);
	let companyName = $state('');
	let selectedBusinessType = $state<BusinessType | null>(null);
	let companyDescription = $state('');
	let businessLocation = $state('');
	let phoneNumber = $state('');
	let emailAddress = $state('');
	let websiteURL = $state('');
	let tempLocation = $state('');
	let error = $state('');
	let selectedCountry = $state(countries.find(c => c.code === 'NG') || countries[0]);
	let showBusinessTypeDropdown = $state(false);
	let businessTypeTrigger = $state<HTMLButtonElement | null>(null);
	let otherBusinessType = $state('');
	let showModal = $state(false);
	let open = $state(false);
	let countryTrigger = $state<HTMLButtonElement | null>(null);

	// ============================================
	// STEP 2: PAYMENT & PRICING
	// ============================================
	let paymentMethods = $state<string[]>(['paystack']);
	let currencies = $state<string[]>(['NGN']);
	let taxRate = $state(0);
	let showTaxModal = $state(false);

	// ============================================
	// CONSTANTS
	// ============================================
	const businessTypes: BusinessType[] = [
		{ label: 'Technology & Software', icon: '/technology.svg' },
		{ label: 'Financial Services', icon: '/finance.svg' },
		{ label: 'Healthcare & Wellness', icon: '/healthcare.svg' },
		{ label: 'Education & Training', icon: '/education.svg' },
		{ label: 'Entertainment', icon: '/entertainment.svg' },
		{ label: 'Manufacturing', icon: '/manufacturing.svg' },
		{ label: 'Retail & E-commerce', icon: '/retail.svg' },
		{ label: 'Marketing & Advertising', icon: '/marketing.svg' },
		{ label: 'Professional Services', icon: '/professional-service.svg' },
		{ label: 'Transportation & Mobility', icon: '/transportation.svg' },
		{ label: 'Food & Hospitality', icon: '/food.svg' },
		{ label: 'Other', icon: '/other.svg' }
	];

	// ============================================
	// DERIVED
	// ============================================
	let canProceedStep1 = $derived(
		!!(companyName && selectedBusinessType && emailAddress && phoneNumber)
	);
	let canProceedStep2 = $derived(paymentMethods.length > 0);
	let canProceed = $derived(
		currentStep === 1 ? canProceedStep1 : currentStep === 2 ? canProceedStep2 : true
	);

	// ============================================
	// FILE UPLOAD VALIDATION
	// ============================================
	// These rules mirror the server contract exactly. The user service
	// (`profile.route.ts`) caps every profile asset at 5 MB and its multer
	// fileFilter only admits JPEG/PNG/WEBP/GIF; the exhibitor logo and cover both
	// go through it (`/profile/:id/exhibitor/logo|cover`). The page used to offer
	// PDF covers up to 50 MB and an unenforced "1MB" logo limit, so a file could
	// pass here, the profile was created, and the upload failed with a 400
	// nobody saw.
	const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
	const ACCEPTED_IMAGE_MIME = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
	const ACCEPTED_IMAGE_ATTR = ACCEPTED_IMAGE_MIME.join(',');
	const ACCEPTED_IMAGE_LABEL = 'JPG, PNG, WEBP or GIF';

	function formatFileSize(bytes: number) {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	/** Returns why the file can't be used, or null when it is fine. */
	function describeFileProblem(file: File): string | null {
		if (!ACCEPTED_IMAGE_MIME.includes(file.type)) {
			const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
			return `${ext ? `.${ext} files aren't` : "That file isn't"} supported. Please upload a ${ACCEPTED_IMAGE_LABEL} image under 5 MB.`;
		}
		if (file.size > MAX_UPLOAD_BYTES) {
			return `That image is ${formatFileSize(file.size)}. Please upload a ${ACCEPTED_IMAGE_LABEL} image under 5 MB.`;
		}
		return null;
	}

	// ============================================
	// FILE UPLOAD HANDLERS
	// ============================================
	function acceptLogo(file: File) {
		const problem = describeFileProblem(file);
		if (problem) {
			logoError = problem;
			toast.error(problem);
			return;
		}

		logoError = '';
		businessLogo = file;
		const reader = new FileReader();
		reader.onload = (e) => { businessLogoPreview = e.target?.result as string; };
		reader.onerror = () => {
			businessLogo = null;
			businessLogoPreview = '';
			logoError = `We couldn't read ${file.name}. Please try a different image.`;
			toast.error(logoError);
		};
		reader.readAsDataURL(file);
	}

	function acceptCover(file: File) {
		const problem = describeFileProblem(file);
		if (problem) {
			coverError = problem;
			toast.error(problem);
			return;
		}

		coverError = '';
		coverImage = file;
		const reader = new FileReader();
		reader.onload = (e) => { coverImagePreview = e.target?.result as string; };
		reader.onerror = () => {
			coverImage = null;
			coverImagePreview = '';
			coverError = `We couldn't read ${file.name}. Please try a different image.`;
			toast.error(coverError);
		};
		reader.readAsDataURL(file);
	}

	function handleLogoUpload(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		// Always clear the picker: without this the browser will not re-fire
		// `change` when the user picks the *same* file again after shrinking it.
		input.value = '';
		if (file) acceptLogo(file);
	}

	function handleCoverUpload(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) acceptCover(file);
	}

	function handleCoverDrop(event: DragEvent) {
		event.preventDefault();
		isCoverDragging = false;
		const file = event.dataTransfer?.files?.[0];
		if (file) acceptCover(file);
	}

	function openLogoPicker() {
		document.getElementById('logoInput')?.click();
	}

	function openCoverPicker() {
		document.getElementById('coverInput')?.click();
	}

	function removeCoverImage() {
		coverImage = null;
		coverImagePreview = '';
		coverError = '';
		const input = document.getElementById('coverInput') as HTMLInputElement | null;
		if (input) input.value = '';
	}

	// ============================================
	// MODAL HANDLERS
	// ============================================
	function openLocationModal() {
		tempLocation = businessLocation;
		error = '';
		showModal = true;
	}

	function closeLocationModal() {
		// Cancelling must leave the saved location exactly as it was.
		showModal = false;
		error = '';
	}

	function saveLocation() {
		if (tempLocation.trim().length < 5) {
			error = 'Please enter at least 5 characters: a street address, city, or an online meeting link.';
			return;
		}
		businessLocation = tempLocation.trim();
		showModal = false;
		error = '';
	}

	// ============================================
	// SELECTION HANDLERS
	// ============================================
	function selectBusinessType(type: BusinessType) {
		selectedBusinessType = type;
		showBusinessTypeDropdown = false;
		if (type.label !== 'Other') otherBusinessType = '';
		businessTypeTrigger?.focus();
	}

	function confirmOther() {
		if (otherBusinessType.trim()) {
			selectedBusinessType = { label: otherBusinessType, icon: '/other.svg' };
			showBusinessTypeDropdown = false;
			businessTypeTrigger?.focus();
		}
	}

	function selectCountry(country: (typeof countries)[0]) {
		selectedCountry = country;
		open = false;
		countryTrigger?.focus();
	}

	// Escape closes whichever anchored picker is open and returns focus to its trigger.
	// (The location dialog handles its own Escape through `use:modal`.)
	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		if (open) {
			open = false;
			countryTrigger?.focus();
		} else if (showBusinessTypeDropdown) {
			showBusinessTypeDropdown = false;
			businessTypeTrigger?.focus();
		}
	}

	function togglePaymentMethod(method: string) {
		const idx = paymentMethods.indexOf(method);
		if (idx > -1) {
			if (paymentMethods.length > 1) paymentMethods = paymentMethods.filter((m) => m !== method);
		} else {
			paymentMethods = [...paymentMethods, method];
		}
	}

	function toggleCurrency(curr: string) {
		const idx = currencies.indexOf(curr);
		if (idx > -1) {
			if (currencies.length > 1) currencies = currencies.filter((c) => c !== curr);
		} else {
			currencies = [...currencies, curr];
		}
	}

	function getPaymentMethodDisplay() {
		return paymentMethods.map((m) => m === 'paystack' ? 'Paystack' : m === 'flutterwave' ? 'Flutterwave' : m === 'stripe' ? 'Stripe' : m).join(', ');
	}

	function getCurrencyDisplay() {
		return currencies.join(', ');
	}

	// ============================================
	// NAVIGATION
	// ============================================
	function editField(step: number) {
		if (step <= currentStep) currentStep = step;
	}

	function nextStep() {
		if (currentStep < totalSteps) currentStep++;
	}

	function prevStep() {
		if (currentStep > 1) currentStep--;
	}

	// ============================================
	// SUBMIT
	// ============================================
	async function submitOnboarding() {
		isSubmitting = true;
		try {
			const data = await completeOnboarding('exhibitor', {
				companyName,
				industry: selectedBusinessType?.label || '',
				companyDescription,
				businessLocation,
				contactInfo: {
					email: emailAddress,
					phone: `${selectedCountry.dial_code}${phoneNumber}`,
					website: websiteURL
				},
				paymentMethods,
				currencies,
				taxRate
			});

			const profileId = data?.profile?._id;

			// Upload logo and cover images if provided. A failure here is not fatal
			// (the profile itself exists) but it must not be swallowed, or the user
			// leaves believing an image was saved that never arrived.
			const failedUploads: string[] = [];
			if (profileId) {
				if (businessLogo) {
					try {
						await uploadExhibitorLogo(profileId, businessLogo);
					} catch (e) {
						reportNonFatal('exhibitor-onboarding:logo-upload', e);
						failedUploads.push('logo');
					}
				}
				if (coverImage) {
					try {
						await uploadExhibitorCover(profileId, coverImage);
					} catch (e) {
						reportNonFatal('exhibitor-onboarding:cover-upload', e);
						failedUploads.push('cover image');
					}
				}
			}

			if (data?.profile) {
				setActiveProfile({
					_id: data.profile._id,
					role: 'EXHIBITOR',
					name: data.profile.name || companyName,
					profilePictureUrl: data.profile.profilePictureUrl,
					onboardingStatus: 'COMPLETED'
				});
			}

			toast.success('Exhibitor profile created successfully!');
			if (failedUploads.length > 0) {
				toast.warning(
					`Your profile was created, but we couldn't upload your ${failedUploads.join(' or ')}. You can add ${failedUploads.length > 1 ? 'them' : 'it'} from your profile settings.`
				);
			}
			goto('/exhibitor');
		} catch (err: any) {
			toast.error(err.message || 'Failed to complete onboarding');
		} finally {
			isSubmitting = false;
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div
	class="relative flex min-h-screen flex-col overflow-auto bg-cover bg-center bg-no-repeat"
	style="background-image: url('/exhibitor-bg.png'); color: {selectedColor.text};"
>
	<OnboardingNavbar />
	<main class="relative mb-[106px] flex-1 px-5 md:mb-0">
		<div class="mx-auto mb-8 overflow-x-hidden">
			<OnboardingProgressBar {steps} {currentStep} onStepClick={editField} />
		</div>

		<div
			class="mx-auto mb-20 w-full rounded-[16px] p-3 md:max-w-[716px]"
			style="background-color: {selectedColor.cover}; box-shadow: 0px 1px 2px 0px #0A0D1408;"
		>
			{#if currentStep === 1}
				<!-- Step 1: Exhibitor Details -->
				<div class="space-y-6 rounded-xl">
					<div class="mb-6 text-center">
						<div class="mx-auto h-[96px] w-[96px]">
							<img src="/detail-icon.svg" alt="" class="h-full w-full" />
						</div>
						<div class="text-[24px] font-semibold text-[#171717]">Exhibitor Details</div>
						<p class="mt-1 text-sm text-[#5C5C5C]">Provide essential Exhibitor Details to proceed.</p>
					</div>
					<div class="my-8 h-[1px] w-full bg-[#EBEBEB]"></div>

					<!-- Images Upload -->
					<div class="grid grid-cols-1 items-center gap-6 rounded-2xl border p-3 md:grid-cols-3" style="box-shadow: 0px 1px 2px 0px #0A0D1408;">
						<div class="col-span-1 space-y-2 md:border-r-1">
							<button
								type="button"
								class="flex h-40 w-full cursor-pointer flex-col items-center justify-center space-y-2 rounded-[10px] transition-colors"
								aria-label={businessLogoPreview ? 'Change business logo' : undefined}
								aria-describedby={logoError ? 'logoError' : undefined}
								onclick={openLogoPicker}
							>
								{#if businessLogoPreview}
									<img src={businessLogoPreview} alt="Business logo preview" class="h-full w-full rounded-[10px] object-cover px-10 py-5" />
								{:else}
									<img src="/avatar.svg" alt="" />
									<span class="text-sm font-medium">Business Logo</span>
									<span class="mt-1 text-xs" style="color: {selectedColor.lightText}">{ACCEPTED_IMAGE_LABEL} · up to 5 MB</span>
									<span class="flex h-[32px] items-center rounded-[10px] border px-6 text-sm" style="color: {selectedColor.lightText}">Add Image</span>
								{/if}
							</button>
							<input id="logoInput" type="file" accept={ACCEPTED_IMAGE_ATTR} class="hidden" onchange={handleLogoUpload} />
							{#if logoError}
								<p id="logoError" role="alert" class="text-xs font-medium text-[#D00416]">{logoError}</p>
							{/if}
						</div>

						<div class="col-span-2 space-y-2">
							<div class="text-sm font-medium">Cover/Banner Image</div>
							{#if coverImagePreview}
								<div class="relative flex h-40 flex-col items-center justify-around rounded-[10px]" style="border: 1px dashed #D1D1D1;">
									<img src={coverImagePreview} alt="Cover banner preview" class="h-full w-full rounded-[10px] object-cover" />
									<div class="absolute inset-0 flex items-center justify-center gap-3 rounded-[10px] bg-black/40 opacity-0 transition-opacity hover:opacity-100 focus-within:opacity-100">
										<button type="button" class="rounded-lg bg-white px-4 py-2 text-sm font-medium text-[#171717] hover:bg-gray-100" aria-label="Change cover image" onclick={openCoverPicker}>Change</button>
										<button type="button" class="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-red-600" aria-label="Remove cover image" onclick={removeCoverImage}>Remove</button>
									</div>
								</div>
							{:else}
								<button
									type="button"
									class="relative flex h-40 w-full cursor-pointer flex-col items-center justify-around rounded-[10px]"
									style="border: 1px dashed {isCoverDragging ? '#335CFF' : '#D1D1D1'};"
									aria-describedby={coverError ? 'coverError' : undefined}
									onclick={openCoverPicker}
									ondragover={(e) => { e.preventDefault(); isCoverDragging = true; }}
									ondragleave={() => (isCoverDragging = false)}
									ondrop={handleCoverDrop}
								>
									<img src="/upload.svg" alt="" />
									<span class="block px-4 text-center">
										<span class="block text-sm">Choose a file or drag & drop it here.</span>
										<span class="mt-1 block text-xs" style="color: {selectedColor.lightText}">{ACCEPTED_IMAGE_LABEL}, up to 5 MB</span>
									</span>
									<span class="mx-auto flex h-[32px] items-center rounded-[10px] border px-6 text-sm font-medium text-[#5C5C5C] hover:bg-gray-50">Browse File</span>
								</button>
							{/if}
							<input id="coverInput" type="file" accept={ACCEPTED_IMAGE_ATTR} class="hidden" onchange={handleCoverUpload} />
							{#if coverError}
								<p id="coverError" role="alert" class="text-xs font-medium text-[#D00416]">{coverError}</p>
							{/if}
							{#if coverImage}
								<div class="text-xs text-gray-500">Selected: {coverImage.name} ({(coverImage.size / 1024 / 1024).toFixed(2)} MB)</div>
							{/if}
						</div>
					</div>

					<!-- Company Information -->
					<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div class="space-y-2 md:col-span-1">
							<label for="companyName" class="text-sm font-medium">Company Name <span class="text-[#335CFF]">*</span></label>
							<input id="companyName" type="text" bind:value={companyName} placeholder="Synergy HR" class="h-[40px] w-full rounded-[10px] border border-[#EBEBEB] bg-white px-4 py-3 text-sm focus:outline-none" style="box-shadow: 0px 1px 2px 0px #0A0D1408;" />
						</div>

						<div class="relative space-y-2">
							<label for="businessType" class="text-sm font-medium">Business Type/Category <span class="text-[#335CFF]">*</span></label>
							<button
								id="businessType"
								type="button"
								bind:this={businessTypeTrigger}
								aria-expanded={showBusinessTypeDropdown}
								aria-controls="exhibitor-business-type-options"
								class="h-[40px] w-full appearance-none rounded-[10px] border border-[#EBEBEB] bg-white px-4 pr-10 text-left text-sm focus:outline-none"
								style="box-shadow: 0px 1px 2px 0px #0A0D1408; background-image: url('/arrow-dropdown.svg'); background-repeat: no-repeat; background-position: right 12px center; background-size: 14px;"
								onclick={() => (showBusinessTypeDropdown = !showBusinessTypeDropdown)}
							>
								{#if selectedBusinessType}
									<span class="flex items-center gap-2">
										<img src={selectedBusinessType.icon} alt="" class="h-5 w-5" />
										<span>{selectedBusinessType.label}</span>
									</span>
								{:else}
									<span class="text-[#A3A3A3]">Select business type</span>
								{/if}
							</button>
							{#if showBusinessTypeDropdown}
								<div id="exhibitor-business-type-options" class="absolute top-full left-0 z-50 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-white p-2 shadow-lg">
									{#each businessTypes as type}
										{#if type.label !== 'Other'}
											<button type="button" aria-pressed={selectedBusinessType?.label === type.label} class="flex w-full items-center gap-2 rounded-md px-4 py-2 text-left text-sm transition-colors hover:bg-gray-100 {selectedBusinessType?.label === type.label ? 'bg-blue-50' : ''}" onclick={() => selectBusinessType(type)}>
												<img src={type.icon} alt="" class="h-5 w-5" />
												<span>{type.label}</span>
											</button>
										{/if}
									{/each}
									<div class="mt-1 flex items-center gap-2 border-t px-4 py-2 pt-3">
										<img src="/other.svg" alt="" class="h-5 w-5" />
										<input
											type="text"
											bind:value={otherBusinessType}
											aria-label="Other business type"
											placeholder="Other business type..."
											class="w-full rounded border border-[#EBEBEB] px-2 py-1 text-sm focus:ring-1 focus:ring-blue-500 focus:outline-none"
											onclick={(e) => e.stopPropagation()}
											onkeydown={(e) => {
												e.stopPropagation();
												if (e.key === 'Enter') confirmOther();
												else if (e.key === 'Escape') { showBusinessTypeDropdown = false; businessTypeTrigger?.focus(); }
											}}
										/>
										<button type="button" class="rounded bg-blue-500 px-3 py-1 text-sm font-medium whitespace-nowrap text-white hover:bg-blue-600" onclick={confirmOther}>Add</button>
									</div>
								</div>
							{/if}
						</div>

						<div class="space-y-2 md:col-span-2">
							<label for="companyDesc" class="text-sm font-medium">Company Description <span class="font-normal text-[#5C5C5C]">(Optional)</span></label>
							<div class="relative w-full">
								<textarea id="companyDesc" bind:value={companyDescription} placeholder="Describe your company..." maxlength="200" rows="3" class="h-[56px] w-full resize-none rounded-[10px] border border-[#EBEBEB] bg-white px-4 py-3 pr-14 text-sm placeholder:text-[#A3A3A3] focus:outline-none" style="box-shadow: 0px 1px 2px 0px #0A0D1408;"></textarea>
								<span class="pointer-events-none absolute right-5 bottom-3 text-xs" style="color: {selectedColor.lightText}">{companyDescription.length}/200</span>
							</div>
						</div>
					</div>

					<!-- Business Location -->
					<div class="space-y-2">
						<label class="text-sm font-medium" for="location-btn">Business Location/Service Area <span class="text-[#335CFF]">*</span></label>
						<button id="location-btn" type="button" class="flex h-14 w-full items-start gap-2 rounded-[10px] border border-[#EBEBEB] bg-white px-4 py-3 text-left shadow-[0_1px_2px_0_#0A0D1408]" onclick={openLocationModal}>
							<img src="/location-add.svg" alt="" class="h-4 w-4" />
							<span class="block">
								{#if businessLocation}
									<span class="block text-sm text-[#111]">{businessLocation}</span>
									<span class="block text-xs text-[#A9AAAA]">Click to edit location</span>
								{:else}
									<span class="block text-sm text-[#616265]">Add Business Location</span>
									<span class="block text-xs text-[#A9AAAA]">Offline location or virtual link</span>
								{/if}
							</span>
						</button>
					</div>

					<!-- Location Modal -->
					{#if showModal}
						<div
							use:modal={{ onClose: closeLocationModal, initialFocus: '#exhibitor-location-input' }}
							class="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4 backdrop-blur-sm"
							role="dialog"
							aria-modal="true"
							aria-labelledby="exhibitor-location-title"
						>
							<button
								type="button"
								data-modal-backdrop
								tabindex="-1"
								aria-label="Close dialog"
								class="fixed inset-0 cursor-default"
								onclick={closeLocationModal}
							></button>
							<div class="relative z-10 w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
								<h3 id="exhibitor-location-title" class="mb-4 text-lg font-semibold">Add Business Location</h3>
								<label for="exhibitor-location-input" class="sr-only">Business location or online meeting link</label>
								<input
									id="exhibitor-location-input"
									type="text"
									bind:value={tempLocation}
									placeholder="e.g. Ikeja, Lagos or Online (Zoom)"
									aria-invalid={error ? 'true' : undefined}
									aria-describedby="exhibitor-location-hint{error ? ' exhibitor-location-error' : ''}"
									class="w-full rounded-lg border border-[#EBEBEB] px-4 py-3 text-sm focus:ring-2 focus:ring-[#335CFF] focus:outline-none"
								/>
								{#if error}
									<p id="exhibitor-location-error" role="alert" class="mt-2 text-xs text-red-500">{error}</p>
								{/if}
								<p id="exhibitor-location-hint" class="mt-2 text-xs text-[#A9AAAA]">Enter a physical address or an online meeting link</p>
								<div class="mt-6 flex justify-end gap-3">
									<button type="button" class="min-h-[44px] rounded-lg px-4 py-2 text-sm text-gray-600" onclick={closeLocationModal}>Cancel</button>
									<button type="button" class="min-h-[44px] rounded-lg bg-[#335CFF] px-4 py-2 text-sm text-white" onclick={saveLocation}>Save Location</button>
								</div>
							</div>
						</div>
					{/if}

					<!-- Contact Information -->
					<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
						<div class="space-y-2">
							<label for="phone" class="text-sm font-medium">Phone Number <span class="text-[#335CFF]">*</span></label>
							<div class="relative flex rounded-[10px] border border-[#EBEBEB] bg-white text-sm">
								<button
									type="button"
									bind:this={countryTrigger}
									aria-label="Country calling code: {selectedCountry.name} {selectedCountry.dial_code}"
									aria-expanded={open}
									aria-controls="exhibitor-country-options"
									class="flex w-[96px] items-center gap-2 border-r border-[#EBEBEB] px-2 py-3"
									style="box-shadow: 0px 1px 2px 0px #0A0D1408;"
									onclick={() => (open = !open)}
								>
									<img src={selectedCountry.flag} alt="" class="h-5 w-5 rounded-full object-cover" />
									<span class="text-xs">{selectedCountry.dial_code}</span>
									<svg class="ml-auto h-4 w-4 text-gray-500 transition-transform duration-200" class:rotate-180={open} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
										<path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.24a.75.75 0 01-1.06 0L5.21 8.29a.75.75 0 01.02-1.08z" clip-rule="evenodd" />
									</svg>
								</button>
								<input id="phone" type="tel" bind:value={phoneNumber} placeholder="(555) 000-0000" class="w-full flex-1 px-4 py-3 text-sm placeholder:text-[#A3A3A3] focus:outline-none" oninput={(e) => { const t = e.target as HTMLInputElement; t.value = t.value.replace(/[^0-9]/g, ''); phoneNumber = t.value; }} />
								{#if open}
									<ul id="exhibitor-country-options" aria-label="Country calling codes" class="absolute top-full left-0 z-50 mt-1 max-h-64 w-72 overflow-auto rounded-lg border bg-white shadow-lg">
										{#each countries as country}
											<li>
												<button
													type="button"
													class="flex w-full cursor-pointer items-center gap-3 px-4 py-2 text-left hover:bg-gray-100"
													aria-current={selectedCountry === country ? 'true' : undefined}
													onclick={() => selectCountry(country)}
												>
													<img src={country.flag} alt="" class="h-5 w-7 rounded-sm object-cover" />
													<span class="text-sm">{country.name}</span>
													<span class="ml-auto text-xs text-gray-500">{country.dial_code}</span>
												</button>
											</li>
										{/each}
									</ul>
								{/if}
							</div>
						</div>

						<div class="space-y-2">
							<label for="email" class="text-sm font-medium">Email Address <span class="text-[#335CFF]">*</span></label>
							<div class="flex items-center gap-0 rounded-[10px] border border-[#EBEBEB] bg-white px-3 text-sm">
								<img src="/mail-line.svg" alt="" class="h-5 w-5" />
								<input id="email" type="email" bind:value={emailAddress} placeholder="hello@company.com" class="w-full rounded-[10px] px-4 py-3 focus:outline-none" />
							</div>
						</div>

						<div class="space-y-2">
							<label for="website" class="text-sm font-medium">Website URL</label>
							<div class="flex w-full items-center rounded-[10px] border border-[#EBEBEB] bg-white px-3 text-sm focus:outline-none" style="box-shadow: 0px 1px 2px 0px #0A0D1408;">
								<div class="border-r py-3 pr-3 text-[#5C5C5C]">https://</div>
								<input id="website" type="url" bind:value={websiteURL} placeholder="www.example.com" class="w-full pl-3 placeholder:text-[#171717] focus:outline-none" />
							</div>
						</div>
					</div>
				</div>
			{:else if currentStep === 2}
				<PaymentPricingStep
					{paymentMethods}
					{currencies}
					{taxRate}
					onTogglePayment={togglePaymentMethod}
					onToggleCurrency={toggleCurrency}
					onOpenTaxModal={() => (showTaxModal = true)}
				/>
			{:else}
				<!-- Step 3: Summary -->
				<div class="space-y-6">
					<div class="text-center">
						<div class="mx-auto h-[96px] w-[96px]">
							<img src="/summary-icon.svg" alt="" class="h-full w-full" />
						</div>
						<h3 class="mb-2 text-2xl font-medium">Onboarding Summary</h3>
						<p class="-mt-2 text-[16px] text-[#5C5C5C]">Review and complete your account setup.</p>
					</div>
					<div class="my-8 h-[1px] w-full bg-[#EBEBEB]"></div>

					<div class="space-y-3 rounded-2xl border bg-white px-4" style="box-shadow: 0px 1px 2px 0px #0A0D1408;">
						<SummaryRow icon="/account-pin-box-line.svg" label="Company Name" value={companyName} editStep={1} onEdit={editField} />
						<SummaryRow icon="/grid-icon.svg" label="Business Type/Category" value={otherBusinessType || selectedBusinessType?.label || 'Not selected'} editStep={1} onEdit={editField} />
						<SummaryRow icon="/phone-icon.svg" label="Phone Number" value={phoneNumber || 'Not provided'} editStep={1} onEdit={editField} />
						<SummaryRow icon="/mail-icon.svg" label="Email Address" value={emailAddress} editStep={1} onEdit={editField} />
						{#if websiteURL}
							<SummaryRow icon="/globe-icon.svg" label="Website URL" value={websiteURL} editStep={1} onEdit={editField} />
						{/if}
						<SummaryRow icon="/bank-icon.svg" label="Payment Method" value={getPaymentMethodDisplay()} editStep={2} onEdit={editField} />
						<SummaryRow icon="/currency-icon.svg" label="Preferred Currency" value={getCurrencyDisplay()} editStep={2} onEdit={editField} showBorder={false} />
					</div>
				</div>
			{/if}

			<OnboardingNavButtons
				{currentStep}
				{totalSteps}
				{canProceed}
				{isSubmitting}
				onNext={nextStep}
				onPrev={prevStep}
				onSubmit={submitOnboarding}
			/>
		</div>
	</main>
</div>

<TaxRateModal
	show={showTaxModal}
	{taxRate}
	onSave={(rate) => { taxRate = rate; showTaxModal = false; }}
	onCancel={() => (showTaxModal = false)}
/>
