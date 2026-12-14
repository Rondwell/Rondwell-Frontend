<script lang="ts">
	import { browser } from '$app/environment';
	import {
		addSubscriberTag,
		getSubscriberDetail,
		removeSubscriberTag,
		resendSubscriptionConfirmation
	} from '$lib/services/collection.services';
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { toast } from '$lib/stores/toast.store';
	import { clickOutside } from '$lib/utils/constant';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';
	import CreateSubscriberTagModal from './components/CreateSubscriberTagModal.svelte';
	import SubscriberModal from './components/SubscriberModal.svelte';

	export let subscriber: any;
	export let collectionId = '';
	/** Whether the list this panel was opened from has a row above / below this one. */
	export let hasPrevious = false;
	export let hasNext = false;
	const dispatch = createEventDispatcher();
	let openSubscriberModal = false;
	let showCreateTagModal = false;
	let resending = false;
	let resendSuccess = '';

	let detailLoading = true;
	/** Set when the activity lookup failed — never rendered as "0 events". */
	let detailError = '';
	let detailEvents: any[] = [];
	let stats = { eventsCount: 0, checkInsCount: 0, revenue: 0 };

	// Reload when the panel is pointed at another subscriber (previous / next).
	let loadedFor: string | null = null;
	let requestSeq = 0;
	$: subscriberKey = String(subscriber?.id ?? subscriber?._id ?? '');
	$: if (browser && subscriberKey !== loadedFor) {
		loadedFor = subscriberKey;
		openSubscriberModal = false;
		showCreateTagModal = false;
		resendSuccess = '';
		loadDetail();
	}

	async function loadDetail() {
		const subId = subscriber?.id ?? subscriber?._id;
		const colId = collectionId || subscriber?.collectionId;
		const seq = ++requestSeq;
		detailError = '';
		detailEvents = [];
		stats = { eventsCount: 0, checkInsCount: 0, revenue: 0 };
		if (!colId || !subId) {
			detailLoading = false;
			return;
		}
		detailLoading = true;
		try {
			const result = await getSubscriberDetail(colId, subId);
			// A newer subscriber was opened while this request was in flight.
			if (seq !== requestSeq) return;
			if (result?.events) detailEvents = result.events;
			if (result?.stats) stats = result.stats;
			if (result?.subscriber) {
				subscriber = {
					...subscriber,
					tags: result.subscriber.tags ?? subscriber.tags ?? [],
					verificationStatus:
						result.subscriber.verificationStatus ?? subscriber.verificationStatus ?? 'ACTIVE',
					events: detailEvents,
					eventsCount: stats.eventsCount,
					checkIns: stats.checkInsCount,
					revenue: stats.revenue
				};
			}
		} catch (e) {
			if (seq !== requestSeq) return;
			reportNonFatal('collection-people:subscriber-detail', e, {
				collectionId: colId,
				subscriberId: subId
			});
			detailError = "Couldn't load this subscriber's events and payments.";
		} finally {
			if (seq === requestSeq) detailLoading = false;
		}
	}

	function close() {
		dispatch('close');
	}

	/** Escape collapses the actions menu first, then closes the panel. */
	function handleEscape() {
		if (openSubscriberModal) {
			openSubscriberModal = false;
			return;
		}
		close();
	}

	async function handleTagAssigned(e: CustomEvent<{ tagName: string }>) {
		const subId = subscriber?.id ?? subscriber?._id;
		if (!subId || !collectionId) return;
		try {
			await addSubscriberTag(collectionId, subId, e.detail.tagName);
			if (!subscriber.tags?.includes(e.detail.tagName)) {
				subscriber.tags = [...(subscriber.tags || []), e.detail.tagName];
			}
			subscriber = subscriber;
		} catch (err: any) {
			toast.error(err?.message || `Couldn't add the “${e.detail.tagName}” tag.`);
		}
	}

	async function handleRemoveTag(tagName: string) {
		const subId = subscriber?.id ?? subscriber?._id;
		if (!subId || !collectionId) return;
		try {
			await removeSubscriberTag(collectionId, subId, tagName);
			subscriber.tags = (subscriber.tags || []).filter((t: string) => t !== tagName);
			subscriber = subscriber;
		} catch (e: any) {
			toast.error(e?.message || `Couldn't remove the “${tagName}” tag.`);
		}
	}

	function handleSubscriberAction() {
		dispatch('close');
		dispatch('refresh');
	}

	async function handleResendConfirmation() {
		const subId = subscriber?.id ?? subscriber?._id;
		if (!subId || !collectionId || resending) return;
		resending = true;
		resendSuccess = '';
		try {
			await resendSubscriptionConfirmation(collectionId, subId);
			resendSuccess = 'Confirmation email sent';
			subscriber.verificationStatus = 'PENDING_VERIFICATION';
			subscriber = subscriber;
			setTimeout(() => {
				resendSuccess = '';
			}, 3000);
		} catch (e: any) {
			toast.error(e?.message || "Couldn't resend the confirmation email.");
		} finally {
			resending = false;
		}
	}
</script>

<div
	use:modal={{ onClose: handleEscape }}
	class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 backdrop-blur-sm lg:inset-y-0 lg:justify-end lg:pr-10"
	role="dialog"
	aria-modal="true"
	aria-labelledby="subscriber-detail-title"
>
	<button
		type="button"
		data-modal-backdrop
		tabindex="-1"
		aria-label="Close dialog"
		class="fixed inset-0 cursor-default"
		on:click={close}
	></button>
	<div
		class="relative z-10 flex max-h-[70vh] w-full max-w-lg flex-col rounded-md bg-[#F8F9F9] shadow-lg lg:w-lg lg:max-w-none lg:shadow-none"
	>
		<div class="flex items-center justify-between border-b border-gray-200 px-6 py-4">
			<button
				type="button"
				aria-label="Close"
				class="-ml-3 flex min-h-[44px] min-w-[44px] items-center justify-center"
				on:click={close}
			>
				<svg width="16" height="15" viewBox="0 0 16 15" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
					<rect y="12.8203" width="9.9258" height="1.96151" rx="0.980754" transform="rotate(-45 0 12.8203)" fill="#68696B" />
					<rect x="1.38867" width="10.0318" height="1.96151" rx="0.980754" transform="rotate(45 1.38867 0)" fill="#68696B" />
					<rect x="7.10547" y="12.8203" width="9.9258" height="1.96151" rx="0.980754" transform="rotate(-45 7.10547 12.8203)" fill="#68696B" />
					<rect x="8.49414" width="10.0318" height="1.96151" rx="0.980754" transform="rotate(45 8.49414 0)" fill="#68696B" />
				</svg>
			</button>
			<!-- Step through the subscriber list this panel was opened from. -->
			<div class="flex gap-2">
				<button
					type="button"
					aria-label="Next subscriber"
					disabled={!hasNext}
					on:click={() => dispatch('next')}
					class="bg-[#F5F5F5] p-1 text-[#68696B] disabled:cursor-not-allowed disabled:opacity-40"
				>
					<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
						<path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
					</svg>
				</button>
				<button
					type="button"
					aria-label="Previous subscriber"
					disabled={!hasPrevious}
					on:click={() => dispatch('previous')}
					class="bg-[#F5F5F5] p-1 text-[#68696B] disabled:cursor-not-allowed disabled:opacity-40"
				>
					<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 -rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true">
						<path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
					</svg>
				</button>
			</div>
		</div>

		<div class="custom-scrollbar flex-1 overflow-y-auto px-5">
			<header class="flex w-full justify-between py-4">
				<div class="flex w-full items-center justify-between">
					<div class="flex items-center gap-2">
						<img src="/rondwell-attendee.png" alt="" class="h-10 w-10 rounded-full" />
						<div>
							<p id="subscriber-detail-title" class="font-semibold text-gray-900">
								{subscriber.name || 'Anonymous'}
							</p>
							<p class="text-xs text-[#828486]">{subscriber.email}</p>
						</div>
					</div>
					<div>
						<div class="relative w-full md:w-fit" use:clickOutside={() => { openSubscriberModal = false; }}>
							<button
								type="button"
								aria-label="Actions for {subscriber.name || subscriber.email || 'this subscriber'}"
								aria-haspopup="true"
								aria-expanded={openSubscriberModal}
								class="min-h-[44px] min-w-[44px] text-gray-500 hover:text-gray-700"
								on:click={() => { openSubscriberModal = !openSubscriberModal; }}>...</button
							>
							<SubscriberModal bind:open={openSubscriberModal} {subscriber} {collectionId} on:removed={handleSubscriberAction} on:blocked={handleSubscriberAction} />
						</div>
					</div>
				</div>
			</header>

			{#if detailLoading}
				<section class="flex flex-col gap-4 border-b pb-4">
					<div class="flex gap-4">
						{#each [1, 2, 3, 4] as _}
							<div class="h-10 w-20 animate-pulse rounded bg-gray-200"></div>
						{/each}
					</div>
					<div class="flex gap-2">
						<div class="h-7 w-20 animate-pulse rounded-full bg-gray-200"></div>
						<div class="h-7 w-16 animate-pulse rounded-full bg-gray-200"></div>
					</div>
				</section>
			{:else}
				<section class="flex flex-col gap-4 border-b pb-4">
					<div class="flex gap-4 text-sm text-[#131517]">
						<div class="border-r pr-2">
							<p class="text-xs">Joined On</p>
							<p class="font-medium text-[#000]">{subscriber.joinedAt}</p>
						</div>
						<div class="border-r pr-2">
							<p class="text-xs"># Events</p>
							<p class="font-medium text-[#000]">{detailError ? '—' : stats.eventsCount}</p>
						</div>
						<div class="border-r pr-2">
							<p class="text-xs"># Check Ins</p>
							<p class="font-medium text-[#000]">{detailError ? '—' : stats.checkInsCount}</p>
						</div>
						<div class="pr-2">
							<p class="text-xs">Revenue</p>
							<p class="font-medium text-[#000]">
								{detailError
									? '—'
									: `₦${stats.revenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
							</p>
						</div>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							class="flex items-center rounded-2xl bg-[#EFEFEF] px-2 py-0.5 text-xs text-[#A0A1A3] transition hover:bg-gray-200"
							on:click={() => (showCreateTagModal = true)}
						>
							<Icon icon="mdi:plus" class="text-lg" /> Add Tag
						</button>
						{#if subscriber.verificationStatus === 'PENDING_VERIFICATION'}
							<span class="rounded-full bg-yellow-100 px-3 py-1 text-xs font-medium text-yellow-700">Pending Verification</span>
							<button
								type="button"
								on:click={handleResendConfirmation}
								disabled={resending}
								class="flex items-center gap-1 rounded-full bg-[#EFEFEF] px-2.5 py-1 text-xs text-[#616265] transition hover:bg-gray-200 disabled:opacity-50"
							>
								<Icon icon="mdi:email-send-outline" class="text-sm" />
								{resending ? 'Sending...' : 'Resend Email'}
							</button>
						{:else if subscriber.verificationStatus === 'EXPIRED'}
							<span class="rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-600">Expired</span>
							<button
								type="button"
								on:click={handleResendConfirmation}
								disabled={resending}
								class="flex items-center gap-1 rounded-full bg-[#EFEFEF] px-2.5 py-1 text-xs text-[#616265] transition hover:bg-gray-200 disabled:opacity-50"
							>
								<Icon icon="mdi:email-send-outline" class="text-sm" />
								{resending ? 'Sending...' : 'Resend Email'}
							</button>
						{:else}
							<span class="rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700">Active</span>
						{/if}
						{#if resendSuccess}
							<span class="text-xs text-green-600" role="status">{resendSuccess}</span>
						{/if}
						{#each subscriber.tags ?? [] as tag}
							<span
								class="inline-flex items-center rounded-[22px] bg-[#F4ECDA] py-1 pl-2.5 pr-1 text-xs font-medium text-[#D79B1B]"
							>
								{tag}
								<button
									type="button"
									class="ml-1 rounded-full px-1 font-semibold hover:bg-[#EADFC4]"
									aria-label="Remove the {tag} tag"
									on:click={() => handleRemoveTag(tag)}>×</button
								>
							</span>
						{/each}
					</div>
				</section>
			{/if}

			<div class="border-b py-6">
				<h2 class="mb-2 text-sm font-semibold">Events</h2>
				{#if detailLoading}
					<div class="h-16 w-full animate-pulse rounded bg-gray-200"></div>
				{:else if detailError}
					<InlineRetry message={detailError} onRetry={loadDetail} />
				{:else if detailEvents.length > 0}
					<div class="space-y-3">
						{#each detailEvents as event}
							{@const isGoing = event.status === 'ATTENDING' || event.status === 'CHECKED_IN'}
							<div class="flex items-center justify-between rounded-lg border bg-white p-3">
								<div>
									<p class="text-sm font-medium">{event.title}</p>
									<p class="text-xs text-gray-400">
										{event.startDateTime ? new Date(event.startDateTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''}
										{event.startDateTime ? ', ' + new Date(event.startDateTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}
									</p>
								</div>
								<span class="rounded-full px-2 py-1 text-xs font-medium {isGoing ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}">
									{isGoing ? 'Going' : event.status === 'PENDING' ? 'Pending' : 'Not Going'}
								</span>
							</div>
						{/each}
					</div>
				{:else}
					<p class="text-sm text-gray-400">No events attended.</p>
				{/if}
			</div>

			<section class="py-6">
				<h2 class="mb-2 text-sm font-semibold">Payments</h2>
				{#if detailError}
					<p class="text-sm text-gray-400">Unavailable until the activity above loads.</p>
				{:else if stats.revenue > 0}
					<p class="text-sm font-medium text-gray-900">Total Paid: ₦{stats.revenue.toLocaleString()}</p>
				{:else}
					<p class="text-sm text-gray-400">This member hasn't paid you, yet.</p>
				{/if}
			</section>
		</div>
	</div>
</div>

<CreateSubscriberTagModal bind:open={showCreateTagModal} {collectionId} on:tagAssigned={handleTagAssigned} />
