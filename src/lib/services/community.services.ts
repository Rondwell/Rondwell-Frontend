import { browser } from '$app/environment';
import { authFetch } from '$lib/services/api.client';
import { throwApiError } from '$lib/utils/errorMessage';

// All HTTP traffic goes through the gateway (same base URL as other services).
const COMMUNITY_URL = import.meta.env.VITE_API_URL;
const COMMUNITY_WS_URL = import.meta.env.VITE_COMMUNITY_WS_URL as string | undefined;

export type CommunityContextType = 'EVENT' | 'COLLECTION' | 'COMMUNITY';
export type CommunityRoomType = 'CHAT' | 'FORUM' | 'ANNOUNCEMENT';
export type CommunityPostType = 'DISCUSSION' | 'THREAD' | 'ANNOUNCEMENT';
export type CommunityVisibility = 'PUBLIC' | 'PRIVATE' | 'PAID';
export type CommunityJoinPolicy = 'OPEN' | 'APPROVAL' | 'INVITE_ONLY' | 'PAID';
export type CommunityViewerRole =
  | 'OWNER'
  | 'ADMIN'
  | 'MODERATOR'
  | 'MEMBER'
  | 'PARTICIPANT'
  | 'SUBSCRIBER'
  | 'NONE';

export interface CommunityAttachment {
  url: string;
  fileName: string;
  fileMimeType?: string;
  sizeBytes?: number;
}

export interface CommunitySettings {
  allowPosts: boolean;
  allowComments: boolean;
  allowReactions: boolean;
  allowPolls: boolean;
  allowPrivateChat: boolean;
  allowFileSharing: boolean;
  allowUpvoteDownvote: boolean;
  moderationEnabled?: boolean;
  profanityFilterEnabled?: boolean;
  profanityKeywords?: string[];
  slowModeIntervalSec?: number;
  allowedFileTypes?: string[];
  maxFileSizeMB?: number;
  moderatorIds?: string[];
}

export interface CommunityRoom {
  _id: string;
  name: string;
  description?: string;
  emoji?: string;
  coverImageUrl?: string;
  isDefault?: boolean;
  visibility?: 'PUBLIC' | 'PRIVATE';
  roomType?: CommunityRoomType;
  isPaidOnly?: boolean;
  contextType?: CommunityContextType;
  contextId?: string;
  isEnabled?: boolean;
  organizerId: string;
  settings: CommunitySettings;
  postCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CommunityPollOption {
  _id: string;
  text: string;
  voteCount: number;
}

export interface CommunityPoll {
  _id: string;
  chatRoomId: string;
  question: string;
  options: CommunityPollOption[];
  votes?: Array<{ userId: string; optionId: string }>;
  totalVotes?: number;
  userVote?: string | null;
  isActive?: boolean;
  endsAt?: string;
  createdAt?: string;
}

export interface CommunityPost {
  _id: string;
  chatRoomId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  title: string;
  content?: string; // sanitized HTML
  mediaUrl?: string;
  attachments?: CommunityAttachment[];
  postType?: CommunityPostType;
  hashtags?: string[];
  pollId?: string;
  poll?: CommunityPoll;
  pinned: boolean;
  likes: string[];
  upvotes?: string[];
  downvotes?: string[];
  upvoteCount?: number;
  downvoteCount?: number;
  commentCount: number;
  createdAt: string;
}

export interface CommunityComment {
  _id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  createdAt: string;
}

export interface CommunityMessage {
  _id: string;
  chatRoomId: string;
  senderId: string;
  senderDisplayName: string;
  senderAvatar?: string;
  type: 'TEXT' | 'FILE' | 'PRIVATE' | string;
  content?: string;
  fileUrl?: string;
  fileName?: string;
  fileMimeType?: string;
  repliesTo?: string;
  privateChatRecipientId?: string;
  upvotes?: string[];
  downvotes?: string[];
  moderationStatus?: string;
  createdAt: string;
}

export interface CommunityAccessGate {
  status: 401 | 403 | 404;
  code?: string;
  message: string;
}

export interface CommunityOverview {
  enabled: boolean;
  community: {
    _id: string;
    chatRoomId: string;
    name: string;
    organizerId: string;
    isEnabled: boolean;
    settings: CommunitySettings;
    memberCount: number;
    messageCount: number;
  } | null;
  rooms: CommunityRoom[];
  stats: { activeUsers: number; totalPosts: number; chatRooms: number };
  viewerRole?: CommunityViewerRole;
  accessGate?: CommunityAccessGate;
}

// ─── Optional-auth fetch helper ──────────────────────────────────────────────
export async function optionalAuthFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const hasToken = browser && !!localStorage.getItem('auth_token');
  if (hasToken) {
    return authFetch(url, options);
  }
  return fetch(url, options);
}

function contextPathPrefix(contextType: CommunityContextType, contextId: string): string {
  if (contextType === 'COLLECTION') return `${COMMUNITY_URL}/api/v1/community/collections/${contextId}`;
  if (contextType === 'COMMUNITY') return `${COMMUNITY_URL}/api/v1/community/communities/${contextId}`;
  return `${COMMUNITY_URL}/api/v1/community/events/${contextId}`;
}

// ─── Overview / rooms (optional-auth reads) ──────────────────────────────────
export async function getContextOverview(
  contextType: CommunityContextType,
  contextId: string
): Promise<CommunityOverview> {
  const res = await optionalAuthFetch(`${contextPathPrefix(contextType, contextId)}/overview`, {
    cache: 'no-store',
  });
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    const body = await res.json().catch(() => ({}));
    const defaultMsg =
      res.status === 401
        ? 'Sign in to access this private community.'
        : res.status === 403
          ? 'This community is restricted to confirmed attendees.'
          : 'This community is private or unavailable.';
    return {
      enabled: false,
      community: null,
      rooms: [],
      stats: { activeUsers: 0, totalPosts: 0, chatRooms: 0 },
      accessGate: {
        status: res.status as 401 | 403 | 404,
        code: body?.code,
        message: body?.message || defaultMsg,
      },
    };
  }
  if (!res.ok) {
    return {
      enabled: false,
      community: null,
      rooms: [],
      stats: { activeUsers: 0, totalPosts: 0, chatRooms: 0 },
    };
  }
  const data = await res.json();
  return {
    enabled: data.enabled ?? false,
    community: data.community ?? null,
    rooms: data.rooms ?? [],
    stats: data.stats ?? { activeUsers: 0, totalPosts: 0, chatRooms: 0 },
    viewerRole: data.viewerRole,
  };
}

export async function getEventOverview(eventId: string): Promise<CommunityOverview> {
  return getContextOverview('EVENT', eventId);
}

export async function getCollectionOverview(collectionId: string): Promise<CommunityOverview> {
  return getContextOverview('COLLECTION', collectionId);
}

export async function getRoomPostsPage(
  roomId: string,
  page = 1,
  limit = 20
): Promise<{ posts: CommunityPost[]; hasMore: boolean; total?: number; page: number; limit: number }> {
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/rooms/${roomId}/posts?page=${page}&limit=${limit}`
  );
  if (!res.ok) await throwApiError(res, 'Failed to load posts');
  const data = await res.json();
  const posts: CommunityPost[] = data.posts ?? [];
  return {
    posts,
    hasMore: typeof data.hasMore === 'boolean' ? data.hasMore : posts.length === limit,
    total: typeof data.total === 'number' ? data.total : undefined,
    page: data.page ?? page,
    limit: data.limit ?? limit,
  };
}

export async function getRoomPosts(roomId: string, page = 1, limit = 20): Promise<CommunityPost[]> {
  try {
    const res = await getRoomPostsPage(roomId, page, limit);
    return res.posts;
  } catch {
    return [];
  }
}

export async function getPost(postId: string): Promise<CommunityPost | null> {
  const res = await optionalAuthFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}`);
  if (!res.ok) return null;
  return (await res.json()).post ?? null;
}

// ─── Rooms (organizer / moderator writes) ────────────────────────────────────
export async function createCommunityRoom(
  contextId: string,
  payload: {
    name: string;
    description?: string;
    emoji?: string;
    coverImageUrl?: string;
    visibility?: 'PUBLIC' | 'PRIVATE';
    roomType?: CommunityRoomType;
    isPaidOnly?: boolean;
    settings?: Partial<CommunitySettings>;
  },
  contextType: CommunityContextType = 'EVENT'
): Promise<CommunityRoom> {
  const res = await authFetch(`${contextPathPrefix(contextType, contextId)}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to create room');
  return (await res.json()).room;
}

export async function updateCommunityRoom(
  roomId: string,
  payload: {
    name?: string;
    description?: string;
    emoji?: string;
    coverImageUrl?: string;
    visibility?: 'PUBLIC' | 'PRIVATE';
    roomType?: CommunityRoomType;
    isPaidOnly?: boolean;
    settings?: Partial<CommunitySettings>;
  }
): Promise<CommunityRoom> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/rooms/${roomId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to update room');
  return (await res.json()).room;
}

export async function deleteCommunityRoom(roomId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/rooms/${roomId}`, { method: 'DELETE' });
  if (!res.ok) await throwApiError(res, 'Failed to delete room');
}

// ─── Post image & file attachment uploads ────────────────────────────────────
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadCommunityImage(file: File): Promise<string> {
  const data = await fileToDataUrl(file);
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/uploads/image`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to upload image');
  return (await res.json()).url;
}

// Best-effort cleanup of an unpublished draft image. Never throws — the S3
// lifecycle rule is the safety net if this call is skipped or fails.
export async function deleteCommunityImage(url: string): Promise<void> {
  if (!url) return;
  try {
    await authFetch(`${COMMUNITY_URL}/api/v1/community/uploads/image`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  } catch {
    /* ignore — lifecycle rule will expire the transient object */
  }
}

export async function uploadCommunityAttachment(file: File): Promise<CommunityAttachment> {
  const data = await fileToDataUrl(file);
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/uploads/file`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data,
      fileName: file.name,
      fileMimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    }),
  });
  if (!res.ok) {
    if (res.status === 404 && file.type.startsWith('image/')) {
      const url = await uploadCommunityImage(file);
      return {
        url,
        fileName: file.name,
        fileMimeType: file.type,
        sizeBytes: file.size,
      };
    }
    await throwApiError(res, 'Failed to upload attachment');
  }
  const body = await res.json();
  return {
    url: body.url,
    fileName: body.fileName ?? file.name,
    fileMimeType: body.fileMimeType ?? (file.type || 'application/octet-stream'),
    sizeBytes: body.sizeBytes ?? file.size,
  };
}

// Master on/off for the context community.
export async function setContextCommunityEnabled(
  contextType: CommunityContextType,
  contextId: string,
  enabled: boolean
): Promise<{ enabled: boolean }> {
  const res = await authFetch(`${contextPathPrefix(contextType, contextId)}/toggle`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to toggle community');
  return res.json();
}

export async function setCommunityEnabled(eventId: string, enabled: boolean): Promise<{ enabled: boolean }> {
  return setContextCommunityEnabled('EVENT', eventId, enabled);
}

// ─── Posts (writes) ──────────────────────────────────────────────────────────
export async function createCommunityPost(
  roomId: string,
  payload: {
    title: string;
    content?: string;
    mediaUrl?: string;
    attachments?: CommunityAttachment[];
    postType?: CommunityPostType;
    hashtags?: string[];
    authorName?: string;
    authorAvatar?: string;
  }
): Promise<CommunityPost> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/rooms/${roomId}/posts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to create post');
  return (await res.json()).post;
}

export async function togglePostLike(postId: string): Promise<{ likeCount: number; liked: boolean }> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}/like`, { method: 'POST' });
  if (!res.ok) await throwApiError(res, 'Failed to react');
  return res.json();
}

export async function voteCommunityPost(
  postId: string,
  direction: 'UPVOTE' | 'DOWNVOTE'
): Promise<{
  upvotes: string[];
  downvotes: string[];
  upvoteCount: number;
  downvoteCount: number;
  userVote: 'UPVOTE' | 'DOWNVOTE' | null;
}> {
  const endpoint = direction === 'UPVOTE' ? 'upvote' : 'downvote';
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ direction }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to vote on post');
  return res.json();
}

export async function getPostComments(postId: string): Promise<CommunityComment[]> {
  const res = await optionalAuthFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}/comments`);
  if (!res.ok) return [];
  return (await res.json()).comments ?? [];
}

export async function addPostComment(
  postId: string,
  payload: { content: string; authorName?: string; authorAvatar?: string }
): Promise<CommunityComment> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to add comment');
  return (await res.json()).comment;
}

export async function deleteCommunityComment(commentId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/comments/${commentId}`, {
    method: 'DELETE',
  });
  if (!res.ok) await throwApiError(res, 'Failed to delete comment');
}

export async function pinCommunityPost(postId: string): Promise<{ pinned: boolean }> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}/pin`, { method: 'POST' });
  if (!res.ok) await throwApiError(res, 'Failed to pin post');
  return res.json();
}

export async function deleteCommunityPost(postId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}`, { method: 'DELETE' });
  if (!res.ok) await throwApiError(res, 'Failed to delete post');
}

export async function reportCommunityPost(postId: string, reason: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/posts/${postId}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to report post');
}

export async function reportChatMessage(messageId: string, reason: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/messages/${messageId}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to report message');
}

// ─── Polls ───────────────────────────────────────────────────────────────────
export async function getRoomPolls(chatRoomId: string, includeClosed = false): Promise<CommunityPoll[]> {
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/chat-rooms/${chatRoomId}/polls?includeClosed=${includeClosed}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  return data.polls ?? (Array.isArray(data) ? data : []);
}

export async function createRoomPoll(
  chatRoomId: string,
  payload: { question: string; options: Array<{ text: string } | string>; endsAt?: string }
): Promise<CommunityPoll> {
  const normalizedOptions = payload.options.map((opt) => (typeof opt === 'string' ? { text: opt } : opt));
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/chat-rooms/${chatRoomId}/polls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: payload.question,
      options: normalizedOptions,
      ...(payload.endsAt ? { endsAt: payload.endsAt } : {}),
    }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to create poll');
  const data = await res.json();
  return data.poll ?? data;
}

export async function votePoll(pollId: string, optionId: string): Promise<CommunityPoll> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/polls/${pollId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ optionId }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to submit vote');
  const data = await res.json();
  return data.poll ?? data;
}

export async function deleteRoomPoll(chatRoomId: string, pollId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/chat-rooms/${chatRoomId}/polls/${pollId}`, {
    method: 'DELETE',
  });
  if (!res.ok) await throwApiError(res, 'Failed to delete poll');
}

// ─── Moderation ──────────────────────────────────────────────────────────────
export async function appointRoomModerator(
  roomId: string,
  userId: string,
  action: 'ADD' | 'REMOVE' = 'ADD'
): Promise<{ moderatorIds: string[] }> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/rooms/${roomId}/moderators`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, action }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to update moderator');
  return res.json();
}

export async function muteRoomUser(
  roomId: string,
  userId: string,
  durationSec = 3600
): Promise<{ success: boolean; mutedUntil?: string | null }> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/rooms/${roomId}/mute/${userId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ durationSec }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to mute user');
  return res.json();
}

export async function blockRoomUser(chatRoomId: string, userId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/chat-rooms/${chatRoomId}/block-user`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) await throwApiError(res, 'Failed to block user');
}

// ─── Room Chat & Private Messages ────────────────────────────────────────────
export async function getRoomMessages(
  chatRoomId: string,
  options: { page?: number; limit?: number; cursor?: string } = {}
): Promise<{ messages: CommunityMessage[]; hasMore: boolean; nextCursor?: string }> {
  const params = new URLSearchParams();
  if (options.page) params.set('page', String(options.page));
  if (options.limit) params.set('limit', String(options.limit));
  if (options.cursor !== undefined) params.set('cursor', options.cursor);
  const qs = params.toString();
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/chat-rooms/${chatRoomId}/messages${qs ? `?${qs}` : ''}`
  );
  if (!res.ok) await throwApiError(res, 'Failed to load messages');
  const data = await res.json();
  if (Array.isArray(data)) {
    return { messages: data, hasMore: data.length === (options.limit ?? 20) };
  }
  return {
    messages: data.messages ?? [],
    hasMore: Boolean(data.hasMore),
    nextCursor: data.nextCursor,
  };
}

export async function sendRoomMessage(
  chatRoomId: string,
  payload: {
    content?: string;
    fileUrl?: string;
    fileName?: string;
    fileMimeType?: string;
    repliesTo?: string;
    privateChatRecipientId?: string;
  }
): Promise<CommunityMessage> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/chat-rooms/${chatRoomId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to send message');
  return res.json();
}

export async function deleteRoomMessage(messageId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/message/${messageId}`, {
    method: 'DELETE',
  });
  if (!res.ok) await throwApiError(res, 'Failed to delete message');
}

// ─────────────────────────────────────────────────────────────────────────────
// Realtime feed & room socket connections
// ─────────────────────────────────────────────────────────────────────────────
export type FeedConnectionStatus = 'live' | 'connecting' | 'reconnecting' | 'offline' | 'disabled';

export type FeedEvent =
  | { type: 'FEED_JOINED'; contextId: string }
  | { type: 'ROOM_CREATED'; room: CommunityRoom }
  | { type: 'ROOM_UPDATED'; room: CommunityRoom }
  | { type: 'ROOM_DELETED'; roomId: string }
  | { type: 'POST_CREATED'; roomId: string; post: CommunityPost }
  | { type: 'POST_LIKED'; postId: string; roomId: string; likeCount: number; userId: string; liked: boolean }
  | {
      type: 'POST_VOTED';
      postId: string;
      roomId: string;
      upvotes: string[];
      downvotes: string[];
      upvoteCount: number;
      downvoteCount: number;
    }
  | { type: 'COMMENT_CREATED'; postId: string; roomId: string; comment: CommunityComment; commentCount: number }
  | { type: 'COMMENT_DELETED'; postId: string; roomId: string; commentId: string; commentCount: number }
  | { type: 'POST_PINNED'; postId: string; roomId: string; pinned: boolean }
  | { type: 'POST_DELETED'; postId: string; roomId: string }
  | { type: 'POLL_CREATED'; roomId: string; poll: CommunityPoll }
  | {
      type: 'POLL_UPDATED';
      pollId: string;
      roomId?: string;
      options: CommunityPollOption[];
      totalVotes: number;
    }
  | { type: 'POLL_DELETED'; pollId: string; roomId: string }
  | { type: 'SETTINGS_UPDATED'; settings: CommunitySettings }
  | { type: 'COMMUNITY_TOGGLED'; enabled: boolean }
  | { type: 'ERROR'; message: string };

export interface ConnectFeedOptions {
  contextType?: CommunityContextType;
  token?: string | null;
  onStatusChange?: (status: FeedConnectionStatus) => void;
}

/**
 * Opens a resilient realtime connection to a community feed.
 * Emits authentic WebSocket lifecycle states via `onStatusChange` and
 * authenticates first when a JWT token is available.
 */
export function connectFeed(
  contextId: string,
  onEvent: (e: FeedEvent) => void,
  options: ConnectFeedOptions = {}
): () => void {
  const { contextType = 'EVENT', onStatusChange } = options;
  let activeToken = options.token ?? (browser ? localStorage.getItem('auth_token') : null);

  if (!COMMUNITY_WS_URL) {
    onStatusChange?.('disabled');
    return () => {};
  }

  let ws: WebSocket | null = null;
  let closed = false;
  let attempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const setStatus = (s: FeedConnectionStatus) => {
    if (!closed) onStatusChange?.(s);
  };

  const open = () => {
    if (closed) return;
    setStatus(attempts > 0 ? 'reconnecting' : 'connecting');
    try {
      ws = new WebSocket(`${COMMUNITY_WS_URL}/community/chat`);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempts = 0;
      if (activeToken) {
        ws?.send(JSON.stringify({ type: 'AUTH', token: activeToken }));
      }
      ws?.send(JSON.stringify({ type: 'JOIN_FEED', contextId, contextType }));
    };

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        if (!data?.type) return;
        if (data.type === 'FEED_JOINED') {
          setStatus('live');
        } else if (data.type === 'AUTH_EXPIRED') {
          activeToken = null;
        } else if (data.type === 'ERROR' && data.message === 'Feed not available') {
          setStatus('offline');
        }
        onEvent(data as FeedEvent);
      } catch {
        /* ignore malformed */
      }
    };

    ws.onclose = (evt) => {
      if (closed) return;
      if (evt.code === 4001) {
        activeToken = null;
      }
      scheduleReconnect();
    };

    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        /* noop */
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempts += 1;
    setStatus('reconnecting');
    const delay = Math.min(30000, 1000 * 2 ** Math.min(attempts, 5));
    reconnectTimer = setTimeout(open, delay);
  };

  open();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    onStatusChange?.('offline');
    try {
      ws?.send(JSON.stringify({ type: 'LEAVE_FEED' }));
    } catch {
      /* noop */
    }
    try {
      ws?.close();
    } catch {
      /* noop */
    }
  };
}

export interface RoomSocketHandlers {
  onMessage?: (msg: CommunityMessage) => void;
  onMessageUpdated?: (payload: { messageId: string; upvotes: number; downvotes: number }) => void;
  onMessageDeleted?: (payload: { messageId: string }) => void;
  onPollUpdated?: (payload: { pollId: string; options: CommunityPollOption[]; totalVotes: number }) => void;
  onTyping?: (payload: { userId: string; isTyping: boolean }) => void;
  onUserBlocked?: (payload: { userId: string }) => void;
  onStatusChange?: (status: FeedConnectionStatus) => void;
  onError?: (message: string) => void;
  onAuthExpired?: () => void;
}

export interface RoomSocketController {
  close: () => void;
  sendMessage: (payload: {
    messageType?: 'TEXT' | 'FILE' | 'PRIVATE';
    content?: string;
    fileUrl?: string;
    fileName?: string;
    fileMimeType?: string;
    privateChatRecipientId?: string;
  }) => void;
  sendReply: (content: string, repliesTo: string) => void;
  sendTyping: (isTyping: boolean) => void;
  votePoll: (pollId: string, optionId: string) => void;
  upvoteMessage: (messageId: string) => void;
  downvoteMessage: (messageId: string) => void;
}

export function connectRoomSocket(
  chatRoomId: string,
  token: string,
  handlers: RoomSocketHandlers = {}
): RoomSocketController {
  const noopController: RoomSocketController = {
    close: () => {},
    sendMessage: () => {},
    sendReply: () => {},
    sendTyping: () => {},
    votePoll: () => {},
    upvoteMessage: () => {},
    downvoteMessage: () => {},
  };

  if (!COMMUNITY_WS_URL || !token) {
    handlers.onStatusChange?.(COMMUNITY_WS_URL ? 'offline' : 'disabled');
    return noopController;
  }

  let ws: WebSocket | null = null;
  let closed = false;
  let attempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let joined = false;

  const setStatus = (s: FeedConnectionStatus) => {
    if (!closed) handlers.onStatusChange?.(s);
  };

  const sendRaw = (payload: Record<string, unknown>) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const open = () => {
    if (closed) return;
    joined = false;
    setStatus(attempts > 0 ? 'reconnecting' : 'connecting');
    try {
      ws = new WebSocket(`${COMMUNITY_WS_URL}/community/chat`);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempts = 0;
      sendRaw({ type: 'AUTH', token });
    };

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        if (!data?.type) return;
        switch (data.type) {
          case 'AUTH_SUCCESS':
            sendRaw({ type: 'JOIN_ROOM', chatRoomId });
            break;
          case 'JOINED_ROOM':
          case 'ROOM_JOINED':
            joined = true;
            setStatus('live');
            break;
          case 'NEW_MESSAGE':
          case 'MESSAGE_CREATED':
          case 'PRIVATE_MESSAGE':
            if (data.message) handlers.onMessage?.(data.message);
            else if (data._id) handlers.onMessage?.(data as CommunityMessage);
            break;
          case 'MESSAGE_UPDATED':
            handlers.onMessageUpdated?.(data);
            break;
          case 'MESSAGE_DELETED':
            handlers.onMessageDeleted?.(data);
            break;
          case 'POLL_UPDATED':
            handlers.onPollUpdated?.(data);
            break;
          case 'TYPING_INDICATOR':
            handlers.onTyping?.(data);
            break;
          case 'USER_BLOCKED':
            handlers.onUserBlocked?.(data);
            break;
          case 'AUTH_EXPIRED':
          case 'AUTH_FAILED':
            closed = true;
            setStatus('offline');
            handlers.onAuthExpired?.();
            break;
          case 'ERROR':
            handlers.onError?.(data.message || 'Room socket error');
            break;
          default:
            // Some server versions broadcast the raw saved message object directly.
            if (data._id && data.chatRoomId) {
              if (!joined) {
                joined = true;
                setStatus('live');
              }
              handlers.onMessage?.(data as CommunityMessage);
            }
            break;
        }
      } catch {
        /* ignore malformed */
      }
    };

    ws.onclose = (evt) => {
      if (closed) return;
      if (evt.code === 4001) {
        closed = true;
        setStatus('offline');
        handlers.onAuthExpired?.();
        return;
      }
      scheduleReconnect();
    };

    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        /* noop */
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempts += 1;
    setStatus('reconnecting');
    const delay = Math.min(30000, 1000 * 2 ** Math.min(attempts, 5));
    reconnectTimer = setTimeout(open, delay);
  };

  open();

  return {
    close: () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      handlers.onStatusChange?.('offline');
      try {
        ws?.close();
      } catch {
        /* noop */
      }
    },
    sendMessage: (payload) =>
      sendRaw({
        type: 'SEND_MESSAGE',
        messageType: payload.messageType ?? (payload.privateChatRecipientId ? 'PRIVATE' : payload.fileUrl ? 'FILE' : 'TEXT'),
        ...payload,
      }),
    sendReply: (content, repliesTo) =>
      sendRaw({ type: 'REPLY_TO_MESSAGE', content, repliesTo }),
    sendTyping: (isTyping) =>
      sendRaw({ type: 'TYPING_INDICATOR', isTyping }),
    votePoll: (pollId, optionId) =>
      sendRaw({ type: 'SUBMIT_POLL_VOTE', pollId, optionId }),
    upvoteMessage: (messageId) =>
      sendRaw({ type: 'UPVOTE_MESSAGE', messageId }),
    downvoteMessage: (messageId) =>
      sendRaw({ type: 'DOWNVOTE_MESSAGE', messageId }),
  };
}

// ─── Standalone Communities (M4 / M5) ────────────────────────────────────────
export interface StandaloneCommunity {
  _id: string;
  slug: string;
  name: string;
  description?: string;
  category?: string;
  coverImageUrl?: string;
  avatarUrl?: string;
  themeColor?: string;
  ownerId: string;
  visibility: CommunityVisibility;
  joinPolicy: CommunityJoinPolicy;
  hashtags: string[];
  monetizationConfig?: {
    isPaid: boolean;
    currency?: 'NGN' | 'USD';
    defaultTierId?: string;
  };
  stats: {
    memberCount: number;
    followerCount: number;
    postCount: number;
    roomCount: number;
  };
  viewerMemberStatus?: string | null;
  viewerFollowing?: boolean;
  viewerRole?: string;
  viewerMembership?: StandaloneCommunityMember | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StandaloneCommunityMember {
  _id: string;
  communityId: string;
  userId: string;
  email?: string;
  displayName?: string;
  avatarUrl?: string;
  role: 'OWNER' | 'ADMIN' | 'MODERATOR' | 'MEMBER';
  status: 'ACTIVE' | 'PENDING' | 'BANNED';
  tierId?: string;
  paidUntil?: string;
  joinedAt: string;
}

export interface StandaloneCommunityInvite {
  _id: string;
  communityId: string;
  invitedBy: string;
  invitedUserId?: string;
  invitedEmail?: string;
  role: 'ADMIN' | 'MODERATOR' | 'MEMBER';
  token: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  expiresAt: string;
  community?: StandaloneCommunity;
}

export interface TrendingHashtag {
  tag: string;
  count: number;
}

export async function createStandaloneCommunity(payload: {
  name: string;
  description?: string;
  category?: string;
  coverImageUrl?: string;
  avatarUrl?: string;
  themeColor?: string;
  visibility?: CommunityVisibility;
  joinPolicy?: CommunityJoinPolicy;
  hashtags?: string[];
  monetizationConfig?: { isPaid?: boolean; currency?: 'NGN' | 'USD' };
}): Promise<StandaloneCommunity> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to create community');
  return (await res.json()).community;
}

export async function listPublicCommunities(opts: {
  search?: string;
  hashtag?: string;
  category?: string;
  page?: number;
  limit?: number;
} = {}): Promise<{
  communities: StandaloneCommunity[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  const params = new URLSearchParams();
  if (opts.search) params.set('search', opts.search);
  if (opts.hashtag) params.set('hashtag', opts.hashtag);
  if (opts.category && opts.category !== 'All') params.set('category', opts.category);
  if (opts.page) params.set('page', String(opts.page));
  if (opts.limit) params.set('limit', String(opts.limit));
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/communities?${params.toString()}`,
    { cache: 'no-store' }
  );
  if (!res.ok) await throwApiError(res, 'Failed to fetch communities');
  return res.json();
}

export async function listMyCommunities(): Promise<StandaloneCommunity[]> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/mine`, {
    cache: 'no-store',
  });
  if (!res.ok) await throwApiError(res, 'Failed to load your communities');
  return (await res.json()).communities ?? [];
}

export async function listJoinedCommunities(): Promise<StandaloneCommunity[]> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/joined`, {
    cache: 'no-store',
  });
  if (!res.ok) await throwApiError(res, 'Failed to load joined communities');
  return (await res.json()).communities ?? [];
}

export async function listMyCommunityInvites(): Promise<StandaloneCommunityInvite[]> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/invites`);
  if (!res.ok) await throwApiError(res, 'Failed to load community invites');
  return (await res.json()).invites ?? [];
}

export async function getStandaloneCommunity(slugOrId: string): Promise<{
  community: StandaloneCommunity;
  viewerMembership: StandaloneCommunityMember | null;
  viewerRole: string;
  viewerFollowing: boolean;
  requiresPayment: boolean;
}> {
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${encodeURIComponent(slugOrId)}`,
    { cache: 'no-store' }
  );
  if (!res.ok) await throwApiError(res, 'Community not found');
  return res.json();
}

export async function updateStandaloneCommunity(
  communityId: string,
  payload: Record<string, any>
): Promise<StandaloneCommunity> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to update community');
  return (await res.json()).community;
}

export async function deleteStandaloneCommunity(communityId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}`, {
    method: 'DELETE',
  });
  if (!res.ok) await throwApiError(res, 'Failed to archive community');
}

export async function joinStandaloneCommunity(communityId: string): Promise<any> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/join`, {
    method: 'POST',
  });
  if (!res.ok) await throwApiError(res, 'Failed to join community');
  return res.json();
}

export async function leaveStandaloneCommunity(communityId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/leave`, {
    method: 'POST',
  });
  if (!res.ok) await throwApiError(res, 'Failed to leave community');
}

export async function followStandaloneCommunity(communityId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/follow`, {
    method: 'POST',
  });
  if (!res.ok) await throwApiError(res, 'Failed to follow community');
}

export async function unfollowStandaloneCommunity(communityId: string): Promise<void> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/follow`, {
    method: 'DELETE',
  });
  if (!res.ok) await throwApiError(res, 'Failed to unfollow community');
}

export async function listCommunityMembers(
  communityId: string,
  status?: string
): Promise<StandaloneCommunityMember[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/members${q}`);
  if (!res.ok) await throwApiError(res, 'Failed to load members');
  return (await res.json()).members ?? [];
}

export async function updateCommunityMember(
  communityId: string,
  memberId: string,
  payload: {
    action: 'APPROVE' | 'REJECT' | 'PROMOTE' | 'DEMOTE' | 'BAN' | 'UNBAN';
    role?: 'ADMIN' | 'MODERATOR' | 'MEMBER';
  }
): Promise<any> {
  const res = await authFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/members/${memberId}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) await throwApiError(res, 'Failed to update member');
  return res.json();
}

export async function createCommunityInvites(
  communityId: string,
  payload: { emails?: string[]; userIds?: string[]; role?: 'ADMIN' | 'MODERATOR' | 'MEMBER' }
): Promise<StandaloneCommunityInvite[]> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/invites`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to send invites');
  return (await res.json()).invites ?? [];
}

export async function acceptCommunityInvite(tokenOrId: string): Promise<any> {
  const res = await authFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/invites/${encodeURIComponent(tokenOrId)}/accept`,
    { method: 'POST' }
  );
  if (!res.ok) await throwApiError(res, 'Failed to accept invite');
  return res.json();
}

export async function declineCommunityInvite(tokenOrId: string): Promise<void> {
  const res = await authFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/invites/${encodeURIComponent(tokenOrId)}/decline`,
    { method: 'POST' }
  );
  if (!res.ok) await throwApiError(res, 'Failed to decline invite');
}

export async function getCommunityFeed(
  communityId: string,
  opts: {
    hashtag?: string;
    postType?: CommunityPostType;
    roomId?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<{ posts: CommunityPost[]; total: number; page: number; limit: number; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (opts.hashtag) params.set('hashtag', opts.hashtag);
  if (opts.postType) params.set('postType', opts.postType);
  if (opts.roomId) params.set('roomId', opts.roomId);
  if (opts.page) params.set('page', String(opts.page));
  if (opts.limit) params.set('limit', String(opts.limit));
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/feed?${params.toString()}`
  );
  if (!res.ok) await throwApiError(res, 'Failed to load community feed');
  return res.json();
}

export async function getTrendingHashtags(communityId?: string): Promise<TrendingHashtag[]> {
  const q = communityId ? `?communityId=${encodeURIComponent(communityId)}` : '';
  const res = await optionalAuthFetch(`${COMMUNITY_URL}/api/v1/community/hashtags/trending${q}`);
  if (!res.ok) return [];
  return (await res.json()).hashtags ?? [];
}

// ── M5 F16 Ecosystem Linking ─────────────────────────────────────────────────

export interface CommunityLink {
  _id: string;
  communityId: string;
  targetType: 'EVENT' | 'COLLECTION';
  targetId: string;
  linkedBy: string;
  title: string;
  slug: string;
  bannerUrl?: string;
  startDateTime?: string;
  endDateTime?: string;
  status?: string;
  isPublic: boolean;
  createdAt?: string;
}

export async function listCommunityLinks(communityId: string): Promise<CommunityLink[]> {
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/links`
  );
  if (!res.ok) return [];
  return (await res.json()).links ?? [];
}

export async function linkTargetToCommunity(
  communityId: string,
  payload: { targetType: 'EVENT' | 'COLLECTION'; targetId: string }
): Promise<CommunityLink> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/links`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to link event or collection');
  return (await res.json()).link;
}

export async function unlinkTargetFromCommunity(communityId: string, linkId: string): Promise<void> {
  const res = await authFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/links/${linkId}`,
    { method: 'DELETE' }
  );
  if (!res.ok) await throwApiError(res, 'Failed to remove link');
}

export async function getCommunitiesByLinkTarget(
  targetType: 'EVENT' | 'COLLECTION',
  targetId: string
): Promise<StandaloneCommunity[]> {
  const params = new URLSearchParams({ targetType, targetId });
  const res = await fetch(`${COMMUNITY_URL}/api/v1/community/links/by-target?${params.toString()}`);
  if (!res.ok) return [];
  return (await res.json()).communities ?? [];
}

// ── M5 F17 Paid Community Tiers ──────────────────────────────────────────────

export type CommunityTierBillingInterval = 'ONE_TIME' | 'MONTHLY' | 'YEARLY';

export interface CommunityTier {
  _id: string;
  communityId: string;
  name: string;
  description?: string;
  currency: 'NGN' | 'USD';
  priceKobo: number;
  billingInterval: CommunityTierBillingInterval;
  perks: string[];
  isActive: boolean;
}

export async function listCommunityTiers(communityId: string): Promise<CommunityTier[]> {
  const res = await optionalAuthFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/tiers`
  );
  if (!res.ok) return [];
  return (await res.json()).tiers ?? [];
}

export async function createCommunityTier(
  communityId: string,
  payload: {
    name: string;
    description?: string;
    currency: 'NGN' | 'USD';
    priceKobo: number;
    billingInterval: CommunityTierBillingInterval;
    perks?: string[];
  }
): Promise<CommunityTier> {
  const res = await authFetch(`${COMMUNITY_URL}/api/v1/community/communities/${communityId}/tiers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, 'Failed to create membership tier');
  return (await res.json()).tier;
}

export async function updateCommunityTier(
  communityId: string,
  tierId: string,
  payload: Record<string, any>
): Promise<CommunityTier> {
  const res = await authFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/tiers/${tierId}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) await throwApiError(res, 'Failed to update membership tier');
  return (await res.json()).tier;
}

export async function deleteCommunityTier(communityId: string, tierId: string): Promise<void> {
  const res = await authFetch(
    `${COMMUNITY_URL}/api/v1/community/communities/${communityId}/tiers/${tierId}`,
    { method: 'DELETE' }
  );
  if (!res.ok) await throwApiError(res, 'Failed to delete membership tier');
}
