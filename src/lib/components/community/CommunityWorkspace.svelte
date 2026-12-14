<script lang="ts">
	import {
		addPostComment,
		connectFeed,
		createCommunityPost,
		createCommunityRoom,
		createRoomPoll,
		deleteCommunityComment,
		deleteCommunityPost,
		deleteCommunityRoom,
		deleteRoomPoll,
		getContextOverview,
		getPostComments,
		getRoomPolls,
		getRoomPostsPage,
		muteRoomUser,
		pinCommunityPost,
		reportChatMessage,
		reportCommunityPost,
		togglePostLike,
		updateCommunityRoom,
		voteCommunityPost,
		votePoll,
		type CommunityAccessGate,
		type CommunityAttachment,
		type CommunityComment,
		type CommunityContextType,
		type CommunityOverview,
		type CommunityPoll,
		type CommunityPost,
		type CommunityPostType,
		type CommunityRoom,
		type CommunityRoomType,
		type CommunitySettings,
		type CommunityViewerRole,
		type FeedConnectionStatus,
		type FeedEvent
	} from '$lib/services/community.services';
	import { authState, isAuthenticated } from '$lib/stores/auth.store';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import { onDestroy } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import CommunityFeed from './CommunityFeed.svelte';
	import CommunityLiveBadge from './CommunityLiveBadge.svelte';
	import CommunityPostCard from './CommunityPostCard.svelte';
	import CommunityRoomChat from './CommunityRoomChat.svelte';
	import CommunityRoomList from './CommunityRoomList.svelte';
	import CommunityRoomModal from './CommunityRoomModal.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import PollComposerModal from './PollComposerModal.svelte';
	import PostComposerModal from './PostComposerModal.svelte';
	import ReportModal from './ReportModal.svelte';

	interface Props {
		contextType?: CommunityContextType;
		contextId: string;
		initialRoomId?: string;
		mode?: 'participant' | 'organizer';
		themeColor?: Color;
		authRedirectUrl?: string;
		hideHeaderBanner?: boolean;
		onRequirePayment?: () => void;
	}

	let {
		contextType = 'EVENT',
		contextId,
		initialRoomId,
		mode = 'participant',
		themeColor = DEFAULT_THEME,
		authRedirectUrl = '/auth',
		hideHeaderBanner = false,
		onRequirePayment
	}: Props = $props();

	const DEFAULT_SETTINGS: CommunitySettings = {
		allowPosts: true,
		allowComments: true,
		allowReactions: true,
		allowPolls: false,
		allowPrivateChat: false,
		allowFileSharing: false,
		allowUpvoteDownvote: false
	};

	let enabled = $state(false);
	let community = $state<CommunityOverview['community']>(null);
	let globalSettings = $state<CommunitySettings>({ ...DEFAULT_SETTINGS });
	let rooms = $state<CommunityRoom[]>([]);
	let stats = $state({ activeUsers: 0, totalPosts: 0, chatRooms: 0 });
	let viewerRole = $state<CommunityViewerRole>('NONE');
	let accessGate = $state<CommunityAccessGate | null>(null);
	let loading = $state(true);
	let wsStatus = $state<FeedConnectionStatus>('offline');

	let selectedRoom = $state<CommunityRoom | null>(null);
	let roomSubTab = $state<'feed' | 'chat'>('feed');
	let activeHashtagFilter = $state('');
	let activePostTypeFilter = $state<'' | CommunityPostType>('');

	let roomPosts = $state<CommunityPost[]>([]);
	let roomPolls = $state<CommunityPoll[]>([]);
	let postsLoading = $state(false);
	let loadingMore = $state(false);
	let postsPage = $state(1);
	let postsHasMore = $state(false);

	let selectedPost = $state<CommunityPost | null>(null);
	let comments = $state<CommunityComment[]>([]);
	let commentsLoading = $state(false);
	let commentDraft = $state('');
	let commentBusy = $state(false);

	// Modals
	let showPostComposer = $state(false);
	let composerInitialType = $state<CommunityPostType | null>(null);
	let postSubmitting = $state(false);
	let postComposerRef = $state<PostComposerModal | undefined>(undefined);

	let showPollComposer = $state(false);
	let pollSubmitting = $state(false);

	let showRoomModal = $state(false);
	let editingRoom = $state<CommunityRoom | null>(null);
	let roomBusy = $state(false);

	let confirmState = $state<{
		open: boolean;
		title: string;
		message: string;
		confirmLabel: string;
		danger: boolean;
		busy: boolean;
		action: (() => Promise<void>) | null;
	}>({
		open: false,
		title: '',
		message: '',
		confirmLabel: 'Confirm',
		danger: false,
		busy: false,
		action: null
	});

	let reportState = $state<{
		open: boolean;
		targetLabel: string;
		busy: boolean;
		action: ((reason: string) => Promise<void>) | null;
	}>({
		open: false,
		targetLabel: 'content',
		busy: false,
		action: null
	});

	let disposeFeed: (() => void) | null = null;

	const currentUserId = $derived($authState.user?.id ?? '');
	const currentName = $derived($authState.activeProfile?.name ?? $authState.user?.email ?? 'Attendee');
	const currentAvatar = $derived($authState.activeProfile?.profilePictureUrl ?? '');

	const activeSettings = $derived<CommunitySettings>({
		...DEFAULT_SETTINGS,
		...globalSettings,
		...(selectedRoom?.settings ?? {})
	});

	const isOrganizer = $derived(
		mode === 'organizer' ||
			viewerRole === 'OWNER' ||
			viewerRole === 'ADMIN' ||
			(!!community && !!currentUserId && community.organizerId === currentUserId)
	);

	const canModerate = $derived(
		isOrganizer ||
			viewerRole === 'MODERATOR' ||
			(!!currentUserId && (activeSettings.moderatorIds ?? []).includes(currentUserId))
	);

	const canPost = $derived(
		enabled &&
			activeSettings.allowPosts !== false &&
			(selectedRoom?.roomType !== 'ANNOUNCEMENT' || canModerate)
	);
	const canComment = $derived(activeSettings.allowComments !== false);

	const availableHashtags = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const p of roomPosts) {
			for (const tag of p.hashtags ?? []) {
				counts.set(tag, (counts.get(tag) ?? 0) + 1);
			}
		}
		return Array.from(counts.entries())
			.sort((a, b) => b[1] - a[1])
			.slice(0, 12)
			.map(([tag, count]) => ({ tag, count }));
	});

	const filteredRoomPosts = $derived.by(() => {
		return roomPosts.filter((p) => {
			if (activePostTypeFilter && (p.postType || 'DISCUSSION') !== activePostTypeFilter) {
				return false;
			}
			if (activeHashtagFilter && !(p.hashtags ?? []).includes(activeHashtagFilter)) {
				return false;
			}
			return true;
		});
	});

	const roomParticipants = $derived.by(() => {
		const map = new SvelteMap<string, { id: string; name: string; avatar?: string }>();
		for (const p of roomPosts) {
			if (p.authorId && p.authorId !== currentUserId) {
				map.set(p.authorId, { id: p.authorId, name: p.authorName, avatar: p.authorAvatar });
			}
		}
		for (const c of comments) {
			if (c.authorId && c.authorId !== currentUserId) {
				map.set(c.authorId, { id: c.authorId, name: c.authorName, avatar: c.authorAvatar });
			}
		}
		return Array.from(map.values());
	});

	async function loadOverview() {
		if (!contextId) return;
		loading = true;
		accessGate = null;
		try {
			const overview = await getContextOverview(contextType, contextId);
			enabled = overview.enabled;
			community = overview.community;
			globalSettings = { ...DEFAULT_SETTINGS, ...(overview.community?.settings ?? {}) };
			rooms = overview.rooms ?? [];
			stats = overview.stats ?? { activeUsers: 0, totalPosts: 0, chatRooms: 0 };
			viewerRole = overview.viewerRole ?? 'NONE';
			accessGate = overview.accessGate ?? null;

			if (enabled && rooms.length > 0) {
				const preferred =
					(initialRoomId && rooms.find((r) => r._id === initialRoomId)) ||
					(selectedRoom && rooms.find((r) => r._id === selectedRoom?._id)) ||
					rooms.find((r) => r.isDefault) ||
					rooms[0];
				if (preferred) {
					await selectRoom(preferred);
				}
			} else {
				selectedRoom = null;
				roomPosts = [];
				roomPolls = [];
			}
		} finally {
			loading = false;
		}
	}

	async function selectRoom(room: CommunityRoom) {
		selectedRoom = room;
		selectedPost = null;
		comments = [];
		postsPage = 1;
		postsLoading = true;
		try {
			const [postsRes, pollsRes] = await Promise.all([
				getRoomPostsPage(room._id, 1, 20),
				getRoomPolls(room._id, false)
			]);
			roomPosts = postsRes.posts;
			postsHasMore = postsRes.hasMore;
			roomPolls = pollsRes;
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Unable to load room content');
			roomPosts = [];
			postsHasMore = false;
		} finally {
			postsLoading = false;
		}
	}

	async function loadMorePosts() {
		if (!selectedRoom || loadingMore || !postsHasMore) return;
		loadingMore = true;
		try {
			const nextPage = postsPage + 1;
			const res = await getRoomPostsPage(selectedRoom._id, nextPage, 20);
			const existing = new SvelteSet(roomPosts.map((p) => p._id));
			roomPosts = [...roomPosts, ...res.posts.filter((p) => !existing.has(p._id))];
			postsPage = nextPage;
			postsHasMore = res.hasMore;
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to load more posts');
		} finally {
			loadingMore = false;
		}
	}

	async function openPost(post: CommunityPost) {
		selectedPost = post;
		commentsLoading = true;
		try {
			comments = await getPostComments(post._id);
		} finally {
			commentsLoading = false;
		}
	}

	function bumpRoomCount(roomId: string, delta: number) {
		rooms = rooms.map((r) =>
			r._id === roomId ? { ...r, postCount: Math.max(0, (r.postCount || 0) + delta) } : r
		);
	}

	function applyLike(p: CommunityPost, userId: string, liked: boolean): CommunityPost {
		const likes = new SvelteSet(p.likes ?? []);
		if (liked) likes.add(userId);
		else likes.delete(userId);
		return { ...p, likes: Array.from(likes) };
	}

	function handleFeedEvent(e: FeedEvent) {
		switch (e.type) {
			case 'ROOM_CREATED':
				if (!rooms.some((r) => r._id === e.room._id)) {
					rooms = [...rooms, e.room];
					stats = { ...stats, chatRooms: stats.chatRooms + 1 };
				}
				break;
			case 'ROOM_UPDATED':
				rooms = rooms.map((r) => (r._id === e.room._id ? { ...r, ...e.room } : r));
				if (selectedRoom?._id === e.room._id) selectedRoom = { ...selectedRoom, ...e.room };
				break;
			case 'ROOM_DELETED':
				rooms = rooms.filter((r) => r._id !== e.roomId);
				stats = { ...stats, chatRooms: Math.max(0, stats.chatRooms - 1) };
				if (selectedRoom?._id === e.roomId) {
					selectedPost = null;
					const next = rooms[0];
					if (next) selectRoom(next);
					else selectedRoom = null;
				}
				break;
			case 'POST_CREATED':
				bumpRoomCount(e.roomId, 1);
				stats = { ...stats, totalPosts: stats.totalPosts + 1 };
				if (selectedRoom?._id === e.roomId && !roomPosts.some((p) => p._id === e.post._id)) {
					roomPosts = [e.post, ...roomPosts];
				}
				break;
			case 'POST_LIKED':
				roomPosts = roomPosts.map((p) => (p._id === e.postId ? applyLike(p, e.userId, e.liked) : p));
				if (selectedPost?._id === e.postId) selectedPost = applyLike(selectedPost, e.userId, e.liked);
				break;
			case 'POST_VOTED':
				roomPosts = roomPosts.map((p) =>
					p._id === e.postId
						? {
								...p,
								upvotes: e.upvotes,
								downvotes: e.downvotes,
								upvoteCount: e.upvoteCount,
								downvoteCount: e.downvoteCount
							}
						: p
				);
				if (selectedPost?._id === e.postId) {
					selectedPost = {
						...selectedPost,
						upvotes: e.upvotes,
						downvotes: e.downvotes,
						upvoteCount: e.upvoteCount,
						downvoteCount: e.downvoteCount
					};
				}
				break;
			case 'COMMENT_CREATED':
				roomPosts = roomPosts.map((p) =>
					p._id === e.postId ? { ...p, commentCount: e.commentCount } : p
				);
				if (selectedPost?._id === e.postId) {
					selectedPost = { ...selectedPost, commentCount: e.commentCount };
					if (!comments.some((c) => c._id === e.comment._id)) {
						comments = [...comments, e.comment];
					}
				}
				break;
			case 'COMMENT_DELETED':
				roomPosts = roomPosts.map((p) =>
					p._id === e.postId ? { ...p, commentCount: e.commentCount } : p
				);
				if (selectedPost?._id === e.postId) {
					selectedPost = { ...selectedPost, commentCount: e.commentCount };
					comments = comments.filter((c) => c._id !== e.commentId);
				}
				break;
			case 'POST_PINNED':
				roomPosts = roomPosts.map((p) => (p._id === e.postId ? { ...p, pinned: e.pinned } : p));
				if (selectedPost?._id === e.postId) selectedPost = { ...selectedPost, pinned: e.pinned };
				break;
			case 'POST_DELETED':
				bumpRoomCount(e.roomId, -1);
				roomPosts = roomPosts.filter((p) => p._id !== e.postId);
				if (selectedPost?._id === e.postId) selectedPost = null;
				break;
			case 'POLL_CREATED':
				if (selectedRoom?._id === e.roomId && !roomPolls.some((pl) => pl._id === e.poll._id)) {
					roomPolls = [e.poll, ...roomPolls];
				}
				break;
			case 'POLL_UPDATED':
				roomPolls = roomPolls.map((pl) =>
					pl._id === e.pollId ? { ...pl, options: e.options, totalVotes: e.totalVotes } : pl
				);
				break;
			case 'POLL_DELETED':
				roomPolls = roomPolls.filter((pl) => pl._id !== e.pollId);
				break;
			case 'SETTINGS_UPDATED':
				globalSettings = { ...globalSettings, ...e.settings };
				if (community) community = { ...community, settings: globalSettings };
				break;
			case 'COMMUNITY_TOGGLED':
				enabled = e.enabled;
				if (e.enabled) loadOverview();
				break;
		}
	}

	$effect(() => {
		const id = contextId;
		const type = contextType;
		const token = $authState.token;

		disposeFeed?.();
		disposeFeed = null;

		if (!id) return;

		loadOverview();
		disposeFeed = connectFeed(id, handleFeedEvent, {
			contextType: type,
			token,
			onStatusChange: (status) => {
				wsStatus = status;
			}
		});

		return () => {
			disposeFeed?.();
			disposeFeed = null;
		};
	});

	onDestroy(() => {
		disposeFeed?.();
	});

	// ─── Post & Comment actions ───────────────────────────────────────────────
	async function handleCreatePost(payload: {
		title: string;
		content?: string;
		mediaUrl?: string;
		attachments?: CommunityAttachment[];
		postType?: CommunityPostType;
		hashtags?: string[];
	}) {
		if (!selectedRoom) return;
		postSubmitting = true;
		try {
			const created = await createCommunityPost(selectedRoom._id, {
				...payload,
				authorName: currentName,
				authorAvatar: currentAvatar
			});
			if (created && !roomPosts.some((p) => p._id === created._id)) {
				roomPosts = [created, ...roomPosts];
				bumpRoomCount(selectedRoom._id, 1);
				stats = { ...stats, totalPosts: stats.totalPosts + 1 };
			}
			showPostComposer = false;
			postComposerRef?.resetAfterSubmit();
			toast.success('Post published');
			void trackUserAction('community_post_created', { delayMs: 2000 });
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to publish post');
		} finally {
			postSubmitting = false;
		}
	}

	async function handleLike(post: CommunityPost) {
		if (!$isAuthenticated || activeSettings.allowReactions === false) return;
		const currentlyLiked = !!currentUserId && (post.likes ?? []).includes(currentUserId);
		roomPosts = roomPosts.map((p) =>
			p._id === post._id ? applyLike(p, currentUserId, !currentlyLiked) : p
		);
		if (selectedPost?._id === post._id) {
			selectedPost = applyLike(selectedPost, currentUserId, !currentlyLiked);
		}
		try {
			await togglePostLike(post._id);
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Could not update reaction');
			await loadOverview();
		}
	}

	async function handleVotePost(post: CommunityPost, direction: 'UPVOTE' | 'DOWNVOTE') {
		if (!$isAuthenticated || !activeSettings.allowUpvoteDownvote) return;
		try {
			const res = await voteCommunityPost(post._id, direction);
			const patch = {
				upvotes: res.upvotes,
				downvotes: res.downvotes,
				upvoteCount: res.upvoteCount,
				downvoteCount: res.downvoteCount
			};
			roomPosts = roomPosts.map((p) => (p._id === post._id ? { ...p, ...patch } : p));
			if (selectedPost?._id === post._id) {
				selectedPost = { ...selectedPost, ...patch };
			}
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Could not record vote');
		}
	}

	async function handlePin(post: CommunityPost) {
		try {
			const res = await pinCommunityPost(post._id);
			roomPosts = roomPosts.map((p) => (p._id === post._id ? { ...p, pinned: res.pinned } : p));
			if (selectedPost?._id === post._id) selectedPost = { ...selectedPost, pinned: res.pinned };
			toast.success(res.pinned ? 'Post pinned' : 'Post unpinned');
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to pin post');
		}
	}

	function confirmDeletePost(post: CommunityPost) {
		confirmState = {
			open: true,
			title: 'Delete post',
			message: `Delete "${post.title}"? This action cannot be undone.`,
			confirmLabel: 'Delete',
			danger: true,
			busy: false,
			action: async () => {
				await deleteCommunityPost(post._id);
				roomPosts = roomPosts.filter((p) => p._id !== post._id);
				if (selectedPost?._id === post._id) selectedPost = null;
				toast.success('Post deleted');
			}
		};
	}

	async function handleAddComment() {
		if (!selectedPost || !commentDraft.trim() || commentBusy) return;
		commentBusy = true;
		try {
			const created = await addPostComment(selectedPost._id, {
				content: commentDraft.trim(),
				authorName: currentName,
				authorAvatar: currentAvatar
			});
			if (created && !comments.some((c) => c._id === created._id)) {
				comments = [...comments, created];
			}
			const nextCount = (selectedPost.commentCount ?? 0) + 1;
			selectedPost = { ...selectedPost, commentCount: nextCount };
			roomPosts = roomPosts.map((p) =>
				p._id === selectedPost?._id ? { ...p, commentCount: nextCount } : p
			);
			commentDraft = '';
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to post comment');
		} finally {
			commentBusy = false;
		}
	}

	function confirmDeleteComment(comment: CommunityComment) {
		confirmState = {
			open: true,
			title: 'Delete comment',
			message: 'Remove this comment from the discussion?',
			confirmLabel: 'Delete',
			danger: true,
			busy: false,
			action: async () => {
				await deleteCommunityComment(comment._id);
				comments = comments.filter((c) => c._id !== comment._id);
				if (selectedPost) {
					const nextCount = Math.max(0, (selectedPost.commentCount ?? 1) - 1);
					selectedPost = { ...selectedPost, commentCount: nextCount };
					roomPosts = roomPosts.map((p) =>
						p._id === selectedPost?._id ? { ...p, commentCount: nextCount } : p
					);
				}
				toast.success('Comment deleted');
			}
		};
	}

	// ─── Polls ────────────────────────────────────────────────────────────────
	async function handleCreatePoll(payload: { question: string; options: string[]; endsAt?: string }) {
		if (!selectedRoom) return;
		pollSubmitting = true;
		try {
			const created = await createRoomPoll(selectedRoom._id, payload);
			if (created?._id && !roomPolls.some((pl) => pl._id === created._id)) {
				roomPolls = [created, ...roomPolls];
			}
			showPollComposer = false;
			toast.success('Poll created');
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to create poll');
		} finally {
			pollSubmitting = false;
		}
	}

	async function handleVotePoll(pollId: string, optionId: string) {
		try {
			const updated = await votePoll(pollId, optionId);
			roomPolls = roomPolls.map((pl) =>
				pl._id === pollId
					? { ...pl, ...updated, userVote: updated.userVote ?? optionId }
					: pl
			);
			toast.success('Vote recorded');
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Could not submit vote');
		}
	}

	function confirmDeletePoll(pollId: string) {
		if (!selectedRoom) return;
		const targetRoomId = selectedRoom._id;
		confirmState = {
			open: true,
			title: 'Delete poll',
			message: 'Are you sure you want to remove this poll?',
			confirmLabel: 'Delete',
			danger: true,
			busy: false,
			action: async () => {
				await deleteRoomPoll(targetRoomId, pollId);
				roomPolls = roomPolls.filter((pl) => pl._id !== pollId);
				toast.success('Poll deleted');
			}
		};
	}

	// ─── Room CRUD ────────────────────────────────────────────────────────────
	async function handleSaveRoom(payload: {
		name: string;
		description?: string;
		emoji?: string;
		visibility: 'PUBLIC' | 'PRIVATE';
		roomType?: CommunityRoomType;
		settings?: Partial<CommunitySettings>;
	}) {
		roomBusy = true;
		try {
			if (editingRoom) {
				const updated = await updateCommunityRoom(editingRoom._id, payload);
				rooms = rooms.map((r) => (r._id === updated._id ? { ...r, ...updated } : r));
				if (selectedRoom?._id === updated._id) selectedRoom = { ...selectedRoom, ...updated };
				toast.success('Room updated');
			} else {
				const created = await createCommunityRoom(contextId, payload, contextType);
				if (!rooms.some((r) => r._id === created._id)) {
					rooms = [...rooms, { ...created, postCount: 0 }];
				}
				stats = { ...stats, chatRooms: stats.chatRooms + 1 };
				await selectRoom(created);
				toast.success('Room created');
			}
			showRoomModal = false;
			editingRoom = null;
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to save room');
		} finally {
			roomBusy = false;
		}
	}

	function confirmDeleteRoom(room: CommunityRoom) {
		confirmState = {
			open: true,
			title: 'Delete room',
			message: `Delete "${room.name}"? All posts and messages in this room will be removed.`,
			confirmLabel: 'Delete Room',
			danger: true,
			busy: false,
			action: async () => {
				await deleteCommunityRoom(room._id);
				rooms = rooms.filter((r) => r._id !== room._id);
				if (selectedRoom?._id === room._id) {
					const fallback = rooms[0];
					if (fallback) await selectRoom(fallback);
					else selectedRoom = null;
				}
				toast.success('Room deleted');
			}
		};
	}

	// ─── Moderation & Reporting ───────────────────────────────────────────────
	function openReportPost(post: CommunityPost) {
		reportState = {
			open: true,
			targetLabel: 'post',
			busy: false,
			action: async (reason) => {
				await reportCommunityPost(post._id, reason);
				toast.success('Report submitted. Thank you.');
			}
		};
	}

	function openReportMessage(messageId: string) {
		reportState = {
			open: true,
			targetLabel: 'message',
			busy: false,
			action: async (reason) => {
				await reportChatMessage(messageId, reason);
				toast.success('Message reported to moderators.');
			}
		};
	}

	function confirmMuteUser(userId: string, name: string) {
		if (!selectedRoom) return;
		const targetRoomId = selectedRoom._id;
		confirmState = {
			open: true,
			title: 'Mute user',
			message: `Mute ${name || 'this user'} in "${selectedRoom.name}" for 1 hour? They will not be able to post or send messages.`,
			confirmLabel: 'Mute for 1h',
			danger: true,
			busy: false,
			action: async () => {
				await muteRoomUser(targetRoomId, userId, 3600);
				toast.success(`${name || 'User'} muted for 1 hour`);
			}
		};
	}

	async function runConfirm() {
		const action = confirmState.action;
		if (!action) return;
		confirmState = { ...confirmState, busy: true };
		try {
			await action();
			confirmState = { ...confirmState, open: false, busy: false, action: null };
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Action failed');
			confirmState = { ...confirmState, busy: false };
		}
	}

	async function runReport(reason: string) {
		const action = reportState.action;
		if (!action) return;
		reportState = { ...reportState, busy: true };
		try {
			await action(reason);
			reportState = { ...reportState, open: false, busy: false, action: null };
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to submit report');
			reportState = { ...reportState, busy: false };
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
</script>

<div class="w-full min-w-0">
	{#if !hideHeaderBanner}
	<!-- Hero Banner -->
	<div class="relative mb-12 rounded-3xl">
		<div
			class="relative h-32 w-full overflow-hidden rounded-3xl sm:h-36"
			style="background: linear-gradient(135deg, {themeColor.button}, {themeColor.toggle});"
		>
			<div
				class="pointer-events-none absolute inset-0 opacity-20"
				style="background-image: radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px); background-size: 16px 16px;"
			></div>
			<div
				class="pointer-events-none absolute inset-0 opacity-35"
				style="background: radial-gradient(circle at 20% 20%, {themeColor.buttonText}22, transparent 42%), radial-gradient(circle at 80% 60%, {themeColor.buttonText}22, transparent 38%);"
			></div>
			<div class="absolute right-4 top-4">
				<CommunityLiveBadge status={wsStatus} {themeColor} />
			</div>
		</div>
		<div
			class="absolute -bottom-8 left-5 flex h-16 w-16 items-center justify-center rounded-2xl shadow-lg sm:h-20 sm:w-20"
			style="background-color: {themeColor.cover}; border: 2px solid {themeColor.toggle};"
		>
			<span class="text-2xl sm:text-3xl">💬</span>
		</div>
	</div>

	<!-- Header & stats -->
	<div class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
		<div class="min-w-0">
			<h1 class="truncate text-2xl font-bold tracking-tight" style="color: {themeColor.text};">
				{community?.name || 'Community'}
			</h1>
			<p class="mt-1 text-sm" style="color: {themeColor.lightText};">
				Join discussions, vote in polls, and connect in live spaces.
			</p>
		</div>

		{#if enabled && !accessGate}
			<div class="flex flex-wrap items-center gap-2">
				{#each [
					{ label: 'Members', value: stats.activeUsers, icon: 'solar:users-group-rounded-linear' },
					{ label: 'Posts', value: stats.totalPosts, icon: 'solar:chat-square-like-linear' },
					{ label: 'Spaces', value: stats.chatRooms, icon: 'solar:chat-round-dots-linear' }
				] as stat (stat.label)}
					<div
						class="flex items-center gap-2 rounded-xl px-3 py-2 text-xs shadow-xs"
						style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
					>
						<Icon icon={stat.icon} width="15" style="color: {themeColor.button};" />
						<span class="font-bold">{stat.value}</span>
						<span style="color: {themeColor.lightText};">{stat.label}</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>
	{/if}

	{#if loading}
		<div class="grid grid-cols-1 gap-4 md:grid-cols-[260px_1fr]">
			<div class="h-64 animate-pulse rounded-2xl" style="background-color: {themeColor.cover};"></div>
			<div class="h-64 animate-pulse rounded-2xl" style="background-color: {themeColor.cover};"></div>
		</div>
	{:else if accessGate}
		<div
			class="flex flex-col items-center justify-center gap-4 rounded-2xl px-6 py-14 text-center"
			style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
		>
			<div
				class="flex h-16 w-16 items-center justify-center rounded-full"
				style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
			>
				<Icon icon="mdi:lock-outline" width="32" />
			</div>
			<div>
				<h2 class="text-lg font-semibold" style="color: {themeColor.text};">
					{accessGate.code === 'PAYMENT_REQUIRED'
						? 'Paid Community Membership Required'
						: accessGate.status === 401
							? 'Sign in to view this community'
							: 'Private Community Access'}
				</h2>
				<p class="mt-1.5 max-w-md text-sm" style="color: {themeColor.lightText};">
					{accessGate.message}
				</p>
			</div>
			{#if accessGate.code === 'PAYMENT_REQUIRED' && onRequirePayment}
				<button
					type="button"
					onclick={() => onRequirePayment?.()}
					class="inline-flex min-h-[42px] items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				>
					<Icon icon="mdi:crown-outline" width="18" />
					Unlock Membership
				</button>
			{:else if !$isAuthenticated}
				<a
					href={authRedirectUrl}
					class="inline-flex min-h-[42px] items-center rounded-xl px-6 py-2.5 text-sm font-semibold no-underline transition-opacity hover:opacity-90"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				>
					Sign In to Continue
				</a>
			{/if}
		</div>
	{:else if !enabled || !community}
		<div
			class="flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-14 text-center"
			style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
		>
			<span class="text-3xl">🔒</span>
			<p class="text-sm font-medium" style="color: {themeColor.text};">
				Community is not enabled for this {contextType.toLowerCase()}.
			</p>
		</div>
	{:else}
		<div class="flex flex-col gap-5 md:flex-row md:items-start">
			<CommunityRoomList
				{rooms}
				selectedRoomId={selectedRoom?._id ?? null}
				canManage={isOrganizer}
				{themeColor}
				onSelectRoom={(room) => selectRoom(room)}
				onCreateRoom={() => {
					editingRoom = null;
					showRoomModal = true;
				}}
				onEditRoom={(room) => {
					editingRoom = room;
					showRoomModal = true;
				}}
				onDeleteRoom={(room) => confirmDeleteRoom(room)}
			/>

			<div class="min-w-0 flex-1">
				{#if !selectedRoom}
					<div
						class="flex flex-col items-center justify-center gap-2 rounded-2xl px-6 py-12 text-center"
						style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
					>
						<span class="text-3xl">🏗️</span>
						<p class="text-sm font-medium" style="color: {themeColor.text};">No rooms yet</p>
					</div>
				{:else if selectedPost}
					<!-- Post detail drilldown -->
					<div class="space-y-4">
						<button
							type="button"
							onclick={() => {
								selectedPost = null;
								comments = [];
							}}
							class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium"
							style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
						>
							<Icon icon="mdi:arrow-left" width="16" /> Back to {selectedRoom.name}
						</button>

						<CommunityPostCard
							post={selectedPost}
							settings={activeSettings}
							{currentUserId}
							{canModerate}
							isAuthenticated={$isAuthenticated}
							compact={false}
							{themeColor}
							onLike={handleLike}
							onVote={handleVotePost}
							onPin={handlePin}
							onDelete={confirmDeletePost}
							onReport={openReportPost}
							onMuteAuthor={(p) => confirmMuteUser(p.authorId, p.authorName)}
						/>

						<!-- Comments -->
						<div
							class="rounded-2xl p-5"
							style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
						>
							<h3 class="mb-4 text-sm font-semibold" style="color: {themeColor.text};">
								Comments ({selectedPost.commentCount ?? comments.length})
							</h3>

							{#if $isAuthenticated && canComment}
								<div class="mb-5 flex items-center gap-2">
									<input
										bind:value={commentDraft}
										placeholder="Write a comment…"
										class="min-h-[42px] min-w-0 flex-1 rounded-full border px-4 py-2 text-sm outline-none"
										style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
										onkeydown={(e) => e.key === 'Enter' && handleAddComment()}
									/>
									<button
										type="button"
										class="min-h-[42px] shrink-0 rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-50"
										style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
										onclick={handleAddComment}
										disabled={commentBusy || !commentDraft.trim()}
									>
										{commentBusy ? 'Sending…' : 'Send'}
									</button>
								</div>
							{:else if !canComment}
								<p class="mb-4 text-xs italic" style="color: {themeColor.lightText};">
									Commenting is turned off for this room.
								</p>
							{:else}
								<p class="mb-4 text-xs" style="color: {themeColor.lightText};">
									<a href={authRedirectUrl} class="underline" style="color: {themeColor.button};">
										Sign in
									</a>
									to add a comment.
								</p>
							{/if}

							{#if commentsLoading}
								<div class="space-y-3">
									{#each [1, 2] as n (n)}
										<div
											class="h-12 animate-pulse rounded-xl"
											style="background-color: {themeColor.bg};"
										></div>
									{/each}
								</div>
							{:else if comments.length === 0}
								<p class="text-xs" style="color: {themeColor.lightText};">
									No comments yet. Be the first!
								</p>
							{:else}
								<div class="space-y-3">
									{#each comments as c (c._id)}
										{@const canDeleteThisComment =
											canModerate || (!!currentUserId && c.authorId === currentUserId)}
										<div class="flex items-start gap-2.5">
											{#if c.authorAvatar}
												<img
													src={c.authorAvatar}
													alt={c.authorName}
													class="h-8 w-8 flex-shrink-0 rounded-full object-cover"
												/>
											{:else}
												<div
													class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold"
													style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
												>
													{(c.authorName ?? 'U').charAt(0).toUpperCase()}
												</div>
											{/if}
											<div
												class="flex min-w-0 flex-1 items-start justify-between gap-2 rounded-xl px-3.5 py-2.5"
												style="background-color: {themeColor.bg};"
											>
												<div class="min-w-0">
													<p class="text-xs font-semibold" style="color: {themeColor.text};">
														{c.authorName}
														<span class="font-normal" style="color: {themeColor.lightText};">
															· {formatTimeAgo(c.createdAt)}
														</span>
													</p>
													<p class="mt-0.5 break-words text-sm" style="color: {themeColor.lightText};">
														{c.content}
													</p>
												</div>
												{#if canDeleteThisComment}
													<button
														type="button"
														aria-label="Delete comment"
														onclick={() => confirmDeleteComment(c)}
														class="flex min-h-[32px] min-w-[32px] flex-shrink-0 items-center justify-center rounded-lg text-red-500 hover:bg-red-50"
													>
														<Icon icon="mdi:trash-can-outline" width="15" />
													</button>
												{/if}
											</div>
										</div>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				{:else}
					<!-- Selected Room Header & Sub-tabs (Feed vs Live Chat) -->
					<div
						class="mb-4 flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
						style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
					>
						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-2">
								<span class="shrink-0 text-xl">{selectedRoom.emoji || '💬'}</span>
								<h2 class="truncate text-base font-bold sm:text-lg" style="color: {themeColor.text};">
									{selectedRoom.name}
								</h2>
								{#if selectedRoom.visibility === 'PRIVATE'}
									<span
										class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
										style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
									>
										<Icon icon="mdi:lock-outline" width="11" /> Private
									</span>
								{/if}
							</div>
							{#if selectedRoom.description}
								<p class="mt-0.5 text-xs" style="color: {themeColor.lightText};">
									{selectedRoom.description}
								</p>
							{/if}
						</div>

						<div
							class="grid w-full grid-cols-2 rounded-xl p-1 sm:inline-flex sm:w-auto sm:shrink-0"
							style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle};"
						>
							<button
								type="button"
								onclick={() => (roomSubTab = 'feed')}
								class="min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
								style={roomSubTab === 'feed'
									? `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`
									: `color: ${themeColor.lightText};`}
							>
								Feed
							</button>
							<button
								type="button"
								onclick={() => (roomSubTab = 'chat')}
								class="min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
								style={roomSubTab === 'chat'
									? `background-color: ${themeColor.button}; color: ${themeColor.buttonText};`
									: `color: ${themeColor.lightText};`}
							>
								Live Chat
							</button>
						</div>
					</div>

					{#if roomSubTab === 'feed'}
						{#if contextType === 'COMMUNITY' || availableHashtags.length > 0}
							<div class="no-scrollbar mb-3 flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:gap-2">
								{#if contextType === 'COMMUNITY'}
									{#each [
										{ id: '', label: 'All' },
										{ id: 'THREAD', label: 'Threads' },
										{ id: 'DISCUSSION', label: 'Discussions' },
										{ id: 'ANNOUNCEMENT', label: 'Announcements' }
									] as pt (pt.id)}
										<button
											type="button"
											onclick={() => (activePostTypeFilter = pt.id as '' | CommunityPostType)}
											class="min-h-[34px] shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors"
											style={activePostTypeFilter === pt.id
												? `background-color: ${themeColor.button}; border-color: ${themeColor.button}; color: ${themeColor.buttonText};`
												: `background-color: ${themeColor.cover}; border-color: ${themeColor.toggle}; color: ${themeColor.lightText};`}
										>
											{pt.label}
										</button>
									{/each}
								{/if}
								{#each availableHashtags as ht (ht.tag)}
									<button
										type="button"
										onclick={() =>
											(activeHashtagFilter = activeHashtagFilter === ht.tag ? '' : ht.tag)}
										class="min-h-[32px] shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
										style={activeHashtagFilter === ht.tag
											? `background-color: ${themeColor.button}; border-color: ${themeColor.button}; color: ${themeColor.buttonText};`
											: `background-color: ${themeColor.smallCover}; border-color: ${themeColor.toggle}; color: ${themeColor.button};`}
									>
										#{ht.tag}
									</button>
								{/each}
								{#if activeHashtagFilter || activePostTypeFilter}
									<button
										type="button"
										onclick={() => {
											activeHashtagFilter = '';
											activePostTypeFilter = '';
										}}
										class="shrink-0 whitespace-nowrap text-xs underline"
										style="color: {themeColor.lightText};"
									>
										Clear filters
									</button>
								{/if}
							</div>
						{/if}

						<CommunityFeed
							posts={filteredRoomPosts}
							polls={roomPolls}
							settings={activeSettings}
							loading={postsLoading}
							{loadingMore}
							hasMore={postsHasMore}
							isAuthenticated={$isAuthenticated}
							{canPost}
							{canModerate}
							{currentUserId}
							currentUserName={currentName}
							currentUserAvatar={currentAvatar}
							roomName={selectedRoom?.name ?? 'this space'}
							{themeColor}
							{authRedirectUrl}
							onLoadMore={loadMorePosts}
							onOpenPost={openPost}
							onLike={handleLike}
							onVotePost={handleVotePost}
							onPin={handlePin}
							onDeletePost={confirmDeletePost}
							onReportPost={openReportPost}
							onMuteUser={(p) => confirmMuteUser(p.authorId, p.authorName)}
							onVotePoll={handleVotePoll}
							onDeletePoll={confirmDeletePoll}
							onOpenComposer={() => {
								composerInitialType = null;
								showPostComposer = true;
							}}
							onOpenComposerWithType={(postType) => {
								composerInitialType = postType;
								showPostComposer = true;
							}}
							onOpenPollComposer={() => (showPollComposer = true)}
							onHashtagClick={(tag) =>
								(activeHashtagFilter = activeHashtagFilter === tag ? '' : tag)}
						/>
					{:else}
						<CommunityRoomChat
							roomId={selectedRoom._id}
							roomName={selectedRoom.name}
							settings={activeSettings}
							{currentUserId}
							isAuthenticated={$isAuthenticated}
							{canModerate}
							participants={roomParticipants}
							{themeColor}
							{authRedirectUrl}
							onMuteUser={confirmMuteUser}
							onReportMessage={openReportMessage}
						/>
					{/if}
				{/if}
			</div>
		</div>
	{/if}
</div>

<PostComposerModal
	bind:this={postComposerRef}
	open={showPostComposer}
	roomName={selectedRoom?.name ?? ''}
	allowFileSharing={activeSettings.allowFileSharing}
	showCommunityOptions={true}
	{canModerate}
	defaultPostType={composerInitialType ??
		(selectedRoom?.roomType === 'FORUM'
			? 'THREAD'
			: selectedRoom?.roomType === 'ANNOUNCEMENT'
				? 'ANNOUNCEMENT'
				: 'DISCUSSION')}
	{themeColor}
	submitting={postSubmitting}
	onSubmit={handleCreatePost}
	onClose={() => {
		showPostComposer = false;
		composerInitialType = null;
	}}
/>

<PollComposerModal
	open={showPollComposer}
	busy={pollSubmitting}
	{themeColor}
	onSubmit={handleCreatePoll}
	onClose={() => (showPollComposer = false)}
/>

<CommunityRoomModal
	open={showRoomModal}
	room={editingRoom}
	busy={roomBusy}
	allowRoomType={contextType === 'COMMUNITY'}
	{themeColor}
	onSubmit={handleSaveRoom}
	onClose={() => {
		showRoomModal = false;
		editingRoom = null;
	}}
/>

<ConfirmModal
	open={confirmState.open}
	title={confirmState.title}
	message={confirmState.message}
	confirmLabel={confirmState.confirmLabel}
	danger={confirmState.danger}
	busy={confirmState.busy}
	{themeColor}
	onConfirm={runConfirm}
	onCancel={() =>
		(confirmState = { ...confirmState, open: false, busy: false, action: null })}
/>

<ReportModal
	open={reportState.open}
	targetLabel={reportState.targetLabel}
	busy={reportState.busy}
	{themeColor}
	onSubmit={runReport}
	onClose={() => (reportState = { ...reportState, open: false, busy: false, action: null })}
/>
