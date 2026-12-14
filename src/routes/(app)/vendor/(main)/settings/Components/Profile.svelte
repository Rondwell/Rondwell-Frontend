<script lang="ts">
	/**
	 * Vendor → Settings → Public Profile Details (audit P0-3).
	 *
	 * Replaces a hardcoded mockup ("Megaexe Party", "John Calendar",
	 * "rondwell.com/vendor/megaexelimited", "List 1..5") whose Copy, View and
	 * Save buttons did nothing. Everything here is now real:
	 *   - Preview, link and contact summary: the active vendor profile
	 *     (GET /api/v1/profile/me). The public page lives at /v/{slug}.
	 *   - Listings: the vendor's products (GET /vendor/products/products). The
	 *     switch writes `isPublic` + `status` through updateProduct, exactly like
	 *     "Make publicly visible" in AddProductModal; the public page lists only
	 *     `isPublic && ACTIVE` products.
	 *
	 * Not offered, on purpose:
	 *   - "Show customer reviews" / "Show contact information" switches. Their
	 *     only writer, updateVendorVisibility (PATCH /api/v1/products/vendor/profile),
	 *     answers 410, and the user service stores no such flags. The public page
	 *     has no reviews and shows contact details whenever they are filled in.
	 *   - A Save button: each listing switch saves on its own.
	 */
	import { page } from '$app/stores';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getActiveProfile } from '$lib/services/profile.services';
	import { getProducts, updateProduct } from '$lib/services/vendor.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	/** Switches the settings page to the Business Details tab. */
	export let onOpenBusinessDetails: (() => void) | null = null;

	type Listing = {
		_id: string;
		productName: string;
		description: string;
		pricingType: string;
		termsConditions: string;
		isPublic: boolean;
		status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
		imageUrl: string;
	};

	let loadingProfile = true;
	let profileError = '';
	let businessName = '';
	let businessType = '';
	let businessLocation = '';
	let businessDescription = '';
	let logoUrl = '';
	let coverImageUrl = '';
	let slug = '';
	let isPublicProfile = true;
	let contactEmail = '';
	let contactPhone = '';
	let contactWebsite = '';

	let loadingListings = true;
	let listingsError = '';
	let listings: Listing[] = [];
	let busyListingId: string | null = null;

	$: publicPath = slug ? `/v/${slug}` : '';
	$: publicUrl = publicPath ? `${$page.url.origin}${publicPath}` : '';
	$: activeListings = listings.filter((l) => l.status !== 'ARCHIVED');
	$: archivedCount = listings.length - activeListings.length;
	$: shownCount = activeListings.filter(isShown).length;
	$: contactShown = [
		contactEmail && 'Email',
		contactPhone && 'Phone',
		contactWebsite && 'Website'
	].filter(Boolean) as string[];

	onMount(() => {
		void loadProfile();
		void loadListings();
	});

	async function loadProfile() {
		loadingProfile = true;
		profileError = '';
		try {
			const profile: any = await getActiveProfile();
			const vd = profile?.vendorDetails ?? {};
			businessName = vd.businessName || profile?.name || '';
			businessType = vd.businessType || '';
			businessLocation = vd.businessLocation || '';
			businessDescription = vd.businessDescription || profile?.bio || '';
			logoUrl = vd.logoUrl || profile?.profilePictureUrl || '';
			coverImageUrl = vd.coverImageUrl || '';
			slug = profile?.publicProfileSlug || '';
			isPublicProfile = profile?.isPublicProfile !== false;
			contactEmail = vd.contactInfo?.email || '';
			contactPhone = vd.contactInfo?.phone || '';
			contactWebsite = vd.contactInfo?.website || '';
		} catch (err: any) {
			profileError = err?.message || 'Please try again.';
		} finally {
			loadingProfile = false;
		}
	}

	async function loadListings() {
		loadingListings = true;
		listingsError = '';
		try {
			const result: any = await getProducts({ limit: 100 });
			const items = Array.isArray(result) ? result : (result?.data ?? result?.products ?? []);
			listings = (items as any[]).map(toListing);
		} catch (err: any) {
			listingsError = err?.message || 'Please try again.';
		} finally {
			loadingListings = false;
		}
	}

	function toListing(p: any): Listing {
		return {
			_id: String(p._id ?? p.id),
			productName: p.productName ?? 'Untitled listing',
			description: p.description ?? '',
			pricingType: p.pricingType ?? '',
			termsConditions: p.termsConditions ?? '',
			isPublic: p.isPublic === true,
			status: (p.status ?? 'DRAFT') as Listing['status'],
			imageUrl: p.media?.find((m: any) => m?.type !== 'VIDEO')?.url ?? ''
		};
	}

	function isShown(listing: Listing) {
		return listing.isPublic && listing.status === 'ACTIVE';
	}

	async function toggleListing(listing: Listing) {
		if (busyListingId) return;
		const show = !isShown(listing);
		busyListingId = listing._id;
		try {
			// PUT validates the full product schema, so the required fields are sent
			// unchanged alongside the visibility change.
			const updated: any = await updateProduct(listing._id, {
				productName: listing.productName,
				description: listing.description,
				pricingType: listing.pricingType,
				termsConditions: listing.termsConditions,
				isPublic: show,
				status: show ? 'ACTIVE' : 'DRAFT'
			});
			listings = listings.map((l) =>
				l._id === listing._id
					? {
							...l,
							isPublic: updated?.isPublic ?? show,
							status: (updated?.status ?? (show ? 'ACTIVE' : 'DRAFT')) as Listing['status']
						}
					: l
			);
			toast.success(
				show
					? `“${listing.productName}” is now listed on your public page.`
					: `“${listing.productName}” is hidden and saved as a draft.`
			);
		} catch (err: any) {
			toast.error(
				err?.message
					? `${err.message} You can also change this in the product editor.`
					: 'Could not update this listing. Try again, or change it in the product editor.'
			);
		} finally {
			busyListingId = null;
		}
	}

	async function copyLink() {
		if (!publicUrl) return;
		try {
			await navigator.clipboard.writeText(publicUrl);
			toast.success('Public profile link copied.');
		} catch (err) {
			reportNonFatal('vendor-settings:copy-public-link', err);
			toast.error("Couldn't copy the link. Select it in the box and copy it manually.");
		}
	}

	function selectAll(event: FocusEvent) {
		(event.currentTarget as HTMLInputElement).select();
	}
</script>

<section class="w-full max-w-5xl space-y-6">
	<!-- Header -->
	<header>
		<h1 class="text-lg font-bold tracking-tight text-[#17161E] sm:text-xl">Public Vendor Profile</h1>
		<p class="mt-1 max-w-xl text-sm text-[#6B6878]">
			This is how organizers and guests see your business on Rondwell.
		</p>
	</header>

	{#if loadingProfile}
		<div class="grid animate-pulse gap-4 lg:grid-cols-[1.1fr_1fr]" aria-hidden="true">
			<div class="h-72 rounded-2xl bg-gray-100"></div>
			<div class="h-72 rounded-2xl bg-gray-100"></div>
		</div>
		<p class="sr-only" role="status">Loading your public profile…</p>
	{:else if profileError}
		<InlineRetry
			message="We couldn't load your vendor profile."
			detail={profileError}
			onRetry={loadProfile}
		/>
	{:else}
		<div class="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
			<!-- Preview card (real profile data) -->
			<article
				class="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)]"
				aria-label="Preview of your public page"
			>
				<div class="relative h-36 bg-gradient-to-br from-purple-50 to-pink-50 sm:h-40">
					{#if coverImageUrl}
						<img src={coverImageUrl} alt="" class="h-full w-full object-cover" />
					{/if}
					<div
						class="absolute -bottom-8 left-4 h-16 w-16 overflow-hidden rounded-2xl border-4 border-white bg-white shadow-md"
					>
						{#if logoUrl}
							<img src={logoUrl} alt="" class="h-full w-full object-cover" />
						{:else}
							<div
								class="flex h-full w-full items-center justify-center bg-gray-50 text-xl font-bold text-gray-300"
								aria-hidden="true"
							>
								{(businessName || '?')[0].toUpperCase()}
							</div>
						{/if}
					</div>
				</div>
				<div class="space-y-2 px-4 pt-10 pb-4">
					<h2 class="text-lg font-bold text-[#17161E]">{businessName || 'Your business name'}</h2>
					<div class="flex flex-wrap items-center gap-2 text-xs text-[#6B6878]">
						{#if businessType}
							<span class="rounded-full bg-purple-50 px-2.5 py-1 font-medium text-purple-700">{businessType}</span>
						{/if}
						{#if businessLocation}
							<span class="inline-flex items-center gap-1">
								<Icon icon="mdi:map-marker-outline" class="h-4 w-4" />{businessLocation}
							</span>
						{/if}
						{#if !loadingListings && !listingsError}
							<span>{shownCount} listing{shownCount === 1 ? '' : 's'} shown</span>
						{/if}
					</div>
					{#if businessDescription}
						<p class="line-clamp-3 text-sm leading-relaxed text-[#3C3B47]">{businessDescription}</p>
					{:else}
						<p class="text-sm text-[#6B6878]">
							No business description yet. Add one on the Business Details tab so visitors know what you do.
						</p>
					{/if}
				</div>
			</article>

			<!-- Link + visibility facts -->
			<aside
				class="space-y-4 rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-5"
			>
				<div>
					<h3 id="vendor-public-url-label" class="text-sm font-semibold text-[#17161E]">Your public page link</h3>
					{#if publicUrl}
						<div class="mt-2 flex flex-col gap-2 sm:flex-row">
							<input
								type="text"
								readonly
								value={publicUrl}
								aria-labelledby="vendor-public-url-label"
								on:focus={selectAll}
								class="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gray-200 bg-[#F4F5F6] px-3 text-base text-[#17161E] sm:text-sm"
							/>
							<button
								type="button"
								on:click={copyLink}
								class="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-[#17161E] transition hover:bg-gray-50"
							>
								<Icon icon="mdi:content-copy" class="h-4 w-4" /> Copy
							</button>
						</div>
						<a
							href={publicPath}
							target="_blank"
							rel="noopener noreferrer"
							class="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-4 text-sm font-semibold text-white transition hover:bg-[#513BE2] sm:w-auto"
						>
							<Icon icon="mdi:open-in-new" class="h-4 w-4" /> View my public profile
						</a>
						{#if !isPublicProfile}
							<p class="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
								<Icon icon="mdi:alert-circle-outline" class="mt-px h-4 w-4 shrink-0" />
								<span>Your page is not public yet, so visitors who open this link see “Vendor not found”.</span>
							</p>
						{/if}
					{:else}
						<p class="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
							<Icon icon="mdi:alert-circle-outline" class="mt-px h-4 w-4 shrink-0" />
							<span>Your public page link hasn't been generated yet, so there is nothing to share.</span>
						</p>
					{/if}
				</div>

				<div class="border-t border-gray-100 pt-4">
					<h3 class="text-sm font-semibold text-[#17161E]">Contact details on your page</h3>
					<p class="mt-1 text-xs leading-relaxed text-[#6B6878]">
						Your contact email, phone and website appear on your page whenever they are filled in on the
						Business Details tab. Clear a field there to hide it.
					</p>
					<p class="mt-1.5 text-xs font-medium text-[#3C3B47]">
						{contactShown.length > 0 ? `Shown now: ${contactShown.join(', ')}` : 'Shown now: none'}
					</p>
					{#if onOpenBusinessDetails}
						<button
							type="button"
							on:click={() => onOpenBusinessDetails?.()}
							class="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-1 text-sm font-semibold text-[#513BE2] hover:underline"
						>
							Edit business details <Icon icon="mdi:chevron-right" class="h-4 w-4" />
						</button>
					{/if}
				</div>

				<div class="border-t border-gray-100 pt-4">
					<h3 class="text-sm font-semibold text-[#17161E]">Customer reviews</h3>
					<p class="mt-1 text-xs leading-relaxed text-[#6B6878]">
						Rondwell doesn't collect vendor reviews yet, so there are none to show or hide on your page.
					</p>
				</div>
			</aside>
		</div>
	{/if}

	<!-- Listings shown on the public page -->
	<section
		class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
		aria-labelledby="vendor-listings-title"
	>
		<div class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
			<div class="min-w-0">
				<h2 id="vendor-listings-title" class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">
					Listings on your page
				</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
					Choose which products and services visitors can see. Each switch saves straight away; hidden
					listings are kept as drafts, the same as unticking “Make publicly visible” in the product editor.
				</p>
			</div>
			<a
				href="/vendor/products"
				class="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 px-4 text-sm font-semibold text-[#17161E] transition hover:bg-gray-50"
			>
				<Icon icon="mdi:package-variant-closed" class="h-4 w-4" /> Manage products
			</a>
		</div>

		{#if loadingListings}
			<div class="space-y-2.5" aria-hidden="true">
				{#each [1, 2, 3] as row (row)}
					<div class="flex animate-pulse items-center gap-3 rounded-xl border border-gray-100 p-3">
						<div class="h-12 w-12 rounded-lg bg-gray-200"></div>
						<div class="flex-1 space-y-1.5">
							<div class="h-3.5 w-40 rounded bg-gray-200"></div>
							<div class="h-3 w-24 rounded bg-gray-100"></div>
						</div>
						<div class="h-6 w-11 rounded-full bg-gray-200"></div>
					</div>
				{/each}
			</div>
		{:else if listingsError}
			<InlineRetry
				message="We couldn't load your products."
				detail={listingsError}
				onRetry={loadListings}
			/>
		{:else if activeListings.length === 0}
			<div
				class="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] px-4 py-8 text-center"
			>
				<Icon icon="mdi:package-variant" class="mb-1.5 text-3xl text-gray-300" />
				<p class="text-sm font-medium text-[#17161E]">No products or services yet</p>
				<p class="mt-0.5 max-w-xs text-xs text-[#6B6878]">
					Add one on the Products page and it can be listed on your public page.
				</p>
			</div>
		{:else}
			<ul class="divide-y divide-gray-100 rounded-xl border border-gray-200/80">
				{#each activeListings as listing (listing._id)}
					{@const shown = isShown(listing)}
					<li class="flex items-center gap-3 px-3 py-2.5">
						<div class="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-50">
							{#if listing.imageUrl}
								<img src={listing.imageUrl} alt="" class="h-full w-full object-cover" />
							{:else}
								<div class="flex h-full w-full items-center justify-center text-gray-300" aria-hidden="true">
									<Icon icon="mdi:package-variant-closed" class="h-5 w-5" />
								</div>
							{/if}
						</div>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-[#17161E]">{listing.productName}</p>
							<p class="text-xs {shown ? 'text-emerald-700' : 'text-[#6B6878]'}">
								{shown ? 'Listed on your page' : listing.status === 'DRAFT' ? 'Hidden · draft' : 'Hidden'}
							</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={shown}
							aria-label="List {listing.productName} on your public page"
							disabled={busyListingId !== null}
							on:click={() => toggleListing(listing)}
							class="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if busyListingId === listing._id}
								<Icon icon="mdi:loading" class="h-5 w-5 animate-spin text-[#513BE2]" />
							{:else}
								<span
									class="relative inline-flex h-6 w-11 items-center rounded-full transition-colors {shown
										? 'bg-[#513BE2]'
										: 'bg-gray-300'}"
									aria-hidden="true"
								>
									<span
										class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform {shown
											? 'translate-x-6'
											: 'translate-x-1'}"
									></span>
								</span>
							{/if}
						</button>
					</li>
				{/each}
			</ul>
			<p class="mt-3 flex items-start gap-1.5 text-xs text-[#6B6878]">
				<Icon icon="mdi:information-outline" class="mt-px h-4 w-4 shrink-0" />
				<span>
					Your public page is cached, so changes can take up to an hour to appear there.
					{#if archivedCount > 0}
						{archivedCount} archived listing{archivedCount === 1 ? ' is' : 's are'} never shown.
					{/if}
				</span>
			</p>
		{/if}
	</section>
</section>
