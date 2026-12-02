<script lang="ts">
	import type {
		CommunityPoll,
		CommunityPost,
		CommunitySettings
	} from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import CommunityPollCard from './CommunityPollCard.svelte';
	import CommunityPostCard from './CommunityPostCard.svelte';

	interface Props {
		posts?: CommunityPost[];
		polls?: CommunityPoll[];
		settings?: CommunitySettings;
		loading?: boolean;
		loadingMore?: boolean;
		hasMore?: boolean;
		isAuthenticated?: boolean;
		canPost?: boolean;
		canModerate?: boolean;
		currentUserId?: string;
		currentUserName?: string;
		currentUserAvatar?: string;
		roomName?: string;
		themeColor?: Color;
		authRedirectUrl?: string;
		onLoadMore?: () => void;
		onOpenPost?: (post: CommunityPost) => void;
		onLike?: (post: CommunityPost) => void;
		onVotePost?: (post: CommunityPost, direction: 'UPVOTE' | 'DOWNVOTE') => void;
		onPin?: (post: CommunityPost) => void;
		onDeletePost?: (post: CommunityPost) => void;
		onReportPost?: (post: CommunityPost) => void;
		onMuteUser?: (post: CommunityPost) => void;
		onVotePoll?: (pollId: string, optionId: string) => void | Promise<void>;
		onDeletePoll?: (pollId: string) => void | Promise<void>;
		onOpenComposer?: () => void;
		onOpenComposerWithType?: (type: 'DISCUSSION' | 'THREAD' | 'ANNOUNCEMENT') => void;
		onOpenPollComposer?: () => void;
		onHashtagClick?: (tag: string) => void;
	}

	let {
		posts = [],
		polls = [],
		settings = {
			allowPosts: true,
			allowComments: true,
			allowReactions: true,
			allowPolls: false,
			allowPrivateChat: false,
			allowFileSharing: false,
			allowUpvoteDownvote: false
		},
		loading = false,
		loadingMore = false,
		hasMore = false,
		isAuthenticated = false,
		canPost = true,
		canModerate = false,
		currentUserId = '',
		currentUserName = 'Member',
		currentUserAvatar = '',
		roomName = 'this space',
		themeColor = DEFAULT_THEME,
		authRedirectUrl = '/auth',
		onLoadMore,
		onOpenPost,
		onLike,
		onVotePost,
		onPin,
		onDeletePost,
		onReportPost,
		onMuteUser,
		onVotePoll,
		onDeletePoll,
		onOpenComposer,
		onOpenComposerWithType,
		onOpenPollComposer,
		onHashtagClick
	}: Props = $props();

	function openComposerFor(type?: 'DISCUSSION' | 'THREAD' | 'ANNOUNCEMENT') {
		if (type && onOpenComposerWithType) {
			onOpenComposerWithType(type);
		} else {
			onOpenComposer?.();
		}
	}

	const userInitial = $derived((currentUserName?.trim()?.charAt(0) || 'M').toUpperCase());

	const sortedPosts = $derived(
		[...posts].sort((a, b) => {
			if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
			return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
		})
	);
</script>

<div class="space-y-4">
	<!-- Action bar / guest sign-in prompt -->
	{#if !isAuthenticated}
		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4"
			style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
		>
			<div class="flex items-center gap-2.5 text-xs sm:text-sm" style="color: {themeColor.lightText};">
				<Icon icon="mdi:account-circle-outline" width="20" style="color: {themeColor.button};" />
				<span>Sign in to post, react, vote on polls, or join the conversation.</span>
			</div>
			<a
				href={authRedirectUrl}
				class="inline-flex min-h-[38px] items-center rounded-xl px-4 py-2 text-xs font-semibold no-underline transition-opacity hover:opacity-90"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				Sign In
			</a>
		</div>
	{:else if canPost || (settings.allowPolls && onOpenPollComposer) || canModerate}
		<div
			class="rounded-2xl border p-3.5 shadow-xs sm:p-4"
			style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
		>
			{#if canPost && (onOpenComposer || onOpenComposerWithType)}
				<div class="flex items-center gap-3">
					{#if currentUserAvatar}
						<img
							src={currentUserAvatar}
							alt={currentUserName}
							class="h-10 w-10 flex-shrink-0 rounded-full object-cover ring-1 ring-black/10"
						/>
					{:else}
						<div
							class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold"
							style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
						>
							{userInitial}
						</div>
					{/if}
					<button
						type="button"
						onclick={() => openComposerFor()}
						class="flex min-h-[42px] min-w-0 flex-1 items-center rounded-full border px-4 py-2 text-left text-xs transition hover:opacity-85 sm:text-sm"
						style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.lightText};"
					>
						<span class="truncate">Share an update, question, or thread in {roomName}...</span>
					</button>
					<button
						type="button"
						onclick={() => openComposerFor()}
						class="hidden min-h-[40px] flex-shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-transform hover:-translate-y-0.5 sm:inline-flex"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						<Icon icon="solar:pen-new-square-linear" width="16" /> New Post
					</button>
				</div>
			{/if}

			<div class="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pt-1">
				{#if canPost && (onOpenComposer || onOpenComposerWithType)}
					<button
						type="button"
						onclick={() => openComposerFor('THREAD')}
						class="inline-flex min-h-[34px] flex-shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
						style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<span>🗣️</span> Thread
					</button>
					<button
						type="button"
						onclick={() => openComposerFor('DISCUSSION')}
						class="inline-flex min-h-[34px] flex-shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
						style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<span>💬</span> Discussion
					</button>
					{#if canModerate}
						<button
							type="button"
							onclick={() => openComposerFor('ANNOUNCEMENT')}
							class="inline-flex min-h-[34px] flex-shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
							style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
						>
							<span>📢</span> Announcement
						</button>
					{/if}
				{/if}

				{#if (settings.allowPolls || canModerate) && onOpenPollComposer}
					<button
						type="button"
						onclick={() => onOpenPollComposer?.()}
						class="inline-flex min-h-[34px] flex-shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
						style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<Icon icon="mdi:poll" width="15" /> Create Poll
					</button>
				{/if}

				{#if canPost && (onOpenComposer || onOpenComposerWithType)}
					<button
						type="button"
						onclick={() => openComposerFor()}
						class="ml-auto inline-flex min-h-[34px] flex-shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold sm:hidden"
						style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					>
						<Icon icon="solar:pen-new-square-linear" width="14" /> Post
					</button>
				{/if}
			</div>
		</div>
	{/if}

	<!-- Polls section -->
	{#if (settings.allowPolls || polls.length > 0) && polls.length > 0}
		<div class="space-y-3">
			{#each polls as poll (poll._id)}
				<CommunityPollCard
					{poll}
					{currentUserId}
					{isAuthenticated}
					canManage={canModerate}
					{themeColor}
					onVote={onVotePoll}
					onDelete={onDeletePoll}
				/>
			{/each}
		</div>
	{/if}

	<!-- Posts list -->
	{#if loading}
		<div class="space-y-4">
			{#each [1, 2, 3] as n (n)}
				<div
					class="h-36 animate-pulse rounded-2xl"
					style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
				></div>
			{/each}
		</div>
	{:else if sortedPosts.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-12 text-center"
			style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
		>
			<div
				class="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl shadow-xs"
				style="background-color: {themeColor.smallCover};"
			>
				💬
			</div>
			<div>
				<p class="text-sm font-semibold" style="color: {themeColor.text};">No conversations in {roomName} yet</p>
				<p class="mt-1 text-xs" style="color: {themeColor.lightText};">
					{canPost
						? 'Kick off the space with a question, thread, or poll for members.'
						: 'Posts are currently view-only in this space.'}
				</p>
			</div>
			{#if isAuthenticated && canPost && (onOpenComposer || onOpenComposerWithType)}
				<button
					type="button"
					onclick={() => openComposerFor()}
					class="mt-1 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition hover:opacity-90"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				>
					<Icon icon="solar:pen-new-square-linear" width="15" /> Start First Conversation
				</button>
			{/if}
		</div>
	{:else}
		<div class="flex flex-col gap-4">
			{#each sortedPosts as post (post._id)}
				<CommunityPostCard
					{post}
					{settings}
					{currentUserId}
					{canModerate}
					{isAuthenticated}
					compact={true}
					{themeColor}
					onOpen={onOpenPost}
					onLike={onLike}
					onVote={onVotePost}
					onPin={onPin}
					onDelete={onDeletePost}
					onReport={onReportPost}
					onMuteAuthor={onMuteUser}
					{onHashtagClick}
				/>
			{/each}
		</div>

		{#if hasMore && onLoadMore}
			<div class="flex justify-center pt-2">
				<button
					type="button"
					disabled={loadingMore}
					onclick={() => onLoadMore?.()}
					class="inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-5 py-2 text-xs font-semibold transition-opacity hover:opacity-85 disabled:opacity-50"
					style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
				>
					{#if loadingMore}
						<Icon icon="mdi:loading" class="animate-spin" width="16" /> Loading…
					{:else}
						Load more posts
					{/if}
				</button>
			</div>
		{/if}
	{/if}
</div>
