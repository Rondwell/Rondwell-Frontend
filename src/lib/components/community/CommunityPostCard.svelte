<script lang="ts">
	import type { CommunityPost, CommunitySettings } from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import Icon from '@iconify/svelte';
	import GlassPopover from '../GlassPopover.svelte';
	import CommunityRichContent from './CommunityRichContent.svelte';

	interface Props {
		post: CommunityPost;
		settings?: CommunitySettings;
		currentUserId?: string;
		canModerate?: boolean;
		isAuthenticated?: boolean;
		compact?: boolean;
		themeColor?: Color;
		onOpen?: (post: CommunityPost) => void;
		onLike?: (post: CommunityPost) => void;
		onVote?: (post: CommunityPost, direction: 'UPVOTE' | 'DOWNVOTE') => void;
		onPin?: (post: CommunityPost) => void;
		onDelete?: (post: CommunityPost) => void;
		onReport?: (post: CommunityPost) => void;
		onMuteAuthor?: (post: CommunityPost) => void;
		onHashtagClick?: (tag: string) => void;
	}

	let {
		post,
		settings = {
			allowPosts: true,
			allowComments: true,
			allowReactions: true,
			allowPolls: false,
			allowPrivateChat: false,
			allowFileSharing: false,
			allowUpvoteDownvote: false
		},
		currentUserId = '',
		canModerate = false,
		isAuthenticated = false,
		compact = false,
		themeColor = DEFAULT_THEME,
		onOpen,
		onLike,
		onVote,
		onPin,
		onDelete,
		onReport,
		onMuteAuthor,
		onHashtagClick
	}: Props = $props();

	let menuOpen = $state(false);
	let menuBtnEl = $state<HTMLElement | null>(null);
	let lightboxImage = $state<{ src: string; alt: string } | null>(null);

	const isAuthor = $derived(!!currentUserId && post.authorId === currentUserId);
	const canDelete = $derived(canModerate || isAuthor);
	const liked = $derived(!!currentUserId && (post.likes ?? []).includes(currentUserId));
	const upvoted = $derived(!!currentUserId && (post.upvotes ?? []).includes(currentUserId));
	const downvoted = $derived(!!currentUserId && (post.downvotes ?? []).includes(currentUserId));
	const upvoteCount = $derived(post.upvoteCount ?? (post.upvotes?.length ?? 0));
	const downvoteCount = $derived(post.downvoteCount ?? (post.downvotes?.length ?? 0));
	const netVotes = $derived(upvoteCount - downvoteCount);

	function openLightbox(src: string, alt?: string) {
		if (!src) return;
		lightboxImage = { src, alt: alt || post.title || 'Community image' };
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && lightboxImage) {
			lightboxImage = null;
		}
	}

	function formatTimeAgo(dateStr: string): string {
		if (!dateStr) return '';
		const diff = Date.now() - new Date(dateStr).getTime();
		const mins = Math.floor(diff / 60000);
		if (mins < 1) return 'just now';
		if (mins < 60) return `${mins}m ago`;
		const hours = Math.floor(mins / 60);
		if (hours < 24) return `${hours}h ago`;
		return `${Math.floor(hours / 24)}d ago`;
	}

	function formatBytes(bytes?: number): string {
		if (!bytes) return '';
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<article
	class="relative overflow-hidden rounded-2xl transition-all hover:shadow-md"
	style="background-color: {themeColor.cover}; border: 1px solid {post.pinned || post.postType === 'ANNOUNCEMENT'
		? themeColor.button
		: themeColor.toggle}; {post.pinned || post.postType === 'ANNOUNCEMENT'
		? `border-top-width: 3px; border-top-color: ${themeColor.button};`
		: ''}"
>
	{#if post.mediaUrl}
		<button
			type="button"
			aria-label="Inspect post cover image"
			class="group relative block w-full overflow-hidden rounded-t-2xl bg-black/5"
			onclick={() => openLightbox(post.mediaUrl!, post.title)}
		>
			<img
				src={post.mediaUrl}
				alt={post.title}
				class="{compact ? 'max-h-[340px]' : 'max-h-[460px]'} w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
			/>
			<span class="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 backdrop-blur-xs transition-opacity group-hover:opacity-100">
				<Icon icon="mdi:magnify-plus-outline" width="14" /> Zoom
			</span>
		</button>
	{/if}

	<div class="p-4 sm:p-5">
		<!-- Header row -->
		<div class="mb-3 flex items-start justify-between gap-2">
			<div class="flex min-w-0 items-center gap-2.5">
				{#if post.authorAvatar}
					<img
						src={post.authorAvatar}
						alt={post.authorName}
						class="h-9 w-9 flex-shrink-0 rounded-full object-cover"
					/>
				{:else}
					<div
						class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold"
						style="background: linear-gradient(135deg, {themeColor.button}, {themeColor.toggle}); color: {themeColor.buttonText};"
					>
						{(post.authorName ?? 'U').charAt(0).toUpperCase()}
					</div>
				{/if}
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-1.5">
						<p class="truncate text-sm font-semibold" style="color: {themeColor.text};">
							{post.authorName || 'Attendee'}
						</p>
						{#if post.pinned}
							<span
								class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
								style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
							>
								<Icon icon="solar:pin-bold" width="11" /> Pinned
							</span>
						{/if}
						{#if post.postType === 'THREAD'}
							<span
								class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
								style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
							>
								🗣️ Thread
							</span>
						{:else if post.postType === 'ANNOUNCEMENT'}
							<span
								class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
								style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
							>
								📢 Announcement
							</span>
						{/if}
					</div>
					<p class="text-xs" style="color: {themeColor.lightText};">{formatTimeAgo(post.createdAt)}</p>
				</div>
			</div>

			<!-- Always-visible touch-friendly overflow actions via GlassPopover -->
			{#if canModerate || canDelete || isAuthenticated}
				<div class="relative flex-shrink-0">
					<button
						type="button"
						bind:this={menuBtnEl}
						aria-label="Post options"
						aria-expanded={menuOpen}
						onclick={() => (menuOpen = !menuOpen)}
						class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full transition-colors hover:bg-black/5"
						style="color: {themeColor.lightText};"
					>
						<Icon icon="mdi:dots-horizontal" width="18" />
					</button>
					<GlassPopover
						open={menuOpen}
						anchor={menuBtnEl}
						align="end"
						minWidth={190}
						maxWidth={240}
						offset={6}
						label="Post actions"
						onClose={() => (menuOpen = false)}
					>
						<div class="relative z-10 p-1.5">
							{#if canModerate && onPin}
								<button
									type="button"
									onclick={() => {
										menuOpen = false;
										onPin?.(post);
									}}
									class="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
								>
									<Icon icon={post.pinned ? 'solar:pin-bold' : 'solar:pin-linear'} width="16" class="text-[#513BE2]" />
									{post.pinned ? 'Unpin post' : 'Pin post'}
								</button>
							{/if}
							{#if isAuthenticated && !isAuthor && onReport}
								<button
									type="button"
									onclick={() => {
										menuOpen = false;
										onReport?.(post);
									}}
									class="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
								>
									<Icon icon="mdi:flag-outline" width="16" />
									Report post
								</button>
							{/if}
							{#if canModerate && !isAuthor && onMuteAuthor}
								<button
									type="button"
									onclick={() => {
										menuOpen = false;
										onMuteAuthor?.(post);
									}}
									class="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-amber-600 transition hover:bg-amber-50"
								>
									<Icon icon="mdi:volume-off" width="16" />
									Mute author
								</button>
							{/if}
							{#if canDelete && onDelete}
								<button
									type="button"
									onclick={() => {
										menuOpen = false;
										onDelete?.(post);
									}}
									class="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 transition hover:bg-red-50"
								>
									<Icon icon="solar:trash-bin-trash-linear" width="16" />
									Delete post
								</button>
							{/if}
						</div>
					</GlassPopover>
				</div>
			{/if}
		</div>

		<!-- Body -->
		{#if compact && onOpen}
			<button type="button" class="mb-2 block w-full text-left transition-opacity hover:opacity-80" onclick={() => onOpen?.(post)}>
				<h3 class="text-base font-bold leading-snug sm:text-[17px]" style="color: {themeColor.text};">
					{post.title}
				</h3>
			</button>
		{:else}
			<h2 class="mb-3 text-xl font-bold leading-snug" style="color: {themeColor.text};">
				{post.title}
			</h2>
		{/if}

		{#if post.content}
			<CommunityRichContent
				content={post.content}
				{themeColor}
				collapsed={compact}
				maxHeightPx={440}
				onImageClick={openLightbox}
				onExpand={onOpen ? () => onOpen?.(post) : undefined}
			/>
		{/if}

		<!-- Hashtags -->
		{#if (post.hashtags?.length ?? 0) > 0}
			<div class="mt-3 flex flex-wrap gap-1.5">
				{#each post.hashtags ?? [] as tag (tag)}
					<button
						type="button"
						onclick={() => onHashtagClick?.(tag)}
						class="rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-80"
						style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
					>
						#{tag}
					</button>
				{/each}
			</div>
		{/if}

		<!-- File attachments -->
		{#if (post.attachments?.length ?? 0) > 0 && (settings.allowFileSharing || !compact)}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each post.attachments ?? [] as att (`${att.url}-${att.fileName}`)}
					<a
						href={att.url}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex min-h-[36px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80"
						style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					>
						<Icon icon="mdi:paperclip" width="14" />
						<span class="max-w-[180px] truncate">{att.fileName}</span>
						{#if att.sizeBytes}
							<span style="color: {themeColor.lightText};">({formatBytes(att.sizeBytes)})</span>
						{/if}
					</a>
				{/each}
			</div>
		{/if}

		<!-- Action bar -->
		<div
			class="mt-4 flex flex-wrap items-center gap-3 border-t pt-3"
			style="border-color: {themeColor.toggle};"
		>
			{#if settings.allowReactions !== false}
				<button
					type="button"
					disabled={!isAuthenticated || !onLike}
					onclick={() => onLike?.(post)}
					class="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors hover:bg-black/5 disabled:opacity-50"
					style="color: {liked ? themeColor.button : themeColor.lightText};"
					aria-label="Like post"
				>
					<Icon icon={liked ? 'solar:heart-bold' : 'solar:heart-linear'} width="16" />
					<span>{(post.likes ?? []).length}</span>
				</button>
			{/if}

			{#if settings.allowUpvoteDownvote}
				<div
					class="inline-flex items-center rounded-xl border"
					style="border-color: {themeColor.toggle}; background-color: {themeColor.bg};"
				>
					<button
						type="button"
						disabled={!isAuthenticated || !onVote}
						onclick={() => onVote?.(post, 'UPVOTE')}
						class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-l-xl px-2 transition-colors hover:bg-black/5 disabled:opacity-50"
						style="color: {upvoted ? themeColor.button : themeColor.lightText};"
						aria-label="Upvote post"
					>
						<Icon icon="mdi:arrow-up-bold" width="16" />
					</button>
					<span class="px-1.5 text-xs font-semibold" style="color: {themeColor.text};">
						{netVotes}
					</span>
					<button
						type="button"
						disabled={!isAuthenticated || !onVote}
						onclick={() => onVote?.(post, 'DOWNVOTE')}
						class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-r-xl px-2 transition-colors hover:bg-black/5 disabled:opacity-50"
						style="color: {downvoted ? '#dc2626' : themeColor.lightText};"
						aria-label="Downvote post"
					>
						<Icon icon="mdi:arrow-down-bold" width="16" />
					</button>
				</div>
			{/if}

			{#if onOpen && compact}
				<button
					type="button"
					onclick={() => onOpen?.(post)}
					class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-black/5"
					style="border-color: {themeColor.toggle}; color: {themeColor.lightText};"
				>
					<Icon icon="solar:chat-round-line-linear" width="15" />
					<span>{post.commentCount ?? 0}</span>
				</button>
				<button
					type="button"
					onclick={() => onOpen?.(post)}
					class="ml-auto inline-flex min-h-[34px] items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-80"
					style="color: {themeColor.button};"
				>
					View thread
					<Icon icon="mdi:arrow-right" width="14" />
				</button>
			{:else}
				<span
					class="inline-flex min-h-[36px] items-center gap-1.5 px-2 py-1 text-xs font-medium"
					style="color: {themeColor.lightText};"
				>
					<Icon icon="solar:chat-round-line-linear" width="15" />
					<span>{post.commentCount ?? 0} {post.commentCount === 1 ? 'comment' : 'comments'}</span>
				</span>
			{/if}
		</div>
	</div>
</article>

{#if lightboxImage}
	<div
		use:portal
		class="fixed inset-0 z-[960] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-label="Image preview"
	>
		<button
			type="button"
			class="absolute inset-0"
			aria-label="Close image preview"
			onclick={() => (lightboxImage = null)}
		></button>
		<div class="relative z-10 flex max-h-[90vh] max-w-4xl flex-col items-center">
			<button
				type="button"
				onclick={() => (lightboxImage = null)}
				aria-label="Close preview"
				class="absolute -top-3 -right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#17161E] shadow-lg transition hover:scale-105"
			>
				<Icon icon="mdi:close" width="20" />
			</button>
			<img
				src={lightboxImage.src}
				alt={lightboxImage.alt}
				class="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl"
			/>
		</div>
	</div>
{/if}
