<script lang="ts">
	import type { StandaloneCommunity } from '$lib/services/community.services';
	import type { PublicEventFeatures } from '$lib/services/event.services';
	import type { Color } from '$lib/utils/colors';
	import { stripTagsForPreview } from '$lib/utils/textPreview';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import OrganiserList from './OrganiserList.svelte';
	import PromoterCard from './PromoterCard.svelte';

	export let event: any;
	export let eventId: string;
	export let collectionInfo: any = null;
	export let linkedCommunities: StandaloneCommunity[] = [];
	/** P1-10 — the community-links lookup failed; show Retry instead of nothing. */
	export let linkedCommunitiesError = false;
	export let onRetryLinkedCommunities: (() => void | Promise<unknown>) | null = null;
	export let features: PublicEventFeatures | null = null;
	export let organizerProfile: any = null;
	export let organizers: any[] = [];
	export let organizerEmail: string = '';
	export let showAttendingSection: boolean = true;
	export let showAttendeeCount: boolean = true;
	export let showAttendeeNames: boolean = false;
	export let attendeeCount: number = 0;
	export let attendingNames: string = '';
	export let remainingCount: number = 0;
	export let themeColor: Color;
	export let eventSubscribing: boolean = false;
	export let onSubscribeClick: () => void = () => {};
</script>

{#if collectionInfo}
	<div class="rounded-2xl p-4" style="background-color: {themeColor.cover};">
		<div class="flex items-center justify-between gap-3">
			<div class="flex gap-3">
				<img
					src={collectionInfo.profilePictureUrl || '/tech-icon.svg'}
					alt=""
					class="size-9 rounded-[9px] object-cover"
					style="background-color: {themeColor.smallCover};"
					on:error={(e) => {
						(e.currentTarget as HTMLImageElement).src = '/tech-icon.svg';
					}}
				/>
				<div>
					<p class="text-xs" style="color: {themeColor.lightText};">Presented by</p>
					<a
						href={collectionInfo.slug
							? `/c/${collectionInfo.slug}`
							: `/collection/${collectionInfo._id}/events`}
						class="flex items-center gap-1 text-sm font-medium no-underline hover:underline"
						style="color: {themeColor.text};"
					>
						{collectionInfo.name}
						<svg width="8" height="8" viewBox="0 0 8 8" fill="none">
							<path
								d="M3 1l3 3-3 3"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</a>
				</div>
			</div>
			<button
				class="rounded-full px-3.5 py-2 text-sm font-normal transition-colors disabled:opacity-60"
				style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
				disabled={eventSubscribing}
				on:click={onSubscribeClick}
			>
				{eventSubscribing ? '...' : 'Subscribe'}
			</button>
		</div>
		{#if event?.description}
			<p class="mt-3 line-clamp-3 text-sm font-light leading-6" style="color: {themeColor.lightText};">
				{stripTagsForPreview(event.description)}
			</p>
		{/if}
	</div>
{/if}

{#if linkedCommunitiesError}
	<div class="mt-3">
		<InlineRetry
			compact
			message="Linked communities unavailable."
			onRetry={onRetryLinkedCommunities ?? undefined}
			{themeColor}
		/>
	</div>
{:else if linkedCommunities.length > 0}
	<div class="mt-3 space-y-2">
		{#each linkedCommunities as comm (comm._id)}
			<a
				href={`/communities/${comm.slug || comm._id}`}
				class="flex items-center justify-between gap-3 rounded-2xl p-3.5 no-underline transition hover:opacity-95"
				style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
			>
				<div class="flex min-w-0 items-center gap-3">
					{#if comm.avatarUrl}
						<img src={comm.avatarUrl} alt={comm.name} class="size-9 shrink-0 rounded-xl object-cover" />
					{:else}
						<div
							class="flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold"
							style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
						>
							{comm.name.charAt(0).toUpperCase()}
						</div>
					{/if}
					<div class="min-w-0">
						<p class="text-[11px]" style="color: {themeColor.lightText};">Part of Community</p>
						<p class="truncate text-sm font-semibold" style="color: {themeColor.text};">{comm.name}</p>
					</div>
				</div>
				<span
					class="shrink-0 rounded-full px-3 py-1 text-xs font-medium"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
				>
					Explore →
				</span>
			</a>
		{/each}
	</div>
{/if}

<PromoterCard
	{eventId}
	eventTitle={event?.title ?? ''}
	eventSlug={event?.customLinkSlug ?? ''}
	{themeColor}
	promoter={features?.promoter ?? null}
/>

<div class="mt-6 rounded-[16px] p-4" style="background-color: {themeColor.cover};">
	<h3
		class="mb-4 border-b pb-2 text-sm font-normal"
		style="color: {themeColor.lightText}; border-color: {themeColor.toggle};"
	>
		Organized By
	</h3>
	<div class="space-y-3">
		<OrganiserList
			organizerName={event?.eventOrganizerName ?? 'Organizer'}
			organizerAvatar={organizerProfile?.profilePictureUrl || '/john-avatar.svg'}
			organizerSocial={!!organizerProfile?.socialLinks && Object.values(organizerProfile.socialLinks).some(Boolean)}
			socialLinks={organizerProfile?.socialLinks ?? {}}
			iconColor={themeColor.text}
			iconBgColor={themeColor.cover}
		/>
		{#each organizers.filter((a) => a.displayName || a.email) as admin}
			<OrganiserList
				organizerName={admin.displayName ?? admin.email ?? 'Co-organizer'}
				organizerAvatar="/user1-icon.svg"
				organizerSocial={false}
				iconColor={themeColor.text}
				iconBgColor={themeColor.cover}
			/>
		{/each}
	</div>

	{#if showAttendingSection}
		<div class="mt-6">
			<h3
				class="mb-4 border-b pb-2 text-sm font-normal"
				style="color: {themeColor.lightText}; border-color: {themeColor.toggle};"
			>
				{#if showAttendeeCount}{attendeeCount} Attending{:else}Attending{/if}
			</h3>
			{#if showAttendeeCount && attendeeCount === 0}
				<p class="text-sm" style="color: {themeColor.lightText};">Be the first to register</p>
			{:else if showAttendeeNames}
				<div class="space-y-2">
					<p class="max-w-[334px] text-sm" style="color: {themeColor.lightText};">
						{attendingNames}{#if showAttendeeCount && remainingCount > 0} and {remainingCount} others{/if}
					</p>
				</div>
			{/if}
		</div>
	{/if}

	<div class="mt-6 flex flex-col space-y-2">
		<a
			href="mailto:{organizerEmail || 'info@rondwell.com'}"
			class="text-sm font-normal"
			style="color: {themeColor.lightText};"
		>
			Contact the Organizer
		</a>
		<a
			href="mailto:info@rondwell.com?subject=Report Event: {event?.title ?? 'Event'}"
			class="text-sm font-normal"
			style="color: {themeColor.lightText};"
		>
			Report Event
		</a>
	</div>

	{#if event?.category}
		<div
			class="mt-4 w-fit rounded-full border px-3 py-1.5 text-sm"
			style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
		>
			<span class="mr-1">#</span>{event.category}
		</div>
	{/if}
	{#if event?.tags?.length}
		<div class="mt-3 flex flex-wrap gap-2">
			{#each event.tags as tag}
				<div
					class="w-fit rounded-full border px-2 py-1 text-xs"
					style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
				>
					<span class="mr-1">#</span>{tag}
				</div>
			{/each}
		</div>
	{/if}
</div>
